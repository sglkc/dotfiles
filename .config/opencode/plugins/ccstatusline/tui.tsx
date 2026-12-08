import { Plugin } from "@opencode/plugin/tui"
import { createSignal, For } from "solid-js"
import { spawn } from "node:child_process"
import { writeFileSync } from "node:fs"

type Span = { text: string; fg?: string; bold?: boolean }

const BASIC = ["#000000", "#cc0000", "#4e9a06", "#c4a000", "#3465a4", "#75507b", "#06989a", "#d3d7cf"]
const BRIGHT = ["#555753", "#ef2929", "#8ae234", "#fce94f", "#729fcf", "#ad7fa8", "#34e2e2", "#eeeeec"]
const hex = (n: number) => n.toString(16).padStart(2, "0")

function parse(raw: string): Span[] {
  const clean = raw
    .replace(/\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/ /g, " ")
    .replace(/\r?\n+$/, "")
  const out: Span[] = []
  let fg: string | undefined
  let bold = false
  let last = 0
  for (const m of clean.matchAll(/\x1b\[([0-9;]*)m/g)) {
    if (m.index! > last) out.push({ text: clean.slice(last, m.index), fg, bold })
    last = m.index! + m[0].length
    const p = (m[1] || "0").split(";").map(Number)
    for (let i = 0; i < p.length; i++) {
      const c = p[i]
      if (c === 0) (fg = undefined), (bold = false)
      else if (c === 1) bold = true
      else if (c === 22) bold = false
      else if (c === 39) fg = undefined
      else if (c >= 30 && c <= 37) fg = BASIC[c - 30]
      else if (c >= 90 && c <= 97) fg = BRIGHT[c - 90]
      else if (c === 38 && p[i + 1] === 2) {
        fg = `#${hex(p[i + 2])}${hex(p[i + 3])}${hex(p[i + 4])}`
        i += 4
      } else if (c === 38 && p[i + 1] === 5) i += 2
    }
  }
  if (last < clean.length) out.push({ text: clean.slice(last), fg, bold })
  const all = out.filter((s) => s.text)
  // Drop the leading model and thinking-effort segments: everything up to the first "|".
  const bar = all.findIndex((s) => s.text.includes("|"))
  if (bar < 0) return all
  const rest = all.slice(bar + 1)
  if (rest.length) rest[0] = { ...rest[0], text: rest[0].text.trimStart() }
  return rest.filter((s) => s.text)
}

function run(payload: unknown): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn("ccstatusline", [], { stdio: ["pipe", "pipe", "ignore"] })
    let buf = ""
    child.stdout.on("data", (d) => (buf += d))
    child.on("error", () => resolve(""))
    child.on("close", () => resolve(buf))
    child.stdin.end(JSON.stringify(payload))
  })
}

export default Plugin.define({
  id: "local.ccstatusline",
  setup(context) {
    const [spans, setSpans] = createSignal<Span[]>([])

    const refresh = async () => {
      const dir = context.location?.directory ?? process.cwd()
      const m: any = context.ui.model.current()
      const id = m?.modelID ?? m?.id ?? "unknown"
      const text = await run({
        session_id: "opencode",
        cwd: dir,
        workspace: { current_dir: dir, project_dir: dir },
        model: { id, display_name: m?.name ?? id },
      })
      setSpans(parse(text))
    }

    refresh()
    const timer = setInterval(refresh, 10_000)
    const stop = context.data.on("session.execution.succeeded", refresh)

    const view = () => (
      <text>
        <span style={{ fg: context.theme.text.muted }}>{"· "}</span>
        <For each={spans()}>
          {(s) => (s.bold ? <b style={{ fg: s.fg }}>{s.text}</b> : <span style={{ fg: s.fg }}>{s.text}</span>)}
        </For>
      </text>
    )

    const a = context.ui.slot({ append: "prompt.footer.status", render: (p: any) => (p?.sessionID ? view() : null) })
    const b = context.ui.slot({ append: "home.footer.status", render: view })

    // Reduce the session container's left/right inset from 2 to 1 column.
    const SLOT_NAMES = ["prompt.footer", "prompt.footer.status", "prompt.footer.file", "home.footer", "home.footer.status", "session.composer.top", "sandbox.credentials"]
    const edge = (n: any, i: number) => {
      try {
        const v = n.getPadding?.(i)
        return typeof v === "number" ? v : (v?.value ?? 0)
      } catch {
        return 0
      }
    }
    const find = (n: any, pred: (n: any) => boolean, depth = 0): any => {
      if (!n || depth > 12) return
      if (pred(n)) return n
      const kids = typeof n.getChildren === "function" ? n.getChildren() : (n.children ?? [])
      for (const c of kids) {
        const hit = find(c, pred, depth + 1)
        if (hit) return hit
      }
    }
    const tighten = () => {
      const root = (context.renderer as any).root
      const pane = find(root, (n) => n.id === "session-pane")
      const box = pane && find(pane, (n) => n !== pane && edge(n, 0) === 2 && edge(n, 2) === 2 && edge(n, 3) === 1)
      if (!box) return
      box.paddingLeft = 1
      box.paddingRight = 1
      ;(context.renderer as any).requestRender?.()
    }
    // Home screen: widen the prompt and make its text area taller.
    const HOME_ROWS = 10
    const enlargeHome = () => {
      if (context.ui.router.current().type !== "home") return
      const root = (context.renderer as any).root
      const input = find(root, (n) => typeof n.id === "string" && n.id.startsWith("textarea"))
      if (!input) return
      if (input.minHeight !== HOME_ROWS) input.minHeight = HOME_ROWS
      if (input.maxHeight !== 30) input.maxHeight = 30
      const target = Math.floor((root.width ?? 120) * 0.8)
      let n = input.parent
      for (let i = 0; n && i < 8; i++, n = n.parent) {
        const w = n.width
        if (typeof w === "number" && w >= 60 && w <= 90 && w < target) {
          n.maxWidth = target
          n.width = target
        }
      }
      ;(context.renderer as any).requestRender?.()
    }
    const padTimer = setInterval(() => {
      try {
        tighten()
        enlargeHome()
      } catch {}
    }, 500)

    // Debug: /dumptree writes the renderer's layout tree to /tmp/opencode-tree.txt
    const dump = () => {
      const markers = SLOT_NAMES.map((name) =>
        context.ui.slot({ append: name as any, render: () => <text>{`[[${name}]]`}</text> }),
      )
      setTimeout(() => {
        writeTree()
        markers.forEach((m) => m?.())
      }, 500)
    }
    const writeTree = () => {
      const out: string[] = []
      const walk = (n: any, depth: number) => {
        if (!n || depth > 40) return
        const edges = ["Left", "Top", "Right", "Bottom"]
        const read = (fn: string) =>
          edges
            .map((k, i) => {
              try {
                const v = n[fn]?.(i)
                const num = typeof v === "number" ? v : (v?.value ?? 0)
                return Number.isFinite(num) ? num : 0
              } catch {
                return 0
              }
            })
            .join("/")
        const pad = [`${read("getPadding")}`, `m=${read("getMargin")}`]
        const txt = String(n.plainText ?? n.content ?? n.text ?? "").replace(/\s+/g, " ").slice(0, 60)
        out.push(
          `${"  ".repeat(depth)}${n.constructor?.name} id=${n.id ?? ""} @${n.x},${n.y} ${n.width}x${n.height} pad=${pad[0]} ${pad[1]}${txt ? ` "${txt}"` : ""}`,
        )
        const kids = typeof n.getChildren === "function" ? n.getChildren() : (n.children ?? [])
        for (const c of kids) walk(c, depth + 1)
      }
      walk((context.renderer as any).root, 0)
      writeFileSync("/tmp/opencode-tree.txt", out.join("\n"))
      context.ui.toast.show({ message: `Wrote ${out.length} nodes to /tmp/opencode-tree.txt`, variant: "success" })
    }
    context.keymap.layer(() => ({
      mode: "global",
      commands: [{ id: "ccstatus.dump", title: "Dump layout tree", group: "Debug", palette: true, slash: { name: "dumptree" }, run: dump }],
    }))

    return () => {
      clearInterval(timer)
      clearInterval(padTimer)
      stop()
      a?.()
      b?.()
    }
  },
})

import { Plugin } from "@opencode/plugin/tui"
import { spawn } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildExport, listSessions } from "./lib"

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000)
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`
}

function importSession(file: string, directory: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn("opencode", ["session", "import", file, "--directory", directory], { cwd: directory })
    let out = ""
    p.stdout.on("data", (d) => (out += d))
    p.stderr.on("data", (d) => (out += d))
    p.on("error", reject)
    p.on("close", () => {
      const id = out.match(/ses_[A-Za-z0-9]+/)?.[0]
      id ? resolve(id) : reject(new Error(out.trim() || "import failed"))
    })
  })
}

export default Plugin.define({
  id: "local.claude-resume",
  setup(context) {
    const run = async () => {
      const directory = context.location?.directory ?? context.data.location.default()?.directory ?? process.cwd()
      const sessions = listSessions(directory)
      if (!sessions.length) {
        context.ui.toast.show({ message: `No Claude Code sessions for ${directory}`, variant: "warning" })
        return
      }
      const id = await context.ui.dialog.select({
        title: "Resume Claude Code session",
        options: sessions.map((s) => ({
          title: s.title,
          value: s.id,
          description: `${s.turns} prompts, ${ago(s.mtime)}`,
        })),
      })
      if (!id) return
      const picked = sessions.find((s) => s.id === id)!
      try {
        const recent: any = context.data.session.list()?.[0]
        const cur: any = context.ui.model.current()
        const model = recent?.model ??
          (cur ? { id: cur.modelID ?? cur.id, providerID: cur.providerID, variant: cur.variant } : undefined) ?? {
            id: "sonnet",
            providerID: "claude-agent",
          }
        const doc = buildExport(picked, { directory, projectID: recent?.projectID ?? "", model })
        const file = join(mkdtempSync(join(tmpdir(), "claude-resume-")), "session.json")
        writeFileSync(file, JSON.stringify(doc))
        const sessionID = await importSession(file, directory)
        context.ui.toast.show({ message: `Imported "${picked.title}"`, variant: "success" })
        context.ui.router.navigate({ type: "session", sessionID })
      } catch (e) {
        context.ui.toast.show({ message: `Resume failed: ${(e as Error).message}`, variant: "error", duration: 8000 })
      }
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "claude-resume.open",
          title: "Resume Claude Code session",
          group: "Claude",
          palette: true,
          slash: { name: "resume-claude" },
          run,
        },
      ],
    }))
  },
})

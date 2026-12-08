import { readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export type ClaudeSession = { id: string; file: string; mtime: number; title: string; first: string; turns: number }

const MAX_TOTAL = 150_000
const CAP = { user: 6_000, assistant: 4_000, tool: 240 }

export const projectDir = (cwd: string) => join(homedir(), ".claude", "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"))

const clean = (t: string) =>
  t
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n…[truncated ${s.length - n} chars]` : s)

const isNoise = (t: string) =>
  /^\s*<(system-reminder|command-name|local-command|command-message|user-prompt-submit-hook)/.test(t)

function lines(file: string): any[] {
  const out: any[] = []
  for (const l of readFileSync(file, "utf8").split("\n")) {
    if (!l) continue
    try {
      out.push(JSON.parse(l))
    } catch {}
  }
  return out
}

function blocks(content: unknown): any[] {
  return typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : []
}

function toolSummary(b: any): string {
  const i = b.input ?? {}
  const arg = i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.query ?? i.url ?? i.description ?? ""
  return `[tool ${b.name}${arg ? `: ${clip(String(arg).replace(/\s+/g, " "), CAP.tool)}` : ""}]`
}

export function listSessions(cwd: string): ClaudeSession[] {
  const dir = projectDir(cwd)
  let files: string[] = []
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".jsonl"))
  } catch {
    return []
  }
  const sessions: ClaudeSession[] = []
  for (const f of files) {
    const file = join(dir, f)
    const rows = lines(file)
    let title = ""
    let first = ""
    let turns = 0
    for (const r of rows) {
      if (r.type === "ai-title" && r.aiTitle) title = r.aiTitle
      if (r.type === "user" && !r.isSidechain && !r.isMeta) {
        const text = blocks(r.message?.content)
          .filter((b) => b.type === "text" && !isNoise(b.text))
          .map((b) => b.text)
          .join(" ")
          .trim()
        if (text) {
          turns++
          first ||= text
        }
      }
    }
    if (!turns) continue
    sessions.push({
      id: f.replace(/\.jsonl$/, ""),
      file,
      mtime: statSync(file).mtimeMs,
      title: title || first.slice(0, 60),
      first,
      turns,
    })
  }
  return sessions.sort((a, b) => b.mtime - a.mtime)
}

export function buildTranscript(s: ClaudeSession): { text: string; messages: number; dropped: number } {
  const msgs: string[] = []
  for (const r of lines(s.file)) {
    if (r.isSidechain || r.isMeta) continue
    if (r.type !== "user" && r.type !== "assistant") continue
    const parts: string[] = []
    for (const b of blocks(r.message?.content)) {
      if (b.type === "text" && b.text?.trim() && !isNoise(b.text)) {
        parts.push(clip(clean(b.text.trim()), r.type === "user" ? CAP.user : CAP.assistant))
      } else if (b.type === "tool_use") parts.push(toolSummary(b))
    }
    if (!parts.length) continue
    msgs.push(`### ${r.type === "user" ? "User" : "Assistant"}\n${parts.join("\n")}`)
  }
  let total = 0
  let start = msgs.length
  while (start > 0 && total + msgs[start - 1].length <= MAX_TOTAL) total += msgs[--start].length
  const kept = msgs.slice(start)
  const header =
    `This conversation continues an earlier Claude Code session ("${s.title}", id ${s.id}) in this project. ` +
    `Treat the transcript below as your own prior history with the user: keep its decisions, context and tone, ` +
    `and pick up where it stopped. Tool calls are summarized; tool output is omitted, so re-read files if exact ` +
    `contents matter.` +
    (start > 0 ? ` The ${start} oldest messages were dropped for length.` : "")
  return { text: `${header}\n\n${kept.join("\n\n")}`, messages: kept.length, dropped: start }
}

const A = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
const rnd = (n: number) => Array.from({ length: n }, () => A[Math.floor(Math.random() * A.length)]).join("")
const mkId = (prefix: string, ts: number) => `${prefix}_${Math.floor(ts).toString(16).padStart(12, "0")}${rnd(14)}`

export type ExportModel = { id: string; providerID: string; variant?: string }

const TOOL_NAMES: Record<string, string> = { Bash: "shell", Read: "read", Write: "write", Edit: "edit", MultiEdit: "edit", Grep: "grep", Glob: "glob", WebFetch: "webfetch", WebSearch: "websearch", Skill: "skill", Task: "subagent", Agent: "subagent" }
const toolName = (n: string) => TOOL_NAMES[n] ?? TOOL_NAMES[n.charAt(0).toUpperCase() + n.slice(1)] ?? n.replace(/^mcp__/, "").replace(/__/g, "_")

function toolInput(name: string, i: any): any {
  const path = i.file_path ?? i.path
  if (name === "shell") return { command: i.command, ...(i.description ? { description: i.description } : {}) }
  if (name === "read") return { path, ...(i.offset ? { offset: i.offset } : {}), ...(i.limit ? { limit: i.limit } : {}) }
  if (name === "write") return { path, content: i.content }
  if (name === "edit") return { path, oldString: i.old_string, newString: i.new_string }
  return i
}

function resultText(c: unknown): string {
  const t = typeof c === "string" ? c : blocks(c).map((b) => (b.type === "text" ? b.text : `[${b.type}]`)).join("\n")
  return clip(clean(t), 4_000)
}

/** Build an `opencode session import` document with real user/assistant messages. */
export function buildExport(s: ClaudeSession, o: { directory: string; projectID: string; model: ExportModel }) {
  const model = o.model
  const results = new Map<string, string>()
  for (const r of lines(s.file))
    if (r.type === "user")
      for (const b of blocks(r.message?.content)) if (b.type === "tool_result") results.set(b.tool_use_id, resultText(b.content))
  const messages: any[] = []
  let asst: any = null
  const flush = () => {
    if (!asst) return
    const end = asst.time.created + 1
    asst.time.streamed = asst.time.completed = end
    messages.push(asst, { id: mkId("msg", end + 1), time: { created: end + 1 }, type: "idle", outcome: "succeeded" })
    asst = null
  }
  let ts = 0
  for (const r of lines(s.file)) {
    if (r.isSidechain || r.isMeta) continue
    if (r.type !== "user" && r.type !== "assistant") continue
    const t = r.timestamp ? Date.parse(r.timestamp) : 0
    ts = ts ? Math.max(ts + 2, t) : t || s.mtime
    const parts: any[] = []
    for (const b of blocks(r.message?.content)) {
      if (b.type === "text" && b.text?.trim() && !isNoise(b.text)) parts.push({ type: "text", text: clean(b.text.trim()) })
      else if (b.type === "tool_use" && r.type === "assistant") {
        const name = toolName(b.name)
        parts.push({
          type: "tool",
          id: b.id,
          name,
          executed: false,
          state: {
            status: "completed",
            input: toolInput(name, b.input ?? {}),
            content: [{ type: "text", text: results.get(b.id) ?? "" }],
            metadata: {},
          },
          time: { created: ts, ran: ts, completed: ts },
        })
      }
    }
    if (!parts.length) continue
    if (r.type === "user") {
      flush()
      messages.push({ id: mkId("msg", ts), time: { created: ts }, text: parts.map((x) => x.text).join("\n\n"), files: [], agents: [], type: "user" })
    } else {
      if (!asst)
        asst = {
          id: mkId("msg", ts),
          time: { created: ts },
          type: "assistant",
          agent: "build",
          model,
          content: [],
          finish: "stop",
          rawFinish: "end_turn",
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }
      asst.content.push(...parts)
    }
  }
  flush()
  const created = messages[0]?.time.created ?? Date.now()
  return {
    info: {
      id: mkId("ses", created),
      projectID: o.projectID,
      agent: "build",
      model,
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      outcome: "succeeded",
      time: { created, updated: ts, busy: ts, idle: ts, viewed: ts },
      title: s.title,
      location: { directory: o.directory },
    },
    messages,
  }
}

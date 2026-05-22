import type { Plugin } from "@opencode-ai/plugin"
import * as fs from "node:fs"
import * as path from "node:path"
import * as crypto from "node:crypto"

// ── JSONL Output Records ────────────────────────────────────────────────────────

interface TurnStartRecord {
  type: "turn_start"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  input: {
    system: string[]
    messages: MessageWithParts[]
  }
}

interface TurnCompleteRecord {
  type: "turn_complete"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  output: {
    message: MessageInfo
    parts: OutputPart[]
    retries?: RetryRecord[]
    error?: string
  }
}

// ── Supporting Types ────────────────────────────────────────────────────────────

interface MessageWithParts {
  info: {
    id: string
    sessionID: string
    role: "user" | "assistant"
    time: { created: number; completed?: number }
    agent?: string
    model?: { providerID: string; modelID: string }
    [key: string]: unknown
  }
  parts: Part[]
}

type Part = Record<string, unknown>

interface MessageInfo {
  id: string
  sessionID: string
  role: "assistant"
  model: { providerID: string; id: string; variant: string }
  agent: string
  tokens: {
    input: number
    output: number
    reasoning: number
    cache: { read: number; write: number }
  }
  cost: number
  finish: string
}

type OutputPart =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "tool-invocation"; tool: string; input: unknown; output?: unknown; state: string }

interface RetryRecord {
  attempt: number
  error: { message: string; statusCode?: number; isRetryable: boolean }
}

// ── Internal State Types ────────────────────────────────────────────────────────

interface ToolCallState {
  callID: string
  name: string
  input: unknown
  providerExecuted: boolean
  result?: unknown
  error?: unknown
}

interface ActiveTurn {
  startedAt: string
  model: { id: string; providerID: string; variant: string }
  agent: string
  snapshot?: string
  input: {
    system: string[]
    messages: unknown[]
  }
  text: string
  reasoningBlocks: Array<{ reasoningID: string; text: string }>
  toolCalls: Map<string, ToolCallState>
  retries: RetryRecord[]
}

interface SessionState {
  filePath: string
  pendingInput: {
    system: string[]
    messages: unknown[]
  } | null
  currentTurn: ActiveTurn | null
  conversationID: string
  turnIndex: number
  warnedNoEvents: boolean
}

// ── Constants & Helpers ─────────────────────────────────────────────────────────

const MAX_TEXT_LENGTH = 50_000
const sessions = new Map<string, SessionState>()

function truncate(text: string): string {
  if (text.length <= MAX_TEXT_LENGTH) return text
  return text.slice(0, MAX_TEXT_LENGTH) + `\n\n... [truncated ${text.length - MAX_TEXT_LENGTH} chars]`
}

function shortId(): string {
  return crypto.randomUUID().slice(0, 8)
}

function buildOutputParts(turn: ActiveTurn): OutputPart[] {
  const parts: OutputPart[] = []

  // Reasoning blocks (thinking parts) — may be multiple per turn
  for (const rb of turn.reasoningBlocks) {
    parts.push({ type: "thinking", text: truncate(rb.text) })
  }

  // Text output
  if (turn.text) {
    parts.push({ type: "text", text: truncate(turn.text) })
  }

  // Tool calls with results
  for (const [, tc] of turn.toolCalls) {
    const part: OutputPart & { type: "tool-invocation" } = {
      type: "tool-invocation",
      tool: tc.name,
      input: tc.input,
      state: tc.error ? "error" : tc.result ? "completed" : "pending",
    }
    if (tc.result) part.output = tc.result
    if (tc.error) part.output = tc.error
    parts.push(part)
  }

  return parts
}

// ── Plugin ─────────────────────────────────────────────────────────────────────

const plugin: Plugin = async (ctx) => {
  const logDir = path.join(ctx.directory, ".logs")
  fs.mkdirSync(logDir, { recursive: true })

  function getSession(sessionID: string): SessionState {
    let s = sessions.get(sessionID)
    if (!s) {
      const ts = new Date().toISOString().replace(/[:.]/g, "-")
      const safeID = sessionID.replace(/[^a-zA-Z0-9_-]/g, "_")
      const fp = path.join(logDir, `${safeID}_${ts}.jsonl`)
      s = {
        filePath: fp,
        pendingInput: null,
        currentTurn: null,
        conversationID: "",
        turnIndex: 0,
        warnedNoEvents: false,
      }
      sessions.set(sessionID, s)
    }
    return s
  }

  function writeLine(session: SessionState, record: TurnStartRecord | TurnCompleteRecord): void {
    try {
      fs.appendFileSync(session.filePath, JSON.stringify(record) + "\n", "utf-8")
    } catch {
      // never crash opencode over logging
    }
  }

  return {
    // ── Input: capture raw messages before each LLM call ───────────────────────
    // Preserves raw info + parts — NO simplification, no data loss.
    "experimental.chat.messages.transform": async (_input, output) => {
      const msgs = output.messages as Array<{
        info?: Record<string, unknown>
        parts?: Array<Record<string, unknown>>
      }>
      if (!msgs || msgs.length === 0) return
      const sid = msgs[0]?.info?.sessionID
      if (typeof sid !== "string" || !sid) return
      const session = getSession(sid)

      session.pendingInput = {
        system: session.pendingInput?.system ?? [],
        messages: msgs.map((msg) => ({
          info: msg.info ?? {},
          parts: msg.parts ?? [],
        })),
      }
    },

    // ── Input: capture system prompt ───────────────────────────────────────────
    "experimental.chat.system.transform": async (input, output) => {
      const sid = input.sessionID
      if (!sid) return
      const session = getSession(sid)
      if (!session.pendingInput) {
        session.pendingInput = { system: [], messages: [] }
      }
      session.pendingInput.system = [...output.system]
    },

    // ── Output: event-driven accumulation ──────────────────────────────────────
    event: async ({ event }) => {
      const evt = event as { type: string; properties?: Record<string, unknown> }
      const type = evt.type
      const data = evt.properties ?? {}

      // ── Compaction → new conversation boundary ──────────────────────────────
      if (type === "session.next.compaction.started") {
        const sid = data.sessionID as string | undefined
        if (!sid) return
        const session = getSession(sid)
        session.conversationID = shortId()
        session.turnIndex = 0
        return
      }

      // ── Step.Started → new turn begins ──────────────────────────────────────
      if (type === "session.next.step.started") {
        const sid = data.sessionID as string | undefined
        if (!sid) return
        const session = getSession(sid)
        if (!session.conversationID) session.conversationID = shortId()

        const m = data.model as { id?: string; providerID?: string; variant?: string } | undefined
        session.turnIndex++
        session.currentTurn = {
          startedAt: (data.timestamp as string) ?? new Date().toISOString(),
          model: {
            id: m?.id ?? "?",
            providerID: m?.providerID ?? "?",
            variant: m?.variant ?? "default",
          },
          agent: (data.agent as string) ?? "?",
          snapshot: data.snapshot as string | undefined,
          input: session.pendingInput ?? { system: [], messages: [] },
          text: "",
          reasoningBlocks: [],
          toolCalls: new Map(),
          retries: [],
        }

        // Write turn_start immediately
        writeLine(session, {
          type: "turn_start",
          timestamp: session.currentTurn.startedAt,
          sessionID: sid,
          conversationID: session.conversationID,
          turnIndex: session.turnIndex,
          input: {
            system: session.currentTurn.input.system,
            messages: session.currentTurn.input.messages as MessageWithParts[],
          },
        })
        session.pendingInput = null
        return
      }

      // ── Retried → accumulate retry info ─────────────────────────────────────
      if (type === "session.next.retried") {
        const sid = data.sessionID as string | undefined
        if (!sid) return
        const session = getSession(sid)
        if (!session.currentTurn) return
        session.currentTurn.retries.push({
          attempt: data.attempt as number,
          error: data.error as RetryRecord["error"],
        })
        return
      }

      // ── Only process output events if we have a sessionID ───────────────────
      const sid = data.sessionID as string | undefined
      if (!sid) return
      const session = getSession(sid)

      if (!session.currentTurn) {
        // We're getting events without a matching Step.Started →
        // warn once that the event system might not be fully wired.
        if (type.startsWith("session.next.") && !session.warnedNoEvents) {
          session.warnedNoEvents = true
          console.error(
            "[log-conversation] Received event without active turn." +
              " Make sure OPENCODE_EXPERIMENTAL_EVENT_SYSTEM=true is set.",
          )
        }
        return
      }

      const turn = session.currentTurn

      // ── Text.Ended → complete text output ───────────────────────────────────
      if (type === "session.next.text.ended") {
        turn.text = (data.text as string) ?? ""
        return
      }

      // ── Reasoning.Ended → complete reasoning block ──────────────────────────
      if (type === "session.next.reasoning.ended") {
        turn.reasoningBlocks.push({
          reasoningID: (data.reasoningID as string) ?? "?",
          text: (data.text as string) ?? "",
        })
        return
      }

      // ── Tool.Called → track tool call with args ─────────────────────────────
      if (type === "session.next.tool.called") {
        const callID = data.callID as string | undefined
        const name = data.tool as string | undefined
        if (!callID || !name) return
        const provider = data.provider as { executed?: boolean } | undefined
        turn.toolCalls.set(callID, {
          callID,
          name,
          input: data.input,
          providerExecuted: provider?.executed ?? false,
        })
        return
      }

      // ── Tool.Success → capture tool result ──────────────────────────────────
      if (type === "session.next.tool.success") {
        const callID = data.callID as string | undefined
        if (!callID) return
        const tc = turn.toolCalls.get(callID)
        if (tc) {
          tc.result = {
            structured: data.structured,
            content: data.content,
          }
        }
        return
      }

      // ── Tool.Failed → capture tool error ─────────────────────────────────────
      if (type === "session.next.tool.failed") {
        const callID = data.callID as string | undefined
        if (!callID) return
        const tc = turn.toolCalls.get(callID)
        if (tc) {
          tc.error = data.error
        }
        return
      }

      // ── Step.Ended / Step.Failed → write turn_complete ───────────────────────
      if (type === "session.next.step.ended" || type === "session.next.step.failed") {
        const isError = type === "session.next.step.failed"
        const tokens = data.tokens as
          | { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } }
          | undefined

        const record: TurnCompleteRecord = {
          type: "turn_complete",
          timestamp: new Date().toISOString(),
          sessionID: sid,
          conversationID: session.conversationID,
          turnIndex: session.turnIndex,
          output: {
            message: {
              id: (([...(turn.input.messages as MessageWithParts[])].reverse().find(m => m.info?.role === "assistant") as MessageWithParts | undefined)?.info?.id) ?? "",
              sessionID: sid,
              role: "assistant",
              model: turn.model,
              agent: turn.agent,
              tokens: isError
                ? { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }
                : {
                    input: tokens?.input ?? 0,
                    output: tokens?.output ?? 0,
                    reasoning: tokens?.reasoning ?? 0,
                    cache: {
                      read: tokens?.cache?.read ?? 0,
                      write: tokens?.cache?.write ?? 0,
                    },
                  },
              cost: isError ? 0 : ((data.cost as number) ?? 0),
              finish: isError ? "error" : ((data.finish as string) ?? "unknown"),
            },
            parts: buildOutputParts(turn),
            retries: turn.retries.length > 0 ? turn.retries : undefined,
            error: isError
              ? truncate(((data.error as { message?: string })?.message as string) ?? String(data.error ?? ""))
              : undefined,
          },
        }
        writeLine(session, record)
        session.currentTurn = null
      }
    },
  }
}

export default plugin

// ── Exported Types (for visualizer use) ─────────────────────────────────────────

export type { TurnStartRecord, TurnCompleteRecord }

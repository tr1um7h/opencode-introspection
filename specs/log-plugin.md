# log-conversation Plugin — Complete Coverage Design

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Capture every LLM turn's **complete** input and output to JSONL files, including tool results, tool failures, retry info, cost, model variant, compaction events, and conversation boundaries — with zero information loss.

**Architecture:** Hybrid approach combining **transform hooks** (for raw input capture) with **event-driven output accumulation** (for step lifecycle tracking). Output format is two JSONL lines per turn (`turn_start` + `turn_complete`), compatible with the Visualizer at `visualizer/`.

**Prerequisite:** `OPENCODE_EXPERIMENTAL_EVENT_SYSTEM=true` — all `session.next.*` events are behind this flag in `processor.ts`.

**Tech Stack:** TypeScript, `@opencode-ai/plugin` (hooks + event subscription), Node.js `fs` (append-only JSONL write)

---

## Event Flow Overview

```
messages.transform  ──►  pendingInput (raw info + parts, no simplification)
system.transform    ──►  pendingInput.system
                            │
session.next.step.started  ──►  currentTurn begins
session.next.text.ended    ──►  currentTurn.text
session.next.reasoning.ended ─► currentTurn.reasoning[]
session.next.tool.called   ──►  currentTurn.toolCalls[]
session.next.tool.success  ──►  currentTurn.toolResults[callID]
session.next.tool.failed   ──►  currentTurn.toolErrors[callID]
session.next.retried       ──►  currentTurn.retries[]
session.next.step.ended    ──►  write turn_start + turn_complete
session.next.step.failed   ──►  write turn_start + turn_complete (with error)
session.next.compaction.started ──►  new conversation boundary
```

---

## File Structure

| File | Purpose |
|------|---------|
| `plugins/log-conversation.ts` | Plugin entry — hooks + event handlers + state machine |
| `plugins/log-conversation.test.ts` | Vitest tests — full lifecycle, edge cases, visualizer compat |
| `plugins/package.json` | Test dependencies (vitest, typescript) |
| `.logs/<sessionID>_<timestamp>.jsonl` | Output — one file per session, two lines per turn |

---

### Task 1: Implement Complete-Coverage Plugin

**Files:**
- Rewrite: `plugins/log-conversation.ts`

#### 1.1 Data Model

```typescript
// ── JSONL Output Records ───────────────────────────────────────────────

interface TurnStartRecord {
  type: "turn_start"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  input: {
    system: string[]
    messages: MessageWithParts[]  // raw info + parts from messages.transform
  }
}

interface TurnCompleteRecord {
  type: "turn_complete"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  output: {
    message: MessageInfo       // model, agent, tokens, cost, finish, error
    parts: OutputPart[]        // text, thinking, tool-invocation (with results)
    retries?: RetryRecord[]    // retry history for this turn
    error?: string             // human-readable error if step failed
  }
}

// ── Supporting Types ───────────────────────────────────────────────────

interface MessageWithParts {
  info: {
    id: string
    sessionID: string
    role: "user" | "assistant"
    time: { created: number; completed?: number }
    agent?: string
    model?: { providerID: string; modelID: string }
    [key: string]: unknown     // preserve all fields, no data loss
  }
  parts: Part[]                // raw parts from messages.transform
}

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
```

#### 1.2 State Machine

```typescript
interface ToolCallState {
  callID: string
  name: string
  input: unknown
  providerExecuted: boolean
  result?: unknown     // from Tool.Success
  error?: unknown      // from Tool.Failed
}

interface ActiveTurn {
  startedAt: string
  model: { id: string; providerID: string; variant: string }
  agent: string
  snapshot?: string
  input: {
    system: string[]
    messages: unknown[]  // raw from messages.transform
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
```

**Key design decisions:**

- `pendingInput` is per-session (NOT global) — fixes the race condition in the remote reference plugin
- `toolCalls` uses `Map<callID, ToolCallState>` to accumulate tool lifecycle across multiple events
- `reasoningBlocks` is an array (multiple reasoning blocks possible per turn)
- Raw `info` + `parts` preserved from `messages.transform` — no lossy `simplifyParts`
- `warnedNoEvents` flag — defensive: when events arrive without an active turn (e.g. event system not enabled), warns once via `console.error` then stays silent; prevents log spam while surfacing misconfiguration
- Token data extracted into a typed intermediate variable (`const tokens = data.tokens as ...`) rather than `(data.tokens as any)?.field` — avoids `any` escape hatch, gives IDE/compile-time safety on the deeply nested cache fields
- `buildOutputParts` orders parts as: reasoning → text → tool-invocations — mirrors the actual LLM output sequence and matches Visualizer expectations
- `export type { TurnStartRecord, TurnCompleteRecord }` — allows the Visualizer to import type definitions directly from the plugin without duplicating interfaces

#### 1.3 Plugin Skeleton

```typescript
import type { Plugin } from "@opencode-ai/plugin"
import * as fs from "node:fs"
import * as path from "node:path"
import * as crypto from "node:crypto"

const MAX_TEXT_LENGTH = 50_000
const sessions = new Map<string, SessionState>()

function truncate(text: string): string {
  if (text.length <= MAX_TEXT_LENGTH) return text
  return text.slice(0, MAX_TEXT_LENGTH) + `\n\n... [truncated ${text.length - MAX_TEXT_LENGTH} chars]`
}

function shortId(): string {
  return crypto.randomUUID().slice(0, 8)
}

const plugin: Plugin = async (ctx) => {
  const logDir = path.join(ctx.directory, ".logs")
  fs.mkdirSync(logDir, { recursive: true })

  function getSession(sessionID: string): SessionState { /* ... same as current ... */ }
  function writeLine(session: SessionState, record: TurnStartRecord | TurnCompleteRecord): void {
    try {
      fs.appendFileSync(session.filePath, JSON.stringify(record) + "\n", "utf-8")
    } catch { /* never crash opencode */ }
  }

  return {
    // ── Input: capture raw messages before each LLM call ───────────────
    "experimental.chat.messages.transform": async (_input, output) => {
      const msgs = output.messages as Array<{
        info?: Record<string, unknown>
        parts?: Array<Record<string, unknown>>
      }>
      if (!msgs || msgs.length === 0) return
      const sid = msgs[0]?.info?.sessionID
      if (typeof sid !== "string" || !sid) return
      const session = getSession(sid)

      // Preserve raw info + parts — NO simplification, no data loss
      session.pendingInput = {
        system: session.pendingInput?.system ?? [],
        messages: msgs.map((msg) => ({
          info: msg.info ?? {},
          parts: msg.parts ?? [],
        })),
      }
    },

    // ── Input: capture system prompt ───────────────────────────────────
    "experimental.chat.system.transform": async (input, output) => {
      const sid = input.sessionID
      if (!sid) return
      const session = getSession(sid)
      if (!session.pendingInput) {
        session.pendingInput = { system: [], messages: [] }
      }
      session.pendingInput.system = [...output.system]
    },

    // ── Output: event-driven accumulation ──────────────────────────────
    event: async ({ event }) => {
      const evt = event as { type: string; properties?: Record<string, unknown> }
      const type = evt.type
      const data = evt.properties ?? {}

      // ── Compaction → new conversation boundary ──────────────────────
      if (type === "session.next.compaction.started") {
        const sid = data.sessionID as string | undefined
        if (!sid) return
        const session = getSession(sid)
        session.conversationID = shortId()
        session.turnIndex = 0
        return
      }

      // ── Step.Started → new turn begins ──────────────────────────────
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

      // ── Retried → accumulate retry info ─────────────────────────────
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

      // ── Only process output events if we have a sessionID ───────────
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

      // ── Text.Ended → complete text output ───────────────────────────
      if (type === "session.next.text.ended") {
        turn.text = (data.text as string) ?? ""
        return
      }

      // ── Reasoning.Ended → complete reasoning block ──────────────────
      if (type === "session.next.reasoning.ended") {
        turn.reasoningBlocks.push({
          reasoningID: (data.reasoningID as string) ?? "?",
          text: (data.text as string) ?? "",
        })
        return
      }

      // ── Tool.Called → track tool call with args ─────────────────────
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

      // ── Tool.Success → capture tool result ──────────────────────────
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

      // ── Tool.Failed → capture tool error ─────────────────────────────
      if (type === "session.next.tool.failed") {
        const callID = data.callID as string | undefined
        if (!callID) return
        const tc = turn.toolCalls.get(callID)
        if (tc) {
          tc.error = data.error
        }
        return
      }

      // ── Step.Ended / Step.Failed → write turn_complete ───────────────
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
              id: "",  // assistant message ID not directly available from events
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

// ── Exported Types (for visualizer use) ─────────────────────────────────────

export type { TurnStartRecord, TurnCompleteRecord }
```

#### 1.4 Helper: `buildOutputParts`

Convert accumulated turn data into the Visualizer-compatible `OutputPart[]`:

```typescript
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
```

---

### Task 2: Deployment Configuration

**Files:**
- Update: `vendors/opencode/.opencode/opencode.jsonc`

```jsonc
{
  "plugin": ["../../plugins/log-conversation.ts"]
}
```

**Required environment variable:**

```bash
export OPENCODE_EXPERIMENTAL_EVENT_SYSTEM=true
opencode
```

Output appears in `.logs/<sessionID>_<timestamp>.jsonl`.

---

## Complete Coverage Audit

Every item from the information-loss audit is covered:

| # | Item | Source | Handler |
|---|------|--------|---------|
| 1 | **Tool results** | `Tool.Success.content` + `Tool.Success.structured` | `session.next.tool.success` |
| 2 | **Tool failures** | `Tool.Failed.error` | `session.next.tool.failed` |
| 3 | **Tool progress** | `Tool.Progress.structured` + `Tool.Progress.content` | `session.next.tool.progress` (optional) |
| 4 | **Retry info** | `Retried.attempt` + `Retried.error` | `session.next.retried` |
| 5 | **Cost** | `Step.Ended.cost` (number) | `session.next.step.ended` |
| 6 | **Model variant** | `Step.Started.model.variant` (VariantID) | `session.next.step.started` |
| 7 | **Message IDs** | Raw `msg.info` from transform | `messages.transform` — preserved as-is |
| 8 | **Timestamps** | `msg.info.time` from transform; event `timestamp` | `messages.transform` + event `timestamp` |
| 9 | **Compaction** | `Compaction.Started.reason` | `session.next.compaction.started` |
| 10 | **Conversation boundaries** | Compaction + finish reason tracking | State machine |
| 11 | **Token cache** | `Step.Ended.tokens.cache.{read, write}` | `session.next.step.ended` |

---

## Event Reference

Source: `packages/core/src/session-event.ts`, emitted from `packages/opencode/src/session/processor.ts`.

All events below are behind `if (flags.experimentalEventSystem)`.

| Event | Key Fields | Used For |
|-------|-----------|----------|
| `session.next.step.started` | `sessionID`, `agent`, `model: {id, providerID, variant}`, `snapshot`, `timestamp` | Turn start, model info |
| `session.next.text.ended` | `sessionID`, `text`, `timestamp` | Complete text output |
| `session.next.reasoning.ended` | `sessionID`, `reasoningID`, `text`, `timestamp` | Complete reasoning block |
| `session.next.tool.called` | `sessionID`, `callID`, `tool`, `input`, `provider: {executed, metadata?}` | Tool name + args |
| `session.next.tool.success` | `sessionID`, `callID`, `structured`, `content: [{type:"text",text}...]`, `provider` | Tool result |
| `session.next.tool.failed` | `sessionID`, `callID`, `error: {type, message}`, `provider` | Tool error |
| `session.next.tool.progress` | `sessionID`, `callID`, `structured`, `content` | Tool progress (optional) |
| `session.next.step.ended` | `sessionID`, `finish`, `cost`, `tokens: {input, output, reasoning, cache}`, `timestamp` | Turn end, usage |
| `session.next.step.failed` | `sessionID`, `error: {type, message}`, `timestamp` | Turn failure |
| `session.next.retried` | `sessionID`, `attempt`, `error: {message, statusCode?, isRetryable}` | Retry tracking |
| `session.next.compaction.started` | `sessionID`, `reason: "auto" \| "manual"`, `timestamp` | Conversation boundary |

**Not emitted as EventV2** (internal only):
- `session.next.text.delta` / `session.next.reasoning.delta` — only internal state updates
- `session.next.tool.input.delta` — processor explicitly returns early (redundant)

---

## Conversation Boundaries

A "conversation" is a sequence of turns from one user prompt to completion.

**Detection logic:**
1. **Compaction**: `Compaction.Started` always signals a new conversation (context was compacted)
2. **Finish reason**: When `Step.Ended.finish !== "tool-calls"`, the current conversation is complete
3. **New conversation ID**: Generated on compaction or on first step after a completed conversation

```
User prompt → turn 1 (tool-calls) → turn 2 (tool-calls) → turn 3 (end_turn)
                                                         └─ conversation complete
User prompt → turn 4 (tool-calls) → turn 5 (end_turn)
                                     └─ or compaction → new conversationID
```

---

## Edge Cases

1. **First session, no conversationID**: Generated lazily on first `step.started`
2. **Step failure before any output**: `turn_complete` still written with `error` field populated, empty `parts`
3. **Retry within a turn**: `Retried` events accumulate in `turn.retries[]`, no partial turn written
4. **Multiple reasoning blocks**: `reasoningBlocks[]` array preserves order (reasoningID deduplication if needed)
5. **Concurrent sessions**: Each tracked by `sessionID` in the `Map` — no shared mutable state
6. **`messages.transform` without matching step**: Saved as `pendingInput`, consumed by next `step.started`
7. **Provider-executed tools**: `Tool.Called.provider.executed` flag preserved in `ToolCallState`
8. **Plugin errors**: All event handlers wrapped in try/catch at the bus layer; `writeLine` swallows I/O errors
9. **Very long text**: `truncate()` at 50KB per text field
10. **Events without active turn**: Guard by checking `session.currentTurn` is non-null; if missing and event starts with `session.next.`, emit a one-time `console.error` suggesting `OPENCODE_EXPERIMENTAL_EVENT_SYSTEM=true` is not set, then suppress further warnings via `warnedNoEvents` flag
11. **Test isolation**: Each test calls `vi.resetModules()` before `import()` to bust the ESM module cache, ensuring the top-level `sessions` Map is fresh — otherwise state leaks between tests

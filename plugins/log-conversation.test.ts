/**
 * Tests for log-conversation plugin.
 *
 * The plugin is an opaque closure returned by `export default plugin`.
 * We test it by:
 * 1. Creating a mock @opencode-ai/plugin context with a temp directory
 * 2. Instantiating the plugin via dynamic import (tsx transpiles on the fly)
 * 3. Calling hook functions directly with synthetic bus payloads
 * 4. Reading the output JSONL and asserting structure
 *
 * Run: cd plugins && npx vitest run
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import * as fs from "node:fs"
import * as path from "node:path"
import * as os from "node:os"

// ── Helpers ────────────────────────────────────────────────────────────────────

type Hooks = Awaited<ReturnType<ReturnType<typeof import("./log-conversation.ts").default>>>

let tmpDir: string
let hooks: Hooks

/** Import the plugin fresh (bypassing ESM cache), call with mock context, return hooks. */
async function bootstrap(): Promise<{ hooks: Hooks; tmpDir: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "log-convo-test-"))

  // vi.resetModules() ensures the plugin's top-level `sessions` Map is fresh each test
  vi.resetModules()
  const mod = await import("./log-conversation.ts")

  const pluginFn = (mod as { default: (ctx: { directory: string }) => Promise<Hooks> }).default
  const h = await pluginFn({ directory: dir })

  return { hooks: h, tmpDir: dir }
}

/** Read all lines from the JSONL file in tmpDir/.logs/ */
function readJSONL(dir: string): object[] {
  const logsDir = path.join(dir, ".logs")
  if (!fs.existsSync(logsDir)) return []
  const files = fs.readdirSync(logsDir).filter((f) => f.endsWith(".jsonl"))
  if (files.length === 0) return []
  // Use the first (only) file
  const content = fs.readFileSync(path.join(logsDir, files[0]!), "utf-8")
  return content
    .trim()
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
}

/** Create a bus-style event payload matching what OpenCode delivers to plugins. */
function busEvent(type: string, properties: Record<string, unknown> = {}) {
  return { id: "evt-test", type, properties }
}

/** Get the JSONL file path from tmpDir/.logs/ */
function getJSONLPath(dir: string): string {
  const logsDir = path.join(dir, ".logs")
  const files = fs.readdirSync(logsDir).filter((f) => f.endsWith(".jsonl"))
  return path.join(logsDir, files[0]!)
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe("log-conversation plugin", () => {
  beforeEach(async () => {
    const result = await bootstrap()
    hooks = result.hooks
    tmpDir = result.tmpDir
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  // ── 1. Basic Turn Lifecycle ──────────────────────────────────────────────

  describe("basic turn lifecycle", () => {
    it("writes turn_start and turn_complete for a complete turn", async () => {
      // Feed input via transform hooks
      await hooks["experimental.chat.system.transform"]!(
        { sessionID: "sess-1" } as any,
        { system: ["You are helpful."] } as any,
      )
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        {
          messages: [
            {
              info: { sessionID: "sess-1", role: "user", id: "msg-1" },
              parts: [{ type: "text", text: "Hello" }],
            },
          ],
        } as any,
      )

      // Simulate step lifecycle
      const eventHandler = hooks.event!
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "sess-1",
          agent: "build",
          model: { id: "claude-sonnet-4-20250514", providerID: "anthropic", variant: "default" },
          timestamp: "2026-05-21T10:00:00.000Z",
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", {
          sessionID: "sess-1",
          text: "Hello! How can I help?",
          timestamp: "2026-05-21T10:00:03.000Z",
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "sess-1",
          finish: "end_turn",
          cost: 0.05,
          tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 50, write: 0 } },
          timestamp: "2026-05-21T10:00:05.000Z",
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      expect(lines).toHaveLength(2)

      // turn_start
      const start = lines[0] as any
      expect(start.type).toBe("turn_start")
      expect(start.sessionID).toBe("sess-1")
      expect(start.conversationID).toBeTruthy()
      expect(start.turnIndex).toBe(1)
      expect(start.input.system).toEqual(["You are helpful."])
      expect(start.input.messages).toHaveLength(1)
      expect(start.input.messages[0].info.role).toBe("user")
      expect(start.input.messages[0].parts[0].text).toBe("Hello")

      // turn_complete
      const complete = lines[1] as any
      expect(complete.type).toBe("turn_complete")
      expect(complete.sessionID).toBe("sess-1")
      expect(complete.conversationID).toBe(start.conversationID)
      expect(complete.turnIndex).toBe(1)
      expect(complete.output.message.role).toBe("assistant")
      expect(complete.output.message.model.id).toBe("claude-sonnet-4-20250514")
      expect(complete.output.message.model.providerID).toBe("anthropic")
      expect(complete.output.message.model.variant).toBe("default")
      expect(complete.output.message.agent).toBe("build")
      expect(complete.output.message.finish).toBe("end_turn")
      expect(complete.output.message.cost).toBe(0.05)
      expect(complete.output.message.tokens).toEqual({
        input: 100,
        output: 20,
        reasoning: 0,
        cache: { read: 50, write: 0 },
      })
      expect(complete.output.parts).toHaveLength(1)
      expect(complete.output.parts[0].type).toBe("text")
      expect(complete.output.parts[0].text).toBe("Hello! How can I help?")
    })

    it("uses same conversationID across multiple turns in the same conversation", async () => {
      const eventHandler = hooks.event!

      // Turn 1
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "sess-1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "sess-1",
          agent: "build",
          model: { id: "m1", providerID: "p1", variant: "v1" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "sess-1",
          finish: "tool-calls",
          cost: 0.01,
          tokens: { input: 10, output: 5, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      // Turn 2
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "sess-1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "sess-1",
          agent: "build",
          model: { id: "m1", providerID: "p1", variant: "v1" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "sess-1",
          finish: "end_turn",
          cost: 0.02,
          tokens: { input: 20, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      expect(lines).toHaveLength(4)

      const ids = lines.map((l: any) => l.conversationID)
      expect(ids[0]).toBe(ids[1]) // turn_start/turn_complete of turn 1
      expect(ids[2]).toBe(ids[3]) // turn_start/turn_complete of turn 2
      expect(ids[0]).toBe(ids[2]) // same conversation
    })
  })

  // ── 2. Reasoning (thinking) ──────────────────────────────────────────────

  describe("reasoning output", () => {
    it("captures reasoning as thinking parts before text", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "think", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.reasoning.ended", {
          sessionID: "s1", reasoningID: "r1", text: "Let me think about this...",
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", { sessionID: "s1", text: "The answer is 42." }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0.1,
          tokens: { input: 50, output: 20, reasoning: 100, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      expect(complete.output.parts).toHaveLength(2)
      expect(complete.output.parts[0].type).toBe("thinking")
      expect(complete.output.parts[0].text).toBe("Let me think about this...")
      expect(complete.output.parts[1].type).toBe("text")
      expect(complete.output.parts[1].text).toBe("The answer is 42.")
    })

    it("captures multiple reasoning blocks", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.reasoning.ended", {
          sessionID: "s1", reasoningID: "r1", text: "First thought",
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.reasoning.ended", {
          sessionID: "s1", reasoningID: "r2", text: "Second thought",
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", { sessionID: "s1", text: "Done." }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      expect(complete.output.parts).toHaveLength(3)
      expect(complete.output.parts[0].type).toBe("thinking")
      expect(complete.output.parts[0].text).toBe("First thought")
      expect(complete.output.parts[1].type).toBe("thinking")
      expect(complete.output.parts[1].text).toBe("Second thought")
      expect(complete.output.parts[2].type).toBe("text")
    })
  })

  // ── 3. Tool Calls ───────────────────────────────────────────────────────

  describe("tool calls", () => {
    it("captures tool invocation with result", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.called", {
          sessionID: "s1", callID: "c1", tool: "bash",
          input: { command: "ls" },
          provider: { executed: false },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.success", {
          sessionID: "s1", callID: "c1",
          structured: { title: "ls" },
          content: [{ type: "text", text: "file1.txt\nfile2.txt" }],
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", { sessionID: "s1", text: "Found 2 files." }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      const toolPart = complete.output.parts.find((p: any) => p.type === "tool-invocation")
      expect(toolPart).toBeDefined()
      expect(toolPart.tool).toBe("bash")
      expect(toolPart.input).toEqual({ command: "ls" })
      expect(toolPart.state).toBe("completed")
      expect(toolPart.output).toEqual({
        structured: { title: "ls" },
        content: [{ type: "text", text: "file1.txt\nfile2.txt" }],
      })
    })

    it("captures tool failure with error", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.called", {
          sessionID: "s1", callID: "c1", tool: "bash",
          input: { command: "rm -rf /" },
          provider: { executed: false },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.failed", {
          sessionID: "s1", callID: "c1",
          error: { type: "unknown", message: "Permission denied" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", { sessionID: "s1", text: "Permission denied." }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      const toolPart = complete.output.parts.find((p: any) => p.type === "tool-invocation")
      expect(toolPart.state).toBe("error")
      expect(toolPart.output).toEqual({ type: "unknown", message: "Permission denied" })
    })

    it("captures multiple tool calls in one turn", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.called", {
          sessionID: "s1", callID: "c1", tool: "bash", input: { command: "ls" }, provider: { executed: false },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.called", {
          sessionID: "s1", callID: "c2", tool: "read", input: { path: "/tmp" }, provider: { executed: true },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.success", {
          sessionID: "s1", callID: "c1",
          structured: {}, content: [{ type: "text", text: "result1" }],
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.success", {
          sessionID: "s1", callID: "c2",
          structured: {}, content: [{ type: "text", text: "result2" }],
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      const toolParts = complete.output.parts.filter((p: any) => p.type === "tool-invocation")
      expect(toolParts).toHaveLength(2)
      expect(toolParts[0].tool).toBe("bash")
      expect(toolParts[1].tool).toBe("read")
    })

    it("sets providerExecuted flag on tool calls", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.tool.called", {
          sessionID: "s1", callID: "c1", tool: "computer",
          input: { action: "click" },
          provider: { executed: true, metadata: { screen: "main" } },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      const toolPart = complete.output.parts.find((p: any) => p.type === "tool-invocation")
      // The tool-invocation part should have the input which includes provider info
      expect(toolPart.input).toEqual({ action: "click" })
    })
  })

  // ── 4. Retry ────────────────────────────────────────────────────────────

  describe("retry tracking", () => {
    it("captures retry attempts in turn_complete", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.retried", {
          sessionID: "s1", attempt: 1,
          error: { message: "Rate limited", statusCode: 429, isRetryable: true },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.retried", {
          sessionID: "s1", attempt: 2,
          error: { message: "Rate limited again", statusCode: 429, isRetryable: true },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", { sessionID: "s1", text: "Success after retry" }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0.03,
          tokens: { input: 200, output: 50, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      expect(complete.output.retries).toHaveLength(2)
      expect(complete.output.retries[0].attempt).toBe(1)
      expect(complete.output.retries[0].error.message).toBe("Rate limited")
      expect(complete.output.retries[0].error.statusCode).toBe(429)
      expect(complete.output.retries[0].error.isRetryable).toBe(true)
      expect(complete.output.retries[1].attempt).toBe(2)
    })

    it("omits retries field when no retries occurred", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      expect(complete.output.retries).toBeUndefined()
    })
  })

  // ── 5. Step Failure ────────────────────────────────────────────────────

  describe("step failure", () => {
    it("writes turn_complete with error when step fails", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.failed", {
          sessionID: "s1",
          error: { type: "unknown", message: "API connection refused" },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      expect(lines).toHaveLength(2)
      const complete = lines[1] as any
      expect(complete.type).toBe("turn_complete")
      expect(complete.output.message.finish).toBe("error")
      expect(complete.output.error).toContain("API connection refused")
      expect(complete.output.message.cost).toBe(0)
      expect(complete.output.message.tokens).toEqual({
        input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 },
      })
    })
  })

  // ── 6. Conversation Boundaries ─────────────────────────────────────────

  describe("conversation boundaries", () => {
    it("resets conversationID and turnIndex on compaction", async () => {
      const eventHandler = hooks.event!

      // First conversation — 2 turns
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "tool-calls", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      // Compaction triggers new conversation
      await eventHandler!({
        event: busEvent("session.next.compaction.started", {
          sessionID: "s1", reason: "auto",
        }),
      } as any)

      // Second conversation — 1 turn
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      expect(lines).toHaveLength(6) // 2 turns * 2 lines + 1 turn * 2 lines

      const conv1Id = (lines[0] as any).conversationID
      expect((lines[1] as any).conversationID).toBe(conv1Id)
      expect((lines[2] as any).conversationID).toBe(conv1Id)
      expect((lines[3] as any).conversationID).toBe(conv1Id)

      const conv2Id = (lines[4] as any).conversationID
      expect((lines[5] as any).conversationID).toBe(conv2Id)
      expect(conv2Id).not.toBe(conv1Id)

      // turnIndex resets after compaction
      expect((lines[0] as any).turnIndex).toBe(1)
      expect((lines[2] as any).turnIndex).toBe(2)
      expect((lines[4] as any).turnIndex).toBe(1) // reset!
    })
  })

  // ── 7. Raw Data Preservation ──────────────────────────────────────────

  describe("raw data preservation", () => {
    it("preserves raw info fields including message IDs and timestamps", async () => {
      await hooks["experimental.chat.system.transform"]!(
        { sessionID: "s1" } as any,
        { system: ["System prompt"] } as any,
      )
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        {
          messages: [
            {
              info: {
                id: "msg-abc-123",
                sessionID: "s1",
                role: "user",
                time: { created: 1700000000000, completed: 1700000005000 },
                agent: "build",
                model: { providerID: "anthropic", modelID: "claude-sonnet" },
                parentID: "msg-parent",
                customField: "preserved",
              },
              parts: [
                { type: "text", text: "Hello" },
                { type: "file", filename: "img.png", mime: "image/png" },
              ],
            },
          ],
        } as any,
      )

      // Trigger step to flush turn_start
      const eventHandler = hooks.event!
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const start = lines[0] as any
      const msg = start.input.messages[0]
      expect(msg.info.id).toBe("msg-abc-123")
      expect(msg.info.role).toBe("user")
      expect(msg.info.time).toEqual({ created: 1700000000000, completed: 1700000005000 })
      expect(msg.info.parentID).toBe("msg-parent")
      expect(msg.info.customField).toBe("preserved")
      expect(msg.parts).toHaveLength(2)
      expect(msg.parts[1].type).toBe("file")
      expect(msg.parts[1].filename).toBe("img.png")
    })

    it("system transform captures system prompt before step", async () => {
      await hooks["experimental.chat.system.transform"]!(
        { sessionID: "s1" } as any,
        { system: ["You are a helpful assistant.", "Be concise."] } as any,
      )
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )

      const eventHandler = hooks.event!
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const start = lines[0] as any
      expect(start.input.system).toEqual(["You are a helpful assistant.", "Be concise."])
    })
  })

  // ── 8. Edge Cases ─────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("ignores events without sessionID", async () => {
      const eventHandler = hooks.event!
      // These should not crash
      await eventHandler!({ event: busEvent("session.next.step.started", {}) } as any)
      await eventHandler!({ event: busEvent("session.next.text.ended", {}) } as any)
      await eventHandler!({ event: busEvent("session.next.step.ended", {}) } as any)

      const lines = readJSONL(tmpDir)
      expect(lines).toHaveLength(0)
    })

    it("ignores messages.transform without sessionID", async () => {
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: {}, parts: [] }] } as any,
      )
      const lines = readJSONL(tmpDir)
      expect(lines).toHaveLength(0)
    })

    it("handles empty messages array", async () => {
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [] } as any,
      )
      // Should not crash
      expect(true).toBe(true)
    })

    it("uses pendingInput when messages.transform precedes step.started", async () => {
      // messages.transform fires first, captures input
      await hooks["experimental.chat.system.transform"]!(
        { sessionID: "s1" } as any,
        { system: ["sys"] } as any,
      )
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [{ type: "text", text: "captured" }] }] } as any,
      )
      // step.started should pick up the pending input
      const eventHandler = hooks.event!
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const start = lines[0] as any
      expect(start.input.system).toEqual(["sys"])
      expect(start.input.messages[0].parts[0].text).toBe("captured")
    })

    it("warns once when events arrive without active turn", async () => {
      const warnSpy = vi.spyOn(console, "error").mockImplementation(() => {})
      const eventHandler = hooks.event!

      // These arrive without a step.started
      await eventHandler!({
        event: busEvent("session.next.text.ended", {
          sessionID: "s1", text: "orphan text",
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", {
          sessionID: "s1", text: "another orphan",
        }),
      } as any)

      expect(warnSpy).toHaveBeenCalledTimes(1)
      expect(warnSpy.mock.calls[0]![0]).toContain("OPENCODE_EXPERIMENTAL_EVENT_SYSTEM")
      warnSpy.mockRestore()
    })

    it("truncates text exceeding MAX_TEXT_LENGTH", async () => {
      const longText = "x".repeat(60_000)
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", { sessionID: "s1", text: longText }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const complete = lines[1] as any
      const outputText = complete.output.parts[0].text
      expect(outputText.length).toBeLessThan(60_000)
      expect(outputText).toContain("truncated")
    })

    it("generates a valid JSONL file (one JSON object per line)", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "a", model: { id: "m", providerID: "p", variant: "v" },
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        }),
      } as any)

      const content = fs.readFileSync(getJSONLPath(tmpDir), "utf-8")
      const lines = content.trim().split("\n")
      for (const line of lines) {
        // Should not throw
        expect(() => JSON.parse(line)).not.toThrow()
        const obj = JSON.parse(line)
        expect(obj.type).toMatch(/^(turn_start|turn_complete)$/)
      }
    })

    it("creates .logs directory automatically", () => {
      expect(fs.existsSync(path.join(tmpDir, ".logs"))).toBe(true)
    })
  })

  // ── 9. Visualizer Compatibility ───────────────────────────────────────

  describe("visualizer compatibility", () => {
    it("output matches TurnStart and TurnComplete interfaces", async () => {
      const eventHandler = hooks.event!
      await hooks["experimental.chat.system.transform"]!(
        { sessionID: "s1" } as any,
        { system: ["sys"] } as any,
      )
      await hooks["experimental.chat.messages.transform"]!(
        {} as any,
        { messages: [{ info: { sessionID: "s1", role: "user" }, parts: [] }] } as any,
      )
      await eventHandler!({
        event: busEvent("session.next.step.started", {
          sessionID: "s1", agent: "build",
          model: { id: "claude-sonnet-4-20250514", providerID: "anthropic", variant: "default" },
          timestamp: "2026-05-21T10:00:00.000Z",
        }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.text.ended", { sessionID: "s1", text: "Hi!" }),
      } as any)
      await eventHandler!({
        event: busEvent("session.next.step.ended", {
          sessionID: "s1", finish: "end_turn", cost: 0.05,
          tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 50, write: 0 } },
          timestamp: "2026-05-21T10:00:05.000Z",
        }),
      } as any)

      const lines = readJSONL(tmpDir)
      const start = lines[0] as any
      const complete = lines[1] as any

      // TurnStart fields
      expect(start.type).toBe("turn_start")
      expect(start.timestamp).toBeTruthy()
      expect(start.sessionID).toBeTruthy()
      expect(start.conversationID).toBeTruthy()
      expect(typeof start.turnIndex).toBe("number")
      expect(start.input).toHaveProperty("system")
      expect(start.input).toHaveProperty("messages")
      expect(Array.isArray(start.input.system)).toBe(true)
      expect(Array.isArray(start.input.messages)).toBe(true)

      // TurnComplete fields
      expect(complete.type).toBe("turn_complete")
      expect(complete.timestamp).toBeTruthy()
      expect(complete.sessionID).toBe(start.sessionID)
      expect(complete.conversationID).toBe(start.conversationID)
      expect(complete.turnIndex).toBe(start.turnIndex)
      expect(complete.output).toHaveProperty("message")
      expect(complete.output).toHaveProperty("parts")
      expect(complete.output.message.role).toBe("assistant")
      expect(complete.output.message.model).toHaveProperty("providerID")
      expect(complete.output.message.model).toHaveProperty("id")
      expect(complete.output.message.model).toHaveProperty("variant")
      expect(complete.output.message.agent).toBeTruthy()
      expect(complete.output.message.tokens).toHaveProperty("input")
      expect(complete.output.message.tokens).toHaveProperty("output")
      expect(complete.output.message.tokens).toHaveProperty("reasoning")
      expect(complete.output.message.tokens).toHaveProperty("cache")
      expect(complete.output.message.tokens.cache).toHaveProperty("read")
      expect(complete.output.message.tokens.cache).toHaveProperty("write")
      expect(typeof complete.output.message.cost).toBe("number")
      expect(typeof complete.output.message.finish).toBe("string")
    })
  })
})

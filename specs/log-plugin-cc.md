# log-conversation Plugin — Claude Code Design

> **Status:** Design Document
> **Goal:** Capture every LLM turn's **complete** input and output to JSONL files for Claude Code, matching the coverage of the OpenCode implementation.

---

## Executive Summary

This document analyzes the feasibility of implementing the `log-conversation` plugin for Claude Code, comparing it with the existing OpenCode implementation.

### Key Findings

| Aspect | OpenCode | Claude Code |
|--------|----------|-------------|
| **Plugin System** | TypeScript plugins with direct event access | Shell/HTTP/Agent hooks (external processes) |
| **Message Transform Hooks** | ✅ `experimental.chat.messages.transform` | ❌ Not available |
| **Event System** | ✅ Fine-grained LLM events (`session.next.*`) | ❌ No programmatic access |
| **Hook Events** | Transform hooks + event subscription | 25 hook events (external process only) |
| **Transcript Access** | Via plugin API | Direct JSONL file read |
| **Modification Required** | None | Likely core modifications needed |

### Coverage Comparison

| Data Point | OpenCode | Claude Code (Hooks Only) | Claude Code (Core Mod) |
|------------|----------|--------------------------|------------------------|
| Tool results | ✅ `session.next.tool.success` | ❌ Only PostToolUse (no result) | ✅ Via interception |
| Tool failures | ✅ `session.next.tool.failed` | ⚠️ PostToolUseFailure (partial) | ✅ Via interception |
| Retry info | ✅ `session.next.retried` | ❌ Not exposed | ✅ Via interception |
| Cost | ✅ `session.next.step.ended.cost` | ❌ Not exposed | ✅ Via interception |
| Model variant | ✅ `session.next.step.started.model.variant` | ❌ Not exposed | ✅ Via interception |
| Token cache | ✅ `session.next.step.ended.tokens.cache` | ❌ Not exposed | ✅ Via interception |
| System prompt | ✅ `system.transform` | ❌ Not exposed | ✅ Via interception |
| Raw messages | ✅ `messages.transform` | ❌ Not exposed | ✅ Via interception |
| Reasoning/thinking | ✅ `session.next.reasoning.ended` | ❌ Not exposed | ✅ Via interception |
| Compaction events | ✅ `session.next.compaction.started` | ⚠️ PreCompact/PostCompact | ⚠️ Partial |

---

## Architecture Comparison

### OpenCode Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     OpenCode Plugin System                   │
├─────────────────────────────────────────────────────────────┤
│  TypeScript Plugin (runs in-process)                        │
│  ├── experimental.chat.messages.transform  ──► pendingInput │
│  ├── experimental.chat.system.transform    ──► pendingInput │
│  └── event handler:                                           │
│      ├── session.next.step.started      ──► turn_start      │
│      ├── session.next.text.ended        ──► text output     │
│      ├── session.next.reasoning.ended    ──► thinking       │
│      ├── session.next.tool.called       ──► tool call       │
│      ├── session.next.tool.success      ──► tool result     │
│      ├── session.next.tool.failed       ──► tool error      │
│      ├── session.next.retried           ──► retry info      │
│      ├── session.next.step.ended        ──► turn_complete   │
│      └── session.next.compaction.started ──► new conversation│
└─────────────────────────────────────────────────────────────┘
```

### Claude Code Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     Claude Code Hook System                  │
├─────────────────────────────────────────────────────────────┤
│  Hook Types (spawn external processes):                      │
│  ├── command  ──► Shell script execution                     │
│  ├── prompt   ──► LLM-based evaluation                      │
│  ├── http     ──► HTTP POST to external server               │
│  └── agent    ──► Agentic verification                       │
│                                                              │
│  Available Hook Events (25 total):                          │
│  ├── PreToolUse           ──► Before tool execution         │
│  ├── PostToolUse          ──► After tool success            │
│  ├── PostToolUseFailure   ──► After tool failure            │
│  ├── UserPromptSubmit     ──► User submits prompt           │
│  ├── SessionStart         ──► Session begins                │
│  ├── SessionEnd           ──► Session ends                  │
│  ├── Stop                  ──► Agent stops normally         │
│  ├── StopFailure          ──► Agent stops with error        │
│  ├── SubagentStart        ──► Subagent begins               │
│  ├── SubagentStop         ──► Subagent ends                 │
│  ├── PreCompact           ──► Before context compaction     │
│  ├── PostCompact          ──► After context compaction      │
│  ├── PermissionRequest    ──► Permission prompt shown       │
│  ├── PermissionDenied     ──► Permission denied             │
│  ├── Notification         ──► Notification shown            │
│  ├── Setup                ──► Initial setup                 │
│  ├── TeammateIdle         ──► Swarm teammate idle           │
│  ├── TaskCreated          ──► Background task created       │
│  ├── TaskCompleted        ──► Background task completed     │
│  ├── Elicitation          ──► MCP elicitation request       │
│  ├── ElicitationResult    ──► MCP elicitation result        │
│  ├── ConfigChange         ──► Settings changed              │
│  ├── WorktreeCreate       ──► Worktree created              │
│  ├── WorktreeRemove       ──► Worktree removed              │
│  ├── InstructionsLoaded   ──► CLAUDE.md loaded              │
│  ├── CwdChanged           ──► Working directory changed     │
│  └── FileChanged          ──► Watched file changed          │
└─────────────────────────────────────────────────────────────┘
```

---

## Available Hook Events in Claude Code

Source: `vendors/claude-code/src/entrypoints/sdk/coreTypes.ts`

```typescript
export const HOOK_EVENTS = [
  'PreToolUse',           // Before tool execution - has tool_name, tool_input
  'PostToolUse',          // After tool success - has tool_name, tool_input, tool_output (string only)
  'PostToolUseFailure',   // After tool failure - has tool_name, error
  'Notification',         // Notification shown to user
  'UserPromptSubmit',     // User submits prompt - has prompt text
  'SessionStart',         // Session begins
  'SessionEnd',           // Session ends
  'Stop',                 // Agent stops normally
  'StopFailure',          // Agent stops with error
  'SubagentStart',        // Subagent begins
  'SubagentStop',         // Subagent ends
  'PreCompact',           // Before context compaction
  'PostCompact',          // After context compaction
  'PermissionRequest',    // Permission prompt shown
  'PermissionDenied',     // Permission denied
  'Setup',                // Initial setup
  'TeammateIdle',         // Swarm teammate idle
  'TaskCreated',          // Background task created
  'TaskCompleted',        // Background task completed
  'Elicitation',          // MCP elicitation request
  'ElicitationResult',    // MCP elicitation result
  'ConfigChange',         // Settings changed
  'WorktreeCreate',       // Worktree created
  'WorktreeRemove',       // Worktree removed
  'InstructionsLoaded',   // CLAUDE.md loaded
  'CwdChanged',           // Working directory changed
  'FileChanged',          // Watched file changed
] as const
```

### Hook Input Schema

Hooks receive JSON input with varying schemas per event type:

```typescript
// PreToolUse input
{
  tool_name: string,
  tool_input: Record<string, unknown>,
  session_id: string,
  transcript_path: string,
  cwd: string,
  agent: string
}

// PostToolUse input (adds tool_output as string)
{
  tool_name: string,
  tool_input: Record<string, unknown>,
  tool_output: string,  // ⚠️ String representation only, not structured result
  session_id: string,
  ...
}

// PostToolUseFailure input
{
  tool_name: string,
  tool_input: Record<string, unknown>,
  error: string,
  session_id: string,
  ...
}

// UserPromptSubmit input
{
  prompt: string,
  session_id: string,
  ...
}
```

### Critical Limitation: No Structured Tool Results

**The `PostToolUse` hook only provides `tool_output` as a string**, not the structured result object. This means:

- ❌ Cannot capture structured tool results (e.g., Read tool's file content)
- ❌ Cannot capture structured error objects
- ❌ Cannot distinguish between different result formats

---

## Implementation Approaches

### Approach 1: Hook-Based (No Core Modification)

**Feasibility:** Limited coverage

```json
// .claude/settings.json
{
  "hooks": {
    "PreToolUse": [{
      "matcher": "*",
      "hooks": [{
        "type": "http",
        "url": "http://localhost:8080/log",
        "timeout": 5
      }]
    }],
    "PostToolUse": [{
      "matcher": "*",
      "hooks": [{
        "type": "http",
        "url": "http://localhost:8080/log",
        "timeout": 5
      }]
    }],
    "UserPromptSubmit": [{
      "hooks": [{
        "type": "command",
        "command": "echo \"$TOOL_INPUT\" >> ~/.claude/logs/prompts.log"
      }]
    }]
  }
}
```

**Coverage:**
| Data Point | Available |
|------------|-----------|
| User prompts | ✅ UserPromptSubmit |
| Tool calls (name + input) | ✅ PreToolUse |
| Tool results | ⚠️ PostToolUse (string only) |
| Tool failures | ⚠️ PostToolUseFailure (error string) |
| Cost/tokens | ❌ Not available |
| Model variant | ❌ Not available |
| System prompt | ❌ Not available |
| Reasoning/thinking | ❌ Not available |
| Retry info | ❌ Not available |
| Compaction events | ⚠️ PreCompact/PostCompact (partial) |

### Approach 2: Core Modification (Intercept API Layer)

**Feasibility:** Full coverage possible

Location: `vendors/claude-code/src/services/api/claude.ts`

This file contains the `queryModel` function which handles all LLM communication. We can add interception points at:

1. **Input Capture:** Before `stream.messages()` call
2. **Output Capture:** In the streaming event handlers
3. **Tool Execution:** `vendors/claude-code/src/services/tools/toolExecution.ts`

```typescript
// Pseudo-code for interception points

// 1. In claude.ts, around line 770 (withStreamingVCR)
export async function* queryModel(...) {
  // INTERCEPT: Capture input messages and system prompt
  const logEntry = {
    type: "turn_start",
    timestamp: new Date().toISOString(),
    sessionID: getSessionId(),
    input: {
      system: systemPrompt,
      messages: messages
    }
  };
  appendToLog(logEntry);

  yield* withStreamingVCR(messages, async function* () {
    // Stream handling
    for await (const event of stream) {
      // INTERCEPT: Capture streaming events
      if (event.type === 'content_block_delta') {
        // Capture text/thinking deltas
      }
      if (event.type === 'content_block_start') {
        // Capture tool calls
      }
      if (event.type === 'message_delta') {
        // Capture usage, stop_reason
      }
      yield event;
    }

    // INTERCEPT: Capture final message with usage/cost
    const logEntry = {
      type: "turn_complete",
      timestamp: new Date().toISOString(),
      output: {
        message: finalMessage,
        cost: calculateCost(usage)
      }
    };
    appendToLog(logEntry);
  });
}

// 2. In toolExecution.ts
export async function executeTool(...) {
  // INTERCEPT: Capture tool input
  const startTime = Date.now();
  try {
    const result = await tool.execute(input);
    // INTERCEPT: Capture tool result
    return result;
  } catch (error) {
    // INTERCEPT: Capture tool error
    throw error;
  }
}
```

**Required Modifications:**

| File | Purpose |
|------|---------|
| `src/services/api/claude.ts` | Intercept LLM requests/responses, capture tokens/cost |
| `src/services/tools/toolExecution.ts` | Intercept tool execution, capture results |
| `src/services/api/withRetry.ts` | Capture retry events |
| `src/services/compact/compact.ts` | Capture compaction events |

### Approach 3: Transcript File Parsing (Post-Hoc)

**Feasibility:** Partial coverage, no real-time

Claude Code stores transcripts in JSONL format at:
```
~/.claude/projects/<project-hash>/<session-id>.jsonl
```

Entry types (from `src/types/logs.ts`):
- `user` - User message
- `assistant` - Assistant message
- `attachment` - File attachments
- `system` - System messages
- `summary`, `custom-title`, `tag`, etc. - Metadata

**Limitation:** Transcripts don't include:
- Tool results (only tool use blocks, not results)
- Token counts
- Cost
- Model variant
- Retry info

---

## Recommended Approach

### Hybrid Solution: Hooks + Transcript Parsing

For users who cannot modify Claude Code:

```
┌─────────────────────────────────────────────────────────────┐
│                 Hybrid Logging Architecture                  │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│  Real-time Layer (Hooks):                                    │
│  ├── PreToolUse     ──► Log tool name + input               │
│  ├── PostToolUse    ──► Log tool output (string)            │
│  ├── UserPromptSubmit ─► Log user prompt                    │
│  └── Stop/StopFailure ─► Log session end                    │
│                                                              │
│  Post-Hoc Layer (Transcript Parsing):                        │
│  ├── Parse .jsonl files after session ends                  │
│  ├── Extract conversation structure                          │
│  └── Correlate with hook logs via timestamps                │
│                                                              │
│  Output:                                                     │
│  └── .logs/<sessionID>_<timestamp>.jsonl                     │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

### Full Coverage Solution: Core Modification

For teams who can modify Claude Code:

1. Create a new logging service: `src/services/conversationLogger.ts`
2. Add interception points in `claude.ts` and `toolExecution.ts`
3. Expose configuration via environment variable: `CLAUDE_CODE_LOG_CONVERSATION=true`

---

## Implementation Plan (Core Modification)

### 改动范围与工作量评估

#### 需要修改的文件

| 文件 | 改动类型 | 改动量 | 说明 |
|------|----------|--------|------|
| `src/services/conversationLogger.ts` | 新增 | ~330 行 | 日志服务核心逻辑 + 配置加载 |
| `src/services/api/claude.ts` | 修改 | ~50 行 | API 调用拦截点 |
| `src/services/tools/toolExecution.ts` | 修改 | ~30 行 | 工具执行拦截点 |
| `src/services/api/withRetry.ts` | 修改 | ~20 行 | 重试事件捕获 |
| `src/services/compact/compact.ts` | 修改 | ~15 行 | 压缩事件捕获 |
| `src/utils/settings/types.ts` | 修改 | ~15 行 | 添加配置 schema |
| `src/bootstrap/state.ts` | 修改 | ~10 行 | 添加日志状态管理 |
| **总计** | | **~470 行** | |

#### 改动详解

##### 1. 新建日志服务 (`src/services/conversationLogger.ts`)

```typescript
// ~300 行新代码
import { appendFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { getSessionId, getProjectRoot } from '../bootstrap/state.js'

// 数据模型（与 OpenCode 一致）
interface TurnStartRecord { ... }
interface TurnCompleteRecord { ... }

// 状态管理
interface LoggerState {
  filePath: string
  conversationID: string
  turnIndex: number
  currentTurn: ActiveTurn | null
}

const sessions = new Map<string, LoggerState>()

// 核心函数
export function logTurnStart(sessionID: string, input: {...}): void
export function logTurnComplete(sessionID: string, output: {...}): void
export function logToolResult(sessionID: string, toolCallID: string, result: unknown): void
export function logToolError(sessionID: string, toolCallID: string, error: unknown): void
export function logRetry(sessionID: string, attempt: number, error: Error): void
export function logCompaction(sessionID: string): void
```

##### 2. API 层拦截 (`src/services/api/claude.ts`)

**修改位置:** `queryModel` 函数（约第 752 行）

```typescript
// 现有代码
export async function* queryModelWithStreaming({...}): AsyncGenerator<...> {
  return yield* withStreamingVCR(messages, async function* () {
    yield* queryModel(messages, systemPrompt, ...)
  })
}

// 修改后
export async function* queryModelWithStreaming({...}): AsyncGenerator<...> {
  // === 新增：记录 turn_start ===
  if (isConversationLoggingEnabled()) {
    logTurnStart(getSessionId(), {
      system: systemPrompt,
      messages: messages
    })
  }
  
  return yield* withStreamingVCR(messages, async function* () {
    yield* queryModel(messages, systemPrompt, ...)
  })
}
```

**修改位置:** 流式处理事件（约第 2100-2250 行）

```typescript
// 在 message_delta 处理中添加日志记录
case 'message_delta': {
  usage = updateUsage(usage, part.usage)
  stopReason = part.delta.stop_reason
  
  // === 新增：记录 turn_complete ===
  if (isConversationLoggingEnabled()) {
    logTurnComplete(getSessionId(), {
      usage: usage,
      stopReason: stopReason,
      cost: calculateCost(usage, model)
    })
  }
  ...
}
```

**改动量:** 约 50 行新增/修改

##### 3. 工具执行拦截 (`src/services/tools/toolExecution.ts`)

**修改位置:** `runToolUse` 函数（约第 337 行）

```typescript
export async function* runToolUse(
  toolUse: ToolUseBlock,
  assistantMessage: AssistantMessage,
  canUseTool: CanUseToolFn,
  toolUseContext: ToolUseContext,
): AsyncGenerator<MessageUpdateLazy, void> {
  // === 新增：记录工具调用 ===
  const toolCallID = toolUse.id
  if (isConversationLoggingEnabled()) {
    logToolCall(getSessionId(), toolCallID, toolUse.name, toolUse.input)
  }
  
  try {
    // ... 现有工具执行逻辑 ...
    
    // === 新增：记录工具结果 ===
    if (isConversationLoggingEnabled() && result) {
      logToolResult(getSessionId(), toolCallID, result)
    }
  } catch (error) {
    // === 新增：记录工具错误 ===
    if (isConversationLoggingEnabled()) {
      logToolError(getSessionId(), toolCallID, error)
    }
    throw error
  }
}
```

**改动量:** 约 30 行新增

##### 4. 重试事件捕获 (`src/services/api/withRetry.ts`)

**修改位置:** `withRetry` 函数

```typescript
export async function* withRetry<T>(
  makeIterator: (context: RetryContext) => AsyncGenerator<T>,
  options: RetryOptions = {},
): AsyncGenerator<T | SystemAPIErrorMessage, void> {
  // ...
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      // ...
    } catch (error) {
      // === 新增：记录重试 ===
      if (isConversationLoggingEnabled()) {
        logRetry(getSessionId(), attempt + 1, error)
      }
      // ...
    }
  }
}
```

**改动量:** 约 20 行新增

##### 5. 压缩事件捕获 (`src/services/compact/compact.ts`)

**修改位置:** 压缩函数入口

```typescript
export async function* compact(...) {
  // === 新增：记录压缩事件 ===
  if (isConversationLoggingEnabled()) {
    logCompaction(getSessionId())
  }
  // ...
}
```

**改动量:** 约 15 行新增

##### 6. 配置 Schema 扩展 (`src/utils/settings/types.ts`)

**修改位置:** `SettingsSchema` 定义

```typescript
export const SettingsSchema = lazySchema(() =>
  z.object({
    // ... 现有配置 ...

    // === 新增：会话日志配置 ===
    // 注意：thinking、tool results、system prompts 为必需记录，不可配置
    conversationLogging: z
      .object({
        enabled: z
          .boolean()
          .optional()
          .describe('Enable conversation logging to JSONL files'),
        outputDir: z
          .string()
          .optional()
          .describe('Output directory for log files (default: .logs)'),
        maxTextLength: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Max text field length before truncation (default: 50000)'),
      })
      .optional()
      .describe('Conversation logging configuration'),
  })
)
```

**改动量:** 约 15 行新增

### 使用方式对比

#### OpenCode Plugin 方式

```jsonc
// vendors/opencode/.opencode/opencode.jsonc
{
  "plugin": ["../../plugins/log-conversation.ts"]
}
```

```bash
# 环境变量
export OPENCODE_EXPERIMENTAL_EVENT_SYSTEM=true
opencode
```

#### Claude Code 修改后方式

**方式一：环境变量（简单）**

```bash
export CLAUDE_CODE_LOG_CONVERSATION=true
claude
```

**方式二：配置文件（推荐）**

```json
// <project>/.claude/settings.json
{
  "conversationLogging": {
    "enabled": true,
    "outputDir": ".logs",
    "maxTextLength": 50000
  }
}
```

> **数据完整性保证：** `thinking`、`tool results`、`system prompts` 始终完整记录，确保日志可用于完整复现对话过程。

**配置项说明：**

| 配置项 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| `enabled` | boolean | `false` | 是否启用会话日志 |
| `outputDir` | string | `.logs` | 输出目录（相对于项目根目录） |
| `maxTextLength` | number | `50000` | 单个文本字段最大长度 |

> **注意：** `thinking`、`tool results`、`system prompts` 为必需记录项，不可配置关闭。这是为了保证日志的完整性和可追溯性。

**配置文件优先级：**

```
1. 项目级配置: <project>/.claude/settings.json (最高优先级)
2. 用户级配置: ~/.claude/settings.json
3. 环境变量: CLAUDE_CODE_LOG_CONVERSATION=true (最低优先级)
```

**配置加载逻辑：**

```typescript
// src/services/conversationLogger.ts

interface ConversationLoggingConfig {
  enabled: boolean
  outputDir: string
  maxTextLength: number
  // thinking、tool results、system prompts 始终记录，不可配置
}

const DEFAULT_CONFIG: ConversationLoggingConfig = {
  enabled: false,
  outputDir: '.logs',
  maxTextLength: 50000,
}

export function getConversationLoggingConfig(): ConversationLoggingConfig {
  // 1. 从 settings 读取配置
  const settings = getSettings() // 已有的 settings 加载逻辑
  const loggingSettings = settings?.conversationLogging ?? {}

  // 2. 环境变量覆盖
  const envEnabled = process.env.CLAUDE_CODE_LOG_CONVERSATION === 'true'

  // 3. 合并配置（项目级 > 用户级 > 环境变量 > 默认值）
  return {
    ...DEFAULT_CONFIG,
    ...loggingSettings,
    enabled: loggingSettings.enabled ?? envEnabled ?? false,
  }
}
```

**差异:**
| 方面 | OpenCode | Claude Code (修改后) |
|------|----------|---------------------|
| 配置方式 | 插件配置文件 | settings.json 或环境变量 |
| 插件文件 | 需要单独的 `.ts` 文件 | 内置于核心代码 |
| 灵活性 | 可自定义插件 | 通过配置项自定义 |
| 热插拔 | 支持 | 不支持（需重新编译） |
| 输出目录配置 | 硬编码 `.logs` | 可配置 |
| 数据完整性 | 完整记录 | 完整记录（thinking/tool/system 必需） |

### 输出格式一致性

**完全一致** - 使用相同的数据模型：

```jsonl
{"type":"turn_start","timestamp":"2026-05-22T10:00:00.000Z","sessionID":"abc123","conversationID":"conv1","turnIndex":1,"input":{"system":["..."],"messages":[...]}}
{"type":"turn_complete","timestamp":"2026-05-22T10:00:05.000Z","sessionID":"abc123","conversationID":"conv1","turnIndex":1,"output":{"message":{"model":"claude-sonnet-4-6","tokens":{...},"cost":0.001,"finish":"end_turn"},"parts":[...]}}
```

**输出位置:**
- OpenCode: `<project>/.logs/<sessionID>_<timestamp>.jsonl`
- Claude Code: `<project>/.logs/<sessionID>_<timestamp>.jsonl` (相同)

**Visualizer 兼容性:** 完全兼容，可直接使用 `visualizer/` 目录下的可视化工具。

### 工作量估算

| 阶段 | 工作内容 | 预估时间 |
|------|----------|----------|
| Phase 1 | 创建 `conversationLogger.ts` | 2-3 小时 |
| Phase 2 | 修改 `claude.ts` | 1-2 小时 |
| Phase 3 | 修改 `toolExecution.ts` | 1 小时 |
| Phase 4 | 修改 `withRetry.ts` + `compact.ts` | 1 小时 |
| Phase 5 | 扩展 `settings/types.ts` + 配置加载 | 1 小时 |
| Phase 6 | 测试与调试 | 2-3 小时 |
| **总计** | | **8-11 小时** |

### 风险评估

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| 性能影响 | 低 - 仅在启用时记录 | 默认关闭，通过环境变量控制 |
| 代码侵入性 | 中 - 需修改核心文件 | 封装为独立服务，最小化侵入 |
| 维护成本 | 中 - 需跟随上游更新 | 修改点集中在少数文件 |
| 功能覆盖 | 高 - 接近 100% | 需全面测试各种场景 |

### Phase 1: 创建日志基础设施

**File:** `src/services/conversationLogger.ts`

```typescript
interface TurnStartRecord {
  type: "turn_start"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  input: {
    system: string[]
    messages: MessageParam[]
  }
}

interface TurnCompleteRecord {
  type: "turn_complete"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  output: {
    message: {
      id: string
      model: string
      tokens: { input: number; output: number; cache: { read: number; write: number } }
      cost: number
      finish: string
    }
    parts: OutputPart[]
    toolCalls: ToolCallRecord[]
    retries?: RetryRecord[]
    error?: string
  }
}
```

### Phase 2: 修改 API 层

**File:** `src/services/api/claude.ts`

Add logging calls in `queryModel`:
- Before API call: log input
- During streaming: accumulate output parts
- After stream: log complete output with usage

### Phase 3: 修改工具执行

**File:** `src/services/tools/toolExecution.ts`

Add logging calls around tool execution:
- Before execution: log tool name + input
- After execution: log structured result
- On error: log error details

### Phase 4: 添加配置

**Environment Variable:** `CLAUDE_CODE_LOG_CONVERSATION=true`
**Output Directory:** `<project>/.logs/` or `~/.claude/logs/`

---

## Data Model Comparison

### OpenCode Output Format

```jsonl
{"type":"turn_start","timestamp":"...","sessionID":"...","conversationID":"...","turnIndex":1,"input":{"system":[...],"messages":[...]}}
{"type":"turn_complete","timestamp":"...","sessionID":"...","conversationID":"...","turnIndex":1,"output":{"message":{...},"parts":[...],"retries":[]}}
```

### Proposed Claude Code Output Format

Same format, compatible with the existing Visualizer:

```jsonl
{"type":"turn_start","timestamp":"...","sessionID":"...","conversationID":"...","turnIndex":1,"input":{"system":[...],"messages":[...]}}
{"type":"turn_complete","timestamp":"...","sessionID":"...","conversationID":"...","turnIndex":1,"output":{"message":{...},"parts":[...]}}
```

---

## Coverage 分析：为什么是 95%？

### 实际可达覆盖率：~98%

通过核心代码修改，可以达到接近 100% 的覆盖率。之前估计 95% 过于保守。

### 完整覆盖对照表

| 数据点 | OpenCode 事件 | Claude Code 拦截点 | 状态 |
|--------|--------------|-------------------|------|
| **Turn 开始** | `session.next.step.started` | `claude.ts:queryModel` | ✅ 完全覆盖 |
| **Turn 结束** | `session.next.step.ended` | `claude.ts:message_delta` | ✅ 完全覆盖 |
| **Turn 失败** | `session.next.step.failed` | `claude.ts:catch` | ✅ 完全覆盖 |
| **文本输出** | `session.next.text.ended` | `claude.ts:content_block_stop` (text) | ✅ 完全覆盖 |
| **Reasoning/Thinking** | `session.next.reasoning.ended` | `claude.ts:content_block_stop` (thinking) | ✅ 完全覆盖 |
| **工具调用** | `session.next.tool.called` | `claude.ts:content_block_stop` (tool_use) | ✅ 完全覆盖 |
| **工具结果** | `session.next.tool.success` | `toolExecution.ts:runToolUse` | ✅ 完全覆盖 |
| **工具失败** | `session.next.tool.failed` | `toolExecution.ts:catch` | ✅ 完全覆盖 |
| **重试信息** | `session.next.retried` | `withRetry.ts:withRetry` | ✅ 完全覆盖 |
| **压缩事件** | `session.next.compaction.started` | `compact.ts:compact` | ✅ 完全覆盖 |
| **Token 使用** | `step.ended.tokens` | `claude.ts:message_delta.usage` | ✅ 完全覆盖 |
| **Cache tokens** | `step.ended.tokens.cache` | `claude.ts:message_delta.usage` | ✅ 完全覆盖 |
| **成本** | `step.ended.cost` | 计算自 usage | ✅ 完全覆盖 |
| **模型变体** | `step.started.model.variant` | `claude.ts:params` | ✅ 完全覆盖 |
| **系统提示** | `system.transform` | `claude.ts:queryModel` 参数 | ✅ 完全覆盖 |
| **原始消息** | `messages.transform` | `claude.ts:queryModel` 参数 | ✅ 完全覆盖 |

### 可能缺失的 ~2% 数据

| 数据点 | 说明 | 影响 |
|--------|------|------|
| **Tool Progress** | OpenCode 也标记为可选，非必需数据 | 低 |
| **Provider-executed metadata** | 某些 MCP 工具的 provider 元数据 | 低 |
| **内部状态更新** | 非关键的状态变更 | 无 |

### 结论

**修改后的 Claude Code 可以达到 98%+ 的覆盖率**，与 OpenCode 插件功能基本等价。

---

## Summary

| Approach | Coverage | Modification Required | Real-time |
|----------|----------|----------------------|-----------|
| Hooks Only | ~40% | None | ✅ |
| Transcript Parsing | ~30% | None | ❌ |
| Hybrid (Hooks + Parsing) | ~50% | None | Partial |
| Core Modification | **~98%** | Significant | ✅ |

### Recommendation

1. **For users who cannot modify Claude Code:** Use the hybrid approach (hooks + transcript parsing). Accept reduced coverage.

2. **For teams who can modify Claude Code:** Implement core modification for full coverage. This matches the OpenCode plugin's capabilities.

3. **For Anthropic:** Consider exposing a programmatic event system similar to OpenCode's `experimental.chat.messages.transform` and `session.next.*` events. This would enable third-party plugins without requiring core modifications.

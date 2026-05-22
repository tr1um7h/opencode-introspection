# OpenCode Visualizer - Design Doc

## Overview

A React-based single-page app for visualizing AI coding session logs (JSONL format). Supports **both OpenCode and Claude Code** log formats with automatic detection. Users load `.jsonl` files and browse multi-turn AI conversations with system prompts, chat history, and tool invocations — organized by turn with scrollable panels and markdown rendering.

## Multi-Format Architecture

### Format Detection

The parser auto-detects the log source by inspecting the first `turn_start` entry's `input.messages[0]` keys:

| Source | Detection Heuristic | Message Structure |
|--------|--------------------|-------------------|
| **OpenCode** | Has `info` + `parts` keys | `{ info: MessageInfo, parts: Part[] }` |
| **Claude Code** | Has `message` + `uuid` keys | `{ type, message: { role, content }, uuid, timestamp }` |

### Adapter Pattern

```
JSONL content
  → detectFormat(content) → LogSource
  → parseJsonl(content)
      ├── format === 'opencode'     → parseOpenCodeJsonl() → adapter/opencode.ts
      └── format === 'claude-code'  → parseClaudeCodeJsonl() → adapter/claude-code.ts
  → Turn[] (unified schema)
```

Each adapter converts its raw JSONL types into a unified `Turn` interface. UI components only consume the unified `Turn` type.

## Unified JSONL Schema (Turn)

All adapters produce this common shape:

```ts
interface Turn {
  turnIndex: number
  startTimestamp: string          // ISO 8601
  endTimestamp: string            // ISO 8601
  sessionID: string
  conversationID: string
  system: string[]                // Array of system prompt strings
  inputMessages: Message[]        // Unified message format
  outputParts: OutputPart[]       // Unified output parts
  outputMeta: OutputMessage       // Model info, tokens, cost
  source: LogSource               // 'opencode' | 'claude-code'
}
```

## Raw JSONL Schemas

Each JSONL file contains alternating `turn_start` / `turn_complete` lines:

```
Line 0: turn_start    → input (system prompts + messages)
Line 1: turn_complete → output (assistant message + parts)
Line 2: turn_start    → input (accumulated system + messages + prior turns)
Line 3: turn_complete → output
...
```

### OpenCode Format

#### turn_start

```ts
{
  type: "turn_start"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  input: {
    system: string[]
    messages: Message[]           // { info: MessageInfo, parts: Part[] }
  }
}
```

#### Message (OpenCode input side)

```ts
{
  info: {
    id: string
    sessionID: string
    role: "user" | "assistant"
    agent: string                 // e.g. "Sisyphus - Ultraworker"
    model: { id?, providerID, modelID?, variant? }
    tokens?: { input, output, reasoning, cache: { read, write } }
    cost?: number
    finish?: "stop" | "tool-calls"
    time?: { created: number, completed?: number }
    error?: { name: string, data: { message, statusCode, ... } }
    parentID?: string
    mode?: string
    path?: { cwd: string, root: string }
  }
  parts: Part[]
}
```

#### turn_complete (OpenCode)

```ts
{
  type: "turn_complete"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  output: {
    message: OutputMessage        // { id, sessionID, role, model, agent, tokens, cost, finish }
    parts: OutputPart[]
  }
}
```

### Claude Code Format

#### turn_start

```ts
{
  type: "turn_start"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  input: {
    system: string[]
    messages: ClaudeCodeMessage[]
  }
}
```

#### ClaudeCodeMessage (raw)

```ts
{
  type: string                    // e.g. "user"
  message: {
    role: string                  // "user" | "assistant"
    content: string | Array<{ type: string, text?: string }>
  }
  isMeta?: boolean
  uuid: string
  timestamp: string
}
```

#### turn_complete (Claude Code)

```ts
{
  type: "turn_complete"
  timestamp: string
  sessionID: string
  conversationID: string
  turnIndex: number
  output: {
    message: {
      id: string
      sessionID: string
      role: string
      model: { id?, providerID: string, variant? }
      agent: string
      tokens: TokenInfo
      cost: number
      finish: string              // "end_turn" | "tool_use"
    }
    parts: ClaudeCodeOutputPart[]
  }
}
```

### Format Mapping (Claude Code → Unified)

| Claude Code Raw | Unified | Conversion |
|-----------------|---------|------------|
| `message.content` (string) | `parts: [{ type: 'text', text }]` | Direct wrap |
| `message.content` (array) | `parts: [{ type: 'text', text }]` | Filter `type=text` blocks |
| `message.role` | `info.role` | Direct copy |
| `uuid` | `info.id` | Direct copy |
| `timestamp` | `info.time.created` | `new Date(timestamp).getTime()` |
| `finish: "tool_use"` | `finish: "tool-calls"` | Value mapping |
| `finish: "end_turn"` | `finish: "stop"` | Value mapping |
| `tool-invocation.input` (string) | `tool-invocation.input` (object) | `JSON.parse()` with fallback |
| `tool-invocation.state: "pending"` | `state: "running"` | Normalize to valid states |

## Part Types

### Input Part Types

| type | fields | description |
|------|--------|-------------|
| `text` | `{ type, text, id?, sessionID?, messageID? }` | Text content from user or assistant |
| `tool-use` | `{ type, id, name, input: Record<string,any> }` | Tool call from assistant |
| `step-start` | `{ type }` | Step boundary marker |
| `reasoning` | `{ type, text }` | Reasoning/thinking content |
| `step-finish` | `{ type }` | Step boundary end marker |
| `patch` | `{ type, [key: string]: unknown }` | Patch/diff content |

### Output Part Types

| type | fields | description |
|------|--------|-------------|
| `thinking` | `{ type, text }` | Model's chain-of-thought |
| `text` | `{ type, text }` | Assistant's text response |
| `tool-invocation` | `{ type, tool: string, input: Record<string,any>, state: "completed"\|"error"\|"running", output?: { structured: any, content: Array<{type,text}> } }` | Tool call with result |

## Architecture

```
visualizer/
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── styles/
│   ├── design-tokens.css      # MotherDuck-inspired color/spacing tokens
│   └── global.css              # Component & utility CSS classes
└── src/
    ├── main.tsx                # Entry point
    ├── App.tsx                 # Root layout (header + collapsible sidebar + main)
    ├── types.ts                # TypeScript interfaces (unified + raw for both formats)
    ├── parser.ts               # Format detection + JSONL parser → Turn[]
    ├── adapters/
    │   ├── opencode.ts         # OpenCode adapter (passthrough, minimal conversion)
    │   └── claude-code.ts      # Claude Code adapter (message/part/finish conversion)
    ├── components/
    │   ├── Header.tsx          # Top bar: session info, turn navigation
    │   ├── FileLoader.tsx      # Drop zone / file picker + file list with source badge
    │   ├── TurnView.tsx        # Single turn: 2-column layout (system left, chat+tools right)
    │   ├── SystemPrompts.tsx   # Collapsible system prompt viewer
    │   ├── ChatHistory.tsx     # Message bubbles (user/assistant) + thinking parts
    │   ├── ToolInvocations.tsx # Tool call cards with I/O + token footer
    │   ├── MarkdownRenderer.tsx# Markdown → HTML
    │   ├── Collapsible.tsx     # Reusable collapsible section
    │   └── Badge.tsx           # Role/status badges
    └── hooks/
        └── useJsonlParser.ts   # Parse + state management (multi-file, per-file source)
```

## Page Layout

Main content area has a **collapsible sidebar** (~16.67% width, min 140px, max 220px) and a **two-column grid** for turn content (equal `1fr 1fr` split):

```
┌──────────────────────────────────────────────────────────────────────┐
│  HEADER (yellow bg --md-sunbeam)                                    │
│  [📁 OpenCode Visualizer] [sessionID] [< Turn N/M >] [ts] [agent]  │
├──────────┬──────────────────────────────────────────────────────────┤
│ SIDEBAR  │  MAIN CONTENT (--md-cream bg)                           │
│ (white)  │                                                         │
│          │  ┌──────────────────────┬───────────────────────────────┐│
│ [Log     │  │ LEFT COL (1fr)       │  RIGHT COL (1fr)              ││
│  Files]  │  │                      │                               ││
│ ──────── │  │  ┌────────────────┐  │  ┌───────────────────────────┐││
│          │  │  │ 📄 System      │  │  │ 💬 Chat History           │││
│ [Drop    │  │  │   Prompts      │  │  │    N msg, N text parts    │││
│  zone]   │  │  │   N prompt(s)  │  │  │ ┌─────────────────────────┐││
│          │  │  │                │  │  │ │🟢 ASSISTANT  agent      │││
│ ┌──────┐ │  │  │ ▼ Prompt 1     │  │  │ │ green left border       │││
│ │[OC]   │ │  │  │   N chars      │  │  │ │ "response text..."      │││
│ │file1  │ │  │  │ ▼ Prompt 2     │  │  │ ├─────────────────────────┤││
│ │(active│ │  │  │   N chars      │  │  │ │🔵 USER  agent           │││
│ └──────┘ │  │  └────────────────┘  │  │ │ blue left border         │││
│ ┌──────┐ │  │  ~N tokens           │  │ │ "user message..."        │││
│ │[CC]   │ │  └──────────────────────┘  │ └─────────────────────────┘││
│ │file2  │ │                            │  ┌───────────────────────────┐│
│ └──────┘ │                            │  │ 🔧 Tool Invocations      ││
│          │                            │  │    N call(s)              ││
│ [◀/▶     │                            │  │ ┌─────────────────────────┐││
│  toggle] │                            │  │ │▼ >_ bash  [COMPLETED]  │││
│          │                            │  │ │ INPUT:                  │││
│          │                            │  │ │   command: find ...     │││
│          │                            │  │ │ OUTPUT:                 │││
│          │                            │  │ │   ./.opencode/...       │││
│          │                            │  │ └─────────────────────────┘│
│          │                            │  │ Sysprompt:N Chat:N I:Z   ││
│          │                            │  │ O:W Cache R:X Cache W:Y   ││
│          │                            │  └───────────────────────────┘│
└──────────┴──────────────────────────────────────────────────────────┘
```

### Source Badges

Each file in the sidebar displays a source badge:
- **OC** (blue `user` variant) — OpenCode format
- **CC** (gray `system` variant) — Claude Code format

## Component Design

### Header
- Yellow background (`--md-sunbeam`)
- Left: folder icon + "OpenCode Visualizer" title + session ID (truncated at 20 chars, gray)
- Center: Turn navigation `< Turn N / M >` with rounded-square arrow buttons (**hidden when no files loaded**)
- Right: Timestamp (gray) + agent badge (green `#22c55e` with white text)

### Sidebar (white `--md-cloud`, ~16.67% width, min 140px, max 220px)
- **Collapsible**: toggle button `◀`/`▶` in sidebar header collapses/expands entire sidebar
- Header: "Log Files" label + collapse toggle button
- **FileLoader**:
  - Top: Drop zone with dashed gray border + "Drop files or click to add" text
  - Bottom: List of loaded files, each as a button (active file highlighted in `--md-sunbeam` yellow, others in `--md-cloud` white)
  - Each file shows source badge (`[OC]` or `[CC]`) + filename
  - Accepts `.jsonl` files only
  - Supports multiple files with drag-and-drop or click-to-upload

### Main Content (`--md-cream` bg)

**Error bar**: Displays parse errors in a red-tinted bar at the top of main content.

**Empty state**: When no turn is active, shows a centered placeholder with doc icon and "Drop .jsonl files on the sidebar to get started".

**Two-column grid (equal `1fr 1fr`):**

**Left column — SystemPrompts:**
- Card with header: doc icon + "System Prompts" + count badge "N prompt(s)"
- **Expand/Collapse toggle button** in header: toggles all prompts between expanded and collapsed
- Each prompt is a collapsible section ("Prompt N" + char count in gray)
- Prompts sorted **newest first** (descending by index/position in array)
- Content rendered via MarkdownRenderer
- Footer: estimated token count (~4 chars per token) in gray

**Right column — stacked vertically (60/40 flex split):**

**ChatHistory (top, flex: 3):**
- Card with header: chat icon + "Chat History" + "N msg, N text parts"
- **Expand/Collapse toggle button** in header: toggles all messages between expanded and collapsed
- Items sorted **newest first** (reversed order of appearance)
- Combines input message text parts + output text parts into unified display
- Thinking blocks are **grouped into the following text reply** (not shown as separate entries):
  - Rendered inside the assistant bubble with **yellow background** (`#fef9c3`), amber left border (`#eab308`), and a "THINKING" label (`#a16207`)
  - Multiple consecutive thinking blocks are accumulated and displayed together before the reply text
  - Standalone thinking blocks with no following text render as their own entry
- Each message as a bordered bubble:
  - **Assistant**: green "ASSISTANT" badge (white text) + agent name (gray) + green `#22c55e` left border + content
  - **User**: blue "USER" badge (white text) + agent name (gray) + blue `--md-sky-strong` left border + content
- Content rendered via MarkdownRenderer
- Scrollable (card-body with `scrollable` class)
- Hover effect: bubble shifts `(4px, -4px)` with graphite shadow

**ToolInvocations (bottom, flex: 2):**
- Card with header: wrench icon + "Tool Invocations" + "N call(s)"
- **Expand/Collapse toggle button** in header: toggles all tool calls between expanded and collapsed
- Tool calls sorted **newest first** (reversed order of appearance)
- Empty state: "No tool invocations in this turn"
- Each tool call is a collapsible card:
  - Header: `>_ toolName` + status badge (COMPLETED=green, ERROR=red, RUNNING=green)
  - INPUT section: yellow `--md-sunbeam-dark` labels + gray `--md-fog` code box
  - OUTPUT section: gray "OUTPUT" label + code box rendered via MarkdownRenderer or JSON.stringify
- Footer: token breakdown from `outputMeta.tokens`
  - `Sysprompt:{tokens.input}` / `Chat:{tokens.input}` / `I:{tokens.input}` / `O:{tokens.output}`
  - If reasoning > 0: `R:{tokens.reasoning}`
  - Cache: `Cache R:{tokens.cache.read}` / `Cache W:{tokens.cache.write}`

### MarkdownRenderer
- Uses `react-markdown` with `remark-gfm` plugin
- Styled via `.markdown-content` class from global.css
- Code blocks syntax-highlighted with `react-syntax-highlighter` (Prism, `oneLight` theme)
- Inline code rendered as-is without syntax highlighting

### Badge
- Variants: `user`, `assistant`, `system`, `info`, `success`, `warning`, `error`, `completed`, `running`
- `completed` and `running` map to `badge-success` class
- `error` maps to `badge-error` class

### Collapsible
- Props: `title` (ReactNode), `subtitle?` (ReactNode), `defaultOpen` (boolean), `collapsed` (boolean), `children`
- Parent `collapsed` prop overrides local state
- Arrow indicator: `▼` when open, `▶` when closed

## Data Flow

```
File drop/select → FileReader.readAsText → parser.ts
  → detectFormat(content) → 'opencode' | 'claude-code'
  → dispatch to appropriate adapter
  → Pair turn_start + turn_complete by turnIndex
  → Turn[] array stored in React state (per file)

Multi-file state:
  files: LoadedFile[]          → each { name, turns, source }
  activeFileIndex              → which file is displayed
  selectFile(index)            → switch files, resets to turn 0
  loadFile(file)               → auto-selects new file, jumps to last turn

Turn navigation (prev/next) → activeTurnIndex state
  → TurnView renders Turn[activeTurnIndex]

Each Turn contains:
  - source: LogSource          → File badge display
  - system: string[]           → SystemPrompts
  - inputMessages: Message[]   → ChatHistory
  - outputParts: OutputPart[]  → ChatHistory (text+thinking) + ToolInvocations
  - outputMeta: OutputMessage  → Header agent display + ToolInvocations token footer
```

## Parsing Logic

1. Read file content as text
2. `detectFormat()`: find first `turn_start` line, inspect `input.messages[0]` keys
   - `info` + `parts` → OpenCode
   - `message` + `uuid` → Claude Code
   - Default fallback → OpenCode
3. Parse lines, separate into `starts` and `completes` maps keyed by `turnIndex`
4. For each start, find matching complete; skip incomplete turns
5. Dispatch to appropriate adapter:
   - **OpenCode**: `parseTurn(start, complete)` — minimal conversion (fields already match)
   - **Claude Code**: `parseTurn(start, complete)` — converts message structure, finish values, tool input format
6. Build unified `Turn` objects, sort by `turnIndex` ascending

### Claude Code Adapter Conversion Rules

| Step | What | How |
|------|------|-----|
| Message conversion | `ClaudeCodeMessage → Message` | Extract text from `content` (string or array), map `uuid` to `info.id`, `timestamp` to `info.time.created` |
| Finish mapping | `"end_turn" → "stop"`, `"tool_use" → "tool-calls"` | Enum conversion |
| Tool input | JSON string → object | `JSON.parse()` with fallback to `{ raw: string }` |
| Output parts | Pass through for `thinking`/`text`/`tool-invocation` | Direct mapping, normalize `state` values |

## Tech Stack

| Layer | Choice | Why |
|-------|--------|-----|
| Build | Vite + TypeScript | Fast, minimal config |
| UI | React 18 | Component model fits the panel layout |
| Markdown | react-markdown + remark-gfm | GFM tables, lists, code blocks |
| Syntax Highlight | react-syntax-highlighter (Prism) | Code blocks in tool I/O |
| Styling | Plain CSS (design tokens) | No extra deps, uses existing tokens |
| State | React useState/useReducer | Simple enough, no external state lib |

## Key Design Decisions

1. **Adapter pattern for multi-format support**: Each log source has its own adapter implementing the same conversion signature `(start, complete) → Turn`. Adding a new format requires only a new adapter file + a detection rule in `detectFormat()`.
2. **Auto-detection over manual selection**: Format is detected from content, so users don't need to specify the source. Source badges in the sidebar confirm detection.
3. **Unified Turn interface**: UI components never touch raw JSONL types — they only consume the unified `Turn`, `Message`, `OutputPart` types. This means format differences are fully encapsulated in the adapter layer.
4. **Scrollable panels**: Each card (SystemPrompts, ChatHistory, ToolInvocations) has `scrollable` class with `overflow-y: auto`
5. **Markdown everywhere**: All text content (prompts, messages, tool descriptions, output) rendered via MarkdownRenderer
6. **Collapsible sections**: Each panel has an expand/collapse toggle in its header. Individual items use `Collapsible` component with parent-controlled override.
7. **Newest-first ordering**: All items in all three panels are sorted in reverse order of appearance
8. **Token estimation**: System prompts use rough estimation (~4 chars/token); output tokens come from metadata
9. **No backend**: Pure client-side file parsing — no server needed
10. **Multi-file support**: Sidebar allows loading multiple JSONL files (mixed formats) and switching between them
11. **Collapsible sidebar**: Sidebar can be toggled to maximize content area
12. **Thinking parts**: Output `thinking` parts are grouped into the following text reply, rendered with a yellow background inside the assistant bubble rather than as separate entries

## Interactions & Animations

### Collapse / Expand

| Element | Mechanism | Visual Effect |
|---------|-----------|---------------|
| **Sidebar** | Toggle button `◀`/`▶` in sidebar header | Width transitions via `transition: all var(--transition-default)` (240ms ease); content hidden when collapsed |
| **Card-level toggle** | "Collapse All" / "Expand All" button in card header | Button background: `--md-cloud` when expanded, `--md-soft-blue` when collapsed; overrides all child `Collapsible` items |
| **Collapsible items** (prompts, tool calls) | Click on trigger row | Arrow indicator `▼` open / `▶` closed; content conditionally rendered (not animated); parent `collapsed` prop overrides local state |
| **ChatHistory collapsed** | Same card-level toggle | Each message shows single-line preview: `ASSISTANT: {content.slice(0, 80)}` with ellipsis, no markdown rendering |

### Hover Effects

| Element | Effect |
|---------|--------|
| **Message bubbles** (`.msg-bubble`) | `transform: translate(4px, -4px)` + `box-shadow: 4px 4px 0 var(--md-graphite)` via `transition-quick` (120ms) |
| **Collapsible trigger** (`.collapsible-trigger`) | Text color changes to `--md-ink` |
| **Drop zone** (hover) | Border color → `--md-sky-strong`, background → `--md-soft-blue` |
| **Drop zone** (drag-over) | Same as hover + `transform: scale(1.02)` |
| **Links** | Color `--md-sky-strong` → `--md-sky` + underline |
| **Buttons** (`.btn-primary`) | `transform: translate(7px, -7px)` + `box-shadow: 0 7px 0 rgba(0,0,0,1)` |
| **Buttons** (`.btn-secondary`) | Background `--md-cloud` → `--md-fog` |
| **Buttons** (`.btn-ghost`) | Background transparent → `--md-fog`, color `--md-slate` → `--md-ink` |
| **Scrollbar thumb** | Background `--md-slate` → `--md-ink` |
| **File list button** | Active: `--md-sunbeam` background; inactive: `--md-cloud` |

### Animations

| Name | Keyframes | Duration | Usage |
|------|-----------|----------|-------|
| `fadeIn` | `opacity: 0 → 1` | `--transition-default` (240ms) | `.animate-fade-in` class |
| `slideDown` | `opacity: 0, translateY(-10px) → opacity: 1, translateY(0)` | `--transition-default` (240ms) | `.animate-slide-down` class |

### Scrollbars
- 8px width, `--md-fog` track with 4px border-radius
- `--md-slate` thumb → `--md-ink` on hover
- Scrollable containers use `scrollbar-gutter: stable` to prevent layout shift

## Responsive Behavior

- Sidebar collapses to toggle button on small screens
- Main content fills full width
- Turn navigation remains accessible in header
- Panels stack vertically on narrow screens

// ── Log Source ──

export type LogSource = 'opencode' | 'claude-code';

// ── Parsed Turn (unified) ──

export interface Turn {
  turnIndex: number;
  startTimestamp: string;
  endTimestamp: string;
  sessionID: string;
  conversationID: string;
  system: string[];
  inputMessages: Message[];
  outputParts: OutputPart[];
  outputMeta: OutputMessage;
  source: LogSource;
}

// ── Message Schema ──

export interface ModelInfo {
  id?: string;
  providerID: string;
  modelID?: string;
  variant?: string;
}

export interface TokenInfo {
  input: number;
  output: number;
  reasoning: number;
  cache: {
    read: number;
    write: number;
  };
}

export interface MessageInfo {
  id: string;
  sessionID: string;
  role: 'user' | 'assistant';
  agent: string;
  model?: ModelInfo;
  tokens?: TokenInfo;
  cost?: number;
  finish?: 'stop' | 'tool-calls';
  time?: {
    created: number;
    completed?: number;
  };
  error?: {
    name: string;
    data: { message: string; statusCode?: number };
  };
  parentID?: string;
  mode?: string;
  path?: { cwd: string; root: string };
}

export interface TextPart {
  type: 'text';
  text: string;
  id?: string;
  sessionID?: string;
  messageID?: string;
}

export interface ToolUsePart {
  type: 'tool-use';
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface StepStartPart {
  type: 'step-start';
}

export interface ReasoningPart {
  type: 'reasoning';
  text: string;
}

export interface StepFinishPart {
  type: 'step-finish';
}

export interface PatchPart {
  type: 'patch';
  [key: string]: unknown;
}

export type Part =
  | TextPart
  | ToolUsePart
  | StepStartPart
  | ReasoningPart
  | StepFinishPart
  | PatchPart
  | { type: string; [key: string]: unknown };

export interface Message {
  info: MessageInfo;
  parts: Part[];
}

// ── Output Schema ──

export interface OutputMessage {
  id: string;
  sessionID: string;
  role: 'assistant';
  model: ModelInfo;
  agent: string;
  tokens: TokenInfo;
  cost: number;
  finish: 'stop' | 'tool-calls';
}

export interface ThinkingPart {
  type: 'thinking';
  text: string;
}

export interface TextOutputPart {
  type: 'text';
  text: string;
}

export interface ToolInvocationPart {
  type: 'tool-invocation';
  tool: string;
  input: Record<string, unknown>;
  state: 'completed' | 'error' | 'running';
  output?: {
    structured: unknown;
    content: Array<{ type: string; text: string }>;
  };
}

export type OutputPart = ThinkingPart | TextOutputPart | ToolInvocationPart;

// ── Raw JSONL Types (OpenCode) ──

export interface OpenCodeTurnStart {
  type: 'turn_start';
  timestamp: string;
  sessionID: string;
  conversationID: string;
  turnIndex: number;
  input: {
    system: string[];
    messages: Message[];
  };
}

export interface OpenCodeTurnComplete {
  type: 'turn_complete';
  timestamp: string;
  sessionID: string;
  conversationID: string;
  turnIndex: number;
  output: {
    message: OutputMessage;
    parts: OutputPart[];
  };
}

// ── Raw JSONL Types (Claude Code) ──

export interface ClaudeCodeMessage {
  type: string;
  message: {
    role: string;
    content: string | Array<{ type: string; text?: string; [key: string]: unknown }>;
  };
  isMeta?: boolean;
  uuid: string;
  timestamp: string;
}

export interface ClaudeCodeTurnStart {
  type: 'turn_start';
  timestamp: string;
  sessionID: string;
  conversationID: string;
  turnIndex: number;
  input: {
    system: string[];
    messages: ClaudeCodeMessage[];
  };
}

export interface ClaudeCodeOutputMessage {
  id: string;
  sessionID: string;
  role: string;
  model: { id?: string; providerID: string; variant?: string };
  agent: string;
  tokens: TokenInfo;
  cost: number;
  finish: string;
}

export interface ClaudeCodeOutputPart {
  type: string;
  text?: string;
  tool?: string;
  input?: Record<string, unknown> | string;
  state?: string;
  output?: {
    structured: unknown;
    content: Array<{ type: string; text: string }>;
  };
}

export interface ClaudeCodeTurnComplete {
  type: 'turn_complete';
  timestamp: string;
  sessionID: string;
  conversationID: string;
  turnIndex: number;
  output: {
    message: ClaudeCodeOutputMessage;
    parts: ClaudeCodeOutputPart[];
  };
}

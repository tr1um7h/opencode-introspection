import type {
  Turn,
  LogSource,
  Message,
  MessageInfo,
  Part,
  OutputMessage,
  OutputPart,
  ClaudeCodeTurnStart,
  ClaudeCodeTurnComplete,
  ClaudeCodeMessage,
  ClaudeCodeOutputPart,
} from '../types';

export const source: LogSource = 'claude-code';

/**
 * Convert a Claude Code message into the unified Message format.
 */
function convertMessage(raw: ClaudeCodeMessage, sessionID: string): Message {
  const content = raw.message.content;
  let parts: Part[];

  if (typeof content === 'string') {
    parts = [{ type: 'text', text: content }];
  } else if (Array.isArray(content)) {
    parts = content
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => ({ type: 'text' as const, text: block.text! }));
  } else {
    parts = [];
  }

  const info: MessageInfo = {
    id: raw.uuid,
    sessionID,
    role: raw.message.role === 'assistant' ? 'assistant' : 'user',
    agent: '',
    time: {
      created: new Date(raw.timestamp).getTime(),
    },
  };

  return { info, parts };
}

/**
 * Convert Claude Code's finish value to unified format.
 */
function convertFinish(raw: string): 'stop' | 'tool-calls' {
  if (raw === 'tool_use') return 'tool-calls';
  return 'stop';
}

/**
 * Convert Claude Code tool-invocation input (may be string or object).
 */
function convertToolInput(input: Record<string, unknown> | string | undefined): Record<string, unknown> {
  if (!input) return {};
  if (typeof input === 'string') {
    try {
      return JSON.parse(input);
    } catch {
      return { raw: input };
    }
  }
  return input;
}

/**
 * Convert Claude Code output parts to unified OutputPart format.
 */
function convertOutputPart(raw: ClaudeCodeOutputPart): OutputPart {
  if (raw.type === 'thinking') {
    return { type: 'thinking', text: raw.text || '' };
  }
  if (raw.type === 'text') {
    return { type: 'text', text: raw.text || '' };
  }
  if (raw.type === 'tool-invocation') {
    return {
      type: 'tool-invocation',
      tool: raw.tool || '',
      input: convertToolInput(raw.input),
      state: (raw.state === 'completed' || raw.state === 'error') ? raw.state : 'running',
      output: raw.output,
    };
  }
  // Fallback: return as text
  return { type: 'text', text: JSON.stringify(raw) };
}

/**
 * Convert Claude Code output message to unified OutputMessage format.
 */
function convertOutputMessage(
  raw: ClaudeCodeTurnComplete['output']['message'],
  sessionID: string
): OutputMessage {
  return {
    id: raw.id || '',
    sessionID,
    role: 'assistant',
    model: {
      id: raw.model?.id,
      providerID: raw.model?.providerID || '',
      variant: raw.model?.variant,
    },
    agent: raw.agent || '',
    tokens: raw.tokens || { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    cost: raw.cost || 0,
    finish: convertFinish(raw.finish || ''),
  };
}

export function parseTurn(
  start: ClaudeCodeTurnStart,
  complete: ClaudeCodeTurnComplete
): Turn {
  const sessionID = start.sessionID;
  const inputMessages = start.input.messages.map((m) => convertMessage(m, sessionID));
  const outputParts = complete.output.parts.map(convertOutputPart);
  const outputMeta = convertOutputMessage(complete.output.message, sessionID);

  return {
    turnIndex: start.turnIndex,
    startTimestamp: start.timestamp,
    endTimestamp: complete.timestamp,
    sessionID,
    conversationID: start.conversationID,
    system: start.input.system,
    inputMessages,
    outputParts,
    outputMeta,
    source,
  };
}

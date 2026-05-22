import type {
  Turn,
  OpenCodeTurnStart,
  OpenCodeTurnComplete,
  ClaudeCodeTurnStart,
  ClaudeCodeTurnComplete,
  LogSource,
} from './types';
import { parseTurn as parseOpenCode } from './adapters/opencode';
import { parseTurn as parseClaudeCode } from './adapters/claude-code';

/**
 * Detect whether a JSONL content is from OpenCode or Claude Code.
 *
 * Heuristic: OpenCode messages have `info` + `parts` keys.
 * Claude Code messages have `type` + `message` + `uuid` + `timestamp` keys.
 */
export function detectFormat(content: string): LogSource {
  const lines = content.split('\n').map((l) => l.trim()).filter(Boolean);

  for (const line of lines) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    if (parsed.type !== 'turn_start') continue;

    const messages = (parsed as { input?: { messages?: unknown[] } }).input?.messages;
    if (!Array.isArray(messages) || messages.length === 0) continue;

    const first = messages[0] as Record<string, unknown>;
    if ('info' in first && 'parts' in first) {
      return 'opencode';
    }
    if ('message' in first && 'uuid' in first) {
      return 'claude-code';
    }
  }

  // Default fallback
  return 'opencode';
}

/**
 * Parse a JSONL string into an array of Turn objects.
 * Auto-detects the format and uses the appropriate adapter.
 */
export function parseJsonl(content: string): Turn[] {
  const format = detectFormat(content);
  const lines = content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (format === 'claude-code') {
    return parseClaudeCodeJsonl(lines);
  }
  return parseOpenCodeJsonl(lines);
}

function parseOpenCodeJsonl(lines: string[]): Turn[] {
  const starts = new Map<number, OpenCodeTurnStart>();
  const completes = new Map<number, OpenCodeTurnComplete>();

  for (const line of lines) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    if (parsed.type === 'turn_start') {
      starts.set(parsed.turnIndex as number, parsed as unknown as OpenCodeTurnStart);
    } else if (parsed.type === 'turn_complete') {
      completes.set(parsed.turnIndex as number, parsed as unknown as OpenCodeTurnComplete);
    }
  }

  return buildTurns(starts, completes, parseOpenCode);
}

function parseClaudeCodeJsonl(lines: string[]): Turn[] {
  const starts = new Map<number, ClaudeCodeTurnStart>();
  const completes = new Map<number, ClaudeCodeTurnComplete>();

  for (const line of lines) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    if (parsed.type === 'turn_start') {
      starts.set(parsed.turnIndex as number, parsed as unknown as ClaudeCodeTurnStart);
    } else if (parsed.type === 'turn_complete') {
      completes.set(parsed.turnIndex as number, parsed as unknown as ClaudeCodeTurnComplete);
    }
  }

  return buildTurns(starts, completes, parseClaudeCode);
}

function buildTurns<S, C>(
  starts: Map<number, S>,
  completes: Map<number, C>,
  adapter: (start: S, complete: C) => Turn
): Turn[] {
  const turnIndices = Array.from(starts.keys()).sort((a, b) => a - b);
  const turns: Turn[] = [];

  for (const idx of turnIndices) {
    const start = starts.get(idx)!;
    const complete = completes.get(idx);
    if (!complete) continue;

    turns.push(adapter(start, complete));
  }

  return turns;
}

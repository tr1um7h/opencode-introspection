import type {
  JsonlLine,
  TurnStart,
  TurnComplete,
  Turn,
} from './types';

/**
 * Parse a JSONL string into an array of Turn objects.
 * Pairs turn_start and turn_complete lines by turnIndex.
 */
export function parseJsonl(content: string): Turn[] {
  const lines = content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const starts = new Map<number, TurnStart>();
  const completes = new Map<number, TurnComplete>();

  for (const line of lines) {
    let parsed: JsonlLine;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    if (parsed.type === 'turn_start') {
      starts.set(parsed.turnIndex, parsed as TurnStart);
    } else if (parsed.type === 'turn_complete') {
      completes.set(parsed.turnIndex, parsed as TurnComplete);
    }
  }

  const turnIndices = Array.from(starts.keys()).sort((a, b) => a - b);
  const turns: Turn[] = [];

  for (const idx of turnIndices) {
    const start = starts.get(idx)!;
    const complete = completes.get(idx);

    if (!complete) {
      // Incomplete turn, skip
      continue;
    }

    turns.push({
      turnIndex: idx,
      startTimestamp: start.timestamp,
      endTimestamp: complete.timestamp,
      sessionID: start.sessionID,
      conversationID: start.conversationID,
      system: start.input.system,
      inputMessages: start.input.messages,
      outputParts: complete.output.parts,
      outputMeta: complete.output.message,
    });
  }

  return turns;
}

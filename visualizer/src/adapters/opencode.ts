import type {
  Turn,
  LogSource,
  OpenCodeTurnStart,
  OpenCodeTurnComplete,
} from '../types';

export const source: LogSource = 'opencode';

export function parseTurn(
  start: OpenCodeTurnStart,
  complete: OpenCodeTurnComplete
): Turn {
  return {
    turnIndex: start.turnIndex,
    startTimestamp: start.timestamp,
    endTimestamp: complete.timestamp,
    sessionID: start.sessionID,
    conversationID: start.conversationID,
    system: start.input.system,
    inputMessages: start.input.messages,
    outputParts: complete.output.parts,
    outputMeta: complete.output.message,
    source,
  };
}

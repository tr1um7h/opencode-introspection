import React from 'react';
import { SystemPrompts } from './SystemPrompts';
import { ChatHistory } from './ChatHistory';
import { ToolInvocations } from './ToolInvocations';
import type { Turn } from '../types';

interface TurnViewProps {
  turn: Turn;
}

export const TurnView: React.FC<TurnViewProps> = ({ turn }) => {
  const toolParts = turn.outputParts.filter(
    (p) => p.type === 'tool-invocation'
  ) as import('../types').ToolInvocationPart[];

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 'var(--space-md)',
        height: '100%',
        padding: 'var(--space-md)',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      {/* Left column: System Prompts */}
      <div style={{ minHeight: 0, minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <SystemPrompts prompts={turn.system} />
      </div>

      {/* Right column: Chat History (top, 60%) + Tool Invocations (bottom, 40%) — fixed split */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
        <div style={{ flex: '3 3 0', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <ChatHistory messages={turn.inputMessages} outputParts={turn.outputParts} />
        </div>
        <div style={{ flex: '2 2 0', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <ToolInvocations parts={toolParts} tokens={turn.outputMeta.tokens} />
        </div>
      </div>
    </div>
  );
};

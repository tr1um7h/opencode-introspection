import React, { useState } from 'react';
import { Collapsible } from './Collapsible';
import { MarkdownRenderer } from './MarkdownRenderer';

interface SystemPromptsProps {
  prompts: string[];
}

export const SystemPrompts: React.FC<SystemPromptsProps> = ({ prompts }) => {
  const [collapsed, setCollapsed] = useState(false);

  // Newest first: reverse order
  const sorted = [...prompts].reverse();

  // Estimate tokens (rough: ~4 chars per token)
  const totalChars = prompts.reduce((sum, p) => sum + p.length, 0);
  const estimatedTokens = Math.round(totalChars / 4);

  return (
    <div className="card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
          <span>&#128196;</span>
          <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-small)' }}>
            System Prompts
          </span>
          <span style={{ fontSize: 'var(--font-tiny)', color: 'var(--md-slate)' }}>
            {prompts.length} prompt{prompts.length !== 1 ? 's' : ''}
          </span>
        </div>
        <button
          onClick={() => setCollapsed(!collapsed)}
          style={{
            fontSize: 'var(--font-tiny)',
            padding: '2px var(--space-sm)',
            border: 'var(--border-strong)',
            borderRadius: 'var(--radius-micro)',
            background: collapsed ? 'var(--md-soft-blue)' : 'var(--md-cloud)',
            cursor: 'pointer',
            fontWeight: 'var(--font-weight-bold)',
          }}
        >
          {collapsed ? 'Expand All' : 'Collapse All'}
        </button>
      </div>
      <div
        className="card-body scrollable"
        style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', wordWrap: 'break-word' }}
      >
        {sorted.map((prompt, i) => {
          const originalIndex = prompts.length - i;
          return (
            <Collapsible
              key={i}
              title={`Prompt ${originalIndex}`}
              subtitle={`${prompt.length.toLocaleString()} chars`}
              defaultOpen={true}
              collapsed={collapsed}
            >
              <div style={{ overflowX: 'hidden', wordWrap: 'break-word' }}>
                <MarkdownRenderer content={prompt} />
              </div>
            </Collapsible>
          );
        })}
      </div>
      <div
        style={{
          padding: 'var(--space-sm) var(--space-md)',
          borderTop: 'var(--border-strong)',
          fontSize: 'var(--font-tiny)',
          color: 'var(--md-slate)',
        }}
      >
        ~{estimatedTokens.toLocaleString()} tokens
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { Collapsible } from './Collapsible';
import { Badge } from './Badge';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { ToolInvocationPart, TokenInfo } from '../types';

interface ToolInvocationsProps {
  parts: ToolInvocationPart[];
  tokens?: TokenInfo;
}

export const ToolInvocations: React.FC<ToolInvocationsProps> = ({ parts, tokens }) => {
  const [collapsed, setCollapsed] = useState(false);

  // Newest first
  const sorted = [...parts].reverse();

  const statusVariant = (state: string) => {
    if (state === 'completed') return 'completed' as const;
    if (state === 'error') return 'error' as const;
    return 'running' as const;
  };

  return (
    <div className="card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
          <span>&#128295;</span>
          <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-small)' }}>
            Tool Invocations
          </span>
          <span style={{ fontSize: 'var(--font-tiny)', color: 'var(--md-slate)' }}>
            {parts.length} call{parts.length !== 1 ? 's' : ''}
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
        style={{ flex: 1, overflowY: 'auto' }}
      >
        {sorted.length === 0 && (
          <div style={{ color: 'var(--md-slate)', fontSize: 'var(--font-small)', textAlign: 'center', padding: 'var(--space-lg)' }}>
            No tool invocations in this turn
          </div>
        )}
        {sorted.map((part, i) => (
          <Collapsible
            key={i}
            title={
              <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
                <span style={{ fontFamily: 'monospace', fontSize: 'var(--font-small)' }}>&gt;_</span>
                <span style={{ fontFamily: 'monospace', fontSize: 'var(--font-small)' }}>{part.tool}</span>
                <Badge variant={statusVariant(part.state)}>{part.state.toUpperCase()}</Badge>
              </span>
            }
            defaultOpen={true}
            collapsed={collapsed}
          >
            {/* INPUT */}
            <div style={{ marginBottom: 'var(--space-sm)' }}>
              <div style={{ fontSize: 'var(--font-tiny)', fontWeight: 'var(--font-weight-bold)', color: 'var(--md-sunbeam-dark)', marginBottom: 'var(--space-xs)' }}>
                INPUT:
              </div>
              <div
                style={{
                  background: 'var(--md-fog)',
                  border: 'var(--border-strong)',
                  borderRadius: 'var(--radius-micro)',
                  padding: 'var(--space-sm)',
                  fontSize: 'var(--font-tiny)',
                  fontFamily: 'monospace',
                  maxHeight: '200px',
                  overflowY: 'auto',
                }}
              >
                {Object.entries(part.input).map(([key, value]) => (
                  <div key={key} style={{ marginBottom: 'var(--space-xs)' }}>
                    <span style={{ color: 'var(--md-sunbeam-dark)', fontWeight: 'var(--font-weight-bold)' }}>
                      {key}:
                    </span>{' '}
                    <span style={{ color: 'var(--md-ink)', wordBreak: 'break-word' }}>
                      {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* OUTPUT */}
            {part.output && (
              <div>
                <div style={{ fontSize: 'var(--font-tiny)', fontWeight: 'var(--font-weight-bold)', color: 'var(--md-slate)', marginBottom: 'var(--space-xs)' }}>
                  OUTPUT:
                </div>
                <div
                  style={{
                    background: 'var(--md-fog)',
                    border: 'var(--border-strong)',
                    borderRadius: 'var(--radius-micro)',
                    padding: 'var(--space-sm)',
                    fontSize: 'var(--font-tiny)',
                    fontFamily: 'monospace',
                    maxHeight: '300px',
                    overflowY: 'auto',
                  }}
                >
                  {part.output.content && part.output.content.length > 0 ? (
                    part.output.content.map((c, ci) => (
                      <MarkdownRenderer key={ci} content={c.text} />
                    ))
                  ) : part.output.structured ? (
                    <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {JSON.stringify(part.output.structured, null, 2)}
                    </pre>
                  ) : (
                    <span style={{ color: 'var(--md-slate)' }}>No output</span>
                  )}
                </div>
              </div>
            )}
          </Collapsible>
        ))}
      </div>

      {/* Token footer */}
      {tokens && (
        <div
          style={{
            padding: 'var(--space-sm) var(--space-md)',
            borderTop: 'var(--border-strong)',
            fontSize: 'var(--font-tiny)',
            color: 'var(--md-slate)',
            display: 'flex',
            gap: 'var(--space-md)',
            flexWrap: 'wrap',
          }}
        >
          <span>Sysprompt:{tokens.input}</span>
          <span>Chat:{tokens.input}</span>
          <span>I:{tokens.input}</span>
          <span>O:{tokens.output}</span>
          {tokens.reasoning > 0 && <span>R:{tokens.reasoning}</span>}
          {tokens.cache && (
            <>
              <span>Cache R:{tokens.cache.read}</span>
              <span>Cache W:{tokens.cache.write}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};

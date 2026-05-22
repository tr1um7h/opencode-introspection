import React from 'react';

interface HeaderProps {
  sessionID: string;
  turnIndex: number;
  totalTurns: number;
  timestamp: string;
  agent: string;
  onPrev: () => void;
  onNext: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  sessionID,
  turnIndex,
  totalTurns,
  timestamp,
  agent,
  onPrev,
  onNext,
}) => {
  const truncatedSession = sessionID.length > 20
    ? sessionID.slice(0, 20) + '...'
    : sessionID;

  return (
    <header
      style={{
        background: 'var(--md-sunbeam)',
        borderBottom: 'var(--border-strong)',
        padding: 'var(--space-sm) var(--space-lg)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: '48px',
        flexShrink: 0,
      }}
    >
      {/* Left: icon + title + session ID */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
        <span style={{ fontSize: 'var(--font-h3)' }}>&#128193;</span>
        <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-body)' }}>
          OpenCode Visualizer
        </span>
        <span style={{ fontSize: 'var(--font-tiny)', color: 'var(--md-slate)', marginLeft: 'var(--space-xs)' }}>
          {truncatedSession}
        </span>
      </div>

      {/* Center: Turn navigation */}
      {totalTurns > 0 && (
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
        <button
          onClick={onPrev}
          disabled={turnIndex <= 0}
          style={{
            width: '28px',
            height: '28px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'var(--border-strong)',
            borderRadius: 'var(--radius-micro)',
            background: 'var(--md-cloud)',
            cursor: turnIndex <= 0 ? 'default' : 'pointer',
            opacity: turnIndex <= 0 ? 0.5 : 1,
            fontWeight: 'var(--font-weight-bold)',
          }}
        >
          &lt;
        </button>
        <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-small)' }}>
          Turn {turnIndex + 1} / {totalTurns}
        </span>
        <button
          onClick={onNext}
          disabled={turnIndex >= totalTurns - 1}
          style={{
            width: '28px',
            height: '28px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'var(--border-strong)',
            borderRadius: 'var(--radius-micro)',
            background: 'var(--md-cloud)',
            cursor: turnIndex >= totalTurns - 1 ? 'default' : 'pointer',
            opacity: turnIndex >= totalTurns - 1 ? 0.5 : 1,
            fontWeight: 'var(--font-weight-bold)',
          }}
        >
          &gt;
        </button>
      </div>
      )}

      {/* Right: timestamp + agent */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
        <span style={{ fontSize: 'var(--font-tiny)', color: 'var(--md-slate)' }}>
          {timestamp ? new Date(timestamp).toLocaleString() : ''}
        </span>
        {agent && (
          <span
            style={{
              background: '#22c55e',
              color: 'white',
              padding: '2px var(--space-sm)',
              borderRadius: 'var(--radius-micro)',
              fontSize: 'var(--font-tiny)',
              fontWeight: 'var(--font-weight-bold)',
            }}
          >
            {agent}
          </span>
        )}
      </div>
    </header>
  );
};

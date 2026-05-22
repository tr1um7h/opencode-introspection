import React from 'react';
import { Header } from './components/Header';
import { FileLoader } from './components/FileLoader';
import { TurnView } from './components/TurnView';
import { useJsonlParser } from './hooks/useJsonlParser';

import '../styles/design-tokens.css';
import '../styles/global.css';

const App: React.FC = () => {
  const {
    files,
    activeFileIndex,
    turns,
    activeTurnIndex,
    error,
    loadFile,
    selectFile,
    nextTurn,
    prevTurn,
    activeTurn,
  } = useJsonlParser();

  const [sidebarOpen, setSidebarOpen] = React.useState(true);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      <Header
        sessionID={activeTurn?.sessionID || ''}
        turnIndex={activeTurnIndex}
        totalTurns={turns.length}
        timestamp={activeTurn?.startTimestamp || ''}
        agent={activeTurn?.outputMeta?.agent || ''}
        onPrev={prevTurn}
        onNext={nextTurn}
      />

      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {/* Sidebar */}
        <div
          style={{
            width: sidebarOpen ? '16.67%' : undefined,
            minWidth: sidebarOpen ? '140px' : undefined,
            maxWidth: sidebarOpen ? '220px' : undefined,
            borderRight: 'var(--border-strong)',
            background: 'var(--md-cloud)',
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            transition: 'all var(--transition-default)',
          }}
        >
          {/* Sidebar header */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: 'var(--space-sm) var(--space-md)',
              borderBottom: 'var(--border-strong)',
              background: 'var(--md-fog)',
            }}
          >
            {sidebarOpen && (
              <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-small)' }}>
                Log Files
              </span>
            )}
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              style={{
                fontSize: 'var(--font-tiny)',
                padding: '2px var(--space-sm)',
                border: 'var(--border-strong)',
                borderRadius: 'var(--radius-micro)',
                background: 'var(--md-cloud)',
                cursor: 'pointer',
                fontWeight: 'var(--font-weight-bold)',
                marginLeft: sidebarOpen ? undefined : 'auto',
                marginRight: sidebarOpen ? undefined : 'auto',
              }}
              title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            >
              {sidebarOpen ? '\u25C0' : '\u25B6'}
            </button>
          </div>

          {sidebarOpen && (
            <FileLoader
              files={files}
              activeFileIndex={activeFileIndex}
              onLoad={loadFile}
              onSelectFile={selectFile}
            />
          )}
        </div>

        {/* Main content */}
        <div
          style={{
            flex: 1,
            background: 'var(--md-cream)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {error && (
            <div
              style={{
                padding: 'var(--space-md)',
                background: 'rgba(255, 113, 105, 0.15)',
                color: 'var(--md-watermelon)',
                fontSize: 'var(--font-small)',
                borderBottom: 'var(--border-strong)',
              }}
            >
              {error}
            </div>
          )}

          {activeTurn ? (
            <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <TurnView turn={activeTurn} />
            </div>
          ) : (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--md-slate)',
                fontSize: 'var(--font-body)',
              }}
            >
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '48px', marginBottom: 'var(--space-md)' }}>&#128196;</div>
                <div>Drop .jsonl files on the sidebar to get started</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;

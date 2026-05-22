import React, { useState } from 'react';
import { Badge } from './Badge';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { Message, OutputPart } from '../types';

interface ChatHistoryProps {
  messages: Message[];
  outputParts: OutputPart[];
}

export const ChatHistory: React.FC<ChatHistoryProps> = ({ messages, outputParts }) => {
  const [collapsed, setCollapsed] = useState(false);

  // Count text parts
  const inputTextParts = messages.reduce(
    (count, msg) => count + msg.parts.filter((p) => p.type === 'text').length,
    0
  );
  const outputTextParts = outputParts.filter((p) => p.type === 'text').length;
  const totalTextParts = inputTextParts + outputTextParts;

  // Build display items: messages + output assistant text, newest first
  interface DisplayItem {
    id: string;
    role: 'user' | 'assistant';
    agent: string;
    content: string;
    thinkingContent: string[] | null;
    type: 'input' | 'output';
    order: number;
  }

  const items: DisplayItem[] = [];
  let order = 0;

  for (const msg of messages) {
    const textParts = msg.parts.filter((p) => p.type === 'text');
    for (const part of textParts) {
      items.push({
        id: msg.info.id + '-' + order,
        role: msg.info.role,
        agent: msg.info.agent || '',
        content: (part as { type: 'text'; text: string }).text,
        thinkingContent: null,
        type: 'input',
        order: order++,
      });
    }
  }

  // Group thinking parts with the text part that follows them
  let pendingThinking: string[] = [];
  for (const part of outputParts) {
    if (part.type === 'thinking') {
      pendingThinking.push(part.text);
    } else if (part.type === 'text') {
      items.push({
        id: 'output-' + order,
        role: 'assistant',
        agent: '',
        content: part.text,
        thinkingContent: pendingThinking.length > 0 ? [...pendingThinking] : null,
        type: 'output',
        order: order++,
      });
      pendingThinking = [];
    }
  }
  // Edge case: thinking parts with no following text part
  if (pendingThinking.length > 0) {
    items.push({
      id: 'thinking-' + order,
      role: 'assistant',
      agent: '',
      content: '',
      thinkingContent: [...pendingThinking],
      type: 'output',
      order: order++,
    });
  }

  // Sort newest first
  const sorted = [...items].reverse();

  return (
    <>
      <style>{`
        .msg-bubble {
          transition: transform var(--transition-quick), box-shadow var(--transition-quick);
        }
        .msg-bubble:hover {
          transform: translate(4px, -4px);
          box-shadow: 4px 4px 0 var(--md-graphite);
        }
      `}</style>
    <div className="card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
          <span>&#128172;</span>
          <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-small)' }}>
            Chat History
          </span>
          <span style={{ fontSize: 'var(--font-tiny)', color: 'var(--md-slate)' }}>
            {messages.length} msg, {totalTextParts} text parts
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
        style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-sm)' }}
      >
        {sorted.map((item) => {
          const isAssistant = item.role === 'assistant';
          const isThinking = item.id.startsWith('thinking-');
          const hasThinking = item.thinkingContent && item.thinkingContent.length > 0;

          if (collapsed) {
            return (
              <div
                key={item.id}
                className="msg-bubble"
                style={{
                  padding: 'var(--space-xs) var(--space-sm)',
                  borderLeft: isAssistant ? '3px solid #22c55e' : '3px solid var(--md-sky-strong)',
                  marginBottom: 'var(--space-xs)',
                  fontSize: 'var(--font-tiny)',
                  color: 'var(--md-slate)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {isAssistant ? 'ASSISTANT' : 'USER'}
                {isThinking ? ' (thinking)' : ''}{hasThinking && !isThinking ? ` (+${item.thinkingContent!.length} thinking)` : ''}: {item.content.slice(0, 80)}
              </div>
            );
          }

          return (
            <div
              key={item.id}
              className="msg-bubble"
              style={{
                borderLeft: isAssistant ? '3px solid #22c55e' : '3px solid var(--md-sky-strong)',
                marginBottom: 'var(--space-sm)',
                padding: 'var(--space-sm)',
                background: 'var(--md-cloud)',
                border: 'var(--border-strong)',
                borderLeftWidth: '3px',
                borderLeftStyle: 'solid',
                borderLeftColor: isAssistant ? '#22c55e' : 'var(--md-sky-strong)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', marginBottom: 'var(--space-xs)' }}>
                {isAssistant ? (
                  <Badge variant="assistant">ASSISTANT</Badge>
                ) : (
                  <Badge variant="user">USER</Badge>
                )}
                {isThinking && (
                  <Badge variant="system">THINKING</Badge>
                )}
                {item.agent && (
                  <span style={{ fontSize: 'var(--font-tiny)', color: 'var(--md-slate)' }}>
                    {item.agent}
                  </span>
                )}
              </div>
              {hasThinking && (
                <div style={{
                  background: '#fef9c3',
                  borderLeft: '3px solid #eab308',
                  borderRadius: 'var(--radius-micro)',
                  padding: 'var(--space-sm)',
                  marginBottom: item.content ? 'var(--space-sm)' : 0,
                  fontSize: 'var(--font-small)',
                }}>
                  <div style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-tiny)', color: '#a16207', marginBottom: 'var(--space-xs)' }}>
                    THINKING
                  </div>
                  {item.thinkingContent!.map((t, i) => (
                    <MarkdownRenderer key={i} content={t} />
                  ))}
                </div>
              )}
              {item.content && <MarkdownRenderer content={item.content} />}
            </div>
          );
        })}
      </div>
    </div>
    </>
  );
};

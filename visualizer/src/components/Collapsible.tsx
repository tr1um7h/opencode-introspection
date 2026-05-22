import React, { useState, useEffect } from 'react';

interface CollapsibleProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  defaultOpen?: boolean;
  collapsed?: boolean;
  children: React.ReactNode;
}

export const Collapsible: React.FC<CollapsibleProps> = ({
  title,
  subtitle,
  defaultOpen = true,
  collapsed = false,
  children,
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  // When parent collapses/expands, override local state
  useEffect(() => {
    setIsOpen(!collapsed);
  }, [collapsed]);

  const effectiveOpen = collapsed ? false : isOpen;

  return (
    <div className="collapsible-item" style={{ borderBottom: 'var(--border-strong)', padding: 'var(--space-sm) 0' }}>
      <div
        className="collapsible-trigger"
        onClick={() => setIsOpen(!isOpen)}
        style={{ width: '100%', justifyContent: 'space-between' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', flex: 1, minWidth: 0 }}>
          <span style={{ flexShrink: 0, fontSize: 'var(--font-small)', color: 'var(--md-slate)' }}>
            {effectiveOpen ? '\u25BC' : '\u25B6'}
          </span>
          <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-small)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {title}
          </span>
        </div>
        {subtitle && (
          <span style={{ fontSize: 'var(--font-tiny)', color: 'var(--md-slate)', flexShrink: 0 }}>
            {subtitle}
          </span>
        )}
      </div>
      {effectiveOpen && (
        <div style={{ marginTop: 'var(--space-sm)', paddingLeft: 'var(--space-lg)' }}>
          {children}
        </div>
      )}
    </div>
  );
};

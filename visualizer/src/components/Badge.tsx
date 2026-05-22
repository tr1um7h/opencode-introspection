import React from 'react';

interface BadgeProps {
  variant: 'user' | 'assistant' | 'system' | 'info' | 'success' | 'warning' | 'error' | 'completed' | 'running';
  children: React.ReactNode;
}

export const Badge: React.FC<BadgeProps> = ({ variant, children }) => {
  const className = variant === 'completed' || variant === 'running'
    ? 'badge badge-success'
    : variant === 'error'
    ? 'badge badge-error'
    : `badge badge-${variant}`;

  return <span className={className}>{children}</span>;
};

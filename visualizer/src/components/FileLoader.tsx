import React, { useRef, useState } from 'react';
import { Badge } from './Badge';
import type { LoadedFile } from '../hooks/useJsonlParser';

interface FileLoaderProps {
  files: LoadedFile[];
  activeFileIndex: number;
  onLoad: (file: File) => void;
  onSelectFile: (index: number) => void;
}

export const FileLoader: React.FC<FileLoaderProps> = ({ files, activeFileIndex, onLoad, onSelectFile }) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const droppedFiles = Array.from(e.dataTransfer.files).filter((f) => f.name.endsWith('.jsonl'));
    droppedFiles.forEach((f) => onLoad(f));
  };

  const handleClick = () => {
    inputRef.current?.click();
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []).filter((f) => f.name.endsWith('.jsonl'));
    selectedFiles.forEach((f) => onLoad(f));
    // Reset so same file can be re-selected
    e.target.value = '';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 'var(--space-md)' }}>
      <div
        className={`drop-zone${isDragOver ? ' drag-over' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={handleClick}
        style={{ padding: 'var(--space-sm)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      >
        <div style={{ fontSize: '14px', color: 'var(--md-slate)' }}>
          Drop files or click to add
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".jsonl"
          multiple
          onChange={handleChange}
          style={{ display: 'none' }}
        />
      </div>

      {files.length > 0 && (
        <div style={{ marginTop: 'var(--space-sm)', display: 'flex', flexDirection: 'column', gap: 'var(--space-xs)', overflowY: 'auto', flex: 1 }}>
          {files.map((file, i) => (
            <button
              key={i}
              onClick={() => onSelectFile(i)}
              style={{
                background: i === activeFileIndex ? 'var(--md-sunbeam)' : 'var(--md-cloud)',
                color: 'var(--md-graphite)',
                fontWeight: 'var(--font-weight-bold)',
                fontSize: 'var(--font-small)',
                textAlign: 'left',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                padding: 'var(--space-sm) var(--space-md)',
                border: 'var(--border-strong)',
                borderRadius: 'var(--radius-micro)',
                cursor: 'pointer',
                display: 'block',
                width: '100%',
              }}
              title={`${file.name} (${file.turns.length} turns)`}
            >
              <Badge variant={file.source === 'claude-code' ? 'system' : 'user'}>
                {file.source === 'claude-code' ? 'CC' : 'OC'}
              </Badge>
              {' '}{file.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

import { useState, useCallback } from 'react';
import { parseJsonl, detectFormat } from '../parser';
import type { Turn, LogSource } from '../types';

export interface LoadedFile {
  name: string;
  turns: Turn[];
  source: LogSource;
}

export interface UseJsonlParserReturn {
  files: LoadedFile[];
  activeFileIndex: number;
  turns: Turn[];
  activeTurnIndex: number;
  error: string | null;
  loadFile: (file: File) => void;
  selectFile: (index: number) => void;
  nextTurn: () => void;
  prevTurn: () => void;
  activeTurn: Turn | null;
}

export function useJsonlParser(): UseJsonlParserReturn {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [activeTurnIndex, setActiveTurnIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const loadFile = useCallback((file: File) => {
    setError(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const source = detectFormat(text);
        const parsed = parseJsonl(text);
        if (parsed.length === 0) {
          setError('No valid turns found in file');
          return;
        }

        setFiles((prev) => {
          const newFiles = [...prev, { name: file.name, turns: parsed, source }];
          // Auto-select newly added file
          setActiveFileIndex(newFiles.length - 1);
          setActiveTurnIndex(parsed.length - 1);
          return newFiles;
        });
      } catch (err) {
        setError(`Parse error: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    reader.onerror = () => {
      setError('Failed to read file');
    };
    reader.readAsText(file);
  }, []);

  const selectFile = useCallback((index: number) => {
    setActiveFileIndex(index);
    setActiveTurnIndex(0);
  }, []);

  const turns = files[activeFileIndex]?.turns ?? [];

  const nextTurn = useCallback(() => {
    setActiveTurnIndex((prev) => Math.min(prev + 1, turns.length - 1));
  }, [turns.length]);

  const prevTurn = useCallback(() => {
    setActiveTurnIndex((prev) => Math.max(prev - 1, 0));
  }, []);

  const activeTurn = turns.length > 0 ? turns[activeTurnIndex] ?? null : null;

  return {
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
  };
}

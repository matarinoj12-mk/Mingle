import React, { useState, useRef, useEffect } from 'react';
import { Terminal, CornerDownLeft } from 'lucide-react';

interface CommandBarProps {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onExecute: (rawCommand: string) => void;
  onLiveSearch: (term: string) => void;
  statusMessage: string | null;
}

const COMMAND_SUGGESTIONS = [
  'new',
  'ls',
  'vault',
  'cli',
  'open <slug>',
  'inspect <host>',
  'find <query>',
  'yank',
  'curl',
  'help',
];

export function CommandBar({
  inputRef,
  onExecute,
  onLiveSearch,
  statusMessage,
}: CommandBarProps) {
  const [value, setValue] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [showHelp, setShowHelp] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowHelp(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setValue(next);
    setHistoryIdx(-1);
    if (next.startsWith('/')) {
      onLiveSearch(next.slice(1));
    } else if (next.startsWith('find ')) {
      onLiveSearch(next.slice(5));
    } else if (next === '') {
      onLiveSearch('');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const cmd = value.trim();
      if (!cmd) {
        onLiveSearch('');
        return;
      }
      setHistory((prev) => [cmd, ...prev.slice(0, 29)]);
      setHistoryIdx(-1);
      onExecute(cmd);
      if (!cmd.startsWith('/') && !cmd.startsWith('find ')) {
        setValue('');
      }
      setShowHelp(false);
    } else if (e.key === 'ArrowUp') {
      if (history.length === 0) return;
      e.preventDefault();
      const nextIdx = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(nextIdx);
      setValue(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setValue('');
        return;
      }
      e.preventDefault();
      const nextIdx = historyIdx - 1;
      setHistoryIdx(nextIdx);
      setValue(history[nextIdx]);
    } else if (e.key === 'Escape') {
      setShowHelp(false);
      inputRef.current?.blur();
    } else if (e.key === 'Tab') {
      const trimmed = value.trim().toLowerCase();
      if (!trimmed) return;
      const match = COMMAND_SUGGESTIONS.find((c) => c.startsWith(trimmed));
      if (match) {
        e.preventDefault();
        setValue(match.replace('<slug>', '').replace('<query>', ''));
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative border-b border-[#1E2738] bg-[#0D1119] px-4 sm:px-6 py-2.5"
    >
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 text-emerald-400 shrink-0 select-none">
          <Terminal className="w-4 h-4" aria-hidden="true" />
          <span className="text-xs font-semibold tracking-wide">ttybin &gt;</span>
        </div>

        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setShowHelp(true)}
          placeholder="Type a command (new, ls, open <slug>, inspect <host>, /search, help) — press / to focus"
          aria-label="Terminal command bar"
          spellCheck={false}
          autoComplete="off"
          className="flex-1 min-w-0 bg-transparent text-xs sm:text-[13px] text-[#E2E8F0] placeholder:text-slate-500 focus:outline-none font-mono"
        />

        {statusMessage && (
          <span className="hidden md:inline-block text-xs text-emerald-400 whitespace-nowrap shrink-0 truncate max-w-xs">
            {statusMessage}
          </span>
        )}

        <button
          type="button"
          onClick={() => {
            if (value.trim()) {
              onExecute(value.trim());
              if (!value.trim().startsWith('/') && !value.trim().startsWith('find ')) {
                setValue('');
              }
            } else {
              setShowHelp((prev) => !prev);
            }
          }}
          className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-300 hover:text-white bg-[#161D2B] border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Run</span>
        </button>
      </div>

      {showHelp && (
        <div className="mt-2 pt-2 border-t border-[#1E2738] flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-400">
          <span>
            <strong className="text-slate-200 font-medium">new</strong> compose snippet
          </span>
          <span>
            <strong className="text-slate-200 font-medium">ls</strong> view stream
          </span>
          <span>
            <strong className="text-slate-200 font-medium">open &lt;slug&gt;</strong> load by id
          </span>
          <span>
            <strong className="text-slate-200 font-medium">/term</strong> filter list
          </span>
          <span>
            <strong className="text-slate-200 font-medium">yank</strong> copy text
          </span>
          <span>
            <strong className="text-slate-200 font-medium">curl</strong> copy fetch command
          </span>
          <span>
            <strong className="text-slate-200 font-medium">inspect &lt;host&gt;</strong> public registry lookup
          </span>
          <span>
            <strong className="text-slate-200 font-medium">cli</strong> shell setup
          </span>
        </div>
      )}
    </div>
  );
}

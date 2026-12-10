import React from 'react';
import type { SnippetLanguage } from '../types';

const KEYWORDS: Record<string, Set<string>> = {
  code: new Set([
    'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch',
    'case', 'break', 'continue', 'import', 'export', 'from', 'default', 'class', 'interface',
    'type', 'enum', 'extends', 'implements', 'async', 'await', 'try', 'catch', 'finally',
    'throw', 'new', 'typeof', 'keyof', 'readonly', 'private', 'public', 'protected',
    'def', 'elif', 'pass', 'with', 'as', 'lambda', 'yield', 'raise', 'None', 'True', 'False',
    'fn', 'mut', 'pub', 'struct', 'impl', 'trait', 'match', 'use', 'mod', 'crate',
    'func', 'package', 'chan', 'go', 'defer', 'select', 'range', 'true', 'false', 'null', 'undefined',
  ]),
  sql: new Set([
    'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ON', 'GROUP', 'BY',
    'ORDER', 'LIMIT', 'OFFSET', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
    'CREATE', 'TABLE', 'ALTER', 'DROP', 'AS', 'AND', 'OR', 'NOT', 'NULL', 'DESC', 'ASC',
    'WITH', 'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'ROUND', 'NULLIF',
    'select', 'from', 'where', 'join', 'left', 'right', 'inner', 'on', 'group', 'by',
    'order', 'limit', 'offset', 'insert', 'into', 'values', 'update', 'set', 'delete',
    'create', 'table', 'alter', 'drop', 'as', 'and', 'or', 'not', 'null', 'desc', 'asc', 'with',
  ]),
  bash: new Set([
    'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'case', 'esac',
    'function', 'local', 'export', 'return', 'echo', 'exit', 'source', 'curl', 'grep', 'sed', 'awk',
  ]),
};

function tokenizeLine(line: string, lang: SnippetLanguage): React.ReactNode[] {
  if (lang === 'plaintext') {
    return [line];
  }

  if (lang === 'diff') {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) {
      return [<span key="d" className="text-amber-400">{line}</span>];
    }
    if (line.startsWith('+')) {
      return [<span key="d" className="text-emerald-400">{line}</span>];
    }
    if (line.startsWith('-')) {
      return [<span key="d" className="text-rose-400">{line}</span>];
    }
    return [line];
  }

  if (lang === 'markdown') {
    if (/^#{1,6}\s/.test(line)) {
      return [<span key="h" className="text-emerald-400 font-semibold">{line}</span>];
    }
    if (/^\s*[-*]\s/.test(line) || /^\s*\d+\.\s/.test(line)) {
      return [<span key="l" className="text-sky-300">{line}</span>];
    }
    return [line];
  }

  // Comments
  const trimmed = line.trimStart();
  if (
    (lang === 'bash' || lang === 'python' || lang === 'yaml') &&
    trimmed.startsWith('#')
  ) {
    return [<span key="c" className="text-slate-500 italic">{line}</span>];
  }
  if (
    (lang === 'typescript' || lang === 'javascript' || lang === 'rust' || lang === 'go' || lang === 'css') &&
    trimmed.startsWith('//')
  ) {
    return [<span key="c" className="text-slate-500 italic">{line}</span>];
  }
  if (lang === 'sql' && trimmed.startsWith('--')) {
    return [<span key="c" className="text-slate-500 italic">{line}</span>];
  }

  const kwSet =
    lang === 'sql' ? KEYWORDS.sql : lang === 'bash' ? KEYWORDS.bash : KEYWORDS.code;

  const tokenRegex = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
      nodes.push(
        <span key={idx++} className="text-amber-300">
          {token}
        </span>,
      );
    } else if (/^\d/.test(token)) {
      nodes.push(
        <span key={idx++} className="text-sky-300">
          {token}
        </span>,
      );
    } else if (kwSet.has(token)) {
      nodes.push(
        <span key={idx++} className="text-emerald-400 font-medium">
          {token}
        </span>,
      );
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : [line];
}

export function HighlightedCode({
  content,
  language,
  wrap,
}: {
  content: string;
  language: SnippetLanguage;
  wrap: boolean;
}) {
  const lines = content.split(/\r?\n/);

  return (
    <div className="font-mono text-[13px] leading-[1.65] select-text">
      {lines.map((line, index) => (
        <div
          key={index}
          className="group flex items-start hover:bg-[#161D2B]/70 px-4 transition-colors duration-100"
        >
          <span
            aria-hidden="true"
            className="w-11 shrink-0 pr-4 text-right text-xs leading-[1.75] text-slate-600 select-none tabular-nums group-hover:text-slate-400"
          >
            {index + 1}
          </span>
          <pre
            className={`flex-1 m-0 font-mono text-[#E2E8F0] ${
              wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre overflow-x-visible'
            }`}
          >
            {line.length === 0 ? '\u00A0' : tokenizeLine(line, language)}
          </pre>
        </div>
      ))}
    </div>
  );
}

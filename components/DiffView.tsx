'use client';

import { useI18n } from '@/lib/i18n';
import { ProcessedDiff, DiffMode } from '@/lib/diff';
import { buildRows, foldRows, unifiedLines, Fold, Part, Row } from '@/lib/rows';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { ReactNode, useMemo, useState } from 'react';

interface DiffViewProps {
  diff: ProcessedDiff;
  mode: DiffMode;
  showLineNumbers: boolean;
  collapseUnchanged: boolean;
}

const styles = {
  unchanged: { prefix: ' ', row: '', text: 'text-gray-300', mark: '', border: 'border-transparent' },
  added: {
    prefix: '+',
    row: 'bg-green-900/20',
    text: 'text-green-400',
    mark: 'bg-green-700/50',
    border: 'border-green-600',
  },
  removed: {
    prefix: '-',
    row: 'bg-red-900/20',
    text: 'text-red-400',
    mark: 'bg-red-700/50',
    border: 'border-red-600',
  },
};

function Cell({
  type,
  number,
  parts,
  showLineNumbers,
  className = '',
}: {
  type: keyof typeof styles;
  number: number;
  parts: Part[];
  showLineNumbers: boolean;
  className?: string;
}) {
  const style = styles[type];

  return (
    <div className={`flex min-w-0 min-h-[1.75rem] ${style.row} ${className}`}>
      {showLineNumbers && (
        <span className="px-1 sm:px-4 py-1 shrink-0 min-w-[2rem] sm:min-w-[60px] text-right text-gray-500 select-none">
          {number}
        </span>
      )}
      <span className={`px-1 sm:px-2 py-1 whitespace-pre ${style.text} select-none`}>
        {style.prefix}
      </span>
      <pre
        className={`px-1 sm:px-2 py-1 flex-1 min-w-0 ${style.text} whitespace-pre-wrap break-all`}
      >
        {parts.map((part, i) => (
          <span key={i} className={part.changed ? style.mark : undefined}>
            {part.text}
          </span>
        ))}
      </pre>
    </div>
  );
}

export default function DiffView({
  diff,
  mode,
  showLineNumbers,
  collapseUnchanged,
}: DiffViewProps) {
  const { t } = useI18n();
  const rows = useMemo(() => buildRows(diff), [diff]);
  const items = useMemo<(Row | Fold)[]>(
    () => (collapseUnchanged ? foldRows(rows, 3) : rows),
    [rows, collapseUnchanged]
  );
  const [opened, setOpened] = useState({ items, starts: new Set<number>() });
  const openStarts = opened.items === items ? opened.starts : new Set<number>();

  if (!diff.hasChanges) {
    return (
      <div className="bg-gray-900 border border-gray-800 rounded-lg p-8 text-center">
        <p className="text-gray-400">{t.noChanges}</p>
      </div>
    );
  }

  const toggleFold = (start: number) => {
    const starts = new Set(openStarts);
    if (!starts.delete(start)) starts.add(start);
    setOpened({ items, starts });
  };

  const renderRows = (chunk: Row[], key: number): ReactNode => {
    if (mode === 'unified') {
      return unifiedLines(chunk, diff).map((line, i) => (
        <Cell
          key={`${key}-${i}`}
          {...line}
          showLineNumbers={showLineNumbers}
          className={`border-l-2 ${styles[line.type].border}`}
        />
      ));
    }

    return chunk.map((row, i) => (
      <div key={`${key}-${i}`} className="grid grid-cols-2 divide-x divide-gray-800">
        {row.left ? (
          <Cell
            {...row.left}
            type={row.type === 'unchanged' ? 'unchanged' : 'removed'}
            showLineNumbers={showLineNumbers}
          />
        ) : (
          <div className="bg-gray-800/40" />
        )}
        {row.right ? (
          <Cell
            {...row.right}
            type={row.type === 'unchanged' ? 'unchanged' : 'added'}
            showLineNumbers={showLineNumbers}
          />
        ) : (
          <div className="bg-gray-800/40" />
        )}
      </div>
    ));
  };

  const content: ReactNode[] = [];
  let chunk: Row[] = [];

  items.forEach((item, index) => {
    if (item.type !== 'fold') {
      chunk.push(item);
      return;
    }

    content.push(renderRows(chunk, index));
    const isOpen = openStarts.has(item.start);
    chunk = isOpen ? rows.slice(item.start, item.start + item.count) : [];
    content.push(
      <button
        key={`fold-${item.start}`}
        type="button"
        onClick={() => toggleFold(item.start)}
        aria-expanded={isOpen}
        className="w-full px-4 py-2 flex items-center justify-center gap-2 bg-gray-800/50 border-y border-gray-700 text-gray-400 hover:text-gray-300 hover:bg-gray-800/70 transition-colors"
      >
        {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        <span>
          {item.count} {item.count === 1 ? t.unchangedLine : t.unchangedLines}
        </span>
      </button>
    );
  });
  content.push(renderRows(chunk, items.length));

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden">
      <div className="font-mono text-sm">{content}</div>
    </div>
  );
}

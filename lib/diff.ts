import { diffArrays, diffWordsWithSpace, diffChars, type Change } from 'diff';
import { buildRows, isByLine, unifiedLines, type Part } from './rows.ts';

export type DiffMode = 'unified' | 'side-by-side';
export type Granularity = 'lines' | 'words' | 'characters';

export interface DiffOptions {
  ignoreCase?: boolean;
  ignoreWhitespace?: boolean;
  granularity?: Granularity;
}

export interface DiffHunk {
  type: 'added' | 'removed' | 'unchanged';
  value: string;
  lineNumber?: number;
  changes?: Change[];
  leftValue?: string;
  rightValue?: string;
}

export interface ProcessedDiff {
  hunks: DiffHunk[];
  hasChanges: boolean;
  options?: DiffOptions;
}

function normalizeText(text: string, options: DiffOptions): string {
  let normalized = text;

  if (options.ignoreWhitespace) {
    normalized = normalized
      .split('\n')
      .map(line => line.trim().replace(/\s+/g, ' '))
      .join('\n');
  }

  return normalized;
}

export function computeDiff(
  leftText: string,
  rightText: string,
  options: DiffOptions = {}
): ProcessedDiff {
  const left = leftText.replace(/\r\n/g, '\n');
  const right = rightText.replace(/\r\n/g, '\n');
  const hunks =
    !options.granularity || options.granularity === 'lines'
      ? diffByLine(left, right, options)
      : diffByPiece(left, right, options);
  const hasChanges = hunks.some((h) => h.type !== 'unchanged');

  return { hunks, hasChanges, options };
}

function toLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+/g) || [];
}

function diffByLine(left: string, right: string, options: DiffOptions): DiffHunk[] {
  if (left && right && !left.endsWith('\n') && !right.endsWith('\n')) {
    left += '\n';
    right += '\n';
  }
  const leftLines = toLines(left);
  const rightLines = toLines(right);

  const key = (line: string) => {
    let result = line;
    if (options.ignoreWhitespace) {
      result = normalizeText(line, options) + (line.endsWith('\n') ? '\n' : '');
    }
    return options.ignoreCase ? result.toLowerCase() : result;
  };
  const changes = diffArrays(leftLines.map(key), rightLines.map(key));

  let leftAt = 0;
  let rightAt = 0;

  return changes.map((change): DiffHunk => {
    const count = change.value.length;
    const takeLeft = () => leftLines.slice(leftAt, (leftAt += count)).join('');
    const takeRight = () => rightLines.slice(rightAt, (rightAt += count)).join('');

    if (change.added) {
      const lineNumber = rightAt + 1;
      return { type: 'added', value: takeRight(), lineNumber };
    }
    const lineNumber = leftAt + 1;
    if (change.removed) {
      return { type: 'removed', value: takeLeft(), lineNumber };
    }
    const leftValue = takeLeft();
    const rightValue = takeRight();
    const value = options.ignoreWhitespace ? leftValue : rightValue;
    return { type: 'unchanged', value, lineNumber, leftValue, rightValue };
  });
}

function diffByPiece(left: string, right: string, options: DiffOptions): DiffHunk[] {
  const normalizedLeft = normalizeText(left, options);
  const normalizedRight = normalizeText(right, options);
  const diff = options.granularity === 'words' ? diffWordsWithSpace : diffChars;
  const changes = diff(normalizedLeft, normalizedRight, { ignoreCase: options.ignoreCase });
  let leftAt = 0;

  return changes.map((change): DiffHunk => {
    const type = change.added ? 'added' : change.removed ? 'removed' : 'unchanged';
    const hunk: DiffHunk = { type, value: change.value, changes: [change] };
    if (type === 'unchanged') {
      hunk.leftValue = normalizedLeft.slice(leftAt, leftAt + change.value.length);
    }
    if (type !== 'added') leftAt += change.value.length;
    return hunk;
  });
}

export function diffToText(diff: ProcessedDiff): string {
  if (!isByLine(diff)) {
    const prefixes = { added: '+', removed: '-', unchanged: ' ' };
    return unifiedLines(buildRows(diff), diff)
      .map((line) => `${prefixes[line.type]} ${line.parts.map((p) => p.text).join('')}`)
      .join('\n');
  }

  return diff.hunks
    .map((hunk) => {
      const lines = hunk.value.split('\n').filter((l, i, arr) => l || i < arr.length - 1);
      return lines
        .map((line) => {
          if (hunk.type === 'added') return `+ ${line}`;
          if (hunk.type === 'removed') return `- ${line}`;
          return `  ${line}`;
        })
        .join('\n');
    })
    .join('\n');
}

export function diffToHTML(diff: ProcessedDiff, mode: DiffMode = 'unified'): string {
  const styles = `
    <style>
      body {
        font-family: 'Courier New', monospace;
        background: #1e1e1e;
        color: #d4d4d4;
        padding: 20px;
        margin: 0;
      }
      .diff-container {
        max-width: 1200px;
        margin: 0 auto;
      }
      .diff-line {
        padding: 2px 8px;
        white-space: pre-wrap;
        word-break: break-all;
      }
      .added {
        background: #1a3d1a;
        color: #7ee787;
      }
      .removed {
        background: #3d1a1a;
        color: #f97583;
      }
      .unchanged {
        background: transparent;
        color: #d4d4d4;
      }
      mark {
        color: inherit;
      }
      .added mark {
        background: #2f6f2f;
      }
      .removed mark {
        background: #7a2a2a;
      }
      .line-number {
        display: inline-block;
        width: 50px;
        color: #6e7681;
        user-select: none;
      }
    </style>
  `;

  const marked = !isByLine(diff);
  const partToHTML = ({ text, changed }: Part) =>
    changed && marked ? `<mark>${escapeHtml(text)}</mark>` : escapeHtml(text);
  const diffHTML = unifiedLines(buildRows(diff), diff)
    .map(
      (line) =>
        `<div class="diff-line ${line.type}"><span class="line-number">${line.number}</span>${line.parts.map(partToHTML).join('')}</div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Text Diff Export</title>
  ${styles}
</head>
<body>
  <div class="diff-container">
    <h1>Text Diff Export</h1>
    ${diffHTML}
  </div>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

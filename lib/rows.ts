import { diffWordsWithSpace } from 'diff';
import type { DiffOptions, ProcessedDiff } from './diff.ts';

export type Part = { text: string; changed: boolean };
export type Side = { number: number; parts: Part[] };
export type Row = {
  type: 'unchanged' | 'added' | 'removed' | 'changed';
  left: Side | null;
  right: Side | null;
};
export type Fold = { type: 'fold'; start: number; count: number };
export type UnifiedLine = {
  type: 'unchanged' | 'added' | 'removed';
  number: number;
  parts: Part[];
};

const MAX_PAIR_LENGTH = 2000;
const WORD = /[^\s!-\/:-@[-`{-~]/;

export function isByLine(diff: ProcessedDiff): boolean {
  return !diff.options?.granularity || diff.options.granularity === 'lines';
}

function addPart(parts: Part[], text: string, changed: boolean) {
  if (!text) return;
  const last = parts[parts.length - 1];
  if (last && last.changed === changed) last.text += text;
  else parts.push({ text, changed });
}

function plain(text: string, changed = false): Part[] {
  return text ? [{ text, changed }] : [];
}

function splitLines(value: string): string[] {
  const lines = value.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function markPair(left: string, right: string, options: DiffOptions): [Part[], Part[]] {
  const whole: [Part[], Part[]] = [plain(left, true), plain(right, true)];
  if (left.length > MAX_PAIR_LENGTH || right.length > MAX_PAIR_LENGTH) return whole;

  const leftParts: Part[] = [];
  const rightParts: Part[] = [];
  let leftAt = 0;
  let rightAt = 0;
  let hasCommonWord = false;

  for (const change of diffWordsWithSpace(left, right, { ignoreCase: options.ignoreCase })) {
    const common = !change.added && !change.removed;
    const changed = !common && !(options.ignoreWhitespace && !change.value.trim());
    const length = change.value.length;
    if (common && WORD.test(change.value)) hasCommonWord = true;
    if (!change.added) {
      addPart(leftParts, left.slice(leftAt, leftAt + length), changed);
      leftAt += length;
    }
    if (!change.removed) {
      addPart(rightParts, right.slice(rightAt, rightAt + length), changed);
      rightAt += length;
    }
  }

  return hasCommonWord ? [leftParts, rightParts] : whole;
}

function lineRows(diff: ProcessedDiff): Row[] {
  const { hunks } = diff;
  const rows: Row[] = [];
  let leftNumber = 1;
  let rightNumber = 1;

  for (let i = 0; i < hunks.length; i++) {
    const hunk = hunks[i];

    if (hunk.type === 'unchanged') {
      const rights = splitLines(hunk.rightValue ?? hunk.value);
      splitLines(hunk.leftValue ?? hunk.value).forEach((text, j) => {
        rows.push({
          type: 'unchanged',
          left: { number: leftNumber++, parts: plain(text) },
          right: { number: rightNumber++, parts: plain(rights[j]) },
        });
      });
      continue;
    }

    const removed = hunk.type === 'removed' ? splitLines(hunk.value) : [];
    let added = hunk.type === 'added' ? splitLines(hunk.value) : [];
    if (hunk.type === 'removed' && hunks[i + 1]?.type === 'added') {
      added = splitLines(hunks[++i].value);
    }

    for (let j = 0; j < Math.max(removed.length, added.length); j++) {
      if (j >= added.length) {
        const left = { number: leftNumber++, parts: plain(removed[j], true) };
        rows.push({ type: 'removed', left, right: null });
      } else if (j >= removed.length) {
        const right = { number: rightNumber++, parts: plain(added[j], true) };
        rows.push({ type: 'added', left: null, right });
      } else {
        const [leftParts, rightParts] = markPair(removed[j], added[j], diff.options ?? {});
        rows.push({
          type: 'changed',
          left: { number: leftNumber++, parts: leftParts },
          right: { number: rightNumber++, parts: rightParts },
        });
      }
    }
  }

  return rows;
}

function pieceRows(diff: ProcessedDiff): Row[] {
  const pieces = diff.hunks.map((hunk) => ({
    type: hunk.type,
    left: hunk.type === 'added' ? '' : hunk.leftValue ?? hunk.value,
    right: hunk.type === 'removed' ? '' : hunk.value,
  }));

  const leftText = pieces.map((p) => p.left).join('');
  const rightText = pieces.map((p) => p.right).join('');
  if (leftText && rightText && !leftText.endsWith('\n') && !rightText.endsWith('\n')) {
    pieces.push({ type: 'unchanged', left: '\n', right: '\n' });
  }

  for (let i = 1; i < pieces.length - 1; i++) {
    const [previous, piece, next] = [pieces[i - 1], pieces[i], pieces[i + 1]];
    const side = piece.type === 'added' ? 'right' : 'left';
    if (
      piece.type !== 'unchanged' &&
      previous.type === 'unchanged' &&
      next.type === 'unchanged' &&
      piece[side].startsWith('\n') &&
      next.left.startsWith('\n')
    ) {
      previous.left += '\n';
      previous.right += '\n';
      piece[side] = piece[side].slice(1) + '\n';
      next.left = next.left.slice(1);
      next.right = next.right.slice(1);
    }
  }

  const rows: Row[] = [];
  let left: Part[] = [];
  let right: Part[] = [];
  let leftNumber = 1;
  let rightNumber = 1;
  let brokenApart = false;

  const push = (withLeft: boolean, withRight: boolean) => {
    const a = withLeft ? { number: leftNumber++, parts: left } : null;
    const b = withRight ? { number: rightNumber++, parts: right } : null;
    const changed = brokenApart || [...left, ...right].some((part) => part.changed);
    rows.push({
      type: !a ? 'added' : !b ? 'removed' : changed ? 'changed' : 'unchanged',
      left: a,
      right: b,
    });
    if (withLeft) left = [];
    if (withRight) right = [];
    if (withLeft && withRight) brokenApart = false;
    else if ((withLeft ? right : left).length) brokenApart = true;
  };

  for (const piece of pieces) {
    if (piece.type === 'unchanged') {
      const rights = piece.right.split('\n');
      piece.left.split('\n').forEach((text, i) => {
        if (i > 0) push(true, true);
        addPart(left, text, false);
        addPart(right, rights[i], false);
      });
    } else {
      const removed = piece.type === 'removed';
      (removed ? piece.left : piece.right).split('\n').forEach((text, i) => {
        if (i > 0) push(removed, !removed);
        addPart(removed ? left : right, text, true);
      });
    }
  }

  if (left.length && right.length) {
    push(true, true);
  } else if (left.length || right.length) {
    const side = left.length ? 'left' : 'right';
    const last = rows[rows.length - 1];
    if (last && !last[side]) {
      last[side] = {
        number: side === 'left' ? leftNumber : rightNumber,
        parts: side === 'left' ? left : right,
      };
      last.type = 'changed';
    } else {
      push(side === 'left', side === 'right');
    }
  }

  return rows;
}

export function buildRows(diff: ProcessedDiff): Row[] {
  return isByLine(diff) ? lineRows(diff) : pieceRows(diff);
}

export function foldRows(rows: Row[], context: number): (Row | Fold)[] {
  const result: (Row | Fold)[] = [];
  let i = 0;

  while (i < rows.length) {
    if (rows[i].type !== 'unchanged') {
      result.push(rows[i++]);
      continue;
    }

    let end = i;
    while (end < rows.length && rows[end].type === 'unchanged') end++;

    const before = i === 0 ? 0 : context;
    const after = end === rows.length ? 0 : context;
    const count = end - i - before - after;

    if (count > 1) {
      result.push(...rows.slice(i, i + before));
      result.push({ type: 'fold', start: i + before, count });
      result.push(...rows.slice(end - after, end));
    } else {
      result.push(...rows.slice(i, end));
    }
    i = end;
  }

  return result;
}

export function unifiedLines(rows: Row[], diff: ProcessedDiff): UnifiedLine[] {
  const same = diff.options?.ignoreWhitespace && isByLine(diff) ? 'left' : 'right';
  const lines: UnifiedLine[] = [];
  let added: UnifiedLine[] = [];

  for (const row of rows) {
    if (row.type === 'unchanged') {
      lines.push(...added, {
        type: 'unchanged',
        number: row.left!.number,
        parts: row[same]!.parts,
      });
      added = [];
      continue;
    }
    if (row.left) lines.push({ type: 'removed', ...row.left });
    if (row.right) added.push({ type: 'added', ...row.right });
  }

  return lines.concat(added);
}

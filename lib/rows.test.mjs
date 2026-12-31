import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeDiff, diffToHTML, diffToText } from './diff.ts';
import { buildRows, foldRows } from './rows.ts';

const rowsOf = (left, right, options) => buildRows(computeDiff(left, right, options));
const text = (side) => side && side.parts.map((p) => p.text).join('');
const show = (rows) =>
  rows.map((r) => [r.type, r.left?.number ?? null, text(r.left), r.right?.number ?? null, text(r.right)]);
const marked = (side) => side.parts.filter((p) => p.changed).map((p) => p.text);
const lines = (n) => Array.from({ length: n }, (_, i) => `l${i}`);

test('an added block keeps equal lines aligned with their own numbers', () => {
  assert.deepEqual(show(rowsOf('a\nb', 'a\nx\ny\nb')), [
    ['unchanged', 1, 'a', 1, 'a'],
    ['added', null, null, 2, 'x'],
    ['added', null, null, 3, 'y'],
    ['unchanged', 2, 'b', 4, 'b'],
  ]);
});

test('a changed pair marks only the replaced word', () => {
  const [row] = rowsOf('the red fox', 'the blue fox');
  assert.equal(row.type, 'changed');
  assert.deepEqual(marked(row.left), ['red']);
  assert.deepEqual(marked(row.right), ['blue']);
});

test('a pair with nothing in common is marked whole, and so is a huge one', () => {
  const [row] = rowsOf('x = one', 'y = two');
  assert.deepEqual(marked(row.left), ['x = one']);
  assert.deepEqual(marked(row.right), ['y = two']);
  const long = 'a '.repeat(1001);
  assert.deepEqual(marked(rowsOf(`${long}b`, `${long}c`)[0].left), [`${long}b`]);
});

test('lines left over after pairing have an empty side', () => {
  assert.deepEqual(show(rowsOf('a 1\nb 2\nz', 'a 9\nz')), [
    ['changed', 1, 'a 1', 1, 'a 9'],
    ['removed', 2, 'b 2', null, null],
    ['unchanged', 3, 'z', 2, 'z'],
  ]);
});

for (const granularity of ['words', 'characters']) {
  test(`${granularity} are shown inside their own line`, () => {
    const rows = rowsOf('one two\nsame\nend', 'one six\nsame\nend', { granularity });
    assert.deepEqual(show(rows), [
      ['changed', 1, 'one two', 1, 'one six'],
      ['unchanged', 2, 'same', 2, 'same'],
      ['unchanged', 3, 'end', 3, 'end'],
    ]);
  });

  test(`${granularity} keep the alignment around added and removed lines`, () => {
    for (const [left, right] of [['a\nc', 'a\nb\nc'], ['a\nb', 'a\nb\nc']]) {
      const added = rowsOf(left, right, { granularity });
      assert.deepEqual(added.map((r) => r.type).sort(), ['added', 'unchanged', 'unchanged']);
      const removed = rowsOf(right, left, { granularity });
      assert.deepEqual(removed.map((r) => r.type).sort(), ['removed', 'unchanged', 'unchanged']);
    }
  });
}

test('a removed line break leaves the other side empty', () => {
  assert.deepEqual(show(rowsOf('a\nb', 'ab', { granularity: 'characters' })), [
    ['removed', 1, 'a', null, null],
    ['changed', 2, 'b', 1, 'ab'],
  ]);
});

test('ignore case keeps each side with its own text', () => {
  for (const granularity of ['lines', 'words', 'characters']) {
    const [row] = rowsOf('Hello\nx', 'hello\ny', { granularity, ignoreCase: true });
    assert.deepEqual([text(row.left), text(row.right)], ['Hello', 'hello']);
  }
});

test('folds at the start, middle and end keep the context', () => {
  const left = lines(30);
  const right = [...left];
  right[10] = 'x';
  right[20] = 'y';
  const folds = foldRows(rowsOf(left.join('\n'), right.join('\n')), 3).filter((i) => i.type === 'fold');
  assert.deepEqual(folds, [
    { type: 'fold', start: 0, count: 7 },
    { type: 'fold', start: 14, count: 3 },
    { type: 'fold', start: 24, count: 6 },
  ]);
});

test('a single line is never folded', () => {
  const rows = rowsOf('a\n1\n2\n3\n4\n5\n6\n7\nb', 'x\n1\n2\n3\n4\n5\n6\n7\ny');
  assert.deepEqual(foldRows(rows, 3), rows);
});

test('ignored whitespace keeps the original indentation', () => {
  const diff = computeDiff('  a  b\nc', '\ta b\nd', { ignoreWhitespace: true });
  assert.deepEqual(show(buildRows(diff))[0], ['unchanged', 1, '  a  b', 1, '\ta b']);
  assert.equal(diffToText(diff), '    a  b\n- c\n+ d');
});

test('CRLF counts as LF', () => {
  for (const granularity of ['lines', 'words', 'characters']) {
    assert.equal(computeDiff('a\r\nb', 'a\nb', { granularity }).hasChanges, false);
  }
});

test('words are exported per line, with escaped marks in HTML', () => {
  const diff = computeDiff('a <b>\nz', 'a <i>\nz', { granularity: 'words' });
  assert.equal(diffToText(diff), '- a <b>\n+ a <i>\n  z');
  assert.match(diffToHTML(diff), /a &lt;<mark>i<\/mark>&gt;/);
});

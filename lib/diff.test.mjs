import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeDiff, diffToText } from './diff.ts';

const types = (left, right, options) => computeDiff(left, right, options).hunks.map((h) => [h.type, h.value]);

test('a line added at the end does not mark the previous line as changed', () => {
  assert.deepEqual(types('a\nb', 'a\nb\nc'), [['unchanged', 'a\nb\n'], ['added', 'c\n']]);
});

test('a missing final newline is still reported', () => {
  assert.equal(computeDiff('a\n', 'a').hasChanges, true);
});

test('ignore case keeps the original text on screen', () => {
  for (const granularity of ['lines', 'words', 'characters']) {
    const diff = computeDiff('Hello World', 'hello World', { ignoreCase: true, granularity });
    assert.equal(diff.hasChanges, false);
    assert.equal(diff.hunks.map((h) => h.value).join('').trim(), 'hello World');
  }
});

test('line numbers and text export follow each side', () => {
  const diff = computeDiff('a\n\nb\nc', 'a\n\nx\nc');
  assert.deepEqual(diff.hunks.map((h) => h.lineNumber), [1, 3, 3, 4]);
  assert.equal(diffToText(diff), '  a\n  \n- b\n+ x\n  c');
});

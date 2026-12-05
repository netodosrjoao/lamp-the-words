import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parentOf, resolveImageUrl, timestampName, today, toMarkdownPath } from '../src/paths.js';

test('parentOf', () => {
  assert.equal(parentOf('a/b/c.md'), 'a/b');
  assert.equal(parentOf('c.md'), '');
});

test('toMarkdownPath adds .md and rejects folders or blanks', () => {
  assert.equal(toMarkdownPath(' notes '), 'notes.md');
  assert.equal(toMarkdownPath('/novel/ch-1.markdown'), 'novel/ch-1.markdown');
  assert.equal(toMarkdownPath('novel/'), null);
  assert.equal(toMarkdownPath('   '), null);
});

test('resolveImageUrl resolves relative to the document, root or as-is', () => {
  assert.equal(resolveImageUrl('assets/a.png', 'novel/ch-1.md'), '/api/raw/novel/assets/a.png');
  assert.equal(resolveImageUrl('assets/a.png', 'notes.md'), '/api/raw/assets/a.png');
  assert.equal(resolveImageUrl('../img/a b.png', 'novel/ch-1.md'), '/api/raw/img/a%20b.png');
  assert.equal(resolveImageUrl('/img/a.png', 'novel/ch-1.md'), '/api/raw/img/a.png');
  assert.equal(resolveImageUrl('https://x.org/a.png', 'notes.md'), 'https://x.org/a.png');
  assert.equal(resolveImageUrl('data:image/png;base64,AA', 'notes.md'), 'data:image/png;base64,AA');
});

test('date-based names use local time', () => {
  const date = new Date(2026, 0, 5, 9, 4, 3);
  assert.equal(today(date), '2026-01-05');
  assert.equal(timestampName(date), '2026-01-05-090403');
});

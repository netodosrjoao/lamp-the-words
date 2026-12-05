import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULTS, sanitize } from '../src/settings.js';

test('sanitize fills defaults and clamps values', () => {
  assert.deepEqual(sanitize({}), DEFAULTS);
  assert.deepEqual(
    sanitize({
      theme: 'neon',
      textWidth: 500,
      fontSize: '3',
      fontFamily: 'comic',
      lineHeight: 1.66,
    }),
    { ...DEFAULTS, textWidth: 100, fontSize: 14, lineHeight: 1.7 },
  );
  assert.equal(sanitize({ textWidth: 'abc' }).textWidth, DEFAULTS.textWidth);
});

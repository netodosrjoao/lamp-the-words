import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startServer } from './helpers.js';

let api;
let dist;

before(async () => {
  dist = await fs.mkdtemp(path.join(os.tmpdir(), 'lamp-dist-'));
  await fs.mkdir(path.join(dist, 'assets'));
  await fs.writeFile(path.join(dist, 'index.html'), '<!doctype html><title>t</title>');
  await fs.writeFile(path.join(dist, 'assets', 'index-abc.js'), 'export {};');
  api = await startServer({ staticRoot: dist });
});

after(async () => {
  await api.stop();
  await fs.rm(dist, { recursive: true, force: true });
});

test('serves index.html with a CSP and no caching', async () => {
  const page = await api.send('GET', '/');
  assert.equal(page.status, 200);
  assert.equal(page.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(page.headers['cache-control'], 'no-cache');
  assert.match(page.headers['content-security-policy'], /script-src 'self'/);
  assert.equal(page.raw.toString(), '<!doctype html><title>t</title>');
});

test('caches fingerprinted assets forever', async () => {
  const asset = await api.send('GET', '/assets/index-abc.js');
  assert.equal(asset.status, 200);
  assert.match(asset.headers['content-type'], /^text\/javascript/);
  assert.match(asset.headers['cache-control'], /immutable/);
});

test('404s outside the build and for missing files; API still works', async () => {
  assert.equal((await api.send('GET', '/%2e%2e%2fsecret')).status, 404);
  assert.equal((await api.send('GET', '/missing.js')).status, 404);
  assert.equal((await api.send('GET', '/assets')).status, 404);
  assert.equal((await api.send('POST', '/')).status, 405);
  assert.equal((await api.send('GET', '/api/files')).status, 200);
});

test('applies the Host check to the front end too', async () => {
  const page = await api.send('GET', '/', { headers: { host: 'evil.example' } });
  assert.equal(page.status, 403);
});

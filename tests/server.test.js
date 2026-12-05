import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { slugify } from '../server/images.js';
import { PNG, startServer } from './helpers.js';

let api;

before(async () => {
  api = await startServer();
  await fs.mkdir(path.join(api.docs, 'novel'));
  await fs.mkdir(path.join(api.docs, '.hidden'));
  await fs.writeFile(path.join(api.docs, 'notes.md'), '# Notes\n');
  await fs.writeFile(path.join(api.docs, 'novel', 'chapter-1.md'), 'One');
  await fs.writeFile(path.join(api.docs, '.hidden', 'secret.md'), 'x');
  await fs.writeFile(path.join(api.docs, 'ignored.txt'), 'x');
  await fs.writeFile(path.join(api.outside, 'secret.md'), 'outside');
  await fs.symlink(path.join(api.outside, 'secret.md'), path.join(api.docs, 'escape.md'));
  await fs.symlink(api.outside, path.join(api.docs, 'linked-dir'));
});

after(() => api.stop());

describe('files', () => {
  test('lists Markdown files, skipping hidden entries, other types and symlinks', async () => {
    const { status, body } = await api.send('GET', '/api/files');
    assert.equal(status, 200);
    assert.deepEqual(
      body.files.map((file) => file.path),
      ['notes.md', 'novel/chapter-1.md'],
    );
  });

  test('reads a file with its mtime', async () => {
    const { status, body } = await api.send('GET', '/api/files/notes.md');
    assert.equal(status, 200);
    assert.equal(body.content, '# Notes\n');
    assert.equal(typeof body.mtimeMs, 'number');
  });

  test('saves atomically, keeps the file mode, and refuses stale saves', async () => {
    const file = path.join(api.docs, 'notes.md');
    await fs.chmod(file, 0o664);
    const { body: loaded } = await api.send('GET', '/api/files/notes.md');

    const saved = await api.send('PUT', '/api/files/notes.md', {
      body: { content: 'v2', baseMtimeMs: loaded.mtimeMs },
    });
    assert.equal(saved.status, 200);
    assert.equal(await fs.readFile(file, 'utf8'), 'v2');
    assert.equal((await fs.stat(file)).mode & 0o777, 0o664);

    const stale = await api.send('PUT', '/api/files/notes.md', {
      body: { content: 'v3', baseMtimeMs: loaded.mtimeMs },
    });
    assert.equal(stale.status, 409);
    assert.equal(await fs.readFile(file, 'utf8'), 'v2');
  });

  test('creates files with missing folders, never overwriting', async () => {
    const created = await api.send('POST', '/api/files/novel/part-2/chapter-1.md');
    assert.equal(created.status, 201);
    assert.equal(await fs.readFile(path.join(api.docs, 'novel/part-2/chapter-1.md'), 'utf8'), '');

    const again = await api.send('POST', '/api/files/novel/part-2/chapter-1.md');
    assert.equal(again.status, 409);
  });

  test('refuses non-Markdown, hidden and traversal paths', async () => {
    assert.equal((await api.send('GET', '/api/files/ignored.txt')).status, 400);
    assert.equal((await api.send('POST', '/api/files/.hidden/new.md')).status, 400);
    assert.equal((await api.send('POST', '/api/files/%2e%2e%2fout.md')).status, 400);
    assert.equal((await api.send('GET', '/api/files/%2e%2e%2foutside%2fsecret.md')).status, 403);
    assert.equal((await api.send('GET', '/api/files/%E0%A4%A.md')).status, 400);
  });

  test('refuses symlinks that lead outside the docs root', async () => {
    assert.equal((await api.send('GET', '/api/files/escape.md')).status, 403);
    assert.equal((await api.send('POST', '/api/files/linked-dir/sub/new.md')).status, 403);
    await assert.rejects(fs.stat(path.join(api.outside, 'sub')));
  });
});

describe('images', () => {
  const upload = (query, contentType = 'image/png', body = PNG) =>
    api.send('POST', `/api/images?${new URLSearchParams(query)}`, {
      body,
      headers: { 'content-type': contentType },
    });

  test('slugifies names', () => {
    assert.equal(slugify('Foto Praía.JPG'), 'foto-praia.jpg');
    assert.equal(slugify('../..'), '');
  });

  test('saves next to the document with a slug and a suffix on collisions', async () => {
    const first = await upload({ document: 'novel/chapter-1.md', name: 'Foto Praía.JPG' });
    assert.equal(first.status, 201);
    assert.deepEqual(first.body, {
      path: 'novel/assets/foto-praia.png',
      relative: 'assets/foto-praia.png',
    });
    const second = await upload({ document: 'novel/chapter-1.md', name: 'foto-praia.png' });
    assert.equal(second.body.relative, 'assets/foto-praia-2.png');
    const unnamed = await upload({ document: 'notes.md', name: '../' });
    assert.equal(unnamed.body.relative, 'assets/image.png');
  });

  test('refuses unsupported types and missing documents', async () => {
    assert.equal((await upload({ document: 'notes.md', name: 'x' }, 'text/html')).status, 415);
    assert.equal((await upload({ document: 'missing.md', name: 'x' })).status, 404);
  });

  test('serves images with nosniff and a sandbox CSP, and only images', async () => {
    const image = await api.send('GET', '/api/raw/novel/assets/foto-praia.png');
    assert.equal(image.status, 200);
    assert.equal(image.headers['content-type'], 'image/png');
    assert.equal(image.headers['x-content-type-options'], 'nosniff');
    assert.match(image.headers['content-security-policy'], /sandbox/);
    assert.deepEqual(image.raw, PNG);
    assert.equal((await api.send('GET', '/api/raw/notes.md')).status, 400);
  });
});

describe('settings', () => {
  test('returns {} when missing or corrupt, and stores objects', async () => {
    assert.deepEqual((await api.send('GET', '/api/settings')).body, {});
    assert.equal((await api.send('PUT', '/api/settings', { body: { fontSize: 20 } })).status, 200);
    assert.deepEqual((await api.send('GET', '/api/settings')).body, { fontSize: 20 });
    assert.equal((await api.send('PUT', '/api/settings', { body: [1] })).status, 400);

    await fs.writeFile(path.join(api.config, 'settings.json'), 'not json');
    assert.deepEqual((await api.send('GET', '/api/settings')).body, {});
  });
});

describe('request trust', () => {
  test('refuses foreign Host headers (DNS rebinding)', async () => {
    const response = await api.send('GET', '/api/files', { headers: { host: 'evil.example' } });
    assert.equal(response.status, 403);
  });

  test('refuses cross-site writes (CSRF) and accepts same-origin ones', async () => {
    const crossOrigin = await api.send('POST', '/api/files/csrf.md', {
      headers: { origin: 'https://evil.example' },
    });
    assert.equal(crossOrigin.status, 403);

    const crossSite = await api.send('POST', '/api/files/csrf.md', {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    assert.equal(crossSite.status, 403);
    await assert.rejects(fs.stat(path.join(api.docs, 'csrf.md')));

    const sameOrigin = await api.send('POST', '/api/files/ok.md', {
      headers: { origin: `http://localhost:${api.port}`, 'sec-fetch-site': 'same-origin' },
    });
    assert.equal(sameOrigin.status, 201);
  });
});

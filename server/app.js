// HTTP API routes.
//
//   GET  /api/files              -> { files: [{ path }] }
//   GET  /api/files/<path>       -> { path, content, mtimeMs }
//   PUT  /api/files/<path>       <- { content, baseMtimeMs }
//                                -> { path, mtimeMs } | 409 if changed on disk
//   POST /api/files/<path>       -> 201 { path, content: '', mtimeMs } | 409 if it exists
//                                   (creates an empty file and missing parent folders)
//   GET  /api/raw/<path>         -> image bytes (png, jpg, gif, webp, svg)
//   POST /api/images?document=<md path>&name=<file name>  <- image bytes
//                                -> 201 { path, relative }, saved in <md folder>/assets/
//   GET  /api/settings           -> settings object ({} when missing or invalid)
//   PUT  /api/settings           <- settings object -> same object
//   GET  /<anything else>        -> built front end, when `staticRoot` is set

import fs from 'node:fs/promises';
import { createDocsRoot, writeAtomically } from './docs-root.js';
import { HttpError, decodePath, hostName, readBody, readJsonBody } from './http.js';
import { readImage, saveImage } from './images.js';
import { createSettingsStore } from './settings-store.js';
import { createStaticFiles } from './static.js';

const MAX_JSON_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const DEFAULT_ALLOWED_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const SAFE_METHODS = new Set(['GET', 'HEAD']);

const FILES = '/api/files';
const RAW = '/api/raw';
const IMAGES = '/api/images';
const SETTINGS = '/api/settings';

const json = (status, body) => ({ status, body });

/**
 * Blocks requests that do not come from the app itself:
 * - DNS rebinding: a foreign domain resolving to 127.0.0.1 sends its own Host.
 * - CSRF: other sites can send simple cross-site POSTs (no CORS preflight);
 *   browsers always attach Origin / Sec-Fetch-Site to those.
 */
function assertTrustedRequest(request, allowedHosts) {
  if (!allowedHosts.has(hostName(request.headers.host))) {
    throw new HttpError(403, 'Host not allowed.');
  }
  if (SAFE_METHODS.has(request.method)) return;
  if (request.headers['sec-fetch-site'] === 'cross-site') {
    throw new HttpError(403, 'Cross-site request refused.');
  }
  const origin = request.headers.origin;
  if (origin && origin !== 'null') {
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new HttpError(403, 'Invalid Origin.');
    }
    if (originHost !== request.headers.host) {
      throw new HttpError(403, 'Cross-origin request refused.');
    }
  } else if (origin === 'null') {
    throw new HttpError(403, 'Opaque origin refused.');
  }
}

async function handleFile(request, docs, relative) {
  if (request.method === 'POST') {
    const created = await docs.createFile(relative, '');
    const { mtimeMs } = await fs.stat(created);
    return json(201, { path: relative, content: '', mtimeMs });
  }

  const absolute = await docs.resolveDocument(relative);

  if (request.method === 'GET') {
    const [content, { mtimeMs }] = await Promise.all([
      fs.readFile(absolute, 'utf8'),
      fs.stat(absolute),
    ]);
    return json(200, { path: relative, content, mtimeMs });
  }

  if (request.method === 'PUT') {
    const { content, baseMtimeMs } = await readJsonBody(request, MAX_JSON_BYTES);
    if (typeof content !== 'string' || typeof baseMtimeMs !== 'number') {
      throw new HttpError(400, 'Expected { content: string, baseMtimeMs: number }.');
    }
    // Optimistic concurrency: refuse to overwrite edits made elsewhere (e.g.
    // in another editor) since the document was loaded.
    const before = await fs.stat(absolute);
    if (before.mtimeMs !== baseMtimeMs) {
      return json(409, {
        error: 'File changed on disk since it was opened.',
        mtimeMs: before.mtimeMs,
      });
    }
    await writeAtomically(absolute, content, before.mode);
    const { mtimeMs } = await fs.stat(absolute);
    return json(200, { path: relative, mtimeMs });
  }

  throw new HttpError(405, 'Method not allowed.');
}

async function route(request, { docs, settings, serveStatic }) {
  const { pathname, searchParams } = new URL(request.url, 'http://localhost');
  const method = request.method;

  if (!pathname.startsWith('/api/')) {
    if (!serveStatic) throw new HttpError(404, 'Not found.');
    return serveStatic(request, pathname);
  }

  if (pathname === FILES || pathname === `${FILES}/`) {
    if (method !== 'GET') throw new HttpError(405, 'Method not allowed.');
    const files = await docs.listDocuments();
    return json(200, { files: files.map((file) => ({ path: file })) });
  }

  if (pathname.startsWith(`${FILES}/`)) {
    return handleFile(request, docs, decodePath(pathname.slice(FILES.length + 1)));
  }

  if (pathname.startsWith(`${RAW}/`)) {
    if (method !== 'GET') throw new HttpError(405, 'Method not allowed.');
    return readImage(docs, decodePath(pathname.slice(RAW.length + 1)));
  }

  if (pathname === IMAGES) {
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed.');
    const saved = await saveImage(docs, {
      documentPath: searchParams.get('document') ?? '',
      name: searchParams.get('name') ?? '',
      contentType: (request.headers['content-type'] ?? '').split(';')[0].trim(),
      body: await readBody(request, MAX_IMAGE_BYTES),
    });
    return json(201, saved);
  }

  if (pathname === SETTINGS) {
    if (method === 'GET') return json(200, await settings.read());
    if (method === 'PUT') {
      return json(200, await settings.write(await readJsonBody(request, MAX_JSON_BYTES)));
    }
    throw new HttpError(405, 'Method not allowed.');
  }

  throw new HttpError(404, 'Not found.');
}

function send(response, result) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (result.raw) {
    response.writeHead(result.status, result.headers);
    response.end(result.raw);
    return;
  }
  response.writeHead(result.status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(result.body));
}

/**
 * @param {object} options
 * @param {string} options.docsRoot Real absolute path of the docs directory.
 * @param {string} options.settingsFile Path of settings.json.
 * @param {string[]} [options.allowedHosts] Extra host names accepted besides localhost.
 * @param {string} [options.staticRoot] Built front end to serve (production only).
 * @returns {(request: import('node:http').IncomingMessage,
 *   response: import('node:http').ServerResponse) => Promise<void>}
 */
export function createApp({ docsRoot, settingsFile, allowedHosts = [], staticRoot }) {
  const context = {
    docs: createDocsRoot(docsRoot),
    settings: createSettingsStore(settingsFile),
    serveStatic: staticRoot ? createStaticFiles(staticRoot) : null,
  };
  const hosts = new Set([...DEFAULT_ALLOWED_HOSTS, ...allowedHosts.map((host) => hostName(host))]);

  return async (request, response) => {
    let result;
    try {
      assertTrustedRequest(request, hosts);
      result = await route(request, context);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      result = json(status, { error: status === 500 ? 'Internal server error.' : error.message });
    }
    send(response, result);
  };
}

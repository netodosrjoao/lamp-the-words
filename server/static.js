// Serves the built front end (dist/) in production. In development Vite does
// this instead and STATIC_ROOT is unset.

import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError, decodePath } from './http.js';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

// CodeMirror injects <style> elements, hence 'unsafe-inline' for styles only.
// Images may come from the docs (self), data:/blob: URLs or external https.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** @param {string} root Absolute path of the built front end (dist/). */
export function createStaticFiles(root) {
  const resolved = path.resolve(root);

  return async function serveStatic(request, pathname) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw new HttpError(405, 'Method not allowed.');
    }
    const relative = pathname === '/' ? 'index.html' : decodePath(pathname.slice(1));
    const file = path.resolve(resolved, relative);
    if (!file.startsWith(resolved + path.sep)) throw new HttpError(404, 'Not found.');

    let raw;
    try {
      raw = await fs.readFile(file);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EISDIR') {
        throw new HttpError(404, 'Not found.');
      }
      throw error;
    }

    const extension = path.extname(file).toLowerCase();
    const headers = {
      'Content-Type': CONTENT_TYPES[extension] ?? 'application/octet-stream',
      // Vite fingerprints everything under assets/, so it can be cached forever.
      'Cache-Control': relative.startsWith('assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    };
    if (extension === '.html') headers['Content-Security-Policy'] = CONTENT_SECURITY_POLICY;
    return { status: 200, raw: request.method === 'HEAD' ? Buffer.alloc(0) : raw, headers };
  };
}

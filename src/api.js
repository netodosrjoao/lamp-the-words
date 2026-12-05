// Client for the docs API served by server/index.js (proxied by Vite under /api).

export class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConflictError';
  }
}

const fileUrl = (filePath) =>
  `/api/files/${filePath.split('/').map(encodeURIComponent).join('/')}`;

async function request(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  if (response.status === 409) throw new ConflictError(body.error ?? 'Conflict.');
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}

/** @returns {Promise<string[]>} Markdown file paths relative to the docs root. */
export async function listFiles() {
  const { files } = await request('/api/files');
  return files.map((file) => file.path);
}

/** @returns {Promise<{ path: string, content: string, mtimeMs: number }>} */
export function readFile(filePath) {
  return request(fileUrl(filePath));
}

/**
 * Saves content, failing with ConflictError if the file changed on disk
 * since `baseMtimeMs`.
 * @returns {Promise<{ path: string, mtimeMs: number }>}
 */
export function saveFile(filePath, content, baseMtimeMs) {
  return request(fileUrl(filePath), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, baseMtimeMs }),
  });
}

/**
 * Creates an empty file (and missing folders); ConflictError if it exists.
 * @returns {Promise<{ path: string, content: string, mtimeMs: number }>}
 */
export function createFile(filePath) {
  return request(fileUrl(filePath), { method: 'POST' });
}

/** @returns {Promise<object>} Stored settings ({} when none). */
export function loadSettings() {
  return request('/api/settings');
}

export function storeSettings(settings) {
  return request('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
}

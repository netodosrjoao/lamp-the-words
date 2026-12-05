// Pure path and naming helpers (no DOM), shared by the UI and covered by tests.

const MARKDOWN_EXTENSION = /\.(md|markdown)$/i;

/** "a/b/c.md" -> "a/b"; "c.md" -> "". */
export const parentOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** Normalizes a typed name into a Markdown path ("notes" -> "notes.md"), or null if invalid. */
export function toMarkdownPath(input) {
  const cleaned = input.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.endsWith('/')) return null;
  return MARKDOWN_EXTENSION.test(cleaned) ? cleaned : `${cleaned}.md`;
}

/**
 * Maps an image source written in a document to a URL the browser can load:
 * absolute URLs (http:, data:) pass through; "/x.png" is relative to the docs
 * root; anything else is relative to the document's folder, as in any
 * Markdown viewer.
 */
export function resolveImageUrl(src, documentPath) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return src;
  const folder = documentPath ? `${parentOf(documentPath)}/`.replace(/^\/$/, '') : '';
  const { pathname } = new URL(src, `http://docs/${folder}`);
  return `/api/raw${pathname}`;
}

const pad = (number) => String(number).padStart(2, '0');

/** Local date as yyyy-mm-dd. */
export function today(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Local date and time as yyyy-mm-dd-hhmmss (names for pasted images). */
export function timestampName(now = new Date()) {
  return `${today(now)}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

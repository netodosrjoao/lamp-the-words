// Minimal HTTP API to list, read and save Markdown files under DOCS_ROOT.
// Uses only Node built-ins on purpose (see compose.yaml).
//
//   GET /api/files          -> { files: [{ path }] }
//   GET /api/files/<path>   -> { path, content, mtimeMs }
//   PUT /api/files/<path>   <- { content, baseMtimeMs }
//                           -> { path, mtimeMs } | 409 if changed on disk
//   POST /api/files/<path>  -> 201 { path, content: '', mtimeMs } | 409 if it exists
//                              (creates an empty file and missing parent folders)
//   GET /api/settings       -> settings object ({} when missing or invalid)
//   GET /api/raw/<path>     -> image bytes (png, jpg, gif, webp, svg)
//   POST /api/images?document=<md path>&name=<file name>  <- image bytes
//                           -> 201 { path, relative } saved in <md folder>/assets/
//   PUT /api/settings       <- settings object -> same object

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 3000);
const DOCS_ROOT = await fs.realpath(process.env.DOCS_ROOT ?? '/docs');
const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown']);
const IGNORED_DIRECTORIES = new Set(['node_modules']);
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const FILES_PREFIX = '/api/files';
const SETTINGS_PATH = '/api/settings';
const RAW_PREFIX = '/api/raw';
const IMAGES_PATH = '/api/images';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ASSETS_FOLDER = 'assets';
const IMAGE_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
const EXTENSION_BY_TYPE = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
};
const SETTINGS_FILE = path.join(process.env.SETTINGS_ROOT ?? '/config', 'settings.json');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isMarkdown = (name) => MARKDOWN_EXTENSIONS.has(path.extname(name).toLowerCase());

const isInsideRoot = (absolute) => absolute.startsWith(DOCS_ROOT + path.sep);

/** Lists Markdown files recursively, skipping hidden entries and symlinks. */
async function listMarkdownFiles(directory = DOCS_ROOT) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory() && !IGNORED_DIRECTORIES.has(entry.name)) {
      files.push(...(await listMarkdownFiles(absolute)));
    } else if (entry.isFile() && isMarkdown(entry.name)) {
      files.push(path.relative(DOCS_ROOT, absolute).split(path.sep).join('/'));
    }
  }
  return files;
}

const imageType = (name) => IMAGE_TYPES[path.extname(name).toLowerCase()];

/**
 * Maps a request path to an existing Markdown file inside DOCS_ROOT,
 * rejecting traversal (`..`) and symlinks that escape the root.
 */
async function resolveDocument(relative) {
  if (!relative || !isMarkdown(relative)) {
    throw new HttpError(400, 'Only .md and .markdown files are allowed.');
  }
  return resolveExisting(relative);
}

/** Like resolveDocument, for image files. */
async function resolveImage(relative) {
  if (!relative || !imageType(relative)) throw new HttpError(400, 'Unsupported image type.');
  return resolveExisting(relative);
}

async function resolveExisting(relative) {
  const candidate = path.resolve(DOCS_ROOT, relative);
  if (!isInsideRoot(candidate)) throw new HttpError(403, 'Path outside the docs directory.');

  let real;
  try {
    real = await fs.realpath(candidate);
  } catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, 'File not found.');
    throw error;
  }
  if (!isInsideRoot(real)) throw new HttpError(403, 'Path outside the docs directory.');
  return real;
}

/**
 * Creates an empty Markdown file (and missing parent folders) inside
 * DOCS_ROOT. Hidden segments are refused since listings skip them.
 */
async function createDocument(relative) {
  if (!relative || !isMarkdown(relative)) {
    throw new HttpError(400, 'Only .md and .markdown files are allowed.');
  }
  if (relative.split('/').some((segment) => segment === '' || segment.startsWith('.'))) {
    throw new HttpError(400, 'Empty or hidden path segments are not allowed.');
  }
  const candidate = path.resolve(DOCS_ROOT, relative);
  if (!isInsideRoot(candidate)) throw new HttpError(403, 'Path outside the docs directory.');

  const realParent = await ensureFolders(relative.split('/').slice(0, -1));
  const target = path.join(realParent, path.basename(candidate));
  try {
    await fs.writeFile(target, '', { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') throw new HttpError(409, 'File already exists.');
    throw error;
  }
  return target;
}

/**
 * Creates the given folder chain under DOCS_ROOT and returns its real path.
 * Walks folder by folder, resolving each existing one before going deeper,
 * so a symlinked folder can never make us create anything outside the root.
 */
async function ensureFolders(folders) {
  let realParent = DOCS_ROOT;
  for (const folder of folders) {
    if (!folder || folder.startsWith('.')) {
      throw new HttpError(400, 'Empty or hidden path segments are not allowed.');
    }
    const next = path.join(realParent, folder);
    try {
      await fs.mkdir(next);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    realParent = await fs.realpath(next);
    if (!isInsideRoot(realParent)) throw new HttpError(403, 'Path outside the docs directory.');
  }
  return realParent;
}

/** Lowercase ASCII slug for file names: "Foto Praia.JPG" -> "foto-praia.jpg". */
function slugify(name) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/-*\.-*/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '');
}

/**
 * Saves an uploaded image in an `assets/` folder next to the Markdown file,
 * never overwriting: a numeric suffix is added when the name is taken.
 */
async function saveImage(request, searchParams) {
  const document = searchParams.get('document') ?? '';
  const contentType = (request.headers['content-type'] ?? '').split(';')[0].trim();
  const extension = EXTENSION_BY_TYPE[contentType];
  if (!extension) throw new HttpError(415, 'Unsupported image type.');
  await resolveDocument(document); // The document must exist.

  let base = slugify(searchParams.get('name') ?? '');
  if (imageType(base)) base = base.slice(0, -path.extname(base).length);
  base ||= 'image';

  const body = await readBody(request, MAX_IMAGE_BYTES);
  if (body.length === 0) throw new HttpError(400, 'Empty image.');

  const documentFolders = document.split('/').slice(0, -1);
  const folder = await ensureFolders([...documentFolders, ASSETS_FOLDER]);
  for (let attempt = 1; attempt < 1000; attempt++) {
    const name = `${base}${attempt > 1 ? `-${attempt}` : ''}${extension}`;
    try {
      await fs.writeFile(path.join(folder, name), body, { flag: 'wx' });
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    const relativeToDocument = `${ASSETS_FOLDER}/${name}`;
    return {
      path: [...documentFolders, relativeToDocument].join('/'),
      relative: relativeToDocument,
    };
  }
  throw new HttpError(409, 'Could not find a free file name.');
}

/** Writes to a temporary file in the same directory, then renames over the target. */
async function writeAtomically(target, content, mode) {
  const temporary = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await fs.writeFile(temporary, content, 'utf8');
    // Explicit chmod: the mode option of writeFile is masked by the umask.
    await fs.chmod(temporary, mode & 0o7777);
    await fs.rename(temporary, target);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}

async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Request body too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(request) {
  const body = await readBody(request, MAX_BODY_BYTES);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON body.');
  }
}

const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Settings are validated by the client; the server only stores a JSON object. */
async function handleSettings(request) {
  if (request.method === 'GET') {
    try {
      const stored = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
      return { status: 200, body: isPlainObject(stored) ? stored : {} };
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      return { status: 200, body: {} };
    }
  }
  if (request.method === 'PUT') {
    const settings = await readJsonBody(request);
    if (!isPlainObject(settings)) throw new HttpError(400, 'Expected a JSON object.');
    await writeAtomically(SETTINGS_FILE, `${JSON.stringify(settings, null, 2)}\n`, 0o644);
    return { status: 200, body: settings };
  }
  throw new HttpError(405, 'Method not allowed.');
}

function decodePath(encoded) {
  try {
    return decodeURIComponent(encoded);
  } catch {
    throw new HttpError(400, 'Malformed path.');
  }
}

async function serveImage(request, relative) {
  if (request.method !== 'GET') throw new HttpError(405, 'Method not allowed.');
  const absolute = await resolveImage(relative);
  return {
    status: 200,
    raw: await fs.readFile(absolute),
    headers: {
      'Content-Type': imageType(absolute),
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      // SVGs opened directly must not run scripts on the app's origin.
      'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    },
  };
}

async function handle(request) {
  const { pathname, searchParams } = new URL(request.url, 'http://localhost');

  if (pathname === SETTINGS_PATH) return handleSettings(request);

  if (pathname === IMAGES_PATH) {
    if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
    return { status: 201, body: await saveImage(request, searchParams) };
  }

  if (pathname.startsWith(`${RAW_PREFIX}/`)) {
    return serveImage(request, decodePath(pathname.slice(RAW_PREFIX.length + 1)));
  }

  if (pathname === FILES_PREFIX || pathname === `${FILES_PREFIX}/`) {
    if (request.method !== 'GET') throw new HttpError(405, 'Method not allowed.');
    const files = (await listMarkdownFiles()).sort((a, b) => a.localeCompare(b));
    return { status: 200, body: { files: files.map((file) => ({ path: file })) } };
  }

  if (!pathname.startsWith(`${FILES_PREFIX}/`)) throw new HttpError(404, 'Not found.');

  const relative = decodePath(pathname.slice(FILES_PREFIX.length + 1));

  if (request.method === 'POST') {
    const created = await createDocument(relative);
    const stats = await fs.stat(created);
    return { status: 201, body: { path: relative, content: '', mtimeMs: stats.mtimeMs } };
  }

  const absolute = await resolveDocument(relative);

  if (request.method === 'GET') {
    const [content, stats] = await Promise.all([fs.readFile(absolute, 'utf8'), fs.stat(absolute)]);
    return { status: 200, body: { path: relative, content, mtimeMs: stats.mtimeMs } };
  }

  if (request.method === 'PUT') {
    const { content, baseMtimeMs } = await readJsonBody(request);
    if (typeof content !== 'string' || typeof baseMtimeMs !== 'number') {
      throw new HttpError(400, 'Expected { content: string, baseMtimeMs: number }.');
    }
    const before = await fs.stat(absolute);
    if (before.mtimeMs !== baseMtimeMs) {
      return {
        status: 409,
        body: { error: 'File changed on disk since it was opened.', mtimeMs: before.mtimeMs },
      };
    }
    await writeAtomically(absolute, content, before.mode);
    const after = await fs.stat(absolute);
    return { status: 200, body: { path: relative, mtimeMs: after.mtimeMs } };
  }

  throw new HttpError(405, 'Method not allowed.');
}

const server = createServer(async (request, response) => {
  let result;
  try {
    result = await handle(request);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error(error);
    result = { status, body: { error: status === 500 ? 'Internal server error.' : error.message } };
  }
  if (result.raw) {
    response.writeHead(result.status, result.headers);
    response.end(result.raw);
    return;
  }
  response.writeHead(result.status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(result.body));
});

server.listen(PORT, () => {
  console.log(`API listening on :${PORT}, serving ${DOCS_ROOT}`);
});

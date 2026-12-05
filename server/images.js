// Image upload and serving for documents in the docs root.

import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './http.js';

const ASSETS_FOLDER = 'assets';
const MAX_NAME_ATTEMPTS = 1000;

const TYPE_BY_EXTENSION = {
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

export const imageType = (name) => TYPE_BY_EXTENSION[path.extname(name).toLowerCase()];

/** Lowercase ASCII slug for file names: "Foto Praía.JPG" -> "foto-praia.jpg". */
export function slugify(name) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/-*\.-*/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '');
}

/** Response for GET /api/raw/<path>. */
export async function readImage(docs, relative) {
  if (!imageType(relative)) throw new HttpError(400, 'Unsupported image type.');
  const absolute = await docs.resolveExisting(relative);
  return {
    status: 200,
    raw: await fs.readFile(absolute),
    headers: {
      'Content-Type': imageType(absolute),
      'Cache-Control': 'no-cache',
      // SVGs opened directly must not run scripts on the app's origin.
      'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    },
  };
}

/**
 * Saves an image in an `assets/` folder next to `documentPath`, never
 * overwriting: a numeric suffix is added when the name is taken.
 * @returns {Promise<{ path: string, relative: string }>} `relative` is the
 *   path to use inside the document.
 */
export async function saveImage(docs, { documentPath, name, contentType, body }) {
  const extension = EXTENSION_BY_TYPE[contentType];
  if (!extension) throw new HttpError(415, 'Unsupported image type.');
  if (body.length === 0) throw new HttpError(400, 'Empty image.');
  await docs.resolveDocument(documentPath); // The document must exist.

  let base = slugify(name);
  if (imageType(base)) base = base.slice(0, -path.extname(base).length);
  base ||= 'image';

  const documentFolders = documentPath.split('/').slice(0, -1);
  const folder = await docs.ensureFolders([...documentFolders, ASSETS_FOLDER]);
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
    const fileName = `${base}${attempt > 1 ? `-${attempt}` : ''}${extension}`;
    try {
      await fs.writeFile(path.join(folder, fileName), body, { flag: 'wx' });
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    const relative = `${ASSETS_FOLDER}/${fileName}`;
    return { path: [...documentFolders, relative].join('/'), relative };
  }
  throw new HttpError(409, 'Could not find a free file name.');
}

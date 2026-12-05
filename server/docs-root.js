// Safe file system access confined to the docs directory: every path is
// checked lexically (no `..`) and after resolving symlinks, so nothing outside
// the root can be read or written.

import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './http.js';

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown']);
const IGNORED_DIRECTORIES = new Set(['node_modules']);

export const isMarkdown = (name) => MARKDOWN_EXTENSIONS.has(path.extname(name).toLowerCase());

/**
 * Refuses empty and hidden segments: hidden entries are never listed, so
 * creating them would produce files the app cannot show.
 */
export function assertVisibleSegments(relative) {
  if (relative.split('/').some((segment) => segment === '' || segment.startsWith('.'))) {
    throw new HttpError(400, 'Empty or hidden path segments are not allowed.');
  }
}

/** Writes to a temporary file in the same directory, then renames over the target. */
export async function writeAtomically(target, content, mode) {
  const temporary = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await fs.writeFile(temporary, content);
    // Explicit chmod: the mode option of writeFile is masked by the umask.
    await fs.chmod(temporary, mode & 0o7777);
    await fs.rename(temporary, target);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}

/** @param {string} root Real (symlink-free) absolute path of the docs directory. */
export function createDocsRoot(root) {
  const isInside = (absolute) => absolute.startsWith(root + path.sep);

  /** Resolves an existing entry, rejecting traversal and symlinks that escape the root. */
  async function resolveExisting(relative) {
    if (!relative) throw new HttpError(400, 'Missing path.');
    const candidate = path.resolve(root, relative);
    if (!isInside(candidate)) throw new HttpError(403, 'Path outside the docs directory.');
    let real;
    try {
      real = await fs.realpath(candidate);
    } catch (error) {
      if (error.code === 'ENOENT') throw new HttpError(404, 'File not found.');
      throw error;
    }
    if (!isInside(real)) throw new HttpError(403, 'Path outside the docs directory.');
    return real;
  }

  /**
   * Creates a folder chain and returns its real path. Walks folder by folder,
   * resolving each one before going deeper, so a symlinked folder can never
   * make us create anything outside the root.
   */
  async function ensureFolders(folders) {
    let realParent = root;
    for (const folder of folders) {
      assertVisibleSegments(folder);
      const next = path.join(realParent, folder);
      try {
        await fs.mkdir(next);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      realParent = await fs.realpath(next);
      if (!isInside(realParent)) throw new HttpError(403, 'Path outside the docs directory.');
    }
    return realParent;
  }

  /** Lists Markdown files recursively, skipping hidden entries and symlinks. */
  async function listMarkdownFiles(directory = root) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory() && !IGNORED_DIRECTORIES.has(entry.name)) {
        files.push(...(await listMarkdownFiles(absolute)));
      } else if (entry.isFile() && isMarkdown(entry.name)) {
        files.push(path.relative(root, absolute).split(path.sep).join('/'));
      }
    }
    return files;
  }

  return {
    root,
    resolveExisting,
    ensureFolders,

    async listDocuments() {
      return (await listMarkdownFiles()).sort((a, b) => a.localeCompare(b));
    },

    async resolveDocument(relative) {
      if (!isMarkdown(relative)) {
        throw new HttpError(400, 'Only .md and .markdown files are allowed.');
      }
      return resolveExisting(relative);
    },

    /**
     * Creates `relative` with `content`, adding missing parent folders.
     * Throws 409 when the file exists.
     */
    async createFile(relative, content) {
      assertVisibleSegments(relative);
      const segments = relative.split('/');
      const folder = await ensureFolders(segments.slice(0, -1));
      const target = path.join(folder, segments.at(-1));
      try {
        await fs.writeFile(target, content, { flag: 'wx' });
      } catch (error) {
        if (error.code === 'EEXIST') throw new HttpError(409, 'File already exists.');
        throw error;
      }
      return target;
    },
  };
}

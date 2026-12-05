// Settings persistence. Values are validated by the client (src/settings.js);
// the server only guarantees a JSON object.

import fs from 'node:fs/promises';
import { HttpError, isPlainObject } from './http.js';
import { writeAtomically } from './docs-root.js';

export function createSettingsStore(file) {
  return {
    /** @returns {Promise<object>} {} when the file is missing or invalid. */
    async read() {
      try {
        const stored = JSON.parse(await fs.readFile(file, 'utf8'));
        return isPlainObject(stored) ? stored : {};
      } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return {};
        throw error;
      }
    },

    async write(settings) {
      if (!isPlainObject(settings)) throw new HttpError(400, 'Expected a JSON object.');
      await writeAtomically(file, `${JSON.stringify(settings, null, 2)}\n`, 0o644);
      return settings;
    },
  };
}

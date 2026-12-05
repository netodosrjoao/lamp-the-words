// File access layer. Uses the File System Access API where available
// (Chromium), which allows saving back to the same file later; falls back to
// a plain <input type="file"> elsewhere (e.g. Firefox), where saving will
// have to download a new file.

const ACCEPTED_TYPES = {
  'text/markdown': ['.md', '.markdown'],
  'text/plain': ['.txt'],
};

const ACCEPT_ATTRIBUTE = Object.values(ACCEPTED_TYPES).flat().join(',');

export const supportsFileSystemAccess = typeof window.showOpenFilePicker === 'function';

/**
 * @typedef {object} OpenedFile
 * @property {string} name
 * @property {string} content
 * @property {FileSystemFileHandle | null} handle Writable handle, when supported.
 */

/**
 * Asks the user to pick a text file and reads it.
 * @returns {Promise<OpenedFile | null>} null when the user cancels.
 */
export async function openTextFile() {
  return supportsFileSystemAccess ? openWithPicker() : openWithInput();
}

/**
 * Saves content back to a previously opened file.
 * @param {OpenedFile} _file
 * @param {string} _content
 */
export async function saveTextFile(_file, _content) {
  throw new Error('Saving is not implemented yet.');
}

async function openWithPicker() {
  let handle;
  try {
    [handle] = await window.showOpenFilePicker({
      types: [{ description: 'Markdown or text', accept: ACCEPTED_TYPES }],
      multiple: false,
    });
  } catch (error) {
    if (error.name === 'AbortError') return null;
    throw error;
  }
  const file = await handle.getFile();
  return { name: file.name, content: await file.text(), handle };
}

function openWithInput() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPT_ATTRIBUTE;
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', async () => {
      const [file] = input.files;
      if (!file) return resolve(null);
      try {
        resolve({ name: file.name, content: await file.text(), handle: null });
      } catch (error) {
        reject(error);
      }
    });
    input.click();
  });
}

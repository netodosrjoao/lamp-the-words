import { ConflictError, createFile, listFiles, readFile, saveFile, uploadImage } from './api.js';
import { createEditor } from './editor.js';
import { FileBrowser } from './file-browser.js';
import { SettingsDialog } from './settings-dialog.js';
import { applySettings, DEFAULTS, fetchSettings } from './settings.js';

const fileBrowserDialog = document.querySelector('#file-browser');
const filesButton = document.querySelector('#files-button');
const saveButton = document.querySelector('#save-button');
const fileName = document.querySelector('#file-name');
const statusText = document.querySelector('#status');
const startPage = document.querySelector('#start');
const startMessage = document.querySelector('#start-message');

const editor = createEditor(document.querySelector('#editor'), {
  statusBar: document.querySelector('#status-bar'),
  resolveImageUrl: (src) => resolveImageUrl(src),
  onImageFiles: (files, pos, source) => insertImages(files, pos, source),
  onChange: () => updateStatusBar(),
  commands: {
    write: () => save(),
    writeQuit: async () => {
      if (await save()) closeFile();
    },
    edit: (path) => (path ? openFile(path) : setStatus('Uso: :e <caminho>', 'error')),
    quit: () => closeFile(),
    explore: () => showFileBrowser(),
    settings: () => settingsDialog.show(),
  },
});

const fileBrowser = new FileBrowser(fileBrowserDialog, {
  list: listFiles,
  onOpen: (path) => openFile(path),
  onCreate: (path) => createAndOpen(path),
});

/**
 * @typedef {object} CurrentDocument
 * @property {string} path Path relative to /docs.
 * @property {number} mtimeMs Modification time when loaded or last saved.
 */

/** @type {CurrentDocument | null} */
let current = null;
let savedContent = '';

const isDirty = () => current !== null && editor.getContent() !== savedContent;

/** Shows a message in the status bar (editor) or below the shortcuts (start page). */
function setStatus(message, kind = 'info') {
  for (const element of [statusText, startMessage]) {
    element.textContent = message;
    element.dataset.kind = kind;
  }
}

// The editor is only shown with a file open; otherwise the start page is, so
// nothing can be typed into a document that does not exist.
const isStartView = () => document.body.dataset.view === 'start';

function showStartPage() {
  current = null;
  savedContent = '';
  editor.setContent('');
  document.body.dataset.view = 'start';
  updateStatusBar();
  setStatus('');
  startPage.focus();
}

function closeFile() {
  if (confirmDiscard()) showStartPage();
}

/** Where focus goes when a dialog closes: the editor, or the start page. */
function restoreFocus() {
  if (isStartView()) startPage.focus();
  else editor.focus();
}

function updateStatusBar() {
  fileName.textContent = current ? `${isDirty() ? '● ' : ''}${current.path}` : 'Nenhum arquivo aberto';
  saveButton.disabled = !isDirty();
}

function confirmDiscard() {
  return !isDirty() || confirm('Há alterações não salvas. Descartar e continuar?');
}

const settingsDialog = new SettingsDialog(document.querySelector('#settings'), {
  initial: { ...DEFAULTS },
  onApply: () => editor.refresh(),
  onError: (error) => setStatus(`Falha ao salvar configurações: ${error.message}`, 'error'),
});

async function loadInitialSettings() {
  try {
    const settings = await fetchSettings();
    applySettings(settings);
    settingsDialog.setSettings(settings);
    editor.refresh();
  } catch (error) {
    console.error(error);
    setStatus(`Não foi possível carregar configurações: ${error.message}`, 'error');
  }
}

/**
 * Resolves an image source from the document: absolute URLs (http:, data:)
 * pass through; "/x.png" is relative to /docs; anything else is relative to
 * the current document's folder, like in any Markdown viewer.
 */
function resolveImageUrl(src) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return src;
  const folder = current ? current.path.slice(0, current.path.lastIndexOf('/') + 1) : '';
  const { pathname } = new URL(src, `http://docs/${folder}`);
  return `/api/raw${pathname}`;
}

const pad = (number) => String(number).padStart(2, '0');

/** Local date as yyyy-mm-dd. */
function today(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Clipboard images are always "image.png", so pasted ones get a timestamp name. */
function timestampName() {
  const now = new Date();
  return `${today(now)}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

async function insertImages(files, pos, source) {
  if (!current) {
    setStatus('Abra um arquivo antes de inserir imagens.', 'error');
    return;
  }
  const documentPath = current.path;
  setStatus(files.length > 1 ? `Enviando ${files.length} imagens…` : 'Enviando imagem…');
  try {
    const links = [];
    for (const file of files) {
      const name = source === 'paste' ? timestampName() : file.name;
      const { relative } = await uploadImage(documentPath, file, name);
      links.push(`![](${relative})`);
    }
    // The user may have switched files while uploading.
    if (current?.path !== documentPath) {
      setStatus(`Imagens salvas, mas o arquivo mudou: insira-as em ${documentPath}.`, 'error');
      return;
    }
    editor.insertAt(pos, links.join('\n'));
    setStatus(links.length > 1 ? `${links.length} imagens inseridas.` : 'Imagem inserida.');
  } catch (error) {
    console.error(error);
    setStatus(`Falha ao enviar imagem: ${error.message}`, 'error');
  }
}

function showFileBrowser() {
  return fileBrowser.show(current?.path ?? null);
}

function loadDocument({ path, content, mtimeMs }) {
  current = { path, mtimeMs };
  savedContent = content;
  // Show the editor before filling it, so CodeMirror measures a visible layout.
  document.body.dataset.view = 'editor';
  editor.setContent(content);
  editor.refresh();
  updateStatusBar();
  setStatus('');
  editor.focus();
}

async function openFile(path) {
  if (current?.path === path || !confirmDiscard()) return;
  try {
    loadDocument(await readFile(path));
  } catch (error) {
    console.error(error);
    setStatus(`Não foi possível abrir ${path}: ${error.message}`, 'error');
  }
}

/** Called by the file browser; a thrown Error is shown inside the browser. */
async function createAndOpen(path) {
  if (!confirmDiscard()) throw new Error('Cancelado: há alterações não salvas.');
  try {
    loadDocument(await createFile(path));
  } catch (error) {
    if (error instanceof ConflictError) throw new Error(`Já existe: ${path}`);
    throw error;
  }
}

/** Today's file in the docs root: created when missing, otherwise just opened. */
async function openToday() {
  const path = `${today()}.md`;
  if (!confirmDiscard()) return;
  try {
    loadDocument(await createFile(path));
  } catch (error) {
    if (error instanceof ConflictError) {
      current = null; // Already confirmed above; skip openFile's own check.
      await openFile(path);
      return;
    }
    console.error(error);
    setStatus(`Não foi possível criar ${path}: ${error.message}`, 'error');
  }
}

/** @returns {Promise<boolean>} Whether the document is saved afterwards. */
async function save() {
  if (!current) return false;
  if (!isDirty()) return true;
  const content = editor.getContent();
  try {
    const { mtimeMs } = await saveFile(current.path, content, current.mtimeMs);
    current.mtimeMs = mtimeMs;
    savedContent = content;
    updateStatusBar();
    setStatus(`Salvo às ${new Date().toLocaleTimeString()}`);
    return true;
  } catch (error) {
    console.error(error);
    if (error instanceof ConflictError) {
      setStatus('O arquivo mudou no disco desde que foi aberto. Nada foi sobrescrito.', 'error');
    } else {
      setStatus(`Falha ao salvar: ${error.message}`, 'error');
    }
    return false;
  }
}

filesButton.addEventListener('click', showFileBrowser);
saveButton.addEventListener('click', save);
fileBrowserDialog.addEventListener('close', restoreFocus);
document.querySelector('#settings-button').addEventListener('click', () => settingsDialog.show());
document.querySelector('#settings').addEventListener('close', restoreFocus);

const startActions = {
  n: () => openToday(),
  e: () => showFileBrowser(),
  '-': () => showFileBrowser(),
  s: () => settingsDialog.show(),
};

for (const button of startPage.querySelectorAll('[data-key]')) {
  button.addEventListener('click', () => startActions[button.dataset.key]());
}

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    save();
    return;
  }
  const dialogOpen = document.querySelector('dialog[open]');
  const modified = event.ctrlKey || event.metaKey || event.altKey;
  if (isStartView() && !dialogOpen && !modified && event.key in startActions) {
    event.preventDefault();
    startActions[event.key]();
  }
});

window.addEventListener('beforeunload', (event) => {
  if (isDirty()) event.preventDefault();
});

loadInitialSettings();
showStartPage();

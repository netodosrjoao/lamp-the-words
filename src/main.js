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

const editor = createEditor(document.querySelector('#editor'), {
  statusBar: document.querySelector('#status-bar'),
  resolveImageUrl: (src) => resolveImageUrl(src),
  onImageFiles: (files, pos, source) => insertImages(files, pos, source),
  onChange: () => updateStatusBar(),
  commands: {
    write: () => save(),
    edit: (path) => (path ? openFile(path) : setStatus('Uso: :e <caminho>', 'error')),
    quit: () => setStatus('Feche a aba do navegador para sair.'),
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

function setStatus(message, kind = 'info') {
  statusText.textContent = message;
  statusText.dataset.kind = kind;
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

/** Clipboard images are always "image.png", so pasted ones get a timestamp name. */
function timestampName() {
  const now = new Date();
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${date}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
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
  editor.setContent(content);
  updateStatusBar();
  setStatus('');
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

async function save() {
  if (!isDirty()) return;
  const content = editor.getContent();
  try {
    const { mtimeMs } = await saveFile(current.path, content, current.mtimeMs);
    current.mtimeMs = mtimeMs;
    savedContent = content;
    updateStatusBar();
    setStatus(`Salvo às ${new Date().toLocaleTimeString()}`);
  } catch (error) {
    console.error(error);
    if (error instanceof ConflictError) {
      setStatus('O arquivo mudou no disco desde que foi aberto. Nada foi sobrescrito.', 'error');
    } else {
      setStatus(`Falha ao salvar: ${error.message}`, 'error');
    }
  }
}

filesButton.addEventListener('click', showFileBrowser);
saveButton.addEventListener('click', save);
fileBrowserDialog.addEventListener('close', () => editor.focus());
document.querySelector('#settings-button').addEventListener('click', () => settingsDialog.show());
document.querySelector('#settings').addEventListener('close', () => editor.focus());

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    save();
  }
});

window.addEventListener('beforeunload', (event) => {
  if (isDirty()) event.preventDefault();
});

loadInitialSettings();
// Nothing is open on load, so start with the file browser.
showFileBrowser();

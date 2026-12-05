import { ConflictError, listFiles, readFile, saveFile } from './api.js';
import { createEditor } from './editor.js';
import { markActive, renderFileTree } from './file-tree.js';

const fileBrowser = document.querySelector('#file-browser');
const fileTree = document.querySelector('#file-tree');
const refreshButton = document.querySelector('#refresh-button');
const filesButton = document.querySelector('#files-button');
const saveButton = document.querySelector('#save-button');
const fileName = document.querySelector('#file-name');
const statusText = document.querySelector('#status');

const editor = createEditor(document.querySelector('#editor'), {
  statusBar: document.querySelector('#status-bar'),
  onChange: () => updateStatusBar(),
  commands: {
    write: () => save(),
    edit: (path) => (path ? openFile(path) : setStatus('Uso: :e <caminho>', 'error')),
    quit: () => setStatus('Feche a aba do navegador para sair.'),
  },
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

async function refreshTree() {
  try {
    const paths = await listFiles();
    renderFileTree(fileTree, paths, current?.path ?? null, (path) => {
      fileBrowser.close();
      openFile(path);
    });
  } catch (error) {
    console.error(error);
    setStatus(`Não foi possível listar /docs: ${error.message}`, 'error');
  }
}

async function showFileBrowser() {
  await refreshTree();
  if (!fileBrowser.open) fileBrowser.showModal();
}

async function openFile(path) {
  if (current?.path === path || !confirmDiscard()) return;
  try {
    const { content, mtimeMs } = await readFile(path);
    current = { path, mtimeMs };
    savedContent = content;
    editor.setContent(content);
    markActive(fileTree, path);
    updateStatusBar();
    setStatus('');
  } catch (error) {
    console.error(error);
    setStatus(`Não foi possível abrir ${path}: ${error.message}`, 'error');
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
refreshButton.addEventListener('click', refreshTree);
saveButton.addEventListener('click', save);
// Clicking the backdrop (outside the dialog box) closes it.
fileBrowser.addEventListener('click', (event) => {
  if (event.target === fileBrowser) fileBrowser.close();
});
fileBrowser.addEventListener('close', () => editor.focus());

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    save();
  }
});

window.addEventListener('beforeunload', (event) => {
  if (isDirty()) event.preventDefault();
});

// Nothing is open on load, so start with the file browser.
showFileBrowser();

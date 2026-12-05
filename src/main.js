import { ConflictError, listFiles, readFile, saveFile } from './api.js';
import { createEditor } from './editor.js';
import { openTextFile } from './file-access.js';
import { markActive, renderFileTree } from './file-tree.js';

const fileTree = document.querySelector('#file-tree');
const refreshButton = document.querySelector('#refresh-button');
const openButton = document.querySelector('#open-button');
const saveButton = document.querySelector('#save-button');
const fileName = document.querySelector('#file-name');
const statusText = document.querySelector('#status');
const editor = createEditor(document.querySelector('#editor'), {
  onChange: () => updateHeader(),
  commands: {
    write: () => save(),
    edit: (path) => (path ? openFromDirectory(path) : setStatus('Uso: :e <caminho>', 'error')),
    quit: () => setStatus('Feche a aba do navegador para sair.'),
  },
});

/**
 * @typedef {object} CurrentDocument
 * @property {'directory' | 'standalone'} source
 * @property {string} label Shown in the toolbar (relative path or file name).
 * @property {string} [path] Path relative to /docs, for directory files.
 * @property {number} [mtimeMs] Modification time when loaded or last saved.
 */

/** @type {CurrentDocument | null} */
let current = null;
let savedContent = '';

const isDirty = () => current !== null && editor.getContent() !== savedContent;

function setStatus(message, kind = 'info') {
  statusText.textContent = message;
  statusText.dataset.kind = kind;
}

function updateHeader() {
  fileName.textContent = current ? `${isDirty() ? '● ' : ''}${current.label}` : 'Nenhum arquivo aberto';
  saveButton.disabled = !(current?.source === 'directory' && isDirty());
}

function confirmDiscard() {
  return !isDirty() || confirm('Há alterações não salvas. Descartar e continuar?');
}

function loadDocument(doc, content) {
  current = doc;
  savedContent = content;
  editor.setContent(content);
  markActive(fileTree, doc.source === 'directory' ? doc.path : null);
  updateHeader();
  setStatus('');
  editor.focus();
}

async function refreshTree() {
  try {
    const paths = await listFiles();
    renderFileTree(fileTree, paths, current?.path ?? null, openFromDirectory);
  } catch (error) {
    console.error(error);
    setStatus(`Não foi possível listar /docs: ${error.message}`, 'error');
  }
}

async function openFromDirectory(path) {
  if (current?.path === path || !confirmDiscard()) return;
  try {
    const { content, mtimeMs } = await readFile(path);
    loadDocument({ source: 'directory', label: path, path, mtimeMs }, content);
  } catch (error) {
    console.error(error);
    setStatus(`Não foi possível abrir ${path}: ${error.message}`, 'error');
  }
}

async function openStandalone() {
  if (!confirmDiscard()) return;
  try {
    const opened = await openTextFile();
    if (!opened) return;
    loadDocument({ source: 'standalone', label: opened.name }, opened.content);
  } catch (error) {
    console.error(error);
    setStatus(`Não foi possível abrir o arquivo: ${error.message}`, 'error');
  }
}

async function save() {
  if (!current) return;
  if (current.source !== 'directory') {
    setStatus('Salvar arquivos avulsos ainda não está disponível.', 'error');
    return;
  }
  if (!isDirty()) return;

  const content = editor.getContent();
  try {
    const { mtimeMs } = await saveFile(current.path, content, current.mtimeMs);
    current.mtimeMs = mtimeMs;
    savedContent = content;
    updateHeader();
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

refreshButton.addEventListener('click', refreshTree);
openButton.addEventListener('click', openStandalone);
saveButton.addEventListener('click', save);

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    save();
  }
});

window.addEventListener('beforeunload', (event) => {
  if (isDirty()) event.preventDefault();
});

refreshTree();

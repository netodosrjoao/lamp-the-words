import { openTextFile } from './file-access.js';

const openButton = document.querySelector('#open-button');
const fileName = document.querySelector('#file-name');
const editor = document.querySelector('#editor');

/** @type {import('./file-access.js').OpenedFile | null} */
let currentFile = null;

openButton.addEventListener('click', async () => {
  try {
    const opened = await openTextFile();
    if (!opened) return;
    currentFile = opened;
    fileName.textContent = opened.name;
    editor.value = opened.content;
    editor.focus();
  } catch (error) {
    console.error(error);
    alert(`Não foi possível abrir o arquivo: ${error.message}`);
  }
});

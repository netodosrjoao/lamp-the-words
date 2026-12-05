// CodeMirror 6 editor with vim keybindings, tuned for writing prose.

import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, keymap, showPanel } from '@codemirror/view';
import { Vim, vim } from '@replit/codemirror-vim';
import { livePreview } from './live-preview.js';

// Move by visual (wrapped) lines, which suits long prose paragraphs.
for (const mode of ['normal', 'visual']) {
  Vim.map('j', 'gj', mode);
  Vim.map('k', 'gk', mode);
}

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '1rem' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, Georgia, serif",
    fontSize: '1.125rem',
    lineHeight: '1.7',
  },
  // Scroller spans the whole width (wheel works in the margins); the text
  // column is centered and capped.
  '.cm-content': { padding: '3rem 1.5rem', maxWidth: '70ch', margin: '0 auto' },
  // The vim status panel and the app status bar share one bottom row.
  '.cm-panels-bottom': { display: 'flex', alignItems: 'center' },
  '.cm-panels-bottom .cm-vim-panel': { flex: '1', minWidth: '0' },
});

/**
 * @typedef {object} ExCommands Handlers for the app-level `:` commands.
 * @property {() => void} write  `:w`
 * @property {(path: string) => void} edit  `:e <path>`
 * @property {() => void} quit  `:q`
 */

/**
 * @param {HTMLElement} parent
 * @param {{ onChange: () => void, commands: ExCommands, statusBar: HTMLElement }} options
 *   `statusBar` is shown next to the vim status, in the editor's bottom panel row.
 */
export function createEditor(parent, { onChange, commands, statusBar }) {
  Vim.defineEx('write', 'w', () => commands.write());
  Vim.defineEx('wq', 'wq', () => commands.write());
  Vim.defineEx('quit', 'q', () => commands.quit());
  Vim.defineEx('edit', 'e', (_cm, params) => commands.edit(params.argString.trim()));

  const extensions = [
    // vim must come before other keymaps so it sees keys first.
    vim({ status: true }),
    showPanel.of(() => ({ dom: statusBar })),
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    markdown({ base: markdownLanguage }),
    livePreview,
    keymap.of([...defaultKeymap, ...historyKeymap]),
    theme,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange();
    }),
  ];

  const view = new EditorView({ parent, state: EditorState.create({ extensions }) });

  return {
    getContent: () => view.state.doc.toString(),
    /** Replaces the document with a fresh state, so undo history starts clean. */
    setContent(content) {
      view.setState(EditorState.create({ doc: content, extensions }));
    },
    focus: () => view.focus(),
  };
}

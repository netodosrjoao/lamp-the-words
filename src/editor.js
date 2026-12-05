// CodeMirror 6 editor with vim keybindings, tuned for writing prose.

import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, keymap } from '@codemirror/view';
import { Vim, vim } from '@replit/codemirror-vim';

// Move by visual (wrapped) lines, which suits long prose paragraphs.
for (const mode of ['normal', 'visual']) {
  Vim.map('j', 'gj', mode);
  Vim.map('k', 'gk', mode);
}

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '1rem' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
    lineHeight: '1.6',
  },
  '.cm-content': { padding: '1.5rem', maxWidth: '48rem' },
});

/**
 * @typedef {object} ExCommands Handlers for the app-level `:` commands.
 * @property {() => void} write  `:w`
 * @property {(path: string) => void} edit  `:e <path>`
 * @property {() => void} quit  `:q`
 */

/**
 * @param {HTMLElement} parent
 * @param {{ onChange: () => void, commands: ExCommands }} options
 */
export function createEditor(parent, { onChange, commands }) {
  Vim.defineEx('write', 'w', () => commands.write());
  Vim.defineEx('wq', 'wq', () => commands.write());
  Vim.defineEx('quit', 'q', () => commands.quit());
  Vim.defineEx('edit', 'e', (_cm, params) => commands.edit(params.argString.trim()));

  const extensions = [
    // vim must come before other keymaps so it sees keys first.
    vim({ status: true }),
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    markdown({ base: markdownLanguage }),
    syntaxHighlighting(defaultHighlightStyle),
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

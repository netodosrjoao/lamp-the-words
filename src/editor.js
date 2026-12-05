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

// Text column width and side padding. `--text-width` is in `ch`, which depends
// on the font, so the text font is set on the editor root and both the content
// and the bottom panel row resolve the width against it, keeping them aligned.
// The --text-* custom properties come from the settings (src/settings.js).
const TEXT_WIDTH = 'var(--text-width)';
const TEXT_PADDING = '1.5rem';

const theme = EditorView.theme({
  '&': {
    height: '100%',
    fontFamily: 'var(--text-font)',
    fontSize: 'var(--text-size)',
  },
  '&.cm-focused': { outline: 'none' },
  // Colors come from the page palette (src/style.css), so the editor follows
  // the light/dark theme without separate CodeMirror themes. `!important`
  // because CodeMirror's base theme uses more specific `&light` selectors.
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--color-fg) !important' },
  '.cm-selectionLayer .cm-selectionBackground': {
    background: 'var(--color-selection) !important',
  },
  '.cm-content ::selection': { background: 'var(--color-selection)' },
  '.cm-panels': {
    backgroundColor: 'var(--color-bg) !important',
    color: 'var(--color-fg) !important',
  },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--color-border) !important' },
  '.cm-vim-panel input': { color: 'var(--color-fg)' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'var(--text-line-height)' },
  // Scroller spans the whole width (wheel works in the margins); the text
  // column is centered and capped.
  '.cm-content': {
    padding: `3rem ${TEXT_PADDING}`,
    maxWidth: TEXT_WIDTH,
    margin: '0 auto',
    caretColor: 'var(--color-fg)',
  },
  // The vim status panel and the app status bar share one bottom row, which
  // is centered and capped to the same width as the text.
  '.cm-panels-bottom': {
    display: 'flex',
    alignItems: 'center',
    paddingInline: `max(${TEXT_PADDING}, calc((100% - ${TEXT_WIDTH}) / 2 + ${TEXT_PADDING}))`,
  },
  '.cm-panels-bottom .cm-vim-panel': {
    flex: '1',
    minWidth: '0',
    paddingLeft: '0',
    fontSize: '0.85rem',
  },
});

const imageFiles = (transfer) =>
  [...(transfer?.files ?? [])].filter((file) => file.type.startsWith('image/'));

/**
 * @typedef {object} ExCommands Handlers for the app-level `:` commands.
 * @property {() => void} write  `:w`
 * @property {() => void} writeQuit  `:wq`
 * @property {(path: string) => void} edit  `:e <path>`
 * @property {() => void} quit  `:q`
 * @property {() => void} explore  `:Ex` and `-`
 * @property {() => void} settings  `:settings` (`:set` stays vim's own)
 */

/**
 * @param {HTMLElement} parent
 * @param {object} options
 * @param {() => void} options.onChange
 * @param {ExCommands} options.commands
 * @param {HTMLElement} options.statusBar Shown next to the vim status, in the
 *   editor's bottom panel row.
 * @param {(src: string) => string} options.resolveImageUrl
 * @param {(files: File[], pos: number, source: 'paste' | 'drop') => void} options.onImageFiles
 *   Called when images are pasted or dropped; `pos` is where to insert them.
 */
// Note: ex commands and vim mappings are global to the vim engine, so this is
// meant to be called once per page.
export function createEditor(
  parent,
  { onChange, commands, statusBar, resolveImageUrl, onImageFiles },
) {
  Vim.defineEx('write', 'w', () => commands.write());
  Vim.defineEx('wq', 'wq', () => commands.writeQuit());
  Vim.defineEx('quit', 'q', () => commands.quit());
  Vim.defineEx('edit', 'e', (_cm, params) => commands.edit(params.argString.trim()));
  Vim.defineEx('Explore', 'Ex', () => commands.explore());
  Vim.defineEx('settings', 'settings', () => commands.settings());
  // `-` in normal mode opens the file browser, as in netrw / vim-vinegar.
  Vim.defineAction('explore', () => commands.explore());
  Vim.mapCommand('-', 'action', 'explore', {}, { context: 'normal' });

  const extensions = [
    // vim must come before other keymaps so it sees keys first.
    vim({ status: true }),
    showPanel.of(() => ({ dom: statusBar })),
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    markdown({ base: markdownLanguage }),
    livePreview({ resolveImageUrl }),
    EditorView.domEventHandlers({
      paste(event, view) {
        const files = imageFiles(event.clipboardData);
        if (files.length === 0) return false;
        event.preventDefault();
        onImageFiles(files, view.state.selection.main.head, 'paste');
        return true;
      },
      drop(event, view) {
        const files = imageFiles(event.dataTransfer);
        if (files.length === 0) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        onImageFiles(files, pos ?? view.state.selection.main.head, 'drop');
        return true;
      },
    }),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    theme,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange();
    }),
  ];

  const view = new EditorView({ parent, state: EditorState.create({ extensions }) });

  return {
    /** Current document as an immutable CodeMirror Text (cheap to keep and compare). */
    getDoc: () => view.state.doc,
    /** Replaces the document with a fresh state, so undo history starts clean. */
    setContent(content) {
      view.setState(EditorState.create({ doc: content, extensions }));
    },
    focus: () => view.focus(),
    /** Inserts text at `pos` (clamped to the document) and puts the cursor after it. */
    insertAt(pos, text) {
      const at = Math.min(pos, view.state.doc.length);
      view.dispatch({
        changes: { from: at, insert: text },
        selection: { anchor: at + text.length },
      });
    },
    /** Re-measures layout after font or size changes made outside CodeMirror. */
    refresh: () => view.requestMeasure(),
  };
}

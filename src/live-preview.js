// Live preview for Markdown in CodeMirror 6: styles the text as rendered and
// hides the Markdown syntax, except on the lines touched by the selection so
// that vim motions always operate on visible characters.

import { syntaxTree } from '@codemirror/language';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-lp-bullet';
    span.textContent = '•';
    return span;
  }
}

class RuleWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-lp-rule';
    return span;
  }
}

class ImageWidget extends WidgetType {
  constructor(url, alt) {
    super();
    this.url = url;
    this.alt = alt;
  }
  eq(other) {
    return other.url === this.url && other.alt === this.alt;
  }
  toDOM(view) {
    const image = document.createElement('img');
    image.className = 'cm-lp-image';
    image.src = this.url;
    image.alt = this.alt;
    // Image height is unknown until it loads; let CodeMirror re-measure.
    image.addEventListener('load', () => view.requestMeasure());
    image.addEventListener('error', () => {
      const missing = document.createElement('span');
      missing.className = 'cm-lp-image-missing';
      missing.textContent = `Imagem não encontrada: ${this.url}`;
      image.replaceWith(missing);
      view.requestMeasure();
    });
    return image;
  }
  // Let clicks reach the editor, so clicking an image moves the cursor there
  // (revealing its Markdown on that line).
  ignoreEvent() {
    return false;
  }
}

const hidden = Decoration.replace({});
const bullet = Decoration.replace({ widget: new BulletWidget() });
const rule = Decoration.replace({ widget: new RuleWidget() });
const syntaxMark = Decoration.mark({ class: 'cm-lp-syntax' });
const imageLine = Decoration.line({ class: 'cm-lp-image-line' });

const INLINE_STYLES = {
  StrongEmphasis: Decoration.mark({ class: 'cm-lp-strong' }),
  Emphasis: Decoration.mark({ class: 'cm-lp-em' }),
  Strikethrough: Decoration.mark({ class: 'cm-lp-strike' }),
  InlineCode: Decoration.mark({ class: 'cm-lp-code' }),
  Link: Decoration.mark({ class: 'cm-lp-link' }),
};

// Syntax markers hidden on inactive lines; parent restricts where they apply.
const HIDDEN_MARKS = {
  EmphasisMark: null,
  StrikethroughMark: null,
  CodeMark: 'InlineCode',
};

/** Line numbers covered by any selection range (all lines in a visual selection). */
function activeLines(state) {
  const lines = new Set();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let n = first; n <= last; n++) lines.add(n);
  }
  return lines;
}

function buildDecorations(view, resolveImageUrl) {
  const { state } = view;
  const active = activeLines(state);
  const isActive = (pos) => active.has(state.doc.lineAt(pos).number);
  const decorations = [];

  const addLineClass = (from, to, className) => {
    const deco = Decoration.line({ class: className });
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      decorations.push(deco.range(line.from));
      pos = line.to + 1;
    }
  };

  // Hides [from, to) on inactive lines; on the active line, dims it instead.
  const conceal = (from, to) => {
    if (from >= to) return;
    decorations.push((isActive(from) ? syntaxMark : hidden).range(from, to));
  };

  // Includes the space that follows a block marker such as "# " or "> ".
  const withTrailingSpace = (to) => (state.doc.sliceString(to, to + 1) === ' ' ? to + 1 : to);

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const name = node.name;

        const heading = /^ATXHeading(\d)$/.exec(name);
        if (heading) {
          addLineClass(node.from, node.to, `cm-lp-h${heading[1]}`);
          return;
        }

        switch (name) {
          case 'HeaderMark':
            if (node.node.parent?.name.startsWith('ATXHeading')) {
              conceal(node.from, withTrailingSpace(node.to));
            }
            return;
          case 'Blockquote':
            addLineClass(node.from, node.to, 'cm-lp-quote');
            return;
          case 'QuoteMark':
            conceal(node.from, withTrailingSpace(node.to));
            return;
          case 'FencedCode':
          case 'CodeBlock':
            addLineClass(node.from, node.to, 'cm-lp-code-block');
            return false; // Leave code contents untouched.
          case 'ListMark':
            if (node.node.parent?.parent?.name === 'BulletList') {
              if (isActive(node.from)) decorations.push(syntaxMark.range(node.from, node.to));
              else decorations.push(bullet.range(node.from, node.to));
            }
            return;
          case 'HorizontalRule':
            if (!isActive(node.from)) decorations.push(rule.range(node.from, node.to));
            return;
          case 'Link':
            decorations.push(INLINE_STYLES.Link.range(node.from, node.to));
            concealLinkSyntax(node.node, conceal);
            return;
          case 'Image': {
            // Images are always shown and centered. On the cursor line the
            // Markdown stays visible (and editable) with the image below it.
            const line = state.doc.lineAt(node.from);
            if (line.text.trim() === state.doc.sliceString(node.from, node.to)) {
              decorations.push(imageLine.range(line.from));
            }
            const image = readImage(node.node, state);
            const widget = image && new ImageWidget(resolveImageUrl(image.src), image.alt);
            if (widget && !isActive(node.from)) {
              decorations.push(Decoration.replace({ widget }).range(node.from, node.to));
              return false;
            }
            decorations.push(syntaxMark.range(node.from, node.to));
            if (widget) decorations.push(Decoration.widget({ widget, side: 1 }).range(node.to));
            return false;
          }
        }

        if (name in INLINE_STYLES) {
          decorations.push(INLINE_STYLES[name].range(node.from, node.to));
        }
        if (name in HIDDEN_MARKS) {
          const requiredParent = HIDDEN_MARKS[name];
          if (!requiredParent || node.node.parent?.name === requiredParent) {
            conceal(node.from, node.to);
          }
        }
      },
    });
  }

  return Decoration.set(decorations, true);
}

/** Reads `![alt](src)`; returns null for reference-style images. */
function readImage(node, state) {
  const marks = [];
  let url = null;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'LinkMark') marks.push(child);
    if (child.name === 'URL') url = child;
  }
  if (!url || marks.length < 2) return null;
  return {
    src: state.doc.sliceString(url.from, url.to),
    alt: state.doc.sliceString(marks[0].to, marks[1].from),
  };
}

/** Hides "[" and everything from "](" to the closing ")" of an inline link. */
function concealLinkSyntax(link, conceal) {
  const marks = [];
  for (let child = link.firstChild; child; child = child.nextSibling) {
    if (child.name === 'LinkMark') marks.push(child);
  }
  // Inline links have four marks: [ ] ( ). Reference/autolinks are left as is.
  if (marks.length < 4) return;
  conceal(marks[0].from, marks[0].to);
  conceal(marks[1].from, link.to);
}

const livePreviewPlugin = (resolveImageUrl) =>
  ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = buildDecorations(view, resolveImageUrl);
      }
      update(update) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = buildDecorations(update.view, resolveImageUrl);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

const mono = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";

const livePreviewTheme = EditorView.theme({
  '.cm-lp-h1': { fontSize: '2em', fontWeight: '700', lineHeight: '1.3' },
  '.cm-lp-h2': { fontSize: '1.6em', fontWeight: '700', lineHeight: '1.3' },
  '.cm-lp-h3': { fontSize: '1.3em', fontWeight: '700' },
  '.cm-lp-h4, .cm-lp-h5, .cm-lp-h6': { fontSize: '1.1em', fontWeight: '700' },
  '.cm-lp-strong': { fontWeight: '700' },
  '.cm-lp-em': { fontStyle: 'italic' },
  '.cm-lp-strike': { textDecoration: 'line-through' },
  '.cm-lp-code': {
    fontFamily: mono,
    fontSize: '0.9em',
    background: 'var(--color-code-bg)',
    borderRadius: '3px',
    padding: '0 0.2em',
  },
  '.cm-lp-link': { color: 'var(--color-link)', textDecoration: 'underline' },
  '.cm-lp-quote': {
    borderLeft: '3px solid var(--color-border-strong)',
    paddingLeft: '1em !important',
    color: 'var(--color-muted)',
    fontStyle: 'italic',
  },
  '.cm-lp-code-block': { fontFamily: mono, fontSize: '0.9em', background: 'var(--color-code-bg)' },
  '.cm-lp-bullet': { color: 'var(--color-muted)' },
  '.cm-lp-rule': {
    display: 'inline-block',
    width: '100%',
    verticalAlign: 'middle',
    borderTop: '1px solid var(--color-border-strong)',
  },
  '.cm-lp-syntax': { color: 'var(--color-syntax)' },
  '.cm-lp-image-line': { textAlign: 'center' },
  '.cm-lp-image': {
    display: 'block',
    maxWidth: '100%',
    maxHeight: '70vh',
    margin: '0.5em auto',
    borderRadius: '4px',
  },
  '.cm-lp-image-missing': {
    color: 'var(--color-error)',
    fontSize: '0.85em',
    fontStyle: 'italic',
  },
});

/**
 * @param {object} options
 * @param {(src: string) => string} options.resolveImageUrl Maps an image
 *   source as written in the document to a URL the browser can load.
 */
export function livePreview({ resolveImageUrl }) {
  return [livePreviewPlugin(resolveImageUrl), livePreviewTheme];
}

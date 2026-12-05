// Keyboard-driven (vim-like) file browser shown in a modal <dialog>.
//
//   j/k move · gg/G first/last · l/Enter open file or expand folder
//   h collapse folder or go to parent · a new file · r reload · q/Esc close

const MARKDOWN_EXTENSION = /\.(md|markdown)$/i;

const parentOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** Builds a nested tree: { dirs: Map<name, node>, files: string[] (paths) }. */
function buildTree(paths) {
  const root = { dirs: new Map(), files: [] };
  for (const filePath of paths) {
    const parts = filePath.split('/');
    parts.pop();
    let node = root;
    for (const part of parts) {
      if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    node.files.push(filePath);
  }
  return root;
}

/** Normalizes a typed name into a Markdown path, or returns null if invalid. */
function toMarkdownPath(input) {
  const cleaned = input.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.endsWith('/')) return null;
  return MARKDOWN_EXTENSION.test(cleaned) ? cleaned : `${cleaned}.md`;
}

export class FileBrowser {
  /**
   * @param {HTMLDialogElement} dialog
   * @param {object} options
   * @param {() => Promise<string[]>} options.list Returns all file paths.
   * @param {(path: string) => void} options.onOpen
   * @param {(path: string) => Promise<void>} options.onCreate Rejects with an Error to show.
   */
  constructor(dialog, { list, onOpen, onCreate }) {
    this.dialog = dialog;
    this.list = list;
    this.onOpen = onOpen;
    this.onCreate = onCreate;

    this.listElement = dialog.querySelector('.file-list');
    this.form = dialog.querySelector('.file-create');
    this.input = dialog.querySelector('.file-create input');
    this.message = dialog.querySelector('.file-message');

    this.tree = buildTree([]);
    this.expanded = new Set();
    this.items = [];
    this.selected = 0;
    this.pendingG = false;

    dialog.addEventListener('keydown', (event) => this.handleKey(event));
    dialog.addEventListener('cancel', (event) => {
      // Esc while typing a new name only closes the input, not the dialog.
      if (!this.form.hidden) {
        event.preventDefault();
        this.hideCreate();
      }
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close(); // Backdrop click.
    });
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submitCreate();
    });
  }

  /** Opens the dialog with `currentPath` selected and its folders expanded. */
  async show(currentPath = null) {
    if (currentPath) {
      for (let dir = parentOf(currentPath); dir; dir = parentOf(dir)) this.expanded.add(dir);
    }
    await this.reload(currentPath);
    this.hideCreate();
    if (!this.dialog.open) this.dialog.showModal();
    this.listElement.focus();
  }

  close() {
    this.dialog.close();
  }

  async reload(selectPath = this.items[this.selected]?.path) {
    this.showMessage('');
    try {
      this.tree = buildTree(await this.list());
    } catch (error) {
      this.showMessage(`Não foi possível listar /docs: ${error.message}`, true);
    }
    this.render(selectPath);
  }

  /** Flattens the tree into the visible rows (children of expanded folders only). */
  flatten() {
    const items = [];
    const byName = (a, b) => a.localeCompare(b);
    const walk = (node, prefix, depth) => {
      for (const name of [...node.dirs.keys()].sort(byName)) {
        const path = prefix ? `${prefix}/${name}` : name;
        const expanded = this.expanded.has(path);
        items.push({ type: 'dir', path, name, depth, expanded });
        if (expanded) walk(node.dirs.get(name), path, depth + 1);
      }
      for (const path of [...node.files].sort(byName)) {
        items.push({ type: 'file', path, name: path.slice(path.lastIndexOf('/') + 1), depth });
      }
    };
    walk(this.tree, '', 0);
    return items;
  }

  render(selectPath) {
    this.items = this.flatten();
    const index = this.items.findIndex((item) => item.path === selectPath);
    if (index >= 0) this.selected = index;
    this.selected = Math.min(Math.max(this.selected, 0), Math.max(this.items.length - 1, 0));

    if (this.items.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = 'Nenhum arquivo .md. Pressione "a" para criar um.';
      this.listElement.replaceChildren(empty);
      return;
    }

    this.listElement.replaceChildren(
      ...this.items.map((item, i) => {
        const row = document.createElement('li');
        row.className = `file-row file-row-${item.type}`;
        row.style.paddingLeft = `${0.75 + item.depth * 1.25}rem`;
        row.textContent =
          item.type === 'dir' ? `${item.expanded ? '▾' : '▸'} ${item.name}/` : item.name;
        row.setAttribute('role', 'option');
        if (i === this.selected) row.setAttribute('aria-selected', 'true');
        row.addEventListener('click', () => {
          this.selected = i;
          this.activate();
        });
        return row;
      }),
    );
    this.listElement.children[this.selected]?.scrollIntoView({ block: 'nearest' });
  }

  select(index) {
    this.selected = index;
    this.render();
  }

  /** Enter / l / click: open a file, or expand (then step into) a folder. */
  activate() {
    const item = this.items[this.selected];
    if (!item) return;
    if (item.type === 'file') {
      this.close();
      this.onOpen(item.path);
    } else if (!item.expanded) {
      this.expanded.add(item.path);
      this.render(item.path);
    } else if (this.items[this.selected + 1]?.depth > item.depth) {
      this.select(this.selected + 1);
    }
  }

  /** h: collapse an expanded folder, otherwise jump to the parent folder. */
  collapseOrParent() {
    const item = this.items[this.selected];
    if (!item) return;
    if (item.type === 'dir' && item.expanded) {
      this.expanded.delete(item.path);
      this.render(item.path);
      return;
    }
    const parent = parentOf(item.path);
    if (parent) this.render(parent);
  }

  handleKey(event) {
    if (!this.form.hidden || event.ctrlKey || event.metaKey || event.altKey) return;

    const key = event.key;
    const last = this.items.length - 1;
    const wasPendingG = this.pendingG;
    this.pendingG = false;

    const actions = {
      j: () => this.select(Math.min(this.selected + 1, last)),
      ArrowDown: () => this.select(Math.min(this.selected + 1, last)),
      k: () => this.select(Math.max(this.selected - 1, 0)),
      ArrowUp: () => this.select(Math.max(this.selected - 1, 0)),
      G: () => this.select(last),
      g: () => (wasPendingG ? this.select(0) : (this.pendingG = true)),
      l: () => this.activate(),
      ArrowRight: () => this.activate(),
      Enter: () => this.activate(),
      h: () => this.collapseOrParent(),
      ArrowLeft: () => this.collapseOrParent(),
      a: () => this.showCreate(),
      r: () => this.reload(),
      q: () => this.close(),
    };

    if (key in actions) {
      event.preventDefault();
      actions[key]();
    }
  }

  showCreate() {
    const item = this.items[this.selected];
    const folder = !item ? '' : item.type === 'dir' ? item.path : parentOf(item.path);
    this.showMessage('');
    this.form.hidden = false;
    this.input.value = folder ? `${folder}/` : '';
    this.input.focus();
    this.input.setSelectionRange(this.input.value.length, this.input.value.length);
  }

  hideCreate() {
    this.form.hidden = true;
    this.listElement.focus();
  }

  async submitCreate() {
    const path = toMarkdownPath(this.input.value);
    if (!path) {
      this.showMessage('Informe um nome de arquivo.', true);
      return;
    }
    try {
      await this.onCreate(path);
      this.form.hidden = true;
      this.close();
    } catch (error) {
      this.showMessage(error.message, true);
      this.input.focus();
    }
  }

  showMessage(text, isError = false) {
    this.message.textContent = text;
    this.message.hidden = !text;
    this.message.dataset.kind = isError ? 'error' : 'info';
  }
}

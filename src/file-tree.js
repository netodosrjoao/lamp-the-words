// Renders a list of slash-separated file paths as a nested folder tree.

function buildTree(paths) {
  const root = { folders: new Map(), files: [] };
  for (const filePath of paths) {
    const parts = filePath.split('/');
    const name = parts.pop();
    let node = root;
    for (const part of parts) {
      if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), files: [] });
      node = node.folders.get(part);
    }
    node.files.push({ name, path: filePath });
  }
  return root;
}

function renderNode(node, activePath, onSelect) {
  const list = document.createElement('ul');
  const byName = (a, b) => a.localeCompare(b);

  for (const name of [...node.folders.keys()].sort(byName)) {
    const item = document.createElement('li');
    const details = document.createElement('details');
    details.open = true;
    const summary = document.createElement('summary');
    summary.textContent = `${name}/`;
    details.append(summary, renderNode(node.folders.get(name), activePath, onSelect));
    item.append(details);
    list.append(item);
  }

  for (const file of node.files.sort((a, b) => byName(a.name, b.name))) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'file-entry';
    button.textContent = file.name;
    button.title = file.path;
    if (file.path === activePath) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => onSelect(file.path));
    item.append(button);
    list.append(item);
  }

  return list;
}

/**
 * @param {HTMLElement} container
 * @param {string[]} paths
 * @param {string | null} activePath
 * @param {(path: string) => void} onSelect
 */
export function renderFileTree(container, paths, activePath, onSelect) {
  if (paths.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'Nenhum arquivo .md encontrado.';
    container.replaceChildren(empty);
    return;
  }
  container.replaceChildren(renderNode(buildTree(paths), activePath, onSelect));
}

/** Highlights the entry for `activePath` without re-rendering (keeps folders' open state). */
export function markActive(container, activePath) {
  for (const button of container.querySelectorAll('.file-entry')) {
    if (button.title === activePath) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}

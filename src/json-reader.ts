import { createJsonMap, type JsonNode } from './json-map';
import { readYaml } from './yaml-reader';
import { analyzeYaml } from './yaml-architecture';
import { architectureView } from './architecture-view';

export interface JsonSource {
  text: string;
  format?: 'json' | 'yaml';
  error: { line: number; column: number } | null;
}

export interface JsonPreferences {
  mode: 'auto' | 'architecture' | 'map' | 'tree' | 'source';
  query: string;
}

const MAX_TREE_NODES = 10_000;
const MAX_TREE_DEPTH = 100;
const MAX_HIGHLIGHT_LENGTH = 160_000;

// Tokenize strings as individual values so numeric lexemes and duplicate keys
// are preserved. Rust validates the complete JSON before building this tree.
const tokenPattern = /"(?:[^"\\]|\\[\s\S])*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null|[{}\[\],:]/gi;

function parseTree(text: string): JsonNode {
  const tokens = text.matchAll(tokenPattern);
  let next = tokens.next();
  let count = 0;
  function take() {
    if (next.done) throw new Error('Unexpected end of JSON');
    const token = next.value[0];
    next = tokens.next();
    return token;
  }
  function parse(label: string | null, depth: number): JsonNode {
    if (++count > MAX_TREE_NODES || depth > MAX_TREE_DEPTH) throw new Error('Tree limit');
    const token = take();
    if (token !== '{' && token !== '[') return { label, token };

    const children: JsonNode[] = [];
    const closing = token === '{' ? '}' : ']';
    while (!next.done && next.value[0] !== closing) {
      let key: string;
      if (token === '{') {
        key = JSON.parse(take()) as string;
        take(); // colon
      } else key = String(children.length);
      children.push(parse(key, depth + 1));
      if (!next.done && next.value[0] === ',') take();
    }
    take(); // closing delimiter
    return { label, token, children };
  }
  return parse(null, 0);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function tokenClass(token: string) {
  if (token.startsWith('"')) return 'json-string';
  if (/^[\d-]/.test(token)) return 'json-number';
  if (token === 'true' || token === 'false' || token === 'null') return 'json-literal';
  return 'json-punctuation';
}

function sourceView(text: string, format: string) {
  const pre = element('pre', 'json-source');
  pre.tabIndex = 0;
  pre.setAttribute('aria-label', `Texto original ${format}`);
  const code = element('code');
  if (format === 'YAML' || text.length > MAX_HIGHLIGHT_LENGTH) code.textContent = text;
  else {
    let offset = 0;
    for (const match of text.matchAll(tokenPattern)) {
      const token = match[0];
      code.append(text.slice(offset, match.index));
      code.append(element('span', tokenClass(token), token));
      offset = match.index + token.length;
    }
    code.append(text.slice(offset));
  }
  pre.append(code);
  return pre;
}

function matches(node: JsonNode, query: string, found: Set<JsonNode>): number {
  const self = node.label?.toLowerCase().includes(query) ||
    (!node.children && node.token.toLowerCase().includes(query));
  const total = (self ? 1 : 0) + (node.children?.reduce((sum, child) => sum + matches(child, query, found), 0) ?? 0);
  if (total) found.add(node);
  return total;
}

function treeView(node: JsonNode, root: boolean, found?: Set<JsonNode>): HTMLElement {
  const line = element(node.children ? 'summary' : 'div', 'json-line');
  if (node.label !== null) line.append(element('span', 'json-key', node.label), ': ');
  if (!node.children) {
    line.append(element('span', tokenClass(node.token), node.token));
    return line;
  }

  const details = element('details', 'json-group');
  const children = node.children;
  const count = children.length;
  const braces = node.token === '{' ? ['{', '}'] : ['[', ']'];
  line.append(element('span', 'json-punctuation', braces.join(count ? '…' : '')));
  if (count) line.append(element('span', 'json-count', count === 1 ? '1 elemento' : `${count} elementos`));
  details.append(line);
  if (!count) return details;

  function populate() {
    if (details.childElementCount > 1) return;
    const branch = element('div', 'json-branch');
    for (const child of children) {
      if (!found || found.has(child)) branch.append(treeView(child, false, found));
    }
    details.append(branch);
  }
  details.open = root || !!found;
  if (details.open) populate();
  else details.addEventListener('toggle', () => { if (details.open) populate(); });
  return details;
}

export function renderJson(article: HTMLElement, data: JsonSource, preferences: JsonPreferences, filename: string) {
  let tree: JsonNode | undefined;
  let error = data.error;
  const format = data.format === 'yaml' ? 'YAML' : 'JSON';
  try {
    if (format === 'YAML') {
      const result = readYaml(data.text, MAX_TREE_NODES, MAX_TREE_DEPTH);
      tree = result.tree;
      error = result.error ?? null;
    } else if (!error) tree = parseTree(data.text);
  } catch {
    // Deep or large JSON remains readable as original text.
  }

  const controls = element('div', 'json-toolbar');
  const modes = element('div', 'json-modes');
  const architecture = format === 'YAML' && tree ? analyzeYaml(tree, filename) : undefined;
  const architectureButton = element('button', undefined, 'Arquitectura');
  if (architecture) modes.append(architectureButton);
  const mapButton = element('button', undefined, 'Mapa');
  const treeButton = element('button', undefined, 'Árbol');
  const sourceButton = element('button', undefined, 'Texto');
  treeButton.disabled = !tree;
  mapButton.disabled = !tree;
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', `Vista ${format}`);
  modes.append(mapButton, treeButton, sourceButton);

  const filter = element('input', 'json-search');
  filter.type = 'search';
  filter.placeholder = 'Buscar clave o valor';
  filter.setAttribute('aria-label', 'Buscar clave o valor');
  filter.value = preferences.query;
  const count = element('span', 'json-results');
  count.setAttribute('role', 'status');
  controls.append(modes, filter, count);
  article.append(controls);

  if (!tree) {
    const message = error
      ? `${format} no válido · línea ${error.line}, columna ${error.column}. Se muestra el texto original.`
      : 'Este archivo supera el límite de la vista estructurada. Se muestra el texto original.';
    article.append(element('p', 'json-notice', message));
  }

  const body = element('div', 'json-body');
  article.append(body);
  let source: HTMLElement | undefined;
  const map = tree ? createJsonMap(tree, format) : undefined;
  let diagram: HTMLElement | undefined;
  function showLine(line: number) {
    preferences.mode = 'source';
    paint();
    const code = source?.querySelector('code');
    if (!code) return;
    const lines = data.text.split('\n');
    const target = lines[line - 1];
    if (target === undefined) return;
    const mark = element('mark', 'source-line', target || ' ');
    code.replaceChildren(
      line > 1 ? lines.slice(0, line - 1).join('\n') + '\n' : '',
      mark,
      line < lines.length ? '\n' + lines.slice(line).join('\n') : '',
    );
    mark.scrollIntoView({ block: 'center' });
    source?.focus({ preventScroll: true });
  }

  function paint() {
    const automatic = architecture ? 'architecture' : format === 'YAML' ? 'tree' : 'map';
    const mode = tree
      ? (preferences.mode === 'auto' || (preferences.mode === 'architecture' && !architecture) ? automatic : preferences.mode)
      : 'source';
    const browsing = mode === 'tree' || mode === 'map';
    architectureButton.setAttribute('aria-pressed', String(mode === 'architecture'));
    mapButton.setAttribute('aria-pressed', String(mode === 'map'));
    treeButton.setAttribute('aria-pressed', String(mode === 'tree'));
    sourceButton.setAttribute('aria-pressed', String(mode === 'source'));
    filter.hidden = !browsing;
    count.hidden = !browsing;
    if (mode === 'architecture' && architecture) {
      diagram ??= architectureView(architecture, showLine);
      body.replaceChildren(diagram);
      return;
    }
    if (!browsing || !tree) {
      source ??= sourceView(data.text, format);
      body.replaceChildren(source);
      return;
    }
    const query = filter.value.trim().toLowerCase();
    const found = query ? new Set<JsonNode>() : undefined;
    if (found) {
      const total = matches(tree, query, found);
      count.textContent = total === 1 ? '1 coincidencia' : `${total} coincidencias`;
      if (!total) {
        body.replaceChildren(element('p', 'json-no-results', 'Sin coincidencias'));
        return;
      }
    } else count.textContent = '';

    if (mode === 'map' && map) {
      if (map.node.parentElement !== body) body.replaceChildren(map.node);
      map.show(found);
    } else body.replaceChildren(treeView(tree, true, found));
  }

  architectureButton.addEventListener('click', () => { preferences.mode = 'architecture'; paint(); });
  mapButton.addEventListener('click', () => { preferences.mode = 'map'; paint(); });
  treeButton.addEventListener('click', () => { preferences.mode = 'tree'; paint(); });
  sourceButton.addEventListener('click', () => { preferences.mode = 'source'; paint(); });
  let timer = 0;
  filter.addEventListener('input', () => {
    preferences.query = filter.value;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { if (body.isConnected) paint(); }, 100);
  });
  paint();
}

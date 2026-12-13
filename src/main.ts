import { initAssociationSettings } from './association-settings';
import '@fontsource-variable/instrument-sans';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import book from './icons/book-open.svg?raw';
import folder from './icons/folder-open.svg?raw';
import outlineIcon from './icons/list.svg?raw';
import backIcon from './icons/arrow-left.svg?raw';
import minus from './icons/minus.svg?raw';
import plus from './icons/plus.svg?raw';
import sun from './icons/sun.svg?raw';
import file from './icons/file-text.svg?raw';
import close from './icons/x.svg?raw';
import { sample } from './sample';
import { renderJson, type JsonPreferences, type JsonSource } from './json-reader';
import './style.css';

interface ReaderDocument {
  session: number;
  revision: number;
  title: string;
  html: string;
  json?: JsonSource | null;
  canGoBack: boolean;
  anchor?: string | null;
}
interface Snapshot {
  generation?: number;
  document: ReaderDocument | null;
  error: string | null;
}

const icons: Record<string, string> = { book, folder, outline: outlineIcon, back: backIcon, minus, plus, sun, file, close };
for (const element of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  element.innerHTML = icons[element.dataset.icon ?? ''] ?? '';
  element.firstElementChild?.setAttribute('aria-hidden', 'true');
}

function get<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Falta el elemento ${id}`);
  return element as T;
}

const reader = get('reader');
const article = get('document');
const sheet = get('sheet');
const outline = get('outline');
const sections = get('sections');
const notice = get('notice');
const outlineButton = get<HTMLButtonElement>('outline-toggle');
const appearance = get<HTMLSelectElement>('appearance');
const back = get<HTMLButtonElement>('back');
const reload = get<HTMLButtonElement>('reload');
const zoomOut = get<HTMLButtonElement>('zoom-out');
const zoomIn = get<HTMLButtonElement>('zoom-in');
const zoomReset = get<HTMLButtonElement>('zoom-reset');
const narrow = window.matchMedia('(max-width: 900px)');
const native = isTauri();
let current: ReaderDocument | null = null;
let jsonPreferences: JsonPreferences = { mode: 'auto', query: '' };
let outlineOpen = false;
let headings: HTMLElement[] = [];
let outlineLinks: HTMLAnchorElement[] = [];
let zoom = 100;
let syncSequence = 0;
let lastGeneration = 0;
let currentOutlineIndex = -1;
const positions = new Map<number, number>();
let paintQueued = false;

function showNotice(message: string | null) {
  get('message').textContent = message ?? '';
  notice.hidden = !message;
  reload.hidden = !current;
}

async function run<T>(command: string, payload?: Record<string, unknown>): Promise<T | undefined> {
  try {
    return await invoke<T>(command, payload);
  } catch (error) {
    const message = typeof error === 'string' ? error : 'No se pudo completar la acción.';
    showNotice(message);
  }
}

function focusHeading(heading: HTMLElement, moveFocus: boolean) {
  heading.scrollIntoView({ block: 'start' });
  if (moveFocus) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  scheduleProgress();
}

function jump(anchor: string, moveFocus = true) {
  const target = headings.find((heading) => heading.id === anchor);
  if (target) focusHeading(target, moveFocus);
  else showNotice('No se encontró esa sección del documento.');
}

function updateOutline() {
  outlineButton.disabled = !headings.length;
  outline.hidden = !outlineOpen || !headings.length;
  outlineButton.setAttribute('aria-expanded', String(!outline.hidden));
}

function buildOutline() {
  headings = Array.from(article.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]'));
  sections.replaceChildren();
  currentOutlineIndex = -1;
  const firstLevel = Math.min(...headings.map((heading) => Number(heading.tagName[1])));
  outlineLinks = headings.map((heading) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    item.dataset.depth = String(Math.min(3, Number(heading.tagName[1]) - firstLevel));
    link.href = '#' + encodeURIComponent(heading.id);
    link.textContent = heading.textContent || 'Sección sin título';
    link.addEventListener('click', (event) => {
      event.preventDefault();
      if (narrow.matches) {
        outlineOpen = false;
        updateOutline();
      }
      focusHeading(heading, true);
    });
    item.append(link);
    sections.append(item);
    return link;
  });
  updateOutline();
}

const allowedTags = new Set('H1 H2 H3 H4 H5 H6 P EM STRONG DEL S UL OL LI BLOCKQUOTE PRE CODE HR BR TABLE THEAD TBODY TR TH TD A IMG INPUT SPAN SUP DL DT DD'.split(' '));
const rasterData = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i;
const anchorId = /^[\p{L}\p{N}\p{M}_.:~-]+$/u;

// Only Rust generates native markup. The inert template adds a second boundary before any node enters the live DOM.
function replaceDocument(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const node of template.content.querySelectorAll('*')) {
    if (!allowedTags.has(node.tagName)) {
      node.replaceWith(document.createTextNode(node.textContent ?? ''));
      continue;
    }
    for (const attr of Array.from(node.attributes)) {
      const { name, value } = attr;
      const keep =
        (name === 'id' && /^H[1-6]$/.test(node.tagName) && anchorId.test(value)) ||
        (name === 'href' && node.tagName === 'A' && value.startsWith('#') && anchorId.test(value.slice(1))) ||
        (name === 'src' && node.tagName === 'IMG' && rasterData.test(value)) ||
        (name === 'alt' && node.tagName === 'IMG') ||
        (name === 'title' && (['A', 'IMG'].includes(node.tagName) ||
          (node.tagName === 'SPAN' && node.getAttribute('class') === 'image-remote'))) ||
        (name === 'style' && ['TH', 'TD'].includes(node.tagName) && /^text-align: (?:left|center|right);?$/.test(value)) ||
        (name === 'start' && node.tagName === 'OL' && /^\d+$/.test(value)) ||
        (name === 'class' && /^((language|syntax|tok|token)-[a-z0-9_-]+|task-list-item|image-remote)$/.test(value)) ||
        (node.tagName === 'INPUT' && ((name === 'type' && value === 'checkbox') || name === 'checked'));
      if (name === 'style' && keep && node instanceof HTMLElement) {
        node.dataset.align = value.split(':')[1]?.trim().replace(/;$/, '');
      }
      if (!keep || name === 'style') node.removeAttribute(name);
    }
    if (node instanceof HTMLInputElement) {
      node.type = 'checkbox';
      node.disabled = true;
    }
    if (node instanceof HTMLImageElement && !node.hasAttribute('src')) {
      const fallback = document.createElement('span');
      fallback.className = 'image-fallback';
      fallback.textContent = node.alt || 'Imagen no disponible';
      node.replaceWith(fallback);
    }
    if (node.tagName === 'TABLE' || node.tagName === 'PRE') {
      const scroller = document.createElement('div');
      scroller.className = 'wide-content';
      scroller.tabIndex = 0;
      scroller.setAttribute('role', 'region');
      scroller.setAttribute('aria-label', node.tagName === 'TABLE' ? 'Tabla desplazable' : 'Código desplazable');
      node.before(scroller);
      scroller.append(node);
    }
  }
  article.replaceChildren(template.content);
}

function render(snapshot: Snapshot) {
  const next = snapshot.document;
  const same = next?.session === current?.session;
  const previousScroll = reader.scrollTop;
  const previousHeading = same ? activeHeading() : undefined;
  const offset = previousHeading ? previousHeading.getBoundingClientRect().top - reader.getBoundingClientRect().top : null;
  const previousFocus = document.activeElement as HTMLElement | null;
  const outlineFocus = previousFocus ? outlineLinks.indexOf(previousFocus as HTMLAnchorElement) : -1;
  const focusId = previousFocus && article.contains(previousFocus)
    ? previousFocus.id || previousFocus.getAttribute('href')
    : null;
  const changed = !same || next?.revision !== current?.revision;
  if (!same && current && next?.canGoBack) {
    positions.set(current.session, previousScroll);
    if (positions.size > 40) {
      const oldest = positions.keys().next().value;
      if (oldest !== undefined) positions.delete(oldest);
    }
  }
  current = next;
  get('welcome').hidden = !!next;
  sheet.hidden = !next;
  get('position').hidden = !next;
  const filename = get('filename');
  filename.textContent = next?.title ?? '';
  filename.title = next?.title ?? '';
  back.hidden = !next?.canGoBack;
  showNotice(snapshot.error);
  updateZoomButtons();
  if (!changed) return;

  article.classList.toggle('json-document', !!next?.json);
  if (!same) jsonPreferences = { mode: 'auto', query: '' };
  if (next?.json) {
    article.replaceChildren();
    renderJson(article, next.json, jsonPreferences, next.title);
  } else replaceDocument(next?.html ?? '');
  if (next && !article.hasChildNodes()) {
    const empty = document.createElement('p');
    empty.textContent = 'Este documento está vacío.';
    article.append(empty);
  }
  buildOutline();
  if (!same) {
    const saved = next && positions.get(next.session);
    if (next && typeof saved === 'number') {
      reader.scrollTop = saved;
      positions.delete(next.session);
    } else if (next?.anchor) jump(next.anchor, false);
    else reader.scrollTop = 0;
  }
  else if (previousHeading && offset !== null) {
    const replacement = headings.find((heading) => heading.id === previousHeading.id);
    reader.scrollTop = replacement
      ? previousScroll + replacement.getBoundingClientRect().top - reader.getBoundingClientRect().top - offset
      : previousScroll;
  } else reader.scrollTop = previousScroll;
  if (same && focusId) {
    const target = headings.find((heading) => heading.id === focusId) ??
      Array.from(article.querySelectorAll('a')).find((link) => link.getAttribute('href') === focusId);
    if (target) {
      target.tabIndex = 0;
      target.focus({ preventScroll: true });
    } else reader.focus({ preventScroll: true });
  } else if (same && outlineFocus >= 0) {
    (outlineLinks[outlineFocus] ?? outlineButton).focus({ preventScroll: true });
  }
  scheduleProgress();
}

function activeHeading() {
  const threshold = reader.getBoundingClientRect().top + 110;
  let low = 0;
  let high = headings.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (headings[middle]!.getBoundingClientRect().top <= threshold) low = middle + 1;
    else high = middle;
  }
  return headings[Math.max(0, low - 1)];
}

function scheduleProgress() {
  if (paintQueued) return;
  paintQueued = true;
  requestAnimationFrame(() => {
    paintQueued = false;
    const distance = reader.scrollHeight - reader.clientHeight;
    const value = distance > 0 ? Math.min(100, Math.max(0, Math.round(reader.scrollTop * 100 / distance))) : 100;
    get<HTMLProgressElement>('progress').value = value;
    get('progress-text').textContent = `${value} %`;
    const heading = activeHeading();
    const index = heading ? headings.indexOf(heading) : -1;
    if (index !== currentOutlineIndex) {
      outlineLinks[currentOutlineIndex]?.removeAttribute('aria-current');
      outlineLinks[index]?.setAttribute('aria-current', 'location');
      currentOutlineIndex = index;
    }
  });
}

function openFile() {
  if (native) void run('choose_file');
  else showNotice('La apertura de archivos está disponible en la aplicación de escritorio.');
}

async function sync() {
  const sequence = ++syncSequence;
  const snapshot = await run<Snapshot>('snapshot');
  if (snapshot && sequence === syncSequence && (snapshot.generation ?? 0) >= lastGeneration) {
    lastGeneration = snapshot.generation ?? 0;
    render(snapshot);
  }
}

function changeZoom(value: number) {
  zoom = Math.max(75, Math.min(200, value));
  article.style.setProperty('--reading-scale', String(zoom / 100));
  zoomReset.textContent = `${zoom} %`;
  updateZoomButtons();
  scheduleProgress();
}

function updateZoomButtons() {
  zoomOut.disabled = !current || zoom <= 75;
  zoomIn.disabled = !current || zoom >= 200;
  zoomReset.disabled = !current;
}

get('open').addEventListener('click', openFile);
get('welcome-open').addEventListener('click', openFile);
get('dismiss').addEventListener('click', () => showNotice(null));
reload.addEventListener('click', () => {
  if (native && current) void run('reload', { session: current.session, revision: current.revision });
});
back.addEventListener('click', () => {
  if (native && current) void run('go_back', { session: current.session, revision: current.revision });
});
outlineButton.addEventListener('click', () => {
  outlineOpen = !outlineOpen;
  updateOutline();
  if (outlineOpen && narrow.matches) outlineLinks[0]?.focus();
});
appearance.addEventListener('change', () => {
  document.documentElement.dataset.theme = appearance.value;
  try { localStorage.setItem('reader-theme', appearance.value); } catch { /* session preference */ }
});
try {
  const saved = localStorage.getItem('reader-theme');
  if (saved === 'light' || saved === 'dark') {
    appearance.value = saved;
    document.documentElement.dataset.theme = saved;
  }
} catch { /* system preference */ }
zoomOut.addEventListener('click', () => changeZoom(zoom - 10));
zoomIn.addEventListener('click', () => changeZoom(zoom + 10));
zoomReset.addEventListener('click', () => changeZoom(100));
reader.addEventListener('scroll', scheduleProgress, { passive: true });
new ResizeObserver(scheduleProgress).observe(article);
new ResizeObserver(scheduleProgress).observe(reader);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && narrow.matches && !outline.hidden) {
    outlineOpen = false;
    updateOutline();
    outlineButton.focus();
  }
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
  if (event.key.toLowerCase() === 'o') {
    event.preventDefault();
    openFile();
  } else if (current && ['=', '+', '-', '0'].includes(event.key)) {
    event.preventDefault();
    changeZoom(event.key === '0' ? 100 : zoom + (event.key === '-' ? -10 : 10));
  }
});

article.addEventListener('click', async (event) => {
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  const href = link?.getAttribute('href');
  if (!href || !current) return;
  event.preventDefault();
  const indexed = /^#link-(\d+)$/.exec(href);
  if (native && indexed) {
    const target = await run<string | null>('navigate', {
      session: current.session, revision: current.revision, index: Number(indexed[1]),
    });
    if (target) jump(target);
  } else if (href.startsWith('#')) jump(href.slice(1));
});

if (native) {
  initAssociationSettings();
  void listen('reader-state', () => void sync()).then(sync).catch(() => void sync());
} else {
  render({ document: { session: 1, revision: 1, title: 'Guía de lectura.md', html: sample, canGoBack: false }, error: null });
}

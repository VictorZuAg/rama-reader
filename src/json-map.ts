export interface JsonNode {
  label: string | null;
  token: string;
  line?: number;
  value?: string;
  children?: JsonNode[];
}

interface Card {
  node: JsonNode;
  path: string;
  x: number;
  y: number;
  parent?: Card;
  more?: number;
}

const WIDTH = 214;
const HEIGHT = 57;
const STEP_X = 276;
const STEP_Y = 75;
const MARGIN = 24;
const BRANCH_BATCH = 24;
const MAX_CARDS = 260;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string) {
  const item = document.createElement(tag);
  item.className = css;
  if (text !== undefined) item.textContent = text;
  return item;
}

function pathFor(parent: Card, child: JsonNode) {
  return parent.path + (parent.node.token === '[' ? `[${child.label}]` : `[${JSON.stringify(child.label)}]`);
}

export function createJsonMap(root: JsonNode, format: string) {
  const host = el('div', 'json-map');
  const toolbar = el('div', 'map-tools');
  const selectedPath = el('input', 'map-path');
  selectedPath.readOnly = true;
  selectedPath.setAttribute('aria-label', `Ruta ${format} seleccionada`);
  selectedPath.value = '$';
  selectedPath.addEventListener('focus', () => selectedPath.select());
  const out = el('button', 'map-control', '−');
  out.setAttribute('aria-label', 'Alejar mapa');
  const plus = el('button', 'map-control', '+');
  plus.setAttribute('aria-label', 'Acercar mapa');
  const fit = el('button', 'map-control', 'Ajustar');
  const level = el('output', 'map-level', '100 %');
  level.setAttribute('aria-label', 'Escala del mapa');
  toolbar.append(selectedPath, out, level, plus, fit);
  const viewport = el('div', 'map-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', `Mapa ${format} desplazable`);
  const extent = el('div', 'map-extent');
  const plane = el('div', 'map-plane');
  extent.append(plane);
  viewport.append(extent);
  const status = el('div', 'map-status');
  status.setAttribute('role', 'status');
  host.append(toolbar, viewport, status);

  const expanded = new Set([root]);
  const pageSizes = new Map<JsonNode, number>();
  let selected = root;
  let found: ReadonlySet<JsonNode> | undefined;
  let zoom = 1;
  let width = 0;
  let height = 0;

  function layout() {
    const cards: Card[] = [];
    let row = 0;
    let clipped = false;
    function visit(node: JsonNode, depth: number, parent?: Card) {
      if (cards.length >= MAX_CARDS) { clipped = true; return null; }
      const card: Card = {
        node, parent, path: parent ? pathFor(parent, node) : '$',
        x: MARGIN + depth * STEP_X, y: 0,
      };
      cards.push(card);
      const children = (found ? node.children?.filter(child => found?.has(child)) : node.children) ?? [];
      const batch = pageSizes.get(node) ?? BRANCH_BATCH;
      const placed: Card[] = [];
      if (expanded.has(node) || found) {
        for (const child of children.slice(0, batch)) {
          const descendant = visit(child, depth + 1, card);
          if (descendant) placed.push(descendant);
          else break;
        }
        if (children.length > batch && cards.length < MAX_CARDS) {
          const more: Card = {
            node, parent: card, path: card.path, more: children.length - batch,
            x: card.x + STEP_X, y: MARGIN + row++ * STEP_Y,
          };
          cards.push(more);
          placed.push(more);
        }
      }
      const first = placed[0];
      const last = placed.at(-1);
      card.y = first && last ? first.y + Math.min((last.y - first.y) / 2, STEP_Y * 2) : MARGIN + row++ * STEP_Y;
      return card;
    }
    visit(root, 0);
    return { cards, clipped };
  }

  function applyScale(value: number) {
    zoom = Math.min(2, Math.max(.25, value));
    plane.style.transform = `scale(${zoom})`;
    extent.style.width = `${Math.ceil(width * zoom)}px`;
    extent.style.height = `${Math.ceil(height * zoom)}px`;
    level.textContent = `${Math.round(zoom * 100)} %`;
    out.disabled = zoom <= .25;
    plus.disabled = zoom >= 2;
  }

  function scaleAround(value: number, x: number, y: number) {
    const atX = (viewport.scrollLeft + x) / zoom;
    const atY = (viewport.scrollTop + y) / zoom;
    applyScale(value);
    viewport.scrollLeft = atX * zoom - x;
    viewport.scrollTop = atY * zoom - y;
  }

  function line(x: number, y: number, w: number, h: number) {
    const wire = el('i', 'map-wire');
    wire.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
    wire.setAttribute('aria-hidden', 'true');
    return wire;
  }

  function paint(focus?: JsonNode) {
    const { cards, clipped } = layout();
    width = Math.max(...cards.map(card => card.x + WIDTH)) + MARGIN;
    height = Math.max(...cards.map(card => card.y + HEIGHT)) + MARGIN;
    const fragment = document.createDocumentFragment();
    let focusTarget: HTMLButtonElement | undefined;
    for (const card of cards) {
      const parent = card.parent;
      if (parent) {
        const x1 = parent.x + WIDTH;
        const y1 = Math.round(parent.y + HEIGHT / 2);
        const y2 = Math.round(card.y + HEIGHT / 2);
        const mid = (x1 + card.x) / 2;
        fragment.append(line(x1, y1, mid - x1, 1),
          line(mid, Math.min(y1, y2), 1, Math.abs(y2 - y1) + 1),
          line(mid, y2, card.x - mid, 1));
      }
    }
    for (const card of cards) {
      const { node, more } = card;
      const button = el('button', 'map-card');
      const key = more ? 'Mostrar más' : node.label ?? 'Raíz';
      const summary = more ? `${more} elementos restantes`
        : node.children ? `${node.token === '[' ? 'Lista' : 'Objeto'} · ${node.children.length}`
          : node.token;
      button.type = 'button';
      button.style.left = `${card.x}px`;
      button.style.top = `${card.y}px`;
      button.style.width = `${WIDTH}px`;
      button.style.height = `${HEIGHT}px`;
      button.title = more ? summary : card.path.slice(0, 240) + ' · ' + summary.slice(0, 300);
      const keyText = el('span', 'map-key', key);
      const valueText = el('span', 'map-value', summary);
      button.append(keyText, valueText);
      if (!more) {
        button.dataset.selected = String(selected === node);
        if (node.children?.length && !found) {
          button.setAttribute('aria-expanded', String(expanded.has(node)));
          keyText.dataset.expand = expanded.has(node) ? '−' : '+';
        }
        if (focus === node) focusTarget = button;
      }
      button.addEventListener('click', () => {
        selected = node;
        selectedPath.value = card.path;
        if (more) pageSizes.set(node, (pageSizes.get(node) ?? BRANCH_BATCH) + BRANCH_BATCH);
        else if (!found && node.children?.length) {
          if (expanded.has(node)) expanded.delete(node);
          else expanded.add(node);
        }
        paint(node);
      });
      fragment.append(button);
    }
    plane.replaceChildren(fragment);
    plane.style.width = `${width}px`;
    plane.style.height = `${height}px`;
    applyScale(zoom);
    status.textContent = clipped
      ? `Mapa limitado a ${MAX_CARDS} nodos visibles. Pliega ramas o usa la búsqueda para ver otras.`
      : '';
    focusTarget?.focus({ preventScroll: true });
  }

  out.addEventListener('click', () => scaleAround(zoom / 1.25, viewport.clientWidth / 2, viewport.clientHeight / 2));
  plus.addEventListener('click', () => scaleAround(zoom * 1.25, viewport.clientWidth / 2, viewport.clientHeight / 2));
  fit.addEventListener('click', () => {
    applyScale(Math.min(1, viewport.clientWidth / width, viewport.clientHeight / height));
    viewport.scrollTo(0, 0);
  });
  viewport.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    scaleAround(zoom * (event.deltaY > 0 ? .9 : 1.1), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });

  let drag: { x: number; y: number; left: number; top: number } | undefined;
  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.pointerType === 'touch'
      || !(event.target instanceof HTMLElement) || event.target.closest('button')) return;
    drag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-dragging');
  });
  viewport.addEventListener('pointermove', (event) => {
    if (!drag) return;
    viewport.scrollLeft = drag.left + drag.x - event.clientX;
    viewport.scrollTop = drag.top + drag.y - event.clientY;
  });
  viewport.addEventListener('lostpointercapture', () => {
    drag = undefined;
    viewport.classList.remove('is-dragging');
  });

  return {
    node: host,
    show(filter?: ReadonlySet<JsonNode>) {
      found = filter;
      paint();
      viewport.scrollTo(0, 0);
    },
  };
}

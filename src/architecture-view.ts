import { architectureIcon } from './architecture-icons';
import type { Architecture, ArchitectureEdge, ArchitectureNode } from './yaml-architecture';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string) {
  const result = document.createElement(tag);
  result.className = css;
  if (text !== undefined) result.textContent = text;
  return result;
}

const SVG = 'http://www.w3.org/2000/svg';
const CARD_WIDTH = 192;
const CARD_HEIGHT = 60;
const COLUMN = 250;
const ROW = 82;
const GAP = 20;

type Point = { x: number; y: number };
type Route = { edge: ArchitectureEdge; side: 'direct' | 'top' | 'bottom'; lane: number };

function wireKind(edge: ArchitectureEdge) {
  if (edge.label === 'Pertenece a la red') return 'network';
  if (edge.label === 'Monta') return 'storage';
  return 'flow';
}

function routesFor(edges: ArchitectureEdge[], points: Map<string, Point>) {
  const occupied = { top: [] as [number, number][][], bottom: [] as [number, number][][] };
  return edges.map(edge => {
    const from = points.get(edge.from)!;
    const to = points.get(edge.to)!;
    const delta = to.x - from.x;
    const side = delta === COLUMN ? 'direct' : delta <= 0 || wireKind(edge) !== 'flow' ? 'bottom' : 'top';
    if (side === 'direct') return { edge, side, lane: 0 } satisfies Route;
    const left = Math.min(from.x, to.x);
    const right = Math.max(from.x, to.x) + CARD_WIDTH;
    const lanes = occupied[side];
    let lane = lanes.findIndex(intervals => intervals.every(([start, end]) => right < start || left > end));
    if (lane < 0) {
      lane = lanes.length;
      lanes.push([]);
    }
    lanes[lane]?.push([left, right]);
    return { edge, side, lane } satisfies Route;
  });
}

function roundedPath(points: Point[]) {
  const first = points[0]!;
  let path = `M${first.x} ${first.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]!, b = points[i]!, c = points[i + 1]!;
    const before = Math.hypot(b.x - a.x, b.y - a.y);
    const after = Math.hypot(c.x - b.x, c.y - b.y);
    const radius = Math.min(9, before / 2, after / 2);
    if (!radius) continue;
    const at = (p: Point, length: number) =>
      `${b.x + (p.x - b.x) * radius / length} ${b.y + (p.y - b.y) * radius / length}`;
    path += ` L${at(a, before)} Q${b.x} ${b.y} ${at(c, after)}`;
  }
  const last = points.at(-1)!;
  return path + ` L${last.x} ${last.y}`;
}

function portsFor(edges: ArchitectureEdge[], points: Map<string, Point>, source: boolean) {
  const groups = new Map<string, ArchitectureEdge[]>();
  const values = new Map<ArchitectureEdge, number>();
  for (const edge of edges) {
    const key = source ? edge.from : edge.to;
    const group = groups.get(key) ?? [];
    group.push(edge);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => {
      const remote = (edge: ArchitectureEdge) => points.get(source ? edge.to : edge.from)!;
      return remote(a).y - remote(b).y || remote(a).x - remote(b).x;
    });
    group.forEach((edge, index) => {
      values.set(edge, CARD_HEIGHT / 2 + (index - (group.length - 1) / 2) * Math.min(11, 38 / Math.max(1, group.length - 1)));
    });
  }
  return values;
}

export function architectureView(model: Architecture, viewLine: (line: number) => void) {
  const host = element('section', 'architecture');
  const header = element('div', 'architecture-header');
  const heading = element('h2', '', model.type);
  const summary = element('span', '', `${model.nodes.length} nodos · ${model.edges.length} conexiones`);
  const fit = element('button', 'architecture-fit', 'Ajustar');
  const actions = element('div', 'architecture-actions');
  actions.append(summary, fit);
  header.append(heading, actions);
  const canvas = element('div', 'architecture-canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'region');
  canvas.setAttribute('aria-label', `Diagrama de ${model.type}`);

  const core = new Set(model.nodes.filter(node => ['Job', 'Servicio'].includes(node.kind)).map(node => node.id));
  const rank = new Map<string, number>();
  const pending = new Map([...core].map(key => [key, new Set<string>()]));
  for (const edge of model.edges) {
    if (core.has(edge.from) && core.has(edge.to)) pending.get(edge.to)?.add(edge.from);
  }
  for (let level = 1; pending.size && level <= 12; level++) {
    const stage = [...pending].filter(([, parents]) => [...parents].every(parent => rank.has(parent)));
    if (!stage.length) break;
    for (const [key] of stage) {
      rank.set(key, level);
      pending.delete(key);
    }
  }
  const last = Math.max(1, ...rank.values()) + 1;
  const columns = new Map<number, number>();
  const points = new Map<string, { x: number; y: number }>();
  for (const node of model.nodes) {
    const column = rank.get(node.id) ?? (core.has(node.id) ? last : ['Evento', 'Puerto'].includes(node.kind) ? 0 : last + (pending.size ? 1 : 0));
    const row = columns.get(column) ?? 0;
    points.set(node.id, { x: GAP + column * COLUMN, y: GAP + row * ROW });
    columns.set(column, row + 1);
  }
  const offset = Math.min(...columns.keys());
  for (const point of points.values()) point.x -= offset * COLUMN;
  const hasBackEdge = model.edges.some(edge => points.get(edge.from)!.x >= points.get(edge.to)!.x);
  const width = GAP * 2 + (Math.max(...columns.keys()) - offset) * COLUMN + CARD_WIDTH + (hasBackEdge ? 30 : 0);
  const routes = routesFor(model.edges, points);
  const topCount = Math.max(0, ...routes.filter(route => route.side === 'top').map(route => route.lane + 1));
  const bottomCount = Math.max(0, ...routes.filter(route => route.side === 'bottom').map(route => route.lane + 1));
  const topInset = topCount * 13;
  for (const point of points.values()) point.y += topInset;
  const bottom = topInset + GAP + (Math.max(1, ...columns.values()) - 1) * ROW + CARD_HEIGHT;
  const height = bottom + GAP + bottomCount * 13;
  const outgoing = portsFor(model.edges, points, true);
  const incoming = portsFor(model.edges, points, false);
  const plane = element('div', 'architecture-plane');
  plane.style.width = `${width}px`;
  plane.style.height = `${height}px`;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('aria-hidden', 'true');
  const defs = document.createElementNS(SVG, 'defs');
  for (const kind of ['flow', 'network', 'storage']) {
    const marker = document.createElementNS(SVG, 'marker');
    marker.id = `architecture-arrow-${kind}`;
    marker.setAttribute('viewBox', '0 0 8 8');
    marker.setAttribute('markerWidth', '6');
    marker.setAttribute('markerHeight', '6');
    marker.setAttribute('refX', '8');
    marker.setAttribute('refY', '4');
    marker.setAttribute('orient', 'auto');
    const arrow = document.createElementNS(SVG, 'path');
    arrow.setAttribute('d', 'M0 0 L8 4 L0 8 Z');
    arrow.setAttribute('class', `architecture-arrow wire-${kind}`);
    marker.append(arrow);
    defs.append(marker);
  }
  svg.append(defs);
  const names = new Map(model.nodes.map(node => [node.id, node.title]));
  const wires = new Map<ArchitectureEdge, SVGPathElement>();
  for (const { edge, side, lane } of routes) {
    const from = points.get(edge.from)!;
    const to = points.get(edge.to)!;
    const forward = to.x > from.x;
    const start = { x: from.x + CARD_WIDTH, y: from.y + outgoing.get(edge)! };
    const end = { x: to.x + (forward ? 0 : CARD_WIDTH), y: to.y + incoming.get(edge)! };
    const kind = wireKind(edge);
    const wire = document.createElementNS(SVG, 'path');
    if (side === 'direct') {
      const mid = (start.x + end.x) / 2;
      wire.setAttribute('d', `M${start.x} ${start.y} C${mid} ${start.y} ${mid} ${end.y} ${end.x} ${end.y}`);
    } else {
      const track = side === 'top' ? topInset + 7 - lane * 13 : bottom + 16 + lane * 13;
      const leave = start.x + 14 + (lane % 4) * 7;
      const enter = end.x + (forward ? -1 : 1) * (15 + (lane % 4) * 7);
      wire.setAttribute('d', roundedPath([start, { x: leave, y: start.y },
        { x: leave, y: track }, { x: enter, y: track }, { x: enter, y: end.y }, end]));
    }
    wire.setAttribute('class', `architecture-wire wire-${kind}`);
    wire.setAttribute('marker-end', `url(#architecture-arrow-${kind})`);
    const title = document.createElementNS(SVG, 'title');
    title.textContent = `${names.get(edge.from)} → ${names.get(edge.to)} · ${edge.label}`;
    wire.append(title);
    wires.set(edge, wire);
    svg.append(wire);
  }
  plane.append(svg);
  const inspector = element('div', 'architecture-inspector');
  const buttons = new Map<string, HTMLButtonElement>();
  function select(node: ArchitectureNode) {
    for (const [key, button] of buttons) button.setAttribute('aria-pressed', String(key === node.id));
    const connected = model.edges.filter(edge => edge.from === node.id || edge.to === node.id);
    for (const [edge, wire] of wires) wire.classList.toggle('is-emphasized', connected.includes(edge));
    for (const edge of connected) svg.append(wires.get(edge)!);
    const selected = element('strong', '', node.title);
    const info = element('span', '', node.detail);
    inspector.replaceChildren(selected, info);
    if (node.line) {
      const line = node.line;
      const jump = element('button', '', `Ver línea ${line}`);
      jump.addEventListener('click', () => viewLine(line));
      inspector.append(jump);
    }
    for (const edge of connected) {
      const text = `${names.get(edge.from)} → ${names.get(edge.to)} · ${edge.label}`;
      const line = edge.line;
      if (line) {
        const relation = element('button', `architecture-relation wire-${wireKind(edge)}`, text);
        relation.title = `Ver línea ${line}`;
        relation.addEventListener('click', () => viewLine(line));
        inspector.append(relation);
      } else inspector.append(element('span', `architecture-relation wire-${wireKind(edge)}`, text));
    }
  }
  for (const node of model.nodes) {
    const point = points.get(node.id);
    if (!point) continue;
    const button = element('button', 'architecture-node');
    button.style.left = `${point.x}px`; button.style.top = `${point.y}px`;
    button.style.width = `${CARD_WIDTH}px`; button.style.height = `${CARD_HEIGHT}px`;
    button.dataset.kind = node.kind;
    const label = element('span', 'architecture-node-label');
    label.append(element('span', 'architecture-node-kind', node.kind), element('strong', '', node.title));
    button.append(architectureIcon(node), label);
    button.title = node.detail;
    button.addEventListener('click', () => select(node));
    buttons.set(node.id, button);
    plane.append(button);
  }
  const initial = model.nodes.find(node => core.has(node.id)) ?? model.nodes[0];
  if (initial) select(initial);
  canvas.append(plane);
  function fitWidth() {
    if (!canvas.clientWidth) return;
    plane.style.zoom = String(Math.min(1, Math.max(.65, canvas.clientWidth / width)));
    canvas.scrollTo(0, 0);
  }
  fit.addEventListener('click', fitWidth);
  requestAnimationFrame(fitWidth);
  host.append(header, canvas, inspector);
  for (const note of model.notes) host.append(element('p', 'architecture-note', note));
  if (pending.size) host.append(element('p', 'architecture-note', 'Algunas dependencias son cíclicas o superan la profundidad del diagrama.'));
  return host;
}

import type { JsonNode } from './json-map';

type Kind = 'Service' | 'Network' | 'Volume' | 'Port' | 'Job' | 'Event';

export interface ArchitectureNode {
  id: string;
  title: string;
  detail: string;
  kind: Kind;
  image?: string;
  line?: number;
}
export interface ArchitectureEdge {
  from: string;
  to: string;
  label: string;
  line?: number;
}

export interface Architecture {
  type: 'Docker Compose' | 'GitHub Actions';
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  notes: string[];
}

const get = (node: JsonNode | undefined, key: string) => node?.children?.find(item => item.label === key);
const fields = (node?: JsonNode) => node?.token === '{' ? node.children ?? [] : [];
const items = (node?: JsonNode) => node?.token === '[' ? node.children ?? [] : [];
const scalar = (node?: JsonNode) => node && !node.children ? node.value ?? node.token : undefined;
const id = (kind: Kind, name: string) => `${kind}:${name}`;

function namedList(node?: JsonNode) {
  if (!node) return [];
  if (node.token === '{') return fields(node).flatMap(field => field.label === null ? [] : [{ name: field.label, line: field.line }]);
  return (node.token === '[' ? items(node) : [node]).flatMap(item => {
    const name = scalar(item);
    return name && !name.startsWith('*') ? [{ name, line: item.line }] : [];
  });
}

function model(type: Architecture['type']) {
  const nodes = new Map<string, ArchitectureNode>();
  const edges: ArchitectureEdge[] = [];
  const notes = new Set<string>();
  function add(kind: Kind, name: string, detail: string, line?: number, image?: string) {
    const key = id(kind, name);
    if (nodes.size < 100 || nodes.has(key)) {
      if (!nodes.has(key)) nodes.set(key, { id: key, title: name, detail, kind, line, image });
    } else notes.add('The diagram shows up to 100 nodes. Open Tree to see the rest.');
    return key;
  }
  function link(from: string, to: string, label: string, line?: number) {
    if (!nodes.has(from) || !nodes.has(to)) return;
    if (edges.length < 200) edges.push({ from, to, label, line });
    else notes.add('The diagram shows up to 200 connections.');
  }
  return { add, link, notes, output: () => ({ type, nodes: [...nodes.values()], edges, notes: [...notes] }) };
}

function compose(root: JsonNode, services: JsonNode[]) {
  const graph = model('Docker Compose');
  const serviceNames = new Set(services.map(service => service.label));
  const namedVolumes = new Map(fields(get(root, 'volumes')).map(node => [node.label, node]));
  const namedNetworks = new Map(fields(get(root, 'networks')).map(node => [node.label, node]));
  for (const service of services) {
    if (service.label === null) continue;
    const image = scalar(get(service, 'image'));
    const build = get(service, 'build');
    graph.add('Service', service.label, image ?? scalar(build) ?? scalar(get(build, 'context')) ?? 'Declared service', service.line, image);
  }
  for (const service of services) {
    if (service.label === null) continue;
    const serviceId = id('Service', service.label);
    for (const entry of namedList(get(service, 'depends_on'))) {
      graph.link(id('Service', entry.name), serviceId, 'Startup order', entry.line);
      if (!serviceNames.has(entry.name)) graph.notes.add('Some dependencies reference undeclared services.');
    }
    const networks = get(service, 'networks');
    const members = networks ? namedList(networks) : get(service, 'network_mode') ? [] : [{ name: 'default', line: undefined }];
    for (const entry of members) {
      const declared = namedNetworks.get(entry.name);
      const network = graph.add('Network', entry.name, declared ? 'Declared network' : entry.name === 'default' ? 'Implicit network' : 'Unresolved reference', declared?.line);
      graph.link(serviceId, network, 'Joins network', entry.line ?? service.line);
    }
    for (const port of items(get(service, 'ports'))) {
      const published = scalar(get(port, 'published'));
      const target = scalar(get(port, 'target'));
      const host = scalar(get(port, 'host_ip'));
      const detail = scalar(port) ?? [host, published, target].filter(Boolean).join(':');
      if (!detail || detail.startsWith('*')) continue;
      const portId = graph.add('Port', `${service.label} · ${detail}`, 'Published on host', port.line);
      graph.link(portId, serviceId, 'Publishes port', port.line);
    }
    for (const volume of items(get(service, 'volumes'))) {
      const value = scalar(volume);
      const source = scalar(get(volume, 'source')) ?? (value?.includes(':') ? value.split(':')[0] : undefined);
      if (!source || source.startsWith('*')) continue;
      const declared = namedVolumes.get(source);
      const volumeId = graph.add('Volume', source, declared ? 'Declared volume' : 'Mount source', declared?.line ?? volume.line);
      graph.link(serviceId, volumeId, 'Mounts', volume.line);
    }
    if (get(service, 'profiles')) graph.notes.add('The source lists the profiles. The diagram shows every declared service.');
    if (get(service, 'extends') || get(service, 'network_mode')) graph.notes.add('See the source for network and inheritance options.');
  }
  if (get(root, 'include')) graph.notes.add('The diagram omits included files.');
  graph.notes.add('This diagram covers one file and leaves variables and aliases unresolved.');
  return graph.output();
}

function workflow(jobs: JsonNode[], events: JsonNode) {
  const graph = model('GitHub Actions');
  const jobNames = new Set(jobs.map(job => job.label));
  const triggers = namedList(events).map(entry => graph.add('Event', entry.name, 'Declared trigger', entry.line));
  for (const job of jobs) {
    if (job.label === null) continue;
    const runner = scalar(get(job, 'runs-on')) ?? namedList(get(job, 'runs-on')).map(item => item.name).join(', ');
    const call = scalar(get(job, 'uses'));
    const name = scalar(get(job, 'name'));
    graph.add('Job', job.label, call ? `Reusable workflow · ${call}` : [name, runner].filter(Boolean).join(' · ') || 'Declared job', job.line);
  }
  for (const job of jobs) {
    if (job.label === null) continue;
    const jobId = id('Job', job.label);
    const needs = namedList(get(job, 'needs'));
    if (!get(job, 'needs') || (get(job, 'needs')?.token === '[' && !needs.length)) {
      for (const trigger of triggers) graph.link(trigger, jobId, 'Starts workflow', job.line);
    }
    for (const entry of needs) {
      graph.link(id('Job', entry.name), jobId, 'needs', entry.line);
      if (!jobNames.has(entry.name)) graph.notes.add('Some dependencies reference undeclared jobs.');
    }
  }
  graph.notes.add('The diagram shows declared dependencies. Conditions, matrices, and reusable workflows are left unevaluated.');
  return graph.output();
}

export function analyzeYaml(root: JsonNode, filename: string): Architecture | undefined {
  if (root.token !== '{') return;
  const jobs = fields(get(root, 'jobs'));
  const events = get(root, 'on');
  if (events && jobs.length && jobs.every(job => job.token === '{')
    && jobs.some(job => get(job, 'runs-on') || get(job, 'uses'))) return workflow(jobs, events);
  const services = fields(get(root, 'services'));
  if (services.length && services.every(service => service.token === '{') &&
    (/^(docker-)?compose([.-][^/]+)?\.ya?ml$/i.test(filename) ||
      services.some(service => get(service, 'image') || get(service, 'build')))) return compose(root, services);
}

import box from './icons/architecture/box.svg?raw';
import network from './icons/architecture/network.svg?raw';
import drive from './icons/architecture/hard-drive.svg?raw';
import port from './icons/architecture/ethernet-port.svg?raw';
import workflow from './icons/architecture/workflow.svg?raw';
import zap from './icons/architecture/zap.svg?raw';
import postgres from './icons/architecture/postgresql.svg?raw';
import redis from './icons/architecture/redis.svg?raw';
import nginx from './icons/architecture/nginx.svg?raw';
import type { ArchitectureNode } from './yaml-architecture';

const genericIcons = {
  Servicio: box,
  Red: network,
  Volumen: drive,
  Puerto: port,
  Job: workflow,
  Evento: zap,
};

const technologies = {
  postgres: { svg: postgres, label: 'PostgreSQL' },
  redis: { svg: redis, label: 'Redis' },
  nginx: { svg: nginx, label: 'Nginx' },
};

function officialImage(image: string) {
  const reference = /^(?:(?:docker\.io|index\.docker\.io|registry-1\.docker\.io)\/)?(?:library\/)?(postgres|redis|nginx)(?=[:@]|$)/.exec(image);
  const slug = reference?.[1];
  // A registry port can otherwise look like a tag separator.
  if (!slug || image.slice(reference[0].length).includes('/')) return;
  if (slug === 'postgres' || slug === 'redis' || slug === 'nginx') return slug;
}

export function architectureIcon(node: ArchitectureNode) {
  const slug = node.image ? officialImage(node.image) : undefined;
  const technology = slug ? technologies[slug] : undefined;
  const tile = document.createElement('span');
  tile.className = 'architecture-icon';
  tile.dataset.iconKind = slug ?? node.kind;
  tile.setAttribute('aria-hidden', 'true');
  if (technology) tile.title = technology.label;
  // Only bundled, static icons can reach this HTML assignment.
  tile.innerHTML = technology?.svg ?? genericIcons[node.kind];
  return tile;
}

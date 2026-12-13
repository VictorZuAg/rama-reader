import { isAlias, isMap, isNode, isScalar, isSeq, LineCounter, parseAllDocuments } from 'yaml';
import type { JsonNode } from './json-map';

export interface StructuredResult {
  tree?: JsonNode;
  error?: { line: number; column: number };
}

// Read the syntax tree directly. Never resolve aliases or materialize YAML as JavaScript objects.
export function readYaml(source: string, maxNodes: number, maxDepth: number): StructuredResult {
  if (source.length > 524_288) return {};
  const lines = new LineCounter();
  const documents = parseAllDocuments(source, { lineCounter: lines, prettyErrors: false, intAsBigInt: true });
  for (const document of documents) {
    const issue = document.errors[0];
    if (issue) {
      const point = lines.linePos(issue.pos[0]);
      return { error: { line: point.line, column: point.col } };
    }
  }

  let count = 0;
  function syntax(node: unknown, fallback: string) {
    if (isNode(node) && node.range) return source.slice(node.range[0], node.range[1]).trim() || fallback;
    return fallback;
  }
  function convert(node: unknown, label: string | null, depth: number, key?: unknown): JsonNode {
    if (++count > maxNodes || depth > maxDepth) throw new Error('Tree limit');
    const origin = isNode(key) ? key : isNode(node) ? node : undefined;
    const line = origin?.range ? lines.linePos(origin.range[0]).line : undefined;
    if (isMap(node)) {
      return {
        label, token: '{', line,
        children: node.items.map(pair => {
          const key = isScalar(pair.key) && typeof pair.key.value === 'string'
            ? pair.key.value : syntax(pair.key, 'null');
          return convert(pair.value, key, depth + 1, pair.key);
        }),
      };
    }
    if (isSeq(node)) {
      return { label, token: '[', line, children: node.items.map((item, index) => convert(item, String(index), depth + 1)) };
    }
    if (isAlias(node)) return { label, line, token: `*${node.source}` };
    return { label, line, token: syntax(node, 'null'), value: isScalar(node) && typeof node.value === 'string' ? node.value : undefined };
  }
  if (documents.length <= 1) return { tree: convert(documents[0]?.contents, null, 0) };
  return { tree: {
    label: null, token: '[',
    children: documents.map((document, index) => convert(document.contents, String(index), 1)),
  } };
}

import type { CanvasNode, PropertySchema } from '../types';
import { getDefinition } from '../data/componentCatalog';
import { componentStyles } from '../data/componentStyles';
import metadata from '../data/generatedComponentMetadata.json';
import { selectedComponentStyle } from './componentStyles';
import { isContainer } from './nodeTree';

const runtime = metadata as Record<string, { defaults?: Record<string, unknown> }>;
const layoutKeys = ['fill', 'borderRadius', 'gap',
  ...['padding', 'margin'].flatMap(prefix => ['Top', 'Right', 'Bottom', 'Left'].map(side => `${prefix}${side}`))];
const visualFlags = new Set(['round', 'square', 'plain', 'hairline', 'border', 'dashed']);

function isAppearanceProperty(node: CanvasNode, schema: PropertySchema) {
  if (schema.target === 'content') return false;
  // File limits and input/selection types affect business behavior, not appearance.
  if (schema.key === 'maxSize' || schema.key === 'selectType' || (node.type === 'field' && schema.key === 'type')) return false;
  return !!schema.tokenKind || schema.group === '外观' || visualFlags.has(schema.key)
    || /^(?:padding|margin|gap|gutter|spacing|radius|borderRadius|strokeWidth|loadingSize|itemHeight|headHeight)$/.test(schema.key);
}

// Restore the current variant's appearance without replacing the component or its data.
export function resetNodeAppearance(node: CanvasNode): CanvasNode {
  const next: CanvasNode = { ...node, props: { ...node.props } };
  delete next.layout;
  if (isContainer(node) || node.type === 'background') {
    for (const key of layoutKeys) {
      if (!(key in next.props)) continue;
      if (isContainer(node)) next.props[key] = key === 'fill' ? 'transparent' : 0;
      else delete next.props[key];
    }
    if (isContainer(node)) {
      if ('widthMode' in next.props) next.props.widthMode = 'fill';
      if ('heightMode' in next.props) next.props.heightMode = 'hug';
      delete next.props.width;
      delete next.props.height;
    }
    return next;
  }

  const definition = getDefinition(node.type);
  const config = componentStyles[node.type];
  const styleId = selectedComponentStyle(node);
  const style = config?.items.find(item => item.id === styleId);
  const defaults = { ...runtime[node.type]?.defaults, ...definition.defaultProps, ...style?.props };
  for (const schema of definition.properties) {
    if (!(schema.key in next.props) || !isAppearanceProperty(node, schema)) continue;
    if (defaults[schema.key] === undefined) delete next.props[schema.key];
    else next.props[schema.key] = structuredClone(defaults[schema.key]);
  }
  return next;
}

export function canResetNodeAppearance(node: CanvasNode): boolean {
  return JSON.stringify(resetNodeAppearance(node)) !== JSON.stringify(node);
}

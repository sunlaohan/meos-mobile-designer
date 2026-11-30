import type { CanvasNode, ComponentLayout } from '../types';

const lengthKeys = ['borderRadius', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'marginTop', 'marginRight', 'marginBottom', 'marginLeft'] as const;

// Omitted values leave native styles and variant-specific spacing intact.
export function getComponentLayoutStyle(node: CanvasNode): Record<string, string> {
  const layout = node.layout;
  if (!layout) return {};
  const style: Record<string, string> = {};
  if (layout.fill) style.background = layout.fill;
  for (const key of lengthKeys) {
    const value = layout[key];
    if (value === undefined || value === null || value === '') continue;
    const numeric = typeof value === 'number' || /^-?(?:\d+\.?\d*|\.\d+)$/.test(value.trim());
    if (numeric) {
      const number = Number(value);
      if (Number.isFinite(number)) style[key] = `${key.startsWith('margin') ? number : Math.max(0, number)}px`;
    } else style[key] = String(value).trim();
  }
  if (Object.keys(style).length) style.boxSizing = 'border-box';
  // A full-width wrapper plus horizontal margins would overflow its parent.
  if (style.marginLeft || style.marginRight) style.width = 'auto';
  if (style.borderRadius) style.overflow = 'hidden';
  return style;
}

export function patchComponentLayout(node: CanvasNode, patch: ComponentLayout): CanvasNode {
  const layout = { ...node.layout, ...patch };
  for (const key of Object.keys(layout) as (keyof ComponentLayout)[]) {
    if (layout[key] === undefined || layout[key] === null || layout[key] === '') delete layout[key];
  }
  const next = { ...node };
  if (Object.keys(layout).length) next.layout = layout;
  else delete next.layout;
  return next;
}

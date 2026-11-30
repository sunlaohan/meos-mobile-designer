import type { CanvasNode, ContainerSizeAxis, ContainerSizeMode } from '../types';

export function containerSizeMode(node: CanvasNode, axis: ContainerSizeAxis): ContainerSizeMode {
  const mode = node.props[`${axis}Mode`];
  return mode === 'fixed' || mode === 'hug' || mode === 'fill' ? mode : axis === 'width' ? 'fill' : 'hug';
}

export function containerFixedSize(node: CanvasNode, axis: ContainerSizeAxis): number | undefined {
  const value = node.props[axis];
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

export function containerSizeModePatch(node: CanvasNode, axis: ContainerSizeAxis, mode: ContainerSizeMode, measured?: number): Record<string, unknown> {
  const patch: Record<string, unknown> = { [`${axis}Mode`]: mode };
  // Keep the last fixed value when switching through Hug or Fill.
  if (mode === 'fixed' && containerFixedSize(node, axis) === undefined) {
    patch[axis] = measured !== undefined && Number.isFinite(measured) && measured >= 0
      ? Math.round(measured * 100) / 100 : axis === 'width' ? 320 : 100;
  }
  return patch;
}

// The frame participates in its parent's auto layout. The inner body owns
// padding and appearance, so selection bounds and exported layout stay aligned.
export function getContainerSizingStyle(node: CanvasNode): Record<string, string> {
  const width = containerSizeMode(node, 'width');
  const height = containerSizeMode(node, 'height');
  return {
    display: 'flex', flexDirection: 'column', boxSizing: 'border-box', minWidth: '0', minHeight: '0', overflow: 'hidden',
    width: width === 'fixed' ? `${containerFixedSize(node, 'width') ?? 320}px` : width === 'hug' ? 'max-content' : 'auto',
    alignSelf: width === 'fill' ? 'stretch' : 'flex-start',
    height: height === 'fixed' ? `${containerFixedSize(node, 'height') ?? 100}px` : 'auto',
    // A percentage basis falls back to content in a Hug parent, avoiding a
    // circular height dependency while sharing definite remaining space equally.
    flex: height === 'fill' ? '1 1 0%' : '0 0 auto',
  };
}

import type { CanvasArtboard, PageBackground } from '../types';

export const defaultPageBackground = '#f7f9fa';
export const pageBackgroundThemes = ['default', 'light', 'gray', 'solid', 'style-1', 'style-2', 'style-3'];

export function pageBackgroundClass(background?: PageBackground): string {
  return background?.theme && pageBackgroundThemes.includes(background.theme)
    ? `van-background van-background--${background.theme}` : '';
}

export function pageBackgroundStyle(background?: PageBackground): Record<string, string> {
  return background?.fill ? { background: background.fill }
    : pageBackgroundClass(background) ? {} : { background: defaultPageBackground };
}

// Convert a legacy page wrapper, never flatten its children or change their IDs,
// layout, associations or container extensions. Multiple background blocks may
// be intentional local sections, so leave those alone rather than guess.
export function migratePageBackground(board: CanvasArtboard): CanvasArtboard {
  const next: CanvasArtboard = JSON.parse(JSON.stringify(board));
  const backgrounds = next.nodes.filter(node => node.type === 'background');
  if (backgrounds.length !== 1) return next;
  const wrapper = backgrounds[0];
  next.background ??= {
    ...(wrapper.props.fill ? { fill: String(wrapper.props.fill) } : {}),
    theme: pageBackgroundThemes.includes(wrapper.props.theme) ? wrapper.props.theme : 'default',
  };
  wrapper.type = 'container-group';
  wrapper.props = { ...wrapper.props, name: wrapper.props.name || '容器组', fill: 'transparent' };
  return next;
}

import type { PageSystemBars } from '../types';

// Keep layout offsets in sync with the optional simulator elements. These are
// preview dimensions, never real-device safe-area values for business pages.
export function pageSystemBarsStyle(settings?: PageSystemBars): Record<string, string> {
  return {
    '--phone-status-bar-height': settings?.showStatusBar === true ? '34px' : '0px',
    '--phone-safe-area-bottom': settings?.showHomeIndicator === true ? '34px' : '0px',
  };
}

// Which layout: ONE decision for the whole interface (CSS: html.kf-touch-ui; JS: isTouch()). No imports: anything may ask it, early.
// A mouse anywhere (any pointer is fine, or anything can hover) → the desktop layout; the touch layout only when there is no mouse at all.
// The desktop (Electron/Steam) build is always the desktop layout. "(pointer: coarse)" alone is not used: it describes only the PRIMARY pointer,
// and a Windows laptop whose screen reports touch or pen can call that coarse although a mouse is plugged in (the old lobby showed there).
// Test hook: ?ui=touch | ?ui=desktop.
export interface InputInfo { fine: boolean; coarse: boolean; anyFine: boolean; anyCoarse: boolean; anyHover: boolean; touchPoints: number; shell: boolean; layout: 'touch' | 'desktop'; forced: boolean }
function detectInput(): InputInfo {
  const mm = (q: string): boolean => { try { return window.matchMedia?.(q).matches ?? false; } catch { return false; } };
  const shell = !!(window as unknown as { keepfallSteam?: unknown }).keepfallSteam;
  const info = { fine: mm('(pointer: fine)'), coarse: mm('(pointer: coarse)'), anyFine: mm('(any-pointer: fine)'), anyCoarse: mm('(any-pointer: coarse)'), anyHover: mm('(any-hover: hover)'),
    touchPoints: navigator.maxTouchPoints ?? 0, shell };
  let forced: string | null = null;
  try { forced = new URLSearchParams(location.search).get('ui'); } catch { /* no address */ }
  const mouse = shell || info.anyFine || info.anyHover;
  const layout: 'touch' | 'desktop' = forced === 'touch' ? 'touch' : forced === 'desktop' ? 'desktop' : mouse ? 'desktop' : 'touch';
  return { ...info, layout, forced: forced === 'touch' || forced === 'desktop' };
}
export const inputInfo: InputInfo = detectInput();
document.documentElement.classList.toggle('kf-touch-ui', inputInfo.layout === 'touch');
/** The touch layout (no mouse at all). Every "is this a touch screen?" question of the interface asks this, never "(pointer: coarse)" on its own. */
export const isTouch = (): boolean => inputInfo.layout === 'touch';
/** For the logs and the ?debug=1 panel: "fine/coarse, any-fine, hover, touch points → layout". */
export const inputSummary = (): string =>
  `pointer ${inputInfo.fine ? 'fine' : inputInfo.coarse ? 'coarse' : 'none'}, any-fine ${inputInfo.anyFine}, any-coarse ${inputInfo.anyCoarse}, any-hover ${inputInfo.anyHover}, `
  + `maxTouchPoints ${inputInfo.touchPoints}${inputInfo.shell ? ', desktop shell' : ''} → ${inputInfo.layout}${inputInfo.forced ? ' (?ui)' : ''}`;

/** Theme + accessibility application: maps settings onto document classes. */

import { state, touch } from '../core/store.js';
import { bus, EV } from '../core/bus.js';
import { refreshBackground } from '../core/background.js';
import { activeSeason, SEASON_INFO } from '../systems/rewards.js';

export function applyTheme(theme) {
  const value = theme || state.settings.theme || 'cyberpunk';
  document.documentElement.dataset.theme = value;
  bus.emit(EV.THEME, value);
  refreshBackground();
}

/** Push every visual/accessibility setting onto the DOM at once. */
export function applyAllSettings() {
  const s = state.settings;
  const body = document.body;

  applyTheme(s.theme);

  body.classList.toggle('crt', !!s.crt || s.theme === 'crt');
  body.classList.toggle('pixel-mode', !!s.pixelMode);
  body.classList.toggle('bloom', s.bloom !== false);
  body.classList.toggle('no-blur', s.graphics === 'low');
  body.classList.toggle('reduced-motion', !!s.reducedMotion);
  body.classList.toggle('high-contrast', !!s.highContrast);

  body.classList.remove('ui-large', 'ui-xlarge');
  if (s.uiScale === 'large') body.classList.add('ui-large');
  if (s.uiScale === 'xlarge') body.classList.add('ui-xlarge');

  body.classList.remove('cb-protanopia', 'cb-deuteranopia', 'cb-tritanopia');
  if (s.colorBlind && s.colorBlind !== 'none') body.classList.add(`cb-${s.colorBlind}`);

  const fps = document.getElementById('tb-fps');
  if (fps) fps.classList.toggle('hidden', !s.showFps);
}

/** Suggest the seasonal theme once per event, without overriding a manual pick. */
export function maybeApplySeasonalTheme() {
  const season = activeSeason();
  if (!season) return;
  const info = SEASON_INFO[season];
  if (!info) return;
  state.seasonApplied ??= {};
  if (state.seasonApplied[season]) return;
  state.seasonApplied[season] = true;
  touch('season-theme');
  return info;
}

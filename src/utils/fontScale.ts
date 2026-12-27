export type FontScale = 'normal' | 'large' | 'xlarge';

const FONT_SCALE_STORAGE_KEY = 'rhema_font_scale_v1';

export const FONT_SCALE_OPTIONS: Array<{
  value: FontScale;
  label: string;
  shortLabel: string;
}> = [
  { value: 'normal', label: 'Normal (100%)', shortLabel: 'A' },
  { value: 'large', label: 'Grande (115%)', shortLabel: 'A+' },
  { value: 'xlarge', label: 'Muy grande (130%)', shortLabel: 'A++' },
];

export function loadFontScale(): FontScale {
  try {
    const raw = localStorage.getItem(FONT_SCALE_STORAGE_KEY);
    if (raw === 'normal' || raw === 'large' || raw === 'xlarge') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'normal';
}

export function applyFontScale(scale: FontScale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-font-scale', scale);
  }
  try {
    localStorage.setItem(FONT_SCALE_STORAGE_KEY, scale);
  } catch {
    // ignore storage errors
  }
}

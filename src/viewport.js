// Resoluções (atalhos ou "LxA"), tema e combinações para gravar o mesmo flow em vários cenários.
// Resolutions (presets or "WxH"), theme and combinations to record the same flow in several scenarios.

export const PRESETS = {
  desktop: [1280, 720], laptop: [1366, 768], wide: [1920, 1080],
  tablet: [820, 1180], 'tablet-landscape': [1180, 820],
  mobile: [390, 844], 'mobile-landscape': [844, 390], 'mobile-small': [360, 640],
};
export const THEMES = ['light', 'dark'];

/**
 * Converte "mobile" ou "1440x900" em { name, width, height, mobile }. Abaixo de 768 px conta como celular.
 * Turns "mobile" or "1440x900" into { name, width, height, mobile }. Below 768 px counts as a phone.
 */
export function parseViewport(v = 'desktop') {
  if (typeof v === 'object' && v.width) return { name: v.name ?? `${v.width}x${v.height}`, width: v.width, height: v.height, mobile: v.mobile ?? v.width < 768 };
  const s = String(v).trim().toLowerCase();
  if (s === 'celular') return parseViewport('mobile');
  if (PRESETS[s]) { const [width, height] = PRESETS[s]; return { name: s, width, height, mobile: width < 768 || s.startsWith('mobile') || s.startsWith('tablet') }; }
  const m = /^(\d{3,4})\s*[x×]\s*(\d{3,4})$/.exec(s);
  if (!m) throw new Error(`viewport "${v}": use ${Object.keys(PRESETS).join(', ')} or WIDTHxHEIGHT such as 1440x900`);
  const [width, height] = [Number(m[1]), Number(m[2])];
  if (width < 240 || height < 240 || width > 3840 || height > 2160) throw new Error(`viewport "${v}" out of range (240-3840 x 240-2160)`);
  return { name: `${width}x${height}`, width, height, mobile: width < 768 };
}

export function parseTheme(t) {
  if (t == null || t === '') return null;
  const s = String(t).toLowerCase();
  const map = { claro: 'light', escuro: 'dark' };
  const theme = map[s] ?? s;
  if (!THEMES.includes(theme)) throw new Error(`theme "${t}": use light or dark`);
  return theme;
}

/**
 * Tela do vídeo para uma resolução: larguras acima de 1280 encolhem para caber; a escala dá nitidez.
 * Video canvas for a resolution: widths above 1280 shrink to fit; the scale gives sharpness.
 */
export function canvasFor({ width, height }, scale) {
  const h = width > 1280 ? Math.round((1280 * height) / width) : height;
  return { width: Math.round(1280 * scale), appHeight: Math.round(h * scale / 2) * 2 };
}

/** Todas as combinações de resolução x tema pedidas (listas separadas por vírgula). */
/** Every requested resolution x theme combination (comma-separated lists). */
export function combinations(viewports, themes) {
  const vs = String(viewports ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const ts = String(themes ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const v of vs.length ? vs : [undefined]) for (const t of ts.length ? ts : [undefined]) out.push({ viewport: v, theme: t });
  return out;
}

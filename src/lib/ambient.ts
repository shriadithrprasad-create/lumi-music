// Ambient lighting palette derived from album art.
// Every hue is clamped into the warm ember band (red-orange -> amber), so the
// background can never drift into pink, magenta or muddy green.

export interface AmbientPalette {
  a: string;
  b: string;
  c: string;
  accent: string;
}

export const FALLBACK_PALETTE: AmbientPalette = {
  a: 'hsl(18 92% 54%)',
  b: 'hsl(32 94% 58%)',
  c: 'hsl(9 82% 40%)',
  accent: '#FF5A1F',
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function warmPalette(h: number, s: number, l: number): AmbientPalette {
  // 15..40 = red-orange..amber. The source hue only picks a point in this band.
  const hue = 15 + ((Math.round(h) * 7) % 26);
  const sat = clamp(Math.round(55 + s * 0.35), 55, 90);
  const light = clamp(Math.round(l), 40, 60);
  return {
    a: `hsl(${hue} ${sat}% ${light}%)`,
    b: `hsl(${Math.min(42, hue + 12)} ${Math.min(92, sat + 4)}% ${clamp(light + 6, 46, 64)}%)`,
    c: `hsl(${Math.max(6, hue - 8)} ${clamp(sat - 8, 48, 86)}% ${clamp(light - 12, 28, 44)}%)`,
    accent: `hsl(${hue} 92% 58%)`,
  };
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s * 100, l * 100];
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const timer = window.setTimeout(() => reject(new Error('timeout')), 6000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('load failed'));
    };
    img.src = url;
  });
}

const cache = new Map<string, AmbientPalette>();

export async function paletteFromArt(url?: string): Promise<AmbientPalette> {
  if (!url) return FALLBACK_PALETTE;
  const hit = cache.get(url);
  if (hit) return hit;
  try {
    const img = await loadImage(url);
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return FALLBACK_PALETTE;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue;
      const [, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      const w = 0.15 + (s / 100) * (1 - Math.abs(l - 52) / 60);
      r += data[i] * w;
      g += data[i + 1] * w;
      b += data[i + 2] * w;
      weight += w;
    }
    if (weight === 0) return FALLBACK_PALETTE;
    const [h, s, l] = rgbToHsl(r / weight, g / weight, b / weight);
    const palette = warmPalette(h, s, l);
    cache.set(url, palette);
    return palette;
  } catch {
    // Remote art without CORS headers cannot be sampled: keep the warm default.
    return FALLBACK_PALETTE;
  }
}

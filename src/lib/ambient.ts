// Artwork tint extraction.
// The app background is a clean monochrome base. Only the player surfaces
// (dock and Now Playing glow) take a subtle tint from the active artwork tone.

export interface TrackTint {
  /** Hue in degrees, 0..360. */
  h: number;
  /** Saturation in percent, capped so the tint stays calm. */
  s: number;
}

export const NEUTRAL_TINT: TrackTint = { h: 220, s: 0 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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

const cache = new Map<string, TrackTint>();

export async function tintFromArt(url?: string): Promise<TrackTint> {
  if (!url) return NEUTRAL_TINT;
  const hit = cache.get(url);
  if (hit) return hit;
  try {
    const img = await loadImage(url);
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return NEUTRAL_TINT;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue;
      const [, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      // Vivid, mid-light pixels drive the tint; near-black and near-white pixels count little.
      const w = 0.1 + (s / 100) * (1 - Math.abs(l - 52) / 60);
      r += data[i] * w;
      g += data[i + 1] * w;
      b += data[i + 2] * w;
      weight += w;
    }
    if (weight === 0) return NEUTRAL_TINT;
    const [h, s] = rgbToHsl(r / weight, g / weight, b / weight);
    let hue = Math.round(h);
    // Keep the glass free of pink/magenta: shift that hue band to a cool blue.
    if (hue >= 285 && hue <= 345) hue = 215;
    const tint: TrackTint = s < 6 ? NEUTRAL_TINT : { h: hue, s: Math.round(clamp(s * 0.6, 20, 58)) };
    cache.set(url, tint);
    return tint;
  } catch {
    // Remote art without CORS headers cannot be sampled: stay neutral.
    cache.set(url, NEUTRAL_TINT);
    return NEUTRAL_TINT;
  }
}

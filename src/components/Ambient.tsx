import { useEffect, useState, type CSSProperties } from 'react';
import { FALLBACK_PALETTE, paletteFromArt, type AmbientPalette } from '../lib/ambient';
import { useSettings } from '../lib/settings';

/**
 * Windows 11 OOBE style ambient lighting: soft drifting blobs behind the app.
 * Colours come from the active album art, clamped to warm ember tones.
 */
export default function AmbientLayer({ art, boost = false }: { art?: string; boost?: boolean }) {
  const settings = useSettings();
  const [palette, setPalette] = useState<AmbientPalette>(FALLBACK_PALETTE);

  useEffect(() => {
    let alive = true;
    void paletteFromArt(art).then((next) => {
      if (alive) setPalette(next);
    });
    return () => {
      alive = false;
    };
  }, [art]);

  if (!settings.ambient) return null;
  const strength = (settings.ambientIntensity / 100) * (boost ? 1 : 0.62);
  const style = {
    '--amb-a': palette.a,
    '--amb-b': palette.b,
    '--amb-c': palette.c,
    '--amb-accent': palette.accent,
    '--amb-opacity': Math.max(0.08, strength).toFixed(2),
  } as CSSProperties;

  return (
    <div className={`ambient ${settings.reduceMotion ? 'is-still' : ''} ${boost ? 'is-boost' : ''}`} style={style} aria-hidden="true">
      <span className="ambient-blob ambient-blob--a" />
      <span className="ambient-blob ambient-blob--b" />
      <span className="ambient-blob ambient-blob--c" />
      <span className="ambient-blob ambient-blob--d" />
      <span className="ambient-grain" />
    </div>
  );
}

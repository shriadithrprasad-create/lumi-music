import { useEffect, useState, type CSSProperties } from 'react';
import { NEUTRAL_TINT, tintFromArt, type TrackTint } from '../lib/ambient';
import { useSettings } from '../lib/settings';

/**
 * Ambient base layer: soft drifting monochrome light behind the app.
 * The base stays clean grayscale; colour comes only from the track tint on
 * player surfaces.
 */
export default function AmbientLayer({ boost = false }: { boost?: boolean }) {
  const settings = useSettings();
  if (!settings.ambient) return null;
  const strength = (settings.ambientIntensity / 100) * (boost ? 1 : 0.62);
  const style = {
    '--amb-a': 'hsl(0 0% 82%)',
    '--amb-b': 'hsl(220 7% 64%)',
    '--amb-c': 'hsl(0 0% 46%)',
    '--amb-opacity': Math.max(0.06, strength).toFixed(2),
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

/** CSS variables for the subtle artwork tint used by the dock and Now Playing. */
export function useTrackTint(art?: string): CSSProperties {
  const [tint, setTint] = useState<TrackTint>(NEUTRAL_TINT);
  useEffect(() => {
    let alive = true;
    if (!art) {
      setTint(NEUTRAL_TINT);
      return;
    }
    void tintFromArt(art).then((next) => {
      if (alive) setTint(next);
    });
    return () => {
      alive = false;
    };
  }, [art]);
  return { '--tint-h': String(tint.h), '--tint-s': `${tint.s}%` } as CSSProperties;
}

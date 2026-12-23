import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { formatTime } from '../lib/types';

interface WaveProgressProps {
  getPosition: () => number;
  getDuration: () => number;
  isPlaying: boolean;
  onSeek: (seconds: number) => void;
  variant?: 'dock' | 'hero' | 'mini';
  showTimes?: boolean;
  wave?: boolean;
  animate?: boolean;
  label?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Reads the live playback position each frame, so the bar moves at display refresh rate. */
function useLivePosition(getPosition: () => number, isPlaying: boolean, dragValue: number | null): number {
  const [pos, setPos] = useState(() => getPosition());
  useEffect(() => {
    if (dragValue !== null) return;
    let raf = 0;
    const loop = () => {
      setPos(getPosition());
      raf = requestAnimationFrame(loop);
    };
    if (isPlaying) raf = requestAnimationFrame(loop);
    else setPos(getPosition());
    return () => cancelAnimationFrame(raf);
  }, [getPosition, isPlaying, dragValue]);
  return dragValue ?? pos;
}

const WAVE_PATH =
  'M-30 13 Q -22.5 5 -15 13 T 0 13 T 15 13 T 30 13 T 45 13 T 60 13 T 75 13 T 90 13 T 105 13 T 120 13 T 135 13 T 150 13';

export default function WaveProgress({
  getPosition,
  getDuration,
  isPlaying,
  onSeek,
  variant = 'dock',
  showTimes = false,
  wave = true,
  animate = true,
  label = 'Seek in song',
}: WaveProgressProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const dragging = dragValue !== null;
  const position = useLivePosition(getPosition, isPlaying, dragValue);
  const duration = Math.max(0, getDuration());
  const safeMax = duration > 0 ? duration : 1;
  const ratio = clamp(position / safeMax, 0, 1);
  const percent = ratio * 100;

  function ratioFrom(clientX: number): number {
    const rail = railRef.current;
    if (!rail) return 0;
    const rect = rail.getBoundingClientRect();
    if (rect.width === 0) return 0;
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || duration <= 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragValue(ratioFrom(event.clientX) * safeMax);
    setHoverRatio(null);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const next = ratioFrom(event.clientX);
    if (dragging) setDragValue(next * safeMax);
    else setHoverRatio(next);
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    const next = ratioFrom(event.clientX) * safeMax;
    setDragValue(null);
    setHoverRatio(null);
    onSeek(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (duration <= 0) return;
    let next = position;
    const step = safeMax * 0.05;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next += step;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next -= step;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = safeMax;
    else return;
    event.preventDefault();
    event.stopPropagation();
    onSeek(clamp(next, 0, safeMax));
  }

  const bubbleVisible = (dragging || hoverRatio !== null) && variant !== 'mini';
  const bubbleValue = dragging ? ratio : hoverRatio ?? ratio;
  const bubblePercent = clamp(bubbleValue * 100, 0, 100);
  const liveClass = [dragging ? 'is-dragging' : '', isPlaying ? 'is-playing' : '', wave && animate ? 'has-wave' : ''].filter(Boolean).join(' ');
  const variantClass = variant === 'mini' ? 'wave--mini' : variant === 'hero' ? 'wave--hero' : 'wave--dock';
  const style = { '--p': `${percent}%` } as CSSProperties;

  return (
    <div className={`wave ${variantClass} ${liveClass}`} style={style}>
      {showTimes && (
        <span className="wave-time wave-time--now" aria-hidden="true">
          {formatTime(position)}
        </span>
      )}
      <div
        className="wave-hit"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.round(safeMax)}
        aria-valuenow={Math.round(clamp(position, 0, safeMax))}
        aria-valuetext={formatTime(position)}
        aria-disabled={duration <= 0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={() => {
          if (!dragging) setHoverRatio(null);
        }}
        onKeyDown={onKeyDown}
      >
        <div className="wave-rail" ref={railRef}>
          <div className="wave-rail-glow" />
          <div className="wave-fill">
            {wave && (
              <svg className="wave-lines" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true">
                <path className="wave-line wave-line--a" d={WAVE_PATH} />
                <path className="wave-line wave-line--b" d={WAVE_PATH} />
              </svg>
            )}
            <span className="wave-fill-shine" />
          </div>
        </div>
        <div className="wave-thumb">
          <span className="wave-thumb-halo" />
          <span className="wave-thumb-core" />
        </div>
        {bubbleVisible && (
          <div className="wave-bubble" style={{ left: `clamp(36px, ${bubblePercent}%, calc(100% - 36px))` }}>
            {formatTime(bubbleValue * safeMax)}
          </div>
        )}
      </div>
      {showTimes && (
        <span className="wave-time wave-time--total" aria-hidden="true">
          {formatTime(duration)}
        </span>
      )}
    </div>
  );
}

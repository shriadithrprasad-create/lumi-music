// Real audio pipeline: two HTMLAudioElement decks routed through Web Audio.
// - Deck A/B allow gapless promotion and equal-power-free linear crossfade.
// - A DynamicsCompressorNode implements loudness leveling ("normalize").
// - playbackRate + preservesPitch give speed control with or without pitch change.

export interface EngineError {
  code: string;
  message: string;
}

export interface EngineHandlers {
  onTime?: (position: number, duration: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onEnded?: () => void;
  onError?: (error: EngineError) => void;
  onBuffering?: (buffering: boolean) => void;
}

interface Deck {
  audio: HTMLAudioElement;
  gain: GainNode;
  source: MediaElementAudioSourceNode;
}

interface LoadOptions {
  autoplay: boolean;
  volume?: number;
  rate?: number;
  preservePitch?: boolean;
  normalize?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private decks: Deck[] = [];
  private active = 0;
  private normalize = true;
  private volume = 1;
  private rate = 1;
  private preservePitch = true;
  private preloaded = false;
  private fading = false;
  private fadeRaf = 0;
  private handlers: EngineHandlers = {};

  setHandlers(handlers: EngineHandlers): void {
    this.handlers = handlers;
  }

  private ready(): boolean {
    return this.decks.length === 2;
  }

  private ensureGraph(): void {
    if (this.ready()) return;
    const Ctx: typeof AudioContext | undefined =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) {
      this.handlers.onError?.({ code: 'NO_AUDIO_CONTEXT', message: 'This webview does not support Web Audio.' });
      return;
    }
    const ctx = new Ctx();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 1;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 24;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.28;
    this.master = master;
    this.compressor = compressor;
    master.connect(ctx.destination);
    this.route();

    for (let i = 0; i < 2; i += 1) {
      const audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.setAttribute('playsinline', '');
      audio.preservesPitch = true;
      const source = ctx.createMediaElementSource(audio);
      const gain = ctx.createGain();
      gain.gain.value = i === 0 ? 1 : 0;
      source.connect(gain);
      gain.connect(master);
      const deck: Deck = { audio, gain, source };
      const idx = i;
      audio.addEventListener('timeupdate', () => {
        if (idx === this.active && !this.fading) this.emitTime();
      });
      audio.addEventListener('durationchange', () => {
        if (idx === this.active && !this.fading) this.emitTime();
      });
      audio.addEventListener('playing', () => {
        if (idx === this.active && !this.fading) this.handlers.onPlayingChange?.(true);
      });
      audio.addEventListener('pause', () => {
        if (idx === this.active && !this.fading) this.handlers.onPlayingChange?.(false);
      });
      audio.addEventListener('waiting', () => {
        if (idx === this.active) this.handlers.onBuffering?.(true);
      });
      audio.addEventListener('canplay', () => {
        if (idx === this.active) this.handlers.onBuffering?.(false);
      });
      audio.addEventListener('ended', () => {
        if (idx === this.active && !this.fading) this.handlers.onEnded?.();
      });
      audio.addEventListener('error', () => {
        if (idx === this.active && !this.fading && audio.getAttribute('src')) {
          this.handlers.onError?.({
            code: 'AUDIO_ERROR',
            message: 'The audio stream could not be loaded. The link may have expired, or the network blocked it.',
          });
        }
      });
      this.decks.push(deck);
    }
  }

  private route(): void {
    if (!this.master || !this.ctx) return;
    try {
      this.master.disconnect();
    } catch {
      /* not connected */
    }
    if (this.normalize && this.compressor) {
      this.master.gain.value = 0.9;
      this.master.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    } else {
      this.master.gain.value = 1;
      this.master.connect(this.ctx.destination);
    }
  }

  private emitTime(): void {
    if (!this.ready()) return;
    const audio = this.decks[this.active].audio;
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    this.handlers.onTime?.(audio.currentTime, duration);
  }

  private applyRate(deck: Deck): void {
    try {
      deck.audio.playbackRate = clamp(this.rate, 0.5, 2);
      deck.audio.preservesPitch = this.preservePitch;
      (deck.audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = this.preservePitch;
    } catch {
      /* ignore */
    }
  }

  private applyVolume(deck: Deck): void {
    deck.audio.volume = clamp(this.volume, 0, 1);
  }

  private async start(deck: Deck): Promise<void> {
    try {
      await deck.audio.play();
    } catch (error) {
      const name = (error as Error).name;
      if (name === 'AbortError') return;
      if (name === 'NotAllowedError') {
        this.handlers.onPlayingChange?.(false);
        return;
      }
      this.handlers.onError?.({ code: 'PLAY_FAILED', message: (error as Error).message || 'Playback could not start.' });
    }
  }

  async load(url: string, opts: LoadOptions): Promise<void> {
    this.ensureGraph();
    if (!this.ready()) return;
    this.cancelFade();
    this.preloaded = false;
    const deck = this.decks[this.active];
    const other = this.decks[1 - this.active];
    other.audio.pause();
    other.audio.removeAttribute('src');
    other.audio.load();
    other.gain.gain.value = 0;
    deck.audio.pause();
    deck.gain.gain.value = 1;
    this.volume = opts.volume ?? this.volume;
    this.rate = opts.rate ?? this.rate;
    this.preservePitch = opts.preservePitch ?? this.preservePitch;
    this.normalize = opts.normalize ?? this.normalize;
    this.route();
    this.applyRate(deck);
    this.applyVolume(deck);
    void this.ctx?.resume().catch(() => undefined);
    deck.audio.src = url;
    deck.audio.load();
    if (opts.autoplay) await this.start(deck);
    else this.handlers.onPlayingChange?.(false);
  }

  async play(): Promise<void> {
    if (!this.ready()) return;
    void this.ctx?.resume().catch(() => undefined);
    await this.start(this.decks[this.active]);
  }

  pause(): void {
    if (!this.ready()) return;
    this.decks[this.active].audio.pause();
  }

  stop(): void {
    this.cancelFade();
    if (!this.ready()) return;
    for (const deck of this.decks) {
      deck.audio.pause();
      deck.gain.gain.value = 0;
    }
    this.decks[this.active].gain.gain.value = 1;
    this.preloaded = false;
    this.handlers.onPlayingChange?.(false);
  }

  seek(seconds: number): void {
    if (!this.ready()) return;
    const audio = this.decks[this.active].audio;
    if (Number.isFinite(audio.duration)) {
      audio.currentTime = clamp(seconds, 0, audio.duration);
      this.emitTime();
    }
  }

  getPosition(): number {
    if (!this.ready()) return 0;
    const audio = this.decks[this.active].audio;
    return Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  }

  getDuration(): number {
    if (!this.ready()) return 0;
    const d = this.decks[this.active].audio.duration;
    return Number.isFinite(d) ? d : 0;
  }

  isPaused(): boolean {
    if (!this.ready()) return true;
    return this.decks[this.active].audio.paused;
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (!this.ready()) return;
    for (const deck of this.decks) this.applyVolume(deck);
  }

  setRate(rate: number, preservePitch: boolean): void {
    this.rate = rate;
    this.preservePitch = preservePitch;
    if (!this.ready()) return;
    for (const deck of this.decks) this.applyRate(deck);
  }

  setNormalize(normalize: boolean): void {
    this.normalize = normalize;
    this.route();
  }

  /** Loads the next track into the idle deck so it can start without a gap. */
  preload(url: string): void {
    this.ensureGraph();
    if (!this.ready() || this.fading) return;
    const deck = this.decks[1 - this.active];
    deck.gain.gain.value = 0;
    this.applyRate(deck);
    this.applyVolume(deck);
    deck.audio.src = url;
    deck.audio.load();
    this.preloaded = true;
  }

  /** Starts the preloaded deck at the exact end of the current track. */
  promotePreloaded(): boolean {
    if (!this.ready() || !this.preloaded) return false;
    const from = this.decks[this.active];
    this.active = 1 - this.active;
    const to = this.decks[this.active];
    from.audio.pause();
    from.gain.gain.value = 0;
    to.gain.gain.value = 1;
    this.applyRate(to);
    this.applyVolume(to);
    this.preloaded = false;
    void this.ctx?.resume().catch(() => undefined);
    void this.start(to);
    return true;
  }

  /** Fades the idle deck in while the active deck fades out. Resolves true when the swap completed. */
  async crossfadeTo(url: string, seconds: number): Promise<boolean> {
    if (!this.ready() || this.fading) return false;
    this.ensureGraph();
    if (!this.ready()) return false;
    void this.ctx?.resume().catch(() => undefined);
    const fromIndex = this.active;
    const toIndex = 1 - this.active;
    const from = this.decks[fromIndex];
    const to = this.decks[toIndex];
    this.fading = true;
    this.preloaded = false;
    to.gain.gain.value = 0;
    this.applyRate(to);
    this.applyVolume(to);
    to.audio.src = url;
    to.audio.load();
    try {
      await to.audio.play();
    } catch {
      this.fading = false;
      to.audio.pause();
      return false;
    }
    const started = performance.now();
    const ms = Math.max(400, seconds * 1000);
    return new Promise<boolean>((resolve) => {
      const step = () => {
        if (!this.fading || this.active !== fromIndex) {
          resolve(false);
          return;
        }
        const t = Math.min(1, (performance.now() - started) / ms);
        to.gain.gain.value = t;
        from.gain.gain.value = 1 - t;
        if (t < 1) {
          this.fadeRaf = requestAnimationFrame(step);
        } else {
          from.audio.pause();
          from.gain.gain.value = 0;
          to.gain.gain.value = 1;
          this.active = toIndex;
          this.fading = false;
          resolve(true);
        }
      };
      this.fadeRaf = requestAnimationFrame(step);
    });
  }

  private cancelFade(): void {
    if (this.fadeRaf) cancelAnimationFrame(this.fadeRaf);
    this.fadeRaf = 0;
    this.fading = false;
  }
}

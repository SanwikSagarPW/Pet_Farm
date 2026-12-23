/**
 * Audio engine (Web Audio API) that plays recorded CC0 sounds from /public/audio.
 * See public/audio/CREDITS.txt for the sources. Files are MP3 so every browser can play them.
 */
export type Sfx = 'tap' | 'select' | 'pickup' | 'drop' | 'crunch' | 'bite' | 'munch' | 'sniff' | 'pop' | 'giggle' | 'correct' | 'wrong' | 'warning' | 'reward' | 'star' | 'whoosh' | 'cheer';

const SFX_FILES: Record<Sfx, string[]> = {
  tap: ['tap'],
  select: ['select'],
  pickup: ['pickup'],
  drop: ['drop'],
  crunch: ['crunch1', 'crunch2', 'crunch3', 'crunch4', 'crunch5', 'crunch6'],
  bite: ['bite'],
  munch: ['munch'],
  sniff: ['sniff'],
  pop: ['pop'],
  giggle: ['giggle'],
  correct: ['correct'],
  wrong: ['wrong'],
  warning: ['warning'],
  reward: ['reward'],
  star: ['star'],
  whoosh: ['whoosh'],
  cheer: ['cheer'],
};
const PET_FILES: Record<string, string> = { cat: 'cat', dog: 'dog', chick: 'chick', rabbit: 'rabbit' };
/** Some sounds are quiet by nature; scale them so everything sits at a similar loudness. */
const GAIN: Partial<Record<Sfx, number>> = { tap: 1.4, drop: 1.3, pickup: 1.3, munch: 1.4, giggle: 1.2, sniff: 0.8, whoosh: 0.7, cheer: 0.7 };

const url = (path: string) => `${import.meta.env.BASE_URL}audio/${path}.mp3`;

class AudioEngine {
  private ctx: AudioContext | null = null;
  private sfxGain!: GainNode;
  private musicGain!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private music: AudioBufferSourceNode | null = null;
  private sfxVol = 0.8;
  private musicVol = 0.4;
  private lastPlayed = new Map<string, number>();

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain.connect(this.ctx.destination);
      this.musicGain.connect(this.ctx.destination);
      this.applyVolumes();
      // Short sounds first, so the first taps already have sound; the music streams in after.
      const sfx = Object.values(SFX_FILES).flat().map((f) => `sfx/${f}`);
      const pets = Object.values(PET_FILES).map((f) => `pets/${f}`);
      void Promise.all([...sfx, ...pets].map((p) => this.load(p))).then(() => {
        // Music is the biggest file: skip it on data-saver / very slow connections.
        const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
        if (net?.saveData || /(^|-)2g$/.test(net?.effectiveType ?? '')) return;
        setTimeout(() => void this.startMusic(), 2500);
      });
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolumes(music: number, sfx: number) {
    this.musicVol = music;
    this.sfxVol = sfx;
    this.applyVolumes();
  }

  private applyVolumes() {
    if (!this.ctx) return;
    this.sfxGain.gain.value = this.sfxVol * 0.9;
    this.musicGain.gain.value = this.musicVol * 0.35;
  }

  /** Pause everything while the tab is hidden to save battery. */
  suspend(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  /**
   * Decoded music is huge (2 minutes of full-rate sound is about 24 MB), so it is unpacked at half
   * the rate. The file has little above 10 kHz and plays quietly, so it sounds the same.
   */
  private async decode(data: ArrayBuffer, path: string) {
    const Offline = window.OfflineAudioContext;
    if (path.startsWith('music/') && Offline)
      try {
        return await new Offline(1, 1, 22050).decodeAudioData(data.slice(0));
      } catch {
        /* older browsers: full rate below */
      }
    return this.ctx!.decodeAudioData(data);
  }

  private load(path: string) {
    let p = this.loading.get(path);
    if (!p) {
      p = (async () => {
        try {
          const res = await fetch(url(path));
          const buf = await this.decode(await res.arrayBuffer(), path);
          this.buffers.set(path, buf);
          return buf;
        } catch (e) {
          console.warn(`Could not load sound ${path}`, e);
          return null;
        }
      })();
      this.loading.set(path, p);
    }
    return p;
  }

  private playBuffer(path: string, gain = 1, rate = 1, out?: AudioNode) {
    const buf = this.buffers.get(path);
    if (!this.ctx || !buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(out ?? this.sfxGain);
    src.start();
  }

  play(name: Sfx) {
    if (!this.ctx || this.sfxVol <= 0) return;
    // Don't stack the same sound within a few milliseconds (feels harsh).
    const now = performance.now();
    if (now - (this.lastPlayed.get(name) ?? 0) < 40) return;
    this.lastPlayed.set(name, now);
    const files = SFX_FILES[name];
    const file = files[Math.floor(Math.random() * files.length)];
    // A tiny random pitch change keeps repeated sounds (bites, taps) from feeling mechanical.
    this.playBuffer(`sfx/${file}`, GAIN[name] ?? 1, 0.96 + Math.random() * 0.08);
  }

  petSound(kind: string) {
    if (!this.ctx || this.sfxVol <= 0) return;
    this.playBuffer(`pets/${PET_FILES[kind] ?? PET_FILES.rabbit}`, 1, 0.97 + Math.random() * 0.06);
  }

  private async startMusic() {
    if (this.music || !this.ctx) return;
    const buf = await this.load('music/ukulele');
    if (!buf || !this.ctx || this.music) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.musicGain);
    src.start();
    this.music = src;
  }

  dispose() {
    this.music?.stop();
    this.music = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}

export const audio = new AudioEngine();

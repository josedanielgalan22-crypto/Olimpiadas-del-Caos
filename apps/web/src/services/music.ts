// Partitura original en corcheas. Las alturas son notas MIDI, los silencios son null.
export const tempos = { lobby: 108, race: 128, sprint: 160, celebration: 92 };
export type Theme = keyof typeof tempos | "silent";

const chords = [
  [41, 65, 69, 72, 76], [45, 64, 69, 72, 79],
  [38, 65, 69, 74, 77], [43, 62, 67, 71, 76],
] as const;
const bass = [40, 43, 38, 45, 40, 36, 38, 35];
const lead = [
  71, null, 76, 79, null, 78, 76, null, 74, 71, null, 67, 69, null, 71, 74,
  78, null, 74, null, 69, 74, 76, 78, 81, null, 76, 72, null, 71, 69, null,
  67, 71, 76, null, 79, null, 83, 81, 79, 76, null, 72, 76, null, 74, 72,
  69, null, 74, 78, 76, 74, null, 69, 71, 75, null, 78, 83, null, 75, null,
];

export function readMute(channel: "music" | "effects", fallback = false) {
  try {
    const raw = localStorage.getItem("caos.muted." + channel);
    if (raw === "true" || raw === "false") return raw === "true";
  } catch { /* Almacenamiento restringido. */ }
  return fallback;
}

export function saveMute(channel: "music" | "effects", muted: boolean) {
  try { localStorage.setItem("caos.muted." + channel, String(muted)); } catch { /* Solo esta sesión. */ }
}

// Una única ventana de planificación. El intervalo despierta al secuenciador,
// pero es el reloj de Web Audio el que determina el instante de cada nota.
export class ArcadeMusic {
  private ctx?: AudioContext;
  private bus?: { node: GainNode; voices: number };
  private timer?: ReturnType<typeof setInterval>;
  private theme: Theme = "silent";
  private hidden = false;
  private muted = false;
  private origin = 0;
  private step = 0;

  attach(ctx: AudioContext) {
    if (this.ctx === ctx) return;
    this.dispose();
    this.ctx = ctx;
    ctx.addEventListener?.("statechange", this.refresh);
    this.refresh();
  }

  dispose() {
    this.ctx?.removeEventListener?.("statechange", this.refresh);
    this.stop();
    this.ctx = undefined;
  }

  setTheme(theme: Theme) {
    if (theme === this.theme) return;
    const keepBeat = this.theme === "race" && theme === "sprint";
    this.stop();
    this.theme = theme;
    if (!keepBeat) this.step = 0;
    this.refresh();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.refresh();
  }

  observeVisibility(page: Document) {
    const change = () => { this.hidden = page.hidden; this.refresh(); };
    page.addEventListener("visibilitychange", change);
    change();
    return () => page.removeEventListener("visibilitychange", change);
  }

  duck(duration: number) {
    if (!this.bus || !this.ctx) return;
    const now = this.ctx.currentTime;
    const gain = this.bus.node.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(.26, now, .012);
    gain.setTargetAtTime(1, now + duration, .11);
  }

  private stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    if (this.ctx && this.bus) {
      // Silencio inmediato al ocultar o silenciar. En una transición de tema
      // las últimas notas se apagan y la última voz desconecta su salida.
      const { node, voices } = this.bus;
      if (!voices || this.hidden || this.muted || this.ctx.state !== "running") node.disconnect();
      else {
        const now = this.ctx.currentTime;
        node.gain.cancelScheduledValues(now);
        node.gain.setTargetAtTime(0, now, .025);
      }
      this.bus = undefined;
    }
  }

  private refresh = () => {
    const ctx = this.ctx;
    if (this.hidden || this.muted || this.theme === "silent" || ctx?.state !== "running") {
      this.stop();
      return;
    }
    if (this.timer !== undefined) return;
    this.bus = { node: ctx.createGain(), voices: 0 };
    this.bus.node.connect(ctx.destination);
    this.bus.node.gain.setValueAtTime(0, ctx.currentTime);
    this.bus.node.gain.setTargetAtTime(1, ctx.currentTime, .06);
    const delay = this.theme === "celebration" ? 1.45 : .035;
    this.origin = ctx.currentTime + delay - this.step * (30 / tempos[this.theme]);
    this.schedule();
    this.timer = setInterval(this.schedule, 40);
  };

  private schedule = () => {
    if (!this.ctx || !this.bus || this.theme === "silent") return;
    const now = this.ctx.currentTime;
    const beat = 30 / tempos[this.theme];
    // Saltar corcheas vencidas tras una pausa del hilo principal, sin ráfagas acumuladas.
    this.step = Math.max(this.step, Math.ceil((now - this.origin) / beat));
    while (this.origin + this.step * beat < now + .13) {
      this.playStep(this.ctx, this.bus, this.origin + this.step * beat, beat);
      this.step++;
    }
  };

  private playStep(ctx: AudioContext, bus: { node: GainNode; voices: number }, at: number, beat: number) {
    const note = (key: number, type: OscillatorType, volume: number, length: number, slide = false) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const end = at + length;
      osc.type = type;
      osc.frequency.setValueAtTime(440 * 2 ** ((key - 69) / 12), at);
      if (slide) osc.frequency.exponentialRampToValueAtTime(42, end);
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(volume, at + .009);
      env.gain.exponentialRampToValueAtTime(.0001, end);
      osc.connect(env);
      env.connect(bus.node);
      bus.voices++;
      osc.onended = () => {
        osc.disconnect();
        env.disconnect();
        if (--bus.voices === 0 && bus !== this.bus) bus.node.disconnect();
      };
      osc.start(at);
      osc.stop(end);
    };
    const bar = Math.floor(this.step / 8);
    const i = this.step % 8;
    if (this.theme === "lobby" || this.theme === "celebration") {
      const chord = chords[bar % chords.length]!;
      const calm = this.theme === "celebration";
      if (i === 0 || i === 4) note(chord[0] + (i ? 7 : 0), "triangle", calm ? .015 : .031, .45);
      const degree = [1, 2, 3, 0, 4, 3, 2, 0][i]!;
      if (degree && (!calm || i % 2 === 0)) note(chord[degree]!, "sine", calm ? .01 : .017, beat * 1.4);
      if (!calm && i === 7 && bar % 2) note(chord[1] + 12, "triangle", .013, .12);
      return;
    }
    const root = bass[bar % bass.length]!;
    if (i % 2 === 0) note(51, "sine", .033, .115, true);
    if (i !== 2 && i !== 6) note(root + (i % 2 ? 12 : 0), "triangle", .029, beat * .88);
    const pitch = lead[this.step % lead.length];
    if (pitch) note(pitch, "square", .008, beat * .95);
    if (this.theme === "sprint" && i % 2) note(root + 36, "triangle", .016, .112);
  }
}

export const music = new ArcadeMusic();

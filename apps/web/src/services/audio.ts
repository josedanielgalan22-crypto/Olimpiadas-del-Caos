// Un único contexto para toda la sala. Solo se crea durante un gesto del usuario.
let context: AudioContext | undefined;
const voices = new Set<OscillatorNode>();

export function unlockSounds() {
  if (typeof window === "undefined" || !window.AudioContext) return;
  try {
    context ??= new window.AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => {});
  } catch { /* La partida también funciona con el audio bloqueado. */ }
}

export function silenceSounds() {
  for (const voice of voices) voice.stop();
  voices.clear();
}

function tone(hz: number, volume: number, duration: number, delay = 0) {
  if (context?.state !== "running") return;
  const start = context.currentTime + delay;
  const voice = context.createOscillator();
  const envelope = context.createGain();
  voice.frequency.value = hz;
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(volume, start + .006);
  envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
  voice.connect(envelope);
  envelope.connect(context.destination);
  voices.add(voice);
  voice.onended = () => {
    voices.delete(voice);
    voice.disconnect();
    envelope.disconnect();
  };
  voice.start(start);
  voice.stop(start + duration);
}

export function playIntro() {
  tone(523.25, .055, .32);
  tone(659.25, .045, .34, .085);
  tone(784, .05, .46, .17);
}

export function playPower() {
  tone(320, .05, .035);
  tone(880, .075, .52);
  tone(1760, .018, .27, .008);
}

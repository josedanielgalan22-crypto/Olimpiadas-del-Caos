import { uiTheme } from "@olimpiadas/shared";

let context: AudioContext | undefined;
let unlocked = false;
let narration: AbortController | undefined;

function speech() {
  if (typeof window !== "undefined" && "speechSynthesis" in window && window.SpeechSynthesisUtterance) {
    return window.speechSynthesis;
  }
}

function utterance(text: string, synth: SpeechSynthesis) {
  const line = new SpeechSynthesisUtterance(text);
  line.lang = uiTheme.ttsConfig.lang;
  line.rate = uiTheme.ttsConfig.rate;
  // El catálogo puede tardar en cargar. Volvemos a consultarlo con cada carta.
  const voice = synth.getVoices().find(v => v.localService && v.lang === line.lang);
  if (voice) line.voice = voice;
  return line;
}

// Debe llamarse directamente en el gesto que abre la sala o activa el volumen.
export function unlockAudio() {
  try {
    if (window.AudioContext) {
      context ??= new AudioContext();
      if (context.state === "suspended") void context.resume().catch(() => {});
    }
  } catch { /* La síntesis también funciona sin AudioContext. */ }
  const synth = speech();
  if (!synth || unlocked) return;
  synth.resume();
  const silent = utterance(" ", synth);
  silent.volume = 0;
  synth.speak(silent);
  unlocked = true;
}

export function cancelSpeech() {
  narration?.abort();
  narration = undefined;
}

export function announceAthlete(athlete: { name: string; ttsSummary: string }, cardKey: string) {
  const synth = speech();
  if (!synth) return;
  // Invalida también las solicitudes de voz que aún esperan el bloqueo de otra pestaña.
  cancelSpeech();
  narration = new AbortController();
  const { signal } = narration;
  const speak = () => {
    if (signal.aborted) return;
    signal.onabort = () => synth.cancel();
    const line = utterance(athlete.name + ". " + athlete.ttsSummary, synth);
    return new Promise<void>(resolve => {
      const finish = () => {
        signal.removeEventListener("abort", finish);
        resolve();
      };
      line.onend = line.onerror = finish;
      signal.addEventListener("abort", finish, { once: true });
      synth.speak(line);
    });
  };
  // Dos pestañas de la misma sala comparten la salida de voz. Solo una narra la carta.
  // Si el navegador no ofrece Web Locks se conserva la síntesis normal.
  const locks = window.navigator?.locks;
  if (!locks) return void speak();
  void locks.request("caos.tts." + cardKey, { ifAvailable: true }, lock => lock ? speak() : undefined).catch(speak);
}

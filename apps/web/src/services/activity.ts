const intervalMs = 5_000;
const inputs = [
  "pointerdown", "pointermove", "touchstart", "touchmove", "wheel", "scroll",
  "keydown", "click", "gesturestart", "gesturechange",
];
const automaticScroll = new WeakMap<EventTarget, number>();

// El navegador también marca como isTrusted los scroll provocados por scrollTo.
// No confundir el seguimiento de la ficha ni el cambio de pantalla con un gesto.
export function scrollForGame(view: Window | HTMLElement, options: ScrollToOptions) {
  automaticScroll.set(view === window ? document : view, performance.now() + (options.behavior === "smooth" ? 1200 : 150));
  view.scrollTo(options);
}

interface Presence {
  playerId: () => string | undefined;
  dismiss: () => void;
  ping: () => boolean;
}

export function observeActivity({ playerId, dismiss, ping }: Presence) {
  let player: string | undefined;
  let nextPing = 0;
  let lastInput: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    lastInput = undefined;
  }

  // Un único envío diferido recoge el último gesto de una ráfaga. No hay latidos periódicos.
  function flush() {
    if (lastInput === undefined) return;
    const now = performance.now();
    if (document.visibilityState !== "visible" || player !== playerId() || now - lastInput > intervalMs + 500) {
      return cancel();
    }
    if (now < nextPing) {
      timer ??= setTimeout(() => {
        timer = undefined;
        flush();
      }, nextPing - now);
      return;
    }
    // Si la pestaña vuelve antes que el socket, reintentar al recuperar el mismo asiento.
    if (ping()) {
      nextPing = now + intervalMs;
      cancel();
    }
  }

  function activity(event: Event) {
    if (!event.isTrusted || document.visibilityState !== "visible") return;
    const id = playerId();
    if (!id) return;
    const now = performance.now();
    if (event.type === "scroll" && event.target && (automaticScroll.get(event.target) ?? 0) > now) return;
    if (player !== id) {
      cancel();
      player = id;
      nextPing = 0;
    }
    dismiss();
    lastInput = now;
    if (timer === undefined) flush();
  }

  function visibility(event: Event) {
    if (document.visibilityState === "visible") activity(event);
    else cancel();
  }

  // La captura también alcanza scroll de elementos anidados y gestos sobre diálogos.
  for (const type of inputs) window.addEventListener(type, activity, { capture: true, passive: true });
  document.addEventListener("visibilitychange", visibility);
  return {
    flush,
    dispose() {
      cancel();
      for (const type of inputs) window.removeEventListener(type, activity, true);
      document.removeEventListener("visibilitychange", visibility);
    },
  };
}

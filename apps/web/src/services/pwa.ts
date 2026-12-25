import { create } from "zustand";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallMode = "native" | "ios" | null;
const dismissedKey = "caos.install.dismissed";
export const useInstall = create<{ mode: InstallMode }>(() => ({ mode: null }));
const setMode = (mode: InstallMode) => useInstall.setState({ mode });
let deferred: InstallPrompt | undefined;
let dismissed = false;

export function dismissInstall() {
  dismissed = true;
  deferred = undefined;
  setMode(null);
  try { localStorage.setItem(dismissedKey, "1"); } catch { /* Preferencia solo en memoria. */ }
}

export async function installApp() {
  const request = deferred;
  if (!request) return;
  deferred = undefined;
  setMode(null);
  try {
    // Solo se puede consumir una vez y desde el gesto que abre el diálogo nativo.
    await request.prompt();
    if ((await request.userChoice).outcome === "dismissed") dismissInstall();
  } catch { /* Una nueva oportunidad llegará con el siguiente beforeinstallprompt. */ }
}

export function observeInstallation() {
  const display = window.matchMedia("(display-mode: standalone)");
  const nav = navigator as Navigator & { standalone?: boolean };
  const apple = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  const safari = apple && /Safari/.test(nav.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(nav.userAgent);
  let installed = false;
  try { dismissed = localStorage.getItem(dismissedKey) === "1"; } catch { dismissed = false; }

  function refresh() {
    if (installed || display.matches || nav.standalone || dismissed) {
      deferred = undefined;
      setMode(null);
    } else setMode(deferred ? "native" : safari ? "ios" : null);
  }
  function capture(event: Event) {
    event.preventDefault();
    deferred = event as InstallPrompt;
    refresh();
  }
  function complete() {
    installed = true;
    refresh();
  }
  refresh();
  window.addEventListener("beforeinstallprompt", capture);
  window.addEventListener("appinstalled", complete);
  display.addEventListener("change", refresh);
  return () => {
    window.removeEventListener("beforeinstallprompt", capture);
    window.removeEventListener("appinstalled", complete);
    display.removeEventListener("change", refresh);
    deferred = undefined;
    setMode(null);
  };
}

export async function registerWorker() {
  if (!import.meta.env.PROD || !window.isSecureContext || !("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  } catch (error) {
    console.warn("No se pudo activar la caché del estadio", error);
  }
}

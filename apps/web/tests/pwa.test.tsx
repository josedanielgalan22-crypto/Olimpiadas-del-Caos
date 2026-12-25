import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { InstallApp } from "../src/components/InstallApp.js";
import { dismissInstall, installApp, observeInstallation, useInstall } from "../src/services/pwa.js";

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));

it("publica un manifest instalable en la raíz y metadatos compatibles con iOS", () => {
  expect(manifest).toMatchObject({
    id: "/", name: "Olimpiadas del Caos", short_name: "Caos", lang: "es", start_url: "/", scope: "/",
    display: "standalone", orientation: "any", background_color: "#261464", theme_color: "#281578",
  });
  expect(page).toContain('rel="manifest" href="/manifest.webmanifest"');
  expect(page).toContain('name="theme-color" content="' + manifest.theme_color + '"');
  expect(page).toContain("viewport-fit=cover");
  for (const name of ["mobile-web-app-capable", "apple-mobile-web-app-capable",
    "apple-mobile-web-app-status-bar-style", "apple-mobile-web-app-title"]) expect(page).toContain('name="' + name + '"');
});

it("todos los iconos enlazados son PNG cuadrados del tamaño declarado", () => {
  expect(manifest.icons).toEqual([
    { src: "/icons/icon-192.png", sizes: "192x192", purpose: "any", type: "image/png" },
    { src: "/icons/icon-512.png", sizes: "512x512", purpose: "any", type: "image/png" },
    { src: "/icons/icon-maskable-512.png", sizes: "512x512", purpose: "maskable", type: "image/png" },
  ]);
  const apple = "/icons/apple-touch-icon.png";
  expect(page).toContain('rel="apple-touch-icon" sizes="180x180" href="' + apple + '"');
  for (const { src, sizes } of [...manifest.icons, { src: apple, sizes: "180x180" }]) {
    const png = readFileSync(new URL("../public" + src, import.meta.url));
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.readUInt32BE(16) + "x" + png.readUInt32BE(20)).toBe(sizes);
  }
});

let stop: (() => void) | undefined;
const ios = { userAgent: "iPhone Version/18.0 Mobile Safari/604.1", standalone: false };
const view = () => renderToStaticMarkup(<InstallApp mode={useInstall.getState().mode}/>);
function setup(nav = { userAgent: "Chrome", standalone: false }, standalone = false) {
  const display = Object.assign(new EventTarget(), { matches: standalone });
  const win = Object.assign(new EventTarget(), { matchMedia: () => display });
  vi.stubGlobal("window", win);
  vi.stubGlobal("navigator", nav);
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
  });
  stop = observeInstallation();
  const offer = (outcome: "accepted" | "dismissed") => {
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn().mockResolvedValue(undefined), userChoice: Promise.resolve({ outcome }),
    });
    win.dispatchEvent(event);
    return event;
  };
  return { win, display, offer };
}
afterEach(() => {
  stop?.();
  vi.unstubAllGlobals();
});

it("difiere el diálogo hasta el clic, consume el evento una vez y se oculta tras instalar", async () => {
  const { win, offer } = setup();
  expect(view()).toBe("");
  const event = offer("accepted");
  expect(event.defaultPrevented).toBe(true);
  expect(event.prompt).not.toHaveBeenCalled();
  expect(view()).toContain("Instalar app");
  await installApp();
  await installApp();
  expect(event.prompt).toHaveBeenCalledTimes(1);
  win.dispatchEvent(new Event("appinstalled"));
  offer("accepted");
  expect(view()).toBe("");
});

it("recuerda el rechazo del diálogo nativo y el cierre explícito en Safari", async () => {
  const { offer } = setup();
  offer("dismissed");
  await installApp();
  stop?.();
  stop = observeInstallation();
  offer("accepted");
  expect(view()).toBe("");
  stop();
  setup(ios);
  expect(useInstall.getState().mode).toBe("ios");
  expect(view()).toContain("Instalar app");
  dismissInstall();
  stop();
  stop = observeInstallation();
  expect(view()).toBe("");
});

it("oculta la invitación en standalone en iOS y escritorio, incluso si cambia el modo", () => {
  const { display, offer } = setup(ios);
  display.matches = true;
  display.dispatchEvent(new Event("change"));
  offer("accepted");
  expect(view()).toBe("");
  stop?.();
  setup({ ...ios, standalone: true });
  expect(view()).toBe("");
  stop?.();
  setup(undefined, true).offer("accepted");
  expect(view()).toBe("");
});

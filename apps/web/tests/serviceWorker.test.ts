import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const origin = "https://estadio.test";
const script = "/assets/index-0K9n7abD.js";
const css = "/assets/index-4sjUo9_t.css";
const athlete = "/assets/athletes/ath_01.png";
const icon = "/icons/icon-192.png";
const active = "olimpiadas-caos-app-v2";
const art = "olimpiadas-caos-art";

// Ejecutar el script público real, con los datos que inyectaría Vite y dos cachés de prueba.
function worker() {
  const handlers: Record<string, (event: unknown) => void> = {};
  const wait: Promise<unknown>[] = [];
  const waitUntil = (promise: Promise<unknown>) => wait.push(promise);
  const settle = async () => { await Promise.all(wait.splice(0)); };
  const path = (key: string | Request) => typeof key === "string" ? key : key.url.slice(origin.length);
  const store = () => {
    const entries = new Map<string, Response>();
    return {
      entries,
      keys: async () => [...entries.keys()].map(k => new Request(origin + k)),
      addAll: async (requests: Request[]) => {
        for (const r of requests) entries.set(path(r), new Response("instalado"));
      },
      match: async (key: string | Request) => entries.get(path(key))?.clone(),
      put: async (key: string | Request, response: Response) => entries.set(path(key), response),
      delete: async (key: Request) => entries.delete(path(key)),
    };
  };
  const app = store(), media = store();
  const caches = {
    keys: async () => [active, art, "olimpiadas-caos-app-v1", "otra-aplicacion"],
    delete: vi.fn(),
    open: async (name: string) => name === active ? app : media,
  };
  const self = {
    location: { origin }, CAOS_BUILD: { version: "v2", shell: [script, css], images: { [athlete]: "new", [icon]: "ico" } },
    addEventListener: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler; },
    clients: { claim: vi.fn() }, skipWaiting: vi.fn(),
  };
  const network = vi.fn(async () => new Response("red", { headers: { "content-type": "image/png" } }));
  class RelativeRequest extends Request {
    constructor(url: string, options?: RequestInit) { super(new URL(url, origin), options); }
  }
  runInNewContext(source, { self, caches, fetch: network, URL, Request: RelativeRequest, Response });
  function dispatch(url: string, init: RequestInit = {}, mode = "cors") {
    const req = new RelativeRequest(url, init);
    const respondWith = vi.fn<(response: Promise<Response>) => void>();
    handlers.fetch!({ request: { url: req.url, headers: req.headers, method: req.method, mode }, respondWith, waitUntil });
    return respondWith.mock.calls[0]?.[0];
  }
  async function lifecycle(type: "install" | "activate") {
    handlers[type]!({ waitUntil });
    await settle();
  }
  return { dispatch, network, app, media, caches, self, lifecycle, settle };
}

it("no llama a respondWith para Socket.io, upgrades, estado, escrituras o recursos externos", () => {
  const { dispatch, network } = worker();
  for (const path of ["/socket.io", "/socket.io/?transport=polling", "/api", "/api/estado", "/health",
    "/health/live", "/estado", "/assets/desconocido.js", "https://otro.test" + athlete, "wss://estadio.test/socket.io/"]) {
    expect(dispatch(path)).toBeUndefined();
    expect(dispatch(path, {}, "navigate")).toBeUndefined();
  }
  expect(dispatch("/", {}, "websocket")).toBeUndefined();
  expect(dispatch(script, { headers: { upgrade: "websocket" } })).toBeUndefined();
  expect(dispatch(athlete, { method: "POST" })).toBeUndefined();
  expect(dispatch("/", { method: "POST" }, "navigate")).toBeUndefined();
  expect(dispatch(icon, { headers: { range: "bytes=0-9" } })).toBeUndefined();
  expect(network).not.toHaveBeenCalled();
});

it("instala solo la interfaz, reutiliza las imágenes y elimina versiones obsoletas sin borrar otras aplicaciones", async () => {
  const { app, media, caches, self, lifecycle } = worker();
  await lifecycle("install");
  expect([...app.entries.keys()]).toEqual(["/", script, css]);
  expect(self.skipWaiting).toHaveBeenCalledOnce();
  media.entries.set(athlete + "?v=old", new Response("anterior"));
  media.entries.set(icon + "?v=ico", new Response("conservar"));
  await lifecycle("activate");
  expect(caches.delete).toHaveBeenCalledExactlyOnceWith("olimpiadas-caos-app-v1");
  expect([...media.entries.keys()]).toEqual([icon + "?v=ico"]);
  expect(self.clients.claim).toHaveBeenCalledOnce();
});

it.each([athlete, icon, script, css])("usa la caché tras la primera petición de %s", async path => {
  const { dispatch, settle, network } = worker();
  for (let i = 0; i < 2; i++) {
    expect(await (await dispatch(path))!.text()).toBe("red");
    await settle();
  }
  expect(network).toHaveBeenCalledOnce();
});

it("no guarda errores de despliegue ni HTML en lugar de una ilustración", async () => {
  const { dispatch, network, media } = worker();
  network.mockResolvedValueOnce(new Response("", { status: 404 }))
    .mockResolvedValueOnce(new Response("error", { headers: { "content-type": "text/html" } }));
  await dispatch(athlete);
  await dispatch(athlete);
  expect(media.entries.size).toBe(0);
});

it("prioriza HTML nuevo, mantiene el último conjunto completo y ofrece una vista offline si faltan archivos", async () => {
  const { dispatch, network, lifecycle, app } = worker();
  const navigate = () => dispatch("/", {}, "navigate")!;
  await lifecycle("install");
  expect(await (await navigate()).text()).toBe("red");
  expect(network).toHaveBeenCalledWith(expect.anything(), { cache: "no-store" });
  network.mockRejectedValue(new Error("sin red"));
  expect(await (await navigate()).text()).toBe("instalado");
  app.entries.delete(script);
  expect(await (await navigate()).text()).toContain("Sin conexión — vuelve a conectarte para entrar al estadio");
});

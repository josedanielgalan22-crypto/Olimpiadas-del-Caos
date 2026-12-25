import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const backend = "http://127.0.0.1:" + (process.env.PORT ?? 3000);

// La versión depende del contenido final, incluso cuando Render solo cambia una ilustración.
// Las huellas individuales permiten conservar el resto del álbum entre despliegues.
function pwaBuild(): Plugin {
  return {
    name: "caos-pwa",
    apply: "build",
    async writeBundle({ dir }, bundle) {
      if (!dir) return;
      const shell = Object.keys(bundle).filter(name => /\.(js|css)$/.test(name)).sort().map(name => "/" + name);
      const paths = ["/assets/estadio.png", "/icon.svg"];
      for (const folder of ["icons", "assets/athletes"]) {
        const names = await readdir(join(dir, folder));
        for (const name of names.filter(n => n.endsWith(".png")).sort()) paths.push("/" + folder + "/" + name);
      }
      const images: Record<string, string> = {};
      for (const path of paths) {
        const bytes = await readFile(join(dir, path));
        images[path] = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      }
      const worker = join(dir, "sw.js");
      const source = await readFile(worker, "utf8");
      const version = createHash("sha256").update(source).update(JSON.stringify({ shell, images }))
        .update(await readFile(join(dir, "index.html"))).update(await readFile(join(dir, "manifest.webmanifest")))
        .digest("hex").slice(0, 16);
      await writeFile(worker, "self.CAOS_BUILD = " + JSON.stringify({ version, shell, images }) + ";\n" + source);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pwaBuild()],
  build: {
    rollupOptions: { output: { manualChunks: { validation: ["zod"] } } },
  },
  server: {
    host: true,
    proxy: {
      "/socket.io": { target: backend, ws: true },
      "/health": { target: backend },
    },
  },
});

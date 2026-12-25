import { Download, Share, SquarePlus, X } from "lucide-react";
import { useState } from "react";
import { dismissInstall, installApp, type InstallMode } from "../services/pwa.js";
import { Modal } from "./ui.js";

export function InstallApp({ mode }: { mode: InstallMode }) {
  const [guide, showGuide] = useState(false);
  if (!mode) return null;
  const close = () => showGuide(false);
  return <div className="install-app">
    <button type="button" onClick={() => mode === "ios" ? showGuide(true) : void installApp()}>
      <Download size={17}/>Instalar app
    </button>
    <button type="button" onClick={dismissInstall} aria-label="Descartar instalación"><X size={16}/></button>
    {guide && mode === "ios" && <Modal title="Instalar app" close={close}>
      <img src="/icons/apple-touch-icon.png" alt="" width="68" height="68"/>
      <h2>Instalar app</h2>
      <ol className="install-steps">
        <li><Share/> <span>1. Pulsa <b>Compartir</b> en Safari.</span></li>
        <li><SquarePlus/> <span>2. Elige <b>Añadir a pantalla de inicio</b> y confirma.</span></li>
      </ol>
      <button className="button gold" onClick={close}>Entendido</button>
      <button className="text-button" onClick={dismissInstall}>No volver a mostrar</button>
    </Modal>}
  </div>;
}

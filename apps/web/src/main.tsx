import { createRoot } from "react-dom/client";
import { MotionConfig } from "framer-motion";
import "@fontsource/lilita-one/latin-400.css";
import "@fontsource-variable/nunito";
import "./styles.css";
import "./stadium.css";
import "./effects.css";
import "./dice.css";
import "./presentation.css";
import "./podium.css";
import "./content.css";
import "./social.css";
import "./pwa.css";
import "./progression.css";
import { startSoundtrack } from "./services/soundtrack.js";
import { App } from "./App.js";
import { connect } from "./store/gameStore.js";
import { observeInstallation, registerWorker } from "./services/pwa.js";

const stopInstallation = observeInstallation();
void registerWorker();
const dispose = connect();
const stopSoundtrack = startSoundtrack();
if (import.meta.hot) import.meta.hot.dispose(() => { stopSoundtrack(); dispose(); stopInstallation(); });
createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user"><App /></MotionConfig>,
);

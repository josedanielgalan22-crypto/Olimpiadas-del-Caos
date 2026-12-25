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
import { App } from "./App.js";
import { connect } from "./store/gameStore.js";

const dispose = connect();
if (import.meta.hot) import.meta.hot.dispose(dispose);
createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user"><App /></MotionConfig>,
);

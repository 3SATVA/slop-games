import "./style.css";
import { Game } from "./game.ts";

const status = document.getElementById("status");

try {
  const game = new Game();
  game.startLoop();
  void game.init();
} catch (error) {
  const message = error instanceof Error ? error.message : "This browser could not start WebGL.";
  if (status) status.textContent = message;
  console.error(error);
}

import { TUNE } from "./tune.ts";

export type Control = {
  throttle: number;
  turn: number;
  pitch: number;
  roll: number;
  boost: boolean;
  jump: boolean;
  fire: boolean;
  reset: boolean;
  pointerX: number;
  pointerY: number;
};

export class Input {
  private keys = new Set<string>();
  private fireQueued = false;
  private jumpQueued = false;
  private jumpAt = 0;
  private resetQueued = false;
  private pauseQueued = false;
  private pointerX = 0;
  private pointerY = 0;
  canvas: HTMLCanvasElement | null = null;

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.pointerX = window.innerWidth * 0.5;
    this.pointerY = window.innerHeight * 0.5;

    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      if (e.code === "Space") e.preventDefault();
      this.keys.add(e.code);
      if (e.code === "Space") {
        this.jumpQueued = true;
        this.jumpAt = performance.now();
      }
      if (e.code === "KeyR") this.resetQueued = true;
      if (e.code === "Escape") this.pauseQueued = true;
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener("blur", () => {
      this.keys.clear();
    });

    window.addEventListener("mousemove", (e) => {
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
    });

    canvas.addEventListener("mousedown", (e) => {
      if (e.button === 0) this.fireQueued = true;
    });

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** One-shot edges are consumed. Jump stays latched until the tank takes it or it expires. */
  read(airborne: boolean): Control {
    const w = this.keys.has("KeyW");
    const s = this.keys.has("KeyS");
    const a = this.keys.has("KeyA");
    const d = this.keys.has("KeyD");
    const boost = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");

    let jump = false;
    if (this.jumpQueued) {
      if (performance.now() - this.jumpAt > TUNE.jumpBuffer * 1000) this.jumpQueued = false;
      else jump = true;
    }

    const control: Control = {
      throttle: airborne ? 0 : (w ? 1 : 0) - (s ? 1 : 0),
      turn: (a ? 1 : 0) - (d ? 1 : 0),
      pitch: airborne ? (s ? 1 : 0) - (w ? 1 : 0) : 0,
      roll: (this.keys.has("KeyQ") ? 1 : 0) - (this.keys.has("KeyE") ? 1 : 0),
      boost,
      jump,
      fire: this.fireQueued,
      reset: this.resetQueued,
      pointerX: this.pointerX,
      pointerY: this.pointerY,
    };

    this.fireQueued = false;
    this.resetQueued = false;
    return control;
  }

  takePause(): boolean {
    const pause = this.pauseQueued;
    this.pauseQueued = false;
    return pause;
  }

  consumeJump(): void {
    this.jumpQueued = false;
  }
}

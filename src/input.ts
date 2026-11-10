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
  recenter: boolean;
  lookX: number;
  lookY: number;
  arrowYaw: number;
  arrowPitch: number;
};

export class Input {
  private keys = new Set<string>();
  private dx = 0;
  private dy = 0;
  private fireQueued = false;
  private jumpQueued = false;
  private jumpAt = 0;
  private resetQueued = false;
  private recenterQueued = false;
  private dragging = false;
  canvas: HTMLCanvasElement | null = null;

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;

    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      this.keys.add(e.code);
      if (e.code === "Space") {
        this.jumpQueued = true;
        this.jumpAt = performance.now();
      }
      if (e.code === "KeyR") this.resetQueued = true;
      if (e.code === "KeyC") this.recenterQueued = true;
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener("blur", () => {
      this.keys.clear();
      this.dragging = false;
    });

    document.addEventListener("mousemove", (e) => {
      const locked = document.pointerLockElement === canvas;
      if (locked || this.dragging) {
        this.dx += e.movementX;
        this.dy += e.movementY;
      }
    });

    canvas.addEventListener("mousedown", (e) => {
      if (e.button === 0) this.fireQueued = true;
      if (e.button === 2) this.dragging = true;
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button === 2) this.dragging = false;
    });

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** Mouse deltas are consumed. Jump stays latched until the tank takes it or it expires. */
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
      recenter: this.recenterQueued,
      lookX: this.dx,
      lookY: this.dy,
      arrowYaw: (this.keys.has("ArrowRight") ? 1 : 0) - (this.keys.has("ArrowLeft") ? 1 : 0),
      arrowPitch: (this.keys.has("ArrowDown") ? 1 : 0) - (this.keys.has("ArrowUp") ? 1 : 0),
    };

    this.dx = 0;
    this.dy = 0;
    this.fireQueued = false;
    this.resetQueued = false;
    this.recenterQueued = false;
    return control;
  }

  consumeJump(): void {
    this.jumpQueued = false;
  }
}

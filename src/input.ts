import { TUNE } from "./tune.ts";
import { clamp } from "./util.ts";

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

const STICK_RADIUS = 68;
const STICK_DEAD = 0.22;

type Zone = "stick" | "aim" | "jump" | "boost" | "roll-l" | "roll-r" | "reset" | "pause";

/**
 * Phones, tablets, and desktop-site touchscreens. Primary-pointer queries miss
 * iPads and some Androids that report a fine mouse even though a finger is there.
 */
export function prefersTouch(): boolean {
  const anyCoarse = window.matchMedia("(any-pointer: coarse)").matches;
  const ontouch = "ontouchstart" in window;
  return navigator.maxTouchPoints > 0 || anyCoarse || ontouch;
}

export class Input {
  private keys = new Set<string>();
  private fireQueued = false;
  private jumpQueued = false;
  private jumpAt = 0;
  private resetQueued = false;
  private pauseQueued = false;
  private pointerX = 0;
  private pointerY = 0;
  private ignoreMouse = false;
  private touchLayout = false;
  private touchFire = false;
  private touchBoost = false;
  private stickTurn = 0;
  private stickThrottle = 0;
  private stickPitch = 0;
  private pointers = new Map<number, Zone>();
  private stickPointer = -1;
  private aimPointer = -1;
  private lastTapEnd = 0;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private onTouchLayout: (() => void) | null = null;
  private touchRoot: HTMLElement | null = null;
  private stickEl: HTMLElement | null = null;
  private knobEl: HTMLElement | null = null;
  canvas: HTMLCanvasElement | null = null;

  attach(canvas: HTMLCanvasElement, onTouchLayout?: () => void): void {
    this.canvas = canvas;
    this.onTouchLayout = onTouchLayout ?? null;
    this.pointerX = window.innerWidth * 0.5;
    this.pointerY = window.innerHeight * 0.5;
    this.touchRoot = document.getElementById("touch-ui");
    this.stickEl = document.getElementById("stick");
    this.knobEl = document.getElementById("stick-knob");

    if (prefersTouch()) this.enableTouchLayout();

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

    const releaseAll = () => {
      this.keys.clear();
      this.releaseTouches();
    };
    window.addEventListener("blur", releaseAll);
    window.addEventListener("pointerup", (e) => this.onPointerUp(e));
    window.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) releaseAll();
    });

    window.addEventListener("mousemove", (e) => {
      if (this.ignoreMouse) return;
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
    });

    canvas.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || this.ignoreMouse) return;
      this.fireQueued = true;
    });

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    const root = this.touchRoot;
    if (root) {
      root.addEventListener("pointerdown", (e) => this.onPointerDown(e));
      root.addEventListener("pointermove", (e) => this.onPointerMove(e));
      root.addEventListener("pointerup", (e) => this.onPointerUp(e));
      root.addEventListener("pointercancel", (e) => this.onPointerUp(e));
      root.addEventListener("contextmenu", (e) => e.preventDefault());
    }

    const blockGesture = (e: Event) => e.preventDefault();
    document.addEventListener("touchstart", (e) => {
      e.preventDefault();
      if (!this.touchLayout) this.enableTouchLayout();
    }, { capture: true, passive: false });
    document.addEventListener("touchmove", blockGesture, { capture: true, passive: false });
    document.addEventListener("touchend", (e) => this.blockDoubleTap(e), { capture: true, passive: false });
    document.addEventListener("gesturestart", blockGesture, { capture: true, passive: false });
    document.addEventListener("gesturechange", blockGesture, { capture: true, passive: false });
    document.addEventListener("gestureend", blockGesture, { capture: true, passive: false });
    document.addEventListener("dblclick", blockGesture, { capture: true });
    document.addEventListener("wheel", (e) => {
      if (e.ctrlKey) e.preventDefault();
    }, { capture: true, passive: false });

    window.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
      this.ignoreMouse = true;
      if (!this.touchLayout) this.enableTouchLayout();
    });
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

    const keyThrottle = airborne ? 0 : (w ? 1 : 0) - (s ? 1 : 0);
    const keyPitch = airborne ? (s ? 1 : 0) - (w ? 1 : 0) : 0;
    const stickThrottle = airborne ? 0 : this.stickThrottle;
    const stickPitch = airborne ? this.stickPitch : 0;

    const control: Control = {
      throttle: clamp(keyThrottle + stickThrottle, -1, 1),
      turn: clamp((a ? 1 : 0) - (d ? 1 : 0) + this.stickTurn, -1, 1),
      pitch: clamp(keyPitch + stickPitch, -1, 1),
      roll: clamp((this.keys.has("KeyQ") ? 1 : 0) - (this.keys.has("KeyE") ? 1 : 0) + this.touchRoll(), -1, 1),
      boost: boost || this.touchBoost,
      jump,
      fire: this.fireQueued || this.touchFire,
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
    if (pause) this.releaseTouches();
    return pause;
  }

  consumeJump(): void {
    this.jumpQueued = false;
  }

  private enableTouchLayout(): void {
    if (this.touchLayout) return;
    this.touchLayout = true;
    document.body.classList.add("touch");
    this.onTouchLayout?.();
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.pointerType === "mouse") return;
    if (menuChrome(e.target)) return;
    const zone = zoneOf(e.target);
    if (!zone) return;
    e.preventDefault();
    this.ignoreMouse = true;
    this.enableTouchLayout();
    if (zone === "stick" && this.stickPointer !== -1) return;
    if (zone === "aim" && this.aimPointer !== -1) return;
    this.pointers.set(e.pointerId, zone);
    try {
      this.touchRoot?.setPointerCapture(e.pointerId);
    } catch {
      // Some browsers reject capture for a pointer that is already active elsewhere.
    }
    const el = e.target instanceof Element ? e.target.closest("button") : null;
    el?.classList.add("held");
    if (zone === "stick") {
      this.stickPointer = e.pointerId;
      this.stickOriginX = e.clientX;
      this.stickOriginY = e.clientY;
      this.placeStick(0, 0);
    } else if (zone === "aim") {
      this.aimPointer = e.pointerId;
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      this.touchFire = true;
      this.fireQueued = true;
    } else if (zone === "jump") {
      this.jumpQueued = true;
      this.jumpAt = performance.now();
    } else if (zone === "boost") {
      this.touchBoost = true;
    } else if (zone === "reset") {
      this.resetQueued = true;
    } else if (zone === "pause") {
      this.pauseQueued = true;
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const zone = this.pointers.get(e.pointerId);
    if (!zone) return;
    e.preventDefault();
    if (zone === "stick") {
      const dx = e.clientX - this.stickOriginX;
      const dy = e.clientY - this.stickOriginY;
      const mag = Math.hypot(dx, dy);
      const scale = mag > STICK_RADIUS ? STICK_RADIUS / mag : 1;
      const cx = dx * scale;
      const cy = dy * scale;
      this.placeStick(cx, cy);
      let nx = cx / STICK_RADIUS;
      let ny = cy / STICK_RADIUS;
      if (Math.hypot(nx, ny) < STICK_DEAD) {
        nx = 0;
        ny = 0;
      }
      this.stickTurn = -nx;
      this.stickThrottle = -ny;
      this.stickPitch = ny;
    } else if (zone === "aim") {
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
    }
  }

  private onPointerUp(e: PointerEvent): void {
    const zone = this.pointers.get(e.pointerId);
    if (!zone) return;
    this.pointers.delete(e.pointerId);
    const el = e.target instanceof Element ? e.target.closest("button") : null;
    el?.classList.remove("held");
    if (zone === "stick") {
      this.stickPointer = -1;
      this.stickTurn = 0;
      this.stickThrottle = 0;
      this.stickPitch = 0;
      if (this.stickEl) this.stickEl.hidden = true;
    } else if (zone === "aim") {
      this.aimPointer = -1;
      this.touchFire = false;
    } else if (zone === "boost") {
      this.touchBoost = this.zoneHeld("boost");
    }
  }

  /** A second tap inside 300ms is the iOS double-tap zoom gesture. */
  private blockDoubleTap(e: TouchEvent): void {
    const now = performance.now();
    if (now - this.lastTapEnd < 300) e.preventDefault();
    this.lastTapEnd = now;
  }

  private zoneHeld(zone: Zone): boolean {
    for (const value of this.pointers.values()) {
      if (value === zone) return true;
    }
    return false;
  }

  private touchRoll(): number {
    const left = this.zoneHeld("roll-l");
    const right = this.zoneHeld("roll-r");
    return (left ? 1 : 0) - (right ? 1 : 0);
  }

  private placeStick(dx: number, dy: number): void {
    const stick = this.stickEl;
    const knob = this.knobEl;
    if (!stick || !knob) return;
    stick.hidden = false;
    stick.style.left = `${this.stickOriginX}px`;
    stick.style.top = `${this.stickOriginY}px`;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  releaseTouches(): void {
    this.pointers.clear();
    this.stickPointer = -1;
    this.aimPointer = -1;
    this.stickTurn = 0;
    this.stickThrottle = 0;
    this.stickPitch = 0;
    this.touchFire = false;
    this.touchBoost = false;
    if (this.stickEl) this.stickEl.hidden = true;
    this.touchRoot?.querySelectorAll(".held").forEach((el) => el.classList.remove("held"));
  }
}

function menuChrome(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("#overlay, #hangar, #rotate-lock"));
}

function zoneOf(target: EventTarget | null): Zone | null {
  if (!(target instanceof Element)) return null;
  const zone = target.closest("[data-zone]")?.getAttribute("data-zone");
  if (
    zone === "stick" || zone === "aim" || zone === "jump" ||
    zone === "boost" || zone === "roll-l" || zone === "roll-r" || zone === "reset" || zone === "pause"
  ) {
    return zone;
  }
  return null;
}

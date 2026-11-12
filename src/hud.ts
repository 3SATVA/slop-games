const ARC = 2 * Math.PI * 22;

function must<T extends Element>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as unknown as T;
}

export class Hud {
  private overlay = must<HTMLDivElement>("overlay");
  private hud = must<HTMLDivElement>("hud");
  private title = must<HTMLHeadingElement>("title");
  private lede = must<HTMLParagraphElement>("lede");
  private ledeTouch = must<HTMLParagraphElement>("lede-touch");
  private controls = must<HTMLUListElement>("control-list");
  private controlsTouch = must<HTMLUListElement>("control-list-touch");
  private button = must<HTMLButtonElement>("start");
  private status = must<HTMLParagraphElement>("status");
  private speed = must<HTMLSpanElement>("speed-value");
  private state = must<HTMLDivElement>("speed-state");
  private boost = must<HTMLDivElement>("boost-fill");
  private boostBlock = must<HTMLDivElement>("boost-block");
  private kills = must<HTMLElement>("kill-count");
  private arc = must<SVGCircleElement>("reload-arc");
  private reticle = must<HTMLDivElement>("reticle-wrap");
  private gun = must<HTMLDivElement>("gun-mark");
  private hit = must<HTMLDivElement>("hit-mark");
  private vignette = must<HTMLDivElement>("vignette");
  private toastEl = must<HTMLDivElement>("toast");
  private hopEl = must<HTMLDivElement>("hop");
  private speedLines = must<HTMLDivElement>("speed-lines");
  private hint = must<HTMLParagraphElement>("hint");
  private hintTouch = must<HTMLParagraphElement>("hint-touch");
  private toastTimer = 0;
  private hintTimer = 0;
  private screen: "loading" | "menu" | "paused" | "play" | "error" = "loading";

  constructor() {
    this.arc.style.strokeDasharray = `${ARC}`;
    this.arc.style.strokeDashoffset = "0";
  }

  onStart(handler: () => void): void {
    this.button.addEventListener("click", handler);
    this.button.addEventListener("pointerup", (e) => {
      if (e.pointerType === "mouse") return;
      handler();
    });
  }

  showLoading(): void {
    this.screen = "loading";
    document.body.classList.remove("playing", "airborne");
    this.overlay.hidden = false;
    this.overlay.classList.remove("paused");
    this.hud.hidden = true;
    this.title.textContent = "Bolt Hull";
    this.setIntro(true);
    this.button.disabled = true;
    this.button.textContent = "Loading tank…";
  }

  showMenu(note: string): void {
    this.screen = "menu";
    document.body.classList.remove("playing", "airborne");
    this.overlay.hidden = false;
    this.overlay.classList.remove("paused");
    this.hud.hidden = true;
    this.title.textContent = "Bolt Hull";
    this.setIntro(true);
    this.button.disabled = false;
    this.button.textContent = this.touch() ? "Tap to start" : "Enter arena";
    this.status.textContent = note;
  }

  showPaused(): void {
    this.screen = "paused";
    document.body.classList.remove("playing", "airborne");
    this.overlay.hidden = false;
    this.overlay.classList.add("paused");
    this.title.textContent = "Paused";
    this.setIntro(false);
    this.button.disabled = false;
    this.button.textContent = "Resume";
    this.status.textContent = this.touch()
      ? "Tap resume. Tap the right side to aim and fire."
      : "Click resume. The cursor aims the gun.";
  }

  showPlay(): void {
    this.screen = "play";
    document.body.classList.add("playing");
    this.overlay.hidden = true;
    this.hud.hidden = false;
    this.hint.classList.remove("dim");
    this.hintTouch.classList.remove("dim");
    this.hintTimer = 12;
  }

  showError(message: string): void {
    this.screen = "error";
    document.body.classList.remove("playing", "airborne");
    this.overlay.hidden = false;
    this.button.disabled = true;
    this.button.textContent = "Could not start";
    this.status.textContent = message;
  }

  noteTouch(): void {
    if (this.screen === "menu") this.button.textContent = "Tap to start";
    if (this.screen === "paused") this.status.textContent = "Tap resume. Tap the right side to aim and fire.";
  }

  setAirborne(airborne: boolean): void {
    document.body.classList.toggle("airborne", airborne);
  }

  setHop(chain: number, speedLines: boolean): void {
    if (chain <= 0) {
      this.hopEl.hidden = true;
      this.hopEl.classList.remove("show");
      this.speedLines.classList.remove("on");
      return;
    }
    const text = `HOP x${chain}`;
    const changed = this.hopEl.textContent !== text;
    this.hopEl.hidden = false;
    this.hopEl.textContent = text;
    if (changed) {
      this.hopEl.classList.remove("show");
      void this.hopEl.offsetWidth;
      this.hopEl.classList.add("show");
    }
    this.speedLines.classList.toggle("on", speedLines);
  }

  update(
    dt: number,
    speedKmh: number,
    modeLabel: string,
    fuel: number,
    reloadReady: number,
    kills: number,
  ): void {
    this.speed.textContent = String(speedKmh);
    this.state.textContent = modeLabel;
    const fuelPct = Math.max(0, Math.min(1, fuel / 100));
    this.boost.style.transform = `scaleX(${fuelPct})`;
    this.boostBlock.classList.toggle("low", fuelPct < 0.2);
    this.boostBlock.classList.toggle("hot", fuelPct > 0.95);
    const ready = Math.max(0, Math.min(1, reloadReady));
    this.arc.style.strokeDashoffset = `${ARC * (1 - ready)}`;
    this.kills.textContent = String(kills);
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove("show");
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) {
        this.hint.classList.add("dim");
        this.hintTouch.classList.add("dim");
      }
    }
  }

  private touch(): boolean {
    return document.body.classList.contains("touch");
  }

  private setIntro(show: boolean): void {
    this.lede.hidden = !show;
    this.ledeTouch.hidden = !show;
    this.controls.hidden = !show;
    this.controlsTouch.hidden = !show;
  }

  setAim(x: number, y: number): void {
    this.reticle.style.left = `${x}px`;
    this.reticle.style.top = `${y}px`;
    this.hit.style.left = `${x}px`;
    this.hit.style.top = `${y}px`;
  }

  setGunMark(x: number, y: number, visible: boolean): void {
    if (!visible) {
      this.gun.hidden = true;
      return;
    }
    this.gun.hidden = false;
    this.gun.style.transform = `translate(${x}px, ${y}px) rotate(45deg)`;
  }

  flashHit(): void {
    this.hit.classList.remove("on");
    this.vignette.classList.remove("flash");
    void this.hit.offsetWidth;
    this.hit.classList.add("on");
    this.vignette.classList.add("flash");
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add("show");
    this.toastTimer = 1.35;
  }
}

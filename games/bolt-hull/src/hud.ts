import type { TestMap } from "./maps.ts";
import { TANKS, tankById, type Garage } from "./tanks.ts";
import { TUNE } from "./tune.ts";

const ARC = 2 * Math.PI * 22;

function must<T extends Element>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as unknown as T;
}

/**
 * Touchstart is cancelled so the page cannot zoom, which also swallows the
 * synthesized click. Touch and pen activate on pointerup. A mouse click still
 * uses click, and a following click after a touch is ignored.
 */
function onTap(el: HTMLElement, handler: () => void): void {
  let fromPointer = false;
  el.addEventListener("pointerup", (e) => {
    if (e.pointerType === "mouse") return;
    if (el instanceof HTMLButtonElement && el.disabled) return;
    fromPointer = true;
    handler();
    window.setTimeout(() => {
      fromPointer = false;
    }, 400);
  });
  el.addEventListener("click", () => {
    if (fromPointer) {
      fromPointer = false;
      return;
    }
    if (el instanceof HTMLButtonElement && el.disabled) return;
    handler();
  });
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
  private money = must<HTMLElement>("money-count");
  private armor = must<HTMLElement>("armor-fill");
  private hangarBtn = must<HTMLButtonElement>("btn-hangar");
  private menuBtn = must<HTMLButtonElement>("btn-menu");
  private hangar = must<HTMLDivElement>("hangar");
  private hangarMoney = must<HTMLElement>("hangar-money");
  private hangarStats = must<HTMLElement>("hangar-stats");
  private tankName = must<HTMLElement>("tank-name");
  private tankPrice = must<HTMLElement>("tank-price");
  private statBars = must<HTMLElement>("stat-bars");
  private tankAction = must<HTMLButtonElement>("tank-action");
  private strip = must<HTMLDivElement>("tank-strip");
  private mapSelect = must<HTMLDivElement>("map-select");
  private mapList = must<HTMLDivElement>("map-list");
  private menuActions = must<HTMLDivElement>("menu-actions");
  private pickMap: ((id: string) => void) | null = null;
  private selected = "bolt";
  private drag = false;
  private suppressClick = false;
  private skipClick = false;
  private touchPick = 0;
  private downCard: string | null = null;
  private pick: ((id: string) => void) | null = null;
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
    this.strip.addEventListener("wheel", (e) => {
      this.strip.scrollLeft += e.deltaY + e.deltaX;
      e.preventDefault();
    }, { passive: false });
    let origin = 0;
    let start = 0;
    this.strip.addEventListener("pointerdown", (e) => {
      this.drag = false;
      origin = e.clientX;
      start = this.strip.scrollLeft;
      const card = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tank]") : null;
      this.downCard = card?.dataset.tank ?? null;
      this.strip.setPointerCapture(e.pointerId);
    });
    this.strip.addEventListener("pointermove", (e) => {
      if (!this.strip.hasPointerCapture(e.pointerId)) return;
      const dx = e.clientX - origin;
      if (Math.abs(dx) > 8) this.drag = true;
      this.strip.scrollLeft = start - dx;
    });
    this.strip.addEventListener("pointerup", (e) => {
      const dragged = this.drag;
      const id = this.downCard;
      this.downCard = null;
      this.suppressClick = dragged;
      this.drag = false;
      if (this.strip.hasPointerCapture(e.pointerId)) this.strip.releasePointerCapture(e.pointerId);
      if (e.pointerType === "mouse" || dragged || !id || !this.pick) return;
      this.skipClick = true;
      const token = ++this.touchPick;
      this.pick(id);
      window.setTimeout(() => {
        if (this.touchPick === token) this.skipClick = false;
      }, 400);
    });
    this.strip.addEventListener("pointercancel", () => {
      this.downCard = null;
      this.drag = false;
    });
  }

  onHangar(handler: () => void): void {
    onTap(this.hangarBtn, handler);
  }

  onMenu(handler: () => void): void {
    onTap(this.menuBtn, handler);
  }

  onHangarBack(handler: () => void): void {
    onTap(must<HTMLButtonElement>("hangar-back"), handler);
  }

  onPickTank(handler: (id: string) => void): void {
    this.pick = handler;
    this.strip.addEventListener("click", (e) => {
      if (this.skipClick) {
        this.skipClick = false;
        return;
      }
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      const card = (e.target as HTMLElement).closest<HTMLElement>("[data-tank]");
      if (card?.dataset.tank) handler(card.dataset.tank);
    });
  }

  onTankAction(handler: () => void): void {
    onTap(this.tankAction, handler);
  }

  onStart(handler: () => void): void {
    onTap(this.button, handler);
  }

  isPaused(): boolean {
    return this.screen === "paused";
  }

  onPickMap(handler: (id: string) => void): void {
    this.pickMap = handler;
  }

  onMapBack(handler: () => void): void {
    onTap(must<HTMLButtonElement>("map-back"), handler);
  }

  showMapSelect(maps: readonly TestMap[], selected: string): void {
    this.screen = "menu";
    this.setIntro(false);
    this.menuActions.hidden = true;
    this.mapSelect.hidden = false;
    this.mapList.replaceChildren();
    for (const map of maps) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "map-choice";
      if (map.id === selected) btn.classList.add("on");
      const name = document.createElement("strong");
      name.textContent = map.name;
      const blurb = document.createElement("span");
      blurb.textContent = map.blurb;
      btn.append(name, blurb);
      onTap(btn, () => this.pickMap?.(map.id));
      this.mapList.append(btn);
    }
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
    this.hangarBtn.hidden = true;
    this.menuBtn.hidden = true;
    this.hangar.hidden = true;
    this.hideMaps();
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
    this.button.textContent = "Play";
    this.hangarBtn.hidden = false;
    this.menuBtn.hidden = true;
    this.hangar.hidden = true;
    this.hideMaps();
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
    this.hangarBtn.hidden = true;
    this.menuBtn.hidden = false;
    this.hangar.hidden = true;
    this.hideMaps();
    this.status.textContent = this.touch()
      ? "Tap resume. Tap the right side to aim and fire."
      : "Click resume. The cursor aims the gun.";
  }

  showPlay(): void {
    this.screen = "play";
    document.body.classList.add("playing");
    this.overlay.hidden = true;
    this.hangar.hidden = true;
    this.hideMaps();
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
    this.hideMaps();
    this.status.textContent = message;
  }

  noteTouch(): void {
    if (this.screen === "menu") this.button.textContent = "Play";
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
    money: number,
    health: number,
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
    this.money.textContent = String(money);
    this.armor.style.transform = `scaleX(${Math.max(0, Math.min(1, health))})`;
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

  showHangar(garage: Garage, selected: string): void {
    this.screen = "menu";
    document.body.classList.remove("playing", "airborne");
    this.overlay.hidden = true;
    this.hud.hidden = true;
    this.hangar.hidden = false;
    this.hideMaps();
    this.selected = selected;
    this.paintHangar(garage);
  }

  paintHangar(garage: Garage): void {
    this.hangarMoney.textContent = String(garage.money);
    const def = tankById(this.selected);
    const owned = garage.owned.includes(def.id);
    const equipped = garage.equipped === def.id;
    this.hangarStats.hidden = false;
    this.tankName.textContent = def.name;
    this.tankPrice.textContent = owned ? "Owned" : `$${def.price}`;
    const rate = 1 / def.mods.reload;
    const rows: [string, number, string][] = [
      ["Speed", def.mods.speed, `${def.mods.speed.toFixed(2)}×`],
      ["Boost", def.mods.boost, `${def.mods.boost.toFixed(2)}×`],
      ["Armor", def.mods.armor, `${Math.round(100 * def.mods.armor)}`],
      ["Reload", rate, `${(TUNE.reload * def.mods.reload).toFixed(2)}s`],
      ["Damage", def.mods.damage, `${def.mods.damage.toFixed(2)}×`],
      ["Jump", def.mods.jump, `${def.mods.jump.toFixed(2)}×`],
    ];
    this.statBars.replaceChildren();
    for (const [label, value, text] of rows) {
      const row = document.createElement("div");
      row.className = "stat";
      const name = document.createElement("span");
      name.textContent = label;
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("i");
      fill.style.width = `${Math.max(6, Math.min(100, (value / 1.5) * 100))}%`;
      bar.append(fill);
      const num = document.createElement("em");
      num.textContent = text;
      row.append(name, bar, num);
      this.statBars.append(row);
    }
    if (!owned) {
      this.tankAction.textContent = `Buy $${def.price}`;
      this.tankAction.disabled = garage.money < def.price;
    } else if (equipped) {
      this.tankAction.textContent = "Equipped";
      this.tankAction.disabled = true;
    } else {
      this.tankAction.textContent = "Equip";
      this.tankAction.disabled = false;
    }
    const keep = this.strip.scrollLeft;
    this.strip.replaceChildren();
    for (const tank of TANKS) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "tank-card";
      if (tank.id === this.selected) card.classList.add("on");
      card.dataset.tank = tank.id;
      const swatch = document.createElement("i");
      swatch.style.background = tank.color === null ? "#6e7648" : `#${tank.color.toString(16).padStart(6, "0")}`;
      const title = document.createElement("strong");
      title.textContent = tank.name;
      const meta = document.createElement("em");
      meta.textContent = garage.equipped === tank.id ? "Equipped" : garage.owned.includes(tank.id) ? "Owned" : `$${tank.price}`;
      card.append(swatch, title, meta);
      this.strip.append(card);
    }
    this.strip.scrollLeft = keep;
  }

  private hideMaps(): void {
    this.mapSelect.hidden = true;
    this.menuActions.hidden = false;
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

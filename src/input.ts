import { CONTROL } from './config'

export interface DragState {
  active: boolean
  /** Where the drag started (CSS px). Fixed for the whole drag: it never moves. */
  ox: number; oy: number
  /** Current pointer (CSS px). */
  x: number; y: number
  /** Screen-space angle of the drag (0 = right, y down). */
  angle: number
  /** 0..1 how hard you're pulling. */
  power: number
}

/**
 * Keyboard + pointer (mouse / trackpad / touch) input.
 *  - WASD / arrow keys
 *  - press-and-drag anywhere: arrow direction = steering, length = speed
 *  - quick tap, a second finger, or right-click = quick stop (v13: no reversing)
 *  - while hacking a horse (Hacking Interface): WASD / mouse drive you, the arrow keys drive the
 *    hacked horse; on touch, a drag that starts on the right half of the screen is a second, purple
 *    copy of the steering arrow that drives the hacked horse
 */
export class Input {
  keys = new Set<string>()
  drag: DragState = { active: false, ox: 0, oy: 0, x: 0, y: 0, angle: 0, power: 0 }
  private primaryId: number | null = null
  private downAt = 0
  private moved = 0
  private reverseTaps = 0
  enabled = false
  /** Papaya aim mode: the next tap/click (any finger) is an aim point, not a drag or reverse. */
  aimMode = false
  private aimTaps: { x: number; y: number }[] = []
  /** Last mouse position over the game (for the aim reticle). Null on touch. */
  hover: { x: number; y: number } | null = null
  /** Hacking Interface active: arrow keys go to the hacked horse instead of yours. */
  hackMode = false
  /** Hacking Interface on touch: the purple second drag arrow (same as `drag`, drives the hacked horse). */
  hackDrag: DragState = { active: false, ox: 0, oy: 0, x: 0, y: 0, angle: 0, power: 0 }
  private hackId: number | null = null
  /** Increments each time a new primary drag starts. */
  dragStarts = 0
  /** Called on any pointer/key gesture (used to unlock audio). */
  onGesture: () => void = () => {}

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.keys.add(k)
        if (this.enabled) e.preventDefault()
        this.onGesture()
      }
    })
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()))
    window.addEventListener('blur', () => { this.keys.clear(); this.endDrag() })

    el.addEventListener('pointerdown', (e) => this.down(e))
    window.addEventListener('pointermove', (e) => this.move(e))
    window.addEventListener('pointerup', (e) => this.up(e))
    window.addEventListener('pointercancel', (e) => { if (e.pointerId === this.primaryId) this.endDrag(); if (e.pointerId === this.hackId) this.endHackDrag() })
    el.addEventListener('contextmenu', (e) => e.preventDefault())
  }

  get maxDrag() {
    return Math.max(70, Math.min(CONTROL.maxDrag, Math.min(window.innerWidth, window.innerHeight) * 0.3))
  }

  private down(e: PointerEvent) {
    this.onGesture()
    if (!this.enabled) return
    e.preventDefault()
    if (this.aimMode && !(e.pointerType === 'mouse' && e.button === 2)) { this.aimTaps.push({ x: e.clientX, y: e.clientY }); return }
    if (e.pointerType === 'mouse' && e.button === 2) { this.reverseTaps++; return }
    // Hacking on touch: a finger that lands on the right half drives the hacked horse (purple arrow).
    if (this.hackMode && e.pointerType !== 'mouse' && this.hackId === null && e.clientX > window.innerWidth / 2) {
      this.hackId = e.pointerId
      try { this.el.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      this.hackDrag = { active: true, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY, angle: 0, power: 0 }
      return
    }
    if (this.primaryId !== null) {
      // A second finger while steering = quick stop / reverse.
      this.reverseTaps++
      return
    }
    this.primaryId = e.pointerId
    this.dragStarts++
    try { this.el.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    this.downAt = performance.now()
    this.moved = 0
    this.drag = { active: true, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY, angle: 0, power: 0 }
  }

  private move(e: PointerEvent) {
    if (e.pointerType === 'mouse') this.hover = { x: e.clientX, y: e.clientY }
    if (e.pointerId === this.hackId) { this.pull(this.hackDrag, e); return }
    if (e.pointerId !== this.primaryId) return
    this.moved = Math.max(this.moved, this.pull(this.drag, e))
  }

  /** Shared drag math for both arrows (yours and the purple hack arrow). */
  private pull(d: DragState, e: PointerEvent): number {
    d.x = e.clientX; d.y = e.clientY
    const dx = d.x - d.ox, dy = d.y - d.oy
    const l = Math.hypot(dx, dy)
    // The anchor stays put; pulling past full power just keeps full power (the arrow is clamped when drawn).
    const max = this.maxDrag
    d.angle = Math.atan2(dy, dx)
    d.power = Math.max(0, Math.min(1, (l - CONTROL.deadZone) / (max - CONTROL.deadZone)))
    return l
  }

  private up(e: PointerEvent) {
    if (e.pointerId === this.hackId) { this.endHackDrag(); return }
    if (e.pointerId !== this.primaryId) return
    const quick = performance.now() - this.downAt < CONTROL.tapMs && this.moved < CONTROL.tapMovePx
    this.endDrag()
    if (quick && this.enabled) this.reverseTaps++
  }

  private endDrag() {
    this.primaryId = null
    this.drag.active = false
    this.drag.power = 0
  }

  endHackDrag() {
    if (this.hackId !== null) { try { this.el.releasePointerCapture(this.hackId) } catch { /* ignore */ } }
    this.hackId = null
    this.hackDrag.active = false
    this.hackDrag.power = 0
  }

  takeAimTaps() { const t = this.aimTaps; this.aimTaps = []; return t }

  /** Number of reverse taps since last call. */
  takeReverseTaps(): number { const n = this.reverseTaps; this.reverseTaps = 0; return n }

  private arrow(k: string) { return !this.hackMode && this.keys.has(k) }
  get forward() { return this.keys.has('w') || this.arrow('arrowup') }
  get back() { return this.keys.has('s') || this.arrow('arrowdown') }
  get left() { return this.keys.has('a') || this.arrow('arrowleft') }
  get right() { return this.keys.has('d') || this.arrow('arrowright') }
  get hackForward() { return this.hackMode && this.keys.has('arrowup') }
  get hackBack() { return this.hackMode && this.keys.has('arrowdown') }
  get hackLeft() { return this.hackMode && this.keys.has('arrowleft') }
  get hackRight() { return this.hackMode && this.keys.has('arrowright') }

  reset() { this.keys.clear(); this.endDrag(); this.reverseTaps = 0; this.aimTaps = []; this.aimMode = false; this.hackMode = false; this.endHackDrag() }
}

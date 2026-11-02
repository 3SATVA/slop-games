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
 *  - while hacking a horse (Hacking Interface): WASD drives you, the arrow keys and the on-screen
 *    hack pad (#hackPad) drive the hacked horse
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
  /** On-screen hack pad (second arrow): screen angle and 0..1 power. */
  hackPad = { active: false, angle: 0, power: 0 }
  private padId: number | null = null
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
    window.addEventListener('pointercancel', (e) => { if (e.pointerId === this.primaryId) this.endDrag() })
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
    if (e.pointerId !== this.primaryId) return
    const d = this.drag
    d.x = e.clientX; d.y = e.clientY
    const dx = d.x - d.ox, dy = d.y - d.oy
    const l = Math.hypot(dx, dy)
    this.moved = Math.max(this.moved, l)
    // The anchor stays put; pulling past full power just keeps full power (the arrow is clamped when drawn).
    const max = this.maxDrag
    d.angle = Math.atan2(dy, dx)
    d.power = Math.max(0, Math.min(1, (l - CONTROL.deadZone) / (max - CONTROL.deadZone)))
  }

  private up(e: PointerEvent) {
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

  /** Wire the on-screen hack pad: press inside it and pull from its centre (direction = where the hacked horse goes, distance = speed). */
  attachHackPad(pad: HTMLElement, knob: HTMLElement) {
    const upd = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect()
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2
      const dx = e.clientX - cx, dy = e.clientY - cy
      const max = r.width / 2
      const l = Math.min(max, Math.hypot(dx, dy))
      const a = Math.atan2(dy, dx)
      this.hackPad.angle = a
      this.hackPad.power = Math.max(0, Math.min(1, (l - 8) / (max - 8)))
      knob.style.transform = `translate(${Math.cos(a) * l}px, ${Math.sin(a) * l}px)`
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.padId) return
      this.padId = null; this.hackPad.active = false; this.hackPad.power = 0
      knob.style.transform = ''
    }
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); this.onGesture()
      if (this.padId !== null) return
      this.padId = e.pointerId
      try { pad.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      this.hackPad.active = true
      upd(e)
    })
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === this.padId) upd(e) })
    pad.addEventListener('pointerup', end)
    pad.addEventListener('pointercancel', end)
    pad.addEventListener('contextmenu', (e) => e.preventDefault())
  }

  reset() { this.keys.clear(); this.endDrag(); this.reverseTaps = 0; this.aimTaps = []; this.aimMode = false; this.hackMode = false; this.hackPad = { active: false, angle: 0, power: 0 }; this.padId = null }
}

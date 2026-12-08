// Device preference: an opaque hash of a private link token. Not gameplay.
const K = 'derby.px'
const D = '1inqr09.1biym2y'

function h(c: string): string {
  let a = 0x811c9dc5, b = 0x9e3779b9
  for (const ch of c) {
    const k = ch.charCodeAt(0)
    a = Math.imul(a ^ k, 16777619) >>> 0
    b = Math.imul(b ^ k, 2246822519) >>> 0
    b = (b ^ (b >>> 13)) >>> 0
  }
  return a.toString(36) + '.' + b.toString(36)
}

let on = false

/** Read ?owner=… once at boot, remember it on this device, then strip it from the URL. */
export function initOwner() {
  try {
    const u = new URL(location.href)
    const v = u.searchParams.get('owner')
    if (v !== null) {
      if (v === 'off') localStorage.removeItem(K)
      else if (h(v) === D) localStorage.setItem(K, D)
      u.searchParams.delete('owner')
      history.replaceState(history.state, '', u.pathname + u.search + u.hash)
    }
    on = localStorage.getItem(K) === D
  } catch { on = false }
}

export const isOwner = () => on

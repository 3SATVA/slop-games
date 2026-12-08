import { ABILITIES, abilityDef, nextSlotPrice, PASSIVE, type AbilityId, type RollResult, type Save } from './abilities'
import { ABILITY, GACHA, HORSE, MAX_SLOTS, type Rarity } from './config'
import { ordinal, type Race } from './race'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

export type Screen = 'menu' | 'race' | 'pause' | 'results' | 'shop'

/** DOM menus and the in-race HUD. */
export class UI {
  app = $('app')
  hud = $('hud')
  menu = $('screenMenu')
  pause = $('screenPause')
  results = $('screenResults')
  shop = $('screenShop')
  abilityBar = $('abilityBar')
  countdownEl = $('countdown')
  toastEl = $('toast')
  status = $('status')
  btnMute = $<HTMLButtonElement>('btnMute')

  show(s: Screen) {
    this.app.dataset.mode = s
    this.menu.hidden = s !== 'menu'
    this.pause.hidden = s !== 'pause'
    this.results.hidden = s !== 'results'
    this.shop.hidden = s !== 'shop'
    if (s !== 'shop') delete this.shop.dataset.shown
    this.hud.hidden = s === 'menu' || s === 'shop'
    if (s === 'menu' || s === 'results' || s === 'shop') { this.countdownEl.hidden = true; this.toastEl.hidden = true }
  }

  on(id: string, fn: () => void) { $(id).addEventListener('click', (e) => { e.preventDefault(); fn() }) }

  setMuted(m: boolean) { this.btnMute.textContent = m ? '🔇' : '🔊'; this.btnMute.setAttribute('aria-label', m ? 'Unmute' : 'Mute') }

  /** Coin balance + equipped ability on the menu and shop. */
  updateWallet(save: Save, bump = false) {
    for (const id of ['menuCoins', 'shopCoins']) {
      const el = $(id)
      el.textContent = String(save.coins)
      if (bump) { const chip = el.parentElement!; chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump') }
    }
    const eq = save.equipped.filter(Boolean) as AbilityId[]
    $('menuEquippedName').textContent = eq.length ? eq.map((id) => `${abilityDef(id).icon} ${abilityDef(id).name}`).join(', ') : 'nothing - visit the Magic Shop'
  }

  /** True while a gacha roll is charging or its result card is showing. */
  gachaOpen = false

  /** Draw the magic shop (gacha banner, rates, slots, collection). */
  /** Shop: which slot the Equip buttons fill (only matters with 2+ slots). */
  selSlot = 0

  renderShop(save: Save, onEquip: (id: AbilityId, slot: number) => void, flash?: AbilityId, onBuySlot?: () => void) {
    this.updateWallet(save)
    this.ensureSparks()
    const nSlots = save.equipped.length
    if (this.selSlot >= nSlots) this.selSlot = Math.max(0, save.equipped.indexOf(null))
    const sel = this.selSlot
    $('shopSlotsText').textContent = nSlots === 1 ? 'one ability' : `${nSlots} abilities`
    $('rollPrice').textContent = String(GACHA.price)
    const rollBtn = $<HTMLButtonElement>('btnRoll')
    rollBtn.classList.toggle('cant', save.coins < GACHA.price)
    rollBtn.disabled = this.gachaOpen
    $('gachaRates').innerHTML = GACHA.order.map((r) =>
      `<span class="rate r-${r}" title="${GACHA.names[r]}: ${ABILITIES.filter((a) => a.rarity === r).map((a) => a.name).join(', ')}"><b class="rb">${r}</b> ${GACHA.rates[r]}%</span>`).join('') +
      `<span class="dupe-note">Dupes refund ${GACHA.order.map((r) => `${r} 🪙${GACHA.dupeRefund[r]}`).join(' · ')}</span>`
    const slots = $('shopSlots')
    slots.innerHTML = ''
    slots.classList.toggle('multi', nSlots > 1)
    save.equipped.forEach((id, i) => {
      const d = document.createElement('div')
      d.className = 'slot-box' + (id ? '' : ' empty') + (nSlots > 1 && i === sel ? ' sel' : '')
      d.dataset.slot = String(i)
      d.innerHTML = id
        ? `<span class="ico">${abilityDef(id).icon}</span><span>Slot ${i + 1}: ${abilityDef(id).name} · ${PASSIVE.includes(id) ? 'passive, always on' : `${ABILITY.cooldown[id]}s cooldown`}</span>`
        : `<span class="ico">⬚</span><span>Slot ${i + 1}: empty</span>`
      if (nSlots > 1) {
        d.title = 'Equip into this slot'
        d.addEventListener('click', () => { this.selSlot = i; this.renderShop(save, onEquip, undefined, onBuySlot) })
      }
      slots.appendChild(d)
    })
    // v13: buy more slots (1000, then 10000), up to MAX_SLOTS.
    const price = nextSlotPrice(save)
    if (price !== null) {
      const b = document.createElement('button')
      b.type = 'button'
      b.id = 'btnBuySlot'
      b.className = 'slot-buy' + (save.coins < price ? ' cant' : '')
      b.innerHTML = `<span class="ico">➕</span><span>Unlock slot ${nSlots + 1} · 🪙${price.toLocaleString('en-US')}</span>`
      b.addEventListener('click', (e) => { e.preventDefault(); onBuySlot?.() })
      slots.appendChild(b)
    } else if (nSlots >= MAX_SLOTS) {
      const d = document.createElement('div')
      d.className = 'slot-max'
      d.textContent = `All ${MAX_SLOTS} slots unlocked`
      slots.appendChild(d)
    }
    const list = $('shopList')
    list.innerHTML = ''
    list.classList.toggle('intro', this.shop.dataset.shown !== '1')
    this.shop.dataset.shown = '1'
    ABILITIES.forEach((a, k) => {
      const owned = save.owned[a.id]
      const isEq = save.equipped.includes(a.id)
      const inSel = save.equipped[sel] === a.id
      const eqLabel = nSlots > 1 ? (inSel ? `In slot ${sel + 1}` : isEq ? `Move to slot ${sel + 1}` : `Equip → slot ${sel + 1}`) : (isEq ? 'Equipped' : 'Equip')
      const card = document.createElement('div')
      card.className = `shop-item r-${a.rarity}` + (isEq ? ' equipped' : '') + (owned ? ' owned' : ' locked') + (flash === a.id ? ' bought' : '')
      card.dataset.id = a.id
      card.dataset.rarity = a.rarity
      card.style.setProperty('--i', String(k))
      card.innerHTML = `
        <span class="rarity-badge r-${a.rarity}" title="${GACHA.names[a.rarity]}">${a.rarity}</span>
        ${isEq ? '<span class="badge">EQUIPPED</span>' : owned ? '<span class="badge own">OWNED</span>' : '<span class="badge lock">🔒 ROLL IT</span>'}
        <div class="top"><span class="ico">${a.icon}</span><div><div class="name">${a.name}</div><div class="owned">${GACHA.names[a.rarity]} · ${PASSIVE.includes(a.id) ? '♾️ passive' : `⏱ ${ABILITY.cooldown[a.id]}s cooldown`}</div></div></div>
        <p class="desc">${a.desc}</p>
        <div class="acts">
          <button class="btn eq" type="button" ${owned && !(nSlots > 1 ? inSel : isEq) ? '' : 'disabled'}>${owned ? eqLabel : 'Not rolled yet'}</button>
        </div>`
      card.querySelector('.eq')!.addEventListener('click', (e) => { e.preventDefault(); onEquip(a.id, sel) })
      list.appendChild(card)
    })
  }

  /** Johnny Horseshoe the IV says something (and does a little reaction). */
  johnny(text: string, react: Rarity | 'sad' | 'talk' = 'talk') {
    const say = $('johnnySay')
    say.textContent = text
    say.classList.remove('pop'); void say.offsetWidth; say.classList.add('pop')
    const j = $('johnny')
    j.className = 'johnny-wrap'
    void j.offsetWidth
    j.classList.add(`react-${react}`)
  }

  /** Little purple magic sparks drifting up the shop. */
  private ensureSparks() {
    const box = $('shopSparks')
    if (box.childElementCount) return
    const n = matchMedia('(max-width: 900px)').matches ? 18 : 28
    for (let i = 0; i < n; i++) {
      const sp = document.createElement('i')
      sp.style.left = `${Math.random() * 100}%`
      sp.style.setProperty('--d', `${5 + Math.random() * 7}s`)
      sp.style.setProperty('--delay', `${-Math.random() * 12}s`)
      sp.style.setProperty('--s', `${3 + Math.random() * 5}px`)
      sp.style.setProperty('--x', `${(Math.random() - 0.5) * 80}px`)
      box.appendChild(sp)
    }
  }

  /** Not enough coins: shake the roll button. */
  rollDenied() {
    const b = $('btnRoll')
    b.classList.remove('deny'); void b.offsetWidth; b.classList.add('deny')
  }

  private revealToken = 0

  /** The roll reveal: a magic orb charges (longer for rarer pulls), then bursts into the ability card.
   *  C plain, R blue glow.
   *  SR: gold orb, then the card flips over, a shine sweeps across it, gold coins rain and star rings spin.
   *  SSR cinematic, one stage at a time (el.dataset.stage): dark (screen dims) -> circle (purple magic circle + vortex)
   *  -> lightning (cracks) -> shatter (orb bursts into shards, flash) -> descend (card floats down in a purple aura,
   *  trailing sparkles) -> banner (pulsing banner, big Johnny reaction). */
  revealRoll(res: RollResult, onDone: () => void, sound: { charge(r: Rarity): void; reveal(r: Rarity): void }) {
    const el = $('gachaReveal')
    const def = abilityDef(res.id)
    const r = res.rarity
    const ssr = r === 'SSR', sr = r === 'SR'
    const charge = { C: 700, R: 900, SR: 1150, SSR: 2350 }[r]
    const token = ++this.revealToken
    const live = () => token === this.revealToken && el.dataset.phase !== 'closing' && el.dataset.phase !== ''
    this.gachaOpen = true
    $<HTMLButtonElement>('btnRoll').disabled = true
    el.className = `gacha-reveal r-${r} charging`
    el.dataset.rarity = r
    el.dataset.phase = 'charging'
    el.dataset.stage = ssr ? 'dark' : 'charge'
    el.style.setProperty('--charge', `${ssr ? 2000 : charge}ms`)
    const mobile = matchMedia('(max-width: 900px), (max-height: 520px)').matches
    el.innerHTML = `
      <div class="rv-tint"></div>
      ${ssr ? `<div class="rv-vortex"></div>${magicCircle()}${bolts()}` : ''}
      <div class="rv-rays"></div>
      ${sr ? starRings() : ''}
      <div class="rv-orb"><span></span></div>
      ${ssr ? `<div class="rv-shards">${shards(mobile ? 14 : 20)}</div>` : ''}
      <div class="rv-burst"></div>
      ${ssr ? '<div class="rv-aura"></div>' : ''}
      ${ssr ? `<div class="rv-trail">${trail(mobile ? 14 : 22)}</div>` : ''}
      <div class="rv-card r-${r}">
        <div class="rv-banner"><b>${r}</b><span>${GACHA.names[r]}${ssr ? '!!' : sr ? '!' : ''}</span></div>
        <div class="rv-ico">${def.icon}</div>
        <div class="rv-name">${def.name}</div>
        <div class="rv-note">${res.dupe ? `Duplicate! Johnny refunds <b>🪙${res.refund}</b>` : '<b>NEW!</b> Unlocked for good'}</div>
        <button class="btn rv-ok" type="button">${ssr ? 'INCREDIBLE!' : sr ? 'Awesome!' : 'Nice!'}</button>
      </div>
      ${sr ? `<div class="rv-coins">${coins(mobile ? 18 : 30)}</div>` : ''}
      ${ssr ? `<div class="rv-johnny"><div class="rv-jsay">${res.dupe ? 'SSR again?! Take some coins, legend!' : 'S-S-SSR!!! NEIGH-CREDIBLE!'}</div><img src="${import.meta.env.BASE_URL}johnny.png" alt="Johnny Horseshoe the IV cheering" width="74" height="133" /></div>` : ''}`
    el.hidden = false
    sound.charge(r)
    const shop = this.shop.querySelector<HTMLElement>('.shop-panel')!
    const stage = (name: string, at: number) => setTimeout(() => { if (live()) { el.dataset.stage = name; el.classList.add(`st-${name}`) } }, at)
    if (ssr) { el.classList.add('st-dark'); stage('circle', 380); stage('lightning', 1150); stage('shatter', 2000) }
    let closed = false
    const close = () => {
      if (closed || el.dataset.phase !== 'open') return
      closed = true
      el.dataset.phase = 'closing'
      el.classList.add('closing')
      setTimeout(() => {
        if (token !== this.revealToken) return
        el.hidden = true; el.innerHTML = ''; el.dataset.phase = ''; el.dataset.stage = ''; this.gachaOpen = false; onDone()
      }, 260)
    }
    setTimeout(() => {
      if (token !== this.revealToken) return
      el.classList.remove('charging'); el.classList.add('open'); el.dataset.phase = 'open'
      if (ssr) { el.dataset.stage = 'descend'; el.classList.add('st-descend'); stage('banner', 900) }
      else if (sr) { el.dataset.stage = 'flip'; el.classList.add('st-flip'); stage('shine', 650) }
      else el.dataset.stage = 'open'
      sound.reveal(r)
      const n = { C: 0, R: 14, SR: 30, SSR: 64 }[r]
      const burst = el.querySelector('.rv-burst')!
      for (let i = 0; i < n; i++) {
        const p = document.createElement('i')
        const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * (ssr ? 320 : 200)
        p.style.setProperty('--dx', `${Math.cos(a) * d}px`)
        p.style.setProperty('--dy', `${Math.sin(a) * d}px`)
        p.style.setProperty('--s', `${4 + Math.random() * (ssr ? 9 : 6)}px`)
        p.style.setProperty('--t', `${0.6 + Math.random() * 0.8}s`)
        burst.appendChild(p)
      }
      if (ssr || sr) { shop.classList.remove('shake', 'shake-sm'); void shop.offsetWidth; shop.classList.add(ssr ? 'shake' : 'shake-sm') }
      el.querySelector('.rv-ok')!.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); close() })
    }, charge)
    el.onclick = () => close()
  }

  /** The in-race ability slot(s): icon + cooldown sweep, tap to use. */
  updateAbilityBar(race: Race, onUse: (slot: number) => void) {
    if (this.abilityBar.children.length !== race.slots.length) {
      this.abilityBar.innerHTML = ''
      race.slots.forEach((_, i) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'ability-slot'
        b.dataset.slot = String(i)
        b.innerHTML = '<span class="ico"></span><span class="cd"></span><span class="cdn"></span><span class="key"></span>'
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); onUse(i) })
        this.abilityBar.appendChild(b)
      })
    }
    race.slots.forEach((id, i) => {
      const b = this.abilityBar.children[i] as HTMLElement
      const left = race.cooldowns[i] ?? 0
      const passive = !!id && PASSIVE.includes(id)
      const frac = id && !passive ? Math.min(1, left / ABILITY.cooldown[id]) : 0
      const ready = !!id && left <= 0 && !passive
      b.classList.toggle('empty', !id)
      b.classList.toggle('passive', passive)
      b.classList.toggle('cooling', !!id && !ready)
      b.classList.toggle('ready', ready && race.aiming !== i)
      b.classList.toggle('aiming', race.aiming === i)
      b.dataset.ability = id ?? ''
      b.style.setProperty('--cd', String(frac))
      const label = !id ? 'No ability equipped' : passive ? `${abilityDef(id).name} (passive, always on)` : `Use ${abilityDef(id).name}${ready ? '' : ` (ready in ${Math.ceil(left)}s)`}`
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label)
      const ico = id ? abilityDef(id).icon : '✨'
      const icoEl = b.querySelector('.ico')!
      if (icoEl.textContent !== ico) icoEl.textContent = ico
      const n = ready || !id || passive ? '' : String(Math.ceil(left))
      const nEl = b.querySelector('.cdn')!
      if (nEl.textContent !== n) nEl.textContent = n
      const k = passive ? 'ON' : i === 0 ? 'E' : String(i + 1)
      const kEl = b.querySelector('.key')!
      if (kEl.textContent !== k) kEl.textContent = k
    })
  }

  flashSlot(i: number) {
    const b = this.abilityBar.children[i] as HTMLElement | undefined
    if (!b) return
    b.classList.add('fired')
    setTimeout(() => b.classList.remove('fired'), 140)
  }

  resetAbilityBar() { this.abilityBar.innerHTML = '' }

  updateHud(race: Race) {
    const p = race.player
    $('hudLap').textContent = `${Math.min(p.lap, race.laps)}/${race.laps}`
    $('hudPos').textContent = ordinal(race.placeOf(p))
    $('hudOf').textContent = `/${race.horses.length}`
    $('hudTime').textContent = fmtTime(race.time)
    const frac = Math.min(1, Math.abs(p.fwdSpeed) / p.topSpeed)
    const fill = $('speedFill')
    fill.style.width = `${frac * 100}%`
    fill.classList.toggle('boost', p.boostTimer > 0 || p.rocketTimer > 0)
    $('speedLabel').textContent = (p.boostTimer > 0 || p.rocketTimer > 0) && p.fwdSpeed > p.topSpeed ? 'BOOST!' : frac > 0.97 ? 'TOP!' : `${Math.round(frac * 100)}%`
    // Today's top speed vs. the average horse (it wanders for everyone).
    const pct = Math.round((p.topTarget / HORSE.topSpeed - 1) * 100)
    const top = $('speedTop')
    top.textContent = `TOP ${pct > 0 ? '▲ +' : pct < 0 ? '▼ ' : '● '}${pct}%`
    top.className = 'speed-top ' + (pct > 0 ? 'up' : pct < 0 ? 'down' : '')

    // Countdown.
    if (race.phase === 'countdown') {
      this.countdownEl.hidden = false
      this.countdownEl.textContent = String(Math.max(1, Math.ceil(race.countdown)))
    } else if (race.time < 0.8) {
      this.countdownEl.hidden = false
      this.countdownEl.textContent = 'GO!'
    } else this.countdownEl.hidden = true

    // Status banner.
    let text = '', cls = ''
    if (p.state === 'flying') { text = 'KABOOM!'; cls = 'stun' }
    else if (p.state === 'stunned') { text = `STUNNED ${p.stunTimer.toFixed(1)}s · boost next!`; cls = 'stun' }
    else if (p.boostTimer > 0) { text = `⚡ CATCH-UP BOOST ${p.boostTimer.toFixed(1)}s`; cls = 'boost' }
    else if (p.rocketTimer > 0) { text = `🚀 ROCKET HOOVES ${p.rocketTimer.toFixed(1)}s`; cls = 'boost' }
    else if (race.hacked && race.phase === 'racing') { const hk = race.hacked; text = `💻 HACKING ${hk.name.toUpperCase()} ${hk.hackTimer.toFixed(1)}s`; cls = 'hack' }
    else if (p.hackedBy >= 0) { text = `💻 HACKED! ${p.hackTimer.toFixed(1)}s`; cls = 'hack' }
    else if (p.ghostTimer > 0) { text = `👻 GHOST ${p.ghostTimer.toFixed(1)}s · pass through horses`; cls = 'ghost' }
    else if (p.venomTimer > 0) { text = '🧪 VENOM! Slowed'; cls = 'venom' }
    else if (p.wrongWayTimer > 0.8) { text = 'WRONG WAY'; cls = '' }
    this.status.hidden = !text
    this.status.textContent = text
    this.status.className = 'status ' + cls

    const t = race.toasts[race.toasts.length - 1]
    this.toastEl.hidden = !t
    if (t) this.toastEl.textContent = t.text
  }

  showResults(race: Race, reward?: { base: number; bonus: number; total: number; kills: number; coins: number }) {
    const list = $('resultList')
    list.innerHTML = ''
    const order = race.standings()
    const me = order.indexOf(race.player) + 1
    const won = race.winner === race.player
    const last = !won && me === order.length
    const who = race.winner ? race.winner.name : 'A rival'
    // Only last place is a loss; any other spot shows your placement.
    $('resultTitle').textContent = won ? 'You won! 🏆' : last ? 'You lose!' : `You placed ${ordinal(me)}!`
    $('resultSub').textContent = won
      ? 'First across the line!'
      : last
        ? `${who} crossed the line first and you were last of ${order.length}.`
        : `${who} crossed the line first. You finished ${ordinal(me)} of ${order.length}.`
    const rc = $('resultCoins')
    rc.innerHTML = reward
      ? `+🪙${reward.total} coins <small>${ordinal(me)} place: ${reward.base}${reward.kills ? ` · ${reward.kills} blown up: +${reward.bonus}` : ''} · balance 🪙${reward.coins}</small>`
      : ''
    const scr = $('screenResults')
    scr.classList.toggle('lost', last)
    scr.classList.toggle('placed', !won && !last)
    order.forEach((h, i) => {
      const li = document.createElement('li')
      if (h.isPlayer) li.className = 'me'
      const remaining = Math.max(0, race.laps * race.L - h.progress)
      const t = h.finished ? fmtTime(h.finishTime) : `${Math.max(0, Math.min(99, Math.round((1 - remaining / (race.laps * race.L)) * 100)))}% done`
      li.innerHTML = `<span class="place">${ordinal(i + 1)}</span><span class="chip" style="background:${h.colors.silk}"></span><span>${h.isPlayer ? 'You' : h.name}</span><span class="t">${t}</span>`
      list.appendChild(li)
    })
    this.show('results')
  }
}

export function fmtTime(t: number) {
  const m = Math.floor(t / 60), s = t - m * 60
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`
}

// ---- Reveal effect markup (SR / SSR) ----
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/** SSR magic circle: two rune rings, a hexagram and dots (SVG, rotated by CSS). */
function magicCircle(): string {
  const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ'
  let txt = ''
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * 360
    txt += `<text x="0" y="-206" transform="rotate(${a})" text-anchor="middle">${runes[i % runes.length]}</text>`
  }
  const tri = (rot: number) => [0, 1, 2].map((k) => { const a = (rot + k * 120 - 90) * Math.PI / 180; return `${(Math.cos(a) * 170).toFixed(1)},${(Math.sin(a) * 170).toFixed(1)}` }).join(' ')
  return `<svg class="rv-circle" viewBox="-250 -250 500 500" aria-hidden="true">
    <g class="c-outer"><circle r="236" /><circle r="190" />${txt}</g>
    <g class="c-inner"><polygon points="${tri(0)}" /><polygon points="${tri(60)}" /><circle r="170" /><circle r="96" /><circle r="58" class="thin" /></g>
  </svg>`
}

/** SSR lightning cracks radiating from the orb. */
function bolts(): string {
  let d = ''
  const n = 8
  for (let i = 0; i < n; i++) {
    let a = (i / n) * Math.PI * 2 + rnd(-0.25, 0.25)
    let x = Math.cos(a) * 70, y = Math.sin(a) * 70
    let path = `M${x.toFixed(0)},${y.toFixed(0)}`
    const len = rnd(320, 470)
    for (let r = 70; r < len; r += rnd(28, 52)) {
      a += rnd(-0.32, 0.32)
      x = Math.cos(a) * r + rnd(-10, 10); y = Math.sin(a) * r + rnd(-10, 10)
      path += ` L${x.toFixed(0)},${y.toFixed(0)}`
      if (Math.random() < 0.18) { const b = a + rnd(-0.8, 0.8); d += `<path class="br" d="M${x.toFixed(0)},${y.toFixed(0)} L${(x + Math.cos(b) * 50).toFixed(0)},${(y + Math.sin(b) * 50).toFixed(0)} L${(x + Math.cos(b + 0.3) * 85).toFixed(0)},${(y + Math.sin(b + 0.3) * 85).toFixed(0)}" />` }
    }
    d += `<path style="--k:${i % 3}" d="${path}" />`
  }
  return `<svg class="rv-bolts" viewBox="-500 -500 1000 1000" aria-hidden="true">${d}</svg>`
}

/** SSR orb shards flying out when it shatters. */
function shards(n: number): string {
  let h = ''
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd(-0.2, 0.2), d = rnd(180, 420)
    h += `<i style="--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d).toFixed(0)}px;--rot:${rnd(-540, 540).toFixed(0)}deg;--s:${rnd(14, 30).toFixed(0)}px;--t:${rnd(0.55, 0.95).toFixed(2)}s"></i>`
  }
  return h
}

/** SSR sparkles that trail the descending card. */
function trail(n: number): string {
  let h = ''
  for (let i = 0; i < n; i++) h += `<i style="--x:${rnd(-140, 140).toFixed(0)}px;--d:${rnd(0, 0.9).toFixed(2)}s;--t:${rnd(0.8, 1.6).toFixed(2)}s;--s:${rnd(3, 8).toFixed(0)}px"></i>`
  return h
}

/** SR gold coins raining down. */
function coins(n: number): string {
  let h = ''
  for (let i = 0; i < n; i++) h += `<i style="left:${rnd(2, 98).toFixed(1)}%;--d:${rnd(0, 1.4).toFixed(2)}s;--t:${rnd(1.3, 2.3).toFixed(2)}s;--s:${rnd(16, 28).toFixed(0)}px;--sx:${rnd(0.6, 1.4).toFixed(2)}s"></i>`
  return h
}

/** SR spinning star rings around the card. */
function starRings(): string {
  const ring = (cls: string, n: number) => {
    let h = ''
    for (let i = 0; i < n; i++) h += `<span style="--a:${(i / n * 360).toFixed(0)}deg">★</span>`
    return `<div class="rv-ring ${cls}">${h}</div>`
  }
  return `<div class="rv-stars">${ring('ring-a', 12)}${ring('ring-b', 9)}</div>`
}

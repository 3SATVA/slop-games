import { ABILITIES, abilityDef, type AbilityId, type RollResult, type Save } from './abilities'
import { ABILITY, GACHA, HORSE, SLOTS, type Rarity } from './config'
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
  renderShop(save: Save, onEquip: (id: AbilityId) => void, flash?: AbilityId) {
    this.updateWallet(save)
    this.ensureSparks()
    $('shopSlotsText').textContent = SLOTS === 1 ? 'one ability' : `${SLOTS} abilities`
    $('rollPrice').textContent = String(GACHA.price)
    const rollBtn = $<HTMLButtonElement>('btnRoll')
    rollBtn.classList.toggle('cant', save.coins < GACHA.price)
    rollBtn.disabled = this.gachaOpen
    $('gachaRates').innerHTML = GACHA.order.map((r) =>
      `<span class="rate r-${r}" title="${GACHA.names[r]}: ${ABILITIES.filter((a) => a.rarity === r).map((a) => a.name).join(', ')}"><b class="rb">${r}</b> ${GACHA.rates[r]}%</span>`).join('') +
      `<span class="dupe-note">Dupes refund ${GACHA.order.map((r) => `${r} 🪙${GACHA.dupeRefund[r]}`).join(' · ')}</span>`
    const slots = $('shopSlots')
    slots.innerHTML = ''
    save.equipped.forEach((id, i) => {
      const d = document.createElement('div')
      d.className = 'slot-box' + (id ? '' : ' empty')
      d.dataset.slot = String(i)
      d.innerHTML = id
        ? `<span class="ico">${abilityDef(id).icon}</span><span>Slot ${i + 1}: ${abilityDef(id).name} · ${ABILITY.cooldown[id]}s cooldown</span>`
        : `<span class="ico">⬚</span><span>Slot ${i + 1}: empty</span>`
      slots.appendChild(d)
    })
    const list = $('shopList')
    list.innerHTML = ''
    list.classList.toggle('intro', this.shop.dataset.shown !== '1')
    this.shop.dataset.shown = '1'
    ABILITIES.forEach((a, k) => {
      const owned = save.owned[a.id]
      const isEq = save.equipped.includes(a.id)
      const card = document.createElement('div')
      card.className = `shop-item r-${a.rarity}` + (isEq ? ' equipped' : '') + (owned ? ' owned' : ' locked') + (flash === a.id ? ' bought' : '')
      card.dataset.id = a.id
      card.dataset.rarity = a.rarity
      card.style.setProperty('--i', String(k))
      card.innerHTML = `
        <span class="rarity-badge r-${a.rarity}" title="${GACHA.names[a.rarity]}">${a.rarity}</span>
        ${isEq ? '<span class="badge">EQUIPPED</span>' : owned ? '<span class="badge own">OWNED</span>' : '<span class="badge lock">🔒 ROLL IT</span>'}
        <div class="top"><span class="ico">${a.icon}</span><div><div class="name">${a.name}</div><div class="owned">${GACHA.names[a.rarity]} · ⏱ ${ABILITY.cooldown[a.id]}s cooldown</div></div></div>
        <p class="desc">${a.desc}</p>
        <div class="acts">
          <button class="btn eq" type="button" ${owned && !isEq ? '' : 'disabled'}>${isEq ? 'Equipped' : owned ? 'Equip' : 'Not rolled yet'}</button>
        </div>`
      card.querySelector('.eq')!.addEventListener('click', (e) => { e.preventDefault(); onEquip(a.id) })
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

  /** The roll reveal: a magic orb charges (longer for rarer pulls), then bursts into the ability card.
   *  C plain, R blue glow, SR gold burst, SSR purple screen flash + shake + spark storm + glowing banner. */
  revealRoll(res: RollResult, onDone: () => void, sound: { charge(r: Rarity): void; reveal(r: Rarity): void }) {
    const el = $('gachaReveal')
    const def = abilityDef(res.id)
    const r = res.rarity
    const charge = { C: 700, R: 900, SR: 1150, SSR: 1600 }[r]
    this.gachaOpen = true
    $<HTMLButtonElement>('btnRoll').disabled = true
    el.className = `gacha-reveal r-${r} charging`
    el.dataset.rarity = r
    el.dataset.phase = 'charging'
    el.style.setProperty('--charge', `${charge}ms`)
    el.innerHTML = `
      <div class="rv-tint"></div>
      <div class="rv-rays"></div>
      <div class="rv-orb"><span></span></div>
      <div class="rv-burst"></div>
      <div class="rv-card r-${r}">
        <div class="rv-banner"><b>${r}</b><span>${GACHA.names[r]}${r === 'SSR' ? '!!' : r === 'SR' ? '!' : ''}</span></div>
        <div class="rv-ico">${def.icon}</div>
        <div class="rv-name">${def.name}</div>
        <div class="rv-note">${res.dupe ? `Duplicate! Johnny refunds <b>🪙${res.refund}</b>` : '<b>NEW!</b> Unlocked for good'}</div>
        <button class="btn rv-ok" type="button">${r === 'SSR' ? 'INCREDIBLE!' : r === 'SR' ? 'Awesome!' : 'Nice!'}</button>
      </div>`
    el.hidden = false
    sound.charge(r)
    const shop = this.shop.querySelector<HTMLElement>('.shop-panel')!
    let closed = false
    const close = () => {
      if (closed || el.dataset.phase !== 'open') return
      closed = true
      el.dataset.phase = 'closing'
      el.classList.add('closing')
      setTimeout(() => { el.hidden = true; el.innerHTML = ''; el.dataset.phase = ''; this.gachaOpen = false; onDone() }, 260)
    }
    setTimeout(() => {
      el.classList.remove('charging'); el.classList.add('open'); el.dataset.phase = 'open'
      sound.reveal(r)
      const n = { C: 0, R: 14, SR: 30, SSR: 64 }[r]
      const burst = el.querySelector('.rv-burst')!
      for (let i = 0; i < n; i++) {
        const p = document.createElement('i')
        const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * (r === 'SSR' ? 320 : 200)
        p.style.setProperty('--dx', `${Math.cos(a) * d}px`)
        p.style.setProperty('--dy', `${Math.sin(a) * d}px`)
        p.style.setProperty('--s', `${4 + Math.random() * (r === 'SSR' ? 9 : 6)}px`)
        p.style.setProperty('--t', `${0.6 + Math.random() * 0.8}s`)
        burst.appendChild(p)
      }
      if (r === 'SSR' || r === 'SR') { shop.classList.remove('shake', 'shake-sm'); void shop.offsetWidth; shop.classList.add(r === 'SSR' ? 'shake' : 'shake-sm') }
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
      const frac = id ? Math.min(1, left / ABILITY.cooldown[id]) : 0
      const ready = !!id && left <= 0
      b.classList.toggle('empty', !id)
      b.classList.toggle('cooling', !!id && !ready)
      b.classList.toggle('ready', ready && race.aiming !== i)
      b.classList.toggle('aiming', race.aiming === i)
      b.dataset.ability = id ?? ''
      b.style.setProperty('--cd', String(frac))
      const label = id ? `Use ${abilityDef(id).name}${ready ? '' : ` (ready in ${Math.ceil(left)}s)`}` : 'No ability equipped'
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label)
      const ico = id ? abilityDef(id).icon : '✨'
      const icoEl = b.querySelector('.ico')!
      if (icoEl.textContent !== ico) icoEl.textContent = ico
      const n = ready || !id ? '' : String(Math.ceil(left))
      const nEl = b.querySelector('.cdn')!
      if (nEl.textContent !== n) nEl.textContent = n
      const k = i === 0 ? 'E' : String(i + 1)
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
    fill.classList.toggle('reverse', p.fwdSpeed < -2)
    fill.classList.toggle('boost', p.boostTimer > 0 || p.rocketTimer > 0)
    $('speedLabel').textContent = p.fwdSpeed < -2 ? 'REV' : (p.boostTimer > 0 || p.rocketTimer > 0) && p.fwdSpeed > p.topSpeed ? 'BOOST!' : frac > 0.97 ? 'TOP!' : `${Math.round(frac * 100)}%`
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
    else if (p.fwdSpeed < -6) { text = 'REVERSING'; cls = 'rev' }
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

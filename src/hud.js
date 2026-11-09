import { balance, upgradePrice, waveMultipliers } from './config.js';

export function readBest() {
  try {
    return Number(localStorage.getItem('whiskerwood-best')) || 0;
  } catch {
    return 0;
  }
}

export function rememberBest(wave) {
  try {
    const best = Math.max(readBest(), wave);
    localStorage.setItem('whiskerwood-best', String(best));
    return best;
  } catch {
    return wave;
  }
}

const WEAPON_IDS = ['pistol', 'smg', 'shotgun', 'rifle'];

export class Hud {
  constructor(game) {
    this.game = game;
    this.root = document.getElementById('ui');
    this.root.innerHTML = `
      <div id="vignette"></div>
      <div id="boss-wrap" hidden>
        <div id="boss-name"></div>
        <div class="track"><div id="boss-fill"></div></div>
      </div>
      <div id="top-stack">
        <div id="wave-chip" class="chip">Wave 1</div>
        <div id="countdown"></div>
        <div id="announce"><strong id="announce-title"></strong><span id="announce-sub"></span></div>
      </div>
      <div id="coin-chip" class="chip"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 16c6-7 13-7 17-4l8-5-3 9 3 9-8-5c-4 3-11 3-17-4z" fill="#e4b15a"/><circle cx="11" cy="16" r="1.3" fill="#24170f"/></svg><span id="coins">0</span></div>
      <div id="hp-chip" class="chip">
        <div class="hp-label"><span>Health</span><span id="hp-text">100</span></div>
        <div class="track"><div id="hp-fill"></div></div>
      </div>
      <div id="weapon-chip" class="chip">
        <div id="weapon-name">Pocket pistol</div>
        <div id="ammo">12 / 12</div>
        <div id="reload-track" hidden><div id="reload-fill"></div></div>
        <div id="slots"></div>
      </div>
      <div id="hint" class="chip">Click to look · Esc releases · WASD · click fire · R reload · 1–4 guns · B build</div>
      <div id="build-chip" class="chip" hidden></div>
      <div id="lock-hint" hidden>Click to look</div>
      <div id="hit-dir" hidden><i></i></div>
      <div id="debug-chip" class="chip" hidden></div>
      <div id="stats" hidden></div>
      <section id="screen-start" class="card">
        <p class="kicker">A clearing at the edge of the timber</p>
        <h1>Whiskerwood</h1>
        <p class="lead">Evil cats are pouring out of the trees. You have a pistol, a round of fish coin, and whatever you can raise between the waves.</p>
        <ul>
          <li><b>Click</b> to look, <b>Esc</b> to release the mouse</li>
          <li><b>WASD</b> moves with your view, <b>Shift</b> sprint, <b>click</b> shoot</li>
          <li><b>R</b> reload · <b>1–4</b> weapons · <b>B</b> build</li>
          <li>In build mode the ghost sits on the ground under the crosshair. <b>Q/E</b> rotate, <b>Z/X</b> or wheel to choose</li>
          <li>Every 5th wave, Mara opens her pack. Every 20th, King Bramble walks in.</li>
        </ul>
        <p id="best-line" class="muted"></p>
        <button id="start-btn" class="primary" type="button">Take the watch</button>
      </section>
      <section id="screen-shop" class="card shop" hidden>
        <div class="shop-head">
          <div class="bust" aria-hidden="true"><i></i><i></i><b></b></div>
          <div>
            <p class="kicker">Mara's pack</p>
            <h2 id="shop-title">The peddler</h2>
            <p id="shop-line"></p>
          </div>
        </div>
        <div id="shop-list"></div>
        <button id="shop-continue" class="primary" type="button">Back to the clearing</button>
      </section>
      <section id="screen-over" class="card" hidden>
        <p class="kicker">The timber goes quiet</p>
        <h1>The clearing fell</h1>
        <p id="over-copy"></p>
        <button id="over-restart" class="primary" type="button">Try again</button>
      </section>
      <div id="crosshair" hidden><span></span><span></span><span></span><span></span></div>
      <pre id="selftest" hidden></pre>
    `;
    this.el = {
      vignette: this.root.querySelector('#vignette'),
      bossWrap: this.root.querySelector('#boss-wrap'),
      bossName: this.root.querySelector('#boss-name'),
      bossFill: this.root.querySelector('#boss-fill'),
      wave: this.root.querySelector('#wave-chip'),
      countdown: this.root.querySelector('#countdown'),
      announce: this.root.querySelector('#announce'),
      announceTitle: this.root.querySelector('#announce-title'),
      announceSub: this.root.querySelector('#announce-sub'),
      coins: this.root.querySelector('#coins'),
      hpFill: this.root.querySelector('#hp-fill'),
      hpText: this.root.querySelector('#hp-text'),
      hpChip: this.root.querySelector('#hp-chip'),
      weaponName: this.root.querySelector('#weapon-name'),
      ammo: this.root.querySelector('#ammo'),
      reloadTrack: this.root.querySelector('#reload-track'),
      reloadFill: this.root.querySelector('#reload-fill'),
      slots: this.root.querySelector('#slots'),
      hint: this.root.querySelector('#hint'),
      build: this.root.querySelector('#build-chip'),
      lock: this.root.querySelector('#lock-hint'),
      debug: this.root.querySelector('#debug-chip'),
      stats: this.root.querySelector('#stats'),
      start: this.root.querySelector('#screen-start'),
      shop: this.root.querySelector('#screen-shop'),
      shopTitle: this.root.querySelector('#shop-title'),
      shopLine: this.root.querySelector('#shop-line'),
      shopList: this.root.querySelector('#shop-list'),
      over: this.root.querySelector('#screen-over'),
      overCopy: this.root.querySelector('#over-copy'),
      crosshair: this.root.querySelector('#crosshair'),
      hitDir: this.root.querySelector('#hit-dir'),
      best: this.root.querySelector('#best-line'),
      selftest: this.root.querySelector('#selftest'),
    };
    this.el.bossName.textContent = balance.boss.name;
    const best = readBest();
    this.el.best.textContent = best ? `Best watch: wave ${best}` : 'No watch has held yet.';
    this.root.querySelector('#start-btn').addEventListener('click', () => {
      game.audio.ensure();
      game.renderer.domElement.requestPointerLock();
      game.startRun();
    });
    this.root.querySelector('#shop-continue').addEventListener('click', () => {
      game.continueFromShop();
      game.renderer.domElement.requestPointerLock();
    });
    this.root.querySelector('#over-restart').addEventListener('click', () => location.reload());
    this.el.shopList.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-buy]');
      if (!btn || btn.disabled) return;
      const { buy, id } = btn.dataset;
      if (buy === 'weapon') game.player.buyWeapon(id);
      if (buy === 'upgrade') game.player.buyUpgrade(id);
      if (buy === 'structure') game.player.buyStructure(id);
      this.renderShop();
      this.update();
    });
    this.renderSlots();
    if (game.launch.debug) {
      const bits = [`starts at wave ${game.launch.startWave}`];
      if (game.launch.stipend) bits.push(`${game.launch.coins} stipend coins`);
      if (game.launch.god) bits.push('god mode');
      if (game.launch.startGun) bits.push(game.launch.startGun);
      this.el.debug.hidden = false;
      this.el.debug.textContent = `Debug · ${bits.join(' · ')}`;
    }
  }

  renderSlots() {
    this.el.slots.innerHTML = WEAPON_IDS.map((id) => {
      const spec = balance.weapons[id];
      return `<span data-slot="${id}">${spec.slot} ${spec.label.split(' ').pop()}</span>`;
    }).join('');
  }

  announce(title, sub) {
    this.el.announceTitle.textContent = title;
    this.el.announceSub.textContent = sub || '';
    this.el.announce.classList.remove('show');
    void this.el.announce.offsetWidth;
    this.el.announce.classList.add('show');
  }

  setWave(wave) {
    this.el.wave.textContent = `Wave ${wave}`;
  }

  showPlay() {
    this.el.start.hidden = true;
    this.el.over.hidden = true;
    this.el.shop.hidden = true;
  }

  showShop() {
    const wave = this.game.waves.wave;
    const line = balance.shop.lines[(Math.floor(wave / balance.shop.every) - 1) % balance.shop.lines.length] || balance.shop.lines[0];
    this.el.shopTitle.textContent = `After wave ${wave}`;
    this.el.shopLine.textContent = line;
    this.el.shop.hidden = false;
    this.renderShop();
  }

  hideShop() {
    this.el.shop.hidden = true;
  }

  renderShop() {
    const player = this.game.player;
    const weapons = WEAPON_IDS.map((id) => {
      const spec = balance.weapons[id];
      const owned = player.weapons[id];
      return row({
        buy: 'weapon',
        id,
        name: spec.label,
        desc: `${spec.damage} dmg · ${spec.mag} rounds · ${spec.pellets > 1 ? `${spec.pellets} pellets` : 'single shot'}`,
        price: owned ? 'Carried' : spec.price,
        disabled: owned || player.coins < spec.price,
      });
    }).join('');
    const upgrades = Object.entries(balance.upgrades).map(([id, spec]) => {
      const stacks = player.stacks[id];
      const maxed = stacks >= spec.maxStacks;
      const price = upgradePrice(id, stacks);
      return row({
        buy: 'upgrade',
        id,
        name: `${spec.label} · ${stacks}/${spec.maxStacks}`,
        desc: spec.desc,
        price: maxed ? 'Maxed' : price,
        disabled: maxed || player.coins < price,
      });
    }).join('');
    const structures = balance.buildOrder.map((id) => {
      const spec = balance.structures[id];
      return row({
        buy: 'structure',
        id,
        name: `${spec.label} · ${player.inventory[id]} held`,
        desc: `${spec.desc} ${spec.hp} HP.`,
        price: spec.price,
        disabled: player.coins < spec.price,
      });
    }).join('');
    this.el.shopList.innerHTML = `
      <div class="shop-col"><h3>Guns</h3>${weapons}</div>
      <div class="shop-col"><h3>Upgrades</h3>${upgrades}</div>
      <div class="shop-col"><h3>Structures</h3>${structures}</div>
    `;
  }

  showOver({ wave, kills, coins, best }) {
    const line = wave >= 20
      ? 'You looked King Bramble in the eye.'
      : wave >= 5
        ? 'You held long enough to meet the peddler.'
        : 'The forest barely noticed.';
    this.el.overCopy.textContent = `${line} Wave ${wave}. ${kills} cats down. ${coins} fish coin earned. Best watch: wave ${best}.`;
    this.el.over.hidden = false;
    this.el.crosshair.hidden = true;
  }

  pulseDamage(angle = null) {
    this.el.vignette.classList.remove('hurt');
    void this.el.vignette.offsetWidth;
    this.el.vignette.classList.add('hurt');
    clearTimeout(this.hurtTimer);
    this.hurtTimer = setTimeout(() => this.el.vignette.classList.remove('hurt'), 320);
    if (angle === null || !Number.isFinite(angle)) return;
    this.el.hitDir.hidden = false;
    this.el.hitDir.style.transform = `translate(-50%, -50%) rotate(${angle}rad)`;
    this.el.hitDir.classList.remove('show');
    void this.el.hitDir.offsetWidth;
    this.el.hitDir.classList.add('show');
    clearTimeout(this.hitDirTimer);
    this.hitDirTimer = setTimeout(() => {
      this.el.hitDir.classList.remove('show');
      this.el.hitDir.hidden = true;
    }, 560);
  }

  flashCrosshair() {
    this.el.crosshair.classList.add('hit');
    clearTimeout(this.hitTimer);
    this.hitTimer = setTimeout(() => this.el.crosshair.classList.remove('hit'), 70);
  }

  showSelfTest(text, ok) {
    this.el.selftest.hidden = false;
    this.el.selftest.textContent = text;
    this.el.selftest.dataset.ok = ok ? 'yes' : 'no';
  }

  update() {
    const game = this.game;
    const player = game.player;
    const playing = game.state === 'play';
    this.el.coins.textContent = String(player.coins);
    const ratio = player.maxHp > 0 ? Math.max(0, player.hp) / player.maxHp : 0;
    this.el.hpFill.style.width = `${ratio * 100}%`;
    this.el.hpText.textContent = `${Math.max(0, Math.ceil(player.hp))}`;
    this.el.hpChip.classList.toggle('low', ratio < 0.3 && ratio > 0);
    const spec = balance.weapons[player.current];
    this.el.weaponName.textContent = spec.label;
    this.el.ammo.textContent = player.reloadT > 0
      ? 'Reloading'
      : `${player.mag[player.current]} / ${spec.mag}`;
    this.el.reloadTrack.hidden = player.reloadT <= 0;
    if (player.reloadT > 0) {
      this.el.reloadFill.style.width = `${(1 - player.reloadT / spec.reload) * 100}%`;
    }
    for (const slot of this.el.slots.children) {
      const id = slot.dataset.slot;
      slot.classList.toggle('on', id === player.current);
      slot.classList.toggle('locked', !player.weapons[id]);
    }
    const boss = game.enemies.getBoss();
    this.el.bossWrap.hidden = !boss;
    if (boss) this.el.bossFill.style.width = `${Math.max(0, boss.hp / boss.maxHp) * 100}%`;

    const build = playing && player.buildMode;
    this.el.build.hidden = !build;
    if (build) this.el.build.textContent = game.structures.ghostStatus || 'Build';
    this.el.hint.hidden = game.state !== 'play' || build;
    this.el.crosshair.hidden = !playing;
    this.el.crosshair.classList.toggle('build', build);
    const locked = document.pointerLockElement === game.renderer.domElement;
    this.el.lock.hidden = !playing || locked;
    document.body.classList.toggle('locked', playing && locked);

    if (game.waves.phase === 'countdown' && playing) {
      this.el.countdown.hidden = false;
      this.el.countdown.textContent = `They arrive in ${Math.ceil(game.waves.phaseTimer)}`;
    } else this.el.countdown.hidden = true;

    const flags = [];
    if (player.god) flags.push('god');
    if (game.launch.debug && !player.god) flags.push('debug');
    if (flags.length && game.launch.debug) {
      this.el.debug.hidden = false;
      if (player.god && !this.el.debug.textContent.includes('god')) {
        this.el.debug.textContent = `${this.el.debug.textContent} · god`.replace('· god · god', '· god');
      }
    }
    if (player.god) this.el.debug.hidden = false;

    this.el.stats.hidden = !game.statsOn;
    if (game.statsOn) {
      const m = waveMultipliers(game.waves.wave || 1);
      const s = balance.scaling;
      this.el.stats.textContent = [
        `Wave ${game.waves.wave} · ${game.fps.toFixed(0)} fps`,
        `HP ×${m.hp.toFixed(2)}   ( +${s.hpPerWave} / wave )`,
        `SPD ×${m.speed.toFixed(2)}  ( +${s.speedPerWave} / wave, cap ${s.speedCap} )`,
        `DMG ×${m.damage.toFixed(2)}  ( +${s.damagePerWave} / wave )`,
        `Alive ${game.enemies.aliveCount()} · structures ${game.structures.list.length}`,
        'F2 skip wave · F3 coins · F4 god · F8 boss',
      ].join('\n');
    }
  }
}

function row({ buy, id, name, desc, price, disabled }) {
  const label = typeof price === 'number' ? `${price}` : price;
  return `<div class="item"><div><strong>${name}</strong><span>${desc}</span></div><button type="button" data-buy="${buy}" data-id="${id}" ${disabled ? 'disabled' : ''}>${label}</button></div>`;
}

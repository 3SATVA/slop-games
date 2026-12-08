import assert from 'node:assert/strict';
import { allProducts, factorPairs, parsePairs, tierFor, pickLevelNumbers, numberWeight, applyAttempt, isMastered, isHard, LEARN } from './src/logic.js';
const P = allProducts();
assert.ok(P.includes(9) && P.includes(27) && P.includes(36) && P.includes(144));
assert.ok(!P.includes(8) && !P.includes(13));
assert.deepEqual(factorPairs(24), [[2,12],[3,8],[4,6]]);
assert.deepEqual(factorPairs(49), [[7,7]]);
assert.deepEqual(factorPairs(12), [[2,6],[3,4]]);
assert.deepEqual(factorPairs(9), [[3,3]]);
const dist = {}; for (const n of P) { const k = factorPairs(n).length; dist[k] = (dist[k]||[]).concat(n); }
console.log('products:', P.length, 'by pair count:', Object.fromEntries(Object.entries(dist).map(([k,v])=>[k, v.length+': '+v.join(',')])));
const eq = (t, n, exp) => assert.deepEqual(parsePairs(t, n).map(p=>p.join('x')).sort(), exp.sort(), `"${t}" for ${n}`);
eq('eight times three', 24, ['3x8']);
eq('8 x 3', 24, ['3x8']);
eq('8x3', 24, ['3x8']);
eq('8 × 3', 24, ['3x8']);
eq('8 times 3', 24, ['3x8']);
eq('three eights', 24, ['3x8']);
eq('6 and 4', 24, ['4x6']);
eq('six by four', 24, ['4x6']);
eq('ate times tree', 24, ['3x8']);
eq('six times for', 24, ['4x6']);
eq('to times twelve', 24, ['2x12']);
eq('two times twelve too', 24, ['2x12']);
eq('eight times three and six times four and twelve times two', 24, ['3x8','4x6','2x12']);
eq('8 * 3, 6 * 4', 24, ['3x8','4x6']);
eq('seven times seven', 49, ['7x7']);
eq('7 7', 49, ['7x7']);
eq('77', 49, ['7x7']);
eq('twenty four is eight times three', 24, ['3x8']);
eq('nine times five', 24, []);
eq('one times twenty four', 24, []);
eq('Eight times eight.', 64, ['8x8']);
eq('twelve twelves', 144, ['12x12']);
eq('eleven times eleven', 121, ['11x11']);
eq('3 times 4 2 times 6', 12, ['3x4','2x6']);
eq('three times four', 12, ['3x4']);
eq('ten times ten', 100, ['10x10']);
eq('5 times 12 and 6 times 10', 60, ['5x12','6x10']);
assert.equal(tierFor(1).name,'blue'); assert.equal(tierFor(3).name,'orange');
console.log('ALL TESTS PASSED');
assert.deepEqual(parsePairs('eight times three | eight times tree . six', 24).map(p=>p.join('x')), ['3x8']);
assert.deepEqual(parsePairs('eight . three', 24), []);
console.log('break tests ok');

// ---------- Adaptive selector ----------
{
  let seed = 42; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  // fresh player: level 1 already mixes in harder numbers, all distinct
  for (let i = 0; i < 50; i++) {
    const L = pickLevelNumbers({ rnd });
    assert.equal(L.length, 10); assert.equal(new Set(L).size, 10);
    assert.ok(L.filter(isHard).length >= LEARN.MIN_HARD, 'mix of hard numbers');
  }
  // retry slot lands in the second half
  for (let i = 0; i < 50; i++) { const L = pickLevelNumbers({ retry: 24, rnd }); assert.ok(L.indexOf(24) >= 5 && L.lastIndexOf(24) === L.indexOf(24)); }
  // weights never 0
  const fast = applyAttempt(applyAttempt(applyAttempt(null, 1.1, 1, 1, 1), 1.2, 1, 2, 2), 1.0, 1, 3, 3);
  assert.ok(isMastered(fast));
  for (const r of [3, 4, 10, 1000]) assert.ok(numberWeight(24, fast, r) > 0);
  assert.ok(numberWeight(24, fast, 4) <= 0.06 && numberWeight(24, fast, 40) > 0.5, 'mastered: low, grows when overdue');
  const black = applyAttempt(null, 12, 0, 1, 1);
  const slow = applyAttempt(null, 9, 1, 1, 1);
  assert.ok(numberWeight(7, black, 2) > numberWeight(7, slow, 2) && numberWeight(7, slow, 2) > numberWeight(7, fast, 4));
  const slowAgain = applyAttempt(JSON.parse(JSON.stringify(fast)), 5, 1, 4, 4);
  assert.ok(!isMastered(slowAgain) && slowAgain.streak === 0, 'slow answer resets mastery');

  // simulate a player over many levels: knows small tables fast, learns others over time
  const P = allProducts(); const stats = {}; const seenLevel = {}; const appear = {};
  let round = 0; const skill = Object.fromEntries(P.map((n) => [n, n <= 36 ? 0.9 : 0.1]));
  for (let lvl = 0; lvl < 300; lvl++) {
    round++;
    const L = pickLevelNumbers({ stats, round, rnd });
    const newOnes = L.filter((n) => !(stats[n] && stats[n].count)).length;
    if (Object.keys(stats).length >= 10) assert.ok(newOnes <= LEARN.NEW_PER_LEVEL, 'new numbers introduced gradually');
    for (const n of L) {
      appear[n] = (appear[n] || 0) + 1; if (!(n in seenLevel)) seenLevel[n] = lvl;
      const ok = rnd() < 0.5 + skill[n] / 2; const t = ok ? (skill[n] > 0.8 ? 1 + rnd() * 0.8 : 2 + 6 * (1 - skill[n]) * rnd()) : 12;
      stats[n] = applyAttempt(stats[n], t, ok ? 1 : 0, round, lvl * 100 + L.indexOf(n));
      skill[n] = Math.min(0.97, skill[n] + 0.04); // practice helps
    }
    for (const n of P) assert.ok(numberWeight(n, stats[n], round) > 0, 'weight > 0');
  }
  assert.equal(Object.keys(seenLevel).length, P.length, 'every number gets introduced');
  const mastered = P.filter((n) => isMastered(stats[n]));
  assert.ok(mastered.length > 10, 'player masters many numbers: ' + mastered.length);
  // mastered numbers still come back now and then (never excluded): check appearances in the last 100 levels
  const late = {}; let r2 = round;
  for (let i = 0; i < 100; i++) { r2++; for (const n of pickLevelNumbers({ stats, round: r2, rnd })) late[n] = (late[n] || 0) + 1; }
  const missing = P.filter((n) => !late[n]);
  assert.ok(missing.length === 0, 'every number appears again within 100 levels; missing: ' + missing);
  console.log('selector ok: introduced all', P.length, '| mastered', mastered.length, '| late-appearance range', Math.min(...Object.values(late)), '-', Math.max(...Object.values(late)));
  console.log('first 3 levels of a fresh player:'); seed = 7; for (let i = 0; i < 3; i++) console.log('  ', pickLevelNumbers({ rnd }).join(', '));
}
{
  // half mastered, half slow: mastered still show up occasionally, slow/unknown ones dominate
  let seed = 3; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const P = allProducts(); const stats = {};
  for (const n of P) for (let k = 0; k < 3; k++) stats[n] = applyAttempt(stats[n], n <= 36 ? 1.2 : 7, 1, 10, k + 1);
  const cnt = {}; for (let r = 11; r < 211; r++) for (const n of pickLevelNumbers({ stats, round: r, rnd })) cnt[n] = (cnt[n] || 0) + 1;
  const m = P.filter((n) => n <= 36), s = P.filter((n) => n > 36);
  const avg = (a) => a.reduce((x, n) => x + (cnt[n] || 0), 0) / a.length;
  assert.ok(m.every((n) => cnt[n] > 0), 'mastered numbers still appear');
  assert.ok(avg(s) > 2 * avg(m), 'slow ones appear much more');
  console.log(`static sim: mastered avg ${avg(m).toFixed(1)} vs slow avg ${avg(s).toFixed(1)} appearances in 200 levels`);
}

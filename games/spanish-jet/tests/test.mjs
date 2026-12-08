// Unit tests: node tests/test.mjs
import assert from 'node:assert/strict';
import { allItems, itemById, checkAnswer, fold, numToEs, makeItem, segments, MAX_TIER } from '../src/lang.js';
import { DIFFS, diffInfo, diffPool, openStage, mainWords, syllables, pickLevelItems, applyAttempt, isLearned, isMastered, status, itemWeight, unlockedTier, newQuota, tierStats, LEARN } from '../src/learn.js';
import { UNITS } from '../src/curriculum.js';
import { Transcript } from '../src/speech.js';

let pass = 0;
const I = allItems();
// ---------- curriculum sanity ----------
assert.ok(I.length >= 900, 'curriculum is large: ' + I.length);
assert.equal(new Set(I.map((x) => x.id)).size, I.length, 'ids unique');
for (const it of I) {
  assert.ok(/^[a-z0-9][a-z0-9.-]{0,63}$/.test(it.id), 'id format ' + it.id);
  assert.ok(it.slots.length >= 1, 'has slots ' + it.id);
  assert.ok(it.display && !/[\[\]()|]/.test(it.display), 'clean display ' + it.id + ' ' + it.display);
  // the displayed answer (said exactly) must be accepted, with and without accents and punctuation
  assert.ok(checkAnswer(it, it.display).ok, 'display accepted: ' + it.id + ' → ' + it.display);
  const plain = it.display.normalize('NFD').replace(/[\u0300-\u036f¿?¡!.,]/g, '');
  assert.ok(checkAnswer(it, plain).ok, 'accentless accepted: ' + it.id);
  for (const a of it.also) assert.ok(checkAnswer(it, a).ok, 'alt accepted: ' + it.id + ' → ' + a);
  pass += 2;
}
// every unit has a valid tier, and higher tiers exist
const tiers = new Set(I.map((x) => x.tier)); assert.equal(tiers.size, MAX_TIER + 1); // tiers 0..MAX
console.log('curriculum:', I.length, 'items,', UNITS.length, 'units,', MAX_TIER, 'tiers — every displayed answer accepted');

// ---------- numbers & normalisation ----------
assert.equal(numToEs(47), 'cuarenta y siete'); assert.equal(numToEs(100), 'cien'); assert.equal(numToEs(105), 'ciento cinco');
assert.equal(numToEs(2026), 'dos mil veintiséis'); assert.equal(numToEs(500), 'quinientos'); assert.equal(numToEs(1000), 'mil'); assert.equal(numToEs(16), 'dieciséis');
assert.equal(fold('¿Cómo estás?'), fold('como estas'));
assert.equal(fold('Tengo 15 años'), fold('tengo quince anos'));
assert.equal(fold('Son las 3:30'), fold('son las tres treinta'));
assert.equal(fold('vaso'), fold('baso')); assert.equal(fold('llave'), fold('yave')); assert.equal(fold('hola'), fold('ola'));
assert.notEqual(fold('hablo'), fold('habla')); assert.notEqual(fold('perro'), fold('pero'));

// ---------- matcher ----------
const yes = (id, t) => { const it = itemById(id); assert.ok(it, 'no item ' + id); assert.ok(checkAnswer(it, t).ok, `should ACCEPT "${t}" for ${id} (${it.display})`); pass++; };
const no = (id, t) => { const it = itemById(id); assert.ok(it, 'no item ' + id); assert.ok(!checkAnswer(it, t).ok, `should REJECT "${t}" for ${id} (${it.display})`); pass++; };
// nouns: article optional, indefinite OK, gender must be right; regional synonyms
yes('school.the-backpack', 'la mochila'); yes('school.the-backpack', 'mochila'); yes('school.the-backpack', 'una mochila');
no('school.the-backpack', 'el mochila'); no('school.the-backpack', 'un mochila');
assert.equal(checkAnswer(itemById('school.the-backpack'), 'el mochila').note, 'article');
yes('town.the-car', 'el carro'); yes('town.the-car', 'el coche'); yes('town.the-car', 'auto'); no('town.the-car', 'la carro');
yes('town.the-bus', 'el camión'); yes('town.the-bus', 'el autobus'); yes('food.the-water', 'el agua'); no('food.the-water', 'la agua');
yes('school.the-computer', 'computadora'); yes('school.the-computer', 'el ordenador');
yes('food.the-juice', 'el jugo'); yes('clothes.the-jacket', 'la chamarra'); yes('clothes.the-t-shirt', 'la playera');
yes('food.the-tomato', 'jitomate'); yes('house.the-bedroom', 'la recámara'); yes('house.the-bedroom', 'el cuarto'); no('house.the-bedroom', 'el recámara');
yes('school.the-pencil', 'el lapiz'); yes('school.the-pencil', 'El lápiz.');
no('school.the-pencil', 'la pluma'); no('food.the-apple', 'la naranja');
// sentences: optional subject pronoun, accents optional, grammar checked
yes('tener.i-m-hungry', 'tengo hambre'); yes('tener.i-m-hungry', 'Yo tengo hambre'); yes('tener.i-m-hungry', 'tengo mucha hambre');
no('tener.i-m-hungry', 'tiene hambre'); no('tener.i-m-hungry', 'no tengo hambre'); no('tener.i-m-hungry', 'estoy hambre'); no('tener.i-m-hungry', 'tengo');
yes('estar.i-m-tired', 'estoy cansado'); yes('estar.i-m-tired', 'estoy cansada'); no('estar.i-m-tired', 'soy cansado'); no('estar.i-m-tired', 'estoy cansados');
yes('estar.he-is-bored-right-now', 'está aburrido'); no('estar.he-is-bored-right-now', 'es aburrido');
yes('estar.he-is-boring', 'él es aburrido'); no('estar.he-is-boring', 'él está aburrido');
yes('present.we-live-in-a-big-city', 'vivimos en una ciudad grande'); yes('present.we-live-in-a-big-city', 'nosotras vivimos en una gran ciudad');
no('present.we-live-in-a-big-city', 'vivo en una ciudad grande'); no('present.we-live-in-a-big-city', 'vivimos en un ciudad grande');
yes('present.i-speak-spanish-and-english', 'hablo español e inglés'); yes('present.i-speak-spanish-and-english', 'Yo hablo español y inglés');
no('present.i-speak-spanish-and-english', 'habla español e inglés');
// gustar
yes('gustar.i-like-dogs', 'me gustan los perros'); yes('gustar.i-like-dogs', 'a mí me gustan los perros'); no('gustar.i-like-dogs', 'me gusta los perros'); no('gustar.i-like-dogs', 'yo gusto los perros');
no('gustar.i-like-dogs', 'no me gustan los perros');
yes('gustar.we-like-mexican-food', 'nos gusta la comida mexicana'); yes('gustar.we-like-mexican-food', 'A nosotros nos gusta la comida mexicana'); no('gustar.we-like-mexican-food', 'nos gustan la comida mexicana');
yes('gustar.i-don-t-like-vegetables-at-all', 'no me gustan nada las verduras'); no('gustar.i-don-t-like-vegetables-at-all', 'me gustan las verduras');
// questions: punctuation optional; tú vs usted when the prompt allows
yes('greet.what-s-your-name-tu', '¿Cómo te llamas?'); yes('greet.what-s-your-name-tu', 'como te llamas'); no('greet.what-s-your-name-tu', 'como se llama');
yes('greet.what-s-your-name-formal', 'cómo se llama usted'); yes('qwords.where-to', 'a dónde'); yes('qwords.where-to', 'adonde');
// ir a + inf
yes('future.i-m-going-to-call-you-later-tu', 'te voy a llamar más tarde'); yes('future.i-m-going-to-call-you-later-tu', 'voy a llamarte al rato'); no('future.i-m-going-to-call-you-later-tu', 'voy a llamar más tarde');
yes('future.it-s-going-to-rain', 'va a llover'); no('future.it-s-going-to-rain', 'va llover'); no('future.it-s-going-to-rain', 'voy a llover');
// stem changers and reflexives
yes('stem.i-want-to-go-to-the-beach', 'quiero ir a la playa'); no('stem.i-want-to-go-to-the-beach', 'quero ir a la playa'); no('stem.i-want-to-go-to-the-beach', 'quiere ir a la playa');
yes('stem.i-sleep-eight-hours', 'duermo 8 horas'); no('stem.i-sleep-eight-hours', 'dormo ocho horas');
yes('reflex.i-get-up-early', 'me levanto temprano'); no('reflex.i-get-up-early', 'levanto temprano'); no('reflex.i-get-up-early', 'se levanta temprano');
// numbers & time from speech engines that write digits
yes('numcol.forty-seven', '47'); yes('numcol.forty-seven', 'cuarenta y siete'); no('numcol.forty-seven', '74');
yes('numcol.two-thousand-twenty-six', '2026'); yes('numcol.one-thousand', '1000'); yes('numcol.one-thousand', '1,000');
yes('tener.i-m-fifteen-years-old', 'Tengo 15 años'); no('tener.i-m-fifteen-years-old', 'tengo 16 años'); no('tener.i-m-fifteen-years-old', 'soy 15 años');
yes('time.it-s-3-30', 'son las 3:30'); yes('time.it-s-3-30', 'Son las 3 y media'); no('time.it-s-3-30', 'es las tres y media'); no('time.it-s-3-30', 'son las 4:30');
yes('time.it-s-one-o-clock', 'es la 1'); yes('time.it-s-one-o-clock', 'Es la una.'); no('time.it-s-one-o-clock', 'son las una');
yes('time.it-s-10-45', 'es un cuarto para las 11'); yes('time.it-s-10-45', 'son las 10:45'); no('time.it-s-10-45', '10:45');
yes('stem.the-shoes-cost-fifty-dollars', 'los zapatos cuestan $50'); yes('time.in-2010', 'en 2010');
// fillers allowed, guess-lists and long rambles not
yes('tener.i-m-hungry', 'eh, tengo hambre'); yes('tener.i-m-hungry', 'este... tengo hambre sí');
no('school.the-backpack', 'el lápiz el libro la silla la mesa la mochila la regla');
// self-correction across utterances (recogniser finals separated by " . ")
yes('tener.i-m-hungry', 'tiene hambre . tengo hambre'); yes('present.i-need-a-pencil', 'necesito . un lápiz');
// recogniser alternatives (" | ")
yes('tener.i-m-hungry', 'tengo ambre | tengo hambre');
// preterite preview
yes('past.yesterday-i-ate-tacos', 'ayer comí tacos'); yes('past.yesterday-i-ate-tacos', 'comí tacos ayer'); no('past.yesterday-i-ate-tacos', 'ayer como tacos');
yes('past.i-was-born-in-2012', 'nací en 2012'); yes('past.i-was-born-in-2012', 'yo nací en el dos mil doce');
// partial feedback
{
  const it = itemById('present.we-live-in-a-big-city');
  const r = checkAnswer(it, 'vivo en una ciudad');
  assert.equal(r.ok, false);
  assert.ok(r.slots.some((s) => s.state === 'got') && r.slots.some((s) => s.state !== 'got'), 'partial slots');
  assert.equal(r.slots[0].state, 'close', 'vivo ~ vivimos is close'); assert.equal(r.note, 'ending');
  const r2 = checkAnswer(itemById('gustar.i-like-dogs'), 'los perros me gustan'); // all words there, any order (Michael's rule)
  assert.equal(r2.ok, true);
}
// segments split finals / alternatives
assert.equal(segments('hola | ola').length, 1, 'homophones fold together'); assert.equal(segments('tengo | tiene . hambre').length, 4);

// ---------- iOS / Safari recogniser transcripts ----------
{
  // matcher tolerance on realistic iOS text
  yes('estar.my-mom-is-angry', 'Mi mamá está enojada.'); yes('estar.my-mom-is-angry', 'mi mama esta enojada'); yes('estar.my-mom-is-angry', 'Mi mamá está enojada mi mamá está enojada');
  yes('estar.my-mom-is-angry', 'Mi mamá es… Mi mamá está enojada'); yes('estar.my-mom-is-angry', 'Eh mi mamá está enojada eh'); yes('estar.my-mom-is-angry', 'Um mm mi mamá, está enojada.');
  no('estar.my-mom-is-angry', 'mi mamá está enojado'); no('estar.my-mom-is-angry', 'mi mamá no está enojada'); no('estar.my-mom-is-angry', 'mi mamá es enojada');
  yes('ser.my-dad-is-tall-and-strong', 'Mi papá es alto y fuerte.'); yes('ser.my-dad-is-tall-and-strong', 'Mi papá es alto y fuerte, sí.'); no('ser.my-dad-is-tall-and-strong', 'mi papá es alta y fuerte');
  yes('ser.who-is-that-boy', '¿Quién es ese niño?'); yes('ser.who-is-that-boy', 'Quién es ese chavo'); yes('ser.who-is-that-boy', 'quien es aquel chico');
  yes('qwords.how-do-you-spell-it', '¿Cómo se escribe?'); yes('town.the-plane', 'El avión.'); yes('town.the-plane', 'avion');
  yes('tener.i-m-fifteen-years-old', 'Tengo 15 años.'); yes('numcol.forty-seven', 'Cuarenta y 7'); yes('numcol.forty-seven', '40 y siete');
  // recogniser one-letter slips on long words are snapped; grammar-bearing vowels are not
  yes('school.the-library', 'la bibloteca'); yes('school.the-pencil', 'el la piz'); yes('school.the-computer', 'la computdora'); yes('school.the-question', 'la prregunta');
  no('estar.i-m-tired', 'estoy cansadi'); no('school.the-backpack', 'la mochilo'); yes('present.we-live-in-a-big-city', 'vivemos en una ciudad grande'); // accent: unstressed vowel slip in the stem, ending intact
}

// ---------- American-accent tolerance (Michael: "it should still recognize a gringo accent") ----------
{
  // what recognisers write for English-accented Spanish
  yes('estar.my-mom-is-angry', 'Me mama esta and ojada'); yes('estar.my-mom-is-angry', 'mi mamma esta enohada');
  yes('greet.thank-you-very-much', 'Moochas grassy ass'); yes('greet.thank-you-very-much', 'mil gracias');
  yes('ser.my-dad-is-tall-and-strong', 'me papa es alto e fuerte'); yes('ser.my-dad-is-tall-and-strong', 'Mi papa ace alto y fuerte');
  yes('town.the-plane', 'el abyon'); yes('school.the-library', 'la biblioteka'); yes('school.the-library', 'la bibloteca');
  yes('school.the-pencil', 'el la piz'); yes('school.the-question', 'la pregunda'); yes('school.the-computer', 'la computdora');
  yes('family.the-dog', 'el pero'); yes('ser.who-is-that-boy', 'Key en es ese nino');
  yes('tener.i-m-fifteen-years-old', 'tengo keen say anyos');
  // …but the grammar still has to be right
  no('estar.i-m-tired', 'estoy cansadi'); no('school.the-backpack', 'la mochilo'); no('estar.my-mom-is-angry', 'mi mamá está enojado');
  no('gustar.i-like-dogs', 'me gusta los perros'); no('present.i-speak-spanish-and-english', 'habla español e inglés');
  no('stem.i-want-to-go-to-the-beach', 'quero ir a la playa'); no('estar.i-m-tired', 'estoy cansados'); no('family.the-dog', 'los perros');
  no('school.the-student-female', 'el estudiante'); no('numcol.red', 'rosa'); no('food.the-soda', 'la sopa');
  no('school.the-backpack', 'el mochila'); no('tener.i-m-hungry', 'no tengo hambre'); no('numcol.forty-seven', 'setenta y cuatro');
}
// ---------- fill-in: keep the words already got, finish with just the missing one (any order) ----------
{
  const step = (id, said, prior) => checkAnswer(itemById(id), said, prior);
  const id = 'ser.my-dad-is-tall-and-strong';
  let r = step(id, 'mi papá es alto y', null); assert.equal(r.ok, false); assert.equal(r.slots.filter((x) => x.state === 'got').length, 5);
  r = step(id, 'fuerte', r.got); assert.equal(r.ok, true, 'saying only the missing last word completes it');
  r = step(id, 'mi papá es y fuerte', null); assert.equal(r.ok, false);
  r = step(id, 'alto', r.got); assert.equal(r.ok, true, 'saying only the missing MIDDLE word completes it');
  r = step(id, 'fuerte', null); r = step(id, 'alto', r.got); r = step(id, 'es', r.got); assert.equal(r.ok, false);
  r = step(id, 'papá y mi', r.got); assert.equal(r.ok, true, 'words one at a time, out of order');
  r = step(id, 'mi papá es alta', null); r = step(id, 'mi papá es alta y fuerte', r.got); assert.equal(r.ok, false, 'wrong ending never fills the slot');
  r = step(id, 'alto', r.got); assert.equal(r.ok, true, 'then the corrected word completes it');
  r = step(id, 'Mi papá es alto y fuerte', step(id, 'mi', null).got); assert.equal(r.ok, true, 'repeating the whole sentence still works');
  r = step('estar.my-mom-is-angry', 'mi mamá está', null); r = step('estar.my-mom-is-angry', 'and ojada', r.got); assert.equal(r.ok, true, 'accented missing word');
  r = step('tener.i-m-hungry', 'no tengo hambre', null); assert.equal(r.ok, false); assert.equal(r.got.size, 0, 'negated utterance fills nothing');
  r = step('school.the-backpack', 'el mochila', null); assert.equal(r.ok, false); r = step('school.the-backpack', 'la mochila', r.got); assert.equal(r.ok, true);
  r = step('school.the-backpack', 'el lápiz el libro la silla la mesa la mochila la regla', null); assert.equal(r.ok, false, 'guess list fills nothing');
  pass += 14;
}
console.log('matcher ok:', pass, 'checks');

// ---------- transcript assembly (iOS never-final cumulative results, Chrome finals, restarts) ----------
{
  const ok = (id, text) => checkAnswer(itemById(id), text).ok;
  const R = (...xs) => xs.map((x) => (typeof x === 'string' ? { alts: [x], isFinal: false } : x));
  // iOS: ONE result that grows for the whole session and is never final
  let t = new Transcript(); t.begin(0); t.mark(0);
  let o = t.update(R('La'), 100); assert.ok(!ok('school.the-backpack', o.text));
  o = t.update(R('La mochila'), 400); assert.ok(ok('school.the-backpack', o.text), 'first target');
  t.mark(3000); // target 2
  o = t.update(R('La mochila mi'), 5000); assert.ok(!/mochila/i.test(o.text), 'old words dropped: ' + o.text);
  o = t.update(R('La mochila mi mamá está'), 5300);
  o = t.update(R('La mochila Mi mamá está enojada'), 5600); assert.ok(ok('estar.my-mom-is-angry', o.text), 'second target: ' + o.text);
  assert.equal(o.display, 'Mi mamá está enojada');
  t.mark(9000); // target 3 (the old bug: 4+ stale words made this impossible)
  o = t.update(R('La mochila Mi mamá está enojada el'), 11000); o = t.update(R('La mochila Mi mamá está enojada El avión.'), 11400);
  assert.ok(ok('town.the-plane', o.text), 'third target: ' + o.text); assert.ok(!/mam/i.test(o.text));
  // the same item again later: stale speech must NOT answer it
  t.mark(14000); o = t.update(R('La mochila Mi mamá está enojada El avión'), 15000);
  assert.equal(o.fresh, 0); assert.ok(!ok('town.the-plane', o.text));
  // iOS revising earlier words (capitalisation/punctuation) doesn't resurrect them
  o = t.update(R('La mochila. Mi mamá está enojada. El avión. el'), 15500); assert.ok(!ok('town.the-plane', o.text), 'revision: ' + o.text);
  o = t.update(R('La mochila. Mi mamá está enojada. El avión. El avión'), 15800); assert.ok(ok('town.the-plane', o.text), 'repeat said again: ' + o.text);
  // iOS rewriting a word from BEFORE the mark (old answer re-recognised differently): still only the new words
  t.mark(17000); o = t.update(R('La mochila. Mi mamá está enojada. El avión. El avión'), 17100);
  o = t.update(R('La Mochilla. Mi mamá está enojada. El avión. El avión mi papá es alto y fuerte'), 18000);
  assert.ok(ok('ser.my-dad-is-tall-and-strong', o.text), 'realigned: ' + o.text); assert.equal(o.display, 'mi papá es alto y fuerte');
  pass += 10;
  // iOS splitting into several results that repeat the earlier text cumulatively
  t = new Transcript(); t.mark(0);
  o = t.update(R('mi', 'mi papá', 'mi papá es alto y fuerte'), 900);
  assert.equal(o.display, 'mi papá es alto y fuerte'); assert.ok(ok('ser.my-dad-is-tall-and-strong', o.text));
  // Chrome: finals + interim, alternatives on the last result
  t = new Transcript(); t.mark(0);
  o = t.update([{ alts: ['tengo ambre', 'tengo hambre'], isFinal: true }], 500); assert.ok(ok('tener.i-m-hungry', o.text), o.text);
  t.mark(2000);
  o = t.update([{ alts: ['tengo ambre', 'tengo hambre'], isFinal: true }, { alts: ['mi mamá está enojada'], isFinal: false }], 3000);
  assert.ok(ok('estar.my-mom-is-angry', o.text)); assert.ok(!/ambre/.test(o.text), 'stale alt dropped: ' + o.text);
  // a pause splits utterances: wrong try, pause, right answer (each checked on its own)
  t = new Transcript(); t.mark(0);
  t.update(R('el lápiz el libro la silla'), 500); o = t.update(R('el lápiz el libro la silla la mesa la mochila'), 3000);
  assert.ok(o.text.split(' . ').includes('la mesa la mochila'), o.text); assert.ok(ok('school.the-backpack', o.text));
  // results silently start over inside the same session (no onstart): new speech is not skipped
  t = new Transcript(); t.mark(0); t.update(R('el piso'), 100); t.mark(1000);
  o = t.update(R('Mi mamá está enojada'), 2000); assert.ok(ok('estar.my-mom-is-angry', o.text), 'silent reset: ' + o.text);
  // recogniser restarted (new session): results start over
  t.begin(5000); t.mark(5000); o = t.update(R('Mi mamá está enojada'), 6000); assert.ok(ok('estar.my-mom-is-angry', o.text));
  assert.ok(o.startedAt === 6000);
  pass += 6;
  console.log('transcript assembly ok');
}

// ---------- learning model ----------
{
  const it = itemById('tener.i-m-hungry');
  let e = applyAttempt(null, 2.0, 1, 1, 1); assert.equal(status(e, it), 'once'); assert.ok(!isLearned(e)); assert.equal(e.f, 1);
  e = applyAttempt(e, 2.2, 1, 2, 2); assert.ok(isLearned(e)); assert.ok(isMastered(e, it)); assert.equal(status(e, it), 'mastered');
  let s = applyAttempt(null, 7, 1, 1, 1); s = applyAttempt(s, 6, 1, 2, 2); assert.equal(status(s, it), 'learned', 'right twice but slow = learned, not mastered');
  const m = applyAttempt(null, 12, 0, 1, 1); assert.equal(status(m, it), 'never'); assert.equal(m.f, 0);
  e = applyAttempt(e, 12, 0, 3, 3); assert.equal(status(e, it), 'missed'); assert.ok(!isLearned(e), 'a miss un-learns');
  // weights: never > missed > once > learned (not due) > 0
  const w = (x, r) => itemWeight(it, x, r);
  const learned = applyAttempt(applyAttempt(null, 2, 1, 5, 1), 2, 1, 6, 2);
  assert.ok(w(m, 7) > w(e, 7) && w(e, 7) >= w(applyAttempt(null, 2, 1, 6, 1), 7) && w(applyAttempt(null, 2, 1, 6, 1), 7) > w(learned, 7));
  assert.ok(w(learned, 7) > 0, 'never zero');
  assert.ok(w(learned, 40) > w(learned, 8), 'overdue items grow');
  assert.ok(w(s, 9) > w(learned, 9), 'slow-learned comes back sooner than fast-learned');
}

// ---------- selector: fresh player, placement, unlocking, never-exclude ----------
const mk = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
{
  const rnd = mk(42);
  for (let i = 0; i < 40; i++) {
    const { ids, placement } = pickLevelItems({ rnd });
    assert.equal(ids.length, 10); assert.equal(new Set(ids).size, 10, 'distinct'); assert.ok(placement);
    assert.ok(ids.every((id) => itemById(id).tier <= 3), 'placement samples tiers 1–3 only');
    assert.ok(ids.filter((id) => ['sentence', 'past'].includes(itemById(id).goo) || itemById(id).kind === 's').length >= LEARN.MIN_SENT, 'sentences in the mix from level 1');
  }
  const { ids } = pickLevelItems({ rnd, retry: 'tener.i-m-hungry', stats: {} });
  assert.equal(ids.length, 10); assert.ok(ids.indexOf('tener.i-m-hungry') >= 5, 'retry goes in the second half');
}
function simulate(skillFn, levels, seed = 7, onRound = null, diff = 3, stats = {}) {
  const rnd = mk(seed); let tier = null; const tierAt = []; const newPer = []; const appear = {}; const lastAt = {};
  for (let r = 1; r <= levels; r++) {
    if (onRound) onRound(r, stats);
    const { ids, tier: t } = pickLevelItems({ stats, round: r, rnd, tier, diff }); tier = t; tierAt.push(t);
    newPer.push(ids.filter((id) => !(stats[id] && stats[id].count)).length);
    ids.forEach((id, k) => {
      const it = itemById(id); appear[id] = (appear[id] || 0) + 1; lastAt[id] = r;
      const p = skillFn(it, stats[id]); const ok = rnd() < p;
      stats[id] = applyAttempt(stats[id], ok ? it.expected * (0.6 + rnd() * 0.8) : 12, ok ? 1 : 0, r, r * 100 + k);
    });
    for (const it of I) if (stats[it.id] && stats[it.id].count) assert.ok(itemWeight(it, stats[it.id], r) > 0);
  }
  return { stats, tier, tierAt, newPer, appear, lastAt };
}
{
  // intermediate speaker: knows tiers 1–2 well, 3–4 partly, learns everything with practice
  const known = (it, e) => Math.min(0.97, (it.tier <= 2 ? 0.9 : it.tier <= 4 ? 0.65 : 0.35) + 0.2 * ((e && e.count) || 0));
  let snap = null;
  const sim = simulate(known, 320, 7, (r, st) => { if (r === 121) snap = I.filter((it) => isLearned(st[it.id])).map((it) => it.id); });
  const firstTierUp = sim.tierAt.findIndex((t) => t >= 3);
  assert.ok(firstTierUp >= 0 && firstTierUp < 15, 'a strong player unlocks tier 3 quickly (level ' + (firstTierUp + 1) + ')');
  assert.ok(Math.max(...sim.newPer.slice(0, 6)) >= 5, 'placement introduces several new items per level');
  const at120 = sim.tierAt[119];
  const ts = tierStats(sim.stats);
  console.log('intermediate player: tier', at120, 'at level 120, tier', sim.tier, 'at 320 | learned per tier', Object.values(ts).map((t) => `${t.tier}:${t.learned}/${t.total}`).join(' '));
  assert.ok(snap.length > 200, 'learns lots by level 120: ' + snap.length);
  // learned items keep coming back (never excluded)
  const back = snap.filter((id) => sim.lastAt[id] > 120).length;
  assert.ok(back / snap.length > 0.75, `learned items come back for review later (${back}/${snap.length})`);
  console.log(`  ${back}/${snap.length} items learned by level 120 were reviewed again in levels 121–320`);
}
{
  // beginner: struggles → few new items, no runaway unlocking
  const weak = (it, e) => Math.min(0.9, 0.25 + 0.15 * ((e && e.count) || 0));
  const sim = simulate(weak, 30, 3);
  assert.ok(sim.tier <= 2, 'weak player stays low: tier ' + sim.tier);
  assert.ok(sim.newPer.slice(10).reduce((a, b) => a + b, 0) / 20 <= 3, 'few new items when struggling');
}
{
  // everything eventually unlocks and every item gets introduced (perfect player, long run)
  const sim = simulate(() => 0.97, 700, 11);
  assert.equal(sim.tier, diffInfo(3).stages, 'reaches the top of MEDIUM');
  const medPool = new Set(diffPool(3).map(([it]) => it.id));
  const missing = I.filter((it) => medPool.has(it.id) && !sim.appear[it.id]); // MEDIUM's own pool
  assert.equal(missing.length, 0, 'every item is introduced: missing ' + missing.length);
  console.log('perfect player: all', medPool.size, 'MEDIUM items introduced; top stage reached at level', sim.tierAt.indexOf(sim.tier) + 1);
}
{
  // unlock rule
  const st = {}; for (const it of I.filter((x) => x.tier === 1).slice(0, 12)) st[it.id] = applyAttempt(null, 2, 1, 1, 1);
  assert.equal(unlockedTier(st), 2, 'placement: 12 first-try rights in tier 1 opens tier 2');
  assert.equal(unlockedTier({}, 4), 4, 'unlock is sticky');
  assert.ok(newQuota({}) >= 4);
}

// ---------- difficulty levels: separate pools, distinct mixes, slow easy progression ----------
{
  const per = {}; const pools = {};
  for (const D of DIFFS) {
    const pool = diffPool(D.d); pools[D.d] = new Set(pool.map(([it]) => it.id));
    const rnd = mk(5 + D.d); const words = [];
    for (let k = 0; k < 20; k++) {
      const { ids, placement } = pickLevelItems({ rnd, diff: D.d, stats: {} });
      assert.equal(ids.length, 10); assert.equal(new Set(ids).size, 10); assert.ok(placement);
      for (const id of ids) { assert.ok(pools[D.d].has(id), D.name + ' stays in its pool'); words.push(mainWords(itemById(id)).length); }
    }
    per[D.d] = { name: D.name, pool: pool.length, avgWords: words.reduce((a, b) => a + b, 0) / words.length,
      sample: pickLevelItems({ rnd: mk(99), diff: D.d, stats: {} }).ids.slice(0, 6).map((id) => itemById(id).display) };
  }
  for (let d = 2; d <= 4; d++) assert.ok(per[d].avgWords >= per[d - 1].avgWords, 'longer answers each level up: ' + JSON.stringify(per));
  assert.ok(per[1].avgWords === 1 && per[4].avgWords > 4 && per[5].avgWords > 3.5, 'big spread: ULTRA EASY one word; HARD/ULTRA HARD full sentences');
  // ULTRA EASY: single short words only, the easiest first, never phrases or sentences
  for (const [it] of diffPool(1)) { assert.equal(mainWords(it).length, 1, 'UE single word ' + it.display); assert.ok(it.kind !== 's'); assert.ok(syllables(mainWords(it)[0]) <= 3, 'UE short ' + it.display); }
  const ue = pickLevelItems({ rnd: mk(1), diff: 1, stats: {} }).ids.map((id) => mainWords(itemById(id))[0]);
  assert.ok(ue.every((w) => syllables(w) <= 2), 'UE first mission: 1–2 syllable words ' + ue);
  for (const w of ['vaca', 'cerdo', 'perro', 'gato', 'casa', 'agua', 'rojo', 'uno', 'dos', 'hola', 'sí', 'leche', 'pan'])
    assert.ok(diffPool(1).some(([it, s]) => s === 0 && mainWords(it)[0].toLowerCase() === w), 'UE core has ' + w);
  // EASY: words and ≤3-word phrases, no full sentences; MEDIUM+ have sentences; ULTRA HARD only past/commands/pronouns/subjunctive
  for (const [it] of diffPool(2)) assert.ok(mainWords(it).length <= 3, 'EASY short ' + it.display);
  assert.ok(diffPool(5).every(([it]) => it.tier >= 8));
  assert.ok(diffPool(4).every(([it]) => it.kind === 's' || mainWords(it).length >= 3));
  const overlap = (a, b) => [...pools[a]].filter((x) => pools[b].has(x)).length;
  assert.equal(overlap(1, 3), 0, 'ULTRA EASY words are not in MEDIUM'); assert.equal(overlap(1, 4) + overlap(1, 5) + overlap(2, 5), 0);
  // ULTRA EASY never drifts into harder content, even after a long perfect run; and opens stages slowly
  {
    const sim = simulate(() => 0.97, 120, 41, null, 1);
    assert.ok(Object.keys(sim.stats).every((id) => pools[1].has(id)), 'UE never leaves its pool');
    const sim2 = simulate(() => 0.97, 6, 42, null, 1);
    assert.equal(sim2.tier, 1, 'UE stays on stage 1 for the first missions');
  }
  // progress is shared: playing MEDIUM then picking ULTRA HARD only reviews ULTRA HARD items; stats untouched
  const sim = simulate(() => 0.95, 40, 31, null, 3);
  const before = JSON.stringify(sim.stats);
  const uh = pickLevelItems({ rnd: mk(3), diff: 5, stats: sim.stats, round: 41 });
  assert.equal(JSON.stringify(sim.stats), before, 'picking never mutates stats');
  assert.ok(uh.ids.every((id) => pools[5].has(id)));
  assert.equal(diffInfo(undefined).d, 3, 'default is MEDIUM');
  assert.ok(openStage({}, 3, 3) === 3, 'sticky stage');
  console.log('difficulty:\n  ' + Object.values(per).map((x) => `${x.name}: ${x.pool} items, avg ${x.avgWords.toFixed(1)} words — e.g. ${x.sample.join(' · ')}`).join('\n  '));
}
// ---------- leniency by difficulty ----------
{
  const L = (id, t, lv) => checkAnswer(itemById(id), t, null, lv).ok;
  const cow = diffPool(1).find(([it]) => mainWords(it)[0] === 'vaca')[0].id;
  for (const t of ['vaca', 'la vaca', 'el vaca', 'bacca', 'Baca', 'back a', 'vaka', 'una vaca', 'la baca']) assert.ok(L(cow, t, 2), 'UE accepts ' + t);
  for (const t of ['gato', 'casa', 'mesa', 'boca']) assert.ok(!L(cow, t, 2), 'UE still rejects ' + t);
  assert.ok(L('estar.i-m-tired', 'estoy cansada', 2) && L('estar.i-m-tired', 'estoy cansados', 2), 'easy: endings forgiven');
  assert.ok(!L('estar.i-m-tired', 'estoy cansados', 0), 'hard: endings checked');
  assert.ok(L('school.the-backpack', 'el mochila', 1) && !L('school.the-backpack', 'el mochila', 0), 'medium forgives the article, hard does not');
  assert.ok(L('stem.i-want-to-go-to-the-beach', 'quero ir a la playa', 1) && !L('stem.i-want-to-go-to-the-beach', 'quero ir a la playa', 0));
  assert.ok(!L('tener.i-m-hungry', 'no tengo hambre', 2), 'negation never accepted');
  pass += 20;
}
console.log('ALL TESTS PASSED');

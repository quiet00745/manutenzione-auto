import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, clean } from '../public/preventivo.js';
const car = { year: 2015, readings: [{ date: '2026-12-01', km: 100000 }], serviceDate: '2025-10-01', serviceKm: 80000, serviceEvery: 15000, serviceMonths: 12 };
const L = (text, job, kind, total, qty, unit) => ({ text, job, kind, total, qty, unit });
const go = (lines, extra = {}, c = car, rec = []) => analyse({ date: '2026-12-20', km: 100000, vat: 22, vatIncluded: true, lines, ...extra }, c, rec, '2026-12-26');
const kinds = r => r.lines.flatMap(l => l.flags.map(f => f.kind));

test('preventivo corretto: si paga', () => {
  const r = go([L('Tagliando completo', 'tagliando', 'pacchetto', 200)], { total: 200 });
  assert.equal(r.verdict, 'paga'); assert.equal(r.diff, 0); assert.deepEqual(r.questions, []);
});
test('IVA e totale ricalcolati', () => {
  const l = [L('Olio', 'olio', 'ricambio', 60, 4, 15), L('Manodopera', 'tagliando', 'manodopera', 50, 1, 50)];
  assert.equal(go(l, { total: 134.2, vatIncluded: false }).diff, 0);
  const r = go(l, { total: 164.2, vatIncluded: false }); assert.equal(r.diff, 30); assert.equal(r.verdict, 'chiedi');
  assert.equal(go(l, { total: 100, vatIncluded: false }).general[0].level, 1);
});
test('riga moltiplicata male, sconto accettato', () => {
  assert.deepEqual(kinds(go([L('Olio', 'olio', 'ricambio', 80, 4, 15)], { total: 80 })), ['conto']);
  assert.deepEqual(kinds(go([L('Olio', 'olio', 'ricambio', 50, 4, 15)], { total: 50 })), []);
});
test('voci doppie, gia\' comprese, e falsi allarmi evitati', () => {
  assert.deepEqual(kinds(go([L('Tagliando', 'tagliando', 'pacchetto', 200), L('Filtro olio', 'filtro_olio', 'ricambio', 15)], { total: 215 })), ['doppia']);
  assert.deepEqual(kinds(go([L('Filtro aria', 'filtro_aria', 'ricambio', 20), L('FILTRO ARIA.', 'filtro_aria', 'ricambio', 22)], { total: 42 })), ['doppia']);
  assert.deepEqual(kinds(go([L('Pastiglie ant.', 'pastiglie', 'ricambio', 60), L('Pastiglie post.', 'pastiglie', 'ricambio', 60)], { total: 120 })), []);
  assert.deepEqual(kinds(go([L('Olio', 'olio', 'ricambio', 60), L('Manodopera', 'tagliando', 'manodopera', 60)], { total: 120 })), []);
});
test('troppo presto rispetto allo storico', () => {
  const recent = { ...car, serviceDate: '2026-09-01', serviceKm: 97000 };
  const r = go([L('Tagliando', 'tagliando', 'pacchetto', 200)], { total: 200 }, recent);
  assert.deepEqual(kinds(r), ['presto']); assert.match(r.lines[0].flags[0].text, /3\.000 km fa/);
  assert.deepEqual(kinds(go([L('Tagliando', 'tagliando', 'pacchetto', 200)], { total: 200 }, { ...recent, serviceKm: 80000 })), [], 'pochi mesi ma molti km');
  assert.deepEqual(kinds(go([L('Distribuzione', 'distribuzione', 'pacchetto', 500)], { total: 500, km: 30000 }, { year: 2024 })), ['presto']);
  assert.deepEqual(kinds(go([L('Batteria', 'batteria', 'ricambio', 100)], { total: 100 }, {})), [], 'senza dati non si inventa');
});
test('una fattura non segnala se stessa', () => {
  const lines = [L('Batteria', 'batteria', 'ricambio', 100)], rec = [{ id: 'x', date: '2026-12-01', quote: { doc: 'fattura', date: '2026-12-01', km: 99000, lines } }];
  assert.deepEqual(kinds(go(lines, { total: 100 }, car, rec)), ['presto']);
  assert.deepEqual(kinds(analyse({ date: '2026-12-20', km: 100000, vatIncluded: true, total: 100, lines }, car, rec, '2026-12-26', 'x')), []);
});
test('prezzi e tariffa oraria', () => {
  assert.deepEqual(kinds(go([L('Batteria', 'batteria', 'ricambio', 260), L('Montaggio', 'batteria', 'manodopera', 40)], { total: 300 })), ['prezzo']);
  assert.deepEqual(kinds(go([L('Ore', 'altro', 'manodopera', 300, 2, 150)], { total: 366, vatIncluded: false })), ['prezzo']);
  assert.deepEqual(go([L('Frizione', 'frizione', 'pacchetto', 900)], { total: 900 }).unchecked, ['Frizione']);
});
test('molte anomalie: non approvare', () => {
  const r = go([L('Tagliando', 'tagliando', 'pacchetto', 500), L('Olio', 'olio', 'ricambio', 90), L('Additivo', 'additivi', 'ricambio', 40)], { total: 700 }, { ...car, serviceDate: '2026-11-01', serviceKm: 99000 });
  assert.equal(r.verdict, 'no'); assert.ok(r.doubt <= 700); assert.ok(r.questions.length >= 4);
});
test('dati sporchi resi innocui', () => {
  const q = clean({ doc: '<x>', total: 'NaN', vat: null, lines: [{ text: '' }, { text: 'A', job: 'constructor', kind: 'toString', total: '12.5', within: 2 }, { text: 'B', total: Infinity, within: 0 }, null] });
  assert.equal(q.doc, 'preventivo'); assert.equal(q.lines.length, 2); assert.equal(q.lines[0].job, 'altro'); assert.equal(q.lines[0].within, 1); assert.equal(q.lines[1].within, null); assert.equal(q.lines[1].total, null);
  assert.equal(analyse(null, {}, [], '2026-12-26').verdict, 'chiedi');
});

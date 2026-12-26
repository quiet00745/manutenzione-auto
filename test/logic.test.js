import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/logic.js';
const find = (car, now, smart, t) => L.deadlines(car, now, smart).find(d => d.type === t);

test('mesi corti e bisestili', () => {
  assert.equal(L.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(L.addMonths('2024-02-29', 12), '2025-02-28');
  assert.equal(L.addMonths('2026-12-10', 1), '2027-01-10');
  assert.equal(L.endOfMonth('2028-02-03'), '2028-02-29');
});
test('revisione 4 anni poi 2, a fine mese', () => {
  assert.equal(L.firstRevision('2023-03-10'), '2027-03-31');
  assert.equal(L.nextRevision('2026-02-05'), '2028-02-29');
});
test('stagioni gomme', () => {
  assert.equal(L.tyreDue('estive', '2026-12-26'), '2026-11-15');
  assert.equal(L.tyreDue('estive', '2027-02-01'), '2026-11-15');
  assert.equal(L.tyreDue('estive', '2027-04-16'), '2027-11-15');
  assert.equal(L.tyreDue('invernali', '2026-12-26'), '2027-05-15');
  assert.equal(L.tyreDue('invernali', '2027-06-20'), '2027-05-15');
  assert.equal(L.tyreDue('4stagioni', '2026-12-26'), null);
});
test('km annui da letture reali, altrimenti stima', () => {
  assert.equal(L.kmPerYear({ kmYear: 9000, readings: [{ date: '2026-01-01', km: 100 }] }), 9000);
  assert.equal(L.kmPerYear({ kmYear: 9000, readings: [{ date: '2025-01-01', km: 10000 }, { date: '2026-01-01', km: 30000 }] }), 20000);
});
const car = { id: 'a', name: 'Panda, rossa', plate: 'AB123CD', kmYear: 36500, readings: [{ date: '2026-12-01', km: 60000 }], serviceDate: '2026-10-01', serviceKm: 55000, serviceEvery: 15000, serviceMonths: 12, tyres: '4stagioni' };
test('avviso km solo se smart', () => {
  assert.equal(find(car, '2026-12-01', false, 'tagliando').date, '2027-10-01');
  assert.equal(find(car, '2026-12-01', true, 'tagliando').date, '2027-03-11');
});
test('km superati avvisa anche nella versione gratis', () => {
  const c = L.addReading(car, '2026-12-02', 70500);
  const d = find(c, '2026-12-02', false, 'tagliando');
  assert.equal(d.date, '2026-12-02'); assert.match(d.note, /superato/);
});
test('stati', () => {
  assert.equal(find({ insurance: '2026-12-25' }, '2026-12-26', false, 'assicurazione').status, 'late');
  assert.equal(find({ insurance: '2026-12-26' }, '2026-12-26', false, 'assicurazione').status, 'soon');
  assert.equal(find({ insurance: '2027-01-26' }, '2026-12-26', false, 'assicurazione').status, 'ok');
});
test('un tagliando vecchio non sposta la scadenza, uno nuovo si', () => {
  assert.equal(L.applyRecord(car, { type: 'tagliando', date: '2024-01-01', km: 30000 }).serviceDate, '2026-10-01');
  const n = L.applyRecord(car, { type: 'tagliando', date: '2026-12-20', km: 61000 });
  assert.equal(n.serviceKm, 61000); assert.equal(L.lastReading(n).km, 61000);
});
test('calendario valido', () => {
  const s = L.toICS([car], '2026-12-01', false);
  assert.match(s, /SUMMARY:Tagliando - Panda\\, rossa/);
  assert.equal(s.match(/BEGIN:VALARM/g).length, 3);
  assert.match(s, /TRIGGER:-P0DT15H/);
  for (const l of s.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
});
test('componenti: tempo, km e aggiornamento dallo storico', () => {
  const c = { ...car, parts: { freni: { date: '2026-01-01', km: 40000, everyKm: 30000, months: 24 } } };
  assert.equal(find(c, '2026-12-01', false, 'freni').date, '2028-01-01');
  assert.equal(find(c, '2026-12-01', true, 'freni').date, '2027-03-11');
  assert.equal(find(L.applyRecord(c, { type: 'freni', date: '2026-12-01', km: 60000 }), '2026-12-01', false, 'freni').date, '2028-12-01');
  assert.equal(L.applyRecord(c, { type: 'freni', date: '2020-01-01', km: 1 }).parts.freni.km, 40000);
  assert.equal(L.applyRecord(car, { type: 'batteria', date: '2026-12-01', km: null }).parts.batteria.months, 60);
});
test('spesa per anno', () => {
  const s = L.spending([{ type: 'bollo', date: '2025-03-01', cost: 100 }, { type: 'freni', date: '2026-01-01', cost: 200 }, { type: 'bollo', date: '2026-02-01', cost: 150 }, { type: 'altro', date: '2026-02-01', cost: null }]);
  assert.deepEqual(s.map(x => [x.year, x.total]), [['2026', 350], ['2025', 100]]);
  assert.deepEqual(s[0].types[0], ['freni', 200]);
});

// Calcoli puri: nessun accesso a pagina o database. Le date sono stringhe AAAA-MM-GG.
const DAY = 86400000;
const ms = d => Date.parse(d + 'T00:00:00Z');
const iso = t => new Date(t).toISOString().slice(0, 10);

export const TYPES = {
  tagliando: 'Tagliando', revisione: 'Revisione', bollo: 'Bollo',
  assicurazione: 'Assicurazione', gomme: 'Cambio gomme', distribuzione: 'Distribuzione', freni: 'Freni', batteria: 'Batteria', pneumatici: 'Pneumatici nuovi',
  riparazione: 'Riparazione', altro: 'Altro',
};

// Intervalli indicativi, modificabili: quello giusto e' nel libretto dell'auto.
export const PARTS = {
  distribuzione: { everyKm: 120000, months: 72 },
  freni: { everyKm: 30000, months: 24 },
  batteria: { months: 60 },
  pneumatici: { everyKm: 40000, months: 72 },
};

export function today(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
export const addDays = (d, n) => iso(ms(d) + n * DAY);
export function addMonths(d, n) {
  const [y, m, g] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return iso(Date.UTC(y, m - 1 + n, Math.min(g, last)));
}
export function endOfMonth(d) {
  const [y, m] = d.split('-').map(Number);
  return iso(Date.UTC(y, m, 0));
}

// Revisione: la prima dopo 4 anni dall'immatricolazione, poi ogni 2, entro fine mese.
export const firstRevision = registered => endOfMonth(addMonths(registered, 48));
export const nextRevision = done => endOfMonth(addMonths(done, 24));

// Km all'anno: dalle letture reali se coprono almeno 30 giorni, altrimenti la stima dell'utente.
export function kmPerYear(car) {
  const r = [...(car.readings || [])].sort((a, b) => a.date.localeCompare(b.date));
  if (r.length > 1) {
    const last = r.at(-1);
    const first = r.find(x => daysBetween(x.date, last.date) <= 400);
    const days = daysBetween(first.date, last.date);
    if (days >= 30 && last.km >= first.km) return Math.round((last.km - first.km) / days * 365);
  }
  return car.kmYear || 0;
}
export function lastReading(car) {
  return (car.readings || []).reduce((a, b) => (!a || b.date >= a.date ? b : a), null);
}
export function estimatedKm(car, now) {
  const r = lastReading(car);
  if (!r) return null;
  return Math.round(r.km + Math.max(0, daysBetween(r.date, now)) * kmPerYear(car) / 365);
}
// Aggiunge una lettura; quella dello stesso giorno viene sostituita.
export function addReading(car, date, km) {
  const readings = (car.readings || []).filter(r => r.date !== date);
  readings.push({ date, km });
  return { ...car, readings: readings.sort((a, b) => a.date.localeCompare(b.date)) };
}

// Gomme: invernali dal 15 novembre al 15 aprile; il ritorno alle estive va fatto entro il 15 maggio.
export function tyreDue(tyres, now) {
  const y = Number(now.slice(0, 4)), md = now.slice(5);
  if (tyres === 'estive') return `${md <= '04-15' ? y - 1 : y}-11-15`;
  if (tyres === 'invernali') return `${md >= '10-15' ? y + 1 : y}-05-15`;
  return null;
}

// Scadenza a tempo o a chilometri, quella che arriva prima. w: { date, km, everyKm, months }
function wearDue(w, car, now, smart) {
  if (!w.date) return null;
  let date = addMonths(w.date, w.months);
  if (w.km == null || !w.everyKm) return { date, note: '' };
  const target = w.km + w.everyKm, read = lastReading(car);
  const km = target.toLocaleString('it-IT', { useGrouping: 'always' });
  if (read && read.km >= target) return { date: date > now ? now : date, note: `Hai superato i ${km} km previsti` };
  if (smart && read && kmPerYear(car) > 0) {
    const byKm = addDays(now, Math.max(0, Math.round((target - estimatedKm(car, now)) / kmPerYear(car) * 365)));
    if (byKm < date) return { date: byKm, note: `Stima: ai tuoi ritmi arrivi a ${km} km prima della data` };
  }
  return { date, note: `Oppure a ${km} km` };
}

// Spesa per anno, dal piu' recente, divisa per tipo di intervento.
export function spending(records) {
  const years = {};
  for (const r of records) {
    if (!r.cost) continue;
    const y = years[r.date.slice(0, 4)] ??= { total: 0, types: {} };
    y.total += r.cost; y.types[r.type] = (y.types[r.type] || 0) + r.cost;
  }
  return Object.entries(years).sort((a, b) => b[0].localeCompare(a[0]))
    .map(([year, v]) => ({ year, total: v.total, types: Object.entries(v.types).sort((a, b) => b[1] - a[1]) }));
}

export function deadlines(car, now, smart) {
  const out = [];
  const push = (type, date, note = '', cycle = date) => {
    if (!date) return;
    const days = daysBetween(now, date);
    out.push({ type, title: TYPES[type], date, days, note, cycle, status: days < 0 ? 'late' : days <= 30 ? 'soon' : 'ok' });
  };
  push('assicurazione', car.insurance);
  push('bollo', car.tax);
  push('revisione', car.revision);
  const wear = (type, w) => { const r = wearDue(w, car, now, smart); if (r) push(type, r.date, r.note, w.date); };
  wear('tagliando', { date: car.serviceDate, km: car.serviceKm, everyKm: car.serviceEvery, months: car.serviceMonths || 12 });
  for (const k of Object.keys(PARTS)) if (car.parts?.[k]) wear(k, car.parts[k]);
  const t = tyreDue(car.tyres, now);
  if (t) push('gomme', t, car.tyres === 'estive' ? 'Monta le invernali (o tieni le catene a bordo)' : 'Rimonta le estive');
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// Scadenza proposta quando si registra un pagamento o una revisione.
export function proposedNext(type, car, date) {
  if (type === 'revisione') return nextRevision(date);
  if (type === 'bollo') return car.tax ? endOfMonth(addMonths(car.tax, 12)) : '';
  if (type === 'assicurazione') return addMonths(car.insurance || date, 12);
  return '';
}
export function applyRecord(car, rec, next, tyres) {
  let c = { ...car };
  if (rec.km != null) c = addReading(c, rec.date, rec.km);
  if (rec.type === 'revisione' && next) c.revision = next;
  if (rec.type === 'bollo' && next) c.tax = next;
  if (rec.type === 'assicurazione' && next) c.insurance = next;
  if (rec.type === 'gomme' && tyres) c.tyres = tyres;
  if (rec.type === 'tagliando' && (!c.serviceDate || rec.date >= c.serviceDate)) {
    c.serviceDate = rec.date;
    if (rec.km != null) c.serviceKm = rec.km;
    else delete c.serviceKm; // senza km il vecchio traguardo non vale piu'
  }
  if (PARTS[rec.type]) {
    const old = c.parts?.[rec.type];
    if (!old || rec.date >= old.date) c.parts = { ...c.parts, [rec.type]: { ...PARTS[rec.type], ...old, date: rec.date, km: rec.km ?? undefined } };
  }
  return c;
}

// Calendario: avvisi a 30, 7 e 1 giorno, gestiti dal telefono anche ad app chiusa.
const icsText = s => String(s).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
function fold(line) {
  const enc = new TextEncoder();
  let out = '', size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 73) { out += '\r\n '; size = 1; }
    out += ch; size += n;
  }
  return out;
}
export function toICS(cars, now, smart, stamp = new Date()) {
  const dt = stamp.toISOString().replace(/[-:]|\.\d+/g, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Manutenzione Auto//IT', 'CALSCALE:GREGORIAN'];
  for (const car of cars) for (const d of deadlines(car, now, smart)) {
    if (d.days < 0) continue;
    L.push('BEGIN:VEVENT', `UID:${car.id}-${d.type}-${d.date}@manutenzione-auto`, `DTSTAMP:${dt}`,
      `DTSTART;VALUE=DATE:${d.date.replaceAll('-', '')}`, `DTEND;VALUE=DATE:${addDays(d.date, 1).replaceAll('-', '')}`,
      `SUMMARY:${icsText(`${d.title} - ${car.name}`)}`, `DESCRIPTION:${icsText([car.plate, d.note].filter(Boolean).join('. '))}`);
    // Le 9 del mattino di 30, 7 e 1 giorno prima.
    for (const n of [30, 7, 1]) if (d.days >= n) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(`${d.title} - ${car.name}: ${n === 1 ? 'domani' : `tra ${n} giorni`}`)}`, `TRIGGER:-P${n - 1}DT15H`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

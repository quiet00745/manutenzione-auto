// Controllo di preventivi e fatture: solo calcoli, nessun giudizio dell'AI. Importi in euro.
import { daysBetween, lastReading } from './logic.js';

// key: [nome, a cosa serve, quando e' normale, intervallo indicativo { km, months } o null]
export const JOBS = {
  tagliando: ['Tagliando', 'Cambio di olio e filtri con i controlli di base.', 'Sì, di solito ogni anno o ogni 15.000-30.000 km.', { km: 15000, months: 12 }],
  olio: ['Olio motore', 'Lubrifica il motore e lo protegge dall\'usura.', 'Sì, a ogni tagliando.', { km: 15000, months: 12 }],
  filtro_olio: ['Filtro olio', 'Trattiene le impurità dell\'olio.', 'Sì, insieme all\'olio.', { km: 15000, months: 12 }],
  filtro_aria: ['Filtro aria', 'Pulisce l\'aria che entra nel motore.', 'Sì, ma non a ogni tagliando: dipende dal libretto.', null],
  filtro_abitacolo: ['Filtro abitacolo', 'Pulisce l\'aria che respiri in auto.', 'Sì, circa una volta l\'anno.', { months: 12 }],
  filtro_carburante: ['Filtro carburante', 'Protegge gli iniettori dallo sporco.', 'Sì, soprattutto sui diesel, secondo il libretto.', null],
  candele: ['Candele', 'Accendono la miscela nei motori a benzina e gas.', 'Sì, ma gli intervalli cambiano molto da motore a motore. Non esistono sui diesel, che hanno le candelette.', null],
  pastiglie: ['Pastiglie freno', 'Premono sui dischi e fermano l\'auto.', 'Sì, quando sono consumate. Si può misurare lo spessore.', { km: 30000, months: 24 }],
  dischi: ['Dischi freno', 'Sono la parte su cui premono le pastiglie.', 'Sì, sotto lo spessore minimo. Durano in genere più delle pastiglie.', null],
  liquido_freni: ['Liquido freni', 'Trasmette la forza del pedale ai freni.', 'Sì, in genere ogni 2 anni.', { months: 24 }],
  distribuzione: ['Distribuzione', 'Sincronizza il motore. Se la cinghia si rompe, il danno è grave.', 'Sì, alla scadenza del libretto. Con la catena di solito non serve.', { km: 120000, months: 72 }],
  pompa_acqua: ['Pompa acqua', 'Fa circolare il liquido che raffredda il motore.', 'Sì, spesso si cambia insieme alla distribuzione.', null],
  liquido_raffreddamento: ['Liquido di raffreddamento', 'Evita che il motore si surriscaldi o geli.', 'Sì, ma dopo anni: guarda il libretto.', null],
  frizione: ['Frizione', 'Collega il motore al cambio.', 'Solo se slitta, strappa o è consumata.', null],
  batteria: ['Batteria', 'Avvia l\'auto e alimenta l\'elettronica.', 'Sì, ogni 4-6 anni circa. Un test dice se è da cambiare.', { months: 48 }],
  pneumatici: ['Pneumatici nuovi', 'Tengono l\'auto sulla strada.', 'Sì, sotto 1,6 mm di battistrada (limite di legge) o se invecchiati.', { km: 40000, months: 72 }],
  cambio_gomme: ['Cambio gomme stagionale', 'Monta le gomme estive o invernali.', 'Sì, due volte l\'anno.', null],
  convergenza: ['Convergenza ed equilibratura', 'Evita vibrazioni e consumo irregolare delle gomme.', 'Sì, con gomme nuove o se l\'auto tira di lato.', null],
  ammortizzatori: ['Ammortizzatori', 'Tengono le ruote a contatto con la strada.', 'Sì, se sono scarichi. Riferimento: circa 80.000 km.', { km: 80000 }],
  climatizzatore: ['Ricarica climatizzatore', 'Rimette il gas che raffredda l\'abitacolo.', 'Solo se raffredda poco. Se il gas manca, c\'è una perdita da cercare.', null],
  igienizzazione: ['Igienizzazione', 'Pulisce l\'impianto dell\'aria.', 'È facoltativa.', null],
  additivi: ['Additivi e pulizia iniettori', 'Prodotti per pulire motore o iniettori.', 'Di solito è facoltativa, se non c\'è un difetto.', null],
  diagnosi: ['Diagnosi elettronica', 'Legge gli errori registrati dalle centraline.', 'Sì, se c\'è una spia accesa o un difetto.', null],
  revisione: ['Revisione', 'Controllo di legge sulla sicurezza dell\'auto.', 'Sì, dopo 4 anni e poi ogni 2.', null],
  consumo: ['Materiali di consumo e smaltimento', 'Stracci, spray, smaltimento di olio e ricambi usati.', 'Può esserci, per piccoli importi.', null],
  altro: ['Altro', '', 'Chiedi all\'officina a cosa serve e perché è necessaria.', null],
};
const OPTIONAL = ['igienizzazione', 'additivi'];
export const KINDS = { ricambio: 'Ricambio', manodopera: 'Manodopera', pacchetto: 'Tutto compreso', altro: 'Altro' };

// Fasce IVA inclusa, ricambi e manodopera insieme, per auto comuni. Solo dove ci sono fonti pubblicate (dicembre 2026).
export const PRICES = {
  tagliando: [100, 350, 'money.it'],
  pastiglie: [77, 300, 'alucare.fr, money.it'],
  dischi: [300, 600, 'money.it'],
  batteria: [80, 200, 'money.it'],
};
// Tariffa oraria senza IVA: officine indipendenti 45-70, concessionarie 70-120.
export const HOURLY = [45, 70, 120];

const cents = n => Math.round((n + Number.EPSILON) * 100) / 100;
const euro = n => n.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const nn = v => (v == null || v === '' || !Number.isFinite(Number(v)) || Math.abs(Number(v)) > 1e6 ? null : Number(v));

// Rende sicuro qualunque dato in ingresso: modulo, risposta dell'AI o backup.
export function clean(q) {
  const day = str(q?.date, 10);
  const src = Array.isArray(q?.lines) ? q.lines.slice(0, 80) : [];
  const keep = src.map(l => !!str(l?.text, 200));
  const pos = i => keep.slice(0, i).filter(Boolean).length;
  return {
    doc: q?.doc === 'fattura' ? 'fattura' : 'preventivo',
    shop: str(q?.shop, 60), date: /^\d{4}-\d\d-\d\d$/.test(day) && !isNaN(Date.parse(day)) ? day : '',
    km: nn(q?.km), total: nn(q?.total), vat: nn(q?.vat) ?? 22, vatIncluded: q?.vatIncluded === true,
    lines: src.filter((_, i) => keep[i]).map(l => ({
      text: str(l.text, 200), job: Object.hasOwn(JOBS, l.job) ? l.job : 'altro', kind: Object.hasOwn(KINDS, l.kind) ? l.kind : 'altro',
      qty: nn(l.qty), unit: nn(l.unit), total: nn(l.total) ?? (nn(l.qty) != null && nn(l.unit) != null ? cents(l.qty * l.unit) : null),
      note: str(l.note, 300),
      within: Number.isInteger(l.within) && keep[l.within] && src[l.within] !== l ? pos(l.within) : null,
    })),
  };
}

// Ultima volta che il lavoro risulta fatto, dallo storico dell'auto o dalle vecchie fatture.
function lastDone(job, car, records, before, self) {
  const type = { pastiglie: 'freni', olio: 'tagliando', filtro_olio: 'tagliando' }[job] || job;
  const found = [];
  if (type === 'tagliando' && car.serviceDate) found.push({ date: car.serviceDate, km: car.serviceKm });
  if (car.parts?.[type]) found.push(car.parts[type]);
  for (const r of records) {
    if (r.id === self) continue;
    if (r.type === type) found.push(r);
    else if (r.quote?.doc === 'fattura' && r.quote.lines.some(l => l.job === job && l.kind !== 'manodopera')) found.push({ date: r.quote.date || r.date, km: r.quote.km });
  }
  return found.filter(x => x.date && x.date < before).sort((a, b) => b.date.localeCompare(a.date))[0];
}
function interval(job, car) {
  if (['tagliando', 'olio', 'filtro_olio'].includes(job)) return { km: car.serviceEvery || 15000, months: car.serviceMonths || 12 };
  const p = car.parts?.[job === 'pastiglie' ? 'freni' : job];
  return p ? { km: p.everyKm, months: p.months } : JOBS[job][3];
}
// Troppo presto solo se manca parecchio sia per i km sia per il tempo.
function early(job, car, records, q, now, self) {
  const every = interval(job, car); if (!every) return null;
  const date = q.date || now, km = q.km ?? lastReading(car)?.km ?? null;
  const last = lastDone(job, car, records, date, self);
  let months, run;
  if (last) { months = daysBetween(last.date, date) / 30.44; run = km != null && last.km != null ? km - last.km : null; }
  else if (car.registered || car.year) { months = daysBetween(car.registered || `${car.year}-01-01`, date) / 30.44; run = km; }
  else return null;
  if (run != null && run < 0) return null;
  const parts = [];
  if (every.months) parts.push(months / every.months);
  if (every.km) { if (run == null) return null; parts.push(run / every.km); }
  if (!parts.length || Math.max(...parts) >= 0.7) return null;
  const n = x => Math.round(x).toLocaleString('it-IT', { useGrouping: 'always' });
  const lim = [every.km && `${n(every.km)} km`, every.months && `${every.months} mesi`].filter(Boolean).join(' o ');
  return last ? `Risulta già fatto ${months < 1 ? 'meno di un mese' : `${n(months)} mesi`} fa${run != null ? ` e ${n(run)} km fa` : ''}. Di solito si rifà dopo ${lim}.`
    : `L'auto ha ${run != null ? `${n(run)} km e ` : ''}circa ${n(months / 12)} anni. Di solito si fa dopo ${lim}.`;
}

const norm = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim();

export function analyse(quote, car, records, now, self) {
  const q = clean(quote), gross = n => (q.vatIncluded ? n : n * (1 + q.vat / 100));
  const lines = q.lines.map(l => ({ ...l, flags: [] })), general = [], unchecked = [], questions = [];
  const flag = (i, level, kind, text, ask, risk) => { lines[i].flags.push({ level, kind, text, risk: risk ?? Math.max(0, lines[i].total || 0) }); if (ask) questions.push(ask); };

  lines.forEach((l, i) => {
    if (l.total == null) flag(i, 1, 'importo', 'Manca l\'importo.', `Quanto costa «${l.text}»?`);
    else if (l.qty != null && l.unit != null) {
      const d = cents(l.total - l.qty * l.unit);
      // Uno sconto di riga abbassa il totale ed e' normale: segnalo solo gli importi piu' alti del conto.
      if (d > 0.05) flag(i, 2, 'conto', `${l.qty} × ${euro(l.unit)} fa ${euro(l.qty * l.unit)}, non ${euro(l.total)}.`, `Perché «${l.text}» costa ${euro(l.total)} se ${l.qty} × ${euro(l.unit)} fa ${euro(l.qty * l.unit)}?`, d);
    }
    if ((l.total || 0) < 0) return;
    const twin = lines.findIndex((o, j) => j < i && o.kind === l.kind && (o.total || 0) >= 0 && (norm(o.text) === norm(l.text) || (l.job !== 'altro' && o.job === l.job && l.total > 0 && o.total === l.total && !/ant|post|dx|sx|destr|sinistr/i.test(o.text + l.text))));
    const pack = lines.findIndex((o, j) => j !== i && o.kind === 'pacchetto' && (o.job === l.job && l.kind !== 'pacchetto' || o.job === 'tagliando' && ['olio', 'filtro_olio'].includes(l.job)));
    const within = l.within != null && l.within !== i && lines[l.within] && lines[l.within].within !== i ? l.within : -1;
    if (twin >= 0) flag(i, 2, 'doppia', `Sembra uguale alla voce «${lines[twin].text}».`, `«${l.text}» compare due volte: è un errore o sono due lavori diversi?`);
    else if (pack >= 0 || within >= 0) { const o = lines[pack >= 0 ? pack : within].text; flag(i, 2, 'doppia', `Potrebbe essere già compresa in «${o}».`, `«${l.text}» non è già compresa in «${o}»?`); }
    if (OPTIONAL.includes(l.job)) flag(i, 1, 'facoltativa', 'Di solito non è necessaria.', `«${l.text}» è necessaria? Cosa succede se non la faccio?`);
    if (l.kind === 'manodopera' && l.unit != null && l.qty != null) {
      const rate = q.vatIncluded ? l.unit / (1 + q.vat / 100) : l.unit;
      if (rate > HOURLY[2]) flag(i, 2, 'prezzo', `${euro(rate)} l'ora più IVA: sopra la fascia delle concessionarie (${HOURLY[1]}-${HOURLY[2]} €).`, `La tariffa di manodopera è ${euro(rate)} l'ora più IVA: perché così alta?`, l.total * (1 - HOURLY[2] / rate));
    }
  });

  const jobs = [...new Set(lines.filter(l => (l.total || 0) >= 0).map(l => l.job))];
  for (const job of jobs) {
    const idx = lines.map((l, i) => i).filter(i => lines[i].job === job);
    const first = idx.find(i => lines[i].kind !== 'manodopera') ?? idx[0];
    const why = early(job, car, records, q, now, self);
    if (why) flag(first, 2, 'presto', why, `Perché ${JOBS[job][0].toLowerCase()} adesso? Potete mostrarmi l'usura o la misura?`, idx.reduce((t, i) => t + Math.max(0, lines[i].total || 0), 0));
    const sum = cents(gross(idx.reduce((t, i) => t + (lines[i].total || 0), 0))), p = PRICES[job];
    if (p && sum > p[1]) flag(first, 2, 'prezzo', `${JOBS[job][0]}: ${euro(sum)} IVA inclusa. Fascia indicativa ${p[0]}-${p[1]} €. Su auto grandi, sportive o in concessionaria può essere normale.`, `${JOBS[job][0]} costa ${euro(sum)}: che marca di ricambi usate e quante ore di lavoro servono?`, sum - p[1]);
    if (!p && !['altro', 'consumo'].includes(job)) unchecked.push(JOBS[job][0]);
  }

  const known = lines.length > 0 && lines.every(l => l.total != null);
  const sum = cents(lines.reduce((t, l) => t + (l.total || 0), 0)), recomputed = cents(gross(sum));
  let diff = null;
  if (q.total == null) { general.push({ level: 1, text: 'Manca il totale scritto dall\'officina.' }); questions.push('Qual è il totale finale, IVA inclusa?'); }
  else if (known) {
    diff = cents(q.total - recomputed);
    if (Math.abs(diff) <= Math.max(0.05, lines.length * 0.02)) diff = 0;
    else if (diff > 0) { general.push({ level: 2, text: `Il totale scritto è più alto di ${euro(diff)} rispetto alla somma delle voci.`, risk: diff }); questions.push(`La somma delle voci fa ${euro(recomputed)} IVA inclusa: da dove arrivano gli altri ${euro(diff)}?`); }
    else general.push({ level: 1, text: `Il totale scritto è più basso di ${euro(-diff)}. Può essere uno sconto, oppure i prezzi hanno già l'IVA: controlla l'opzione.` });
  }
  if (!lines.length) general.push({ level: 1, text: 'Non c\'è nessuna voce da controllare. Chiedi il dettaglio dei lavori.' });

  const flags = [...general, ...lines.flatMap(l => l.flags)], serious = flags.filter(f => f.level === 2);
  // Per ogni voce conta il rischio piu' alto, non la somma.
  const doubt = cents(Math.min(q.total ?? recomputed, gross(lines.reduce((t, l) => t + Math.max(0, ...l.flags.filter(f => f.level === 2 && f.kind !== 'prezzo').map(f => f.risk)), 0))
    + lines.reduce((t, l) => t + Math.max(0, ...l.flags.filter(f => f.kind === 'prezzo').map(f => f.risk)), 0) + Math.max(0, diff || 0)));
  const base = q.total || recomputed;
  const verdict = serious.length >= 2 && base > 0 && doubt >= base * 0.3 ? 'no' : flags.length ? 'chiedi' : 'paga';
  if (verdict !== 'paga') questions.push('Potete restituirmi o mostrarmi i pezzi sostituiti?');
  return { ...q, lines, general, sum, recomputed, diff, verdict, doubt, unchecked, questions: [...new Set(questions)] };
}

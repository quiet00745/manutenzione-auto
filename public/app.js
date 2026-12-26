import * as L from './logic.js';
import * as db from './db.js';
import * as C from './cloud.js';
import * as Q from './quotes.js';
import { clean, JOBS } from './preventivo.js';
import { esc, num, eur, day, val, opt } from './ui.js';
const { cloud } = C;

const $ = s => document.querySelector(s);
const dlg = $('#dlg');
const S = { cars: [], records: [], premium: false, car: null, tab: 'scadenze', quote: null };
let urls = [];

const current = () => S.cars.find(c => c.id === S.car) || S.cars[0];
const carLabel = c => [c.name, c.make && c.name !== `${c.make} ${c.model}` ? `${c.make} ${c.model}` : '', c.year].filter(Boolean).join(', ');
const recordsOf = id => S.records.filter(r => r.carId === id).sort((a, b) => b.date.localeCompare(a.date));

async function load() {
  const [cars, records, settings] = await Promise.all([db.all('cars'), db.all('records'), db.all('settings')]);
  S.cars = cars.sort((a, b) => (a.created || 0) - (b.created || 0)); S.records = records;
  S.premium = !!settings.find(s => s.id === 'premium')?.value;
  if (!dlg.open) render();
}
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3200); }
function when(d) {
  const n = Math.abs(d.days), g = n === 1 ? '1 giorno' : `${n} giorni`;
  return d.days < 0 ? `In ritardo di ${g}` : d.days === 0 ? 'Oggi' : d.days === 1 ? 'Domani' : `Tra ${g}`;
}
const jobsOf = id => recordsOf(id).filter(r => !r.quote); // interventi, senza i preventivi
function photoUrl(blob) { const u = URL.createObjectURL(blob); urls.push(u); return u; }

function render() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  const car = current();
  $('#tabs').hidden = !car;
  document.querySelectorAll('#tabs button').forEach(b => b.dataset.tab === S.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('#top').innerHTML = S.cars.map(c => `<button class="plate" data-act="pick" data-id="${esc(c.id)}" aria-pressed="${c === car}" aria-label="${esc(c.name)} ${esc(c.plate)}"><i></i><span>${esc(c.plate || c.name)}</span><i></i></button>`).join('');
  if (!car) {
    $('#view').innerHTML = `<h1>Quando scade la revisione della tua auto?</h1>
      <p>Inserisci i dati una volta. Qui trovi bollo, assicurazione, revisione, tagliando e gomme, con lo storico di quanto hai speso.</p>
      <div class="row"><button class="pri" data-act="car">Aggiungi la tua auto</button><button data-act="restore">Ripristina un backup</button>${cloud.on && !cloud.user ? '<button data-act="login">Accedi</button>' : ''}</div>
      ${cloud.on ? viewAccount(true) : '<p class="mute">Nessuna registrazione. I dati restano su questo dispositivo.</p>'}`;
    return;
  }
  $('#view').innerHTML = { scadenze: viewDeadlines, storico: viewHistory, preventivi: viewQuotes, auto: viewCar }[S.tab](car);
}

function viewDeadlines(car) {
  const list = L.deadlines(car, L.today(), S.premium);
  const late = list.filter(d => d.status === 'late').length, soon = list.filter(d => d.status === 'soon').length;
  const head = late ? (late === 1 ? 'Una scadenza è già passata' : `${late} scadenze sono già passate`)
    : soon ? (soon === 1 ? 'Una scadenza entro 30 giorni' : `${soon} scadenze entro 30 giorni`)
    : list.length ? 'Tutto in regola per i prossimi 30 giorni' : 'Mancano le date delle scadenze';
  const missing = [['insurance', 'assicurazione'], ['tax', 'bollo'], ['revision', 'revisione'], ['serviceDate', 'tagliando']].filter(([k]) => !car[k]).map(x => x[1]);
  const km = L.estimatedKm(car, L.today()), read = L.lastReading(car);
  return `<h1>${head}</h1><p class="mute">${esc(carLabel(car))}</p>
    ${list.length ? `<ul class="list">${list.map(d => `<li><div class="grow"><b>${d.title}</b> <span class="when ${d.status}">${when(d)}</span><div class="mute">${day(d.date)}${d.note ? `. ${esc(d.note)}` : ''}</div></div><button data-act="record" data-type="${d.type}" aria-label="Segna ${d.title} come fatto">Fatto</button></li>`).join('')}</ul>` : ''}
    ${missing.length ? `<p>Non posso avvisarti per: <b>${missing.join(', ')}</b>.</p><button data-act="car" data-id="${esc(car.id)}">Completa le date</button>` : ''}
    ${viewPush()}
    <h2>${cloud.on ? 'Avvisi dal calendario' : 'Avvisi sul telefono'}</h2>
    <p class="mute">Aggiungi le scadenze al calendario: ti avvisa 30, 7 e 1 giorno prima, anche con l'app chiusa. Se una data cambia, aggiungile di nuovo e cancella il vecchio evento.</p>
    <button class="pri" data-act="ics" ${list.some(d => d.days >= 0) ? '' : 'disabled'}>Aggiungi al calendario</button>
    <h2>Chilometri</h2>
    <div class="row between"><div>${read ? `<b class="num">${num(read.km)} km</b> <span class="mute">letti il ${day(read.date)}${S.premium && km > read.km ? `, oggi circa ${num(km)}` : ''}</span>` : '<span class="mute">Nessuna lettura</span>'}</div><button data-act="km">Aggiorna i km</button></div>`;
}

function viewQuotes(car) {
  const all = recordsOf(car.id), one = all.find(r => r.id === S.quote && r.quote);
  return one ? Q.reportView(one, car, all, L.today(), photoUrl) : Q.listView(all.filter(r => r.quote), car, all, L.today(), photoUrl);
}

function viewHistory(car) {
  const rs = jobsOf(car.id), y = L.today().slice(0, 4);
  const sum = a => a.reduce((t, r) => t + (r.cost || 0), 0);
  return `<h1>${rs.length ? `${eur(sum(rs.filter(r => r.date.startsWith(y))))} spesi nel ${y}` : 'Ancora nessun intervento'}</h1>
    <p class="mute">${rs.length ? `${eur(sum(rs))} in totale, ${rs.length} ${rs.length === 1 ? 'intervento' : 'interventi'}` : 'Registra il primo: data, chilometri, costo e foto della fattura.'}</p>
    <div class="row"><button class="pri" data-act="record">Aggiungi intervento</button>${rs.length ? '<button data-act="export">Esporta per la vendita</button>' : ''}</div>
    ${rs.length ? `<ul class="list">${rs.map(r => `<li>${Q.thumb(r, photoUrl)}<div class="grow"><b>${L.TYPES[r.type] || 'Altro'}</b><div class="mute">${day(r.date)}${r.km != null ? `, ${num(r.km)} km` : ''}${r.shop ? `, ${esc(r.shop)}` : ''}</div>${r.notes ? `<div>${esc(r.notes)}</div>` : ''}</div><div><div class="num">${r.cost != null ? eur(r.cost) : ''}</div><button class="danger" data-act="delrec" data-id="${esc(r.id)}" aria-label="Elimina intervento del ${day(r.date)}">Elimina</button></div></li>`).join('')}</ul>` : ''}
    ${rs.some(r => r.cost) ? `<h2>Spesa per anno</h2>${L.spending(rs).map((s, i) => `<details ${i ? '' : 'open'}><summary>${s.year}: ${eur(s.total)}</summary><ul class="list">${s.types.map(([t, v]) => `<li><span class="grow">${L.TYPES[t] || 'Altro'}</span><span class="num">${eur(v)}</span></li>`).join('')}</ul></details>`).join('')}` : ''}`;
}

function viewCar(car) {
  return `<h1>${esc(car.name)}</h1>
    <div class="row"><button class="pri" data-act="car" data-id="${esc(car.id)}">Modifica dati e scadenze</button><button data-act="newcar">Aggiungi un'altra auto</button></div>
    <h2>Premium</h2>
    <p>${S.premium ? 'Attivo in prova: più auto, esportazione per la vendita, avvisi in base ai chilometri.' : 'Più auto in famiglia, storico da esportare per la vendita, avvisi in base ai chilometri. 2,99 € al mese.'}</p>
    <button data-act="premium">${S.premium ? 'Torna alla versione gratis' : 'Prova Premium'}</button>
    ${cloud.on ? viewAccount() : ''}
    <h2>I tuoi dati</h2>
    <p class="mute">${cloud.user ? 'Sono salvati nel tuo account. Puoi anche tenerne una copia in un file.' : 'Sono solo su questo dispositivo. Se cambi telefono o cancelli i dati del browser li perdi: salva un backup ogni tanto.'}</p>
    <div class="row"><button data-act="backup">Salva un backup</button><button data-act="restore">Ripristina un backup</button></div>
    <button class="danger" data-act="delcar">Elimina questa auto</button>`;
}

function viewAccount(brief) {
  const err = cloud.error ? `<p class="err">${esc(cloud.error)}</p>` : '';
  if (!cloud.user) return brief ? `${err}<p class="mute">Puoi usarla senza registrarti. Con un account i dati si salvano da soli e li ritrovi su ogni telefono.</p>` : `<h2>Account</h2>${err}<p class="mute">Con un account i dati si salvano da soli e li ritrovi su ogni telefono, anche quello di chi in famiglia usa lo stesso accesso.</p>
    <div class="row"><button class="pri" data-act="signup">Crea un account</button><button data-act="login">Accedi</button></div>`;
  return `<h2>Account</h2>${err}<p>${esc(cloud.user.email)}</p><p class="mute">${cloud.last ? `Backup automatico attivo, ultimo alle ${cloud.last.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : 'Backup in corso'}</p>
    <div class="row"><button data-act="sync">Sincronizza ora</button><button data-act="logout">Esci</button><button class="danger" data-act="delaccount">Elimina account</button></div>`;
}
function viewPush() {
  if (!cloud.on) return '';
  const ios = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
  return `<h2>Notifiche</h2>${ios ? '<p class="mute">Su iPhone aggiungi prima l\'app alla schermata Home: tocca Condividi, poi Aggiungi alla schermata Home.</p>'
    : !C.pushSupported() ? '<p class="mute">Questo browser non le supporta. Usa il calendario qui sotto.</p>'
    : `<p class="mute">${cloud.push ? 'Attive su questo dispositivo: 30, 7 e 1 giorno prima, e il giorno stesso.' : cloud.user ? 'Ti avvisiamo 30, 7 e 1 giorno prima, e il giorno stesso.' : 'Servono un account e il tuo permesso.'}</p>
    <button ${cloud.push ? '' : 'class="pri"'} data-act="push">${cloud.push ? 'Disattiva le notifiche' : 'Attiva le notifiche'}</button>`}`;
}

// --- Finestre ---
function accountBox(isNew) {
  const f = modal(`<h2>${isNew ? 'Crea un account' : 'Accedi'}</h2><label>Email<input type="email" name="email" required autocomplete="email"></label>
    <label>Password${isNew ? '<small>Almeno 8 caratteri</small>' : ''}<input type="password" name="password" required ${isNew ? 'minlength="8"' : ''} autocomplete="${isNew ? 'new-password' : 'current-password'}"></label>
    ${isNew ? '' : '<button type="button" data-act="forgot">Password dimenticata</button>'}`, {
    label: isNew ? 'Crea account' : 'Accedi',
    async run(d) {
      if (!isNew) return C.signIn(d.get('email').trim(), d.get('password'));
      if (!await C.signUp(d.get('email').trim(), d.get('password'))) toast('Apri l\'email che ti abbiamo mandato per confermare');
    } });
  return f;
}
const newPassword = () => modal('<h2>Scegli una nuova password</h2><label>Nuova password<small>Almeno 8 caratteri</small><input type="password" name="password" required minlength="8" autocomplete="new-password"></label>', { done: 'Password cambiata', run: d => C.setPassword(d.get('password')) });

function modal(html, onSubmit) {
  dlg.innerHTML = `<form novalidate>${html}<p class="err" role="alert"></p><div class="row"><button class="pri" type="submit">${onSubmit?.label || 'Salva'}</button><button type="button" data-act="close">Annulla</button></div></form>`;
  const f = dlg.querySelector('form');
  f.onsubmit = async e => {
    e.preventDefault();
    if (!f.checkValidity()) { f.querySelectorAll('details').forEach(d => { if (d.querySelector(':invalid')) d.open = true; }); f.reportValidity(); return; }
    const b = f.querySelector('[type=submit]'); b.disabled = true;
    try { await onSubmit.run(new FormData(f), f); dlg.close(); await load(); C.kick(); if (onSubmit.done) toast(onSubmit.done); }
    catch (x) { f.querySelector('.err').textContent = x.name === 'QuotaExceededError' ? 'Spazio esaurito sul dispositivo. Togli la foto o libera spazio.' : x.message; b.disabled = false; }
  };
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  return f;
}
const confirmBox = (title, text, label, run, done) => modal(`<h2>${title}</h2><p>${text}</p>`, { label, run, done });
const n = v => v === '' || v == null ? null : Number(v);

function carForm(car) {
  const c = car || { serviceEvery: 15000, serviceMonths: 12, kmYear: 12000, tyres: '4stagioni' };
  const f = modal(`<h2>${car ? 'Modifica auto' : 'La tua auto'}</h2>
    <div class="two"><label>Marca<input name="make" required maxlength="30" placeholder="Fiat" ${val(c.make)}></label>
    <label>Modello<input name="model" required maxlength="30" placeholder="Panda" ${val(c.model)}></label>
    <label>Anno<input type="number" inputmode="numeric" name="year" min="1900" max="${Number(L.today().slice(0, 4)) + 1}" ${val(c.year)}></label>
    <label>Soprannome<input name="name" maxlength="40" placeholder="Facoltativo" ${val(c.name === `${c.make} ${c.model}` ? '' : c.name)}></label></div>
    <div class="two"><label>Targa<input name="plate" maxlength="10" autocapitalize="characters" ${val(c.plate)}></label>
    <label>Immatricolazione<input type="date" name="registered" max="${L.today()}" ${val(c.registered)}></label></div>
    <div class="two"><label>Chilometri di oggi<input type="number" inputmode="numeric" name="km" min="0" max="2000000" ${val(car ? '' : null)} ${car ? `placeholder="${L.lastReading(c)?.km ?? ''}"` : ''}></label>
    <label>Km all'anno, circa<input type="number" inputmode="numeric" name="kmYear" min="0" max="200000" ${val(c.kmYear)}></label></div>
    <h2>Scadenze</h2><p class="mute">Lascia vuoto quello che non sai: puoi completarlo dopo.</p>
    <label>Assicurazione, scade il<input type="date" name="insurance" ${val(c.insurance)}></label>
    <label>Bollo, da pagare entro il<small>Di solito la fine del mese dopo la scadenza. Verifica sul sito ACI o della tua Regione.</small><input type="date" name="tax" ${val(c.tax)}></label>
    <label>Revisione, entro il<small>La prima dopo 4 anni, poi ogni 2. Controlla la data sulla carta di circolazione.</small><input type="date" name="revision" ${val(c.revision)}></label>
    <label>Gomme montate ora<select name="tyres">${opt({ '4stagioni': 'Quattro stagioni', estive: 'Estive', invernali: 'Invernali' }, c.tyres)}</select></label>
    <h2>Tagliando</h2>
    <div class="two"><label>Ultimo fatto il<input type="date" name="serviceDate" max="${L.today()}" ${val(c.serviceDate)}></label>
    <label>A quanti km<input type="number" inputmode="numeric" name="serviceKm" min="0" max="2000000" ${val(c.serviceKm)}></label>
    <label>Ogni quanti km<input type="number" inputmode="numeric" name="serviceEvery" min="1000" max="100000" ${val(c.serviceEvery)}></label>
    <label>Ogni quanti mesi<input type="number" inputmode="numeric" name="serviceMonths" min="1" max="60" ${val(c.serviceMonths)}></label></div>
    <h2>Componenti</h2><p class="mute">Compila solo quelli che conosci. Gli intervalli proposti sono indicativi: quelli giusti sono nel libretto di manutenzione.</p>
    ${Object.entries(L.PARTS).map(([k, p]) => { const w = c.parts?.[k] || p; return `<details><summary>${L.TYPES[k]}${w.date ? `: ${day(w.date)}` : ''}</summary><div class="two">
      <label>Ultimo cambio<input type="date" name="${k}Date" max="${L.today()}" ${val(w.date)}></label>
      <label>A quanti km<input type="number" inputmode="numeric" name="${k}Km" min="0" max="2000000" ${val(w.km)}></label>
      <label>Ogni quanti km<input type="number" inputmode="numeric" name="${k}Every" min="1000" max="500000" ${val(w.everyKm)}></label>
      <label>Ogni quanti mesi<input type="number" inputmode="numeric" name="${k}Months" min="1" max="240" ${val(w.months)}></label></div></details>`; }).join('')}`, {
    done: 'Auto salvata',
    async run(d) {
      let o = { ...c, id: c.id || crypto.randomUUID(), created: c.created || Date.now() };
      for (const k of ['insurance', 'tax', 'revision', 'registered', 'serviceDate', 'tyres']) o[k] = d.get(k) || undefined;
      o.make = d.get('make').trim(); o.model = d.get('model').trim(); o.name = d.get('name').trim() || `${o.make} ${o.model}`; o.plate = d.get('plate').toUpperCase().replace(/\s/g, '');
      if (!o.make || !o.model) throw new Error('Scrivi marca e modello.');
      o.parts = {};
      for (const k of Object.keys(L.PARTS)) if (d.get(k + 'Date')) o.parts[k] = { date: d.get(k + 'Date'), km: n(d.get(k + 'Km')) ?? undefined, everyKm: n(d.get(k + 'Every')) ?? undefined, months: n(d.get(k + 'Months')) || L.PARTS[k].months };
      for (const k of ['year', 'kmYear', 'serviceKm', 'serviceEvery', 'serviceMonths']) o[k] = n(d.get(k)) ?? undefined;
      const km = n(d.get('km')); if (km != null) o = L.addReading(o, L.today(), km);
      await db.write(s => s.save('cars', o));
      S.car = o.id; if (!car) S.tab = 'scadenze';
      navigator.storage?.persist?.();
    },
  });
  // Propone la prima revisione solo se l'auto non ha ancora compiuto 4 anni.
  f.registered.onchange = () => {
    if (f.registered.value && !f.revision.value) { const r = L.firstRevision(f.registered.value); if (r >= L.today()) f.revision.value = r; }
  };
}

function recordForm(car, type = 'tagliando', pre = {}) {
  const f = modal(`<h2>Registra intervento</h2>
    <label>Cosa hai fatto<select name="type">${opt(L.TYPES, type)}</select></label>
    <div class="two"><label>Data<input type="date" name="date" required max="${L.today()}" ${val(pre.date || L.today())}></label>
    <label>Costo in euro<input type="number" inputmode="decimal" step="0.01" min="0" max="1000000" name="cost" ${val(pre.cost)}></label></div>
    <div class="two"><label>Chilometri<input type="number" inputmode="numeric" min="0" max="2000000" name="km" ${val(pre.km)}></label>
    <label>Officina o ente<input name="shop" maxlength="60" ${val(pre.shop)}></label></div>
    <label id="next">Prossima scadenza<small>Controllala. Lasciala vuota se stai registrando un intervento vecchio.</small><input type="date" name="next"></label>
    <label id="tyres">Gomme montate adesso<select name="tyres">${opt({ '': 'Non cambiare', invernali: 'Invernali', estive: 'Estive', '4stagioni': 'Quattro stagioni' }, car.tyres === 'estive' ? 'invernali' : car.tyres === 'invernali' ? 'estive' : '')}</select></label>
    ${pre.photo ? '<p class="mute">Allego il documento del controllo.</p>' : '<label>Foto della fattura<input type="file" name="photo" accept="image/*"></label>'}
    <label>Note<textarea name="notes" rows="2" maxlength="500">${esc(pre.notes)}</textarea></label>`, {
    done: 'Intervento salvato',
    async run(d) {
      const file = d.get('photo');
      const rec = { id: crypto.randomUUID(), carId: car.id, type: d.get('type'), date: d.get('date'), cost: n(d.get('cost')), km: n(d.get('km')), shop: d.get('shop').trim(), notes: d.get('notes').trim() };
      if (pre.photo) rec.photo = pre.photo;
      if (file?.size) rec.photo = await shrink(file);
      const upd = L.applyRecord(car, rec, d.get('next'), d.get('tyres'));
      await db.write(s => { s.save('records', rec); s.save('cars', upd); });
    },
  });
  const sync = () => {
    const t = f.type.value;
    f.querySelector('#next').hidden = !['revisione', 'bollo', 'assicurazione'].includes(t);
    f.querySelector('#tyres').hidden = t !== 'gomme';
    f.next.value = f.date.value ? L.proposedNext(t, car, f.date.value) : '';
  };
  f.type.onchange = f.date.onchange = sync; sync();
}

// --- Preventivi e fatture ---
function quoteForm(rec) {
  const car = current(), ai = cloud.user && S.premium;
  const f = modal(Q.formHtml(rec?.quote || { km: L.estimatedKm(car, L.today()) }, L.today(), !rec, ai
    ? '<button type="button" data-act="readquote">Leggi le voci dalla foto</button><p class="mute">La foto viene inviata al nostro server e ad Anthropic, che fornisce l\'AI. Se vuoi, copri nome e codice fiscale.</p>'
    : `<p class="mute">${cloud.on ? 'La lettura automatica richiede un account e Premium. ' : ''}Allega la foto e scrivi qui sotto le voci.</p>`), {
    label: 'Controlla',
    async run() {
      const quote = clean(Q.readForm(f));
      if (!quote.lines.length) throw new Error('Scrivi almeno una voce.');
      const out = { ...(rec || { id: crypto.randomUUID(), carId: car.id, type: 'altro', seen: { serviceDate: car.serviceDate, serviceKm: car.serviceKm, parts: car.parts } }), date: quote.date, quote };
      const files = [...(f.files?.files || [])];
      if (files.length) out.photo = await join(await pages(files));
      await db.write(s => s.save('records', out));
      S.quote = out.id; S.tab = 'preventivi'; scrollTo(0, 0);
    } });
  f.querySelector('#lines').addEventListener('input', e => {
    if (e.target.name === 'job' || e.target.name === 'text') { e.target.closest('.line').dataset.note = ''; f.dataset.touched = '1'; }
  });
}
// Foto ridimensionate, oppure un solo PDF.
async function pages(files) {
  const pdf = files.find(x => x.type === 'application/pdf');
  if (pdf) {
    if (files.length > 1) throw new Error('Scegli un solo PDF, oppure solo foto.');
    if (pdf.size > 5e6) throw new Error('Il PDF supera i 5 MB. Prova con una foto.');
    return [new Blob([pdf], { type: 'application/pdf' })];
  }
  if (files.length > 4) throw new Error('Puoi scegliere al massimo 4 foto.');
  return Promise.all(files.map(shrink));
}
// Piu' pagine diventano un'unica immagine lunga da archiviare.
async function join(list) {
  if (list.length === 1) return list[0];
  const b = await Promise.all(list.map(x => createImageBitmap(x))), w = Math.min(1400, Math.max(...b.map(x => x.width)));
  const c = document.createElement('canvas'), hs = b.map(x => Math.round(x.height * w / x.width)); c.width = w; c.height = hs.reduce((t, h) => t + h, 0);
  let y = 0; b.forEach((x, i) => { c.getContext('2d').drawImage(x, 0, y, w, hs[i]); y += hs[i]; x.close(); });
  return new Promise((ok, ko) => c.toBlob(x => x ? ok(x) : ko(new Error('Foto non salvata, riprova.')), 'image/jpeg', .8));
}
async function readQuote(b) {
  const f = b.closest('form'), e = f.querySelector('.err'), save = f.querySelector('[type=submit]'), files = [...f.files.files];
  if (!files.length) { e.textContent = 'Prima scegli una foto o un PDF.'; return; }
  const label = b.textContent; b.disabled = save.disabled = true; b.textContent = 'Lettura in corso, può servire un minuto'; e.textContent = '';
  try {
    const list = await pages(files);
    const q = clean(await C.readDocument(await Promise.all(list.map(async x => ({ type: x.type, data: (await toDataUrl(x)).split(',')[1] })))));
    if (!f.isConnected) return;
    const t = document.createElement('div'); t.innerHTML = Q.formHtml({ ...q, km: q.km ?? f.km.value }, L.today(), false, '');
    f.querySelector('#lines').innerHTML = t.querySelector('#lines').innerHTML; delete f.dataset.touched;
    for (const k of ['doc', 'date', 'shop', 'km', 'grand', 'vat', 'vatIncluded']) f[k].value = t.querySelector(`[name=${k}]`).value;
    toast(`${q.lines.length} voci lette: controllale prima di continuare`);
    f.querySelector('#lines').scrollIntoView({ block: 'start' });
  } catch (x) { e.textContent = x.message; }
  finally { b.disabled = save.disabled = false; b.textContent = label; }
}

async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('Questa foto non si apre. Prova con un JPG o PNG.'); }
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return new Promise((ok, ko) => c.toBlob(b => b ? ok(b) : ko(new Error('Foto non salvata, riprova.')), 'image/jpeg', .82));
}

function premiumBox(why) {
  modal(`<h2>Prova Premium</h2><p>${why}</p><p>Versione di prova: si attiva subito, senza pagamento. A regime costerà 2,99 € al mese.</p>`, { label: 'Attiva la prova', done: 'Premium attivo', run: () => db.write(s => s('settings').put({ id: 'premium', value: true })).then(() => C.pushSmart(true).catch(console.warn)) });
}

function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const toDataUrl = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsDataURL(b); });
function fromDataUrl(u) {
  const m = /^data:(image\/jpeg|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(u);
  return m ? new Blob([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], { type: m[1] }) : undefined;
}

function restore() {
  modal(`<h2>Ripristina un backup</h2><p>Le auto e gli interventi del file vengono aggiunti. Quelli già presenti vengono aggiornati con i dati del file.</p><label>File di backup<input type="file" name="file" accept=".json,application/json" required></label>`, {
    label: 'Ripristina', done: 'Backup ripristinato',
    async run(d) {
      let b; try { b = JSON.parse(await d.get('file').text()); } catch { /* sotto */ }
      const okDate = x => x == null || /^\d{4}-\d\d-\d\d$/.test(x) && !isNaN(Date.parse(x));
      const good = b?.app === 'manutenzione-auto' && Array.isArray(b.cars) && Array.isArray(b.records)
        && b.cars.every(c => c?.id && c.name && ['insurance', 'tax', 'revision', 'serviceDate', 'registered'].every(k => okDate(c[k])) && Object.values(c.parts || {}).every(w => w?.date && okDate(w.date) && w.months > 0) && (c.readings || []).every(r => r.date && okDate(r.date) && Number.isFinite(r.km)))
        && b.records.every(r => r?.id && r.carId && r.date && okDate(r.date));
      if (!good) throw new Error('Questo file non è un backup dell\'app.');
      const recs = b.records.map(r => ({ ...r, ...(r.quote ? { quote: clean(r.quote) } : {}), photo: r.photo ? fromDataUrl(r.photo) : undefined }));
      await db.write(s => { b.cars.forEach(c => s.save('cars', c)); recs.forEach(({ photoSent, ...r }) => s.save('records', r)); });
    },
  });
}

function exportHistory(car) {
  const rs = jobsOf(car.id).reverse(), read = L.lastReading(car);
  $('#print').innerHTML = `<h1>Storico manutenzione: ${esc(car.make ? `${car.make} ${car.model}` : car.name)}${car.year ? ` (${esc(car.year)})` : ''}</h1>
    <p>Targa ${esc(car.plate || 'non indicata')}${car.registered ? `. Immatricolata il ${day(car.registered)}` : ''}${read ? `. ${num(read.km)} km al ${day(read.date)}` : ''}.</p>
    <table><thead><tr><th>Data</th><th>Km</th><th>Intervento</th><th>Officina</th><th>Costo</th><th>Fattura</th></tr></thead><tbody>
    ${rs.map(r => `<tr><td>${day(r.date)}</td><td>${r.km != null ? num(r.km) : ''}</td><td>${L.TYPES[r.type] || 'Altro'}${r.notes ? `<br>${esc(r.notes)}` : ''}</td><td>${esc(r.shop)}</td><td>${r.cost != null ? eur(r.cost) : ''}</td><td>${r.photo ? 'Disponibile' : ''}</td></tr>`).join('')}
    </tbody></table><p>Totale: ${eur(rs.reduce((t, r) => t + (r.cost || 0), 0))}. Dati inseriti dal proprietario. Documento creato il ${day(L.today())}.</p>`;
  window.print();
}

const actions = {
  close: () => dlg.close(),
  pick: b => { S.car = b.dataset.id; S.quote = null; render(); },
  car: b => carForm(S.cars.find(c => c.id === b.dataset.id)),
  newcar: () => S.premium ? carForm() : premiumBox('La versione gratis gestisce una sola auto. Con Premium aggiungi tutte quelle di famiglia.'),
  record: b => recordForm(current(), b.dataset.type),
  quote: b => quoteForm(S.records.find(r => r.id === b.dataset.id)),
  readquote: readQuote,
  addline: b => { const f = b.closest('form'); Q.addLine(f.querySelector('#lines')); f.querySelector('.line:last-child input').focus(); },
  delline: b => { b.closest('form').dataset.touched = '1'; b.closest('.line').remove(); },
  openquote: b => { S.quote = b.dataset.id; render(); scrollTo(0, 0); },
  closequote: () => { S.quote = null; render(); scrollTo(0, 0); },
  copyq: async b => {
    const r = S.records.find(x => x.id === b.dataset.id), a = Q.report(r, current(), recordsOf(current().id), L.today());
    await navigator.clipboard.writeText(a.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')); toast('Domande copiate');
  },
  quotepaid: b => {
    const r = S.records.find(x => x.id === b.dataset.id), a = Q.report(r, current(), recordsOf(current().id), L.today()), jobs = [...new Set(a.lines.map(l => l.job))];
    const type = ['tagliando', 'distribuzione', 'freni', 'batteria', 'pneumatici', 'revisione', 'gomme'].find(t => jobs.includes({ freni: 'pastiglie', gomme: 'cambio_gomme' }[t] || t)) || 'riparazione';
    recordForm(current(), type, { cost: a.total ?? a.recomputed, km: a.km, shop: a.shop, date: a.date, photo: r.photo, notes: jobs.map(j => JOBS[j][0]).join(', ').slice(0, 500) });
  },
  km: () => modal(`<h2>Aggiorna i chilometri</h2><label>Km sul cruscotto oggi<input type="number" inputmode="numeric" name="km" min="0" max="2000000" required></label>`, {
    done: 'Chilometri aggiornati',
    run: d => {
      const km = Number(d.get('km')), last = L.lastReading(current());
      if (last && km < last.km && last.date < L.today()) throw new Error(`Sono meno dell'ultima lettura (${num(last.km)} km). Controlla il numero.`);
      return db.write(s => s.save('cars', L.addReading(current(), L.today(), km)));
    } }),
  ics: () => download(new Blob([L.toICS(S.cars, L.today(), S.premium)], { type: 'text/calendar' }), 'scadenze-auto.ics'),
  export: () => S.premium ? exportHistory(current()) : premiumBox('Con Premium esporti lo storico in PDF da mostrare a chi compra la tua auto.'),
  premium: async () => {
    if (!S.premium) return premiumBox('Più auto, storico da esportare e avvisi in base ai chilometri.');
    await db.write(s => s('settings').put({ id: 'premium', value: false })); await load(); await C.pushSmart(false);
  },
  photo: b => {
    const r = S.records.find(x => x.id === b.dataset.id);
    if (r.photo.type === 'application/pdf') return download(r.photo, `documento-${r.date}.pdf`);
    dlg.innerHTML = `<img class="full" src="${photoUrl(r.photo)}" alt="Fattura del ${day(r.date)}"><div class="row"><button data-act="close">Chiudi</button></div>`; dlg.showModal();
  },
  delrec: b => confirmBox('Eliminare?', 'Si cancella anche la foto. Le scadenze non cambiano: correggile da Auto, se serve.', 'Elimina', () => db.write(s => s.remove('records', b.dataset.id)), 'Eliminato'),
  delcar: () => { const c = current(); confirmBox(`Eliminare ${esc(c.name)}?`, 'Si cancellano anche tutti i suoi interventi e le foto. Non si può annullare.', 'Elimina', () => db.write(s => { s.remove('cars', c.id); recordsOf(c.id).forEach(r => s.remove('records', r.id)); }), 'Auto eliminata'); },
  backup: async () => {
    const records = await Promise.all(S.records.map(async r => ({ ...r, photo: r.photo ? await toDataUrl(r.photo) : undefined })));
    download(new Blob([JSON.stringify({ app: 'manutenzione-auto', version: 1, cars: S.cars, records })], { type: 'application/json' }), `backup-auto-${L.today()}.json`);
  },
  restore,
  login: () => accountBox(false),
  signup: () => accountBox(true),
  forgot: async () => {
    const f = dlg.querySelector('form'), e = f.querySelector('.err');
    if (!f.email.reportValidity()) return;
    try { await C.forgot(f.email.value.trim()); e.textContent = 'Se l\'account esiste, trovi il link nella tua email.'; } catch (x) { e.textContent = x.message; }
  },
  sync: async () => { try { await C.syncNow(); toast('Dati sincronizzati'); } catch { /* messaggio gia' nella pagina */ } },
  push: async () => {
    if (!cloud.user) return accountBox(true);
    try { await (cloud.push ? C.pushOff() : C.pushOn(S.premium)); toast(cloud.push ? 'Notifiche attive' : 'Notifiche disattivate'); } catch (x) { toast(x.message); }
    render();
  },
  logout: () => confirmBox('Uscire dall\'account?', 'I dati restano salvati nell\'account e vengono tolti da questo dispositivo.', 'Esci', C.signOut, 'Sei uscito'),
  delaccount: () => confirmBox('Eliminare l\'account?', 'Cancelliamo dal server account, dati e foto. Non si può annullare. Su questo dispositivo i dati restano.', 'Elimina account', C.deleteAccount, 'Account eliminato'),
};
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-tab]');
  if (t) { S.tab = t.dataset.tab; S.quote = null; render(); scrollTo(0, 0); return; }
  const b = e.target.closest('[data-act]');
  if (b) try { await actions[b.dataset.act](b); } catch (x) { console.error(x); toast('Qualcosa è andato storto. Riprova.'); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && !dlg.open) render(); });

let stale = false;
dlg.addEventListener('close', () => { if (stale) { stale = false; load(); } });
load().then(() => C.start(changed => { if (dlg.open) stale = true; else if (changed) load(); else render(); }, newPassword).catch(console.warn)).catch(x => { console.error(x); $('#view').innerHTML = '<h1>Non riesco ad aprire i dati</h1><p>Se stai navigando in incognito, apri l\'app in una finestra normale.</p>'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);

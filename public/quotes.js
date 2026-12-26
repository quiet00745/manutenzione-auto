// Schermate dei preventivi: elenco, modulo e risultato.
import { JOBS, KINDS, analyse } from './preventivo.js';
import { esc, eur, num, day, val, opt } from './ui.js';

const VERDICT = {
  paga: ['ok', d => (d === 'fattura' ? 'Puoi pagare' : 'Puoi approvare'), 'Nei controlli che ho potuto fare non ho trovato problemi.'],
  chiedi: ['soon', () => 'Chiedi chiarimenti', 'Prima di decidere, fai all\'officina le domande qui sotto.'],
  no: ['late', d => (d === 'fattura' ? 'Non pagare ancora' : 'Non approvare ancora'), 'Ci sono più punti da chiarire, e pesano molto sul totale.'],
};
// r.seen: tagliando e componenti come erano al momento del controllo, cosi' l'esito non cambia dopo.
export const report = (r, car, all, now) => analyse({ ...r.quote, date: r.quote.date || r.date }, { ...car, ...r.seen }, all, now, r.id);

export function listView(quotes, car, all, now, urls) {
  return `<h1>Controlla prima di pagare</h1><p class="mute">Fotografa il preventivo o la fattura: controllo somme, voci doppie, prezzi e lavori proposti troppo presto.</p>
    <div class="row"><button class="pri" data-act="quote">Controlla un documento</button></div>
    ${quotes.length ? `<ul class="list">${quotes.map(r => { const a = report(r, car, all, now), v = VERDICT[a.verdict]; return `<li>${thumb(r, urls)}<div class="grow"><b>${a.doc === 'fattura' ? 'Fattura' : 'Preventivo'}${a.shop ? `, ${esc(a.shop)}` : ''}</b><div class="mute">${day(a.date)}, ${eur(a.total ?? a.recomputed)}</div><div class="when ${v[0]}">${v[1](a.doc)}</div></div><button data-act="openquote" data-id="${esc(r.id)}">Apri</button></li>`; }).join('')}</ul>` : ''}`;
}
export const thumb = (r, urls) => (!r.photo ? '' : `<button class="thumb" data-act="photo" data-id="${esc(r.id)}" aria-label="Apri il documento allegato">${r.photo.type === 'application/pdf' ? 'PDF' : `<img src="${urls(r.photo)}" alt="">`}</button>`);

export function reportView(r, car, all, now, urls) {
  const a = report(r, car, all, now), v = VERDICT[a.verdict];
  return `<div class="row"><button data-act="closequote">Tutti i documenti</button></div>
    <h1 class="${v[0]}">${v[1](a.doc)}</h1><p>${v[2]}</p>
    <p class="mute">${a.doc === 'fattura' ? 'Fattura' : 'Preventivo'}${a.shop ? ` di ${esc(a.shop)}` : ''}, ${day(a.date)}</p>
    <ul class="list"><li><span class="grow">Totale scritto</span><b class="num">${a.total != null ? eur(a.total) : 'manca'}</b></li>
      <li><span class="grow">Totale ricalcolato, IVA inclusa</span><b class="num">${eur(a.recomputed)}</b></li>
      ${a.doubt > 0 ? `<li><span class="grow">Importo da chiarire, circa</span><b class="num late">${eur(a.doubt)}</b></li>` : ''}</ul>
    ${a.general.map(f => `<p class="flag ${f.level === 2 ? 'late' : 'soon'}">${esc(f.text)}</p>`).join('')}
    ${a.questions.length ? `<h2>Domande per l'officina</h2><ol>${a.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ol><button data-act="copyq" data-id="${esc(r.id)}">Copia le domande</button>` : ''}
    <h2>Voce per voce</h2><ul class="list">${a.lines.map(l => { const j = JOBS[l.job]; return `<li><div class="grow"><b>${esc(l.text)}</b>${l.flags.map(f => `<p class="flag ${f.level === 2 ? 'late' : 'soon'}">${esc(f.text)}</p>`).join('')}
      <p class="mute">${l.note ? esc(l.note) : `${j[1] ? `${j[1]} ` : ''}${l.job === 'altro' ? '' : 'È normale farlo? '}${j[2]}`}</p></div><span class="num">${l.total != null ? eur(l.total) : ''}</span></li>`; }).join('')}</ul>
    <p class="mute">${a.unchecked.length ? `Nessun prezzo di riferimento affidabile per: ${a.unchecked.map(x => x.toLowerCase()).join(', ')}. Per questi lavori chiedi un secondo preventivo. ` : ''}Prezzi e intervalli sono indicativi: valgono il libretto dell'auto e il parere di un meccanico. Una segnalazione è una domanda da fare, non la prova di un errore.</p>
    <div class="row">${thumb(r, urls)}<button data-act="quote" data-id="${esc(r.id)}">Correggi le voci</button><button data-act="quotepaid" data-id="${esc(r.id)}">Registra come pagato</button><button class="danger" data-act="delrec" data-id="${esc(r.id)}">Elimina</button></div>`;
}

const jobNames = Object.fromEntries(Object.entries(JOBS).map(([k, v]) => [k, v[0]]));
const lineRow = (l = {}) => `<fieldset class="line" data-note="${esc(l.note)}" data-within="${l.within ?? ''}"><label>Voce<input name="text" maxlength="200" ${val(l.text)}></label>
  <div class="two"><label>Lavoro<select name="job">${opt(jobNames, l.job || 'altro')}</select></label><label>Tipo<select name="kind">${opt(KINDS, l.kind || 'ricambio')}</select></label></div>
  <div class="three"><label>Quantità o ore<input type="number" inputmode="decimal" step="any" name="qty" ${val(l.qty)}></label><label>Prezzo unitario<input type="number" inputmode="decimal" step="any" name="unit" ${val(l.unit)}></label><label>Importo<input type="number" inputmode="decimal" step="any" name="total" ${val(l.total)}></label></div>
  <button type="button" class="danger" data-act="delline">Togli voce</button></fieldset>`;
export const addLine = box => box.insertAdjacentHTML('beforeend', lineRow());

export function formHtml(q, now, isNew, aiText) {
  return `<h2>${isNew ? 'Controlla un documento' : 'Correggi il documento'}</h2>
    ${isNew ? `<label>Foto o PDF<small>Fino a 4 foto dello stesso documento, oppure un PDF</small><input type="file" name="files" accept="image/*,application/pdf" multiple></label>${aiText}` : ''}
    <div class="two"><label>Documento<select name="doc">${opt({ preventivo: 'Preventivo', fattura: 'Fattura' }, q.doc)}</select></label><label>Data<input type="date" name="date" required max="${now}" ${val(q.date || now)}></label></div>
    <div class="two"><label>Officina<input name="shop" maxlength="60" ${val(q.shop)}></label><label>Chilometri<input type="number" inputmode="numeric" name="km" min="0" max="2000000" ${val(q.km)}></label></div>
    <h2>Voci</h2><div id="lines">${(q.lines?.length ? q.lines : [{}]).map(lineRow).join('')}</div><button type="button" data-act="addline">Aggiungi voce</button>
    <h2>Totale</h2><label>Totale scritto sul documento<input type="number" inputmode="decimal" step="0.01" name="grand" ${val(q.total)}></label>
    <div class="two"><label>Le voci comprendono l'IVA?<select name="vatIncluded">${opt({ no: 'No, si aggiunge', si: 'Sì' }, q.vatIncluded ? 'si' : 'no')}</select></label><label>IVA %<input type="number" step="any" name="vat" min="0" max="30" ${val(q.vat ?? 22)}></label></div>`;
}
export function readForm(f) {
  // "within" vale solo se l'elenco e' rimasto quello letto dalla foto.
  const rows = [...f.querySelectorAll('.line')], intact = !f.dataset.touched;
  return {
    doc: f.doc.value, date: f.date.value, shop: f.shop.value, km: f.km.value, total: f.grand.value, vat: f.vat.value, vatIncluded: f.vatIncluded.value === 'si',
    lines: rows.map(r => ({ ...Object.fromEntries(['text', 'job', 'kind', 'qty', 'unit', 'total'].map(k => [k, r.querySelector(`[name=${k}]`).value])), note: r.dataset.note, within: intact && r.dataset.within !== '' ? Number(r.dataset.within) : null })),
  };
}

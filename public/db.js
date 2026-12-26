// Archivio sul dispositivo (IndexedDB): auto, interventi con foto, impostazioni.
const wrap = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
let conn;
function open() {
  return conn ??= new Promise((ok, ko) => {
    const r = indexedDB.open('manutenzione-auto', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('cars', { keyPath: 'id' });
      r.result.createObjectStore('records', { keyPath: 'id' });
      r.result.createObjectStore('settings', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
export const all = async s => wrap((await open()).transaction(s).objectStore(s).getAll());
// Tutte le modifiche insieme: o riescono tutte o nessuna.
// s.save e s.remove segnano la modifica, cosi' la sincronizzazione sa cosa inviare.
export async function write(fn) {
  const tx = (await open()).transaction(['cars', 'records', 'settings'], 'readwrite');
  const done = new Promise((ok, ko) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => ko(tx.error || new Error('Salvataggio annullato')); });
  const s = name => tx.objectStore(name);
  s.save = (kind, x) => { const { synced, ...o } = x; s(kind).put({ ...o, updated: Math.max(Date.now(), (x.updated || 0) + 1) }); s('settings').delete('del:' + x.id); };
  s.remove = (kind, id) => { const q = s(kind).get(id); q.onsuccess = () => { s(kind).delete(id); s('settings').put({ id: 'del:' + id, item: id, kind, updated: Math.max(Date.now(), (q.result?.updated || 0) + 1) }); }; };
  try { fn(s); } catch (e) { tx.abort(); done.catch(() => {}); throw e; }
  await done;
}
export const markSent = (sent, dels) => write(s => {
  for (const { kind, id, updated } of sent) {
    const q = s(kind).get(id);
    // Se nel frattempo e' cambiato, resta da inviare.
    q.onsuccess = () => { const x = q.result; if (x && (x.updated || 1) === updated) s(kind).put({ ...x, updated, synced: updated, ...(x.photo ? { photoSent: true } : {}) }); };
  }
  for (const d of dels) { const q = s('settings').get(d.id); q.onsuccess = () => { if (q.result?.updated === d.updated) s('settings').delete(d.id); }; }
});
export async function merge(rows) {
  let changed = false;
  await write(s => {
    for (const r of rows) {
      const q = s(r.kind).get(r.id), t = s('settings').get('del:' + r.id);
      t.onsuccess = () => {
        const x = q.result;
        if (Math.max(x ? x.updated || 1 : 0, t.result?.updated || 0) >= r.updated) return;
        s('settings').delete('del:' + r.id);
        if (r.deleted) { if (x) { s(r.kind).delete(r.id); changed = true; } return; }
        s(r.kind).put({ ...r.data, id: r.id, updated: r.updated, synced: r.updated, ...(x?.photo ? { photo: x.photo, photoSent: true } : {}) });
        changed = true;
      };
    }
    const last = rows.reduce((a, r) => (r.synced_at > a ? r.synced_at : a), '');
    if (last) s('settings').put({ id: 'cursor', value: last });
  });
  return changed;
}
export const addPhoto = (id, photo) => write(s => { const q = s('records').get(id); q.onsuccess = () => q.result && s('records').put({ ...q.result, photo, photoSent: true }); });
// Uscita: toglie i dati dal dispositivo (sono gia' nell'account).
export const clear = () => write(s => { s('cars').clear(); s('records').clear(); const q = s('settings').getAllKeys(); q.onsuccess = () => q.result.filter(k => k !== 'premium').forEach(k => s('settings').delete(k)); });
// Account eliminato: i dati restano qui, come mai sincronizzati.
export const detach = () => write(s => {
  for (const k of ['cars', 'records']) { const q = s(k).getAll(); q.onsuccess = () => q.result.forEach(({ synced, photoSent, ...x }) => s(k).put(x)); }
  const q = s('settings').getAllKeys(); q.onsuccess = () => q.result.filter(k => k !== 'premium').forEach(k => s('settings').delete(k));
});

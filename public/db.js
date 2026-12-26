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
export async function write(fn) {
  const tx = (await open()).transaction(['cars', 'records', 'settings'], 'readwrite');
  const done = new Promise((ok, ko) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => ko(tx.error || new Error('Salvataggio annullato')); });
  fn(s => tx.objectStore(s));
  await done;
}

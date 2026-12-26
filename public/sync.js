// Sincronizzazione: prima invia le modifiche locali, poi scarica quelle degli altri dispositivi.
const strip = ({ updated, synced, photo, photoSent, ...data }) => data;

export async function sync(db, api) {
  const dels = (await db.all('settings')).filter(x => x.id.startsWith('del:'));
  const rows = dels.map(d => ({ id: d.item, kind: d.kind, data: {}, deleted: true, updated: d.updated }));
  const sent = [];
  for (const kind of ['cars', 'records']) for (const x of await db.all(kind)) {
    const updated = x.updated || 1;
    if (x.synced === updated) continue;
    if (x.photo && !x.photoSent) await api.putPhoto(x.id, x.photo);
    rows.push({ id: x.id, kind, data: { ...strip(x), ...(x.photo ? { hasPhoto: true } : {}) }, deleted: false, updated });
    sent.push({ kind, id: x.id, updated });
  }
  for (let i = 0; i < rows.length; i += 200) await api.push(rows.slice(i, i + 200));
  const gone = dels.filter(d => d.kind === 'records').map(d => d.item);
  if (gone.length) await api.removePhotos(gone);
  await db.markSent(sent, dels);

  const cursor = (await db.all('settings')).find(x => x.id === 'cursor')?.value;
  const remote = await api.pull(cursor);
  let changed = await db.merge(remote);
  // Le foto mancanti si riprovano a ogni giro, senza bloccare il resto.
  for (const r of await db.all('records')) if (r.hasPhoto && !r.photo) {
    const photo = await api.getPhoto(r.id).catch(() => null);
    if (photo) { await db.addPhoto(r.id, photo); changed = true; }
  }
  return changed;
}

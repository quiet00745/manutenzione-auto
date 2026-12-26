// Prova la migrazione su un vero Postgres e la sincronizzazione tra due dispositivi.
import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import { PGlite } from '@electric-sql/pglite';
import { sync } from '../public/sync.js';
import { run, noticesFor } from '../supabase/functions/_shared/avvisi.js';

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b';
const pg = new PGlite();
await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; grant usage on schema auth, storage to authenticated, anon;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(bucket_id text, name text); alter table storage.objects enable row level security; grant all on storage.objects to authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  insert into auth.users values ('${A}'), ('${B}');`);
const dir = new URL('../supabase/migrations/', import.meta.url);
for (const f of fs.readdirSync(dir).sort()) await pg.exec(fs.readFileSync(new URL(f, dir), 'utf8'));
const as = (uid, q, p, role = 'authenticated') => pg.transaction(async t => {
  await t.query(`select set_config('app.uid', $1, true)`, [uid || '']); await t.exec(`set local role ${role}`);
  return (await t.query(q, p)).rows;
});
const photos = new Map();
const api = uid => ({
  async push(rows) { for (const r of rows) await as(uid, `insert into items(user_id,id,kind,data,deleted,updated) values($1,$2,$3,$4,$5,$6) on conflict(user_id,id) do update set kind=excluded.kind,data=excluded.data,deleted=excluded.deleted,updated=excluded.updated`, [uid, r.id, r.kind, JSON.stringify(r.data), r.deleted, r.updated]); },
  pull: async c => (await as(uid, 'select id,kind,data,deleted,updated,synced_at from items where synced_at >= $1', [c || '1970-01-01'])).map(r => ({ ...r, updated: Number(r.updated), synced_at: r.synced_at.toISOString() })),
  putPhoto: async (id, b) => void photos.set(uid + id, b), getPhoto: async id => { if (!photos.has(uid + id)) throw new Error('404'); return photos.get(uid + id); },
  removePhotos: async ids => ids.forEach(id => photos.delete(uid + id)),
});
async function device(n) { globalThis.indexedDB = new IDBFactory(); const db = await import(`../public/db.js?d=${n}`); await db.all('cars'); return db; }
const wait = () => new Promise(r => setTimeout(r, 5));

test('due dispositivi, stesso account', async () => {
  const d1 = await device(1), d2 = await device(2), a = api(A), id = crypto.randomUUID(), rid = crypto.randomUUID();
  await d1.write(s => { s.save('cars', { id, name: 'Panda' }); s.save('records', { id: rid, carId: id, type: 'freni', date: '2026-01-01', photo: 'FOTO' }); });
  await sync(d1, a); assert.equal(await sync(d2, a), true);
  assert.equal((await d2.all('cars'))[0].name, 'Panda'); assert.equal((await d2.all('records'))[0].photo, 'FOTO');
  assert.equal(await sync(d2, a), false, 'nessun giro a vuoto');
  // Modifiche in contrasto: vince l'ultima, da qualunque parte si sincronizzi prima.
  await d1.write(s => s.save('cars', { ...{ id, name: 'Vecchio' } })); await wait();
  await d2.write(s => s.save('cars', { id, name: 'Nuovo' }));
  await sync(d2, a); await sync(d1, a); await sync(d2, a);
  assert.equal((await d1.all('cars'))[0].name, 'Nuovo'); assert.equal((await d2.all('cars'))[0].name, 'Nuovo');
  await d2.write(s => s.remove('records', rid)); await sync(d2, a); await sync(d1, a);
  assert.equal((await d1.all('records')).length, 0); assert.equal(photos.size, 0);
  assert.ok(!(await d2.all('settings')).some(x => x.id.startsWith('del:')));
});
test('una modifica fatta durante l\'invio non si perde', async () => {
  const d = await device(3), a = api(A), id = crypto.randomUUID();
  await d.write(s => s.save('cars', { id, name: 'uno' }));
  await sync(d, { ...a, push: async r => { await a.push(r); await wait(); await d.write(s => s.save('cars', { id, name: 'due' })); } });
  assert.equal((await d.all('cars')).find(c => c.id === id).name, 'due');
  await sync(d, a);
  assert.equal((await as(A, 'select data from items where id=$1', [id]))[0].data.name, 'due');
});
test('nessuno vede o modifica i dati altrui', async () => {
  assert.ok((await as(A, 'select * from items')).length);
  assert.equal((await as(B, 'select * from items')).length, 0);
  assert.equal((await as(B, `update items set data='{}' returning id`)).length, 0);
  await assert.rejects(as(B, `insert into items(user_id,id,kind,updated) values('${A}',gen_random_uuid(),'cars',1)`), /row-level security/);
  await assert.rejects(as(null, 'select * from items', [], 'anon'), /permission denied/);
  await assert.rejects(as(A, 'select * from notices'), /permission denied/);
  await as(A, `insert into storage.objects values('fatture','${A}/x.jpg')`);
  await assert.rejects(as(B, `insert into storage.objects values('fatture','${A}/y.jpg')`), /row-level security/);
  assert.equal((await as(B, 'select * from storage.objects')).length, 0);
  await assert.rejects(as(A, `insert into push_subs(endpoint,p256dh,auth) values('https://169.254.169.254/x','a','b')`), /check/);
  await as(A, `insert into push_subs(endpoint,p256dh,auth) values('https://fcm.googleapis.com/fcm/send/x','a','b')`);
});
test('letture AI: 5 al giorno, solo dal server', async () => {
  await assert.rejects(as(A, 'select take_reading($1)', [A]), /permission denied/);
  const got = []; for (let i = 0; i < 6; i++) got.push((await as(null, 'select take_reading($1) r', [A], 'service_role'))[0].r);
  assert.ok(got.slice(0, 5).every(Boolean)); assert.equal(got[5], null);
  await pg.query("update readings set at = now() - interval '2 days'");
  assert.ok((await as(null, 'select take_reading($1) r', [A], 'service_role'))[0].r);
});
test('eliminare l\'account cancella solo i propri dati', async () => {
  await as(B, `insert into items(id,kind,updated) values(gen_random_uuid(),'cars',1)`);
  await assert.rejects(as(null, 'select delete_account()', [], 'anon'), /permission denied/);
  await as(A, 'select delete_account()');
  assert.equal((await pg.query('select * from items')).rows.length, 1);
  assert.equal((await pg.query('select * from push_subs')).rows.length, 0);
});
test('avvisi: una volta per soglia, recupera i giorni saltati, toglie i telefoni spariti', async () => {
  const cars = [{ id: 'c', name: 'Panda', insurance: '2027-01-20' }], seen = new Set(), out = [], dropped = [];
  let subs = [{ endpoint: 'e', user_id: 'u' }], status = 201;
  const store = { async *subs() { yield* subs; }, cars: async () => cars, sent: async () => seen, mark: async (e, k) => seen.add(k), drop: async e => dropped.push(e) };
  const go = now => run(store, async (s, n) => { out.push(n.title); return status; }, now);
  await go('2026-12-20'); assert.equal(out.length, 0);
  for (const d of ['2026-12-21', '2026-12-22', '2027-01-14', '2027-01-15', '2027-01-19', '2027-01-20', '2027-01-20', '2027-01-21']) await go(d);
  assert.deepEqual(out, ['Assicurazione tra 30 giorni', 'Assicurazione tra 6 giorni', 'Assicurazione domani', 'Assicurazione oggi']);
  seen.clear(); status = 500; assert.deepEqual(await go('2027-01-20'), { sent: 0, failed: 1 }); assert.equal(seen.size, 0);
  status = 410; await go('2027-01-20'); assert.deepEqual(dropped, ['e']);
});
test('la stima sui km che si sposta non ripete l\'avviso', () => {
  const car = { id: 'c', name: 'P', kmYear: 36500, readings: [{ date: '2026-12-01', km: 69000 }], serviceDate: '2026-10-01', serviceKm: 55000, serviceEvery: 15000 };
  const later = { ...car, readings: [{ date: '2026-12-02', km: 69050 }] };
  assert.equal(noticesFor(car, '2026-12-01', true)[0].key, noticesFor(later, '2026-12-02', true)[0].key);
});
test('la copia dei calcoli usata dal server e\' aggiornata', () => {
  const r = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replaceAll('\r', '');
  for (const f of ['logic.js', 'preventivo.js']) assert.equal(r('../public/' + f), r('../supabase/functions/_shared/' + f));
});

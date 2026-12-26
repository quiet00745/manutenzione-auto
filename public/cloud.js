// Account, sincronizzazione e avvisi push con Supabase. Spento se config.js e' vuoto.
import { CONFIG } from './config.js';
import * as db from './db.js';
import { sync } from './sync.js';

export const cloud = { on: !!(CONFIG.url && CONFIG.key), user: null, last: null, error: '', push: false };
let sb, notify = () => {}, running = null, again = false, timer;
const home = () => location.origin + location.pathname;
const ok = r => { if (r.error) throw r.error; return r.data; };
const MSG = {
  invalid_credentials: 'Email o password non corretti.', email_not_confirmed: 'Prima conferma l\'email: apri il messaggio che ti abbiamo mandato.',
  user_already_exists: 'Esiste già un account con questa email.', weak_password: 'Password troppo semplice: usane una più lunga.',
  over_email_send_rate_limit: 'Troppe email inviate. Riprova tra un\'ora.', same_password: 'Usa una password diversa da quella attuale.',
};
const auth = async p => { const r = await p; if (r.error) throw new Error(MSG[r.error.code] || 'Non riesco a collegarmi. Controlla la connessione e riprova.'); return r.data; };
const owner = async () => (await db.all('settings')).find(x => x.id === 'owner')?.value;

export async function start(onChange, onRecovery) {
  if (!cloud.on) return;
  notify = onChange;
  await new Promise((y, n) => { const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = y; s.onerror = n; document.head.append(s); });
  sb = window.supabase.createClient(CONFIG.url, CONFIG.key);
  // Fuori dalla callback: dentro, supabase-js terrebbe bloccata la sessione.
  sb.auth.onAuthStateChange((event, session) => setTimeout(async () => {
    const before = cloud.user?.id;
    cloud.user = session?.user ? { id: session.user.id, email: session.user.email } : null;
    if (event === 'PASSWORD_RECOVERY') onRecovery();
    if (cloud.user?.id === before) return;
    if (cloud.user) {
      const own = await owner();
      if (own && own !== cloud.user.id) {
        cloud.user = null; cloud.error = 'Su questo dispositivo ci sono i dati di un altro account. Accedi con quello ed esci, poi riprova.';
        await sb.auth.signOut({ scope: 'local' });
      } else {
        cloud.error = '';
        await db.write(s => s('settings').put({ id: 'owner', value: cloud.user.id }));
        cloud.push = !!(await subscription());
        kick(0);
      }
    }
    notify(false);
  }));
  addEventListener('online', () => kick(0));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(0); });
}

const api = uid => ({
  push: async rows => ok(await sb.from('items').upsert(rows.map(r => ({ ...r, user_id: uid })), { onConflict: 'user_id,id' })),
  async pull(cursor) {
    // Due minuti di margine per le scritture ancora in corso; i doppioni vengono ignorati.
    const from = new Date(cursor ? Date.parse(cursor) - 120000 : 0).toISOString(), out = [];
    for (let i = 0; ; i += 500) {
      const page = ok(await sb.from('items').select('id,kind,data,deleted,updated,synced_at').gte('synced_at', from).order('synced_at').order('id').range(i, i + 499));
      out.push(...page);
      if (page.length < 500) return out;
    }
  },
  putPhoto: async (id, blob) => ok(await sb.storage.from('fatture').upload(`${uid}/${id}.jpg`, blob, { upsert: true, contentType: blob.type })),
  getPhoto: async id => ok(await sb.storage.from('fatture').download(`${uid}/${id}.jpg`)),
  removePhotos: async ids => ok(await sb.storage.from('fatture').remove(ids.map(id => `${uid}/${id}.jpg`))),
});

export function syncNow() {
  if (!cloud.user) return Promise.resolve();
  if (running) { again = true; return running; }
  const uid = cloud.user.id;
  running = (async () => {
    try {
      let changed = false;
      do { again = false; changed = await sync(db, api(uid)) || changed; } while (again && cloud.user?.id === uid);
      cloud.last = new Date(); cloud.error = '';
      notify(changed);
    } catch (e) {
      cloud.error = navigator.onLine ? 'Sincronizzazione non riuscita. I dati sono al sicuro qui e riprovo più tardi.' : 'Sei offline. Sincronizzo appena torna la rete.';
      notify(false); throw e;
    } finally { running = null; }
  })();
  return running;
}
export function kick(ms = 800) { clearTimeout(timer); if (cloud.user) timer = setTimeout(() => syncNow().catch(console.warn), ms); }

export const signIn = (email, password) => auth(sb.auth.signInWithPassword({ email, password }));
export async function signUp(email, password) {
  const d = await auth(sb.auth.signUp({ email, password, options: { emailRedirectTo: home() } }));
  return !!d.session; // false: deve prima confermare l'email
}
export const forgot = email => auth(sb.auth.resetPasswordForEmail(email, { redirectTo: home() }));
export const setPassword = password => auth(sb.auth.updateUser({ password }));
export async function signOut() {
  clearTimeout(timer);
  await syncNow().catch(() => { throw new Error('Prima devo salvare i dati nell\'account, ma non riesco a collegarmi. Riprova con la rete attiva.'); });
  if (cloud.push) await pushOff();
  await sb.auth.signOut({ scope: 'local' });
  cloud.user = null; cloud.last = null; cloud.push = false;
  await db.clear();
}
export async function deleteAccount() {
  clearTimeout(timer); await running?.catch(() => {});
  const uid = cloud.user.id, box = sb.storage.from('fatture');
  for (;;) {
    const files = ok(await box.list(uid, { limit: 100 }));
    if (!files.length) break;
    if (!ok(await box.remove(files.map(f => `${uid}/${f.name}`))).length) throw new Error('Non riesco a cancellare le foto. Riprova.');
  }
  if (cloud.push) await pushOff();
  ok(await sb.rpc('delete_account'));
  await sb.auth.signOut({ scope: 'local' });
  cloud.user = null; cloud.last = null;
  await db.detach();
}

// Lettura automatica di preventivi e fatture (funzione "leggi").
export async function readDocument(files) {
  const { data, error } = await sb.functions.invoke('leggi', { body: { files } });
  if (!error) return data;
  const why = await error.context?.json?.().catch(() => null);
  throw new Error(why?.error || 'Lettura non riuscita. Controlla la connessione, oppure scrivi le voci a mano.');
}

// --- Avvisi push ---
export const pushSupported = () => !!CONFIG.vapid && 'PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window;
async function subscription() { return pushSupported() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null; }
export async function pushOn(smart) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Gli avvisi sono bloccati. Attiva le notifiche per questa app nelle impostazioni del telefono.');
  const key = Uint8Array.from(atob(CONFIG.vapid.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const sub = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  try { ok(await sb.from('push_subs').upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth, smart, user_id: cloud.user.id })); }
  catch { await sub.unsubscribe(); throw new Error('Non riesco ad attivare gli avvisi. Riprova.'); }
  cloud.push = true;
}
export async function pushOff() {
  const sub = await subscription();
  if (sub) { ok(await sb.from('push_subs').delete().eq('endpoint', sub.endpoint)); await sub.unsubscribe(); }
  cloud.push = false;
}
export async function pushSmart(smart) {
  const sub = cloud.push && await subscription();
  if (sub) ok(await sb.from('push_subs').update({ smart }).eq('endpoint', sub.endpoint));
}

// Chiamata una volta al giorno dal timer (vedi supabase/cron.sql).
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';
import { run } from '../_shared/avvisi.js';

const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Manca ${k}`); return v; };

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return new Response('Non autorizzato', { status: 401 });
  const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const ok = <T>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data; };
  const vapidDetails = { subject: env('VAPID_SUBJECT'), publicKey: env('VAPID_PUBLIC'), privateKey: env('VAPID_PRIVATE') };
  const store = {
    async *subs() {
      for (let last = ''; ;) {
        const page: any[] = ok(await sb.from('push_subs').select('*').gt('endpoint', last).order('endpoint').limit(500)) ?? [];
        yield* page;
        if (page.length < 500) return;
        last = page.at(-1).endpoint;
      }
    },
    cars: async (user: string) => (ok(await sb.from('items').select('id,data').eq('user_id', user).eq('kind', 'cars').eq('deleted', false)) ?? []).map((r: any) => ({ ...r.data, id: r.id })),
    sent: async (endpoint: string) => new Set((ok(await sb.from('notices').select('key').eq('endpoint', endpoint).order('sent_at', { ascending: false }).limit(1000)) ?? []).map((r: any) => r.key)),
    mark: async (endpoint: string, key: string) => ok(await sb.from('notices').insert({ endpoint, key })),
    drop: async (endpoint: string) => ok(await sb.from('push_subs').delete().eq('endpoint', endpoint)),
  };
  const send = async (s: any, n: { title: string; body: string }) => {
    const r = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: n.title, body: n.body }), { vapidDetails, TTL: 86400 });
    const res = await fetch(r.endpoint, { method: 'POST', headers: r.headers as HeadersInit, body: new Uint8Array(r.body!), redirect: 'error', signal: AbortSignal.timeout(10000) });
    await res.body?.cancel();
    return res.status;
  };
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
  return Response.json(await run(store, send, now));
});

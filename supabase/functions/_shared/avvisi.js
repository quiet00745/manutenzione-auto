import { deadlines } from './logic.js';

// Un avviso a 30, 7, 1 e 0 giorni. La chiave evita di ripeterlo e recupera i giorni saltati.
export function noticesFor(car, now, smart) {
  return deadlines(car, now, smart).flatMap(d => {
    const step = d.days < 0 ? undefined : [0, 1, 7, 30].find(n => d.days <= n);
    if (step === undefined) return [];
    const quando = d.days === 0 ? 'oggi' : d.days === 1 ? 'domani' : `tra ${d.days} giorni`;
    return [{ key: `${car.id}:${d.type}:${d.cycle}:${step}`, title: `${d.title} ${quando}`, body: [car.name, d.note].filter(Boolean).join('. ') }];
  });
}

export async function run(store, send, now) {
  let sent = 0, failed = 0;
  for await (const sub of store.subs()) {
    const [cars, done] = await Promise.all([store.cars(sub.user_id), store.sent(sub.endpoint)]);
    for (const n of cars.flatMap(c => noticesFor(c, now, sub.smart))) {
      if (done.has(n.key)) continue;
      const status = await send(sub, n).catch(() => 0);
      if (status === 404 || status === 410) { await store.drop(sub.endpoint); break; } // telefono non piu' iscritto
      if (status >= 200 && status < 300) { await store.mark(sub.endpoint, n.key); sent++; } else failed++;
    }
  }
  return { sent, failed };
}

# Manutenzione Auto

Web app installabile per ricordare le scadenze dell'auto e tenere lo storico degli interventi, con costi, chilometri e foto delle fatture.

- Prova in locale: `npm start`, poi apri http://localhost:4173
- Test: `npm test`
- L'app è in `public/`. Ogni push su `main` esegue i test e la pubblica con GitHub Pages.

## Server (Supabase)

Account, backup automatico e notifiche restano spenti finché `public/config.js` è vuoto.

1. Crea un progetto su supabase.com, con regione in Europa.
2. `npx supabase login`, `npx supabase link --project-ref CODICE`, `npx supabase db push`
3. `npx web-push generate-vapid-keys`, poi salva i segreti con `npx supabase secrets set`: `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT` (un indirizzo `https://` o `mailto:`), `CRON_SECRET` (una stringa casuale lunga).
4. Per leggere le foto dei preventivi serve anche il segreto `ANTHROPIC_API_KEY`, da console.anthropic.com. Imposta lì un limite di spesa mensile. Poi `npx supabase functions deploy avvisi leggi`
5. Esegui `supabase/cron.sql` nel SQL Editor con indirizzo e segreto veri.
6. In Authentication, URL Configuration, imposta l'indirizzo pubblico dell'app come Site URL e tra i Redirect URLs.
7. Compila `public/config.js` con indirizzo, chiave pubblica e `VAPID_PUBLIC`. Mai la chiave segreta.

Se modifichi `public/logic.js` o `public/preventivo.js`, copiali in `supabase/functions/_shared/`: un test controlla che siano uguali.

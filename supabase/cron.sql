-- Da eseguire una volta nel SQL Editor, dopo aver sostituito INDIRIZZO e SEGRETO. Non salvare qui il segreto vero.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret('SEGRETO', 'cron_secret');
select cron.schedule('avvisi-auto', '0 8 * * *', $$
  select net.http_post(
    url := 'https://INDIRIZZO.supabase.co/functions/v1/avvisi',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    timeout_milliseconds := 60000)
$$);

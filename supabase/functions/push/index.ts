// Supabase Edge Function "push": manda avisos Web Push a iPhone (app instalada en inicio).
// La llama la base de datos (trigger en "notifications" vía pg_net) con un secreto compartido.
// Secretos de la función (Edge Functions → Secrets): VAPID_PUBLIC, VAPID_PRIVATE, PUSH_SECRET.
// Desplegar con "Verify JWT" APAGADO (la autenticación es el encabezado x-push-secret).
import webpush from 'npm:web-push@3.6.7';

const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC') ?? '';
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE') ?? '';
const PUSH_SECRET = Deno.env.get('PUSH_SECRET') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const publishable = (() => {
  try {
    return (Object.values(JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}'))[0] as string) ?? '';
  } catch {
    return '';
  }
})();
const ANON_KEY = publishable || Deno.env.get('SUPABASE_ANON_KEY') || '';

webpush.setVapidDetails('https://webovegano.github.io/reto-fitness/', VAPID_PUBLIC, VAPID_PRIVATE);

type Sub = { endpoint: string; p256dh: string; auth: string };

Deno.serve(async (req) => {
  if (!PUSH_SECRET || req.headers.get('x-push-secret') !== PUSH_SECRET) {
    return new Response('no autorizado', { status: 401 });
  }
  const { title, body, data, subs } = (await req.json()) as { title: string; body: string; data?: unknown; subs: Sub[] };
  const payload = JSON.stringify({ title, body, data: data ?? {} });
  const gone: string[] = [];
  let sent = 0;

  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: 60 * 60 * 24,
          urgency: 'high',
        });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.push(s.endpoint); // suscripción caducada
        else console.error('push error', code, (e as Error).message);
      }
    }),
  );

  if (gone.length && SUPABASE_URL && ANON_KEY) {
    await fetch(`${SUPABASE_URL}/rest/v1/rpc/push_gone`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_secret: PUSH_SECRET, p_endpoints: gone }),
    }).catch(() => {});
  }
  return Response.json({ sent, gone: gone.length });
});

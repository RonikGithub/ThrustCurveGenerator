/**
 * Contact reveal: returns the site owner's Discord name only after a Cloudflare Turnstile
 * challenge is verified server-side. The name and the Turnstile secret live in environment
 * variables, so neither is ever in the public repo or the browser bundle.
 *
 * Shared by the Vercel Function (api/contact.ts) and the local dev/preview server.
 */

export const CONTACT_ACTION = 'contact';
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Cloudflare's documented always-pass test secret, used only outside production. */
export const TEST_SECRET = '1x0000000000000000000000000000000AA';

const DEFAULT_HOSTNAMES = ['thrustcurvegenerator.com', 'www.thrustcurvegenerator.com'];
const MAX_BODY = 4096;
const MAX_TOKEN = 2048;

export interface ContactEnv {
  TURNSTILE_SECRET_KEY?: string;
  CONTACT_DISCORD?: string;
  /** Comma-separated hostnames the Turnstile widget may be solved on. */
  ALLOWED_HOSTNAMES?: string;
  /** Set by Vercel: "production", "preview" or "development". */
  VERCEL_ENV?: string;
  NODE_ENV?: string;
}

interface SiteverifyResult {
  success: boolean;
  hostname?: string;
  action?: string;
  'error-codes'?: string[];
}

function reply(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

function isProduction(env: ContactEnv): boolean {
  return env.VERCEL_ENV === 'production' || (env.VERCEL_ENV === undefined && env.NODE_ENV === 'production');
}

export async function handleContact(
  request: Request,
  env: ContactEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { error: 'Use POST.' }, { Allow: 'POST' });
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return reply(415, { error: 'Send JSON.' });
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) {
    return reply(413, { error: 'Request too large.' });
  }

  let token: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413, { error: 'Request too large.' });
    token = (JSON.parse(text) as { token?: unknown }).token;
  } catch {
    return reply(400, { error: 'Invalid request.' });
  }
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN) {
    return reply(400, { error: 'Missing verification token.' });
  }

  const production = isProduction(env);
  const secret = env.TURNSTILE_SECRET_KEY || (production ? '' : TEST_SECRET);
  const discord = env.CONTACT_DISCORD || (production ? '' : 'your-discord-name (set CONTACT_DISCORD)');
  if (!secret || !discord) return reply(503, { error: 'Contact is not set up yet.' });

  const form = new URLSearchParams({ secret, response: token });
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (ip) form.set('remoteip', ip);

  let result: SiteverifyResult;
  try {
    const res = await fetchImpl(SITEVERIFY_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`siteverify ${res.status}`);
    result = (await res.json()) as SiteverifyResult;
  } catch {
    return reply(502, { error: 'Could not reach the verification service. Try again.' });
  }

  if (!result.success) return reply(403, { error: 'Verification failed. Try again.' });

  // Test keys don't report a real hostname or action, so only check them for real keys.
  if (secret !== TEST_SECRET) {
    const allowed = (env.ALLOWED_HOSTNAMES ? env.ALLOWED_HOSTNAMES.split(',') : DEFAULT_HOSTNAMES)
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    if (result.action !== CONTACT_ACTION || !allowed.includes((result.hostname ?? '').toLowerCase())) {
      return reply(403, { error: 'Verification failed. Try again.' });
    }
  }

  return reply(200, { discord });
}

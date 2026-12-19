import { describe, expect, it, vi } from 'vitest';
import { CONTACT_ACTION, handleContact, TEST_SECRET } from './contact';

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://thrustcurvegenerator.com/api/contact', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const verifier = (result: object) =>
  vi.fn(async () => new Response(JSON.stringify(result), { status: 200 })) as unknown as typeof fetch;

const prod = { VERCEL_ENV: 'production', TURNSTILE_SECRET_KEY: 'real-secret', CONTACT_DISCORD: 'owner' };

describe('contact endpoint', () => {
  it('reveals the name after a valid challenge on an allowed host', async () => {
    const f = verifier({ success: true, action: CONTACT_ACTION, hostname: 'thrustcurvegenerator.com' });
    const res = await handleContact(post({ token: 'abc' }), prod, f);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ discord: 'owner' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects failed challenges', async () => {
    const res = await handleContact(post({ token: 'abc' }), prod, verifier({ success: false }));
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain('owner');
  });

  it('rejects tokens solved on another site or for another action', async () => {
    const other = verifier({ success: true, action: CONTACT_ACTION, hostname: 'evil.example' });
    expect((await handleContact(post({ token: 'abc' }), prod, other)).status).toBe(403);
    const wrongAction = verifier({ success: true, action: 'login', hostname: 'thrustcurvegenerator.com' });
    expect((await handleContact(post({ token: 'abc' }), prod, wrongAction)).status).toBe(403);
  });

  it('rejects malformed requests before calling Turnstile', async () => {
    const f = verifier({ success: true });
    expect((await handleContact(new Request('https://x/api/contact'), prod, f)).status).toBe(405);
    expect((await handleContact(post({ token: 'abc' }, { 'content-type': 'text/plain' }), prod, f)).status).toBe(415);
    expect((await handleContact(post('not json'), prod, f)).status).toBe(400);
    expect((await handleContact(post({ token: 42 }), prod, f)).status).toBe(400);
    expect((await handleContact(post({ token: 'x'.repeat(5000) }), prod, f)).status).toBe(413);
    expect(f).not.toHaveBeenCalled();
  });

  it('refuses to run in production without configuration', async () => {
    const res = await handleContact(post({ token: 'abc' }), { VERCEL_ENV: 'production' }, verifier({ success: true }));
    expect(res.status).toBe(503);
  });

  it('uses the Turnstile test secret outside production', async () => {
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      expect(String(init.body)).toContain(`secret=${TEST_SECRET}`);
      return new Response(JSON.stringify({ success: true, hostname: 'example.com' }));
    }) as unknown as typeof fetch;
    const res = await handleContact(post({ token: 'abc' }), { NODE_ENV: 'development' }, f);
    expect(res.status).toBe(200);
  });

  it('reports an unreachable verifier without leaking the name', async () => {
    const down = vi.fn(async () => {
      throw new Error('network');
    }) as unknown as typeof fetch;
    const res = await handleContact(post({ token: 'abc' }), prod, down);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('owner');
  });
});

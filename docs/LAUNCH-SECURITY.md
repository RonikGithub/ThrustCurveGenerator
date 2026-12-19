# Launch security checklist

Thrust Curve Generator is a static site plus one tiny serverless function, so there is very
little to attack in the code itself. The realistic ways a site like this gets defaced or taken
down are:

1. Someone gets into **your accounts** (email, GitHub, Vercel, Cloudflare/registrar).
2. The **domain** expires, is transferred away, or its DNS is changed.
3. A traffic flood or abuse **runs through the Hobby plan's limits** and the project is paused.
4. A **secret leaks** through the public repo.

Work through this list once before you announce the site. Items are in order of importance.

---

## 1. Lock down your accounts (do this first)

Your email account can reset every other password, so it is the master key.

- [ ] **Email**: turn on two-factor authentication (2FA) with a passkey or an authenticator app,
      not SMS. Save the recovery codes somewhere offline.
- [ ] **GitHub**: Settings → Password and authentication → enable 2FA (passkey or app). Save
      recovery codes.
- [ ] **Vercel**: Account Settings → Authentication → enable 2FA. Prefer logging in with
      GitHub only if your GitHub has 2FA.
- [ ] **Cloudflare**: My Profile → Authentication → enable 2FA. Save the backup codes.
- [ ] Use a unique password for each (a password manager makes this painless).
- [ ] Remove old sessions and unused third-party app access on each account.

## 2. Protect the domain

- [ ] **Auto-renew on**, and a payment method that won't expire soon. Set a calendar reminder a
      month before the renewal date anyway.
- [ ] **Registrar / transfer lock on**. On Cloudflare Registrar this is on by default; confirm
      it under Domain Registration → Manage → Configuration.
- [ ] **DNSSEC on** (Cloudflare: DNS → Settings → DNSSEC → Enable). If the domain is
      registered elsewhere, add the DS record Cloudflare gives you at the registrar.
- [ ] **WHOIS privacy on** (default on Cloudflare Registrar).
- [ ] **Stop email spoofing**. Since you'll advertise the site, scammers could send fake email
      "from" thrustcurvegenerator.com. If you won't send email from the domain, add these DNS
      records in Cloudflare:
      - `TXT` at `@`: `v=spf1 -all`
      - `TXT` at `_dmarc`: `v=DMARC1; p=reject; adkim=s; aspf=s`
      - `MX` at `@`: priority `0`, target `.` (a "null MX": this domain receives no mail)

      Skip these if you plan to set up email on the domain; that needs different records.

## 3. Cloudflare DNS → Vercel

Vercel recommends using Cloudflare for **DNS only**, not as a proxy in front of Vercel. Proxying
("orange cloud") breaks Vercel's bot protection, can cause certificate errors, and adds a second
cache. Vercel already sits behind a global CDN with DDoS mitigation.

- [ ] In Vercel, add both `thrustcurvegenerator.com` and `www.thrustcurvegenerator.com` to the
      project (Settings → Domains). Set `www` to redirect to the apex (or the other way round).
- [ ] In Cloudflare DNS, create exactly the records Vercel shows on that page.
- [ ] Set each of those records to **DNS only** (grey cloud).
- [ ] Wait for Vercel to show both domains as valid with a certificate issued.

## 4. Turnstile (the CAPTCHA on "Made by Ronik Jagdev")

- [ ] Cloudflare dashboard → Turnstile → **Add widget**.
      - Hostnames: `thrustcurvegenerator.com` and `www.thrustcurvegenerator.com`.
      - Widget mode: **Managed**.
- [ ] Copy the **site key** and the **secret key**.

## 5. Vercel project settings

- [ ] Import the GitHub repo. Vercel reads `vercel.json`: framework Vite, build runs the tests
      first, so a failing test blocks a deploy.
- [ ] Settings → Environment Variables, for **Production** (and Preview if you want the contact
      button to work on preview URLs):

      | Name | Value | Sensitive |
      |---|---|---|
      | `VITE_TURNSTILE_SITE_KEY` | Turnstile site key | No (it's public by design) |
      | `TURNSTILE_SECRET_KEY` | Turnstile secret key | **Yes** |
      | `CONTACT_DISCORD` | Your Discord name | Yes |

      Never put the secret in a `VITE_` variable: those are baked into the public JavaScript.
      Redeploy after adding variables.
- [ ] **Firewall → rate limit** the contact endpoint (Hobby allows one rate-limit rule):
      - If request path equals `/api/contact`
      - Rate limit: 10 requests per 60 seconds, keyed by IP
      - Action: Deny (429)
- [ ] Know where **Attack Challenge Mode** is (Firewall → Bot Management). Turn it on only if the
      site is under attack; blocked requests don't count toward your usage.
- [ ] Settings → Deployment Protection: keep **Standard Protection** on so preview deployments
      aren't public. Keep **Git Fork Protection** on.
- [ ] Hobby plan: free and fine for a non-commercial hobby site. If usage limits are exceeded,
      Vercel pauses the project instead of charging you. If the site gets very popular or you
      add ads or donations, move to Pro and set a **spend limit**.

## 6. GitHub (public repo)

Everything committed is public forever, including in old commits. This repo contains no
secrets: they live only in Vercel environment variables, and `.env*` files are ignored.

- [ ] Settings → Code security: turn on **Dependabot alerts**, **Dependabot security updates**,
      **Secret scanning** and **Push protection** (blocks pushes that contain keys).
- [ ] Settings → Code security → **Private vulnerability reporting**: enable it, so people can
      report problems to you privately (see `SECURITY.md`).
- [ ] Settings → Rules → add a ruleset for `main`: **block force pushes** and **block deletion**.
      Optionally require the `CI` check to pass.
- [ ] Settings → Actions → General: workflow permissions **Read repository contents**; keep
      "Require approval for first-time contributors".
- [ ] Licensing: with no LICENSE file the code is "all rights reserved" by default. Others can
      view it but not legally reuse it, and your commit history shows you wrote it. Add a license
      (for example MIT) only if you want people to be able to reuse it.
- [ ] If you ever commit a secret by mistake: **rotate it immediately** (generate a new key);
      deleting the commit is not enough.

## 7. If something goes wrong

- **Bad deploy / defacement**: Vercel → Deployments → pick the last good one → **Instant
  Rollback**. Then change passwords and check account security logs.
- **Traffic flood**: turn on Attack Challenge Mode; tighten the rate-limit rule.
- **Contact spam**: rotate the Turnstile secret in Cloudflare and update it in Vercel.
- **Leaked key**: rotate it, update the Vercel environment variable, redeploy.

---

## What the code already does

- **Strict security headers** (`vercel.json`): a Content Security Policy that only allows the
  site's own scripts plus Cloudflare's challenge script; no framing (clickjacking protection);
  HSTS; `nosniff`; a locked-down Permissions-Policy; no referrer leakage across sites.
- **No user data is stored or sent anywhere.** Curves are computed in the browser.
- **Untrusted input is validated.** Share links, saved browser state and imported `.eng` files
  are rebuilt field by field with size and range limits, so a crafted link or file can't freeze
  the page or inject anything. React escapes all text, and there is no raw-HTML rendering.
- **Contact endpoint** (`api/contact.ts`): the Discord name is only returned after Cloudflare
  verifies the Turnstile token server-side. Tokens are single-use, and the endpoint checks the
  token's hostname and action, caps request size, and never caches responses. Without its
  environment variables it refuses to run in production.
- **Turnstile loads only when someone opens the contact dialog**, so ordinary visits make no
  third-party requests.
- **Supply chain**: few dependencies, a committed lockfile, weekly Dependabot updates, and CI
  that runs tests, the build and `npm audit` on every push.
- **No source maps** are published in production builds.

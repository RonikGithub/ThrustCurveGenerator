import { useCallback, useEffect, useRef, useState } from 'react';

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Cloudflare's documented always-pass test site key, used only in local development. */
const TEST_SITE_KEY = '1x00000000000000000000AA';
const SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY || (import.meta.env.DEV ? TEST_SITE_KEY : '');
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptPromise: Promise<TurnstileApi> | null = null;

/** Load Turnstile only when someone opens the dialog, so normal visits make no third-party requests. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SCRIPT_URL;
      s.async = true;
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile missing')));
      s.onerror = () => {
        scriptPromise = null;
        s.remove();
        reject(new Error('Turnstile failed to load'));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

type Status =
  | { kind: 'loading' }
  | { kind: 'challenge' }
  | { kind: 'verifying' }
  | { kind: 'revealed'; discord: string }
  | { kind: 'error'; message: string }
  | { kind: 'unconfigured' };

export function ContactDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: SITE_KEY ? 'loading' : 'unconfigured' });
  const [copied, setCopied] = useState(false);

  const verify = useCallback(async (token: string) => {
    setStatus({ kind: 'verifying' });
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { discord?: string; error?: string };
      if (res.ok && typeof data.discord === 'string') {
        // The widget's container is about to unmount; let Turnstile clean up first.
        if (window.turnstile && widgetId.current) window.turnstile.remove(widgetId.current);
        widgetId.current = null;
        setStatus({ kind: 'revealed', discord: data.discord });
      } else setStatus({ kind: 'error', message: data.error ?? 'Verification failed. Try again.' });
    } catch {
      setStatus({ kind: 'error', message: 'Could not reach the server. Check your connection and try again.' });
    }
  }, []);

  // Open and close the native dialog (it handles focus trapping and Escape).
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Render the challenge the first time the dialog opens.
  useEffect(() => {
    if (!open || !SITE_KEY || widgetId.current || status.kind === 'revealed') return;
    let cancelled = false;
    loadTurnstile()
      .then((ts) => {
        if (cancelled || !widgetRef.current) return;
        widgetId.current = ts.render(widgetRef.current, {
          sitekey: SITE_KEY,
          action: 'contact',
          theme: 'light',
          callback: (token: string) => verify(token),
          'error-callback': () => setStatus({ kind: 'error', message: 'The check could not run. Try again.' }),
          'expired-callback': () => setStatus({ kind: 'challenge' }),
        });
        setStatus({ kind: 'challenge' });
      })
      .catch(() => {
        if (!cancelled) setStatus({ kind: 'error', message: 'The verification check could not load. A content blocker may be stopping it.' });
      });
    return () => {
      cancelled = true;
    };
  }, [open, status.kind, verify]);

  const retry = () => {
    if (window.turnstile && widgetId.current) {
      window.turnstile.reset(widgetId.current);
      setStatus({ kind: 'challenge' });
    } else {
      widgetId.current = null;
      setStatus({ kind: 'loading' });
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="contact-dialog"
      aria-labelledby="contact-title"
      onClose={onClose}
      onClick={(e) => {
        // Close when the backdrop (the dialog element itself) is clicked.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="contact-body">
        <div className="contact-head">
          <h2 id="contact-title">Made by Ronik Jagdev</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M2 2 12 12M12 2 2 12" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </button>
        </div>
        <p>
          I built Thrust Curve Generator for my own rocket projects. Questions, bugs or ideas? Message me on Discord.
        </p>

        {status.kind === 'revealed' ? (
          <div className="contact-reveal">
            <span className="contact-reveal-label">Discord</span>
            <span className="contact-reveal-name">{status.discord}</span>
            <button type="button" className="btn" onClick={() => copy(status.discord)}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        ) : status.kind === 'unconfigured' ? (
          <p className="contact-status">Contact details aren't available on this copy of the site.</p>
        ) : (
          <div className="contact-check">
            <p className="contact-status">
              {status.kind === 'loading' && 'Loading a quick check…'}
              {status.kind === 'challenge' && 'Complete the check to show my Discord name.'}
              {status.kind === 'verifying' && 'Checking…'}
              {status.kind === 'error' && status.message}
            </p>
            <div ref={widgetRef} className="turnstile-slot" />
            {status.kind === 'error' && (
              <button type="button" className="btn" onClick={retry}>
                Try again
              </button>
            )}
          </div>
        )}

        <div className="contact-foot">
          <img
            className="contact-logo"
            src="/arbalest-rocketry.webp"
            alt="Arbalest Rocketry"
            width={157}
            height={64}
            loading="lazy"
            decoding="async"
          />
          <p>© {new Date().getFullYear()} Ronik Jagdev. The check keeps bots from scraping my contact details.</p>
        </div>
      </div>
    </dialog>
  );
}

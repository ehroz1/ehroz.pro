/**
 * Вход через Google: окно One Tap после двух минут на сайте и общие функции для страницы /account/.
 * Скрипт Google и Supabase загружаются только когда нужны: перед окном или на странице входа.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ACCOUNT } from '../account.config';

interface GoogleId {
  initialize(o: Record<string, unknown>): void;
  prompt(): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
  disableAutoSelect(): void;
}
type W = Window & { google?: { accounts?: { id?: GoogleId } } };
const w = window as W;

const TOKEN = `sb-${new URL(ACCOUNT.supabaseUrl).hostname.split('.')[0]}-auth-token`;
const SECONDS = 'account.seconds';
const SHOWN = 'account.prompted';

const get = (s: () => Storage, k: string) => { try { return s().getItem(k); } catch { return null; } };
const set = (s: () => Storage, k: string, v: string) => { try { s().setItem(k, v); } catch {} };
const local = () => localStorage;
const session = () => sessionStorage;

/** Быстрая проверка без загрузки Supabase. */
export const hasSession = () => Boolean(get(local, TOKEN));
export const allowedHost = () => location.hostname === ACCOUNT.host;

let client: Promise<SupabaseClient> | undefined;
export const supabase = () =>
  (client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(ACCOUNT.supabaseUrl, ACCOUNT.supabaseKey, { auth: { persistSession: true, detectSessionInUrl: false } }),
  ));

const loadGoogle = () =>
  new Promise<GoogleId>((ok, fail) => {
    const ready = () => (w.google?.accounts?.id ? ok(w.google.accounts.id) : fail(new Error('gsi')));
    if (w.google?.accounts?.id) return ready();
    const s = document.createElement('script');
    s.src = `https://accounts.google.com/gsi/client?hl=${document.documentElement.lang}`;
    s.async = true;
    s.onload = ready;
    s.onerror = () => fail(new Error('gsi'));
    document.head.append(s);
  });

/** Готовит Google к входу. Nonce связывает ответ Google с этой страницей: чужой токен Supabase не примет. */
export async function google(done: (error: Error | null) => void): Promise<GoogleId> {
  const [id, sb] = await Promise.all([loadGoogle(), supabase()]);
  const nonce = crypto.randomUUID();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
  id.initialize({
    client_id: ACCOUNT.googleClientId,
    nonce: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''),
    auto_select: false,
    cancel_on_tap_outside: false,
    itp_support: true,
    use_fedcm_for_prompt: true,
    use_fedcm_for_button: true,
    callback: async ({ credential }: { credential: string }) => {
      try {
        const { error } = await sb.auth.signInWithIdToken({ provider: 'google', token: credential, nonce });
        done(error);
      } catch (e) {
        done(e as Error);
      }
    },
  });
  return id;
}

/** В подвале «Войти» меняется на «Мой профиль», если человек уже вошёл. */
export function paintLinks() {
  const on = hasSession();
  document.querySelectorAll<HTMLElement>('[data-account-link]').forEach((a) => {
    a.textContent = (on ? a.dataset.in : a.dataset.out) ?? '';
  });
}

function startTimer() {
  const last = Number(get(local, SHOWN) || 0);
  if (Date.now() - last < ACCOUNT.promptEveryDays * 864e5) return;
  let seconds = Number(get(session, SECONDS) || 0);
  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    set(session, SECONDS, String(++seconds));
    if (seconds < ACCOUNT.promptAfter) return;
    clearInterval(timer);
    if (hasSession()) return;
    google((error) => { if (!error) paintLinks(); })
      .then((id) => {
        set(local, SHOWN, String(Date.now()));
        id.prompt();
      })
      .catch(() => {}); // Google недоступен или заблокирован: сайт работает как обычно
  }, 1000);
}

paintLinks();
window.addEventListener('storage', (e) => { if (e.key === TOKEN) paintLinks(); });
if (allowedHost() && !hasSession() && !document.querySelector('[data-account]') && !navigator.webdriver) startTimer();

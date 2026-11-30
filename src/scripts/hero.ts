/* ── Первый экран главной — как на getartcraft.com ──
   Часы вступления (с): 0 — первая буква E проявляется по центру слова (0,3 с);
   0,35–1,2 — E уезжает на своё место, остальные буквы выезжают из-под неё вправо;
   0,7 — проявляются линии спирали; 1,0 — волной от центра появляются иконки и подложка под текстом;
   1,05 — заголовок, абзац и кнопки всплывают из размытия (motion.ts, через data-intro-delay).
   Прокрутка, щелчок или клавиша во время вступления ускоряют его в 4 раза.
   Сама спираль с иконками — src/scripts/galaxy.ts (three.js грузится только здесь, отдельным файлом).
   При «уменьшить движение» нет ни вступления, ни спирали, как и у референса. */

export type IntroClock = { t: number; scale: number; cardsAt: number; instrAt: number };

// Тайминги референса (тюнеры intro и wordmark)
const INTRO = { wordAt: 0.35, wordDur: 0.85, instrAt: 0.7, copyAt: 1.05, cardsAt: 1, ffScale: 4 };
const BLADE_TUCK = 0.12; // насколько буквы прячутся за первой, em
const DONE = 100;

const html = document.documentElement;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || html.dataset.motion === 'reduce';
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function initHero() {
  const stage = document.querySelector<HTMLElement>('[data-hero-stage]');
  if (!stage) return;
  const hero = stage.closest<HTMLElement>('section')!;
  const letters = Array.from(stage.querySelectorAll<HTMLElement>('[data-hm-letter]'));
  const scrim = stage.querySelector<HTMLElement>('[data-hero-scrim]');

  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const skip = reduced() || !html.classList.contains('rv') || nav?.type === 'back_forward' || scrollY > stage.offsetHeight * 0.5;
  const clock: IntroClock = { t: skip ? DONE : 0, scale: 1, cardsAt: INTRO.cardsAt, instrAt: INTRO.instrAt };

  hero.dataset.introDelay = String(skip ? 0.1 : INTRO.copyAt);
  if (reduced()) {
    letters.forEach((l) => (l.style.opacity = '1'));
    return;
  }

  // ── Часы ──
  let last = performance.now();
  const tick = (now: number) => {
    clock.t += Math.min(0.1, (now - last) / 1000) * clock.scale;
    last = now;
    wordmark();
    if (scrim) scrim.style.opacity = String(clamp01((clock.t - INTRO.cardsAt) / 0.9));
    if (clock.t < 8) requestAnimationFrame(tick);
  };
  requestAnimationFrame((n) => {
    last = n;
    tick(n);
  });
  const ff = () => {
    if (clock.t < INTRO.cardsAt + 4) clock.scale = INTRO.ffScale;
  };
  for (const ev of ['wheel', 'pointerdown', 'keydown', 'touchstart']) addEventListener(ev, ff, { once: true, passive: true });
  // возврат со страницы изделия с переходом — сразу итоговое состояние
  addEventListener('pagereveal', (e: Event) => {
    if ((e as Event & { viewTransition?: unknown }).viewTransition) clock.t = DONE;
  });

  // ── Надпись: замеры ──
  let baseX: number[] = [];
  let adv: number[] = [];
  let fontPx = 0;
  let formed = false;
  const measure = () => {
    for (const l of letters) {
      l.style.transform = '';
      l.style.clipPath = '';
    }
    const rects = letters.map((l) => l.getBoundingClientRect());
    fontPx = parseFloat(getComputedStyle(letters[0]).fontSize) || 1;
    baseX = rects.map((r) => r.left + r.width / 2);
    adv = rects.map((r) => r.width / fontPx);
  };
  measure();
  addEventListener('resize', () => {
    if (!formed) measure();
  });

  // ── Надпись: кадр (формулы референса) ──
  function wordmark() {
    if (formed || !letters.length) return;
    const s = clock.t;
    const n = letters.length;
    const c = fontPx;
    const left = baseX[0] - (adv[0] * c) / 2;
    const right = baseX[n - 1] + (adv[n - 1] * c) / 2;
    // первая буква: из центра слова на своё место (easeInOutCubic)
    const w = clamp01((s - INTRO.wordAt) / INTRO.wordDur);
    const m = w < 0.5 ? 4 * w * w * w : 1 - Math.pow(-2 * w + 2, 3) / 2;
    const bx = baseX[0] + ((left + right) / 2 - baseX[0]) * (1 - m);
    letters[0].style.transform = `translate3d(${(bx - baseX[0]).toFixed(1)}px, 0, 0)`;
    letters[0].style.opacity = String(clamp01(s / 0.3));
    // остальные: выезжают из-под неё (easeOutCubic), видна только часть правее её края
    const edge = bx + (adv[0] * c) / 2;
    const start = -(right - (baseX[0] + (adv[0] * c) / 2)) - BLADE_TUCK * c;
    const y = start * Math.pow(1 - w, 3);
    for (let i = 1; i < n; i++) {
      const at = baseX[i] + y;
      letters[i].style.transform = `translate3d(${y.toFixed(1)}px, 0, 0)`;
      letters[i].style.opacity = '1';
      const cut = edge - (at - (adv[i] * c) / 2);
      letters[i].style.clipPath = cut > 0.5 ? `inset(-20% 0 -20% ${cut.toFixed(1)}px)` : '';
    }
    if (m >= 1 && w >= 1 && s > 0.35) {
      formed = true;
      for (const l of letters) {
        l.style.transform = '';
        l.style.opacity = '1';
        l.style.clipPath = '';
      }
    }
  }
  wordmark();

  // ── Спираль с иконками (WebGL) ──
  const host = stage.querySelector<HTMLElement>('[data-hero-galaxy]');
  if (!host || !webgl()) return;
  let apps: { slug: string; name: string; href: string; icon: string }[] = [];
  try {
    apps = JSON.parse(host.dataset.apps || '[]');
  } catch {}
  import('./galaxy').then((g) =>
    g.startGalaxy({
      stage,
      host,
      keep: stage.querySelector<HTMLElement>('[data-hero-keep]'),
      label: stage.querySelector<HTMLElement>('[data-hero-label]'),
      apps,
      clock,
    }),
  );
}

function webgl() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

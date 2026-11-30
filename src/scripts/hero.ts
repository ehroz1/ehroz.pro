/* ── Первый экран главной — по образцу getartcraft.com ──
   1. Надпись EHROZ.PRO собирается: в центре появляется Z, вокруг неё вырастают остальные буквы,
      последней выезжает плашка .PRO (разметка и CSS — HeroMark.astro).
   2. Фон — туннель из колец, которые плывут навстречу (canvas 2D, без библиотек). Центр туннеля
      чуть уходит за указателем. При загрузке кольца «влетают» с разгона.
   3. Сквозь туннель пролетают иконки изделий. Наведение — подпись с названием и пауза, щелчок — страница изделия.
   4. Заголовок, текст и кнопки проступают из размытия после надписи (motion.ts берёт задержку из data-intro-delay).

   Вступление пропускается при «уменьшить движение», при возврате назад и если страница открыта не с начала.
   Анимация спит, когда первый экран не виден или вкладка в фоне. */

type App = { slug: string; name: string; href: string; icon: string };
type Flyer = {
  app: App; img: HTMLImageElement; x: number; y: number; z: number; spin: number; rot: number; born: number;
  /** где нарисована в последнем кадре — для наведения */
  sx?: number; sy?: number; ss?: number;
};

const html = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || html.dataset.motion === 'reduce';

// Глубина туннеля: кольца от Z_NEAR (уже за краем экрана) до Z_FAR (маленькое кольцо в центре)
const RINGS = 26;
const Z_NEAR = 0.22;
const Z_FAR = 7.2;
const DZ = (Z_FAR - Z_NEAR) / RINGS;
const SPEED = 0.34; // единиц глубины в секунду
const FLYERS = 5; // иконок в полёте одновременно

export function initHero() {
  const found = document.querySelector<HTMLElement>('[data-hero-stage]');
  if (!found) return;
  const stage: HTMLElement = found;
  const hero = stage.closest<HTMLElement>('section')!;
  const mark = stage.querySelector<HTMLElement>('[data-hero-mark]');
  const canvas = stage.querySelector<HTMLCanvasElement>('[data-hero-canvas]');
  const tip = stage.querySelector<HTMLElement>('[data-hero-tip]');

  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const skip =
    reduced || !html.classList.contains('rv') || nav?.type === 'back_forward' || scrollY > stage.offsetHeight * 0.5;

  // Надпись и текст
  if (mark) {
    if (skip) mark.classList.add('instant');
    // два кадра: сначала браузер рисует скрытое состояние, потом запускаем переходы
    requestAnimationFrame(() => requestAnimationFrame(() => mark.classList.add('go')));
  }
  hero.dataset.introDelay = skip ? '0.1' : '1.05';
  // Возврат со страницы изделия с переходом — без вступления
  addEventListener('pagereveal', (e: Event) => {
    if ((e as Event & { viewTransition?: unknown }).viewTransition) mark?.classList.add('go', 'instant');
  });

  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let apps: App[] = [];
  try {
    apps = JSON.parse(canvas.dataset.apps || '[]');
  } catch {}
  const images = new Map<string, HTMLImageElement>();
  for (const a of apps) {
    const img = new Image();
    img.decoding = 'async';
    img.src = a.icon;
    images.set(a.slug, img);
  }

  // ── Цвета из темы ──
  let col = palette();
  const refresh = () => {
    col = palette();
    if (!running) draw(0);
  };
  new MutationObserver(refresh).observe(html, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', refresh);

  // ── Размер ──
  let W = 0;
  let H = 0;
  let dpr = 1;
  const resize = () => {
    const r = stage.getBoundingClientRect();
    dpr = Math.min(devicePixelRatio || 1, 1.75);
    W = r.width;
    H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (!running) draw(0);
  };
  new ResizeObserver(resize).observe(stage);

  // ── Указатель: сдвиг центра туннеля и наведение на иконки ──
  const ptr = { x: 0, y: 0, tx: 0, ty: 0, px: -1, py: -1 };
  let hovered: Flyer | null = null;
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    ptr.px = e.clientX - r.left;
    ptr.py = e.clientY - r.top;
    ptr.tx = (ptr.px / r.width - 0.5) * 2;
    ptr.ty = (ptr.py / r.height - 0.5) * 2;
  });
  stage.addEventListener('pointerleave', () => {
    ptr.tx = ptr.ty = 0;
    ptr.px = ptr.py = -1;
    setHover(null);
  });
  stage.addEventListener('click', (e) => {
    if (!hovered || (e.target as HTMLElement).closest('a, button')) return;
    location.href = hovered.app.href;
  });
  function setHover(f: Flyer | null, over?: Element | null) {
    if (f && over?.closest('a, button, h1, p')) f = null; // над текстом и кнопками иконки не ловим
    hovered = f;
    stage.classList.toggle('hero-pick', !!f);
    if (!tip) return;
    if (f) {
      tip.textContent = f.app.name;
      tip.style.translate = `${ptr.px + 14}px ${ptr.py + 16}px`;
      tip.classList.add('on');
    } else tip.classList.remove('on');
  }

  // ── Иконки в полёте ──
  const flyers: Flyer[] = [];
  let next = 0;
  let order = shuffle(apps.map((_, i) => i));
  function spawn(z: number, t: number) {
    if (!apps.length) return;
    if (next >= order.length) {
      order = shuffle(order);
      next = 0;
    }
    const app = apps[order[next++]];
    // по бокам: сверху и снизу стоит текст
    const side = Math.random() < 0.5 ? 0 : Math.PI;
    const a = side + (Math.random() - 0.5) * 1.3;
    const rad = 0.75 + Math.random() * 0.3;
    flyers.push({
      app,
      img: images.get(app.slug)!,
      x: Math.cos(a) * rad,
      y: Math.sin(a) * rad,
      z,
      spin: (Math.random() - 0.5) * 0.5,
      rot: (Math.random() - 0.5) * 0.6,
      born: t,
    });
  }

  // ── Кадр ──
  let phase = 0; // сдвиг колец по глубине
  let clock = 0; // секунды анимации; на паузе не идут
  let last = 0;
  let running = false;
  let raf = 0;
  let spawnAt = 0;

  function project(z: number) {
    const f = Math.min(W, H) * 0.5;
    const cx = W / 2 + ptr.x * W * 0.06 * (1 / z - 1 / Z_FAR) * 0.9;
    const cy = H / 2 + ptr.y * H * 0.06 * (1 / z - 1 / Z_FAR) * 0.9;
    return { f, cx, cy };
  }

  function draw(t: number) {
    const intro = skip ? 1 : clamp((t - 0.55) / 1.4); // кольца проявляются вслед за надписью
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx!.clearRect(0, 0, W, H);
    if (!W || !H) return;

    type Item = { z: number; ring?: number; fl?: Flyer };
    const items: Item[] = [];
    for (let i = 0; i < RINGS; i++) {
      const z = Z_NEAR + ((((i * DZ - phase) % (Z_FAR - Z_NEAR)) + (Z_FAR - Z_NEAR)) % (Z_FAR - Z_NEAR));
      items.push({ z, ring: i });
    }
    for (const fl of flyers) items.push({ z: fl.z, fl });
    items.sort((a, b) => b.z - a.z);

    for (const it of items) {
      if (it.fl) drawFlyer(it.fl, t, intro);
      else drawRing(it.z, intro);
    }
  }

  function drawRing(z: number, intro: number) {
    const { f, cx, cy } = project(z);
    const r = (f / z) * 0.92;
    const w = Math.max(1, (f / z) * 0.05);
    // дальние кольца тают, ближние — чуть прозрачнее, чтобы не спорить с текстом
    const far = clamp((Z_FAR - z) / 1.6);
    const near = 0.55 + 0.45 * clamp((z - Z_NEAR) / 0.6);
    const a = far * near * intro;
    if (a <= 0.01) return;
    const c = ctx!;
    c.globalAlpha = a;
    c.lineWidth = w * 1.15;
    c.strokeStyle = col.shade;
    ring(cx + w * 0.22, cy + w * 0.42, r);
    c.lineWidth = w;
    c.strokeStyle = col.face;
    ring(cx, cy, r);
    c.lineWidth = Math.max(0.75, w * 0.32);
    c.strokeStyle = col.light;
    ring(cx - w * 0.14, cy - w * 0.26, r - w * 0.12);
    c.lineWidth = 1;
    c.strokeStyle = col.edge;
    ring(cx, cy, r - w / 2);
    c.globalAlpha = 1;
  }
  function ring(x: number, y: number, r: number) {
    if (r <= 0) return;
    ctx!.beginPath();
    ctx!.arc(x, y, r, 0, Math.PI * 2);
    ctx!.stroke();
  }

  function drawFlyer(fl: Flyer, t: number, intro: number) {
    fl.ss = 0;
    if (!fl.img.complete || !fl.img.naturalWidth) return;
    const { cx, cy } = project(fl.z);
    const s = Math.min(170, (Math.min(W, H) * (W < 700 ? 0.2 : 0.16)) / fl.z);
    const x = cx + ((fl.x * W * 0.5) / fl.z) * 0.8;
    const y = cy + ((fl.y * H * 0.5) / fl.z) * 0.8;
    // за текстом иконка почти прозрачная — как будто уходит под подложку
    const dx = (x - W / 2) / (W * (W < 700 ? 0.5 : 0.34));
    const dy = (y - H / 2) / (H * 0.36);
    const behind = 0.18 + 0.82 * clamp((Math.hypot(dx, dy) - 0.75) / 0.35);
    const a = clamp((Z_FAR - fl.z) / 1.8) * clamp((t - fl.born) / 0.8) * intro * behind;
    if (a <= 0.01) return;
    fl.sx = x;
    fl.sy = y;
    fl.ss = a > 0.5 ? s : 0; // полупрозрачные (за текстом, вдали) не ловятся указателем
    const c = ctx!;
    c.save();
    c.globalAlpha = a;
    c.translate(x, y);
    c.rotate(fl.rot);
    if (fl === hovered) c.scale(1.08, 1.08);
    c.shadowColor = col.drop;
    c.shadowBlur = s * 0.22;
    c.shadowOffsetY = s * 0.1;
    c.drawImage(fl.img, -s / 2, -s / 2, s, s);
    c.restore();
  }

  function hit() {
    if (ptr.px < 0) return null;
    // ближние сверху: ищем с конца (меньшая глубина)
    const byNear = [...flyers].sort((a, b) => a.z - b.z);
    for (const f of byNear) {
      if (f.sx === undefined || !f.ss) continue;
      const half = f.ss! * 0.4; // сама иконка — ~80 % картинки
      if (Math.abs(ptr.px - f.sx) < half && Math.abs(ptr.py - f.sy!) < half) return f;
    }
    return null;
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const t = (clock += dt);

    // разгон при загрузке: кольца «влетают» и плавно тормозят
    const boost = skip ? 0 : 5 * Math.exp(-t * 2.2);
    phase += dt * (SPEED + boost);
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 3);
    ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 3);

    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i];
      if (f !== hovered) {
        f.z -= dt * SPEED * 1.25;
        f.rot += dt * f.spin * 0.3;
      }
      if (f.z < 0.55) flyers.splice(i, 1);
    }
    if (t > (skip ? 0 : 1.6) && t >= spawnAt && flyers.length < FLYERS) {
      spawn(Z_FAR - 0.2, t);
      spawnAt = t + 2.6 + Math.random() * 1.4;
    }

    draw(t);
    const h = hit();
    if (h !== hovered) {
      const r = stage.getBoundingClientRect();
      setHover(h, h && document.elementFromPoint(ptr.px + r.left, ptr.py + r.top));
    }
    else if (h && tip) tip.style.translate = `${ptr.px + 14}px ${ptr.py + 16}px`;
  }

  function play() {
    if (running || reduced) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  resize();
  if (skip) {
    // сразу заполнить туннель иконками
    for (let i = 0; i < 3; i++) spawn(1.6 + i * 1.8, -1);
  } else {
    for (let i = 0; i < 2; i++) spawn(3.2 + i * 2.2, 1.7);
  }
  if (reduced) {
    draw(10);
    return;
  }
  let visible = true;
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    visible && !document.hidden ? play() : stop();
  }).observe(stage);
  document.addEventListener('visibilitychange', () => (visible && !document.hidden ? play() : stop()));
  play();
}

function palette() {
  const s = getComputedStyle(document.documentElement);
  const bg = rgb(s.getPropertyValue('--bg'));
  const tx = rgb(s.getPropertyValue('--text'));
  const dark = lum(bg) < 0.5;
  const mix = (k: number) => bg.map((v, i) => Math.round(v + (tx[i] - v) * k));
  return {
    face: `rgb(${mix(dark ? 0.05 : 0.015).join(',')})`,
    shade: dark ? 'rgba(0,0,0,0.55)' : `rgba(${tx.join(',')},0.09)`,
    light: dark ? `rgba(${tx.join(',')},0.09)` : 'rgba(255,255,255,0.85)',
    edge: `rgba(${tx.join(',')},${dark ? 0.07 : 0.06})`,
    drop: dark ? 'rgba(0,0,0,0.5)' : 'rgba(20,24,30,0.22)',
  };
}
function rgb(v: string): number[] {
  const m = v.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lum([r, g, b]: number[]) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
function clamp(v: number, a = 0, b = 1) {
  return Math.min(b, Math.max(a, v));
}
function shuffle<T>(a: T[]) {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

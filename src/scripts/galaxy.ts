/* ── «Галактика» первого экрана — как на getartcraft.com ──
   Иконки изделий едут по спиральным рукавам из центра к краям экрана; у центра они маленькие и размытые,
   к краю растут и становятся резкими. Под ними — тонкие линии рукавов, по которым бегут цветные «кометы»,
   засечки и пунктирный круг. Всё медленно вращается. Иконка под указателем останавливается (вместе с ней
   плавно тормозит вся спираль), чуть увеличивается, под ней — плашка с названием; щелчок — страница изделия.
   Рядом с текстом иконки уменьшаются и тают. При загрузке иконки проявляются волной от центра.
   Числа — те же, что у референса (тюнеры galaxyLayout / Motion / Pointer / Look и apps-* в его коде). */
import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  Group,
  BufferGeometry,
  Float32BufferAttribute,
  PlaneGeometry,
  Mesh,
  LineSegments,
  LineBasicMaterial,
  ShaderMaterial,
  TextureLoader,
  Texture,
  Vector2,
  Vector3,
  Color,
  GLSL3,
  DoubleSide,
  MathUtils,
} from 'three';
import type { IntroClock } from './hero';

export type GalaxyApp = { slug: string; name: string; href: string; icon: string };

// ── Настройки (значения по умолчанию у референса; для иконок — его варианты apps-*) ──
const LAYOUT = { arms: 6, turns: 1.05, rMaxFrac: 0.7, birthFrac: 0.08, cardN: 40, tunedMpx: 1.3, cardHFrac: 0.15, armJitter: 0.76, ticksPerArm: 16, circFrac: 0.56 };
const MOBILE = { mobMpx: 0.6, mobArms: 3, mobTurns: 0.7, mobCardN: 40, mobRMax: 0.8, mobCardH: 0.095, mobBirth: 0.08, mobDensityX: 1 };
const MOTION = { idleSpeed: 0.57, scrub: 0.2, spinDeg: -50, wobbleAmp: 8, wobbleFreq: 0.25, introDur: 4, rollChunk: 0.12, burstX: 3, burstDur: 2.5, waveBand: 220, waveAber: 0.2, waveLag: 0.4 };
const POINTER = { fieldPx: 320, tugPx: 8, mouseWarp: 40, flareAdd: 0.032, flareDecay: 3, holdTau: 0.15, restTau: 1, holdWobble: 1.2, targetTau: 0.25, boostScale: 1.2 };
const LOOK = { density: 0.7, innerCap: 0.5, blurMax: 0.05, blurEnd: 0.14, fadeBand: 0.15, aberration: 0.002, curvePx: 14, lineAlpha: 0.15, tickAlpha: 0.3, lineW: 2, pulseAlpha: 0.72, pulseSpeed: 0.19, pulseWidth: 0.05, pulseW: 3.5, pulseCount: 3, pulseHue: 0.4, pulseDark: 0.62 };
const ICON = { shadowAlpha: 0.5, shadowSpread: 0.22, shadowDrop: 0.09, shadowTone: 0.55, tileRadius: 0.19, keepPad: 8, keepBand: 40, keepBandMob: 12, keepScale: 0.7, labelGap: 12 };
// Иконки нарисованы с полями, как у macOS: сама плитка — 80 % картинки (32…288 из 320)
const TILE = 0.8;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const frac = (v: number) => ((v % 1) + 1) % 1;
const easeOut = (v: number) => 1 - Math.pow(1 - v, 3);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const TAPS = /* glsl */ `
  const vec2 TAPS[12] = vec2[12](
    vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457),
    vec2(-0.203, 0.621), vec2(0.962, -0.195), vec2(0.473, -0.480),
    vec2(0.519, 0.767), vec2(0.185, -0.893), vec2(0.507, 0.064),
    vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598)
  );
`;
// Плитка чуть выгнута к зрителю, под указателем — выпуклость
const CARD_VERT = /* glsl */ `
  uniform float uCurve;
  uniform float uWarp;
  uniform vec2 uMouse;
  uniform vec2 uSize;
  out vec2 vUv;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    float d2 = dot(position.xy, position.xy);
    world.z += uCurve * (0.25 - d2) * 2.0;
    vec2 dpx = (position.xy - uMouse) * uSize;
    float rr = max(uSize.x, uSize.y) * 0.6;
    world.z += uWarp * exp(-dot(dpx, dpx) / (rr * rr));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
// Иконка: размытие (у центра) или лёгкая хроматическая аберрация, плюс тень цвета самой иконки
const ICON_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uBlur;
  uniform float uTexA;
  uniform float uAlpha;
  uniform float uAber;
  uniform float uQuad;
  uniform float uShadowA;
  uniform float uShadowSpread;
  uniform float uShadowDrop;
  uniform float uShadowTone;
  uniform float uTileRadius;
  uniform float uTile;
  in vec2 vUv;
  out vec4 outColor;
  ${TAPS}
  float inside(vec2 uv) {
    vec2 s = step(vec2(0.0), uv) * step(uv, vec2(1.0));
    return s.x * s.y;
  }
  // координата плитки → координата картинки с полями
  vec4 tex(vec2 uv, float lod) {
    return textureLod(uMap, (uv - 0.5) * uTile + 0.5, lod) * inside(uv);
  }
  void main() {
    vec2 uv = (vUv - 0.5) * uQuad + 0.5;
    vec4 col;
    if (uBlur > 0.0008) {
      float a = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.545) * 6.2832;
      mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
      float lod = max(0.0, log2(uBlur * 256.0) - 1.0);
      col = tex(uv, lod);
      for (int i = 0; i < 12; i++) col += tex(uv + rot * TAPS[i] * uBlur, lod);
      col /= 13.0;
    } else {
      vec2 d = uv - 0.5;
      vec2 shift = d * dot(d, d) * 4.0 * uAber;
      vec4 r = tex(uv + shift, 0.0);
      vec4 g = tex(uv, 0.0);
      vec4 b = tex(uv - shift, 0.0);
      col = vec4(r.r, g.g, b.b, (r.a + g.a + b.a) / 3.0);
    }
    vec2 p = abs(uv - vec2(0.5, 0.5 - uShadowDrop)) - (0.5 - uTileRadius);
    float dEdge = length(max(p, vec2(0.0))) + min(max(p.x, p.y), 0.0) - uTileRadius;
    float shadow = uShadowA * (1.0 - smoothstep(-uShadowSpread, uShadowSpread, dEdge));
    vec4 avg = textureLod(uMap, vec2(0.5), 8.0);
    vec3 tint = avg.rgb / max(avg.a, 0.001) * uShadowTone;
    outColor = (col + vec4(tint, 1.0) * shadow * (1.0 - col.a)) * uAlpha * uTexA;
  }
`;
// Рукав спирали: тонкая лента, по которой наружу бегут «кометы»
const ARM_VERT = /* glsl */ `
  attribute vec2 aN;
  attribute float aSide;
  attribute float aT;
  attribute float aArm;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uWidth;
  uniform float uCount;
  uniform float uBaseW;
  uniform float uPulseW;
  uniform float uWaveR;
  uniform float uWaveBand;
  varying float vG;
  varying float vSide;
  varying float vArm;
  void main() {
    float d = fract(aT * uCount - uTime * uSpeed + aArm * 0.618);
    float s = d - 0.5;
    float sig = uWidth * (s < 0.0 ? 1.7 : 0.55);
    float g = exp(-0.5 * (s / sig) * (s / sig));
    g *= smoothstep(0.04, 0.14, aT);
    g *= clamp((uWaveR - length(position.xy)) / uWaveBand, 0.0, 1.0);
    vG = g;
    vSide = aSide;
    vArm = aArm;
    float w = uBaseW + uPulseW * g;
    vec3 p = position;
    p.xy += aN * aSide * w * 0.5;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const ARM_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform float uAlpha;
  uniform vec3 uPulseColor;
  uniform float uPulseAlpha;
  uniform float uHue;
  varying float vG;
  varying float vSide;
  varying float vArm;
  vec3 hueRotate(vec3 color, float a) {
    const mat3 toYIQ = mat3(0.299, 0.587, 0.114, 0.596, -0.274, -0.322, 0.211, -0.523, 0.312);
    const mat3 toRGB = mat3(1.0, 0.956, 0.621, 1.0, -0.272, -0.647, 1.0, -1.106, 1.703);
    vec3 yiq = color * toYIQ;
    float h = atan(yiq.z, yiq.y) + a;
    float c = length(yiq.yz);
    return clamp(vec3(yiq.x, c * cos(h), c * sin(h)) * toRGB, 0.0, 1.0);
  }
  void main() {
    float edge = 1.0 - smoothstep(0.45, 1.0, abs(vSide));
    float g = clamp(vG, 0.0, 1.0);
    vec3 pulseCol = hueRotate(uPulseColor, vArm * uHue * 6.28318);
    vec3 col = mix(uColor, pulseCol, g);
    gl_FragColor = vec4(col, (uAlpha + uPulseAlpha * vG) * edge);
  }
`;

type Layout = ReturnType<typeof layout>;

function layout(W: number, H: number, keepW: number, keepH: number) {
  const mpx = (W * H) / 1e6;
  const mobile = mpx < MOBILE.mobMpx;
  const arms = mobile ? MOBILE.mobArms : LAYOUT.arms;
  const cardN = mobile ? Math.max(4, MOBILE.mobCardN) : Math.max(6, Math.min(LAYOUT.cardN, Math.round((LAYOUT.cardN * mpx) / LAYOUT.tunedMpx)));
  const halfDiag = Math.hypot(W, H) / 2;
  const rMax = (mobile ? MOBILE.mobRMax : LAYOUT.rMaxFrac) * halfDiag;
  const thetaMax = (mobile ? MOBILE.mobTurns : LAYOUT.turns) * Math.PI * 2;
  const b = rMax / thetaMax;
  const cardHCap = Math.min(340, Math.max(70, H * (mobile ? MOBILE.mobCardH : LAYOUT.cardHFrac)));
  const slotsPerArm = Math.max(1, Math.ceil(cardN / arms));
  const thetaBirth = (mobile ? MOBILE.mobBirth : LAYOUT.birthFrac) * thetaMax;
  const thetaExit = (halfDiag + 1.5 * cardHCap) / b;

  // ленты рукавов
  const armGeoms: BufferGeometry[] = [];
  for (let e = 0; e < arms; e++) {
    const off = (e * Math.PI * 2) / arms;
    const pos: number[] = [], nrm: number[] = [], side: number[] = [], at: number[] = [], arm: number[] = [], idx: number[] = [];
    for (let n = 0; n <= 200; n++) {
      const th = 0.3 * thetaBirth + (n / 200) * (thetaExit - 0.3 * thetaBirth);
      const r = b * th;
      const a = th + off;
      const px = r * Math.cos(a), py = r * Math.sin(a);
      const tx = b * Math.cos(a) - r * Math.sin(a), ty = b * Math.sin(a) + r * Math.cos(a);
      const tl = Math.hypot(tx, ty) || 1;
      for (const s of [-1, 1]) {
        pos.push(px, py, -2);
        nrm.push(-ty / tl, tx / tl);
        side.push(s);
        at.push(n / 200);
        arm.push(e);
      }
      if (n < 200) {
        const k = 2 * n;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('aN', new Float32BufferAttribute(nrm, 2));
    g.setAttribute('aSide', new Float32BufferAttribute(side, 1));
    g.setAttribute('aT', new Float32BufferAttribute(at, 1));
    g.setAttribute('aArm', new Float32BufferAttribute(arm, 1));
    g.setIndex(idx);
    armGeoms.push(g);
  }
  // засечки на внешней половине рукавов
  const ticks: number[] = [];
  for (let e = 0; e < arms; e++) {
    const off = (e * Math.PI * 2) / arms;
    for (let k = 0; k < LAYOUT.ticksPerArm; k++) {
      const th = thetaMax * (0.45 + (0.55 * (k + 0.5)) / LAYOUT.ticksPerArm);
      const r = b * th, a = th + off, c = Math.cos(a), s = Math.sin(a);
      ticks.push((r - 6) * c, (r - 6) * s, -2, (r + 6) * c, (r + 6) * s, -2);
    }
  }
  const tickGeom = new BufferGeometry();
  tickGeom.setAttribute('position', new Float32BufferAttribute(ticks, 3));
  // пунктирный круг
  const circ: number[] = [];
  const C = LAYOUT.circFrac * rMax;
  const T = Math.max(8, Math.round((Math.PI * C) / 14));
  for (let e = 0; e < T; e++) {
    const a = (e / T) * Math.PI * 2, a2 = a + Math.PI / T;
    circ.push(C * Math.cos(a), C * Math.sin(a), -2, C * Math.cos(a2), C * Math.sin(a2), -2);
  }
  const circGeom = new BufferGeometry();
  circGeom.setAttribute('position', new Float32BufferAttribute(circ, 3));

  return { mobile, arms, cardN, b, cardHCap, slotsPerArm, thetaBirth, thetaExit, keepW, keepH, armGeoms, tickGeom, circGeom };
}

/** Цвет фона как есть (sRGB 0…1) — им подмешивается цвет «комет», как у референса. */
function rawRgb(v: string) {
  const m = v.trim().match(/^#([0-9a-f]{6})$/i);
  const n = m ? parseInt(m[1], 16) : 0x888888;
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
function hexVec(v: string) {
  const c = new Color();
  try {
    c.set(v.trim() || '#888888');
  } catch {
    c.set('#888888');
  }
  return c;
}

export function startGalaxy(opts: {
  stage: HTMLElement;
  host: HTMLElement;
  keep: HTMLElement | null;
  label: HTMLElement | null;
  apps: GalaxyApp[];
  clock: IntroClock;
}) {
  const { stage, host, keep, label, apps, clock } = opts;
  if (!apps.length) return;

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return;
  }
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  host.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 1, 5000);
  const group = new Group();
  scene.add(group);

  // ── Текстуры иконок ──
  const loaded = new Uint8Array(apps.length);
  const textures: Texture[] = apps.map((a, i) => {
    const t = new TextureLoader().load(a.icon, () => (loaded[i] = 1));
    t.premultiplyAlpha = true;
    return t;
  });
  const X = apps.length;

  // ── Цвета из темы (плавный переход при смене) ──
  const col = {
    init: false,
    bg: new Vector3(), line: new Color(), accent: new Color(), ink: new Color(), light: 0, pulse: new Color(),
    tBg: new Vector3(), tLine: new Color(), tAccent: new Color(), tInk: new Color(), tLight: 0,
  };
  const readTheme = () => {
    const s = getComputedStyle(document.documentElement);
    const bg = rawRgb(s.getPropertyValue('--bg'));
    col.tBg.copy(bg);
    col.tLine.copy(hexVec(s.getPropertyValue('--line-strong')));
    col.tAccent.copy(hexVec(s.getPropertyValue('--accent')));
    col.tInk.copy(hexVec(s.getPropertyValue('--text')));
    col.tLight = +(0.2126 * bg.x + 0.7152 * bg.y + 0.0722 * bg.z > 0.5);
    if (!col.init) {
      col.init = true;
      col.bg.copy(col.tBg); col.line.copy(col.tLine); col.accent.copy(col.tAccent); col.ink.copy(col.tInk); col.light = col.tLight;
    }
  };
  readTheme();
  new MutationObserver(readTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', readTheme);

  // ── Материалы линий ──
  const tickMat = new LineBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  const circMat = new LineBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  const armMat = new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, side: DoubleSide,
    uniforms: {
      uTime: { value: 0 }, uColor: { value: new Color('#888888') }, uAlpha: { value: 0 },
      uPulseColor: { value: new Color('#2d81ff') }, uPulseAlpha: { value: 0 }, uSpeed: { value: 0.22 },
      uWidth: { value: 0.035 }, uCount: { value: 2 }, uHue: { value: 0.35 }, uBaseW: { value: 1.2 },
      uPulseW: { value: 3.5 }, uWaveR: { value: 1e6 }, uWaveBand: { value: 220 },
    },
    vertexShader: ARM_VERT,
    fragmentShader: ARM_FRAG,
  });

  // ── Раскладка (пересчёт при изменении размера) ──
  let W = 0, H = 0;
  let L: Layout | null = null;
  let lineObjs: (Mesh | LineSegments)[] = [];
  const plane = new PlaneGeometry(1, 1, 12, 12);

  type Card = { clip: number; arm: number; slot: number; mesh: Mesh; mat: ShaderMaterial };
  let cards: Card[] = [];
  let K: number[] = []; // порядок обхода
  let V: Int32Array = new Int32Array(0);
  // состояние карточек
  let Z = new Float32Array(0), ee = new Float32Array(0), et = new Float32Array(0), ea = new Float32Array(0), er = new Float32Array(0),
    el = new Float32Array(0), eo = new Float32Array(0), es = new Float32Array(0), ed = new Float32Array(0), ef = new Float32Array(0);
  const eu = new Int32Array(X).fill(-1); // какая карточка показывает иконку
  const ep = new Float32Array(X).map((_, i) => i); // когда иконка показывалась (LRU)

  function makeMat(clip: number) {
    return new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: CARD_VERT,
      fragmentShader: ICON_FRAG,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uMap: { value: textures[clip] }, uBlur: { value: 0 }, uTexA: { value: 0 }, uAlpha: { value: 0 }, uAber: { value: 0 },
        uCurve: { value: 0 }, uSize: { value: new Vector2(160, 160) }, uMouse: { value: new Vector2() }, uWarp: { value: 0 },
        uQuad: { value: 1 }, uShadowA: { value: 0 }, uShadowSpread: { value: 0.2 }, uShadowDrop: { value: 0 },
        uShadowTone: { value: 1 }, uTileRadius: { value: 0.19 }, uTile: { value: TILE },
      },
    });
  }

  function rebuild() {
    const r = stage.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    const dist = H / 2 / Math.tan(MathUtils.degToRad(15));
    camera.aspect = W / H;
    camera.position.set(0, 0, dist);
    camera.near = Math.max(1, dist - 1200);
    camera.far = dist + 1200;
    camera.updateProjectionMatrix();

    const prev = L;
    L = layout(W, H, (keep?.offsetWidth ?? 0) / 2, (keep?.offsetHeight ?? 0) / 2);
    if (prev) {
      prev.armGeoms.forEach((g) => g.dispose());
      prev.tickGeom.dispose();
      prev.circGeom.dispose();
    }
    lineObjs.forEach((o) => group.remove(o));
    lineObjs = [...L.armGeoms.map((g) => new Mesh(g, armMat)), new LineSegments(L.circGeom, circMat), new LineSegments(L.tickGeom, tickMat)];
    lineObjs.forEach((o) => group.add(o));

    if (!prev || prev.cardN !== L.cardN || prev.arms !== L.arms) {
      cards.forEach((c) => {
        group.remove(c.mesh);
        c.mat.dispose();
      });
      const n = L.cardN;
      cards = Array.from({ length: n }, (_, t) => {
        const clip = t % X;
        const mat = makeMat(clip);
        const mesh = new Mesh(plane, mat);
        mesh.frustumCulled = false;
        group.add(mesh);
        return { clip, arm: t % L!.arms, slot: Math.floor(t / L!.arms), mesh, mat };
      });
      K = cards.map((_, t) => t).sort((a, b) => ((0.618034 * a) % 1) - ((0.618034 * b) % 1));
      V = new Int32Array(n);
      K.forEach((t, a) => (V[t] = a));
      Z = new Float32Array(2 * n); ee = new Float32Array(n); et = new Float32Array(n); ea = new Float32Array(n);
      er = new Float32Array(n); el = new Float32Array(n); eo = new Float32Array(n); es = new Float32Array(n).fill(1);
      ed = new Float32Array(n); ef = new Float32Array(n);
      eu.fill(-1);
    }
  }
  new ResizeObserver(() => rebuild()).observe(stage);
  rebuild();

  // ── Указатель ──
  const ptr = { x: 0, y: 0, active: false };
  const st = { time: 0, idleP: 0, spin: 0, lastP: 0, holdTarget: 0, holdRest: 0, fieldK: 1, targetI: -1, useCounter: 1e4 };
  let shownClip = -1;
  const setPtr = (e: PointerEvent) => {
    const r = stage.getBoundingClientRect();
    ptr.x = e.clientX - r.left - r.width / 2;
    ptr.y = -(e.clientY - r.top - r.height / 2);
  };
  stage.addEventListener('pointermove', (e) => {
    setPtr(e);
    ptr.active = true;
  });
  stage.addEventListener('pointerdown', setPtr);
  const leave = () => (ptr.active = false);
  stage.addEventListener('pointerleave', leave);
  stage.addEventListener('pointercancel', leave);
  stage.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a, button')) return;
    const app = apps[shownClip];
    if (app) location.href = app.href;
  });

  // ── Кадр ──
  let last = performance.now();
  let raf = 0;
  let running = false;

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!L) return;
    st.time += dt;
    const T = st.time;
    const ct = clock.t;

    const Wp = clamp01((ct - clock.cardsAt) / MOTION.introDur);
    const E = easeOut(Wp);
    const Fp = clamp01((ct - clock.cardsAt - MOTION.waveLag) / MOTION.introDur);
    const R = easeOut(Fp);
    const Np = clamp01((ct - clock.cardsAt) / MOTION.burstDur);
    const burst = 1 + (MOTION.burstX - 1) * (1 - easeOut(Np));
    st.idleP += (dt * MOTION.idleSpeed * burst) / 60;
    st.spin += ((dt * MathUtils.degToRad(MOTION.spinDeg)) / 60) * (1 - st.holdRest);
    const G = st.idleP + (scrollY * MOTION.scrub) / 1000;
    group.rotation.z = st.spin;
    const dP = G - st.lastP;
    st.lastP = G;
    const hasT = st.targetI >= 0;
    st.holdTarget += (+hasT - st.holdTarget) * (1 - Math.exp(-dt / POINTER.holdTau));
    st.holdRest += (+hasT - st.holdRest) * (1 - Math.exp(-dt / POINTER.restTau));
    st.fieldK += (+!hasT - st.fieldK) * (1 - Math.exp(-dt / 0.12));

    // цвета
    const ex = 1 - Math.exp(-dt / 0.13);
    col.bg.lerp(col.tBg, ex); col.line.lerp(col.tLine, ex); col.accent.lerp(col.tAccent, ex); col.ink.lerp(col.tInk, ex);
    col.light += (col.tLight - col.light) * ex;
    tickMat.color.copy(col.line); circMat.color.copy(col.line);
    armMat.uniforms.uColor.value.copy(col.line);
    col.pulse.setRGB(
      col.bg.x + (col.ink.r - col.bg.x) * LOOK.pulseDark,
      col.bg.y + (col.ink.g - col.bg.y) * LOOK.pulseDark,
      col.bg.z + (col.ink.b - col.bg.z) * LOOK.pulseDark,
    );
    armMat.uniforms.uPulseColor.value.copy(col.accent).lerp(col.pulse, col.light);
    armMat.uniforms.uHue.value = LOOK.pulseHue * (1 - col.light);

    const n = cards.length;
    const cs = Math.cos(st.spin), sn = Math.sin(st.spin);
    const roll = -MOTION.rollChunk * (1 - E);

    // положение на спирали
    for (let i = 0; i < n; i++) {
      const t = K[i];
      const a = cards[t];
      eo[t] -= dP * (t === st.targetI ? Math.max(st.holdTarget, st.holdRest) : st.holdRest);
      const o = Math.max(0, frac((a.slot + 0.5 + a.arm * LAYOUT.armJitter) / L.slotsPerArm + G + eo[t]) + roll);
      ee[t] = o;
      const th = L.thetaBirth + o * (L.thetaExit - L.thetaBirth);
      const r = L.b * th;
      const ang = th + (a.arm * Math.PI * 2) / L.arms;
      const c = Math.cos(ang), s = Math.sin(ang);
      const h = MOTION.wobbleAmp * (1 + (POINTER.holdWobble - 1) * st.holdRest) * (1 - er[t]);
      const p = Math.sin(T * MOTION.wobbleFreq * Math.PI * 2 + 2.399 * t);
      const f = Math.cos(T * MOTION.wobbleFreq * Math.PI * 1.4 + 1.713 * t);
      Z[2 * t] = r * c + h * (-(p * s) + 0.6 * f * c);
      Z[2 * t + 1] = r * s + h * (p * c + 0.6 * f * s);
      if (ptr.active && POINTER.tugPx > 0 && st.fieldK > 0.001) {
        const wx = cs * Z[2 * t] - sn * Z[2 * t + 1], wy = sn * Z[2 * t] + cs * Z[2 * t + 1];
        const lx = ptr.x - wx, ly = ptr.y - wy, d2 = lx * lx + ly * ly;
        const k = (POINTER.tugPx * Math.exp(-d2 / (POINTER.fieldPx * POINTER.fieldPx)) * st.fieldK * (1 - er[t])) / Math.max(1, Math.sqrt(d2));
        Z[2 * t] += (cs * lx + sn * ly) * k;
        Z[2 * t + 1] += (-sn * lx + cs * ly) * k;
      }
    }

    // какие карточки на экране показывают иконки: каждая иконка — не больше одного раза
    const bx = W / 2 + L.cardHCap, by = H / 2 + L.cardHCap;
    for (let a = 0; a < n; a++) {
      const wx = cs * Z[2 * a] - sn * Z[2 * a + 1], wy = sn * Z[2 * a] + cs * Z[2 * a + 1];
      const vis = es[a] > 0 && Math.abs(wx) < bx && Math.abs(wy) < by;
      const owns = eu[cards[a].clip] === a;
      if (owns && !vis) {
        eu[cards[a].clip] = -1;
        ed[a] = 0;
      } else if (!owns && vis) {
        let pick = -1;
        for (let c = 0; c < X; c++) if (eu[c] < 0 && (pick < 0 || ep[c] < ep[pick])) pick = c;
        if (pick >= 0) {
          eu[pick] = a;
          cards[a].clip = pick;
          ep[pick] = ++st.useCounter;
          cards[a].mat.uniforms.uMap.value = textures[pick];
        }
      }
    }

    // иконка под указателем
    let target = -1, best = -1;
    if (ptr.active) {
      const prevT = st.targetI;
      const pad = POINTER.tugPx + 8;
      let keepPrev = false;
      if (prevT >= 0 && et[prevT] >= 8) {
        const wx = cs * Z[2 * prevT] - sn * Z[2 * prevT + 1], wy = sn * Z[2 * prevT] + cs * Z[2 * prevT + 1];
        const dx = Math.abs(ptr.x - wx), dy = Math.abs(ptr.y - wy), u = et[prevT];
        keepPrev = dx <= u / 2 + pad && dy <= u / 2 + pad;
      }
      if (keepPrev) target = prevT;
      else {
        for (let i = 0; i < n; i++) {
          const a = K[i];
          if (a === prevT) continue;
          const o = ee[a];
          if (o < 0.04 || o <= best || es[a] * ed[a] < 0.5) continue;
          const u = et[a];
          if (u < 8) continue;
          const wx = cs * Z[2 * a] - sn * Z[2 * a + 1], wy = sn * Z[2 * a] + cs * Z[2 * a + 1];
          if (Math.abs(ptr.x - wx) <= u / 2 && Math.abs(ptr.y - wy) <= u / 2) {
            best = o;
            target = a;
          }
        }
      }
    }
    st.targetI = target;

    // размеры, прозрачность, размытие
    const quad = 1 + 2 * (ICON.shadowSpread + ICON.shadowDrop);
    for (let e = 0; e < n; e++) {
      const card = cards[e];
      const s = ee[e], u = Z[2 * e], c = Z[2 * e + 1];
      const h = (er[e] += (+(e === st.targetI) - er[e]) * (1 - Math.exp(-dt / POINTER.targetTau)));
      const p = (el[e] += (+(e === st.targetI) - el[e]) * (1 - Math.exp(-dt / 0.12)));
      let near = Infinity, clear = Infinity;
      for (let i = 0; i < n; i++) {
        const a = K[i];
        if (a === e) continue;
        const l = Math.max(Math.abs(Z[2 * a] - u), Math.abs(Z[2 * a + 1] - c));
        if (a === st.targetI && er[a] > 0.3) {
          const q = 0.98 * Math.max(0, 2 * l - et[a]);
          if (q < clear) clear = q;
        } else if (l < near) near = l;
      }
      const want = Math.min(L.cardHCap * (LOOK.innerCap + (1 - LOOK.innerCap) * s), LOOK.density * (L.mobile ? MOBILE.mobDensityX : 1) * near, clear);
      if (h > 0.3) et[e] += (want - et[e]) * (1 - Math.exp(-6 * dt));
      else et[e] = want < et[e] ? want : et[e] + (want - et[e]) * (1 - Math.exp(-3 * dt));
      const v = Math.max(0.001, et[e]) * (1 + (POINTER.boostScale - 1) * h);
      const M = cs * u - sn * c, A = sn * u + cs * c;

      // рядом с текстом — меньше и прозрачнее
      const kx = Math.abs(M) - L.keepW - ICON.keepPad - v / 2;
      const ky = Math.abs(A) - L.keepH - ICON.keepPad - v / 2;
      const sd = Math.hypot(Math.max(kx, 0), Math.max(ky, 0)) + Math.min(Math.max(kx, ky), 0);
      let C = smooth(0, L.mobile ? ICON.keepBandMob : ICON.keepBand, sd);
      es[e] = C;
      ed[e] += (+(eu[card.clip] === e) - ed[e]) * (1 - Math.exp(-dt / 0.25));
      C *= ed[e];

      let field = 0;
      if (ptr.active && st.fieldK > 0.001) {
        const dx = ptr.x - M, dy = ptr.y - A;
        field = Math.exp(-(dx * dx + dy * dy) / (POINTER.fieldPx * POINTER.fieldPx)) * st.fieldK;
      }
      ea[e] = Math.max(ea[e] * Math.exp(-POINTER.flareDecay * dt), POINTER.flareAdd * field);

      card.mesh.position.set(u, c, 0);
      card.mesh.rotation.set(0, 0, -st.spin);
      const ks = ICON.keepScale + (1 - ICON.keepScale) * C;
      card.mesh.scale.set(v * quad * ks, v * quad * ks, 1);
      card.mesh.renderOrder = 10 + Math.round(100 * s) + Math.round(500 * h);

      const fade = clamp01(s / LOOK.fadeBand);
      let wave = 1, waveBand = 0;
      if (Wp < 1 || (Fp > 0 && Fp < 1)) {
        const rr = L.b * (L.thetaBirth + s * (L.thetaExit - L.thetaBirth));
        if (Wp < 1) wave = clamp01((E * L.b * L.thetaExit - rr) / MOTION.waveBand);
        if (Fp > 0 && Fp < 1) {
          const q = (rr - R * L.b * L.thetaExit) / MOTION.waveBand;
          waveBand = Math.exp(-q * q);
        }
      }
      ef[e] += (loaded[card.clip] - ef[e]) * (1 - Math.exp(-3 * dt));
      const Q = ef[e];
      const U = card.mat.uniforms;
      U.uBlur.value = Math.max(LOOK.blurMax * (1 - smooth(0, LOOK.blurEnd, s)) * (1 - p), (1 - Q) * LOOK.blurMax, (1 - wave) * LOOK.blurMax, (1 - C) * LOOK.blurMax);
      U.uTexA.value = Q;
      U.uAber.value = (LOOK.aberration + ea[e] + MOTION.waveAber * waveBand) * (1 - p);
      U.uCurve.value = LOOK.curvePx * (1 - p);
      U.uMouse.value.set((ptr.x - M) / Math.max(1, v), (ptr.y - A) / Math.max(1, v));
      U.uWarp.value = POINTER.mouseWarp * field * (1 - p);
      U.uSize.value.set(v, v);
      U.uAlpha.value = fade * wave * C;
      U.uQuad.value = quad;
      U.uShadowA.value = ICON.shadowAlpha;
      U.uShadowSpread.value = ICON.shadowSpread;
      U.uShadowDrop.value = ICON.shadowDrop;
      U.uShadowTone.value = 1 + (ICON.shadowTone - 1) * col.light;
      U.uTileRadius.value = ICON.tileRadius;
    }

    // плашка с названием под иконкой
    const tI = st.targetI;
    const clip = tI >= 0 ? cards[tI].clip : -1;
    if (clip !== shownClip) {
      shownClip = clip;
      stage.style.cursor = clip >= 0 ? 'pointer' : '';
      if (label) {
        label.style.opacity = clip >= 0 ? '1' : '0';
        if (clip >= 0) label.textContent = apps[clip].name;
      }
    }
    if (label && tI >= 0) {
      const x = cs * Z[2 * tI] - sn * Z[2 * tI + 1], y = sn * Z[2 * tI] + cs * Z[2 * tI + 1];
      const l = (et[tI] * POINTER.boostScale) / 2 + ICON.labelGap;
      label.style.transform = `translate(calc(-50% + ${x.toFixed(1)}px), ${(l - y).toFixed(1)}px)`;
    }

    // линии проявляются вслед за надписью
    const show = smooth(0, 1, clamp01((ct - clock.instrAt) / 1.2));
    circMat.opacity = LOOK.lineAlpha * show;
    tickMat.opacity = LOOK.tickAlpha * show;
    const au = armMat.uniforms;
    au.uTime.value = st.time;
    au.uAlpha.value = LOOK.lineAlpha * show;
    au.uPulseAlpha.value = LOOK.pulseAlpha * show;
    au.uSpeed.value = LOOK.pulseSpeed;
    au.uWidth.value = LOOK.pulseWidth;
    au.uCount.value = LOOK.pulseCount;
    au.uBaseW.value = LOOK.lineW;
    au.uPulseW.value = LOOK.pulseW;
    au.uWaveR.value = E * L.b * L.thetaExit;
    au.uWaveBand.value = MOTION.waveBand;

    renderer.render(scene, camera);
  }

  function play() {
    if (running) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }
  let onScreen = true;
  const sync = () => (onScreen && !document.hidden ? play() : stop());
  new IntersectionObserver(
    ([e]) => {
      onScreen = e.isIntersecting;
      sync();
    },
    { rootMargin: '600px 0px' },
  ).observe(stage);
  document.addEventListener('visibilitychange', sync);
  play();
}

// Auto Link - 3D car background for the login / sign-up page only (dashboards have a plain background).
// It reuses the same car, lights and reflections as the home page (car3d.js) and plays one calm loop:
// the parts float apart, turn slowly, then join again.
// The canvas sits fixed behind the page and never catches clicks. It pauses while the tab is hidden,
// draws one still frame for reduced motion, and shows a still picture when WebGL is missing.
import { createCarScene } from './car3d.js'; // the same car as the home page

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; // user asked for less movement
const isPhone = () => window.matchMedia('(max-width: 720px)').matches; // small screen = lighter work

// ---------- Layer behind the page ----------
const layer = document.createElement('div'); // fixed full-screen box
layer.className = 'app3d';
layer.setAttribute('aria-hidden', 'true'); // decoration only
const canvas = document.createElement('canvas'); // WebGL draws here
layer.append(canvas);
document.body.prepend(layer);
document.body.classList.add('has-3d'); // see-through card (app3d.css)

let api = null; // the 3D scene, or null without WebGL
try { api = createCarScene(canvas, { maxPixelRatio: isPhone() ? 1 : 1.5 }); } catch (err) { api = null; }

if (!api) {
  // No WebGL: a still car picture made of fixed SVG markup (no user text)
  canvas.remove();
  layer.classList.add('app3d-still');
  layer.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 800 300" aria-hidden="true"><path d="M760 230 H670 A60 60 0 0 0 550 230 H250 A60 60 0 0 0 130 230 H50 C40 205 46 182 76 172 L120 162 C176 152 226 148 268 142 C318 100 366 82 436 80 H500 C560 82 602 110 638 142 L716 154 C752 162 768 192 760 230 Z" fill="#2a3036" stroke="#4a525a" stroke-width="3"/><circle cx="190" cy="240" r="52" fill="#15181b" stroke="#4a525a" stroke-width="3"/><circle cx="610" cy="240" r="52" fill="#15181b" stroke="#4a525a" stroke-width="3"/></svg>');
} else {
  start(api);
}

function start(api) {
  // Explode value (0 = car, 1 = apart) over time, repeating
  const ease = (k) => k * k * (3 - 2 * k);
  const LOOP = [[0, 0], [3, 0], [7, 1], [11, 1], [15, 0]]; // [seconds, value]
  function track(t) {
    t %= LOOP[LOOP.length - 1][0];
    for (let i = 1; i < LOOP.length; i++) {
      const [t1, v1] = LOOP[i], [t0, v0] = LOOP[i - 1];
      if (t <= t1) return v0 + (v1 - v0) * ease((t - t0) / (t1 - t0 || 1));
    }
    return LOOP[0][1];
  }

  window.addEventListener('pointermove', (e) => { // parts react a little to the mouse
    api.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    api.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });
  api.state.pointerFollow = 0.45;

  let t = 0; // our own clock (seconds), stops while the tab is hidden
  let explode = 0;
  function update(dt) {
    explode += (track(t) - explode) * Math.min(1, dt * 6);
    api.state.explode = explode;
    api.car.rotation.y = -0.6 + t * 0.14; // slow turn
    const a = 0.75 + Math.sin(t * 0.12) * 0.18; // gentle camera sway
    const r = 11.5 + explode * 1.6; // a bit further away when apart (the big title sits there)
    Object.assign(api.cam, { x: Math.sin(a) * r, y: 2.4 + explode * 0.9, z: Math.cos(a) * r, tx: 0, ty: 0.8 + explode * 0.35, tz: 0 });
    api.view.shiftX = isPhone() ? 0 : -0.2; // car on the left, beside the form
    api.view.shiftY = -0.1; // a little higher, above the title
  }

  const drawStill = () => { t = 0; explode = 0; update(0); api.render(0); }; // reduced motion: one assembled frame
  window.addEventListener('resize', () => { api.resize(); if (reduceMotion) drawStill(); });
  api.resize();
  if (reduceMotion) { api.state.pointerFollow = 0; drawStill(); return; }

  let last = 0, skip = false;
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; } // paused while the tab is hidden
    if (isPhone()) { skip = !skip; if (skip) return; } // about 30 frames a second on phones
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016; // capped, so a slow frame does not jump
    last = now;
    t += dt;
    update(dt);
    api.render(t * 1000);
  }
  document.addEventListener('visibilitychange', () => { last = 0; });
  requestAnimationFrame(frame);
}

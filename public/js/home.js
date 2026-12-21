// Auto Link home page: the scroll story with the 3D car, part callouts and "Fix this" links.
// One GSAP timeline is tied to the scroll position, so scrolling up plays it backwards.
// All text is added with textContent (never innerHTML).
import { createCarScene } from './car3d.js'; // the 3D car is built in car3d.js

const PARTS = [ // the five stops of the scroll tour
  { key: 'engine', name: 'Engine', problems: 'Overheating, strange noises, check-engine light, oil leaks.', // name and common problems of the part
    cam: { x: 3.9, y: 3.0, z: 2.9, tx: 1.5, ty: 1.65, tz: 0 } }, // camera position (x,y,z) and the point it looks at (tx,ty,tz)
  { key: 'battery', name: 'Battery', problems: 'Car will not start, weak lights, corroded terminals.', // battery stop
    cam: { x: 2.7, y: 2.5, z: 3.7, tx: 0.92, ty: 1.4, tz: 0.93 } }, // camera for the battery
  { key: 'ac', name: 'AC and radiator', problems: 'Warm air from the AC, gas refill, radiator leaks.', // AC and radiator stop
    cam: { x: 5.1, y: 2.0, z: 2.0, tx: 2.7, ty: 1.17, tz: 0.1 } }, // camera for the AC
  { key: 'tyres', name: 'Tyres', problems: 'Puncture, worn tread, wheel balancing and alignment.', // tyres stop
    cam: { x: 3.0, y: 1.0, z: 4.4, tx: 1.4, ty: 0.42, tz: 1.63 } }, // camera for the tyres
  { key: 'paint', name: 'Paint and body', problems: 'Scratches, dents, faded paint and polish.', // paint stop
    cam: { x: -2.3, y: 1.8, z: 5.4, tx: -0.4, ty: 0.8, tz: 1.2 } }, // camera for the paint
];
const EXTRA = [{ key: 'lights', name: 'Lights', problems: 'Dim or broken headlights, tail lights and indicators.' }]; // extra part shown only in the cards, not in the tour

// Pull every stop camera back so the whole part and its neighbours are in view
for (const p of PARTS) for (const a of ['x', 'y', 'z']) p.cam[a] = p.cam['t' + a] + (p.cam[a] - p.cam['t' + a]) * 1.65; // move each camera 65% further away from its target

const fixUrl = (key) => `/client?part=${encodeURIComponent(key)}`; // link to the request form with the part chosen, e.g. /client?part=engine

// ---------- Build the HTML parts with textContent (never innerHTML) ----------
function el(tag, className, text) { // small helper to create an element
  const node = document.createElement(tag); // create the tag
  if (className) node.className = className; // set its CSS class
  if (text) node.textContent = text; // text only, safe from HTML injection
  return node; // give the element back
}

function fixLink(key) { // the red "Fix this" button
  const a = el('a', 'btn', 'Fix this'); // a link styled as a button
  a.href = fixUrl(key); // where it goes
  return a; // give it back
}

const calloutBox = document.getElementById('callouts'); // box that holds the callouts
const callouts = PARTS.map((part, i) => { // one callout per tour stop
  const box = el('div', 'callout'); // the callout box
  box.append(el('p', 'count', `0${i + 1} / 0${PARTS.length}`), el('h3', '', part.name), el('p', '', part.problems), fixLink(part.key)); // number, part name, problems, Fix this button
  calloutBox.append(box); // add it to the page
  return box; // keep it for the timeline
});

const grid = document.getElementById('fix-grid'); // grid of part cards lower on the page
for (const part of [...PARTS, ...EXTRA]) { // tour parts plus Lights
  const card = el('article', 'fix-card'); // one card
  card.append(el('h3', '', part.name), el('p', '', part.problems), fixLink(part.key)); // name, problems and button
  grid.append(card); // add it to the grid
}

// Nav: show "My dashboard" when logged in
fetch('/api/auth/me').then((r) => r.json()).then((data) => { // ask the server who is logged in
  if (!data.user) return; // not logged in: keep "Log in"
  const link = document.getElementById('nav-account'); // the top-right link
  link.textContent = 'My dashboard'; // change its text
  link.href = `/${data.user.role}`; // e.g. /client
}).catch(() => {}); // network problem: keep the default link

// ---------- Big words: always fit inside the screen with side margins ----------
const bigword = document.getElementById('bigword'); // the huge AUTO LINK words
function fitBigword() { // make the words fill the width without overflowing
  const margin = Math.max(16, Math.min(48, window.innerWidth * 0.04)); // same side margin as the page
  const room = window.innerWidth - margin * 2; // width the words may use
  const stacked = window.matchMedia('(max-width: 720px)').matches; // phones show AUTO and LINK on two lines
  bigword.style.fontSize = '100px'; // measure at a known size
  const spans = [...bigword.querySelectorAll('span')].map((s) => s.getBoundingClientRect().width); // measure the width of AUTO and LINK
  const needed = stacked ? Math.max(...spans) : spans[0] + spans[1] + 22; // 22px = the 0.22em gap at 100px
  let size = (100 * room) / needed; // scale so the words exactly fill the room
  if (stacked) size = Math.min(size, (window.innerHeight * 0.42) / 1.7); // keep two lines short enough
  bigword.style.fontSize = Math.min(size, 300) + 'px'; // never bigger than 300px
}
fitBigword(); // fit once at start
window.addEventListener('resize', fitBigword); // fit again when the window size changes
if (document.fonts) document.fonts.ready.then(fitBigword); // fit again after the web font loads

// ---------- 3D scene ----------
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; // user asked for less animation?
const canvas = document.getElementById('car-canvas'); // the WebGL canvas
const stage = document.querySelector('.stage'); // the sticky area that holds the car

let scene = null; // the 3D scene, or null
try { // WebGL can fail on old devices
  scene = createCarScene(canvas, { useGlb: document.body.dataset.hasGlb === 'true' }); // build the car (or load car.glb if it exists)
} catch (err) { // WebGL not available
  scene = null; // use the fallback
}

if (!scene) { // no 3D scene
  // No WebGL: show a simple SVG car with the same links
  document.body.classList.add('is-static'); // switch the page to the still layout
  canvas.classList.add('hidden'); // hide the canvas
  document.getElementById('fallback').classList.remove('hidden'); // show the SVG car
  document.getElementById('bigword').style.opacity = '0.12'; // fade the big words behind it
} else { // 3D works
  start(scene); // start the animation
}

function start(scene) { // everything that needs the 3D scene
  const isPhone = () => window.matchMedia('(max-width: 720px)').matches; // phone-sized screen?
  const focus = { value: 0 }; // 0 = car centred, 1 = room for a callout
  let activeCallout = -1; // index of the callout on screen

  const resize = () => scene.resize(); // tell the 3D scene the new size
  window.addEventListener('resize', resize); // on every window resize
  resize(); // and once now

  // Turn toward the pointer in the hero
  window.addEventListener('pointermove', (e) => { // pointer moves anywhere
    scene.pointer.x = (e.clientX / window.innerWidth) * 2 - 1; // left edge = -1, right edge = 1
    scene.pointer.y = (e.clientY / window.innerHeight) * 2 - 1; // top = -1, bottom = 1
  });

  // Click a part to fix it
  canvas.addEventListener('click', (e) => { // click on the canvas
    const part = scene.partAt(e.clientX, e.clientY); // which part is under the pointer?
    if (part) window.location.href = fixUrl(part); // open the request form for that part
  });
  canvas.addEventListener('pointermove', (e) => { // pointer moves over the canvas
    if (e.pointerType === 'mouse') canvas.style.cursor = scene.partAt(e.clientX, e.clientY) ? 'pointer' : ''; // hand cursor over a part (mouse only)
  });

  // Leader line from the visible callout to its part
  const leader = document.getElementById('leader'); // SVG that holds the thin line
  const line = leader.querySelector('line'); // the line
  const dot = leader.querySelector('circle'); // the dot at the part end
  function drawLeader() { // draw the line from the callout to its part
    let best = -1, bestOpacity = 0; // most visible callout so far
    callouts.forEach((c, i) => { // check every callout
      const o = Number(getComputedStyle(c).opacity); // how visible it is now
      if (o > bestOpacity) { bestOpacity = o; best = i; } // remember the most visible one
    });
    activeCallout = best; // remember it
    if (best < 0 || bestOpacity < 0.05) { leader.style.opacity = 0; return; } // no callout visible: hide the line
    const p = scene.screenPoint(PARTS[best].key); // where the part is on screen
    if (!p || p.behind) { leader.style.opacity = 0; return; } // part off screen: hide the line
    const box = callouts[best].getBoundingClientRect(); // callout position
    const s = stage.getBoundingClientRect(); // stage position
    const fromX = isPhone() ? box.left + box.width / 2 - s.left : box.left - s.left; // line starts at the callout's edge (top on phones)
    const fromY = isPhone() ? box.top - s.top : box.top + box.height / 2 - s.top; // vertical start point
    line.setAttribute('x1', fromX); line.setAttribute('y1', fromY); // line start
    line.setAttribute('x2', p.x); line.setAttribute('y2', p.y); // line end at the part
    dot.setAttribute('cx', p.x); dot.setAttribute('cy', p.y); // dot on the part
    leader.style.opacity = bestOpacity; // fade the line with the callout
  }

  // Render only while the stage is on screen
  let visible = true; // is the stage on screen?
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(stage); // watch the stage
  function loop(time) { // runs before every screen refresh
    if (visible) { // draw only when visible
      scene.view.shiftX = isPhone() ? 0 : -0.14 * focus.value; // move the car left to make room for a callout
      scene.view.shiftY = isPhone() ? -0.2 * focus.value : 0; // on phones move it up instead
      scene.render(time); // draw the 3D frame
      drawLeader(); // update the line
    }
    requestAnimationFrame(loop); // ask for the next frame
  }
  requestAnimationFrame(loop); // start the loop

  if (reduceMotion || !window.gsap || !window.ScrollTrigger) { // reduced motion, or GSAP missing
    // Still version: assembled car, no scroll story
    document.body.classList.add('is-static'); // still layout
    scene.state.pointerFollow = 0; // do not follow the pointer
    resize(); // re-measure
    return; // no scroll story
  }

  // ---------- One scroll timeline, fully reversible ----------
  const { gsap, ScrollTrigger } = window; // GSAP and its scroll plugin
  gsap.registerPlugin(ScrollTrigger); // turn on ScrollTrigger
  const { state, cam } = scene; // values the 3D scene reads every frame
  const tl = gsap.timeline({ // one timeline for the whole story
    defaults: { ease: 'power1.inOut' }, // smooth start and stop
    scrollTrigger: { trigger: '#scroll', start: 'top top', end: 'bottom bottom', scrub: 1 }, // scrolling through #scroll moves the timeline, in both directions
  });

  // 1. Hero copy leaves, the car stops following the pointer
  tl.to(['#hero-copy', '#scroll-hint'], { autoAlpha: 0, y: -30, duration: 0.6, ease: 'none' }, 0) // fade out the hero text
    .to(state, { pointerFollow: 0, duration: 0.8 }, 0); // stop following the pointer

  // 2. Hood lifts, engine rises, doors and wheels move out, roof goes up
  tl.to(state, { explode: 1, duration: 1.6 }, 0.4) // parts float apart
    .to(cam, { x: 6.6, y: 4.3, z: 7.6, tx: 0.2, ty: 1.0, tz: 0, duration: 1.6 }, 0.4) // camera moves back to see everything
    .to('#bigword', { opacity: 0.25, duration: 1 }, 0.6) // dim the big words
    .to(focus, { value: 1, duration: 0.6 }, 1.8); // make room for callouts

  // 3. Camera visits each part, with its callout
  const first = 2.2, each = 1.4; // timing of the stops
  PARTS.forEach((part, i) => { // one stop per part
    const t = first + i * each; // start time of this stop
    tl.to(cam, { ...part.cam, duration: 0.7 }, t) // fly the camera to the part
      .fromTo(callouts[i], { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.25, immediateRender: false }, t + 0.55) // show its callout
      .to(callouts[i], { autoAlpha: 0, y: -16, duration: 0.2 }, t + 1.2); // hide it again
  });

  // 4. Parts fly back, headlights on, the car drives off
  const back = first + PARTS.length * each + 0.1; // time when the tour ends
  tl.to(focus, { value: 0, duration: 0.6 }, back) // car back to the centre
    .to(state, { explode: 0, duration: 1.2 }, back) // parts fly back together
    .to(cam, { x: 2.6, y: 1.35, z: 7.6, tx: 0, ty: 0.7, tz: 0, duration: 1.2 }, back) // camera back to the front
    .to('#bigword', { opacity: 1, duration: 1 }, back) // big words come back
    .to(state, { headlights: 1, duration: 0.4 }, back + 1.3) // headlights turn on
    .to(state, { drive: 1, duration: 1.4, ease: 'power2.in' }, back + 1.8) // car drives off
    .to('#bigword', { autoAlpha: 0, duration: 0.6 }, back + 2.3) // big words fade
    .fromTo('#final', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.6, immediateRender: false }, back + 2.6) // show "Get your car fixed"
    .to({}, { duration: 0.4 }); // short pause at the end
}

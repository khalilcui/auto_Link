// Cartoon repair scene in the hero at the top of the client dashboard (pure decoration).
// Story, 18 seconds, looping: a broken car smokes, a mechanic walks in, opens the bonnet, fixes it with a spanner,
// the smoke stops, headlights turn on, thumbs up, the car drives away and the next broken car rolls in.
// All movement is CSS (repair-scene.css). This file builds two SVGs:
//   1. the animated scene inside the hero (the greeting header), where no card covers it
//   2. a calm, still background (soft gradient + faint skyline) behind the cards
// It also keeps the car and mechanic framed when the hero changes size, and pauses while the tab is hidden.
// The SVG is fixed markup written by us (no user text), so inserting it as HTML is safe.
(function () {
  'use strict';

  const hero = document.querySelector('.app-head'); // the greeting header becomes the hero
  if (!hero) return;

  // Small seeded random generator, so the skyline looks the same on every visit
  let seed = 7;
  function rand() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }

  // A row of buildings. y0 = ground line. withWindows = add lit windows
  function skyline(cls, y0, minH, maxH, color, withWindows) {
    let out = `<g class="${cls}" fill="${color}">`;
    let wins = '';
    for (let x = -400; x < 2000;) {
      const w = 50 + Math.round(rand() * 70); // building width
      const h = minH + Math.round(rand() * (maxH - minH)); // building height
      out += `<rect x="${x}" y="${y0 - h}" width="${w}" height="${h}"/>`;
      if (withWindows) {
        for (let wy = y0 - h + 12; wy < y0 - 16; wy += 22) { // window rows
          for (let wx = x + 9; wx < x + w - 12; wx += 18) { // window columns
            const r = rand();
            if (r < 0.4) wins += `<rect class="${r < 0.04 ? 'rs-blink' : ''}" x="${wx}" y="${wy}" width="8" height="10"/>`;
          }
        }
      }
      x += w + 4 + Math.round(rand() * 10);
    }
    return out + `</g>` + (withWindows ? `<g class="rs-win">${wins}</g>` : '');
  }

  // A street light at x: pole, lamp, warm light cone on the ground
  function lamp(x) {
    return `<g>
      <polygon class="rs-cone" points="${x + 30},486 ${x + 52},486 ${x + 130},748 ${x - 50},748" fill="url(#rs-cone)"/>
      <rect x="${x - 4}" y="470" width="8" height="280" fill="#4a4f5c"/>
      <path d="M${x} 474 Q${x} 460 ${x + 22} 460 L${x + 44} 460" stroke="#4a4f5c" stroke-width="6" fill="none"/>
      <rect x="${x + 26}" y="458" width="30" height="10" rx="4" fill="#5d6370"/>
      <circle cx="${x + 41}" cy="472" r="30" fill="url(#rs-glow)"/>
      <circle cx="${x + 41}" cy="470" r="6" fill="#fff4d6"/>
    </g>`;
  }

  // Stars in the upper sky, three twinkle groups
  let stars = '';
  for (let i = 0; i < 40; i++) stars += `<circle class="tw${i % 3}" cx="${Math.round(rand() * 2000) - 200}" cy="${470 + Math.round(rand() * 90)}" r="${(1 + rand()).toFixed(1)}"/>`;

  const wheel = '<g class="rs-wheel"><circle r="38" fill="#14161a"/><circle r="22" fill="#c9ced4"/><path d="M0 -20 V20 M-20 0 H20" stroke="#3a4047" stroke-width="4"/><circle r="6" fill="#3a4047"/></g>';
  const puff = (c) => `<circle class="rs-puff ${c}" cx="425" cy="688" r="14"/>`;
  const leg = (x, c) => `<g transform="translate(${x} -72)"><g class="rs-leg ${c}"><rect x="-6.5" y="0" width="13" height="66" rx="5" fill="#1f5fbf"/><rect x="-16" y="63" width="24" height="9" rx="4" fill="#1a1a1a"/></g></g>`;

  const sceneSvg = `
<svg class="rs-svg" viewBox="0 465 1600 420" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="rs-sky" gradientUnits="userSpaceOnUse" x1="0" y1="465" x2="0" y2="730">
      <stop offset="0" stop-color="#26346a"/><stop offset=".45" stop-color="#6a4290"/><stop offset=".8" stop-color="#e0674c"/><stop offset="1" stop-color="#ffa35c"/>
    </linearGradient>
    <radialGradient id="rs-glow"><stop offset="0" stop-color="#ffe3a3" stop-opacity=".95"/><stop offset="1" stop-color="#ffe3a3" stop-opacity="0"/></radialGradient>
    <linearGradient id="rs-cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe3a3" stop-opacity=".55"/><stop offset="1" stop-color="#ffe3a3" stop-opacity="0"/></linearGradient>
    <linearGradient id="rs-beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e6f2ff" stop-opacity=".9"/><stop offset="1" stop-color="#cfe6ff" stop-opacity="0"/></linearGradient>
  </defs>

  <!-- Evening sky, moon, stars, clouds -->
  <rect x="-800" y="0" width="3200" height="760" fill="url(#rs-sky)"/>
  <circle cx="1250" cy="540" r="44" fill="url(#rs-glow)" opacity=".6"/>
  <circle cx="1250" cy="540" r="18" fill="#fff6e0"/>
  <g class="rs-stars" fill="#fff">${stars}</g>
  <g class="rs-clouds" fill="#8a6aa8" opacity=".55">
    <g class="rs-cloud c1"><ellipse cx="200" cy="560" rx="95" ry="18"/><ellipse cx="250" cy="546" rx="60" ry="24"/><ellipse cx="170" cy="550" rx="45" ry="18"/></g>
    <g class="rs-cloud c2"><ellipse cx="200" cy="600" rx="120" ry="16"/><ellipse cx="160" cy="588" rx="55" ry="20"/><ellipse cx="236" cy="586" rx="48" ry="18"/></g>
    <g class="rs-cloud c3"><ellipse cx="200" cy="510" rx="70" ry="14"/><ellipse cx="226" cy="500" rx="42" ry="16"/></g>
  </g>

  <!-- City: far and near rows of buildings with lit windows -->
  ${skyline('rs-far', 720, 70, 190, '#4b3f74', false)}
  ${skyline('rs-near', 720, 40, 130, '#2c2a4e', true)}

  <!-- Garage on the left with a red neon sign and a lit, half-open shutter -->
  <g>
    <rect x="50" y="612" width="370" height="108" fill="#454a59"/>
    <rect x="40" y="602" width="390" height="14" rx="3" fill="#575d6d"/>
    <rect x="125" y="662" width="220" height="58" fill="#ffc46b"/>
    <rect x="125" y="662" width="220" height="32" fill="#363a46"/>
    <path d="M125 672 H345 M125 683 H345" stroke="#2c303a" stroke-width="3"/>
    <rect x="160" y="622" width="150" height="32" rx="7" fill="#1d1f26"/>
    <text class="rs-neon" x="235" y="646" text-anchor="middle" font-family="Arial, sans-serif" font-weight="900" font-size="20" letter-spacing="4" fill="#ff4033">GARAGE</text>
    <g fill="#1a1c20"><ellipse cx="385" cy="712" rx="24" ry="9"/><ellipse cx="385" cy="698" rx="24" ry="9"/><ellipse cx="385" cy="684" rx="24" ry="9"/></g>
  </g>

  ${lamp(470)}${lamp(1250)}${lamp(1560)}${lamp(-120)}

  <!-- Pavement, kerb and road -->
  <rect x="-800" y="720" width="3200" height="30" fill="#4d525c"/>
  <rect x="-800" y="750" width="3200" height="6" fill="#646a75"/>
  <rect x="-800" y="756" width="3200" height="400" fill="#34373e"/>
  <g fill="#f3f1ea" opacity=".6">${Array.from({ length: 30 }, (_, i) => `<rect x="${i * 120 - 600}" y="858" width="60" height="6" rx="3"/>`).join('')}</g>

  <!-- The car (faces right). Outer group drives, inner group places it on the road -->
  <g class="rs-car"><g transform="translate(560 10)">
    <ellipse cx="228" cy="812" rx="230" ry="10" fill="#000" opacity=".4"/>
    <g class="rs-exhaust" fill="#b9bec5"><circle class="rs-ex" cx="0" cy="762" r="7"/><circle class="rs-ex e2" cx="0" cy="762" r="7"/></g>
    <polygon class="rs-lights" points="448,728 448,742 780,820 780,650" fill="url(#rs-beam)"/>
    <path d="M10 772 L10 730 Q10 700 40 696 L110 690 L160 628 Q170 616 186 616 L282 616 Q298 616 308 628 L345 686 L420 694 Q444 698 446 724 L446 760 Q446 772 434 772 Z" fill="#ff4033"/>
    <path d="M10 752 H446 V760 Q446 772 434 772 H22 Q10 772 10 760 Z" fill="#c42c22"/>
    <path d="M176 630 L228 630 L228 684 L130 684 L168 636 Q171 630 176 630 Z" fill="#cfe6ff" opacity=".9"/>
    <path d="M240 630 L284 630 Q292 630 298 638 L330 684 L240 684 Z" fill="#cfe6ff" opacity=".9"/>
    <path d="M234 626 V752 M120 692 V752" stroke="#c42c22" stroke-width="3"/>
    <rect x="248" y="700" width="20" height="5" rx="2" fill="#f3f1ea"/>
    <path d="M24 736 H430" stroke="#f3f1ea" stroke-width="3" opacity=".7"/>
    <rect x="10" y="718" width="10" height="18" rx="3" fill="#ffd0c8"/>
    <path d="M348 692 L420 698 Q440 702 442 722 L348 722 Z" fill="#1a1c20"/>
    <g><rect x="360" y="698" width="68" height="22" rx="4" fill="#aab1b8"/><rect x="366" y="690" width="12" height="10" rx="2" fill="#7f868d"/><rect x="384" y="690" width="12" height="10" rx="2" fill="#7f868d"/><rect x="402" y="690" width="12" height="10" rx="2" fill="#7f868d"/><circle cx="420" cy="694" r="4" fill="#ff4033"/></g>
    <path class="rs-hood" d="M344 684 L420 690 Q446 694 446 716 L446 722 L344 722 Z" fill="#ff4033" stroke="#c42c22" stroke-width="2"/>
    <ellipse cx="440" cy="734" rx="6" ry="7" fill="#fff8e6"/>
    <circle class="rs-lights" cx="442" cy="734" r="22" fill="url(#rs-glow)"/>
    <rect x="428" y="752" width="24" height="10" rx="4" fill="#5d6370"/>
    <path d="M54 772 A46 46 0 0 1 146 772 Z M324 772 A46 46 0 0 1 416 772 Z" fill="#1a1c20"/>
    <g transform="translate(100 772)">${wheel}</g>
    <g transform="translate(370 772)">${wheel}</g>
    <g class="rs-smoke" fill="#c3c8ce">${puff('')}${puff('p2')}${puff('p3')}${puff('p4')}</g>
    <g class="rs-sparks"><g class="rs-spark-f" stroke="#ffd36b" stroke-width="3" stroke-linecap="round"><path d="M400 684 l-8 -14 M405 682 l2 -16 M410 684 l12 -10 M398 690 l-14 -4"/><circle cx="416" cy="672" r="2.5" fill="#ff4033" stroke="none"/></g></g>
  </g></g>

  <!-- The mechanic (faces left), feet at (0,0) of the inner group -->
  <g class="rs-mech"><g transform="translate(1075 822)"><g class="rs-flip">
    <ellipse cx="0" cy="0" rx="34" ry="6" fill="#000" opacity=".4"/>
    <g class="rs-lean">
      <rect x="6" y="-132" width="12" height="58" rx="6" fill="#2a6fd0"/>
      <g class="rs-legs-stand"><rect x="-16" y="-72" width="13" height="66" rx="5" fill="#1f5fbf"/><rect x="3" y="-72" width="13" height="66" rx="5" fill="#1f5fbf"/><rect x="-26" y="-9" width="24" height="9" rx="4" fill="#1a1a1a"/><rect x="-6" y="-9" width="24" height="9" rx="4" fill="#1a1a1a"/></g>
      <g class="rs-legs-walk">${leg(-6, '')}${leg(6, 'l2')}</g>
      <rect x="-22" y="-138" width="44" height="72" rx="14" fill="#2f80ed"/>
      <rect x="-22" y="-80" width="44" height="6" fill="#1f5fbf"/>
      <rect x="-14" y="-124" width="14" height="8" rx="2" fill="#f3f1ea"/>
      <g class="rs-toolbox"><path d="M-10 -62 V-70 H10 V-62" stroke="#e0e4e8" stroke-width="3" fill="none"/><rect x="-20" y="-62" width="40" height="26" rx="3" fill="#ff4033"/><rect x="-4" y="-56" width="8" height="5" fill="#1a1c20"/></g>
      <rect x="-6" y="-146" width="10" height="10" fill="#c98a5e"/>
      <circle cx="-2" cy="-158" r="20" fill="#e8aa7a"/>
      <circle cx="7" cy="-158" r="5" fill="#d08f60"/>
      <circle cx="-12" cy="-162" r="2.6" fill="#15181b"/>
      <circle cx="-22" cy="-155" r="4" fill="#d08f60"/>
      <path d="M-24 -148 Q-16 -144 -8 -148 Q-14 -152 -24 -148 Z" fill="#3b2a20"/>
      <path d="M-22 -166 Q-2 -194 18 -166 Z" fill="#ff4033"/>
      <path d="M-22 -168 H-40 Q-42 -163 -38 -162 H-20 Z" fill="#c42c22"/>
      <g class="rs-arm-hold"><rect x="-6" y="-130" width="12" height="60" rx="6" fill="#4a95f5"/><circle cx="0" cy="-70" r="7" fill="#e8aa7a"/></g>
      <g class="rs-arm-work" transform="translate(-6 -126)"><g class="rs-swing">
        <rect x="-72" y="-6" width="76" height="12" rx="6" fill="#4a95f5"/>
        <rect x="-106" y="-3" width="34" height="6" rx="2" fill="#d5dade"/><circle cx="-110" cy="0" r="9" fill="#d5dade"/><rect x="-120" y="-3" width="10" height="6" fill="#34373e"/>
        <circle cx="-74" cy="0" r="7" fill="#e8aa7a"/>
      </g></g>
      <g class="rs-arm-thumb" transform="translate(-4 -126)"><path d="M0 0 L-18 -42" stroke="#4a95f5" stroke-width="12" stroke-linecap="round"/><circle cx="-19" cy="-48" r="8" fill="#e8aa7a"/><rect x="-23" y="-66" width="6" height="14" rx="3" fill="#e8aa7a"/></g>
      <g class="rs-check" transform="translate(16 -214)"><g class="rs-check-pop"><circle r="16" fill="#4cc38a"/><path d="M-7 0 L-2 5 L8 -6" stroke="#15181b" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></g>
    </g>
  </g></g></g>
</svg>`;

  // Calm, still background behind the cards: soft gradient + faint skyline, nothing moves
  seed = 11;
  const calmSvg = `<svg class="rs-calm-svg" viewBox="0 0 1600 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
    ${skyline('rs-calm-far', 300, 60, 200, '#20253a', false)}${skyline('rs-calm-near', 300, 30, 120, '#1a1e2b', false)}</svg>`;
  const calm = document.createElement('div');
  calm.className = 'rs-calm';
  calm.setAttribute('aria-hidden', 'true');
  calm.insertAdjacentHTML('afterbegin', calmSvg);
  document.body.prepend(calm);

  // Animated scene inside the hero, under the greeting text
  const box = document.createElement('div');
  box.className = 'rs';
  box.setAttribute('aria-hidden', 'true');
  box.insertAdjacentHTML('afterbegin', sceneSvg + '<div class="rs-text-fade"></div>');
  hero.prepend(box);
  document.body.classList.add('has-scene'); // turns the header into the hero (CSS)

  // Keep the action framed: always show 420 units of height (y 465-885), so the mechanic is about
  // 45% of the hero height, and centre the view on the car and the mechanic (x = 835).
  const svgEl = box.querySelector('svg');
  function fitView() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    let vw = 420 * (w / h), vh = 420;
    if (vw > 1700) { vw = 1700; vh = 1700 * (h / w); } // very wide: crop the sky instead of showing empty edges
    svgEl.setAttribute('viewBox', `${(835 - vw / 2).toFixed(1)} ${(885 - vh).toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`);
  }
  fitView();
  new ResizeObserver(fitView).observe(box);

  // Pause every animation while the tab is hidden (saves battery, keeps the story in step)
  document.addEventListener('visibilitychange', () => box.classList.toggle('rs-paused', document.hidden));
})();

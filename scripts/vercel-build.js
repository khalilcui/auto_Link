// Vercel build step (only runs on Vercel, see "buildCommand" in vercel.json).
// Copies the browser files (CSS, our JavaScript and the three / gsap / leaflet libraries) into vercel-static/,
// so Vercel's CDN serves them exactly as written. Inside the server function Vercel would rewrite our
// browser modules (import/export) into Node's require(), which browsers cannot run.
// HTML pages and the API still go through Express (security headers, nonce, role checks).
const fs = require('fs'); // copy files
const path = require('path'); // build paths

const ROOT = path.join(__dirname, '..'); // project folder
const OUT = path.join(ROOT, 'vercel-static'); // Vercel's static output folder

const copies = [ // [from, to] relative to the project folder and the output folder
  ['public/css', 'css'], // stylesheets
  ['public/js', 'js'], // our browser scripts
  ['public/assets', 'assets'], // optional car.glb
  ['node_modules/three/build', 'vendor/three/build'], // Three.js
  ['node_modules/three/examples/jsm', 'vendor/three/examples/jsm'], // Three.js add-ons (RoomEnvironment, GLTFLoader)
  ['node_modules/gsap/dist', 'vendor/gsap'], // GSAP + ScrollTrigger
  ['node_modules/leaflet/dist', 'vendor/leaflet'], // Leaflet maps
];

for (const [from, to] of copies) { // copy each folder
  const src = path.join(ROOT, from); // source folder
  if (!fs.existsSync(src)) continue; // optional folder missing (for example assets)
  fs.cpSync(src, path.join(OUT, to), { recursive: true }); // copy everything inside
  console.log(`copied ${from} -> vercel-static/${to}`); // build log
}

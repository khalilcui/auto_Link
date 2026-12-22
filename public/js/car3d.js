// Auto Link - 3D car scene (Three.js)
// Builds a generic sedan from named parts, or loads /assets/car.glb if it exists.
// The scroll timeline in home.js only changes the numbers in `state` and `cam`;
// this file turns those numbers into part positions every frame, so it is fully reversible.
import * as THREE from 'three'; // the Three.js 3D library (path set by the import map)
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'; // a ready-made studio scene used for reflections
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; // loads .glb 3D model files

const PART_NAMES = ['body', 'hood', 'roof', 'doors', 'glass', 'engine', 'battery', 'radiator_ac', 'wheels', 'lights', 'chassis']; // the named groups the car is made of

// Which home-page part a 3D group opens when clicked
export const CLICK_TO_PART = { // 3D group name -> part name used by the request form
  engine: 'engine', battery: 'battery', radiator_ac: 'ac', wheels: 'tyres', // mechanical parts
  body: 'paint', hood: 'paint', roof: 'paint', doors: 'paint', lights: 'lights', // all body panels open "Paint and body"
};

// ---------- Materials ----------
function makeMaterials() { // all materials (colours and surfaces) in one object
  return { // give them back as one object
    paint: new THREE.MeshPhysicalMaterial({ color: 0xb8221a, metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }), // red car paint with a shiny clear coat
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1116, metalness: 0.1, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 }), // dark tinted glass (no transmission, cheaper to draw)
    trim: new THREE.MeshStandardMaterial({ color: 0x15181b, metalness: 0.3, roughness: 0.6 }), // black plastic trim
    chrome: new THREE.MeshStandardMaterial({ color: 0xdfe3e6, metalness: 1, roughness: 0.18 }), // shiny chrome
    rubber: new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0, roughness: 0.92 }), // tyre rubber
    metal: new THREE.MeshStandardMaterial({ color: 0x8d949a, metalness: 0.85, roughness: 0.35 }), // light metal
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x3a4046, metalness: 0.7, roughness: 0.45 }), // dark metal for the engine block
    plastic: new THREE.MeshStandardMaterial({ color: 0x202428, metalness: 0.1, roughness: 0.55 }), // black plastic
    redCap: new THREE.MeshStandardMaterial({ color: 0xff4033, metalness: 0.2, roughness: 0.4 }), // red caps and + terminal
    laneWhite: new THREE.MeshStandardMaterial({ color: 0xf3f1ea, roughness: 0.6 }), // white label
    head: new THREE.MeshStandardMaterial({ color: 0xcfe6ff, emissive: 0xcfe6ff, emissiveIntensity: 0.05, metalness: 0.2, roughness: 0.15 }), // headlight glass, glows when turned on
    tail: new THREE.MeshStandardMaterial({ color: 0x7a1510, emissive: 0xff4033, emissiveIntensity: 0.5, roughness: 0.3 }), // tail lights, always glowing red
  };
}

// Extrude a side-profile shape (drawn in the x/y plane) across the car's width (z)
function extrude(drawShape, depth, material, bevel = 0.04) { // returns a 3D mesh
  const shape = new THREE.Shape(); // empty 2D outline
  drawShape(shape); // let the caller draw the outline
  const geometry = new THREE.ExtrudeGeometry(shape, { // turn the outline into a 3D solid
    depth, steps: 1, curveSegments: 18, // thickness and curve smoothness
    bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, // rounded (bevelled) edges
  });
  geometry.translate(0, 0, -depth / 2); // centre it across the width
  const mesh = new THREE.Mesh(geometry, material); // solid + material = mesh
  mesh.castShadow = true; // it throws a shadow
  return mesh; // give it back
}

function box(w, h, d, material, x, y, z) { // helper: a box at a position
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); // box mesh
  mesh.position.set(x, y, z); // place it
  return mesh; // give it back
}

function cylinder(r, h, material, x, y, z, axis = 'y', segments = 24) { // helper: a cylinder at a position, lying along x, y or z
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, segments), material); // cylinder mesh
  if (axis === 'x') mesh.rotation.z = Math.PI / 2; // lay it along x
  if (axis === 'z') mesh.rotation.x = Math.PI / 2; // lay it along z
  mesh.position.set(x, y, z); // place it
  return mesh; // give it back
}

// Canvas texture with vertical fins, used for the radiator core
function finTexture() { // striped picture drawn in code
  const c = document.createElement('canvas'); // a hidden 2D canvas
  c.width = 128; c.height = 64; // its size in pixels
  const g = c.getContext('2d'); // 2D drawing tools
  g.fillStyle = '#2b3136'; g.fillRect(0, 0, 128, 64); // dark background
  g.fillStyle = '#9aa2a8'; // light colour for the fins
  for (let x = 0; x < 128; x += 4) g.fillRect(x, 0, 1.5, 64); // a thin stripe every 4 pixels
  const tex = new THREE.CanvasTexture(c); // use the canvas as a texture
  tex.colorSpace = THREE.SRGBColorSpace; // correct colours
  return tex; // give it back
}

// Soft round shadow under the car
function contactShadow() { // a dark blurred circle under the car
  const c = document.createElement('canvas'); // a hidden 2D canvas
  c.width = c.height = 128; // 128 x 128 pixels
  const g = c.getContext('2d'); // 2D drawing tools
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64); // dark centre fading outward
  grad.addColorStop(0, 'rgba(0,0,0,0.75)'); // darkest in the middle
  grad.addColorStop(0.55, 'rgba(0,0,0,0.35)'); // half way
  grad.addColorStop(1, 'rgba(0,0,0,0)'); // invisible at the edge
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128); // paint the gradient
  const mesh = new THREE.Mesh( // a flat plane with the gradient
    new THREE.PlaneGeometry(6.2, 2.9), // size of the shadow
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }) // see-through material
  );
  mesh.rotation.x = -Math.PI / 2; // lay it flat on the ground
  mesh.position.y = 0.002; // just above the ground
  return mesh; // give it back
}

// ---------- Built car (front of the car points to +x) ----------
function buildCar(m) { // m = the materials
  const parts = {}; // one group per part name
  for (const name of PART_NAMES) { // for every name
    parts[name] = new THREE.Group(); // an empty group
    parts[name].name = name; // named, so clicks and the .glb loader can find it
  }

  // Body: two side panels with wheel arches, a rear tub and a front bumper.
  // The middle of the front stays open so the engine bay is visible when the hood lifts.
  const sideProfile = (s) => { // outline of the car's side, drawn from the back
    s.moveTo(-2.28, 0.5); // start at the rear
    s.quadraticCurveTo(-2.3, 0.38, -2.18, 0.36); // rounded rear corner
    s.lineTo(-1.86, 0.36); // bottom edge
    s.absarc(-1.4, 0.36, 0.46, Math.PI, 0, true); // rear wheel arch
    s.lineTo(0.94, 0.36); // bottom edge between the wheels
    s.absarc(1.4, 0.36, 0.46, Math.PI, 0, true); // front wheel arch
    s.lineTo(2.18, 0.36); // bottom edge
    s.quadraticCurveTo(2.34, 0.38, 2.34, 0.56); // rounded front corner
    s.quadraticCurveTo(2.33, 0.74, 2.12, 0.78); // front of the nose
    s.quadraticCurveTo(1.5, 0.88, 0.85, 0.93); // top line rising to the windshield
    s.quadraticCurveTo(-0.4, 0.99, -1.55, 0.96); // top line over the cabin
    s.quadraticCurveTo(-2.18, 0.93, -2.3, 0.76); // down to the boot
    s.quadraticCurveTo(-2.33, 0.62, -2.28, 0.5); // back to the start
  };
  for (const side of [1, -1]) { // left and right side
    const panel = extrude(sideProfile, 0.16, m.paint, 0.05); // thin painted side panel
    panel.position.z = side * 0.84; // move it to its side
    parts.body.add(panel); // add it to the body
  }
  const rearTub = extrude((s) => { // middle part behind the engine bay
    s.moveTo(-2.26, 0.5); // start at the rear
    s.quadraticCurveTo(-2.27, 0.4, -2.16, 0.4); // rounded rear corner
    s.lineTo(0.85, 0.4); // bottom edge
    s.lineTo(0.85, 0.93); // up at the firewall
    s.quadraticCurveTo(-0.4, 0.98, -1.55, 0.95); // top line
    s.quadraticCurveTo(-2.16, 0.92, -2.27, 0.76); // down to the boot
    s.quadraticCurveTo(-2.3, 0.62, -2.26, 0.5); // back to the start
  }, 1.42, m.paint, 0.04); // as wide as the car
  parts.body.add(rearTub); // add it
  const bumper = extrude((s) => { // front bumper
    s.moveTo(2.02, 0.4); // start
    s.lineTo(2.18, 0.4); // bottom
    s.quadraticCurveTo(2.32, 0.42, 2.32, 0.56); // rounded front
    s.quadraticCurveTo(2.31, 0.72, 2.11, 0.76); // top of the bumper
    s.lineTo(2.02, 0.77); // back edge
  }, 1.42, m.paint, 0.04); // as wide as the car
  parts.body.add(bumper); // add it
  parts.body.add(box(0.04, 0.1, 1.0, m.trim, 2.36, 0.5, 0)); // lower grille
  parts.body.add(box(0.04, 0.14, 1.66, m.trim, -2.33, 0.46, 0)); // rear diffuser

  // Doors: slightly raised panels with handles, one front and one rear door per side
  // Height of the curved beltline at x, so the door tops follow the body
  const beltY = (x) => { const k = (0.85 - x) / 2.4; return (1 - k) ** 2 * 0.93 + 2 * (1 - k) * k * 0.99 + k * k * 0.96 - 0.035; };
  const doorShape = (x1, x2) => (s) => { // outline of one door between x1 and x2
    s.moveTo(x1 + 0.05, 0.45); // bottom left corner
    s.lineTo(x2 - 0.06, 0.45); // bottom edge
    s.quadraticCurveTo(x2, 0.45, x2, 0.52); // rounded corner
    s.quadraticCurveTo(x2 + 0.01, (0.52 + beltY(x2)) / 2, x2 - 0.02, beltY(x2)); // front edge up to the beltline
    s.quadraticCurveTo((x1 + x2) / 2, beltY((x1 + x2) / 2) + 0.012, x1, beltY(x1)); // top follows the beltline
    s.lineTo(x1, 0.52); // back edge down
    s.quadraticCurveTo(x1, 0.45, x1 + 0.05, 0.45); // rounded corner
  };
  for (const side of [1, -1]) { // left and right side
    for (const [x1, x2] of [[-0.92, -0.02], [0.02, 0.82]]) { // rear door, then front door
      const door = extrude(doorShape(x1, x2), 0.02, m.paint, 0.015); // thin raised panel
      door.position.z = side * 1.0; // on the outside of the body
      door.userData.side = side; // remember its side (for moving out)
      const handle = box(0.16, 0.035, 0.03, m.chrome, x2 - 0.25, 0.83, side * 1.035); // chrome door handle
      handle.userData.side = side; // handle moves with the door
      parts.doors.add(door, handle); // add both
    }
  }

  // Glass: the greenhouse (windshield, side windows, rear window) as one tinted shape
  const glassMesh = extrude((s) => { // one shape for all the windows
    s.moveTo(0.86, 0.92); // bottom of the windshield
    s.quadraticCurveTo(0.35, 1.2, -0.05, 1.3); // windshield up to the roof
    s.quadraticCurveTo(-0.5, 1.37, -1.0, 1.29); // roof line
    s.quadraticCurveTo(-1.5, 1.14, -1.82, 0.95); // rear window
    s.lineTo(0.86, 0.92); // back to the start
  }, 1.42, m.glass, 0.05); // tinted glass, as wide as the cabin
  parts.glass.add(glassMesh); // add it
  // Pillars between the windows
  for (const side of [1, -1]) parts.glass.add(box(0.07, 0.36, 0.02, m.trim, -0.1, 1.12, side * 0.77)); // thin dark pillar on each side

  // Roof: a thin painted panel on top of the glass
  parts.roof.add(extrude((s) => { // thin curved panel
    s.moveTo(0.08, 1.29); // front edge
    s.quadraticCurveTo(-0.5, 1.4, -1.1, 1.28); // top curve
    s.lineTo(-1.1, 1.25); // back edge
    s.quadraticCurveTo(-0.5, 1.36, 0.08, 1.26); // bottom curve
    s.lineTo(0.08, 1.29); // back to the start
  }, 1.36, m.paint, 0.03)); // slightly narrower than the glass

  // Hood: hinged at the windshield, so lifting it shows the engine bay
  const hoodMesh = extrude((s) => { // curved thin panel
    s.moveTo(0, 0.02); // hinge point
    s.quadraticCurveTo(0.7, 0.0, 1.28, -0.14); // top surface down to the nose
    s.lineTo(1.28, -0.18); // front edge
    s.quadraticCurveTo(0.7, -0.04, 0, -0.02); // under side back to the hinge
    s.lineTo(0, 0.02); // close the shape
  }, 1.6, m.paint, 0.03); // almost the full width
  parts.hood.add(hoodMesh); // add it
  parts.hood.position.set(0.86, 0.94, 0); // the group's origin is the hinge, so rotating it lifts the front

  // Engine: block, cylinder head, red coil caps, intake, pulley and belt
  parts.engine.add(box(0.56, 0.3, 0.62, m.darkMetal, 1.42, 0.56, 0)); // engine block
  parts.engine.add(box(0.5, 0.1, 0.56, m.metal, 1.42, 0.76, 0)); // cylinder head
  for (let i = 0; i < 4; i++) { // four cylinders
    const z = -0.21 + i * 0.14; // position across the engine
    parts.engine.add(cylinder(0.035, 0.08, m.plastic, 1.42, 0.85, z, 'y', 12)); // ignition coil
    parts.engine.add(cylinder(0.04, 0.025, m.redCap, 1.42, 0.9, z, 'y', 12)); // red cap on top
  }
  parts.engine.add(cylinder(0.04, 0.6, m.metal, 1.24, 0.8, 0, 'z', 12)); // intake rail
  const pulley = cylinder(0.09, 0.05, m.chrome, 1.42, 0.52, 0.34, 'z'); // pulley wheel at the side
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.015, 8, 24), m.plastic); // rubber belt around it
  belt.position.set(1.42, 0.52, 0.37); // place the belt
  parts.engine.add(pulley, belt); // add both
  parts.engine.add(box(0.3, 0.14, 0.24, m.plastic, 1.18, 0.7, -0.45)); // air filter box
  parts.engine.add(cylinder(0.05, 0.3, m.plastic, 1.36, 0.7, -0.45, 'x', 12)); // intake pipe

  // Battery: black box, white label, red (+) and black (-) terminals
  parts.battery.add(box(0.3, 0.2, 0.2, m.plastic, 1.02, 0.6, 0.48)); // black case
  parts.battery.add(box(0.31, 0.05, 0.205, m.laneWhite, 1.02, 0.64, 0.48)); // white label band
  parts.battery.add(cylinder(0.025, 0.05, m.redCap, 0.93, 0.72, 0.48, 'y', 12)); // red + terminal
  parts.battery.add(cylinder(0.025, 0.05, m.trim, 1.11, 0.72, 0.48, 'y', 12)); // black - terminal

  // Radiator + AC: finned core behind the bumper, a fan, and the AC compressor
  const radiator = new THREE.Mesh( // radiator core
    new THREE.BoxGeometry(0.05, 0.34, 1.12), // thin and wide
    [m.metal, m.metal, m.metal, m.metal, // one material per box face
     new THREE.MeshStandardMaterial({ map: finTexture(), metalness: 0.6, roughness: 0.4 }), m.metal] // the front face shows the fins
  );
  radiator.position.set(1.95, 0.62, 0); // just behind the bumper
  parts.radiator_ac.add(radiator); // add it
  const finFront = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.32), new THREE.MeshStandardMaterial({ map: finTexture(), metalness: 0.6, roughness: 0.4 })); // fins on the front, seen through the grille
  finFront.rotation.y = Math.PI / 2; // turn it to face forward
  finFront.position.set(1.98, 0.62, 0); // place it
  parts.radiator_ac.add(finFront); // add it
  parts.radiator_ac.add(cylinder(0.14, 0.04, m.plastic, 1.89, 0.62, 0.25, 'x')); // cooling fan
  parts.radiator_ac.add(cylinder(0.08, 0.16, m.chrome, 1.72, 0.48, -0.44, 'x')); // AC compressor

  // Wheels: rounded tyre, alloy rim with five spokes, brake disc
  const wheelSpots = [[1.4, 0.36, 0.78], [1.4, 0.36, -0.78], [-1.4, 0.36, 0.78], [-1.4, 0.36, -0.78]]; // the four wheel positions
  const tyreGeo = new THREE.TorusGeometry(0.255, 0.1, 18, 42); // one ring shape shared by all four tyres
  for (const [x, y, z] of wheelSpots) { // for each wheel
    const wheel = new THREE.Group(); // group for one wheel
    wheel.position.set(x, y, z); // place it
    wheel.userData.side = Math.sign(z); // remember its side (left or right)
    const tyre = new THREE.Mesh(tyreGeo, m.rubber); // tyre
    tyre.scale.set(1, 1, 1.25); // a little wider
    tyre.castShadow = true; // throws a shadow
    const spin = new THREE.Group(); // this inner group turns when the car drives
    spin.add(tyre); // tyre turns
    spin.add(cylinder(0.2, 0.16, m.darkMetal, 0, 0, 0, 'z', 32)); // rim barrel
    const face = cylinder(0.205, 0.02, m.chrome, 0, 0, Math.sign(z) * 0.09, 'z', 32); // rim face
    spin.add(face); // add it
    for (let i = 0; i < 5; i++) { // five spokes
      const spoke = box(0.05, 0.36, 0.03, m.metal, 0, 0, Math.sign(z) * 0.11); // one spoke
      spoke.rotation.z = (i / 5) * Math.PI * 2; // spread them around
      spin.add(spoke); // add it
    }
    spin.add(cylinder(0.05, 0.05, m.chrome, 0, 0, Math.sign(z) * 0.12, 'z', 16)); // centre cap
    wheel.add(spin); // add the turning part
    wheel.userData.spin = spin; // remember it for the drive animation
    parts.wheels.add(wheel); // add the wheel to the wheels group
  }

  // Lights: head lights (blue-white) and tail lights (red)
  for (const side of [1, -1]) { // left and right
    const head = extrude((s) => { s.absellipse(0, 0, 0.13, 0.03, 0, Math.PI * 2, false, 0); }, 0.3, m.head, 0.012); // thin oval lens
    head.rotation.z = -0.32; // tilted to follow the sloping nose
    head.position.set(2.2, 0.7, side * 0.55); // front corner
    parts.lights.add(head); // add it
    parts.lights.add(box(0.03, 0.07, 0.42, m.tail, -2.32, 0.84, side * 0.56)); // tail light at the back
  }

  // Chassis: floor pan, axles and exhaust
  parts.chassis.add(box(4.1, 0.06, 1.36, m.trim, 0, 0.33, 0)); // floor pan
  parts.chassis.add(cylinder(0.035, 1.5, m.darkMetal, 1.4, 0.36, 0, 'z', 10)); // front axle
  parts.chassis.add(cylinder(0.035, 1.5, m.darkMetal, -1.4, 0.36, 0, 'z', 10)); // rear axle
  parts.chassis.add(cylinder(0.04, 2.6, m.metal, -0.8, 0.3, -0.35, 'x', 10)); // exhaust pipe
  parts.chassis.add(cylinder(0.05, 0.1, m.chrome, -2.25, 0.32, -0.35, 'x', 12)); // exhaust tip

  return parts; // all named groups
}

// ---------- Scene ----------
export function createCarScene(canvas, { useGlb = false, maxPixelRatio = 1.75 } = {}) { // called by home.js and app3d.js (the login page passes a lower maxPixelRatio)
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); // draws on our canvas, transparent background
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio)); // sharp, but at most 1.75 pixels per CSS pixel (speed)
  renderer.outputColorSpace = THREE.SRGBColorSpace; // correct colours
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // film-like light curve
  renderer.toneMappingExposure = 1.05; // overall brightness

  const scene = new THREE.Scene(); // the 3D world
  const pmrem = new THREE.PMREMGenerator(renderer); // prepares environment maps
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; // soft studio reflections on the paint
  scene.environmentIntensity = 0.75; // reflection strength

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100); // 32 degree view, any aspect, near and far limits

  // One key light from above-front, plus a soft fill
  const key = new THREE.DirectionalLight(0xffffff, 2.2); // main light
  key.position.set(4, 7, 5); // above, front, right
  scene.add(key, new THREE.HemisphereLight(0xcfe6ff, 0x15181b, 0.5)); // plus a soft sky/ground light

  // Headlight beams (turned on near the end of the scroll)
  const beams = []; // the two light cones
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); // see-through glowing material
  const beamGeo = new THREE.ConeGeometry(0.75, 3.2, 24, 1, true); // open cone shape
  beamGeo.rotateZ(Math.PI / 2); // point it forward
  beamGeo.translate(1.6 + 2.3, 0.0, 0); // move it in front of the car

  const car = new THREE.Group();   // moves when the car drives off
  const turner = new THREE.Group(); // turns toward the pointer
  car.add(turner); // turner sits inside car
  scene.add(car); // add both to the world
  turner.add(contactShadow()); // shadow turns with the car

  const materials = makeMaterials(); // create the materials
  let parts = buildCar(materials); // build the car
  attachParts(); // add its parts to the scene

  function attachParts() { // add parts and remember their resting positions
    for (const name of PART_NAMES) { // for every part
      const group = parts[name]; // its group
      group.userData.base = { pos: group.position.clone(), rot: group.rotation.clone() }; // resting position and rotation
      group.children.forEach((child) => { child.userData.base = child.position.clone(); }); // resting position of each child
      turner.add(group); // add it to the turning group
    }
    for (const side of [1, -1]) { // one beam per headlight
      const beam = new THREE.Mesh(beamGeo, beamMat); // cone mesh
      beam.position.set(0, 0.7, side * 0.58); // at the headlight
      beam.rotation.z = -0.06; // aim slightly down
      parts.lights.add(beam); // moves with the lights
      beams.push(beam); // remember it
    }
  }

  // Optional real model: map its nodes to the same names, fall back to the built car on error
  if (useGlb) { // only if the server found car.glb
    new GLTFLoader().load('/assets/car.glb', (gltf) => { // load the model
      const loaded = {}; // its parts by our names
      for (const name of PART_NAMES) { // for every name
        const node = gltf.scene.getObjectByName(name); // find the node with that name
        loaded[name] = node || new THREE.Group(); // or an empty group
        loaded[name].name = name; // same name
      }
      for (const name of PART_NAMES) turner.remove(parts[name]); // remove the built car
      beams.length = 0; // forget old beams
      parts = loaded; // use the loaded parts
      attachParts(); // add them
    }, undefined, () => { /* keep the built car */ });
  }

  // Values the scroll timeline animates
  const state = { explode: 0, headlights: 0, drive: 0, pointerFollow: 1 }; // 0 = assembled, 1 = apart; lights; drive-off; follow pointer
  const cam = { x: 5.6, y: 1.9, z: 7.2, tx: 0, ty: 0.75, tz: 0 }; // camera position and the point it looks at
  const view = { shiftX: 0, shiftY: 0, distance: 1 }; // extra offsets for callouts and small screens
  const pointer = { x: 0, y: 0 }; // pointer position from -1 to 1
  let turnY = 0; // current turn angle

  // How far each part moves when the car comes apart. `delay` makes parts start one after another.
  const ease = (t) => t * t * (3 - 2 * t); // smooth start and stop (smoothstep)
  const clamp01 = (v) => Math.min(1, Math.max(0, v)); // keep a value between 0 and 1
  const stage = (delay) => ease(clamp01((state.explode - delay) / (1 - delay))); // progress of one part, starting after its delay

  function applyExplode(time) { // move every part for the current explode value
    const float = (seed) => Math.sin(time * 1.3 + seed) * 0.05; // small floating wobble
    const set = (name, delay, dx, dy, dz, seed) => { // move one part by dx, dy, dz
      const g = parts[name]; // the part group
      const e = stage(delay); // its progress
      const b = g.userData.base.pos; // its resting place
      g.position.set(b.x + dx * e, b.y + dy * e + float(seed) * e, b.z + dz * e); // rest + offset x progress
      return e; // progress (used for the hood angle)
    };
    const hoodE = set('hood', 0, 0.1, 0.75, 0, 1); // hood goes up
    parts.hood.rotation.z = parts.hood.userData.base.rot.z + 1.05 * hoodE; // and tilts open
    set('engine', 0.15, 0.1, 1.0, 0, 2); // engine rises
    set('battery', 0.2, -0.1, 0.8, 0.45, 3); // battery rises and moves out
    set('radiator_ac', 0.2, 0.75, 0.55, 0, 4); // radiator moves forward
    set('roof', 0.1, 0, 1.05, 0, 5); // roof goes up
    set('glass', 0.15, 0, 0.55, 0, 6); // glass goes up
    set('lights', 0.3, 0.35, 0.15, 0, 7); // lights move forward
    set('chassis', 0.3, 0, -0.32, 0, 8); // chassis drops
    set('body', 0.4, 0, 0, 0, 9); // body stays
    // Doors and wheels move outward to their own side
    for (const group of [parts.doors, parts.wheels]) { // both groups
      const e = stage(group === parts.doors ? 0.2 : 0.25); // their progress
      group.children.forEach((child, i) => { // each door or wheel
        const b = child.userData.base; // its resting place
        if (!b) return; // skip parts without one
        const side = child.userData.side || 1; // left or right
        const out = group === parts.doors ? 0.65 : 0.85; // how far out
        child.position.set(b.x, b.y + float(10 + i) * e, b.z + side * out * e); // move out to its side
      });
    }
  }

  function resize() { // match the canvas size
    const w = canvas.clientWidth; // width on screen
    const h = canvas.clientHeight; // height on screen
    if (!w || !h) return; // hidden: nothing to do
    renderer.setSize(w, h, false); // drawing size
    camera.aspect = w / h; // keep shapes undistorted
    // Narrow screens: pull the camera back so the whole car fits
    view.distance = camera.aspect < 1.25 ? Math.min(2.6, Math.max(1, 1.05 / camera.aspect)) : 1;
    camera.updateProjectionMatrix(); // apply the new view
  }

  const target = new THREE.Vector3(); // reused vector (no new object every frame)
  function render(time = 0) { // draw one frame
    const t = time / 1000; // milliseconds to seconds
    applyExplode(t); // move the parts

    // Drive off along +x, wheels spin to match
    car.position.x = state.drive * 16; // slide the car forward
    parts.wheels.children.forEach((w) => { if (w.userData.spin) w.userData.spin.rotation.z = -state.drive * 16 / 0.36; }); // turn each wheel by distance / radius

    // Headlights
    materials.head.emissiveIntensity = 0.05 + state.headlights * 3; // headlight glow
    beamMat.opacity = state.headlights * 0.16; // beam visibility

    // Gentle turn toward the pointer in the hero
    const wanted = pointer.x * 0.45 * state.pointerFollow; // wanted angle
    turnY += (wanted - turnY) * 0.06; // ease toward it (smooth)
    turner.rotation.y = turnY; // turn the car

    // Camera
    target.set(cam.tx, cam.ty, cam.tz); // what the camera looks at
    camera.position.set( // camera position
      cam.tx + (cam.x - cam.tx) * view.distance, // x, pulled back on narrow screens
      cam.ty + (cam.y - cam.ty) * view.distance + pointer.y * 0.25 * state.pointerFollow, // y, with a little pointer tilt
      cam.tz + (cam.z - cam.tz) * view.distance // z
    );
    camera.lookAt(target); // aim the camera
    const w = canvas.clientWidth, h = canvas.clientHeight; // canvas size
    if (view.shiftX || view.shiftY) camera.setViewOffset(w, h, -view.shiftX * w, -view.shiftY * h, w, h); // shift the picture to make room for a callout
    else camera.clearViewOffset(); // no shift
    renderer.render(scene, camera); // draw
  }

  // Screen position (in CSS pixels) of a point on a part, for the label lines
  const tmp = new THREE.Vector3(); // reused vector
  const anchors = { // point on each part where the label line ends
    engine: ['engine', new THREE.Vector3(1.42, 0.9, 0)], // top of the engine
    battery: ['battery', new THREE.Vector3(1.02, 0.72, 0.48)], // battery terminals
    ac: ['radiator_ac', new THREE.Vector3(1.98, 0.7, 0.2)], // radiator
    tyres: ['wheels', null], // a wheel
    paint: ['doors', null], // a door
  };
  function screenPoint(key) { // part key -> screen x, y
    const [name, local] = anchors[key]; // which group and point
    let obj = parts[name]; // the group
    if (key === 'tyres') obj = parts.wheels.children[0]; // first wheel
    if (key === 'paint') obj = parts.doors.children[0]; // first door
    if (!obj) return null; // not found
    if (local) { // fixed point on the part
      obj.localToWorld(tmp.copy(local)); // part space -> world space
    } else { // no fixed point
      obj.getWorldPosition(tmp); // use the object's centre
      if (key === 'paint') tmp.x -= 0.45, tmp.y += 0.2; // a little toward the middle of the door
    }
    tmp.project(camera); // world -> screen (-1..1)
    return { x: (tmp.x + 1) / 2 * canvas.clientWidth, y: (1 - tmp.y) / 2 * canvas.clientHeight, behind: tmp.z > 1 }; // -1..1 -> CSS pixels; behind = not in front of the camera
  }

  // Click a part to fix it
  const raycaster = new THREE.Raycaster(); // finds 3D objects under the pointer
  const ndc = new THREE.Vector2(); // pointer position from -1 to 1
  function partAt(clientX, clientY) { // which part is at this screen point?
    const rect = canvas.getBoundingClientRect(); // canvas position on the page
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1); // pixels -> -1..1
    raycaster.setFromCamera(ndc, camera); // a ray from the camera through the pointer
    const hits = raycaster.intersectObjects(PART_NAMES.map((n) => parts[n]), true); // all part meshes it hits, nearest first
    for (const hit of hits) { // check hits in order
      let o = hit.object; // the mesh that was hit
      if (beams.includes(o)) continue; // ignore the light beams
      while (o && !CLICK_TO_PART[o.name]) o = o.parent; // walk up to the named group
      if (o) return CLICK_TO_PART[o.name]; // found: e.g. "engine"
    }
    return null; // nothing clickable
  }

  let triangles = 0; // count triangles (must stay under 150k)
  scene.traverse((o) => { if (o.isMesh) triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); // add up every mesh

  return { state, cam, view, pointer, resize, render, screenPoint, partAt, triangles: Math.round(triangles), car }; // what home.js and app3d.js may use
}

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const W = 1080;
const H = 1920;

// Deterministic PRNG (mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Colors (original team colors: Teal-Blue CHIYA vs Saffron-Red MOMO, Plum Chhimeki Aunty)
const COLORS = {
  skin: '#D6C8B8',
  hair: '#2B2D30',
  pants: '#22262E',
  teamA: '#0D6EBD',
  teamAChant: '#4DD2FF',
  teamB: '#D94126',
  teamBChant: '#FF7A45',
  aunty: '#4B2E7A',
  auntyGold: '#F4C430',
};

// Shared knit rib normal map (60 vertical ribs per torso width)
function makeKnitNormalMap() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(256, 256);
  const rng = mulberry32(991);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const idx = (y * 256 + x) * 4;
      const rib = Math.cos((x / 256) * Math.PI * 2 * 60);
      const weave = Math.sin((y / 256) * Math.PI * 2 * 40) * 0.25;
      const n = (rng() - 0.5) * 0.12;
      const nx = Math.max(0, Math.min(255, Math.round(128 + (rib * 0.65 + n) * 60)));
      const ny = Math.max(0, Math.min(255, Math.round(128 + weave * 35)));
      img.data[idx] = nx;
      img.data[idx + 1] = ny;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const KNIT_NORMAL = makeKnitNormalMap();

// Procedural face decals
const FACE_NAMES = [
  'neutral', 'smile', 'grin', 'wink', 'angry_shout',
  'stern', 'worried', 'shocked', 'o_mouth', 'sweat_shock', 'smug', 'blink',
];

function drawFaceCanvas(name, { glasses = false } = {}) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const lx = 88, rx = 168, ey = 112;

  // Eyes
  if (name === 'blink') {
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(lx - 14, ey); ctx.lineTo(lx + 14, ey); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(rx - 14, ey); ctx.lineTo(rx + 14, ey); ctx.stroke();
  } else if (name === 'shocked' || name === 'sweat_shock') {
    for (const x of [lx, rx]) {
      ctx.fillStyle = '#FFF';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(x, ey, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(x, ey, 7, 0, Math.PI * 2); ctx.fill();
    }
  } else if (name === 'wink') {
    // Left eye open
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.ellipse(lx, ey, 13, 18, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFF';
    ctx.beginPath(); ctx.arc(lx + 4, ey - 5, 4, 0, Math.PI * 2); ctx.fill();
    // Right eye wink curve
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(rx, ey + 4, 14, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  } else {
    for (const x of [lx, rx]) {
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.ellipse(x, ey, 13, 18, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFF';
      ctx.beginPath(); ctx.arc(x + 4, ey - 5, 4, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Round glasses for Chhimeki Aunty
  if (glasses) {
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(lx, ey, 25, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(rx, ey, 25, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(lx + 25, ey); ctx.lineTo(rx - 25, ey); ctx.stroke();
  }

  // Brows
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 8;
  if (name === 'angry_shout' || name === 'stern') {
    ctx.beginPath(); ctx.moveTo(lx - 18, ey - 32); ctx.lineTo(lx + 16, ey - 20); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(rx + 18, ey - 32); ctx.lineTo(rx - 16, ey - 20); ctx.stroke();
  } else if (name === 'worried' || name === 'sweat_shock' || name === 'shocked') {
    ctx.beginPath(); ctx.moveTo(lx - 18, ey - 22); ctx.lineTo(lx + 15, ey - 32); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(rx + 18, ey - 22); ctx.lineTo(rx - 15, ey - 32); ctx.stroke();
  } else if (name === 'smug') {
    ctx.beginPath(); ctx.moveTo(lx - 16, ey - 24); ctx.lineTo(lx + 14, ey - 28); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(rx - 14, ey - 32); ctx.lineTo(rx + 16, ey - 26); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(lx - 16, ey - 27); ctx.lineTo(lx + 16, ey - 27); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(rx - 16, ey - 27); ctx.lineTo(rx + 16, ey - 27); ctx.stroke();
  }

  // Mouths
  const my = 176;
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 7;
  if (name === 'smile' || name === 'wink' || name === 'blink') {
    ctx.beginPath(); ctx.arc(128, my - 10, 24, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke();
  } else if (name === 'grin') {
    ctx.fillStyle = '#7A1624';
    ctx.beginPath();
    ctx.moveTo(98, my - 12);
    ctx.lineTo(158, my - 12);
    ctx.quadraticCurveTo(158, my + 24, 128, my + 24);
    ctx.quadraticCurveTo(98, my + 24, 98, my - 12);
    ctx.fill();
    ctx.fillStyle = '#FFF';
    ctx.fillRect(102, my - 11, 52, 10);
    ctx.fillStyle = '#F28598';
    ctx.beginPath(); ctx.ellipse(128, my + 16, 16, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#111'; ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(98, my - 12); ctx.lineTo(158, my - 12);
    ctx.quadraticCurveTo(158, my + 24, 128, my + 24);
    ctx.quadraticCurveTo(98, my + 24, 98, my - 12);
    ctx.stroke();
  } else if (name === 'angry_shout') {
    ctx.fillStyle = '#6E111E';
    ctx.beginPath();
    ctx.moveTo(96, my - 10); ctx.lineTo(160, my - 10);
    ctx.lineTo(152, my + 24); ctx.lineTo(104, my + 24); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFF';
    ctx.fillRect(102, my - 8, 52, 9);
    ctx.fillStyle = '#F28598';
    ctx.beginPath(); ctx.ellipse(128, my + 17, 15, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#111'; ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(96, my - 10); ctx.lineTo(160, my - 10);
    ctx.lineTo(152, my + 24); ctx.lineTo(104, my + 24); ctx.closePath();
    ctx.stroke();
  } else if (name === 'o_mouth' || name === 'shocked' || name === 'sweat_shock') {
    ctx.fillStyle = '#6E111E';
    ctx.beginPath(); ctx.ellipse(128, my + 4, 13, 17, 0, 0, Math.PI * 2); ctx.fill();
    ctx.stroke();
  } else if (name === 'stern' || name === 'worried') {
    ctx.beginPath(); ctx.arc(128, my + 22, 22, 1.25 * Math.PI, 1.75 * Math.PI); ctx.stroke();
  } else if (name === 'smug') {
    ctx.beginPath(); ctx.moveTo(108, my + 4); ctx.quadraticCurveTo(132, my + 10, 150, my - 6); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(108, my + 2); ctx.lineTo(148, my + 2); ctx.stroke();
  }

  // Sweat drop
  if (name === 'sweat_shock') {
    ctx.fillStyle = '#8AD8FF';
    ctx.strokeStyle = '#2B6E99';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(212, 54);
    ctx.quadraticCurveTo(226, 78, 212, 88);
    ctx.quadraticCurveTo(198, 78, 212, 54);
    ctx.fill(); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAvatar({
  shirt = COLORS.teamA,
  pants = COLORS.pants,
  shoes = COLORS.teamA,
  skin = COLORS.skin,
  hair = 'spiky',
  hairColor = COLORS.hair,
  top = 'hoodie',
  glasses = false,
  face = 'smile',
  scale = 1,
}) {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  const skinMat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.6, metalness: 0 });
  const clothMat = new THREE.MeshStandardMaterial({
    color: shirt,
    roughness: 0.85,
    metalness: 0,
    normalMap: KNIT_NORMAL,
    normalScale: new THREE.Vector2(0.35, 0.35),
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: pants,
    roughness: 0.85,
    metalness: 0,
    normalMap: KNIT_NORMAL,
    normalScale: new THREE.Vector2(0.25, 0.25),
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: shoes, roughness: 0.65, metalness: 0 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#F4F6F8', roughness: 0.7 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.5, metalness: 0 });

  // Torso (center at y = 3.0; legs are 0..2, torso is 2..4, head is 4.1..5.1)
  const torso = new THREE.Group();
  torso.position.set(0, 3.0, 0);
  root.add(torso);

  const torsoMesh = new THREE.Mesh(new RoundedBoxGeometry(2.0, 2.0, 1.0, 3, 0.08), clothMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torso.add(torsoMesh);

  // Clothing details
  if (top === 'hoodie') {
    const pocketMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(shirt).multiplyScalar(0.72),
      roughness: 0.88,
      normalMap: KNIT_NORMAL,
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    const pocket = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.62, 0.04, 2, 0.015), pocketMat);
    pocket.position.set(0, -0.5, 0.5);
    torso.add(pocket);
    for (const sx of [-0.18, 0.18]) {
      const str = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.58, 0.04, 1, 0.01), whiteMat);
      str.position.set(sx, 0.55, 0.5);
      torso.add(str);
    }
  } else if (top === 'jacket') {
    const stripe = new THREE.Mesh(new RoundedBoxGeometry(0.38, 1.92, 0.04, 2, 0.01), whiteMat);
    stripe.position.set(0, 0, 0.5);
    torso.add(stripe);
  } else if (top === 'aunty') {
    // Gold kurta border + brooch badge
    const goldMat = new THREE.MeshStandardMaterial({ color: COLORS.auntyGold, roughness: 0.45, metalness: 0.2 });
    const trim = new THREE.Mesh(new RoundedBoxGeometry(0.14, 1.92, 0.04, 2, 0.01), goldMat);
    trim.position.set(0, 0, 0.5);
    torso.add(trim);
    const brooch = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.16, 0.06, 2, 0.03), goldMat);
    brooch.position.set(-0.48, 0.42, 0.51);
    torso.add(brooch);
  }

  // Neck + Head
  const neck = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.16, 0.5, 2, 0.04), skinMat);
  neck.position.set(0, 1.06, 0);
  torso.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 1.62, 0);
  torso.add(head);

  const headMesh = new THREE.Mesh(new RoundedBoxGeometry(1.0, 1.0, 1.0, 3, 0.08), skinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  head.add(headMesh);

  // Face decal textures
  const faceCache = {};
  for (const fn of FACE_NAMES) {
    faceCache[fn] = drawFaceCanvas(fn, { glasses });
  }
  const faceMat = new THREE.MeshBasicMaterial({ map: faceCache[face], transparent: true });
  const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.92), faceMat);
  facePlane.position.set(0, 0, 0.503);
  head.add(facePlane);

  // Hair styles
  if (hair === 'spiky') {
    const cap = new THREE.Mesh(new RoundedBoxGeometry(1.08, 0.22, 1.08, 2, 0.06), hairMat);
    cap.position.set(0, 0.46, -0.02);
    cap.castShadow = true;
    head.add(cap);
    const back = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.65, 0.28, 2, 0.06), hairMat);
    back.position.set(0, 0.16, -0.44);
    head.add(back);
    for (const sx of [-0.26, 0, 0.26]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 4), hairMat);
      spike.position.set(sx, 0.64, 0.04);
      spike.rotation.y = Math.PI / 4;
      head.add(spike);
    }
  } else if (hair === 'flat') {
    const topSlab = new THREE.Mesh(new RoundedBoxGeometry(1.08, 0.24, 1.08, 2, 0.06), hairMat);
    topSlab.position.set(0, 0.46, -0.02);
    head.add(topSlab);
    const sideL = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.58, 0.85, 2, 0.04), hairMat);
    sideL.position.set(-0.48, 0.16, -0.1);
    head.add(sideL);
    const sideR = sideL.clone();
    sideR.position.x = 0.48;
    head.add(sideR);
    const back = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.72, 0.28, 2, 0.06), hairMat);
    back.position.set(0, 0.14, -0.44);
    head.add(back);
  } else if (hair === 'bun') {
    const topSlab = new THREE.Mesh(new RoundedBoxGeometry(1.08, 0.24, 1.08, 2, 0.06), hairMat);
    topSlab.position.set(0, 0.46, -0.02);
    head.add(topSlab);
    const back = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.72, 0.3, 2, 0.06), hairMat);
    back.position.set(0, 0.14, -0.44);
    head.add(back);
    const bun = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.44, 0.42, 3, 0.14), hairMat);
    bun.position.set(0, 0.26, -0.68);
    head.add(bun);
  }

  // Arms (pivot at shoulder top y = +0.92 inside torso)
  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 1.54, 0.92, 0);
    const sleeve = new THREE.Mesh(new RoundedBoxGeometry(0.96, 1.4, 0.96, 3, 0.08), clothMat);
    sleeve.position.set(0, -0.62, 0);
    sleeve.castShadow = true;
    pivot.add(sleeve);
    const hand = new THREE.Mesh(new RoundedBoxGeometry(0.94, 0.62, 0.94, 3, 0.08), skinMat);
    hand.position.set(0, -1.62, 0);
    hand.castShadow = true;
    pivot.add(hand);
    torso.add(pivot);
    return pivot;
  }
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // Legs (pivot at hip y = 2.0 on root)
  function makeLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.52, 2.0, 0);
    const leg = new THREE.Mesh(new RoundedBoxGeometry(0.94, 1.7, 0.96, 3, 0.08), pantsMat);
    leg.position.set(0, -0.85, 0);
    leg.castShadow = true;
    leg.receiveShadow = true;
    pivot.add(leg);
    const shoe = new THREE.Mesh(new RoundedBoxGeometry(0.96, 0.32, 1.0, 2, 0.06), shoeMat);
    shoe.position.set(0, -1.84, 0.01);
    shoe.castShadow = true;
    pivot.add(shoe);
    const sole = new THREE.Mesh(new RoundedBoxGeometry(0.98, 0.08, 1.02, 1, 0.02), whiteMat);
    sole.position.set(0, -1.96, 0.01);
    pivot.add(sole);
    root.add(pivot);
    return pivot;
  }
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  let currentFace = face;
  function setFace(name) {
    if (faceCache[name] && currentFace !== name) {
      faceMat.map = faceCache[name];
      faceMat.needsUpdate = true;
      currentFace = name;
    }
  }

  function resetPose() {
    torso.position.y = 3.0;
    torso.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    armL.rotation.set(0, 0, 0);
    armR.rotation.set(0, 0, 0);
    legL.rotation.set(0, 0, 0);
    legR.rotation.set(0, 0, 0);
  }

  function applyPose(mode, t, seed = 0) {
    resetPose();
    // Subtle idle breathing + blink
    const breath = 1.0 + 0.008 * Math.sin(t * Math.PI + seed);
    torso.scale.y = breath;
    const blinkCycle = (t + seed * 1.7) % 3.4;
    if (blinkCycle > 3.28 && currentFace !== 'angry_shout' && currentFace !== 'o_mouth' && currentFace !== 'shocked') {
      faceMat.map = faceCache['blink'];
    } else {
      faceMat.map = faceCache[currentFace];
    }

    if (mode === 'walk') {
      const ph = t * Math.PI * 2 * 1.8 + seed;
      const s = Math.sin(ph) * 0.52;
      legL.rotation.x = s;
      legR.rotation.x = -s;
      armL.rotation.x = -s * 0.9;
      armR.rotation.x = s * 0.9;
      torso.position.y = 3.0 + Math.abs(Math.sin(ph)) * 0.05;
    } else if (mode === 'chant') {
      const pump = Math.sin(t * Math.PI * 2 * 3.0 + seed);
      const ang = -2.45 + pump * 0.35; // arms overhead ~140-160 deg
      armL.rotation.x = ang;
      armR.rotation.x = ang;
      armL.rotation.z = 0.18;
      armR.rotation.z = -0.18;
      head.rotation.x = -0.06;
    } else if (mode === 'wave') {
      armR.rotation.z = -2.4 + Math.sin(t * 14) * 0.22;
      armL.rotation.z = 0.08;
    } else if (mode === 'point') {
      armR.rotation.x = -1.4;
      armL.rotation.z = 0.08;
    } else if (mode === 'hold_left') {
      // Holding hand on right side (+x)
      armR.rotation.z = -0.45;
      armL.rotation.z = 2.25 + Math.sin(t * 4) * 0.12;
    } else if (mode === 'hold_right') {
      armL.rotation.z = 0.45;
      armR.rotation.z = -2.25 - Math.sin(t * 4) * 0.12;
    } else if (mode === 'hold_calm_left') {
      armR.rotation.z = -0.42;
      armL.rotation.z = 0.08;
    } else if (mode === 'hold_calm_right') {
      armL.rotation.z = 0.42;
      armR.rotation.z = -0.08;
    } else if (mode === 'dragged') {
      torso.rotation.x = -0.18;
      armL.rotation.x = -0.7;
      armR.rotation.x = -0.7;
      legL.rotation.x = 0.25;
      legR.rotation.x = -0.15;
    } else if (mode === 'stern') {
      armL.rotation.z = 0.12;
      armR.rotation.z = -0.12;
    } else if (mode === 'paint') {
      armR.rotation.x = -2.1 + Math.sin(t * 7) * 0.28;
    }
  }

  return { root, torso, head, armL, armR, legL, legR, setFace, applyPose };
}

function makeDog(collarColor) {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: '#C68B59', roughness: 0.85 });
  const darkFur = new THREE.MeshStandardMaterial({ color: '#9E683B', roughness: 0.85 });
  const collarMat = new THREE.MeshStandardMaterial({ color: collarColor, roughness: 0.5 });

  const body = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.72, 0.72, 3, 0.08), fur);
  body.position.set(0, 0.82, 0);
  body.castShadow = true;
  g.add(body);

  const head = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.64, 0.64, 3, 0.08), fur);
  head.position.set(0.76, 1.15, 0);
  head.castShadow = true;
  g.add(head);

  const snout = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.28, 0.36, 2, 0.05), darkFur);
  snout.position.set(1.14, 1.06, 0);
  g.add(snout);

  const collar = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.78, 0.78, 2, 0.04), collarMat);
  collar.position.set(0.54, 0.86, 0);
  g.add(collar);

  for (const [lx, lz] of [[-0.4, -0.22], [-0.4, 0.22], [0.4, -0.22], [0.4, 0.22]]) {
    const leg = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.55, 0.22, 2, 0.04), fur);
    leg.position.set(lx, 0.28, lz);
    leg.castShadow = true;
    g.add(leg);
  }
  const tail = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.16, 0.16, 2, 0.04), darkFur);
  tail.position.set(-0.78, 1.04, 0);
  tail.rotation.z = 0.6;
  g.add(tail);

  for (const ez of [-0.28, 0.28]) {
    const ear = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.34, 0.14, 2, 0.03), darkFur);
    ear.position.set(0.66, 1.18, ez);
    g.add(ear);
  }
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#111' });
  for (const ez of [-0.16, 0.16]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.08), eyeMat);
    eye.position.set(1.08, 1.24, ez);
    g.add(eye);
  }
  return { root: g, tail, head };
}

// Sign texture generator
function makeSignTexture(mode) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 384;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#EAECEF';
  ctx.fillRect(0, 0, 768, 384);
  ctx.strokeStyle = '#1E242B';
  ctx.lineWidth = 14;
  ctx.strokeRect(18, 18, 732, 348);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (mode === 'MOMO') {
    ctx.font = '900 108px "Noto Sans", "DejaVu Sans", sans-serif';
    ctx.fillStyle = COLORS.teamB;
    ctx.fillText('MOMO', 384, 148);
    ctx.font = '700 44px "Noto Sans", "DejaVu Sans", sans-serif';
    ctx.fillStyle = '#2B333D';
    ctx.fillText('CHOWK', 384, 268);
  } else if (mode === 'NIGHT_PAINT') {
    ctx.font = '900 72px "Noto Sans", "DejaVu Sans", sans-serif';
    ctx.fillStyle = COLORS.teamA;
    ctx.fillText('CHIYA!', 384, 86);
    ctx.font = '900 108px "Noto Sans", "DejaVu Sans", sans-serif';
    ctx.fillStyle = COLORS.teamB;
    ctx.fillText('MOMO', 384, 178);
    // Cyan brush slash crossing out MOMO
    ctx.strokeStyle = COLORS.teamA;
    ctx.lineWidth = 16;
    ctx.beginPath(); ctx.moveTo(150, 198); ctx.lineTo(618, 152); ctx.stroke();
    ctx.font = '700 42px "Noto Sans", "DejaVu Sans", sans-serif';
    ctx.fillStyle = '#2B333D';
    ctx.fillText('CHOWK', 384, 286);
  } else if (mode === 'BOTH') {
    ctx.font = '900 84px "Noto Sans", "DejaVu Sans", sans-serif';
    ctx.fillStyle = COLORS.teamA;
    ctx.fillText('CHIYA', 208, 148);
    ctx.fillStyle = '#2B333D';
    ctx.fillText('-', 384, 148);
    ctx.fillStyle = COLORS.teamB;
    ctx.fillText('MOMO', 562, 148);
    ctx.font = '700 44px "Noto Sans", "DejaVu Sans", sans-serif';
    ctx.fillStyle = '#2B333D';
    ctx.fillText('CHOWK', 384, 268);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShopSignTexture(text, color) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#F2F4F7';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = color;
  ctx.lineWidth = 12;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.fillStyle = color;
  ctx.font = '900 54px "Noto Sans", "DejaVu Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 82);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAsphaltTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2B313C';
  ctx.fillRect(0, 0, 512, 512);
  const rng = mulberry32(404);
  for (let i = 0; i < 4500; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.18)';
    ctx.fillRect(rng() * 512, rng() * 512, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#48B64C';
  ctx.fillRect(0, 0, 512, 512);
  const rng = mulberry32(707);
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(130,235,110,0.14)' : 'rgba(30,95,35,0.12)';
    ctx.fillRect(rng() * 512, rng() * 512, 4, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBrickTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#B89D82';
  ctx.fillRect(0, 0, 512, 512);
  const rng = mulberry32(303);
  const rows = 12, cols = 6;
  const bh = 512 / rows, bw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const shade = 185 + Math.round((rng() - 0.5) * 28);
      ctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.78)}, ${Math.round(shade * 0.6)})`;
      ctx.fillRect(col * bw + off + 3, r * bh + 3, bw - 6, bh - 6);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCrayonDrawingsTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 256);
  ctx.lineCap = 'round';
  // Stick figure + teacup (left)
  ctx.strokeStyle = '#3CB4FF';
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.arc(120, 80, 22, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(120, 102); ctx.lineTo(120, 170); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(85, 130); ctx.lineTo(155, 130); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(120, 170); ctx.lineTo(95, 215); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(120, 170); ctx.lineTo(145, 215); ctx.stroke();
  // Pink heart (center)
  ctx.fillStyle = '#FF5C8A';
  ctx.beginPath();
  ctx.moveTo(256, 148);
  ctx.bezierCurveTo(256, 118, 212, 112, 212, 145);
  ctx.bezierCurveTo(212, 175, 256, 195, 256, 206);
  ctx.bezierCurveTo(256, 195, 300, 175, 300, 145);
  ctx.bezierCurveTo(300, 112, 256, 118, 256, 148);
  ctx.fill();
  // Momo dumpling doodle (right)
  ctx.strokeStyle = '#FF7A45';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.ellipse(385, 155, 42, 28, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(372, 128); ctx.lineTo(385, 115); ctx.lineTo(398, 128); ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Custom 3D grade shader (dim 3D layer to 0.82 so captions pop!)
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uGrade: { value: 0.82 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uGrade;
    varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(c.rgb * uGrade, c.a);
    }
  `,
};

// Build world
const outCanvas = document.getElementById('out');
const outCtx = outCanvas.getContext('2d');
const glCanvas = document.createElement('canvas');
glCanvas.width = W;
glCanvas.height = H;

const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 200);

// Lights
const hemiLight = new THREE.HemisphereLight('#BFD9EA', '#5E7A4C', 0.95);
scene.add(hemiLight);
const keyLight = new THREE.DirectionalLight('#FFF4E5', 2.2);
keyLight.position.set(-14, 22, 14);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -22;
keyLight.shadow.camera.right = 22;
keyLight.shadow.camera.top = 22;
keyLight.shadow.camera.bottom = -22;
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 70;
keyLight.shadow.radius = 4;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);

// Postprocessing
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.2, 0.4, 0.9);
composer.addPass(bloomPass);
const gradePass = new ShaderPass(GradeShader);
composer.addPass(gradePass);
composer.addPass(new OutputPass());

// Sky & Clouds
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    uTop: { value: new THREE.Color('#4C8CB2') },
    uBot: { value: new THREE.Color('#8FAFBD') },
  },
  vertexShader: `varying vec3 vPos; void main(){ vPos=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 uTop; uniform vec3 uBot; varying vec3 vPos; void main(){ float h = clamp((vPos.y+10.0)/60.0, 0.0, 1.0); gl_FragColor = vec4(mix(uBot, uTop, pow(h,0.7)), 1.0); }`,
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(95, 24, 16), skyMat);
scene.add(skyDome);

const cloudsGroup = new THREE.Group();
const cloudMat = new THREE.MeshStandardMaterial({ color: '#F3F7FA', roughness: 0.95 });
for (const [cx, cy, cz, cs] of [[-10, 14, -36, 1.2], [0, 16, -40, 1.4], [11, 13.5, -34, 1.1], [-18, 15, -38, 1.0]]) {
  const cg = new THREE.Group();
  for (const [ox, oy, rx, ry] of [[0, 0, 2.2, 0.9], [-1.3, -0.15, 1.4, 0.7], [1.3, -0.15, 1.4, 0.7]]) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), cloudMat);
    puff.scale.set(rx, ry, 0.9);
    puff.position.set(ox, oy, 0);
    cg.add(puff);
  }
  cg.position.set(cx, cy, cz);
  cg.scale.setScalar(cs);
  cloudsGroup.add(cg);
}
scene.add(cloudsGroup);

// Shared town + showdown sign
const signTextures = {
  MOMO: makeSignTexture('MOMO'),
  NIGHT_PAINT: makeSignTexture('NIGHT_PAINT'),
  BOTH: makeSignTexture('BOTH'),
};
const signGroup = new THREE.Group();
const signFaceMat = new THREE.MeshStandardMaterial({ map: signTextures.MOMO, roughness: 0.7 });
const signPanel = new THREE.Mesh(new RoundedBoxGeometry(9.6, 4.8, 0.36, 2, 0.12), new THREE.MeshStandardMaterial({ color: '#2B333D', roughness: 0.7 }));
signPanel.position.y = 5.4;
signPanel.castShadow = true;
signGroup.add(signPanel);
const signFront = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 4.4), signFaceMat);
signFront.position.set(0, 5.4, 0.19);
signGroup.add(signFront);
for (const px of [-3.4, 3.4]) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 3.6, 12), new THREE.MeshStandardMaterial({ color: '#B0BAC4', roughness: 0.5 }));
  pole.position.set(px, 1.8, 0);
  pole.castShadow = true;
  signGroup.add(pole);
}
signGroup.position.set(0, 0, -16);
scene.add(signGroup);

// SET 1: Town road (HOME_WIDE, CHANT_MCU, FACEOFF_2SHOT, LOW_GAG, NIGHT_SIGN)
const townGroup = new THREE.Group();
scene.add(townGroup);

const grassMat = new THREE.MeshStandardMaterial({ map: makeGrassTexture(), roughness: 0.92 });
const groundGrass = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), grassMat);
groundGrass.rotation.x = -Math.PI / 2;
groundGrass.position.y = -0.02;
groundGrass.receiveShadow = true;
townGroup.add(groundGrass);

// Rolling hills behind sign
for (const [hx, hz, r] of [[-12, -26, 9], [11, -28, 10], [0, -35, 13]]) {
  const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), grassMat);
  hill.scale.set(1.6, 0.52, 1.0);
  hill.position.set(hx, -1.2, hz);
  hill.receiveShadow = true;
  townGroup.add(hill);
}

// Asphalt road
const road = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 42), new THREE.MeshStandardMaterial({ map: makeAsphaltTexture(), roughness: 0.88 }));
road.rotation.x = -Math.PI / 2;
road.position.set(0, 0.0, 2);
road.receiveShadow = true;
townGroup.add(road);

const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 34), new THREE.MeshStandardMaterial({ color: '#EAECEF', roughness: 0.8 }));
centerLine.rotation.x = -Math.PI / 2;
centerLine.position.set(0, 0.01, 4);
centerLine.receiveShadow = true;
townGroup.add(centerLine);

// Team paint splats on asphalt
const splatAMat = new THREE.MeshStandardMaterial({ color: COLORS.teamA, roughness: 0.7 });
const splatBMat = new THREE.MeshStandardMaterial({ color: COLORS.teamB, roughness: 0.7 });
for (const [sx, sz, sr, side] of [[-2.6, 6, 0.7, 'A'], [-3.8, 2.5, 0.9, 'A'], [-1.9, -2.0, 0.65, 'A'], [-3.4, -6.5, 0.8, 'A'],
  [2.6, 6.2, 0.75, 'B'], [3.7, 1.8, 0.85, 'B'], [2.0, -3.2, 0.65, 'B'], [3.5, -7.0, 0.8, 'B']]) {
  const sp = new THREE.Mesh(new THREE.CylinderGeometry(sr, sr, 0.02, 14), side === 'A' ? splatAMat : splatBMat);
  sp.position.set(sx, 0.015, sz);
  sp.receiveShadow = true;
  townGroup.add(sp);
}

// Shop stalls: CHIYA PASAL (left) & MOMO CORNER (right)
function makeShop(x, z, rotY, color, label, addMascot = false) {
  const sg = new THREE.Group();
  const base = new THREE.Mesh(new RoundedBoxGeometry(3.2, 2.4, 3.6, 2, 0.08), new THREE.MeshStandardMaterial({ color: '#DCE3EA', roughness: 0.85 }));
  base.position.y = 1.2;
  base.castShadow = true;
  base.receiveShadow = true;
  sg.add(base);

  const counter = new THREE.Mesh(new RoundedBoxGeometry(1.4, 1.35, 3.2, 2, 0.06), new THREE.MeshStandardMaterial({ color: '#8A4B2A', roughness: 0.8 }));
  counter.position.set(1.6, 0.68, 0);
  counter.castShadow = true;
  sg.add(counter);

  // Striped awning
  for (let i = 0; i < 6; i++) {
    const aw = new THREE.Mesh(
      new RoundedBoxGeometry(2.0, 0.16, 0.56, 1, 0.03),
      new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? color : '#F4F6F8', roughness: 0.7 })
    );
    aw.position.set(1.5, 2.65, -1.4 + i * 0.56);
    aw.rotation.z = -0.26;
    aw.castShadow = true;
    sg.add(aw);
  }

  // Shop sign facing road
  const signBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 0.95),
    new THREE.MeshStandardMaterial({ map: makeShopSignTexture(label, color), roughness: 0.6 })
  );
  signBoard.position.set(1.62, 3.45, 0);
  signBoard.rotation.y = Math.PI / 2;
  sg.add(signBoard);

  // Channel signature detail: tiny golden teacup mascot on CHIYA PASAL counter
  if (addMascot) {
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.13, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: '#F5C438', roughness: 0.35, metalness: 0.3 })
    );
    cup.position.set(1.65, 1.5, 1.1);
    sg.add(cup);
  }

  sg.position.set(x, 0, z);
  sg.rotation.y = rotY;
  return sg;
}
townGroup.add(makeShop(-6.6, -2.5, 0, COLORS.teamA, 'CHIYA PASAL', true));
townGroup.add(makeShop(6.6, -2.5, Math.PI, COLORS.teamB, 'MOMO CORNER', false));
townGroup.add(makeShop(-6.6, 3.0, 0, COLORS.teamA, 'CHIYA MART', false));
townGroup.add(makeShop(6.6, 3.0, Math.PI, COLORS.teamB, 'MOMO FOODS', false));

// Blob trees
function makeTree(x, z) {
  const tg = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 2.6, 10), new THREE.MeshStandardMaterial({ color: '#6E4226', roughness: 0.9 }));
  trunk.position.y = 1.3;
  trunk.castShadow = true;
  tg.add(trunk);
  const leafMat = new THREE.MeshStandardMaterial({ color: '#2CA23C', roughness: 0.85 });
  for (const [lx, ly, lz, lr] of [[0, 3.5, 0, 1.5], [-0.9, 2.8, 0.3, 1.1], [0.9, 2.9, -0.3, 1.15]]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(lr, 14, 10), leafMat);
    b.position.set(lx, ly, lz);
    b.castShadow = true;
    tg.add(b);
  }
  tg.position.set(x, 0, z);
  return tg;
}
townGroup.add(makeTree(-7.5, -10.5));
townGroup.add(makeTree(7.5, -10.5));
townGroup.add(makeTree(-10.5, -18));
townGroup.add(makeTree(10.5, -18));

// Picket fence + dogs (visible only during LOW_GAG)
const dogsGroup = new THREE.Group();
const fenceMat = new THREE.MeshStandardMaterial({ color: '#EEF2F6', roughness: 0.7 });
const rail = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.08, 16, 1, 0.02), fenceMat);
rail.position.set(0, 0.85, 2);
dogsGroup.add(rail);
for (let z = -5; z <= 9; z += 0.55) {
  const post = new THREE.Mesh(new RoundedBoxGeometry(0.08, 1.15, 0.16, 2, 0.02), fenceMat);
  post.position.set(0, 0.58, z);
  post.castShadow = true;
  dogsGroup.add(post);
}
const dogA = makeDog(COLORS.teamA);
dogA.root.position.set(-1.35, 0, 2.5);
dogA.root.rotation.y = 0.22;
dogsGroup.add(dogA.root);
const dogB = makeDog(COLORS.teamB);
dogB.root.position.set(1.35, 0, 2.5);
dogB.root.rotation.y = Math.PI - 0.22;
dogsGroup.add(dogB.root);
dogsGroup.visible = false;
townGroup.add(dogsGroup);

// SET 2: Secret Underpass (SECRET_SPOT, AUTHORITY_FULL, DRAG_WIDE)
const underpassGroup = new THREE.Group();
underpassGroup.visible = false;
scene.add(underpassGroup);

const tileFloor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), new THREE.MeshStandardMaterial({ color: '#D4D9DF', roughness: 0.85 }));
tileFloor.rotation.x = -Math.PI / 2;
tileFloor.receiveShadow = true;
underpassGroup.add(tileFloor);

const brickMat = new THREE.MeshStandardMaterial({ map: makeBrickTexture(), roughness: 0.9 });
const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.5, 22), brickMat);
wallL.position.set(-4.2, 3.75, 0);
wallL.receiveShadow = true;
underpassGroup.add(wallL);

const ceiling = new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, 22), brickMat);
ceiling.position.set(0, 7.5, 0);
ceiling.castShadow = true;
underpassGroup.add(ceiling);

const drawings = new THREE.Mesh(
  new THREE.PlaneGeometry(4.2, 2.1),
  new THREE.MeshBasicMaterial({ map: makeCrayonDrawingsTexture(), transparent: true })
);
drawings.position.set(-3.88, 3.6, 0.0);
drawings.rotation.y = Math.PI / 2;
underpassGroup.add(drawings);

// Grass & trees visible outside underpass exit
const outGrass = new THREE.Mesh(new THREE.PlaneGeometry(80, 40), grassMat);
outGrass.rotation.x = -Math.PI / 2;
outGrass.position.set(0, -0.02, -30);
underpassGroup.add(outGrass);
underpassGroup.add(makeTree(-5, -18));
underpassGroup.add(makeTree(5, -18));
underpassGroup.add(makeTree(0, -21));

// SET 3: Grass Showdown field (ARMIES_MARCH, CROWD_CHANT, HEROES_CENTRE, SIGN_CHANGE, SILENCE_WIDE, CTA_WIDE)
const fieldGroup = new THREE.Group();
fieldGroup.visible = false;
scene.add(fieldGroup);

const fGrass = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), grassMat);
fGrass.rotation.x = -Math.PI / 2;
fGrass.receiveShadow = true;
fieldGroup.add(fGrass);

const lightPath = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 32), new THREE.MeshStandardMaterial({ color: '#C3CED7', roughness: 0.9 }));
lightPath.rotation.x = -Math.PI / 2;
lightPath.position.set(0, 0.015, 2);
lightPath.receiveShadow = true;
fieldGroup.add(lightPath);

for (const [hx, hz, r] of [[-12, -26, 9], [11, -28, 10], [0, -35, 13]]) {
  const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), grassMat);
  hill.scale.set(1.6, 0.52, 1.0);
  hill.position.set(hx, -1.2, hz);
  fieldGroup.add(hill);
}
const bushMat = new THREE.MeshStandardMaterial({ color: '#2CA23C', roughness: 0.88 });
for (const [bx, bz] of [[-7, -14], [7, -14]]) {
  const bush = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 10), bushMat);
  bush.scale.set(1.5, 0.9, 1.1);
  bush.position.set(bx, 0.6, bz);
  bush.castShadow = true;
  fieldGroup.add(bush);
}

// Glowing ground magic pools for SIGN_CHANGE+
const magicGroup = new THREE.Group();
const poolA = new THREE.Mesh(
  new THREE.CircleGeometry(4.2, 32),
  new THREE.MeshBasicMaterial({ color: COLORS.teamAChant, transparent: true, opacity: 0.42 })
);
poolA.rotation.x = -Math.PI / 2;
poolA.position.set(-1.6, 0.03, 0);
magicGroup.add(poolA);
const poolB = new THREE.Mesh(
  new THREE.CircleGeometry(4.2, 32),
  new THREE.MeshBasicMaterial({ color: COLORS.teamBChant, transparent: true, opacity: 0.42 })
);
poolB.rotation.x = -Math.PI / 2;
poolB.position.set(1.6, 0.035, 0);
magicGroup.add(poolB);
magicGroup.visible = false;
fieldGroup.add(magicGroup);

// Cast Avatars
const aarav = makeAvatar({ shirt: COLORS.teamA, shoes: COLORS.teamA, hair: 'spiky', top: 'hoodie', face: 'smile' });
const priya = makeAvatar({ shirt: COLORS.teamB, shoes: COLORS.teamB, hair: 'flat', top: 'jacket', face: 'grin' });
const aunty = makeAvatar({ shirt: COLORS.aunty, shoes: '#22262E', hair: 'bun', top: 'aunty', glasses: true, face: 'stern' });
const chanterA = makeAvatar({ shirt: COLORS.teamA, shoes: COLORS.teamA, hair: 'flat', hairColor: '#B86A2A', top: 'hoodie', face: 'angry_shout' });
const chanterB = makeAvatar({ shirt: COLORS.teamB, shoes: COLORS.teamB, hair: 'spiky', hairColor: '#2B2D30', top: 'hoodie', face: 'angry_shout' });

scene.add(aarav.root, priya.root, aunty.root, chanterA.root, chanterB.root);

// Crowds (left = Team A, right = Team B)
const crowdRng = mulberry32(2026);
const crowdA = [];
const crowdB = [];
for (let i = 0; i < 8; i++) {
  const cA = makeAvatar({
    shirt: i % 2 === 0 ? COLORS.teamA : '#1E88E5',
    shoes: COLORS.teamA,
    hair: i % 3 === 0 ? 'flat' : 'spiky',
    hairColor: i % 4 === 0 ? '#A65C26' : COLORS.hair,
    top: 'hoodie',
    face: 'neutral',
  });
  scene.add(cA.root);
  crowdA.push({ av: cA, seed: crowdRng() * 5 });

  const cB = makeAvatar({
    shirt: i % 2 === 0 ? COLORS.teamB : '#E67E22',
    shoes: COLORS.teamB,
    hair: i % 3 === 0 ? 'spiky' : 'flat',
    hairColor: i % 4 === 0 ? '#7D2E2E' : COLORS.hair,
    top: i % 2 === 0 ? 'jacket' : 'hoodie',
    face: 'neutral',
  });
  scene.add(cB.root);
  crowdB.push({ av: cB, seed: crowdRng() * 5 });
}

function hideAllActors() {
  for (const a of [aarav, priya, aunty, chanterA, chanterB]) {
    a.root.visible = false;
    a.root.rotation.set(0, 0, 0);
  }
  for (const c of [...crowdA, ...crowdB]) {
    c.av.root.visible = false;
    c.av.root.rotation.set(0, 0, 0);
  }
}

function setLighting(preset) {
  if (preset === 'DAY') {
    skyMat.uniforms.uTop.value.set('#4C8CB2');
    skyMat.uniforms.uBot.value.set('#8FAFBD');
    hemiLight.color.set('#BFD9EA');
    hemiLight.groundColor.set('#5E7A4C');
    hemiLight.intensity = 0.95;
    keyLight.color.set('#FFF4E5');
    keyLight.intensity = 2.2;
    keyLight.position.set(-14, 22, 14);
    gradePass.uniforms.uGrade.value = 0.82;
  } else if (preset === 'NIGHT') {
    skyMat.uniforms.uTop.value.set('#050A14');
    skyMat.uniforms.uBot.value.set('#0E1B30');
    hemiLight.color.set('#3A537A');
    hemiLight.groundColor.set('#142018');
    hemiLight.intensity = 0.52;
    keyLight.color.set('#9FB8FF');
    keyLight.intensity = 1.75;
    keyLight.position.set(-6, 16, 12);
    gradePass.uniforms.uGrade.value = 0.85;
  } else if (preset === 'GOLDEN') {
    skyMat.uniforms.uTop.value.set('#6A94A6');
    skyMat.uniforms.uBot.value.set('#F5B885');
    hemiLight.color.set('#FCE0C2');
    hemiLight.groundColor.set('#8C6E58');
    hemiLight.intensity = 1.05;
    keyLight.color.set('#FFC185');
    keyLight.intensity = 2.0;
    keyLight.position.set(10, 10, 14);
    gradePass.uniforms.uGrade.value = 0.85;
  }
}

let TIMELINE = null;
const shakeRng = mulberry32(888);

function updateScene(t) {
  // Find active segment (default to segs[0] for t < segs[0].start)
  const segs = TIMELINE.segments;
  let seg = segs[0];
  for (let i = 0; i < segs.length; i++) {
    if (t >= segs[i].start && (i === segs.length - 1 || t < segs[i + 1].start)) {
      seg = segs[i];
      break;
    }
  }
  const dt = Math.max(0, t - seg.start);
  const segDur = Math.max(0.1, (seg.end - seg.start));
  const p = Math.min(1, dt / segDur);

  // Drifting clouds
  cloudsGroup.position.x = Math.sin(t * 0.05) * 1.2;

  hideAllActors();
  townGroup.visible = false;
  underpassGroup.visible = false;
  fieldGroup.visible = false;
  dogsGroup.visible = false;
  signGroup.visible = true;
  magicGroup.visible = false;

  const shot = seg.shot;

  if (shot === 'HOME_WIDE') {
    setLighting('DAY');
    townGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 45;
    camera.updateProjectionMatrix();
    camera.position.set(0, 6.8, 19.8 - t * 0.35);
    camera.lookAt(0, 2.4, -10);

    const posA = [[-2.4, 1.0], [-3.2, -2.2], [-2.0, -5.5]];
    const posB = [[2.4, 1.0], [3.2, -2.2], [2.0, -5.5]];
    posA.forEach(([x, z], i) => {
      const c = crowdA[i].av;
      c.root.visible = true;
      c.root.position.set(x, 0, z);
      c.root.rotation.set(0, 0.15, 0);
      c.setFace('stern');
      c.applyPose('idle', t, i);
    });
    posB.forEach(([x, z], i) => {
      const c = crowdB[i].av;
      c.root.visible = true;
      c.root.position.set(x, 0, z);
      c.root.rotation.set(0, -0.15, 0);
      c.setFace('stern');
      c.applyPose('idle', t, i + 3);
    });
  } else if (shot === 'CHANT_MCU_A') {
    setLighting('DAY');
    townGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 42;
    camera.updateProjectionMatrix();
    const sx = (shakeRng() - 0.5) * 0.06;
    const sy = (shakeRng() - 0.5) * 0.06;
    camera.position.set(-1.1 + sx, 3.0 + sy, 11.4 - p * 0.9);
    camera.lookAt(-2.8, 3.7, 2.5);

    chanterA.root.visible = true;
    chanterA.root.position.set(-2.5, 0, 3.0);
    chanterA.root.rotation.set(0, 0.25, 0);
    chanterA.setFace('angry_shout');
    chanterA.applyPose('chant', t, 0);
  } else if (shot === 'CHANT_MCU_B') {
    setLighting('DAY');
    townGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 42;
    camera.updateProjectionMatrix();
    const sx = (shakeRng() - 0.5) * 0.06;
    const sy = (shakeRng() - 0.5) * 0.06;
    camera.position.set(1.1 + sx, 3.0 + sy, 11.4 - p * 0.9);
    camera.lookAt(2.8, 3.7, 2.5);

    chanterB.root.visible = true;
    chanterB.root.position.set(2.5, 0, 3.0);
    chanterB.root.rotation.set(0, -0.25, 0);
    chanterB.setFace('angry_shout');
    chanterB.applyPose('chant', t, 1);
  } else if (shot === 'FACEOFF_2SHOT') {
    setLighting('DAY');
    townGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 42;
    camera.updateProjectionMatrix();
    camera.position.set(0, 3.2, 13.8 - dt * 0.25);
    camera.lookAt(0, 3.3, -4);

    chanterA.root.visible = true;
    chanterA.root.position.set(-2.6, 0, 2.6);
    chanterA.root.rotation.set(0, Math.PI / 2 - 0.18, 0);
    chanterA.setFace('angry_shout');
    chanterA.applyPose('chant', t, 0);

    chanterB.root.visible = true;
    chanterB.root.position.set(2.6, 0, 2.6);
    chanterB.root.rotation.set(0, -Math.PI / 2 + 0.18, 0);
    chanterB.setFace('angry_shout');
    chanterB.applyPose('chant', t, 2);
  } else if (shot === 'LOW_GAG') {
    setLighting('DAY');
    townGroup.visible = true;
    dogsGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 45;
    camera.updateProjectionMatrix();
    camera.position.set(-0.35, 1.9, 10.6 - p * 0.8);
    camera.lookAt(0, 1.2, -1.5);
    dogA.tail.rotation.z = 0.6 + Math.sin(t * 25) * 0.35;
    dogB.tail.rotation.z = 0.6 + Math.cos(t * 25) * 0.35;
    dogA.head.position.y = 1.15 + Math.abs(Math.sin(t * 14)) * 0.12;
    dogB.head.position.y = 1.15 + Math.abs(Math.cos(t * 14)) * 0.12;
  } else if (shot === 'NIGHT_SIGN') {
    setLighting('NIGHT');
    townGroup.visible = true;
    signFaceMat.map = signTextures.NIGHT_PAINT;
    camera.fov = 42;
    camera.updateProjectionMatrix();
    camera.position.set(-0.5, 3.3, -2.5 - p * 0.6);
    camera.lookAt(-0.4, 4.1, -16);

    aarav.root.visible = true;
    aarav.root.position.set(-2.6, 0, -14.0);
    aarav.root.rotation.set(0, Math.PI, 0);
    aarav.setFace('smug');
    aarav.applyPose('paint', t, 0);
  } else if (shot === 'INTRO_CU_A') {
    setLighting('DAY');
    townGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 38;
    camera.updateProjectionMatrix();
    camera.position.set(-0.15, 4.1, 6.2 - p * 0.35);
    camera.lookAt(-0.15, 4.05, 0);

    aarav.root.visible = true;
    aarav.root.position.set(-0.15, 0, 0.2);
    aarav.root.rotation.set(0, 0.08, 0);
    aarav.setFace('smile');
    aarav.applyPose('wave', t, 0);
  } else if (shot === 'INTRO_CU_B') {
    setLighting('DAY');
    townGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 38;
    camera.updateProjectionMatrix();
    camera.position.set(0.15, 4.1, 6.2 - p * 0.35);
    camera.lookAt(0.15, 4.05, 0);

    priya.root.visible = true;
    priya.root.position.set(0.15, 0, 0.2);
    priya.root.rotation.set(0, -0.08, 0);
    priya.setFace(p > 0.55 && p < 0.85 ? 'wink' : 'grin');
    priya.applyPose('wave', t, 1);
  } else if (shot === 'SECRET_SPOT') {
    setLighting('GOLDEN');
    underpassGroup.visible = true;
    signGroup.visible = false;
    camera.fov = 45;
    camera.updateProjectionMatrix();
    camera.position.set(2.8, 3.2, 11.4 - p * 0.6);
    camera.lookAt(-1.6, 3.0, 0.8);

    aarav.root.visible = true;
    aarav.root.position.set(-1.6, 0, 2.2);
    aarav.root.rotation.set(0, 0.45, 0);
    aarav.setFace('smile');
    aarav.applyPose('wave', t, 0);

    priya.root.visible = true;
    priya.root.position.set(0.8, 0, 2.4);
    priya.root.rotation.set(0, -0.4, 0);
    priya.setFace('grin');
    priya.applyPose('smile', t, 1);
  } else if (shot === 'AUTHORITY_FULL') {
    setLighting('GOLDEN');
    underpassGroup.visible = true;
    signGroup.visible = false;
    camera.fov = 40;
    camera.updateProjectionMatrix();
    camera.position.set(0, 3.0, 10.8 - p * 0.5);
    camera.lookAt(0, 2.85, 0);

    aunty.root.visible = true;
    aunty.root.position.set(0, 0, 0);
    aunty.setFace('stern');
    aunty.applyPose('stern', t, 0);
  } else if (shot === 'CHANT_MCU_AUNTY') {
    setLighting('GOLDEN');
    underpassGroup.visible = true;
    signGroup.visible = false;
    camera.fov = 42;
    camera.updateProjectionMatrix();
    const sx = (shakeRng() - 0.5) * 0.06;
    const sy = (shakeRng() - 0.5) * 0.06;
    camera.position.set(sx, 3.0 + sy, 7.6 - p * 0.5);
    camera.lookAt(0, 3.8, 0);

    aunty.root.visible = true;
    aunty.root.position.set(0, 0, 0);
    aunty.setFace('angry_shout');
    aunty.applyPose('chant', t, 0);
  } else if (shot === 'DRAG_WIDE') {
    setLighting('GOLDEN');
    underpassGroup.visible = true;
    signGroup.visible = false;
    camera.fov = 43;
    camera.updateProjectionMatrix();
    camera.position.set(0.3, 3.2, 12.8);
    camera.lookAt(0.2, 2.9, 0);

    aunty.root.visible = true;
    aunty.root.position.set(p * 3.0, 0, 1.0);
    aunty.root.rotation.set(0, Math.PI / 2, 0);
    aunty.setFace('stern');
    aunty.applyPose('walk', t, 0);

    priya.root.visible = true;
    priya.root.position.set(p * 3.0 - 1.9, 0, 1.0);
    priya.root.rotation.set(0, Math.PI / 2, 0);
    priya.setFace('worried');
    priya.applyPose('dragged', t, 1);

    aarav.root.visible = true;
    aarav.root.position.set(-2.5, 0, -1.2);
    aarav.root.rotation.set(0, 0.5, 0);
    aarav.setFace('worried');
    aarav.applyPose('idle', t, 2);
  } else if (shot === 'ARMIES_MARCH') {
    setLighting('DAY');
    fieldGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 45;
    camera.updateProjectionMatrix();
    camera.position.set(0, 5.8, 16.8 - p * 0.9);
    camera.lookAt(0, 2.7, -8);

    crowdA.forEach((c, i) => {
      c.av.root.visible = true;
      const row = Math.floor(i / 2);
      const col = i % 2;
      c.av.root.position.set(-3.2 - col * 2.2 + p * 1.1, 0, 3.5 - row * 2.6);
      c.av.root.rotation.set(0, 0.3, 0);
      c.av.setFace('stern');
      c.av.applyPose('walk', t, c.seed);
    });
    crowdB.forEach((c, i) => {
      c.av.root.visible = true;
      const row = Math.floor(i / 2);
      const col = i % 2;
      c.av.root.position.set(3.2 + col * 2.2 - p * 1.1, 0, 3.5 - row * 2.6);
      c.av.root.rotation.set(0, -0.3, 0);
      c.av.setFace('stern');
      c.av.applyPose('walk', t, c.seed);
    });
  } else if (shot === 'CROWD_CHANT') {
    setLighting('DAY');
    fieldGroup.visible = true;
    signFaceMat.map = signTextures.MOMO;
    camera.fov = 45;
    camera.updateProjectionMatrix();
    const sx = (shakeRng() - 0.5) * 0.06;
    const sy = (shakeRng() - 0.5) * 0.06;
    camera.position.set(sx, 4.8 + sy, 15.2 - p * 0.7);
    camera.lookAt(0, 3.1, -8);

    crowdA.forEach((c, i) => {
      c.av.root.visible = true;
      const row = Math.floor(i / 2);
      const col = i % 2;
      c.av.root.position.set(-2.5 - col * 2.2, 0, 3.5 - row * 2.6);
      c.av.root.rotation.set(0, 0.2, 0);
      c.av.setFace('angry_shout');
      c.av.applyPose('chant', t, c.seed);
    });
    crowdB.forEach((c, i) => {
      c.av.root.visible = true;
      const row = Math.floor(i / 2);
      const col = i % 2;
      c.av.root.position.set(2.5 + col * 2.2, 0, 3.5 - row * 2.6);
      c.av.root.rotation.set(0, -0.2, 0);
      c.av.setFace('angry_shout');
      c.av.applyPose('chant', t, c.seed);
    });
  } else if (shot === 'HEROES_CENTRE' || shot === 'SIGN_CHANGE' || shot === 'SILENCE_WIDE' || shot === 'CTA_WIDE') {
    setLighting('DAY');
    fieldGroup.visible = true;
    const isChanged = shot !== 'HEROES_CENTRE' || p > 0.7;
    signFaceMat.map = isChanged ? signTextures.BOTH : signTextures.MOMO;
    if (shot === 'SIGN_CHANGE' || shot === 'CTA_WIDE') {
      magicGroup.visible = true;
      const s = shot === 'SIGN_CHANGE' ? 0.35 + p * 0.85 : 1.15;
      magicGroup.scale.set(s, 1, s);
    }

    camera.fov = 45;
    camera.updateProjectionMatrix();
    if (shot === 'HEROES_CENTRE') {
      camera.position.set(0, 4.4, 15.8 - p * 1.2);
      camera.lookAt(0, 3.2, -6);
    } else if (shot === 'SIGN_CHANGE') {
      camera.position.set(0, 4.6, 15.4 - p * 0.5);
      camera.lookAt(0, 3.5, -9);
    } else {
      camera.position.set(0, 4.8, 17.6 - p * 0.3);
      camera.lookAt(0, 3.4, -8);
    }

    const poseModeA = shot === 'SILENCE_WIDE' ? 'hold_calm_left' : 'hold_left';
    const poseModeB = shot === 'SILENCE_WIDE' ? 'hold_calm_right' : 'hold_right';
    const faceHero = shot === 'SILENCE_WIDE' ? 'smile' : 'grin';

    aarav.root.visible = true;
    aarav.root.position.set(-1.95, 0, 1.5);
    aarav.setFace(faceHero);
    aarav.applyPose(poseModeA, t, 0);

    priya.root.visible = true;
    priya.root.position.set(1.95, 0, 1.5);
    priya.setFace(faceHero);
    priya.applyPose(poseModeB, t, 1);

    aunty.root.visible = true;
    aunty.root.position.set(-4.3, 0, -1.2);
    aunty.setFace(shot === 'SILENCE_WIDE' ? 'o_mouth' : (shot === 'CTA_WIDE' ? 'smile' : 'stern'));
    aunty.applyPose(shot === 'CTA_WIDE' ? 'chant' : 'idle', t, 2);

    crowdA.slice(0, 6).forEach((c, i) => {
      c.av.root.visible = true;
      c.av.root.position.set(-4.3 - (i % 2) * 2.1, 0, -2.8 - Math.floor(i / 2) * 2.4);
      c.av.setFace(shot === 'SILENCE_WIDE' ? 'o_mouth' : (shot === 'CTA_WIDE' ? 'grin' : 'neutral'));
      c.av.applyPose(shot === 'CTA_WIDE' ? 'chant' : 'idle', t, c.seed);
    });
    crowdB.slice(0, 6).forEach((c, i) => {
      c.av.root.visible = true;
      c.av.root.position.set(4.3 + (i % 2) * 2.1, 0, -2.8 - Math.floor(i / 2) * 2.4);
      c.av.setFace(shot === 'SILENCE_WIDE' ? 'o_mouth' : (shot === 'CTA_WIDE' ? 'grin' : 'neutral'));
      c.av.applyPose(shot === 'CTA_WIDE' ? 'chant' : 'idle', t, c.seed);
    });
  } else if (shot === 'TWIST_ECU') {
    setLighting('DAY');
    fieldGroup.visible = true;
    signFaceMat.map = signTextures.BOTH;
    camera.fov = 36;
    camera.updateProjectionMatrix();
    camera.position.set(0, 4.45, 5.2 - p * 0.25);
    camera.lookAt(0, 4.45, 0);

    aunty.root.visible = true;
    aunty.root.position.set(0, 0, 0);
    if (seg.id === 'twist_setup') {
      aunty.setFace(p > 0.72 ? 'o_mouth' : 'neutral');
    } else {
      aunty.setFace(p < 0.65 ? 'o_mouth' : 'smile');
    }
    aunty.applyPose('idle', t, 0);
  }
}

// Draw 2D Captions + CTA card over 3D render
function drawOverlays(t) {
  outCtx.clearRect(0, 0, W, H);
  outCtx.drawImage(glCanvas, 0, 0);

  // Active segment
  const segs = TIMELINE.segments;
  let activeSeg = null;
  for (const s of segs) {
    if (t >= s.start && t <= s.end + 0.08) {
      activeSeg = s;
      break;
    }
  }

  // CTA top card during CTA_WIDE
  if (activeSeg && activeSeg.shot === 'CTA_WIDE') {
    outCtx.save();
    outCtx.textAlign = 'center';
    outCtx.textBaseline = 'middle';
    outCtx.lineJoin = 'round';

    outCtx.font = '900 38px "Noto Sans", "DejaVu Sans", sans-serif';
    outCtx.strokeStyle = '#111418';
    outCtx.lineWidth = 10;
    outCtx.strokeText('COMMENT', W / 2, 235);
    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillText('COMMENT', W / 2, 235);

    // "CHIYA or MOMO"
    outCtx.font = '900 76px "Noto Sans", "DejaVu Sans", sans-serif';
    const parts = [
      { txt: 'CHIYA ', color: COLORS.teamAChant },
      { txt: 'or ', color: '#FFFFFF' },
      { txt: 'MOMO', color: COLORS.teamBChant },
    ];
    const widths = parts.map(pt => outCtx.measureText(pt.txt).width);
    const totalW = widths.reduce((a, b) => a + b, 0);
    let cx = W / 2 - totalW / 2;
    outCtx.textAlign = 'left';
    parts.forEach((pt, idx) => {
      outCtx.lineWidth = 14;
      outCtx.strokeText(pt.txt, cx, 315);
      outCtx.fillStyle = pt.color;
      outCtx.fillText(pt.txt, cx, 315);
      cx += widths[idx];
    });

    outCtx.textAlign = 'center';
    outCtx.font = '900 32px "Noto Sans", "DejaVu Sans", sans-serif';
    outCtx.lineWidth = 9;
    outCtx.strokeText('MOST COMMENTS WINS PART 2', W / 2, 385);
    outCtx.fillStyle = '#F8C92A';
    outCtx.fillText('MOST COMMENTS WINS PART 2', W / 2, 385);
    outCtx.restore();
  }

  // Find active caption chunk
  let activeChunk = null;
  for (const s of segs) {
    for (const ch of s.chunks) {
      if (t >= ch.start && t <= ch.end + 0.04) {
        activeChunk = ch;
      }
    }
  }

  if (activeChunk) {
    outCtx.save();
    outCtx.font = '700 52px "Noto Sans", "Segoe UI", "DejaVu Sans", sans-serif';
    outCtx.textBaseline = 'middle';
    outCtx.textAlign = 'left';

    const spaceW = outCtx.measureText(' ').width;
    const wordWidths = activeChunk.words.map(w => outCtx.measureText(w.word).width);
    const textW = wordWidths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, activeChunk.words.length - 1);

    const padX = 22;
    const boxH = 78;
    const boxW = textW + padX * 2;
    const boxX = (W - boxW) / 2;
    const boxY = Math.round(H * 0.69) - boxH / 2; // 1325 - 39 = 1286

    // Rounded dark box (#141619 at 92%)
    outCtx.fillStyle = 'rgba(20, 22, 25, 0.92)';
    outCtx.beginPath();
    outCtx.roundRect(boxX, boxY, boxW, boxH, 12);
    outCtx.fill();

    let wx = boxX + padX;
    const wy = boxY + boxH / 2 + 2;
    activeChunk.words.forEach((wObj, idx) => {
      let col = '#FCFFFF';
      if (activeChunk.chant === 'A') {
        col = COLORS.teamAChant;
      } else if (activeChunk.chant === 'B') {
        col = COLORS.teamBChant;
      } else {
        const isCurrent = t >= wObj.start && t <= wObj.end;
        if (wObj.color && (isCurrent || t >= wObj.start)) {
          col = wObj.color;
        } else if (isCurrent) {
          col = '#F8F30C';
        }
      }
      outCtx.fillStyle = col;
      outCtx.fillText(wObj.word, wx, wy);
      wx += wordWidths[idx] + spaceW;
    });
    outCtx.restore();
  }
}

window.REEL = {
  ready: false,
  renderFrame(i) {
    const t = i / TIMELINE.fps;
    updateScene(t);
    composer.render();
    drawOverlays(t);
  },
  grab() {
    return outCanvas.toDataURL('image/png');
  },
};

fetch('/timeline.json')
  .then(r => r.json())
  .then(data => {
    TIMELINE = data;
    window.TIMELINE = data;
    window.REEL.totalFrames = data.total_frames;
    window.REEL.fps = data.fps;
    window.REEL.ready = true;
  })
  .catch(err => { console.log('TIMELINE LOAD FAILED', err.message); });

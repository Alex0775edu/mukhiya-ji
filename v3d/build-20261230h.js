import * as THREE from './vendor/three.module.min.js';

/* ---------------- renderer, sky, light ---------------- */
const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

// a soft vignette and a hair of warmth over the canvas: the cheapest grade there is, no draw calls
{
  const vig = document.createElement('div');
  vig.setAttribute('aria-hidden', 'true');
  vig.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:0;background:radial-gradient(ellipse 120% 92% at 50% 38%, rgba(0,0,0,0) 44%, rgba(26,15,6,.13) 100%),linear-gradient(180deg, rgba(255,198,124,.04), rgba(0,0,0,0) 42%)';
  document.body.insertBefore(vig, document.getElementById('topbar'));
}


const SUN_DIR = new THREE.Vector3(0.50, 0.342, 0.80).normalize();   // ~20 deg elevation, west-north-west
const scene = new THREE.Scene();
const HORIZON = 0xdfc7a6;                 // the sky sits on this colour, so the ground melts into it
scene.fog = new THREE.FogExp2(HORIZON, 0.0092);

const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 400);

// sky: a real gradient with a sun disc and a drifting cloud deck, so the horizon is not a flat wall
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {
    top:    { value: new THREE.Color(0x2f6aa8) },
    mid:    { value: new THREE.Color(HORIZON) },
    bot:    { value: new THREE.Color(0xb08f68) },
    sunCol: { value: new THREE.Color(0xffe9c4) },
    sunDir: { value: SUN_DIR.clone() },
    time:   { value: 0 }
  },
  vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform vec3 top, mid, bot, sunCol, sunDir;
    uniform float time;
    varying vec3 vP;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vnoise(vec2 p){
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    float fbm(vec2 p){ float v = 0.0, a = 0.55; for (int i = 0; i < 3; i++){ v += a * vnoise(p); p *= 2.07; a *= 0.5; } return v; }
    void main(){
      vec3 d = normalize(vP);
      float h = d.y;
      vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h, 0.0, 1.0), 0.34)) : mix(mid, bot, pow(clamp(-h, 0.0, 1.0), 0.6));
      vec3 sd = normalize(sunDir);
      float s = max(dot(d, sd), 0.0);
      float haze = exp(-max(h, 0.0) * 13.0);
      c = mix(c, mid, haze * 0.72);
      if (h > 0.16){
        vec2 uv = d.xz / max(h, 0.22) * 0.34 + vec2(time * 0.0035, time * 0.0012);
        float f = smoothstep(0.58, 0.90, fbm(uv * 1.25));
        float lit = smoothstep(0.15, 0.65, fbm(uv * 1.25 + sd.xz * 0.20));
        vec3 cc = mix(vec3(0.86, 0.85, 0.88), vec3(1.0, 0.98, 0.93), lit);
        c = mix(c, cc, f * smoothstep(0.16, 0.45, h) * 0.9);
      }
      c += sunCol * pow(s, 900.0) * 5.0;
      c += vec3(1.0, 0.74, 0.45) * pow(s, 24.0) * 0.32;
      c += vec3(1.0, 0.82, 0.58) * pow(s, 4.0) * 0.07;
      gl_FragColor = vec4(c, 1.0);
    }`
});
// radius 240, not 300: the shader only reads the direction, so the dome's size is invisible,
// but a 300 m dome sits only 19 m inside the camera's 400 m far plane from a map corner and
// clips to black there. 240 keeps ~80 m of margin at every corner of the 120 m map.
scene.add(new THREE.Mesh(new THREE.SphereGeometry(240, 32, 20), skyMat));


// a low sun: 20 degrees up, warm, so every wall gets a long shadow and one lit face
const sun = new THREE.DirectionalLight(0xffd0a0, 3.35);
sun.position.copy(SUN_DIR).multiplyScalar(90);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -46; sun.shadow.camera.right = 46;
sun.shadow.camera.top = 46; sun.shadow.camera.bottom = -46;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 180;
sun.shadow.bias = -0.0006;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xa6c6ec, 0x7d5c3c, 0.66));   // sky bounce above, warm ground bounce below
scene.add(new THREE.AmbientLight(0x4a5f80, 0.18));                // cool fill so shade reads blue against warm sun

/* ---------------- procedural textures (drawn here, nothing downloaded) ---------------- */
function canvasTex(size, draw, rep){
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (rep) t.repeat.set(rep[0], rep[1]);
  return t;
}
function noise(g, s, n, dark, light, maxR){
  for (let i = 0; i < n; i++){
    g.fillStyle = Math.random() > 0.5 ? dark : light;
    const r = 0.5 + Math.random() * (maxR || 3);
    g.beginPath(); g.arc(Math.random()*s, Math.random()*s, r, 0, Math.PI*2); g.fill();
  }
}
function drawPlaster(g, s){
  g.fillStyle = '#cbb28c'; g.fillRect(0, 0, s, s);
  noise(g, s, 5200, 'rgba(150,124,92,.22)', 'rgba(226,212,186,.28)', 3);
  // hand-smoothed patches
  for (let i = 0; i < 26; i++){
    g.fillStyle = Math.random() > 0.5 ? 'rgba(196,176,144,.35)' : 'rgba(158,134,100,.25)';
    g.beginPath();
    g.ellipse(Math.random()*s, Math.random()*s, 18 + Math.random()*60, 12 + Math.random()*40, Math.random()*3, 0, Math.PI*2);
    g.fill();
  }
  // damp rising up from the ground
  const grd = g.createLinearGradient(0, s, 0, s*0.55);
  grd.addColorStop(0, 'rgba(96,78,52,.45)'); grd.addColorStop(1, 'rgba(96,78,52,0)');
  g.fillStyle = grd; g.fillRect(0, s*0.55, s, s*0.45);
  // hairline cracks
  g.strokeStyle = 'rgba(96,78,54,.35)'; g.lineWidth = 1;
  for (let i = 0; i < 9; i++){
    let x = Math.random()*s, y = Math.random()*s;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++){ x += (Math.random()-0.5)*34; y += Math.random()*26; g.lineTo(x, y); }
    g.stroke();
  }
}
function drawBrick(g, s){
  g.fillStyle = '#8d5a44'; g.fillRect(0, 0, s, s);
  const bh = s/16, bw = s/8;
  for (let row = 0; row < 16; row++){
    const off = (row % 2) ? bw/2 : 0;
    for (let col = -1; col < 9; col++){
      const x = col*bw + off, y = row*bh;
      const t = 0.82 + Math.random()*0.3;
      g.fillStyle = 'rgb(' + Math.round(150*t) + ',' + Math.round(88*t) + ',' + Math.round(64*t) + ')';
      g.fillRect(x+1.5, y+1.5, bw-3, bh-3);
    }
  }
  g.strokeStyle = 'rgba(196,182,158,.55)'; g.lineWidth = 2;
  for (let row = 0; row <= 16; row++){ g.beginPath(); g.moveTo(0, row*bh); g.lineTo(s, row*bh); g.stroke(); }
  noise(g, s, 2600, 'rgba(60,40,28,.16)', 'rgba(230,214,190,.12)', 2);
  const grd = g.createLinearGradient(0, s, 0, s*0.6);
  grd.addColorStop(0, 'rgba(70,56,38,.40)'); grd.addColorStop(1, 'rgba(70,56,38,0)');
  g.fillStyle = grd; g.fillRect(0, s*0.6, s, s*0.4);
}
function drawTile(g, s){
  g.fillStyle = '#8a4b38'; g.fillRect(0, 0, s, s);
  const rows = 14, rh = s/rows;
  for (let r = 0; r < rows; r++){
    const off = (r % 2) ? s/16 : 0;
    for (let c = -1; c < 9; c++){
      const t = 0.8 + Math.random()*0.34;
      g.fillStyle = 'rgb(' + Math.round(146*t) + ',' + Math.round(78*t) + ',' + Math.round(58*t) + ')';
      g.beginPath();
      g.ellipse(c*s/8 + off + s/16, r*rh + rh/2, s/16 - 1, rh/2 - 0.5, 0, 0, Math.PI*2);
      g.fill();
    }
    g.strokeStyle = 'rgba(60,34,24,.35)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, r*rh); g.lineTo(s, r*rh); g.stroke();
  }
  noise(g, s, 2000, 'rgba(50,30,20,.18)', 'rgba(240,220,200,.10)', 2);
}
function drawThatch(g, s){
  g.fillStyle = '#a08148'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 2600; i++){
    const x = Math.random()*s, y = Math.random()*s, len = 10 + Math.random()*26;
    g.strokeStyle = 'rgba(' + (120 + Math.random()*90|0) + ',' + (96 + Math.random()*70|0) + ',' + (52 + Math.random()*40|0) + ',.5)';
    g.lineWidth = 1 + Math.random();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random()-0.5)*6, y + len); g.stroke();
  }
}
function drawDirt(g, s){
  g.fillStyle = '#a08a63'; g.fillRect(0, 0, s, s);
  noise(g, s, 9000, 'rgba(130,108,74,.20)', 'rgba(214,198,164,.18)', 2.5);
  for (let i = 0; i < 240; i++){
    g.fillStyle = 'rgba(96,80,56,.35)';
    g.beginPath(); g.arc(Math.random()*s, Math.random()*s, 1 + Math.random()*2.2, 0, Math.PI*2); g.fill();
  }
  for (let i = 0; i < 90; i++){
    g.strokeStyle = 'rgba(120,116,70,.35)'; g.lineWidth = 1.4;
    const x = Math.random()*s, y = Math.random()*s;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random()-0.5)*5, y - 4 - Math.random()*5); g.stroke();
  }
}

function drawWash(g, s){
  g.fillStyle = '#e7dfcc'; g.fillRect(0, 0, s, s);
  // lime brushed on by hand: soft streaks, never an even coat
  for (let i = 0; i < 420; i++){
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,250,238,.16)' : 'rgba(196,182,158,.10)';
    g.beginPath(); g.ellipse(Math.random()*s, Math.random()*s, 30 + Math.random()*90, 3 + Math.random()*8, Math.random()*0.5 - 0.25, 0, Math.PI*2); g.fill();
  }
  // worn back through to the mud underneath
  for (let i = 0; i < 26; i++){
    const x = Math.random()*s, y = Math.random()*s, r = 14 + Math.random()*46;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(176,150,110,.34)'); grd.addColorStop(1, 'rgba(176,150,110,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, Math.PI*2); g.fill();
  }
  const grd = g.createLinearGradient(0, s, 0, s*0.62);
  grd.addColorStop(0, 'rgba(104,88,64,.38)'); grd.addColorStop(1, 'rgba(104,88,64,0)');
  g.fillStyle = grd; g.fillRect(0, s*0.62, s, s*0.38);
  noise(g, s, 3000, 'rgba(150,134,108,.14)', 'rgba(255,252,244,.16)', 2);
}
function drawCloth(g, s){
  g.fillStyle = '#b09a72'; g.fillRect(0, 0, s, s);
  const n = 16, w = s/n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++){
    const t = 0.86 + Math.random()*0.26;
    g.fillStyle = 'rgb(' + Math.round(176*t) + ',' + Math.round(154*t) + ',' + Math.round(114*t) + ')';
    g.fillRect(i*w + 0.5, j*w + 0.5, w - 1, w - 1);
  }
  // the red and cream tape a charpai is woven from
  for (const [col, alpha, count] of [['#8a3b28', 0.45, 6], ['#e8ddc4', 0.30, 6]]){
    g.globalAlpha = alpha; g.fillStyle = col;
    for (let i = 0; i < count; i++) g.fillRect(0, Math.random()*s, s, 3 + Math.random()*6);
  }
  g.globalAlpha = 1;
  noise(g, s, 2200, 'rgba(90,74,50,.18)', 'rgba(226,214,190,.14)', 2);
}
function drawStone(g, s){
  g.fillStyle = '#6f6a60'; g.fillRect(0, 0, s, s);
  const n = 4, w = s/n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++){
    const t = 0.82 + Math.random()*0.36;
    g.fillStyle = 'rgb(' + Math.round(126*t) + ',' + Math.round(120*t) + ',' + Math.round(108*t) + ')';
    g.fillRect(i*w + 2 + Math.random()*3, j*w + 2 + Math.random()*3, w - 5 - Math.random()*4, w - 5 - Math.random()*4);
  }
  noise(g, s, 4000, 'rgba(60,56,48,.20)', 'rgba(190,184,170,.14)', 2);
}

/* ---------------- materials ---------------- */
const TEX = {
  plaster: canvasTex(512, drawPlaster, [2, 2]),
  brick: canvasTex(512, drawBrick, [3, 2]),
  tile: canvasTex(512, drawTile, [7, 7]),
  thatch: canvasTex(512, drawThatch, [5, 5]),
  dirt: canvasTex(512, drawDirt, [26, 26]),
  mud: canvasTex(512, (g, s) => {
    g.fillStyle = '#c4b295'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4200; i++){
      g.fillStyle = Math.random() > 0.5 ? 'rgba(150,132,102,.20)' : 'rgba(224,212,188,.20)';
      g.beginPath(); g.arc(Math.random()*s, Math.random()*s, 0.6 + Math.random()*3.2, 0, Math.PI*2); g.fill();
    }
    for (let i = 0; i < 18; i++){
      g.strokeStyle = 'rgba(120,102,74,.16)'; g.lineWidth = 1 + Math.random()*2;
      let x = Math.random()*s, y = Math.random()*s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 4; k++){ x += (Math.random()-0.5)*60; y += (Math.random()-0.5)*40; g.lineTo(x, y); }
      g.stroke();
    }
  }, [3, 3]),
  wash:  canvasTex(512, drawWash, [2, 2]),
  cloth: canvasTex(256, drawCloth, [1, 1]),
  stone: canvasTex(512, drawStone, [3, 3])
};
const M = {
  wall:   new THREE.MeshStandardMaterial({ map: TEX.plaster, bumpMap: TEX.plaster, bumpScale: 0.09, roughness: 0.97 }),
  plaster:new THREE.MeshStandardMaterial({ map: TEX.plaster, bumpMap: TEX.plaster, bumpScale: 0.06, roughness: 0.95, color: 0xf0e6d2 }),
  brick:  new THREE.MeshStandardMaterial({ map: TEX.brick, bumpMap: TEX.brick, bumpScale: 0.12, roughness: 0.94, color: 0xd8c8b6 }),
  tile:   new THREE.MeshStandardMaterial({ map: TEX.tile, bumpMap: TEX.tile, bumpScale: 0.1, roughness: 0.88 }),
  thatch: new THREE.MeshStandardMaterial({ map: TEX.thatch, bumpMap: TEX.thatch, bumpScale: 0.14, roughness: 1.0 }),
  thatchDark: new THREE.MeshStandardMaterial({ map: TEX.thatch, color: 0x5b4a33, bumpMap: TEX.thatch, bumpScale: 0.14, roughness: 1.0 }),
  thatchRoof: new THREE.MeshStandardMaterial({ map: TEX.thatch, color: 0xa08a63, bumpMap: TEX.thatch, bumpScale: 0.16, roughness: 1.0 }),
  mud:    new THREE.MeshStandardMaterial({ map: TEX.mud, bumpMap: TEX.mud, bumpScale: 0.04, roughness: 0.99, color: 0xcfc0a4 }),
  wood:   new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.9 }),
  metal:  new THREE.MeshStandardMaterial({ color: 0x6d7376, roughness: 0.55, metalness: 0.45 }),
  trunk:  new THREE.MeshStandardMaterial({ color: 0x5f4327, roughness: 0.95 }),
  leaf:   new THREE.MeshStandardMaterial({ color: 0x40542c, roughness: 0.95, flatShading: true }),
  leaf2:  new THREE.MeshStandardMaterial({ color: 0x4b6134, roughness: 0.95, flatShading: true }),
  skin:   new THREE.MeshStandardMaterial({ color: 0x8f6140, roughness: 0.82 }),
  kurta:  new THREE.MeshStandardMaterial({ color: 0xe0d6bc, roughness: 0.95 }),
  // sleeves sit a shade under the kurta: the same near-white as the torso made the arm read as
  // a flat panel beside the back, with no shading to say "round limb"
  sleeve: new THREE.MeshStandardMaterial({ color: 0xc3b28f, roughness: 0.95 }),
  dhoti:  new THREE.MeshStandardMaterial({ color: 0xefe9d8, roughness: 0.95 }),
  gamchha:new THREE.MeshStandardMaterial({ color: 0x9c4326, roughness: 0.95 }),
  gamchhaDark:new THREE.MeshStandardMaterial({ color: 0x6f2c17, roughness: 0.98 }),
  water:  new THREE.MeshStandardMaterial({ color: 0x5f7c88, roughness: 0.18, metalness: 0.15 }),
  wash:   new THREE.MeshStandardMaterial({ map: TEX.wash, bumpMap: TEX.wash, bumpScale: 0.05, roughness: 0.96 }),
  stone:  new THREE.MeshStandardMaterial({ map: TEX.stone, bumpMap: TEX.stone, bumpScale: 0.08, roughness: 0.95 }),
  cloth:  new THREE.MeshStandardMaterial({ map: TEX.cloth, bumpMap: TEX.cloth, bumpScale: 0.02, roughness: 1 })
};


/* ---------------- the ground: one painted map, 120 x 120 m ---------------- */
const SIZE = 120;
function paintGround(){
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const g = c.getContext('2d');
  const rnd = (() => { let s = 4711; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  g.fillStyle = '#9c8760'; g.fillRect(0, 0, 2048, 2048);
  // broad tonal patches first: a lane is never one colour, it is a map of where water stood
  for (let i = 0; i < 260; i++){
    const x = rnd()*2048, y = rnd()*2048, r = 60 + rnd()*190;
    g.fillStyle = rnd() > 0.5 ? 'rgba(96,80,52,.11)' : 'rgba(186,170,134,.10)';
    g.beginPath(); g.ellipse(x, y, r, r * (0.45 + rnd()*0.8), rnd()*3, 0, Math.PI*2); g.fill();
  }
  // damp: darker, soft-edged, where the ground stays wet
  for (let i = 0; i < 90; i++){
    const x = rnd()*2048, y = rnd()*2048, r = 26 + rnd()*90;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(64,52,34,.20)'); grd.addColorStop(1, 'rgba(64,52,34,0)');
    g.fillStyle = grd;
    g.beginPath(); g.ellipse(x, y, r, r * (0.5 + rnd()*0.7), rnd()*3, 0, Math.PI*2); g.fill();
  }
  // fine grain over everything
  for (let i = 0; i < 26000; i++){
    const x = rnd()*2048, y = rnd()*2048, r = 1 + rnd()*7;
    g.fillStyle = rnd() > 0.5 ? 'rgba(108,90,60,.20)' : 'rgba(198,180,146,.18)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI*2); g.fill();
  }
  // worn patches and dry grass, heavier near the lane where feet and carts go
  for (let i = 0; i < 900; i++){
    const x = rnd()*2048, y = rnd()*2048, r = 6 + rnd()*26;
    g.fillStyle = rnd() > 0.45 ? 'rgba(118,102,72,.22)' : 'rgba(200,184,150,.22)';
    g.beginPath(); g.ellipse(x, y, r, r * (0.4 + rnd()*0.7), rnd()*3, 0, Math.PI*2); g.fill();
  }
  // low scrub and grass patches
  for (let i = 0; i < 300; i++){
    const x = rnd()*2048, y = rnd()*2048, r = 14 + rnd()*46;
    g.fillStyle = rnd() > 0.4 ? 'rgba(112,120,74,.22)' : 'rgba(132,134,86,.16)';
    g.beginPath(); g.ellipse(x, y, r, r*(0.5 + rnd()*0.5), rnd()*3, 0, Math.PI*2); g.fill();
  }
  const W = (x) => (x + SIZE/2) / SIZE * 2048;   // world x -> px
  const H = (z) => (z + SIZE/2) / SIZE * 2048;   // world z -> px
  // fields
  const plots = [
    [-52,-52,-14,-18,'#8d9560'], [6,-54,50,-22,'#a09a63'], [-56,-6,-22,16,'#7f8a55'],
    [-4,20,44,50,'#93975f'], [16,-14,44,8,'#858f5c'], [-52,26,-24,50,'#9a9a66']
  ];
  for (const [x1,z1,x2,z2,col] of plots){
    g.save();
    g.beginPath();
    g.moveTo(W(x1), H(z1));
    g.lineTo(W(x2) + (rnd()-0.5)*40, H(z1) + (rnd()-0.5)*30);
    g.lineTo(W(x2), H(z2));
    g.lineTo(W(x1) + (rnd()-0.5)*40, H(z2));
    g.closePath();
    g.fillStyle = col; g.fill();
    g.clip();
    g.strokeStyle = 'rgba(70,62,40,.16)'; g.lineWidth = 2;
    for (let y = H(z1); y < H(z2); y += 26){ g.beginPath(); g.moveTo(W(x1)-40, y); g.lineTo(W(x2)+40, y+6); g.stroke(); }
    g.restore();
    g.strokeStyle = 'rgba(74,62,40,.35)'; g.lineWidth = 3;
    g.strokeRect(W(x1), H(z1), W(x2)-W(x1), H(z2)-H(z1));
  }
  // pond
  g.fillStyle = '#6f8892';
  g.beginPath(); g.ellipse(W(-38), H(38), 150, 105, -0.2, 0, Math.PI*2); g.fill();
  g.strokeStyle = 'rgba(60,76,82,.5)'; g.lineWidth = 6; g.stroke();
  // kaccha lanes
  const lane = (pts, w, col) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(W(pts[0][0]), H(pts[0][1]));
    for (let i = 1; i < pts.length; i++) g.lineTo(W(pts[i][0]), H(pts[i][1]));
    g.stroke();
  };
  lane([[-60,18],[-20,14],[0,12],[20,15],[60,20]], 116, '#a9926a');
  lane([[0,34],[0,12],[0,-6],[0,-34]], 112, '#b09a72');
  lane([[0,12],[-18,24],[-34,34]], 84, '#ab956e');
  lane([[0,-6],[22,-2],[40,6]], 84, '#ab956e');
  g.strokeStyle = 'rgba(126,110,78,.13)'; g.lineWidth = 10;
  for (const off of [-58, 58]){ g.beginPath(); g.moveTo(W(0)+off, H(34)); g.lineTo(W(0)+off, H(-34)); g.stroke(); }
  // packed ruts: a dark groove with a lighter lip either side
  const rut = (x0, y0, x1, y1, w) => {
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(228,214,184,.16)'; g.lineWidth = w + 7;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.strokeStyle = 'rgba(104,88,62,.32)'; g.lineWidth = w;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  };
  rut(W(0)-26, H(32), W(0)-26, H(-30), 5);
  rut(W(0)+26, H(32), W(0)+26, H(-30), 5);
  // hoof prints down the lane, and a tyre track crossing it
  for (let i = 0; i < 300; i++){
    const z = 30 - rnd() * 62, x = (rnd() - 0.5) * 8.4;
    g.fillStyle = 'rgba(96,80,56,.22)';
    g.beginPath(); g.ellipse(W(x), H(z), 2.2, 1.4, rnd() * 3, 0, Math.PI*2); g.fill();
  }
  for (let i = 0; i < 60; i++){
    const z = 26 - i * 0.95;
    g.fillStyle = 'rgba(88,74,52,.15)';
    g.fillRect(W(-1.6 + Math.sin(i * 0.4) * 0.5), H(z), 4, 3);
    g.fillRect(W(1.4 + Math.sin(i * 0.4) * 0.5), H(z), 4, 3);
  }
  // a fine gravel grain over the whole plan, so no patch reads as flat colour
  for (let i = 0; i < 14000; i++){
    const x = rnd()*2048, y = rnd()*2048, r = 0.6 + rnd()*1.5;
    g.fillStyle = rnd() > 0.55 ? 'rgba(86,74,54,.24)' : 'rgba(186,172,140,.13)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI*2); g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(SIZE, SIZE, 1, 1),
  new THREE.MeshStandardMaterial({ map: paintGround(), bumpMap: TEX.dirt, bumpScale: 0.11, roughness: 0.98, metalness: 0, color: 0xd8cdb6 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);


function box(w, h, d, mat, x, y, z, cast){
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = cast !== false; m.receiveShadow = true;
  return m;
}

/* a village house: plinth, walls, deep eaves, a gable roof, a door and windows */
function makeHouse(x, z, w, d, rotY, opts){
  const pick = Math.abs(Math.round(x * 3 + z * 5)) % 4;
  const dfltWall = pick === 0 ? M.wash : (pick === 1 ? M.wall : (pick === 2 ? M.plaster : M.mud));
  const o = Object.assign({ wall: dfltWall, roof: M.tile, h: 2.95, plinth: 0.32, veranda: false }, opts || {});
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY || 0;

  g.add(box(w + 0.55, o.plinth, d + 0.55, M.mud, 0, o.plinth/2, 0));
  const walls = box(w, o.h, d, o.wall, 0, o.plinth + o.h/2, 0);
  g.add(walls);

  const rise = Math.min(w, d) * 0.30;
  const slabLen = Math.sqrt((d/2)*(d/2) + rise*rise) + 0.75;
  for (const s of [-1, 1]){
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 1.1, 0.14, slabLen), o.roof);
    slab.position.set(0, o.plinth + o.h + rise/2 - 0.04, s * (d/4));
    slab.rotation.x = s * Math.atan2(rise, d/2);
    slab.castShadow = true; slab.receiveShadow = true;
    g.add(slab);
  }
  g.add(box(w + 1.2, 0.16, 0.26, o.roof, 0, o.plinth + o.h + rise - 0.02, 0));
  // gable ends in mud
  for (const s of [-1, 1]){
    const tri = new THREE.Shape();
    tri.moveTo(-w/2, 0); tri.lineTo(w/2, 0); tri.lineTo(0, rise); tri.closePath();
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: false }), o.wall);
    m.position.set(0, o.plinth + o.h - 0.02, s * (d/2) - (s > 0 ? 0.12 : 0));
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  // door with a frame and a dark inside
  g.add(box(1.16, 2.12, 0.06, M.wood, 0, o.plinth + 1.06, d/2 + 0.02, false));
  g.add(box(0.98, 1.96, 0.05, new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 1 }), 0, o.plinth + 0.98, d/2 + 0.05, false));
  // two windows
  for (const wx of [-w*0.32, w*0.32]){
    g.add(box(0.86, 0.9, 0.05, M.wood, wx, o.plinth + 1.62, d/2 + 0.02, false));
    g.add(box(0.7, 0.74, 0.04, new THREE.MeshStandardMaterial({ color: 0x231a12, roughness: 1 }), wx, o.plinth + 1.62, d/2 + 0.045, false));
  }
  // a veranda slab on posts, for the houses that have one
  if (o.veranda){
    const vd = 1.7;
    g.add(box(w + 1.0, 0.12, vd, M.plaster, 0, o.plinth + 2.28, d/2 + vd/2));
    for (const px of [-w*0.42, w*0.42]){
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 2.2, 8), M.wood);
      post.position.set(px, o.plinth + 1.1, d/2 + vd - 0.2);
      post.castShadow = true; g.add(post);
    }
  }
  solidFromFootprint(x, z, w + 0.55, d + 0.55, rotY, 0.12);
  return g;
}

function makeHut(x, z, r, rotY){
  solidCircle(x, z, r * 0.95);
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = rotY || 0;
  g.add(box(r*1.7, 1.9, r*1.7, M.wall, 0, 0.95, 0));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(r*1.45, 1.5, 6), M.thatch);
  roof.position.y = 2.6; roof.castShadow = true; roof.receiveShadow = true;
  g.add(roof);
  g.add(box(0.8, 1.5, 0.08, M.wood, 0, 0.75, r*0.85));
  return g;
}

function makeTree(x, z, s){
  solidCircle(x, z, 0.42 * (s || 1));
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16*s, 0.26*s, 2.6*s, 7), M.trunk);
  trunk.position.y = 1.3*s; trunk.castShadow = true; trunk.receiveShadow = true;
  g.add(trunk);
  const blobs = [[0, 3.1, 0, 1.5], [-0.9, 2.7, 0.3, 1.05], [0.85, 2.8, -0.35, 1.0], [0.1, 2.6, 0.9, 0.9]];
  blobs.forEach((b, i) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(b[3]*s, 0), i % 2 ? M.leaf2 : M.leaf);
    m.position.set(b[0]*s, b[1]*s, b[2]*s);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  });
  return g;
}

/* the chaupal: a raised platform, four posts, a thatch shade, the neem behind it */
// the day-7 card says the thatch blew away, so the roof is kept addressable: the same card can
// take it off and put it back instead of telling a story the player can see is false
const chaupalRoof = { slabs: [], ridge: null, debris: null };
function setChaupalRoof(intact){
  chaupalRoof.slabs.forEach(sl => { sl.visible = !!intact; });
  if (chaupalRoof.ridge) chaupalRoof.ridge.visible = !!intact;
  if (chaupalRoof.debris) chaupalRoof.debris.visible = !intact;
}
function makeChaupal(x, z){
  // walkable: the platform is a step up, not a wall (see groundAt)
  for (const px of [-3.8, 3.8]) for (const pz of [-2.5, 2.5]) solidCircle(x + px, z + pz, 0.22);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(box(9, 0.55, 6.4, M.mud, 0, 0.275, 0));
  for (const px of [-3.8, 3.8]) for (const pz of [-2.5, 2.5]){
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 3.0, 8), M.wood);
    p.position.set(px, 2.0, pz); p.castShadow = true; g.add(p);
  }
  for (const side of [-1, 1]){
    const slab = new THREE.Mesh(new THREE.BoxGeometry(9.9, 0.42, 3.9), M.thatchRoof);
    slab.position.set(0, 3.62, side * 1.62);
    slab.rotation.x = side * 0.34;
    slab.castShadow = true; slab.receiveShadow = true; g.add(slab);
    chaupalRoof.slabs.push(slab);
    // the underside is its own darker board: a single lit slab reads as a plank in the sky
    const under = box(9.86, 0.10, 3.84, M.thatchDark, 0, -0.20, 0);
    under.rotation.x = side * 0.34;
    slab.add(under);
    // a dark eave board: without it the thatch reads as a paper-thin slab from down the lane
    const eave = box(9.9, 0.13, 0.18, M.wood, 0, 2.94, side * 3.44, false);
    g.add(eave);
    const batten = box(9.9, 0.07, 0.09, M.wood, 0, 3.22, side * 2.35, false);
    g.add(batten);
  }
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 9.9, 6), M.thatch);
  ridge.rotation.z = Math.PI/2; ridge.position.y = 4.22; g.add(ridge);
  chaupalRoof.ridge = ridge;
  // what a blown-away roof leaves behind: bundles of thatch on the platform, shown with the damage
  const debris = new THREE.Group();
  for (const [dx, dz, ry, len] of [[-2.6, -1.5, 0.42, 2.6], [-0.9, 0.9, -0.68, 2.0], [2.0, -0.7, 1.05, 2.2]]){
    const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, 0.8), M.thatch);
    b.position.set(dx, 0.67, dz); b.rotation.y = ry;
    b.castShadow = true; b.receiveShadow = true; debris.add(b);
  }
  debris.visible = false;
  chaupalRoof.debris = debris;
  g.add(debris);
  // worn flagstones on the platform: knees and years of sitting polish them
  for (let i = 0; i < 8; i++){
    const st = box(2.0, 0.08, 1.5, M.stone, -3.2 + (i % 4) * 2.1, 0.57, -1.9 + Math.floor(i / 4) * 2.4, false);
    st.rotation.y = ((i % 3) - 1) * 0.04;
    g.add(st);
  }
  // a low mud parapet along the platform edge
  for (const dz of [-3.2, 3.2]) g.add(box(9.0, 0.28, 0.12, M.mud, 0, 0.69, dz));
  g.add(makeTree(-6.4, 1.5, 1.25));
  return g;
}

function makeHandpump(x, z){
  solidCircle(x, z, 0.55);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(box(1.6, 0.18, 1.6, M.plaster, 0, 0.09, 0));
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.35, 8), M.metal);
  body.position.y = 0.85; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.22, 8), M.metal);
  head.position.y = 1.6; head.rotation.z = Math.PI/2; head.castShadow = true; g.add(head);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6), M.metal);
  handle.position.set(-0.35, 1.62, 0); handle.rotation.z = 0.5; handle.castShadow = true; g.add(handle);
  return g;
}

function makePole(x, z){
  solidCircle(x, z, 0.2);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 6.4, 7), M.wood);
  p.position.y = 3.2; p.castShadow = true; g.add(p);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 0.1), M.wood);
  arm.position.y = 6.0; arm.castShadow = true; g.add(arm);
  return g;
}

function makeWire(a, b, sag){
  const pts = [];
  for (let i = 0; i <= 12; i++){
    const t = i/12;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    const y = a.y + (b.y - a.y) * t - Math.sin(Math.PI * t) * sag;
    pts.push(new THREE.Vector3(x, y, z));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x2a2318, transparent: true, opacity: 0.75 }));
}


/* ---------------- village props ---------------- */
function makeCharpai(x, z, rot){
  // a charpai is knee-high: solid, so he walks round it instead of through the weave
  solidFromFootprint(x, z, 1.9, 0.93, rot || 0, 0.06);
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = rot || 0;
  const frame = new THREE.MeshStandardMaterial({ color: 0x7a5734, roughness: 0.9 });
  for (const dz of [-0.42, 0.42]) g.add(box(1.9, 0.08, 0.09, frame, 0, 0.42, dz));
  for (const dx of [-0.92, 0.92]) g.add(box(0.09, 0.08, 0.93, frame, dx, 0.42, 0));
  for (const dx of [-0.9, 0.9]) for (const dz of [-0.42, 0.42]) g.add(box(0.09, 0.42, 0.09, frame, dx, 0.21, dz));
  // woven top
  const weave = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.03, 0.86), M.cloth);
  weave.position.y = 0.45; weave.receiveShadow = true; g.add(weave);
  return g;
}
function makeHaystack(x, z, s){
  solidCircle(x, z, 1.15 * (s || 1));
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1*s, 2.2*s, 9), M.thatch);
  cone.position.y = 1.1*s; cone.castShadow = true; cone.receiveShadow = true; g.add(cone);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9*s, 1.0*s, 0.35*s, 9), M.thatch);
  base.position.y = 0.17*s; base.castShadow = true; g.add(base);
  return g;
}
function makeCart(x, z, rot){
  solidFromFootprint(x, z, 2.5, 1.5, rot || 0, 0.1);
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot || 0;
  const wood = new THREE.MeshStandardMaterial({ color: 0x6f5030, roughness: 0.92 });
  g.add(box(2.0, 0.12, 1.1, wood, 0, 0.62, 0));
  for (const dz of [-0.55, 0.55]) g.add(box(2.0, 0.36, 0.07, wood, 0, 0.80, dz));
  for (const dx of [-0.95, 0.95]) g.add(box(0.07, 0.36, 1.1, wood, dx, 0.80, 0));
  for (const dz of [-0.6, 0.6]){
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.09, 14), wood);
    wheel.rotation.x = Math.PI/2; wheel.position.set(0.15, 0.42, dz);
    wheel.castShadow = true; g.add(wheel);
  }
  for (const dz of [-0.35, 0.35]){
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), wood);
    shaft.rotation.z = Math.PI/2.3; shaft.position.set(-1.5, 0.55, dz); g.add(shaft);
  }
  return g;
}
function makeWell(x, z){
  solidCircle(x, z, 1.0);
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.9, 0.75, 16), M.brick);
  ring.position.y = 0.37; ring.castShadow = true; ring.receiveShadow = true; g.add(ring);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.8, 16), new THREE.MeshStandardMaterial({ color: 0x1b1510, roughness: 1 }));
  inner.position.y = 0.38; g.add(inner);
  for (const dx of [-0.7, 0.7]){ const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6), M.wood); p.position.set(dx, 1.5, 0); p.castShadow = true; g.add(p); }
  g.add(box(1.6, 0.08, 0.08, M.wood, 0, 2.25, 0));
  return g;
}

// low scrub: patchy clumps of dull green, the way an unwatered village edge grows
function scatterGrass(){
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x6d7444, roughness: 1, flatShading: true });
  const N = 430;
  const inst = new THREE.InstancedMesh(geo, mat, N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  for (let i = 0; i < N; i++){
    const cx = (Math.random() - 0.5) * 104, cz = (Math.random() - 0.5) * 104;
    const x = cx + (Math.random() - 0.5) * 7, z = cz + (Math.random() - 0.5) * 7;
    const s = 0.28 + Math.random() * 0.55;
    pos.set(x, s * 0.35, z);
    q.setFromAxisAngle(new THREE.Vector3(0,1,0), Math.random() * Math.PI);
    sc.set(s, s * (0.3 + Math.random() * 0.35), s * (0.8 + Math.random() * 0.4));
    m.compose(pos, q, sc);
    inst.setMatrixAt(i, m);
  }
  inst.castShadow = true; inst.receiveShadow = true;
  return inst;
}


/* ---------------- draw-call diet: bake the static village into one mesh per material ---------------- */
function mergeGeos(list){
  let vCount = 0, iCount = 0;
  for (const g of list){
    vCount += g.attributes.position.count;
    iCount += g.index ? g.index.count : g.attributes.position.count;
  }
  const hasCol = list.length > 0 && list.every(g => g.attributes.color);
  const col = hasCol ? new Float32Array(vCount * 3) : null;
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2);
  const idx = new Uint32Array(iCount);
  let vo = 0, io = 0;
  for (const g of list){
    const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
    pos.set(pa.array, vo * 3);
    if (na) nor.set(na.array, vo * 3);
    if (ua) uv.set(ua.array, vo * 2);
    if (hasCol){ const ca = g.attributes.color; if (ca) col.set(ca.array, vo * 3); }
    if (g.index){
      const ia = g.index.array;
      for (let i = 0; i < ia.length; i++) idx[io + i] = ia[i] + vo;
      io += ia.length;
    } else {
      for (let i = 0; i < pa.count; i++) idx[io + i] = vo + i;
      io += pa.count;
    }
    vo += pa.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (hasCol) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
// same-looking materials built inline still merge together: key on what they look like
function matKey(m){
  return [m.type, m.color ? m.color.getHexString() : '', m.map ? m.map.uuid : '-',
          m.roughness, m.metalness, m.flatShading ? 'f' : ''].join('|');
}
function mergeStatic(root){
  root.updateMatrixWorld(true);
  const groups = new Map();
  const drop = [];
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const k = matKey(o.material);
    if (!groups.has(k)) groups.set(k, { mat: o.material, geos: [] });
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    groups.get(k).geos.push(g);
    drop.push(o);
  });
  const baked = new THREE.Group();
  baked.name = 'village-baked';
  for (const { mat, geos } of groups.values()){
    const m = new THREE.Mesh(mergeGeos(geos), mat);
    m.castShadow = true; m.receiveShadow = true;
    baked.add(m);
  }
  drop.forEach(o => { if (o.parent) o.parent.remove(o); });
  return baked;
}

/* ---------------- solids: what the mukhiya cannot walk through ---------------- */
const SOLID_BOXES = [], SOLID_CIRCLES = [];
function solidBox(cx, cz, hx, hz){ SOLID_BOXES.push({ x: cx, z: cz, hx, hz }); }
function solidCircle(x, z, r){ SOLID_CIRCLES.push({ x, z, r }); }
// a rotated footprint, taken as its world-aligned bounds: cheap and never lets him inside
function solidFromFootprint(x, z, w, d, rotY, pad){
  const c = Math.abs(Math.cos(rotY || 0)), s = Math.abs(Math.sin(rotY || 0));
  solidBox(x, z, (c * w + s * d) / 2 + (pad || 0), (s * w + c * d) / 2 + (pad || 0));
}

/* ---------------- ground litter, and life around the lane ---------------- */
const MAT_ROCK = new THREE.MeshStandardMaterial({ color: 0x83796a, roughness: 1, flatShading: true });
const MAT_STICK = new THREE.MeshStandardMaterial({ color: 0x6b5638, roughness: 1 });
const MAT_GRASS_A = new THREE.MeshStandardMaterial({ color: 0x7b8450, roughness: 1, flatShading: true });
const MAT_GRASS_B = new THREE.MeshStandardMaterial({ color: 0x93945c, roughness: 1, flatShading: true });

function instanceAll(geo, mat, list){
  const inst = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  list.forEach((a, i) => {
    p.set(a[0], a[1], a[2]);
    q.setFromAxisAngle(up, a[6] || 0);
    sc.set(a[3], a[4], a[5]);
    m.compose(p, q, sc);
    inst.setMatrixAt(i, m);
  });
  inst.castShadow = true; inst.receiveShadow = true;
  return inst;
}

// stones, sticks and rubble: enough scatter that the dust has something in it
function makeLitter(){
  const g = new THREE.Group();
  const rocks = [], sticks = [], tuftsA = [], tuftsB = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < 260; i++){
    const x = rnd(-46, 46), z = rnd(-46, 46);
    if (Math.abs(x) < 5.0 && z > -26) continue;              // keep the lane clear
    const s = rnd(0.05, 0.17);
    rocks.push([x, s * 0.6, z, s, s * rnd(0.5, 0.9), s * rnd(0.7, 1.2), rnd(0, 6.28)]);
  }
  for (let i = 0; i < 170; i++){
    const x = rnd(-40, 40), z = rnd(-40, 40);
    if (Math.abs(x) < 5.0 && z > -26) continue;
    sticks.push([x, 0.03, z, rnd(0.02, 0.05), 0.03, rnd(0.35, 1.1), rnd(0, 6.28)]);
  }
  // grass grows where water sits: along the wall feet and the lane edges
  const seeds = [];
  for (let i = 0; i < 90; i++) seeds.push([rnd(-44, 44), rnd(-40, 40)]);
  for (let i = 0; i < 320; i++){
    const s0 = seeds[i % seeds.length];
    const x = s0[0] + rnd(-2.6, 2.6), z = s0[1] + rnd(-2.6, 2.6);
    if (Math.abs(x) < 4.1 && z > -26 && z < 22) continue;
    const s = rnd(0.16, 0.42);
    (i % 3 === 0 ? tuftsA : tuftsB).push([x, s * 0.22, z, s, s * rnd(0.22, 0.4), s * rnd(0.8, 1.3), rnd(0, 6.28)]);
  }
  for (let i = 0; i < 60; i++){
    const s = rnd(0.04, 0.1);
    rocks.push([rnd(-4.6, 4.6), s * 0.5, rnd(-20, 30), s, s * rnd(0.5, 0.8), s * rnd(0.7, 1.2), rnd(0, 6.28)]);
  }
  for (let i = 0; i < 90; i++){
    const s = rnd(0.05, 0.13);
    rocks.push([rnd(-4.2, 4.2), s * 0.45, rnd(6, 26), s, s * rnd(0.4, 0.7), s * rnd(0.8, 1.3), rnd(0, 6.28)]);
  }
  g.add(instanceAll(new THREE.DodecahedronGeometry(1, 0), MAT_ROCK, rocks));
  g.add(instanceAll(new THREE.BoxGeometry(1, 1, 1), MAT_STICK, sticks));
  g.add(instanceAll(new THREE.IcosahedronGeometry(1, 0), MAT_GRASS_A, tuftsA));
  g.add(instanceAll(new THREE.IcosahedronGeometry(1, 0), MAT_GRASS_B, tuftsB));
  return g;
}

// cow dung cakes slapped on a wall to dry, and a stack of them
function makeDungCakes(x, z, rotY){
  // ankle-high patties: steppable, so no solid
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY || 0;
  const cake = new THREE.MeshStandardMaterial({ color: 0x6d5a3c, roughness: 1 });
  for (let i = 0; i < 6; i++){
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 10), cake);
    d.rotation.x = Math.PI / 2;
    d.position.set(-0.55 + i * 0.22, 1.28 + (i % 2) * 0.02, 0.02);
    d.castShadow = true; g.add(d);
  }
  for (let i = 0; i < 4; i++){
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 10), cake);
    d.position.set(0.55, 0.05 + i * 0.055, 0.3 + (i % 2) * 0.04);
    d.rotation.z = Math.PI / 2; d.castShadow = true; g.add(d);
  }
  return g;
}

function makeClothesline(x, z, rotY){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY || 0;
  for (const px of [-2.1, 2.1]){
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 2.3, 7), M.wood);
    p.position.set(px, 1.15, 0); p.castShadow = true; g.add(p);
  }
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 4.2, 4), MAT_STICK);
  rope.rotation.z = Math.PI / 2; rope.position.y = 2.2; g.add(rope);
  const cloths = [0xc9bda4, 0x9d5f52, 0xb9b39a, 0x6f7d8a];
  cloths.forEach((c, i) => {
    const cl = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.86, 0.03),
      new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
    cl.position.set(-1.6 + i * 1.05, 1.76, 0.01);
    cl.rotation.z = (Math.random() - 0.5) * 0.06;
    cl.castShadow = true; g.add(cl);
  });
  return g;
}

function makeCycle(x, z, rotY){
  solidCircle(x, z, 0.45);
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY || 0;
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2b2c, roughness: 0.7, metalness: 0.3 });
  for (const px of [-0.55, 0.55]){
    const w = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.028, 6, 18), dark);
    w.position.set(px, 0.33, 0); w.castShadow = true; g.add(w);
  }
  const tube = (x1, y1, x2, y2) => {
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 6), dark);
    t.position.set((x1 + x2) / 2, (y1 + y2) / 2, 0);
    t.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
    t.castShadow = true; g.add(t);
  };
  tube(-0.55, 0.33, -0.05, 0.62); tube(-0.05, 0.62, 0.42, 0.62);
  tube(0.42, 0.62, 0.55, 0.33); tube(-0.55, 0.33, 0.05, 0.33); tube(0.05, 0.33, -0.05, 0.62);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.1), dark);
  seat.position.set(-0.1, 0.72, 0); g.add(seat);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 6), dark);
  bar.rotation.x = Math.PI / 2; bar.position.set(0.42, 0.74, 0); g.add(bar);
  g.rotation.z = 0.06;
  return g;
}

function makeGoat(x, z, rotY, tint){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY || 0;
  const coat = new THREE.MeshStandardMaterial({ color: tint || 0xd8cfbe, roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x5a4a38, roughness: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.4, 0.34), coat);
  body.position.y = 0.56; body.castShadow = true; g.add(body);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.2), coat);
  neck.position.set(0.42, 0.72, 0); neck.rotation.z = -0.4; neck.castShadow = true; g.add(neck);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.18), coat);
  head.position.set(0.55, 0.85, 0); head.castShadow = true; g.add(head);
  for (const s of [-1, 1]){
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.16, 5), dark);
    horn.position.set(0.6, 0.98, s * 0.05); horn.rotation.z = -0.3; g.add(horn);
  }
  for (const dx of [-0.3, 0.28]) for (const dz of [-0.12, 0.12]){
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.4, 6), coat);
    leg.position.set(dx, 0.2, dz); leg.castShadow = true; g.add(leg);
  }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.06), coat);
  tail.position.set(-0.4, 0.68, 0); tail.rotation.z = 0.5; g.add(tail);
  return g;
}

function makeHen(x, z, rotY){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY || 0;
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xb08050, roughness: 1 }));
  body.scale.set(1.25, 1, 0.9); body.position.y = 0.2; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xa06f45, roughness: 1 }));
  head.position.set(0.15, 0.33, 0); head.castShadow = true; g.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.07, 5),
    new THREE.MeshStandardMaterial({ color: 0xc9a35a, roughness: 0.8 }));
  beak.position.set(0.23, 0.33, 0); beak.rotation.z = -Math.PI / 2; g.add(beak);
  const comb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x9b3b32, roughness: 0.9 }));
  comb.position.set(0.15, 0.4, 0); g.add(comb);
  for (const dz of [-0.04, 0.04]){
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 5), MAT_STICK);
    leg.position.set(0, 0.07, dz); g.add(leg);
  }
  return g;
}

function makeDog(x, z, rotY){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY || 0;
  const fur = new THREE.MeshStandardMaterial({ color: 0xb59a72, roughness: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, 0.24), fur);
  body.position.y = 0.4; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.2), fur);
  head.position.set(0.36, 0.52, 0); head.castShadow = true; g.add(head);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.12), fur);
  snout.position.set(0.5, 0.47, 0); g.add(snout);
  for (const s of [-1, 1]){
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.03), fur);
    ear.position.set(0.32, 0.63, s * 0.08); ear.rotation.x = s * 0.3; g.add(ear);
  }
  for (const dx of [-0.22, 0.2]) for (const dz of [-0.08, 0.08]){
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.3, 6), fur);
    leg.position.set(dx, 0.15, dz); leg.castShadow = true; g.add(leg);
  }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.3, 6), fur);
  tail.position.set(-0.36, 0.5, 0); tail.rotation.z = 1.0; g.add(tail);
  return g;
}

/* ---------------- the village ---------------- */
const village = new THREE.Group();
scene.add(village);

// a raised mud platform under a tree, where the men sit and the day is argued out
function makeChabutara(x, z, w, d){
  // walkable: a 0.42 m step up, handled by groundAt
  const g = new THREE.Group(); g.position.set(x, 0, z);
  g.add(box(w, 0.42, d, M.mud, 0, 0.21, 0));
  g.add(box(w + 0.14, 0.1, d + 0.14, M.mud, 0, 0.45, 0));
  for (const sx of [-1, 1]) g.add(box(0.16, 0.5, d, M.mud, sx * w / 2, 0.25, 0));
  return g;
}

/* ---------------- the village: one lane, houses either side ---------------- */
// [x, z, width, depth, rotY, wall material, veranda]
const houses = [
  // west side, doors onto the lane
  [-8.4, 15.0, 7.0, 5.2,  Math.PI/2, 'plaster', true],
  [-9.0, 6.6, 6.4, 5.6,  Math.PI/2, 'wall',    false],
  [-8.5, -1.0, 7.4, 5.0,  Math.PI/2, 'brick',   true],
  [-9.4, -9.2, 6.6, 5.4,  Math.PI/2, 'wall',   false],
  [-8.9, -16.6, 7.0, 5.0, Math.PI/2, 'plaster', false],
  // east side
  [8.6, 16.4, 6.6, 5.4,  -Math.PI/2, 'wall',    false],
  [9.2, 8.0, 7.2, 5.0,  -Math.PI/2, 'plaster', true],
  [8.4, 0.6, 6.4, 5.6,   -Math.PI/2, 'brick',   false],
  [9.5, -7.6, 7.0, 5.2, -Math.PI/2, 'wall',    false],
  [8.7, -15.2, 6.8, 5.0, -Math.PI/2, 'plaster', true],
  // the second row, seen over the roofs and through the gaps
  [-16, 10, 6.6, 5.0, Math.PI/2 + 0.06, 'brick', false],
  [-17, -6, 7.0, 5.2, Math.PI/2 - 0.05, 'wall',  false],
  [16, 12, 7.0, 5.2, -Math.PI/2 - 0.04, 'wall',  false],
  [17, -4, 6.4, 5.0, -Math.PI/2 + 0.05, 'plaster', false],
  [-12, -27, 7.2, 5.2, 0.10, 'wall',  false],
  [12, -26, 6.8, 5.0, -0.08, 'brick', false]
];
for (const [x, z, w, d, rot, mat, veranda] of houses){
  village.add(makeHouse(x, z, w, d, rot, { wall: M[mat], roof: M.tile, veranda: !!veranda }));
}

// low mud courtyard walls, filling some of the gaps between houses
function makeCourtyardWall(x, z, len, rotY, h){
  solidFromFootprint(x, z, len, 0.4, rotY, 0.05);
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY || 0;
  g.add(box(len, h || 1.15, 0.22, M.mud, 0, (h || 1.15) / 2, 0));
  g.add(box(len + 0.1, 0.1, 0.3, M.mud, 0, (h || 1.15) + 0.05, 0));
  return g;
}
village.add(makeCourtyardWall(-6.9, 11.0, 3.4, Math.PI/2, 1.1));
village.add(makeCourtyardWall(7.2, 12.0, 3.0, Math.PI/2, 1.0));
village.add(makeCourtyardWall(-7.2, -5.2, 4.0, Math.PI/2, 1.2));
village.add(makeCourtyardWall(7.4, -11.4, 3.6, Math.PI/2, 1.15));
village.add(makeCourtyardWall(-7.0, -13.0, 2.8, Math.PI/2, 1.0));

// thatch huts tucked into the gaps
village.add(makeHut(-12.5, 1.6, 2.2, 0.3));
village.add(makeHut(12.8, 4.2, 2.0, -0.4));
village.add(makeHut(-13.0, -20.0, 2.3, 0.15));
village.add(makeHut(-30, 24, 2.4, 0.4));
village.add(makeHut(28, -30, 2.2, -0.3));

/* ---------------- the lane's life: tapri, walkers, hens, a dog ---------------- */
const ambient = new THREE.Group();
scene.add(ambient);

function makeChaiTapri(x, z){
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const mud = M.mud, wood = M.wood, metal = M.metal;
  g.add(box(2.6, 0.18, 1.5, mud, 0, 0.09, 0));                     // the low mud platform
  g.add(box(2.8, 0.06, 1.7, M.thatch, 0, 0.21, 0));                // the mat
  for (const dz of [-1.25, 1.25]){                                  // two benches
    g.add(box(2.0, 0.07, 0.34, wood, 0, 0.44, dz));
    for (const dx of [-0.85, 0.85]) g.add(box(0.09, 0.44, 0.28, wood, dx, 0.22, dz));
  }
  g.add(box(0.55, 0.42, 0.55, mud, 0, 0.21, 0.95));                // the stove
  const kettle = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), metal);
  kettle.position.set(0, 0.52, 0.95); kettle.scale.set(1, 0.85, 1); g.add(kettle);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.18, 6), metal);
  spout.position.set(0.14, 0.56, 0.95); spout.rotation.z = -0.7; g.add(spout);
  for (let i = 0; i < 4; i++){                                      // glasses on the bench
    const gl = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.075, 6), metal);
    gl.position.set(-0.7 + i * 0.22, 0.51, -0.55); g.add(gl);
  }
  for (const px of [-1.25, 1.25]) g.add(box(0.09, 2.1, 0.09, wood, px, 1.05, 1.2));  // shade posts
  const shade = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.08, 2.4), M.thatch);
  shade.position.set(0, 2.16, 0.6); shade.rotation.x = -0.12; shade.castShadow = true; g.add(shade);
  bakeChildren(g);
  return g;
}
ambient.add(makeChaiTapri(4.9, 12.6));
solidFromFootprint(4.9, 12.6, 2.6, 1.5, 0, 0.05);

// a villager who walks the lane on his own business
function bakeSolid(v){
  bakeChildren(v);                      // one mesh per material, no separate limbs
  v.userData.legL = null; v.userData.legR = null;
  v.userData.armL = null; v.userData.armR = null;
  return v;
}
function makeWalker(key, ax, az, bx, bz){
  const v = bakeSolid(makeVillager(key));
  v.position.set(ax, 0, az);
  v.userData.walk = { ax, az, bx, bz, t: 0, dir: 1, speed: 1.15, bob: 0 };
  ambient.add(v);
  return v;
}
let walkers = [];

// two men going at each other by the tapri: you can walk between them and settle it
const ARGUE = { a: null, b: null, t: 0, turn: 0, done: false, cool: 0,
  at: [5.0, 14.6], lines: [
    'हमरा खेत के पानी तोहरे खेत में जाला, का करब?',
    'पानी तोहरा नइखे, नहर के बा!',
    'त बोलु का, मुखिया जी के जिम्मा?',
    'मुखिया जी से बोलब, देखी का होला!'
  ] };
function startArgument(){
  ARGUE.a = bakeSolid(makeVillager('ramdin')); ARGUE.a.position.set(3.0, 0, 14.9);
  ARGUE.b = bakeSolid(makeVillager('jangli')); ARGUE.b.position.set(6.9, 0, 14.2);
  ARGUE.a.rotation.y = Math.atan2(ARGUE.b.position.x - ARGUE.a.position.x, ARGUE.b.position.z - ARGUE.a.position.z);
  ARGUE.b.rotation.y = Math.atan2(ARGUE.a.position.x - ARGUE.b.position.x, ARGUE.a.position.z - ARGUE.b.position.z);
  ambient.add(ARGUE.a); ambient.add(ARGUE.b);
}
// built once the whole module is ready (makeVillager reads constants declared further down)

function updateArgument(dt){
  if (ARGUE.done || !ARGUE.a) return;
  ARGUE.t += dt;
  // they bicker only when the mukhiya is close enough to hear it, and never over a card or a job
  const argDist = Math.hypot(player.x - ARGUE.at[0], player.z - ARGUE.at[1]);
  const inEarshot = argDist < 13 && G.mode === 'play' && !G.task && document.getElementById('card').hidden;
  if (ARGUE.t > 9 && inEarshot){
    ARGUE.t = 0;
    const li = ARGUE.turn % ARGUE.lines.length;
    const who = ARGUE.turn % 2 === 0 ? ARGUE.a : ARGUE.b;   // even lines are the older man's, odd the younger's
    ARGUE.turn++;
    const line = ARGUE.lines[li];
    speak(line, 'ramdin', 'arg' + (li + 1), 0);
    elToast.textContent = line;
    elToast.hidden = false;
    { const t = elToast.textContent; setTimeout(() => { if (elToast.textContent === t) elToast.hidden = true; }, 2400); }
    if (who.userData.armR){
      who.userData.armR.rotation.x = -0.5;
      setTimeout(() => { if (who.userData.armR) who.userData.armR.rotation.x = 0; }, 300);
    }
  }
  const dx = player.x - ARGUE.at[0], dz = player.z - ARGUE.at[1];
  const near = Math.hypot(dx, dz) < 2.3 && !G.task && document.getElementById('card').hidden && G.mode === 'play';
  if (near){
    elAct.hidden = false;
    elActLabel.textContent = 'बीच में पड़ीं';
  } else if (!G.task){
    elAct.hidden = true;
  }
}
function settleArgument(){
  if (ARGUE.done) return;
  ARGUE.done = true;
  elAct.hidden = true;
  G.izzat = Math.min(100, G.izzat + 2);
  G.rel.ramdin = Math.min(100, (G.rel.ramdin || 45) + 6);
  G.rel.jangli = Math.min(100, (G.rel.jangli || 45) + 6);
  syncHud();
  elToast.textContent = 'दूनो शांत भइलन। गाँव बोलल — “मुखिया जी ठीक बोललन।”';
  elToast.hidden = false;
  blip(520, 0.10); setTimeout(() => blip(720, 0.12), 90);
  popNumber('+2 इज़्ज़त', '#a8d18d');
  { const t = elToast.textContent; setTimeout(() => { if (elToast.textContent === t) elToast.hidden = true; }, 3000); }
}

// villagers look up as the mukhiya passes, and now and then say something short
const PASS_LINES = [
  'मुखिया जी, राम-राम।',
  'मुखिया जी, खाइल-पिअल?',
  'मुखिया जी, दिन ठीक बा?',
  'राम-राम, मुखिया जी।'
];
let passCool = 0, passCoolTimer = null;

function updateAmbient(dt){
  // the two walkers go up and down the lane
  for (const w of walkers){
    const W = w.userData.walk;
    const tx = W.dir > 0 ? W.bx : W.ax, tz = W.dir > 0 ? W.bz : W.az;
    const dx = tx - w.position.x, dz = tz - w.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.4){ W.dir *= -1; }
    else {
      w.position.x += dx / d * W.speed * dt;
      w.position.z += dz / d * W.speed * dt;
      w.position.y = groundAt(w.position.x, w.position.z);
      w.rotation.y = Math.atan2(dx, dz);
      W.bob += dt * 6;
      const sw = Math.sin(W.bob) * 0.45;
      if (w.userData.legL){ w.userData.legL.rotation.x = sw; w.userData.legR.rotation.x = -sw; }
      if (w.userData.armL){ w.userData.armL.rotation.x = -sw * 0.5; w.userData.armR.rotation.x = sw * 0.45; }
    }
  }
  // hens peck and shuffle about their patch
  for (const hen of HENS){
    const H = hen.userData.hen;
    H.t += dt;
    if (H.t > 2.6){
      H.t = 0;
      hen.position.x = H.home[0] + (Math.random() - 0.5) * 1.6;
      hen.position.z = H.home[1] + (Math.random() - 0.5) * 1.6;
      hen.rotation.y = Math.random() * Math.PI * 2;
    }
    hen.position.y = Math.abs(Math.sin(H.t * 7)) * 0.02;
  }
  // the first dog tags along behind the mukhiya, then loses interest and goes home
  const dg = DOGS[0];
  if (dg){
    const D = dg.userData.dog;
    D.t += dt;
    const ddx = player.x - dg.position.x, ddz = player.z - dg.position.z;
    const dd = Math.hypot(ddx, ddz);
    if (dd < 10 && dd > 1.8 && D.t > 0.5){
      dg.position.x += ddx / dd * 1.7 * dt;
      dg.position.z += ddz / dd * 1.7 * dt;
      dg.rotation.y = Math.atan2(ddx, ddz);
      dg.position.y = Math.abs(Math.sin(D.t * 9)) * 0.03;
      D.near = true;
    } else if (dd >= 10 || D.t > 14){
      const hx = D.home[0] - dg.position.x, hz = D.home[1] - dg.position.z, hd = Math.hypot(hx, hz) || 1;
      dg.position.x += hx / hd * 0.9 * dt; dg.position.z += hz / hd * 0.9 * dt;
      dg.rotation.y = Math.atan2(hx, hz);
      if (D.t > 14) D.t = 0;
    }
  }
  // reactions: a passer-by turns to the mukhiya and greets him
  passCool -= dt;
  const cardUp = !document.getElementById('card').hidden;
  if (passCool <= 0 && G.mode === 'play' && !G.task && !cardUp && G.phase !== 'talking'){
    for (const c of ambient.children){
      if (!c.userData.walk && !c.userData.idle) continue;
      const dx = player.x - c.position.x, dz = player.z - c.position.z;
      if (Math.hypot(dx, dz) < 6.0){
        c.rotation.y = Math.atan2(dx, dz);
        if (Math.random() < 0.8){
          const li = Math.floor(Math.random() * PASS_LINES.length);
          const line = PASS_LINES[li];
          speak(line, 'chaprasi', 'pass' + (li + 1), 0);
          elToast.textContent = line;
          elToast.hidden = false;
          clearTimeout(passCoolTimer);
          { const t = elToast.textContent; passCoolTimer = setTimeout(() => { if (elToast.textContent === t) elToast.hidden = true; }, 1800); }
        }
        passCool = 8;
        break;
      }
    }
  }
}

// what the money actually leaves behind: called the moment a work is paid for
const builtWorks = {};
const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9a917f, roughness: 0.95 });
function buildWork(kind){
  if (builtWorks[kind]) return;
  builtWorks[kind] = true;
  if (kind === 'well'){
    village.add(makeWell(-3.4, 6.6));
    village.add(makeCharpai(-1.4, 7.4, 0.3));
  } else if (kind === 'lane'){
    const g = new THREE.Group();
    g.add(box(4.4, 0.07, 17.0, stoneMat, 0, 0.035, 2.5));
    for (let i = 0; i < 9; i++) g.add(box(4.2, 0.02, 0.06, new THREE.MeshStandardMaterial({ color: 0x7d7466, roughness: 1 }), 0, 0.075, -5.5 + i * 1.9));
    village.add(g);
  } else if (kind === 'canal'){
    const g = new THREE.Group();
    g.add(box(3.0, 0.10, 16.0, new THREE.MeshStandardMaterial({ color: 0x4a6a72, roughness: 0.35 }), 12.0, 0.05, -14.0));
    for (const s of [-1, 1]) g.add(box(0.5, 0.26, 16.0, M.mud, 12.0 + s * 1.75, 0.13, -14.0));
    village.add(g);
  } else if (kind === 'ghat'){
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) g.add(box(3.2, 0.16, 0.7, stoneMat, -34.0, 0.08 + i * 0.16, 35.0 + i * 0.7));
    village.add(g);
  } else if (kind === 'chaupal'){
    const g = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(9.9, 0.42, 3.9), M.thatchRoof);
    slab.position.set(0, 3.88, 1.72); slab.rotation.x = -0.22; g.add(slab);
    const under = box(9.86, 0.10, 3.84, M.thatchDark, 0, -0.20, 0); slab.add(under);
    village.add(g);
  } else if (kind === 'school'){
    // new tiles stacked by the school door, and a patched roof sheet
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) g.add(box(1.5, 0.07, 0.9, new THREE.MeshStandardMaterial({ color: 0xa8583c, roughness: 0.9 }), 6.4, 0.05 + i * 0.07, 8.2));
    g.add(box(3.4, 0.10, 2.0, new THREE.MeshStandardMaterial({ color: 0xa8583c, roughness: 0.9 }), 8.6, 3.6, 8.0));
    village.add(g);
  }
  if (CALLBACKS[kind]) G.callbacks.push(kind);
}

// a villager brings up what the mukhiya did earlier, once a day at most
const CALLBACKS = {
  well:  { who: 'सुनीता देवी', line: 'कुआँ बनल बा — अब पोखरा तक नइखे जाए के पड़त।' },
  lane:  { who: 'गली के लोग', line: 'पक्का रस्ता बनल बा, चप्पल में कीचड़ नइखे लागत।' },
  school: { who: 'मास्टर साहेब', line: 'स्कूल के छत ठीक भइल — लइकन अब बरखा में नइखे बंद होत।' }
};

// the edge of the village: a low earthen bund (medh) at the painted edge, so the stop is visible
function makeBoundary(){
  const g = new THREE.Group();
  const R = 58, T = 0.42, HGT = 0.34;
  for (const s of [-1, 1]){
    g.add(box(2 * R + 1.2, HGT, T, M.mud, 0, HGT / 2, s * R));
    g.add(box(T, HGT, 2 * R + 1.2, M.mud, s * R, HGT / 2, 0));
    solidBox(0, s * R, R + 0.6, T / 2);
    solidBox(s * R, 0, T / 2, R + 0.6);
  }
  return g;
}
village.add(makeBoundary());

// the chaupal closes the top of the lane
village.add(makeChaupal(0, -20.5));
village.add(makeCharpai(-2.9, -18.6, 0.12));
village.add(makeCharpai(3.0, -18.8, -0.1));
village.add(makeCharpai(-1.4, -21.8, 0.0));

// a chabutara under the neem at the mouth of the lane: the men sit here
village.add(makeChabutara(-5.4, 18.2, 3.2, 2.2));
village.add(makeCharpai(-5.4, 18.4, 0.05));
village.add(makeCharpai(-6.2, 15.6, -0.1));

// yard furniture
village.add(makeWell(6.4, -3.4));
village.add(makeHandpump(-6.6, 3.4));
village.add(makeHaystack(-15.0, -13.0, 1.0));
village.add(makeHaystack(15.0, -20.0, 0.85));
village.add(makeCart(-14.5, 20.0, 0.6));
village.add(makeCart(3.6, -18.0, -0.9));
village.add(makeDungCakes(-6.9, 6.6, Math.PI/2));
village.add(makeDungCakes(7.8, 3.2, -Math.PI/2));
village.add(makeClothesline(13.0, 8.4, 0.15));
village.add(makeClothesline(-11.6, -24.0, -0.2));
village.add(makeCycle(7.2, 5.6, -Math.PI/2 + 0.1));
village.add(makeCycle(-7.0, -12.2, Math.PI/2 - 0.1));

// animals about their business
village.add(makeGoat(-4.6, 9.4, 0.5));
village.add(makeGoat(5.2, -6.0, -2.2, 0x8a6f4e));
const HENS = [], DOGS = [];
for (const [hx, hz, hr] of [[2.6, 12.0, 0.3], [3.4, 12.9, -1.1], [2.0, 13.6, 2.0], [4.6, 3.2, 0.8]]){
  const hen = makeHen(hx, hz, hr);
  hen.userData.hen = { home: [hx, hz], t: Math.random() * 2.4 };
  HENS.push(hen); village.add(hen);
}
for (const [dx2, dz2, dr] of [[2.4, 8.2, 1.4], [-3.2, -2.0, -0.6]]){
  const d = makeDog(dx2, dz2, dr);
  d.userData.dog = { home: [dx2, dz2], t: Math.random() * 2 };
  DOGS.push(d); village.add(d);
}

// litter and grass over the whole map
village.add(makeLitter());

const poleSpots = [[5.8, 22], [5.8, 6], [5.8, -10], [5.8, -24]];
poleSpots.forEach(([x, z]) => village.add(makePole(x, z)));
for (let i = 0; i < poleSpots.length - 1; i++){
  const a = new THREE.Vector3(poleSpots[i][0], 6.0, poleSpots[i][1]);
  const b = new THREE.Vector3(poleSpots[i+1][0], 6.0, poleSpots[i+1][1]);
  village.add(makeWire(a, b, 0.7));
  village.add(makeWire(a.clone().setY(5.6), b.clone().setY(5.6), 0.55));
}

const treeSpots = [[-8.6, 21.6, 0.8], [8.4, 23.0, 0.75], [-7.6, -6.8, 0.62], [7.6, -18.6, 0.7],
                   [-26, -34, 1.1], [18, -34, 1.0], [-44, -20, 1.2], [40, -8, 1.0],
                   [-46, 26, 0.9], [8, 34, 1.1], [46, 30, 0.95], [-20, 24, 1.0], [24, -12, 0.9]];
treeSpots.forEach(([x, z, s]) => village.add(makeTree(x, z, s)));

// pond surface, sitting just inside the painted bank
const pond = new THREE.Mesh(new THREE.CircleGeometry(4.4, 24), M.water);
pond.rotation.x = -Math.PI/2; pond.position.set(-38, 0.03, 38);
pond.receiveShadow = true;
village.add(pond);

scene.add(mergeStatic(village));

// dust in the air
{
  const n = 420, pos = new Float32Array(n*3);
  for (let i = 0; i < n; i++){
    // dust stays low: spread up to 8 m it read as stars against the evening sky
    pos[i*3] = (Math.random()-0.5)*64;
    pos[i*3+1] = Math.random()*2.8 + 0.15;
    pos[i*3+2] = (Math.random()-0.5)*64;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xe8d6b0, size: 0.055, transparent: true, opacity: 0.30, depthWrite: false });
  const dust = new THREE.Points(geo, mat);
  dust.name = 'dust';
  scene.add(dust);
}

/* ---------------- the mukhiya ---------------- */
function limb(r1, r2, len, mat){
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, 10), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
// a lathed shell whose radius changes up its height: shoulders wider than the waist, chest a
// touch fuller than the belly. Same single mesh, same material, so the tint and the draw call
// count do not move.
function taperShell(profile, segs){
  const pts = [new THREE.Vector2(0.0005, profile[0][1])];
  for (const [r, y] of profile) pts.push(new THREE.Vector2(r, y));
  pts.push(new THREE.Vector2(0.0005, profile[profile.length - 1][1]));
  return new THREE.LatheGeometry(pts, segs);
}
function makeMukhiya(){
  const g = new THREE.Group();          // origin at the feet
  const body = new THREE.Group();
  g.add(body);

  // legs, pivoting at the hips
  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.095, 0.92, 0); legR.position.set(0.095, 0.92, 0);
  for (const [leg, s] of [[legL, -1], [legR, 1]]){
    const thigh = limb(0.085, 0.07, 0.44, M.dhoti); thigh.position.y = -0.22; leg.add(thigh);
    const shin = limb(0.065, 0.05, 0.42, M.skin); shin.position.y = -0.66; leg.add(shin);
    const foot = box(0.11, 0.07, 0.26, M.wood, 0, -0.89, 0.06); leg.add(foot);
    body.add(leg);
  }

  // dhoti and kurta
  const dhoti = new THREE.Mesh(taperShell([
    [0.222, -0.21], [0.214, -0.15], [0.196, -0.06], [0.178, 0.04], [0.166, 0.13], [0.164, 0.21]
  ], 12), M.dhoti);
  dhoti.position.y = 0.98; dhoti.castShadow = true; body.add(dhoti);
  const torso = new THREE.Mesh(taperShell([
    [0.152, -0.28], [0.160, -0.20], [0.172, -0.10], [0.180, 0.00], [0.190, 0.09], [0.198, 0.18], [0.200, 0.28]
  ], 12), M.kurta);
  torso.position.y = 1.44; torso.castShadow = true; body.add(torso);
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.20, 14, 10), M.kurta);
  shoulders.scale.set(1.0, 0.55, 0.85); shoulders.position.y = 1.68; shoulders.castShadow = true; body.add(shoulders);

  // arms, pivoting at the shoulders
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(-0.205, 1.66, 0); armR.position.set(0.205, 1.66, 0);
  armL.rotation.z = -0.045; armR.rotation.z = 0.045;
  for (const arm of [armL, armR]){
    // the sleeve is a rounded, tapered limb: a ball at the shoulder, a ball at the elbow and a
    // strong taper between them. A plain cylinder with flat ends read as a white board at distance.
    // a short sleeve over a ball at the shoulder, then bare arm: the sleeve used to run the whole
    // upper arm in near-white, and that read as a flat board beside the back at any distance
    const shoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.066, 12, 10), M.sleeve);
    shoulderBall.scale.set(1, 0.90, 1); shoulderBall.position.y = -0.050;
    shoulderBall.castShadow = true; shoulderBall.receiveShadow = true; arm.add(shoulderBall);
    const upper = limb(0.066, 0.058, 0.12, M.sleeve); upper.position.y = -0.120; arm.add(upper);
    const upperSkin = limb(0.058, 0.048, 0.14, M.skin); upperSkin.position.y = -0.250; arm.add(upperSkin);
    const elbowBall = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), M.skin);
    elbowBall.position.y = -0.315; elbowBall.castShadow = true; arm.add(elbowBall);
    const fore = limb(0.045, 0.042, 0.28, M.skin); fore.position.y = -0.45; arm.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), M.skin);
    hand.position.y = -0.60; hand.scale.set(1, 1.25, 0.7); arm.add(hand);
    body.add(arm);
  }

  // gamchha over the left shoulder: a rolled fold that lies on the shoulder cap with a short
  // end hanging at the front. Rounded, so it reads as bundled cloth and not as a flat board.
  const gam = new THREE.Group();
  gam.position.set(-0.185, 1.718, 0.015);
  gam.rotation.z = 0.12; gam.rotation.x = 0.05;
  const gamRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.21, 8), M.gamchha);
  gamRoll.rotation.x = Math.PI / 2; gamRoll.castShadow = true; gam.add(gamRoll);
  const gamTip = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.044, 0.15, 8), M.gamchha);
  gamTip.position.set(-0.004, -0.083, 0.135); gamTip.rotation.x = 0.26; gamTip.castShadow = true; gam.add(gamTip);
  const gamKnot = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), M.gamchha);
  gamKnot.scale.set(1.1, 0.75, 0.9); gamKnot.position.set(0.006, 0.02, -0.105); gam.add(gamKnot);
  body.add(gam);

  // neck and head
  const neck = limb(0.055, 0.06, 0.09, M.skin); neck.position.y = 1.74; body.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 14), M.skin);
  head.scale.set(0.94, 1.12, 0.98); head.position.y = 1.85; head.castShadow = true; body.add(head);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.030, 0.075, 7), M.skin);
  nose.position.set(0, 1.842, 0.112); nose.rotation.x = Math.PI/2.1; body.add(nose);
  const stache = box(0.075, 0.017, 0.02, new THREE.MeshStandardMaterial({ color: 0x241a12 }), 0, 1.815, 0.098, false);
  body.add(stache);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x181210, roughness: 0.55 });
  for (const s of [-1, 1]){
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.023, 8, 6), eyeMat);
    eye.position.set(s * 0.040, 1.858, 0.094); eye.scale.set(1, 0.9, 0.7); body.add(eye);
    const brow = box(0.050, 0.016, 0.014, eyeMat, s * 0.040, 1.888, 0.096, false);
    brow.rotation.z = -s * 0.13; body.add(brow);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), M.skin);
    ear.position.set(s * 0.102, 1.848, 0.0); ear.scale.set(0.5, 1, 0.8); body.add(ear);
  }

  // turban: a wrapped band with a ridge
  const cloth = new THREE.MeshStandardMaterial({ color: 0xcbb894, roughness: 0.96 });
  const turban = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.115, 0.125, 16), cloth);
  turban.position.y = 1.995; turban.castShadow = true; body.add(turban);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.122, 14, 9, 0, Math.PI*2, 0, Math.PI/2), cloth);
  top.scale.set(1, 0.78, 1); top.position.y = 2.058; top.castShadow = true; body.add(top);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), cloth);
  knot.scale.set(1.0, 0.72, 0.62); knot.position.set(0.098, 2.025, -0.058); knot.castShadow = true; body.add(knot);
  // the turban's loose end hangs as a rounded cloth strip, not a flat plate behind the head
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.042, 0.20, 8), cloth);
  tail.scale.set(1, 1, 0.55); tail.position.set(0.098, 1.886, -0.100);
  tail.rotation.z = 0.16; tail.rotation.x = -0.12; tail.castShadow = true; body.add(tail);
  const hair = box(0.16, 0.045, 0.05, new THREE.MeshStandardMaterial({ color: 0x2a1e15 }), 0, 1.925, -0.095, false);
  body.add(hair);

  // lathi
  const lathi = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 1.28, 7), M.wood);
  lathi.position.set(0.30, 0.64, 0.10); lathi.rotation.z = 0.05; lathi.castShadow = true;
  body.add(lathi);

  g.userData = { body, legL, legR, armL, armR };
  return g;
}
const mukhiya = makeMukhiya();
const MUKHIYA_BASE = [];
mukhiya.traverse(o => { if (o.isMesh && o.material && o.material.color) MUKHIYA_BASE.push([o, o.material.color.clone()]); });
function tintMukhiya(hex){
  for (const [mesh, base] of MUKHIYA_BASE){
    if (!mesh.material.color) continue;
    if (hex && Math.abs(base.getHex() - 0xece3cf) < 0x202020) mesh.material.color.setHex(hex);
    else mesh.material.color.copy(base);
  }
}
mukhiya.position.set(0, 0, 9); mukhiya.rotation.y = Math.PI;
scene.add(mukhiya);

const CAST = {
  ramlal:  { name:'रामलाल यादव',   role:'किसान',        pitch:0.95, rate:0.95 },
  sunita:  { name:'सुनीता देवी',    role:'औरत',          pitch:1.15, rate:1.0  },
  bhola:   { name:'भोला (लाइनमैन)', role:'बिजली विभाग',  pitch:1.0,  rate:1.05 },
  master:  { name:'मास्टर साहेब',   role:'स्कूल',        pitch:0.92, rate:0.95 },
  maai:    { name:'बूढ़ी माई',       role:'गाँव के बुजुर्ग', pitch:1.05, rate:0.85 },
  fulwa:   { name:'फुलवा देवी',     role:'औरत',          pitch:1.12, rate:1.0  },
  ramdin:  { name:'रामदीन',         role:'किसान',        pitch:0.95, rate:0.95 },
  babuji:  { name:'बाबूजी',         role:'लइका के बाप',   pitch:0.9,  rate:0.92 },
  ladka:   { name:'लइका',           role:'स्कूल के लइकन',  pitch:1.25, rate:1.15 },
  sachiv:  { name:'सचिव बाबू',      role:'नया क्लर्क',     pitch:1.18, rate:1.08 },
  pradhan: { name:'प्रधान जी',       role:'प्रधान',        pitch:0.82, rate:0.9  },
  jangli:  { name:'जंगली बाबू',     role:'ठेकेदार',       pitch:0.78, rate:0.88 },
  chaprasi:{ name:'चपरासी',         role:'हरकारा',        pitch:1.28, rate:1.2  },
  sugna:   { name:'सुगना दाई',       role:'गाँव के दाई',   pitch:1.18, rate:0.9  },
  chowkidar:{ name:'रामू चौकीदार',   role:'चौकीदार',       pitch:1.02, rate:1.0  },
  ajay:    { name:'अजय',             role:'गाँव के नौजवान', pitch:1.1,  rate:1.08 },
  munshi:  { name:'मुनीम जी',        role:'तहसील के मुनीम', pitch:0.88, rate:0.95 },
  halwai:  { name:'हलवाई बाबू',      role:'दुकानदार',      pitch:1.08, rate:1.05 },
  guddi:   { name:'गुड़िया',         role:'स्कूल के लइकी', pitch:1.3,  rate:1.18 }
};

const DEMANDS = [
  { t:'pashu', place:'khet', tag:'पशु', who:'किसान रामदीन', p:'ramdin', c:'ramdin', cost:700,
    line:'गाय बीमार हो गइल बा, मुखिया जी। डॉक्टर बुलाए के पइसा नइखे। दूध बंद हो गइल।',
    ro:'Gaay bimar ho gail ba, mukhiya ji. Doctor bulaye ke paisa naikhe. Doodh band ho gail.',
    o:[ {t:'डॉक्टर बुलवा दीं', c:700, i:4, res:'डॉक्टर आइलन, गाय ठीक भइल। दूध फेर शुरू।'},
        {t:'गोड़ा-बाँस कर लीं', c:0, i:-4, res:'गाय दुबकि गइल। गाँव बोलल — “मुखिया जी के का पड़ल?”'} ] },

  { t:'mgnrega', place:'sadak', tag:'मजूरी', who:'मजदूर लोग', p:'ramlal', c:'ramlal', cost:1100,
    line:'मनरेगा के मजूरी तीन महीना से नइखे मिलल, मुखिया जी। लोग भुखा बा।',
    ro:'MGNREGA ke majuri teen mahina se naikhe milal. Log bhukha ba.',
    o:[ {t:'साहब के लगे चलीं, मजूरी दिलाईं', c:1100, i:4, res:'मजूरी मिलल, लोग हँसलन।'},
        {t:'साहब के काम बा, बाद में', c:0, i:-5, res:'मजदूर धरना पर बइठलन। गाँव में गुस्सा।'},
        {t:'आपे दस आदमी के मजूरी दीं', c:2200, i:3, res:'दस घर के चूल्हा जरल, बाकी लोग मुँह फेरलन।'} ] },

  { t:'scholarship', place:'school', tag:'छात्रवृत्ति', who:'मास्टर साहेब', p:'master', c:'master', cost:600,
    line:'लइकन के छात्रवृत्ति के फॉर्म भरे के बा, मुखिया जी। आखिरी तारीख काल्ह बा।',
    ro:'Laikan ke chhatravritti ke form bhare ke ba. Aakhri tarikh kalh ba.',
    o:[ {t:'फॉर्म भरवा दीं', c:600, i:3, res:'फॉर्म भर गइल। बारह लइकन के पइसा आई।'},
        {t:'काल्ह देखब', c:0, i:-3, res:'तारीख निकल गइल। लइकन के पइसा हाथ नइखे आइल।'} ] },

  { t:'pond', place:'pokhra', tag:'पोखरा', who:'फुलवा देवी', p:'fulwa', c:'fulwa', cost:800,
    line:'पोखरा के किनारा कुछ लोग जोत लिहलन, मुखिया जी। मछुआरा के जगह नइखे बचल।',
    ro:'Pokhra ke kinara kuch log jot lihalan. Machhuara ke jagah naikhe bachal.',
    o:[ {t:'नापी-जोखी करा दीं', c:800, i:4, res:'जमीन नापल गइल, किनारा पोखरा के लउटल।'},
        {t:'जे जोतलन, जोते दीं', c:0, i:-5, res:'मछुआरा रोअलन। पोखरा पर कब्जा बढ़ल।'} ] },

  { t:'teerth', place:'chaupal', tag:'तीरथ', who:'पंच लोग', p:['master','babuji'], c:'master', cost:1500,
    line:'गाँव के लोग काशी जाए चाहत बा, मुखिया जी। बस के इंतजाम करा दीं।',
    ro:'Gaon ke log Kashi jaye chahat ba. Bus ke intzam kara din.',
    o:[ {t:'बस करा दीं', c:1500, i:3, res:'बस भरल, गाँव हँसत काशी गइल।'},
        {t:'अभी ना, पइसा नइखे', c:0, i:-3, res:'लोग निराश भइलन। बूढ़ी माई बोललन — “जिनगी बीत गइल।”'} ] },

  { t:'aag', place:'gali', tag:'आग', who:'गली के लोग', p:'fulwa', c:'fulwa', cost:1200, sudden:true,
    line:'छप्पर में आग लाग गइल बा, मुखिया जी! पानी के इंतजाम करीं, जल्दी!',
    ro:'Chappar me aag lag gail ba! Paani ke intzam karin, jaldi!',
    o:[ {t:'पंप चलवाईं, पानी लगाईं', c:1200, i:4, res:'आग बुझल। एक घर बचल, गाँव बोलल — “मुखिया जी रहलन त ठीक बा।”'},
        {t:'लोगन के बोलाईं, आप रुकीं', c:0, i:-6, res:'दू घर जरि गइल। लोग आज तक बोलत बा।'} ] },

  { t:'nasha', place:'chaupal', tag:'नशा', who:'बूढ़ी माई', p:'maai', c:'maai', cost:500, sudden:true,
    line:'हमरा लइका रोज पिया करत बा, मुखिया जी। कुछ बोलीं, नाहीं घर उजरि जाई।',
    ro:'Hamra laika roj piya karat ba. Kuch bolin, nahi ghar ujari jai.',
    o:[ {t:'समझाईं, पंचायत में बोलाईं', c:500, i:3, res:'लइका मान गइल। बूढ़ी माई के आसीरबाद मिलल।'},
        {t:'घर के बात बा, ना घुसीं', c:0, i:-3, res:'माई रोअत घरे चलि गइलन।'} ] },

  { t:'doctor', place:'gali', tag:'इलाज', who:'चपरासी', p:'chaprasi', c:'chaprasi', cost:900, sudden:true,
    line:'मुखिया जी, स्कूल के लइका के हाथ टूट गइल बा। अस्पताल ले चले के पड़ी।',
    ro:'School ke laika ke haath toot gail ba. Hospital le chale ke padi.',
    o:[ {t:'गाड़ी करा दीं, अस्पताल भेजीं', c:900, i:4, res:'लइका के हाथ बँधल। माई-बापु दुआ देलन।'},
        {t:'घरेलू दवा से काम चलाईं', c:0, i:-5, res:'हाथ टेढ़ा जुड़ल। गाँव में बोल उठल।'} ] },

  { day:1, t:'sadak', place:'sadak', tag:'सड़क', who:'रामलाल यादव', act:'sadak', p:'ramlal', c:'ramlal', cost:1800,
    line:'मुखिया जी, सड़क पर बड़का गड्ढा बा। बरखा में कीचड़ हो जाला, लइका स्कूल नइखे जा पावत।',
    ro:'Mukhiya ji, sadak par bada gaddha ba. Barkha me kichad ho jala, laika school naikhe ja paawat.',
    o:[ {t:'आजे गड्ढा भरवा दीं', c:1800, w:'lane', i:9, res:'गड्ढा भर गइल। लइका स्कूल जाए लागलन, गाँव खुश बा।'},
        {t:'पहिले दूसर काम, ई बाद में', c:0, i:-10, res:'कीचड़ में लइका गिरल। लोग बोललन — “मुखिया जी, ई का हो?”'} ] },

  { day:4, t:'paani', place:'paani', tag:'पानी', who:'सुनीता देवी', act:'pump', p:'sunita', c:'sunita', cost:1500,
    line:'हैंडपंप सूख गइल बा, मुखिया जी। औरतन के दूर पोखरा तक पानी भरे जाए के पड़त बा।',
    ro:'Handpump sookh gail ba, mukhiya ji. Auratan ke door pokhra tak paani bhare jaae ke parat ba.',
    o:[ {t:'पंप ठीक करवा दीं', c:1500, w:'well', i:9, res:'पंप चल गइल, ठंढा पानी आइल। औरतन हाँसलीं।'},
        {t:'अभी ना, पइसा नइखे', c:0, i:-10, res:'औरतन दूर से पानी लेके आइलीं, मुँह फुला के।'} ] },

  { t:'bijli', place:'bijli', tag:'बिजली', who:'भोला प्रसाद', p:'bhola', c:'bhola', cost:2000,
    line:'बिजली के तार ढीला लटकत बा। रात में अंधेरा रहेला, कवनो दिन आग लागी।',
    ro:'Bijli ke taar dheela latkat ba. Raat me andhera rahela, kavno din aag laagi.',
    o:[ {t:'तार ठीक करवा दीं', c:2000, i:9, res:'तार कस गइल, बत्ती जरल। गाँव में उजास भइल।'},
        {t:'टाल दीं, अभी ना', c:0, i:-11, res:'रात में फेर अंधेरा। लोग बोलल — “मुखिया जी सुतल बाड़न।”'} ] },

  { t:'jhagda', place:'chaupal', tag:'झगड़ा', who:'दूनो भाई — रामू आ श्यामू', p:['ramdin','babuji'], c:'ramdin', cost:0,
    line:'मुखिया जी, हमरा भाई कहत बा पूरा खेत ओकर बा। बाँटे पर तैयार नइखे।',
    ro:'Mukhiya ji, do go bhai jameen par jhagadat baaran. Badka kehat ba ki pura khet okar ba.',
    o:[ {t:'आधा-आधा बाँट दीं', c:0, i:8, res:'दूनो भाई मान गइलन। पंच बोललन — “न्याव भइल।”'},
        {t:'बड़का के पूरा दे दीं', c:0, i:-9, res:'छोटका भाई रोवत चल गइल। गाँव में कुड़बुड़।'},
        {t:'कुछ ना करीं, आपे निपटाईं', c:0, i:-6, res:'झगड़ा बढ़त गइल, दूनो पंचायत के दुहाई देत रहलन।'} ] },

  { t:'jhagda', place:'khet', tag:'फसल', who:'किसान रामदीन', p:'ramdin', c:'ramdin', cost:0,
    line:'हमर गाय दोसर के खेत में घुसि गइल। फसल खा गइल, किसान नाराज़ बा।',
    ro:'Gaay doosar ke khet me ghus ke fasal kha gail. Kisaan naraaz ba, mukhiya ji.',
    o:[ {t:'गाय मालिक से नुकसान भराईं', c:0, i:8, res:'नुकसान के भरपाई भइल। दूनो पक्ष शांत भइलन।'},
        {t:'किसान के चुप करा दीं', c:0, i:-9, res:'किसान बोलल — “मुखिया जी के आँखि नइखे!”'},
        {t:'गाय ज़ब्त कर लीं', c:0, i:-7, res:'गाय के मालिक रोवत चल गइल, गाँव में बेचैनी।'} ] },

  { day:4, t:'jhagda', place:'chaupal', tag:'दहेज', act:'separate', who:'लइकी के माई', p:'fulwa', c:'fulwa', cost:0,
    line:'शादी में लइकी वाला पर दहेज के दबाव बा, मुखिया जी। घर के हालत ठीक नइखे।',
    ro:'Shaadi me laiki waala par dahej ke dabaav ba, mukhiya ji. Ghar ke haalat theek naikhe.',
    o:[ {t:'दहेज मना — पंचायत में समझाईं', c:0, i:9, res:'पंचायत बइठल, दहेज के बात बंद भइल। लइकी के माई हल्का भइल।'},
        {t:'जे मांगत बा, दे दीं', c:0, i:-10, res:'कर्ज़ लेके दहेज दिहल गइल। गाँव में चरचा — “मुखिया जी कमजोर बाड़न।”'},
        {t:'हमका का, आपे निपटाईं', c:0, i:-6, res:'बात बढ़ल, लोग कहलन — मुखिया जी मुँह छिपा के बइठल बाड़न।'} ] },

  { day:2, t:'school', place:'school', tag:'स्कूल', who:'मास्टर साहेब', p:'master', c:'master', cost:2200,
    line:'स्कूल के छत टपकत बा। बरखा में पढ़ाई बंद हो जाला, मुखिया जी।',
    ro:'School ke chhat tapat ba. Barkha me padhaai band ho jala, mukhiya ji.',
    o:[ {t:'छत ठीक करवा दीं', c:2200, w:'school', i:9, res:'छत पक्का भइल। लइका फेर पढ़े बइठलन।'},
        {t:'अगिला महीना देखब', c:0, i:-9, res:'बरखा में क्लास बंद। मास्टर साहेब नाराज़।'} ] },

  { t:'nali', place:'nali', tag:'नाली', who:'गली के लोग', p:'fulwa', c:'fulwa', cost:1200,
    line:'गली के नाली बह गइल बा। बदबू से रहल ना जाला, मच्छर बढ़ गइल बाड़न।',
    ro:'Gali ke naali bah gail ba. Badbu se rahal na jala, machhar badh gail baaran.',
    o:[ {t:'नाली पक्की करवा दीं', c:1200, w:'lane', i:8, res:'नाली बन गइल। गली साफ, लोग खुश।'},
        {t:'बाद में देखब', c:0, i:-9, res:'बदबू बढ़ल। लोग नाक धर के निकलत बाड़न।'} ] },

  { day:5, t:'pokhra', place:'pokhra', tag:'घाट', who:'फुलवा देवी', p:'fulwa', c:'fulwa', cost:1600,
    line:'पोखरा के घाट टूट गइल बा। औरतन के पानी भरे में डर लागेला।',
    ro:'Pokhra ke ghaat toot gail ba. Auratan ke paani bhare me dar laagela.',
    o:[ {t:'घाट पक्का करवा दीं', c:1600, w:'ghat', i:9, res:'घाट बन गइल। औरतन बिना डर पानी भरलीं।'},
        {t:'सिरिफ पत्थर रखवा दीं', c:700, i:4, res:'पत्थर रखल गइल। काम चलाऊ भइल, पूरा ना।'},
        {t:'टाल दीं', c:0, i:-10, res:'एगो लइकी फिसल पड़ल। गाँव में गुस्सा।'} ] },

  { day:7, t:'chaupal', place:'chaupal', tag:'चौपाल', who:'पंच लोग', p:['master','babuji'], c:'master', cost:1400,
    line:'चौपाल के छप्पर उड़ गइल बा। बइठे के जगह नइखे बचल, मुखिया जी।',
    ro:'Chaupal ke chhappar ud gail ba. Baithe ke jagah naikhe bachal, mukhiya ji.',
    o:[ {t:'नया छप्पर डलवा दीं', c:1400, w:'chaupal', i:8, res:'छप्पर बन गइल। पंच फेर चौपाल पर बइठलन।'},
        {t:'पेड़ के नीचे बइठीं', c:0, i:-7, res:'पंच लोग बोललन — “मुखिया जी के चौपाल भी नइखे।”'} ] },

  { day:3, t:'khet', place:'khet', tag:'नहर', act:'tractor', who:'किसान संघ', p:'ramdin', c:'ramdin', cost:2000,
    line:'नहर नइखे, मुखिया जी। फसल सूखत बा, धान के खेत पीयर पड़ल बाड़न।',
    ro:'Nahar naikhe, mukhiya ji. Fasal sookhat ba, dhaan ke khet peeyar padal baaran.',
    o:[ {t:'नहर के काम शुरू करा दीं', c:2000, w:'canal', i:10, res:'पानी खेत तक पहुँचल। किसानन के चेहरा खिलल।'},
        {t:'मज़दूर लगा दीं', c:900, i:3, res:'मज़दूर लग गइलन, खुदाई शुरू भइल। कुआँ अभी पूरा नइखे बनल।'},
        {t:'कुछ ना करीं', c:0, i:-11, res:'फसल सूख गइल। किसानन ने मुँह फेर लिहलन।'} ] },

  { t:'jhagda', place:'paani', tag:'पानी', who:'दू गो परिवार', p:['sunita','bhola'], c:'sunita', cost:0,
    line:'दू गो परिवार एकही नल पर झगड़त बाड़न। पानी के बँटवारा ना हो पावत।',
    ro:'Do go parivaar ekahi nal par jhagadat baaran. Paani ke batwara na ho paawat.',
    o:[ {t:'दूनो के लगे समय बाँट दीं', c:0, i:7, res:'सुबह एक, साँझ दूसर। झगड़ा शांत भइल।'},
        {t:'एक परिवार के नल बंद करा दीं', c:0, i:-8, res:'ओह परिवार के औरतन रोवलीं। गाँव में नाइंसाफी के चरचा।'},
        {t:'जे जोर वाला बा, ओकर', c:0, i:-9, res:'कमजोर परिवार चुप हो गइल, बाकिर दिल में गुस्सा।'} ] },

  { t:'jhagda', place:'chaupal', tag:'माई', who:'बूढ़ी माई', p:'maai', c:'maai', cost:0,
    line:'तीन लइका बाड़न, कोई ना देखत। हम रोवत बानी।',
    ro:'Budhi maai ke teen go laika baaran, koi na dekhat. Maai rowat baari, mukhiya ji.',
    o:[ {t:'तीनो से महीना-महीना खरचा तय कराईं', c:0, i:9, res:'तीनो लइका मान गइलन। माई के चूल्हा फेर जरल।'},
        {t:'माई के आश्रम भेज दीं', c:0, i:-9, res:'माई रोवत चल गइल। गाँव में सन्नाटा।'},
        {t:'कुछ ना करीं', c:0, i:-7, res:'माई दुआर पर बइठल रहि गइल। लोग बोलल — “मुखिया जी, ई ठीक नइखे।”'} ] },

  { t:'jhagda', place:'chaupal', tag:'इल्ज़ाम', who:'लइका के बाबूजी', p:'babuji', c:'babuji', cost:0,
    line:'एगो लइका पर मोबाइल चोरी के इल्ज़ाम लागल बा — बिना कवनो सबूत के।',
    ro:'Ego laika par mobile chori ke ilzaam laagal ba — bina kavno saboot ke.',
    o:[ {t:'बिना सबूत सज़ा ना — जाँच कराईं', c:0, i:9, res:'जाँच में लइका बेगुनाह निकलल। गाँव बोलल — “न्याव भइल।”'},
        {t:'लइका के पिटाई करा दीं', c:0, i:-10, res:'बेगुनाह लइका मारल गइल। ओकर बाबूजी पंचायत में रोवलन।'},
        {t:'चुप रहीं', c:0, i:-6, res:'इल्ज़ाम चलत रहल, लइका डेरा में छिपल रहल।'} ] },

  { t:'sadak', place:'sadak', tag:'रस्ता', who:'स्कूल के लइकन', p:'ladka', c:'ladka', cost:1700,
    line:'स्कूल जाए के रस्ता कच्चा बा। बरखा में बंद हो जाला, लइका भीगत बाड़न।',
    ro:'School jaae ke rasta kachcha ba. Barkha me band ho jala, laika bheegat baaran.',
    o:[ {t:'रस्ता पक्का करवा दीं', c:1700, w:'lane', i:9, res:'रस्ता बन गइल। लइका सूखा पैर स्कूल पहुँचलन।'},
        {t:'अभी ना', c:0, i:-9, res:'लइका कीचड़ में फँसल रहलन। माई-बाप नाराज़।'} ] },

  { t:'bijli', place:'bijli', tag:'ट्रांसफार्मर', who:'गाँव के लोग', p:['bhola','ramlal'], c:'bhola', cost:2500,
    line:'ट्रांसफार्मर जल गइल बा। तीन दिन से अंधेरा, पंखा ना चलत, दूध फटत बा।',
    ro:'Transformer jal gail ba. Teen din se andhera, pankha na chalat, doodh phatat ba.',
    o:[ {t:'ट्रांसफार्मर बदलवा दीं', c:2500, i:10, res:'बत्ती जरल। पूरा गाँव में आवाज़ — “मुखिया जी जिंदाबाद!”'},
        {t:'टाल दीं', c:0, i:-11, res:'चौथका दिन भी अंधेरा। लोग बोलल — “वोट देवे के फायदा नइखे।”'} ] },
  { t:'sadak', place:'sadak', tag:'ठेका', who:'जंगली बाबू', p:'jangli', c:'jangli', cost:1600,
    line:'मुखिया जी, सड़क के ठेका हमरे हाथ में बा। हमका बिना पूछे काम शुरू भइल त ठेका रुक जाई।',
    ro:'Mukhiya ji, sadak ke theka hamre haath me ba. Hamka bina poochhe kaam shuru bhail ta theka ruk jaai.',
    o:[ {t:'जंगली बाबू से सौदा करीं (₹400 उनका)', c:2000, i:6, rel:{jangli:16}, res:'जंगली बाबू मुस्कुरा के चल गइलन। ठेका चालू, काम शुरू।'},
        {t:'उनका बाईपास करीं, सीधे काम कराईं', c:2400, i:9, rel:{jangli:-16}, res:'काम भइल, बाकिर जंगली बाबू दाँत खिसका के बोललन — “देखी, आगे का होला।”'},
        {t:'आज टाल दीं', c:0, i:-10, rel:{jangli:-6}, res:'ठेका अटकल। गाँव बोलल — “मुखिया जी जंगली से डेरात बाड़न।”'} ] },

  { day:5, t:'school', place:'school', tag:'श्रेय', who:'प्रधान जी', p:'pradhan', c:'pradhan', cost:1800,
    line:'स्कूल के नया कमरा मंजूर भइल बा। श्रेय प्रधान के मिली — ई त हमरे पंचायत के काम बा।',
    ro:'School ke naya kamra manzoor bhail ba. Shrey pradhan ke mili — ee ta hamre panchayat ke kaam ba.',
    o:[ {t:'श्रेय प्रधान जी के दीं, काम करा दीं', c:1800, i:4, rel:{pradhan:16}, res:'प्रधान जी खुश। फीता काटल गइल, कमरा बनल।'},
        {t:'काम आप कराईं, श्रेय ना दीं', c:1800, i:9, rel:{pradhan:-14}, res:'कमरा बनल, बाकिर प्रधान जी मुँह फेर लिहलन।'},
        {t:'अभी टाल दीं', c:0, i:-9, rel:{pradhan:-8}, res:'कमरा अटकल। प्रधान जी बोललन — “मुखिया जी के का जल्दी बा?”'} ] },

  { day:6, t:'paani', place:'paani', tag:'कागज', who:'सचिव बाबू', p:'sachiv', c:'sachiv', cost:400,
    line:'मुखिया जी, हैंडपंप के मरम्मत के कागज अभी तक नइखे भरल। बिना रजिस्टर, पइसा ना निकलल जाई।',
    ro:'Mukhiya ji, handpump ke marammat ke kagaj abhi tak naikhe bharal. Bina register, paisa na nikal jaai.',
    o:[ {t:'कागज पूरा करवा दीं', c:400, i:8, rel:{sachiv:14}, res:'सचिव बाबू ने फाइल भरल। मरम्मत के पइसा मंजूर।'},
        {t:'बाद में देखब', c:0, i:-8, rel:{sachiv:-10}, res:'फाइल अधूरी रहि गइल। सचिव बाबू बोललन — “ईहो ना होखे त कइसे चली?”'} ] },

  { t:'jhagda', place:'chaupal', tag:'खबर', who:'चपरासी', p:'chaprasi', c:'chaprasi', cost:0,
    line:'मुखिया जी, सुने बानी — पोखरा के तरफ दू गो घर में आग लागल बा, लोग दौड़त बाड़न।',
    ro:'Mukhiya ji, sune bani — pokhra ke taraf do go ghar me aag laagal ba, log daudat baaran.',
    o:[ {t:'चपरासी के तुरते भेजीं, पता करीं', c:200, i:7, rel:{chaprasi:14}, res:'चपरासी दौड़ल, आग बुझल। गाँव बोलल — “मुखिया जी के खबर सबसे पहिले पहुँचेला।”'},
        {t:'अफवाह होई, ना सुनीं', c:0, i:-9, rel:{chaprasi:-12}, res:'आग फैलल। चपरासी बोलल — “हम कहले रहीं, मुखिया जी ना सुनलन।”'} ] },

  /* ---- the later days: new faces, new trouble, so day four does not look like day two ---- */

  { day:2, t:'rashan', place:'gali', tag:'राशन', who:'हलवाई बाबू', p:'halwai', c:'halwai', cost:600,
    line:'मुखिया जी, राशन के दुकान तीन दिन से बंद पड़ल बा। लोग के आटा-चाउर सुख गइल बा।',
    o:[ {t:'दुकान खुलवाईं, सामान भरवाईं', c:600, i:4, res:'दुकान खुलल, कतार लागल। लोग बोलल — “मुखिया जी के दिन में ही सुख मिलल।”'},
        {t:'दुकानदार के ही देखे दीं', c:0, i:-5, res:'दुकान बंद रहल। औरतन दू गाँव भीख माँगे गइलीं।'} ] },

  { day:3, t:'bukhar', place:'gali', tag:'बुखार', who:'सुगना दाई', p:'sugna', c:'sugna', cost:900,
    line:'चार लइकन के बुखार बा, मुखिया जी। डॉक्टर के पइसा नइखे, दवाई कहाँ से आई।',
    o:[ {t:'डॉक्टर बुलवाईं, दवाई कराईं', c:900, i:5, res:'डॉक्टर आइलन, दवाई मिलल। तीन दिन में लइकन ठीक भइलन।'},
        {t:'दाई के घरेलू दवाई से काम चलाईं', c:0, i:-4, res:'दू लइकन के हालत बिगड़ल। गाँव डरि गइल।'},
        {t:'अस्पताल भेज दीं, खरचा पंचायत उठाई', c:900, i:6, res:'लइका अस्पताल पहुँचल। पंच बोललन — “ई मुखिया जी के काम बा।”'} ] },

  { day:3, t:'naljal', place:'paani', tag:'जल निगम', who:'मुनीम जी', p:'munshi', c:'munshi', cost:1100,
    line:'जल निगम के लाइन गाँव से बाहर निकल गइल, मुखिया जी। हस्ताक्षर बाकी बा, पाइप बाकी बा।',
    o:[ {t:'कागज़ पर हस्ताक्षर कर दीं', c:1100, i:4, res:'लाइन पास भइल। नल के नक्शा गाँव में आ गइल।'},
        {t:'मुनीम के ही हाथ में रखीं', c:0, i:-5, res:'फाइल धूल खाइत रहल। गाँव के लोग प्यासा रहल।'} ] },

  { day:5, t:'machhli', place:'pokhra', tag:'ठेका', who:'मुनीम जी', p:'munshi', c:'munshi', cost:1300,
    line:'पोखरा के मछली के ठेका बाहरी ठेकेदार ले जात बा, मुखिया जी। गाँव के मल्लाह खाली हाथ रहि जाई।',
    o:[ {t:'ठेका गाँव के मल्लाहन के दीं', c:1300, i:6, res:'मल्लाहन के चेहरा खिलल। ठेकेदार खिसियाइल रहल।'},
        {t:'बाहरी ठेकेदार के दे दीं', c:0, i:-6, res:'मल्लाहन ने मुँह फेर लिहलन। पइसा बाहर चल गइल।'} ] },

  { day:5, t:'chhath', place:'ghat', tag:'परब', who:'फुलवा देवी', p:'fulwa', c:'fulwa', cost:1000,
    line:'घाट पर परब आवत बा, मुखिया जी। साफ-सफाई आ लाइट के इंतजाम नइखे।',
    o:[ {t:'घाट साफ कराईं, लाइट लगवाईं', c:1000, i:5, res:'घाट चमकल, रात में परब मनल। औरतन दुआ देलीं।'},
        {t:'लोग आपे कर लिहें', c:0, i:-4, res:'घाट पर कीचड़ रहल। लोग बोलल — “मुखिया जी के याद तब आवेला जब वोट के दिन होला।”'} ] },

  { day:6, t:'chor', place:'gali', tag:'चोरी', who:'रामू चौकीदार', p:'chowkidar', c:'chowkidar', cost:700,
    line:'रात में दू घर में चोरी भइल, मुखिया जी। चौकीदार के लाइट नइखे, गश्त कइसे करीं।',
    o:[ {t:'चौकीदार के लाइट आ गश्त के इंतजाम करीं', c:700, i:5, res:'रात में गश्त शुरू भइल। चोरी बंद। गाँव निश्चिंत सुतल।'},
        {t:'पंचायत में बात करीं, कुछ ना करीं', c:0, i:-5, res:'अगिली रात फेर चोरी भइल। लोग डर में सुतल।'} ] },

  { day:6, t:'parcha', place:'sadak', tag:'चुनाव', who:'अजय', p:'ajay', c:'ajay', cost:500,
    line:'मुखिया जी, चुनाव नजदीक बा। दूसर के पोस्टर गाँव भर में लागल बा, हमर कहीं नइखे।',
    o:[ {t:'पोस्टर छपवाईं, नौजवानन के साथ लगवाईं', c:500, i:5, res:'पोस्टर गाँव भर लागल। नौजवान बोललन — “ई बेर मुखिया जी के साथ बानी।”'},
        {t:'पोस्टर से का होला, काम बोलेला', c:0, i:-2, res:'गाँव में चरचा — “मुखिया जी घर में बइठल बाड़न।”'},
        {t:'दूसर के पोस्टर फाड़वा दीं', c:0, i:-8, res:'पोस्टर फटल, बात फैटल। लोग बोलल — “ई त मुखिया जी के काम नइखे।”'} ] },

  /* ---- pool cards: no fixed day, they turn up on any of the seven ---- */

  { t:'mobile', place:'gali', tag:'मोबाइल', who:'अजय', p:'ajay', c:'ajay', cost:800,
    line:'मुखिया जी, गाँव में मोबाइल के सिग्नल नइखे। लइका ऑनलाइन क्लास नइखे कर पावत।',
    o:[ {t:'टावर के बात आगे बढ़ाईं', c:800, i:4, res:'कंपनी के आदमी गाँव आइल, जगह देखल। सिग्नल के उम्मीद जागल।'},
        {t:'अभी ना, पइसा नइखे', c:0, i:-3, res:'लइकन के पढ़ाई रुकल। अजय मुँह फुला के चल गइल।'} ] },

  { t:'pension', place:'gali', tag:'पेंशन', who:'बूढ़ी माई', p:'maai', c:'maai', cost:400,
    line:'मुखिया जी, छह महीना से पेंशन नइखे आइल। बुढ़ापा में का करीं, बताईं।',
    o:[ {t:'कागज़ तहसील ले जाईं, आप लगीं', c:400, i:5, res:'फाइल आगे बढ़ल। तीन हफ्ता में पइसा आइल। माई रोअत दुआ देलीं।'},
        {t:'कह दीं, अपने ही देख लीं', c:0, i:-4, res:'माई तहसील के चक्कर काटत रहि गइलन।'} ] },

  { t:'nal', place:'paani', tag:'नल', who:'सुनीता देवी', p:'sunita', c:'sunita', cost:600,
    line:'नल में पानी दू दिन से नइखे आइल, मुखिया जी। मोटर जरि गइल बा।',
    o:[ {t:'मिस्त्री बुलवाईं, मोटर ठीक कराईं', c:600, i:4, res:'मोटर चलल, पानी आइल। गली में हल्ला-हल्ला।'},
        {t:'पोखरा से काम चलाईं', c:0, i:-4, res:'औरतन दूर से पानी लेके आइलीं।'} ] },

  { t:'guddi', place:'school', tag:'लइकी', who:'गुड़िया', p:'guddi', c:'guddi', cost:300,
    line:'मुखिया जी, स्कूल में किताब नइखे। दू लइका एक किताब से पढ़त बाड़न।',
    o:[ {t:'किताब आ कापी करा दीं', c:300, i:4, res:'किताब बँटल। गुड़िया दौड़त घरे गइल — “मुखिया जी किताब देलन!”'},
        {t:'मास्टर साहेब से कह दीं', c:0, i:-3, res:'किताब ना आइल। लइका बिना किताब बइठल रहल।'} ] },

  { t:'schoolbus', place:'sadak', tag:'बस', who:'मास्टर साहेब', p:'master', c:'master', cost:1200,
    line:'दू गाँव के लइका स्कूल आवे खातिर चार किलोमीटर पैदल चलत बाड़न, मुखिया जी।',
    o:[ {t:'साइकिल बाँट दीं, ₹1,200', c:1200, i:5, res:'दस साइकिल बँटल। सुबह लइकन के घंटी गाँव में बजल।'},
        {t:'बस के बात करीं, अभी ना', c:0, i:-3, res:'लइका फेर पैदल चलल। मास्टर साहेब चुप रहलन।'} ] },

  { t:'talab', place:'khet', tag:'बोरिंग', who:'किसान रामदीन', p:'ramdin', c:'ramdin', cost:1600,
    line:'बोरिंग करावे के बात बा, मुखिया जी। आधा पइसा गाँव देई, आधा सरकार।',
    o:[ {t:'गाँव के हिस्सा दे दीं', c:1600, i:5, res:'बोरिंग के कागज़ शुरू भइल। किसानन के आँखि में उजास।'},
        {t:'सिरिफ बात करीं, पइसा ना दीं', c:0, i:-4, res:'बोरिंग के बात आगे ना बढ़ल।'} ] },

  { t:'dhobi', place:'ghat', tag:'धोबी', who:'सुगना दाई', p:'sugna', c:'sugna', cost:0,
    line:'धोबी के लइका बीमार बा, कपड़ा धोए के कोई नइखे, मुखिया जी।',
    o:[ {t:'गाँव के कुछ औरतन के साथ मदद कराईं', c:0, i:4, res:'दू दिन में कपड़ा बँटल। धोबी के घर चूल्हा जरल।'},
        {t:'ई त ओकरे काम बा', c:0, i:-4, res:'धोबी के घर भूख रहल। गाँव में बोल उठल।'} ] },

  { t:'bijlibill', place:'gali', tag:'बिल', who:'भोला प्रसाद', p:'bhola', c:'bhola', cost:1400,
    line:'बिजली के बिल में गलती बा, मुखिया जी। दू घर के बिल तीन गुना आइल बा।',
    o:[ {t:'बिजली दफ्तर में शिकायत लिखवाईं', c:1400, i:4, res:'बिल सुधरल। दूनो घर के पइसा बचल।'},
        {t:'लोग आपे निपटाईं', c:0, i:-3, res:'बिल भरल गइल, गाँव में कुड़बुड़।'} ] },

  { t:'jhagda3', place:'chaupal', tag:'जमीन', who:'मुनीम जी', p:'munshi', c:'munshi', cost:0,
    line:'दू गो परिवार के जमीन के नक्शा एकही बा, मुखिया जी। दूनो दावा करत बाड़न।',
    o:[ {t:'नक्शा निकलवाईं, पंचायत में सुनाईं', c:0, i:6, res:'नक्शा साफ भइल, बँटवारा लिखल गइल। दूनो पक्ष शांत।'},
        {t:'जे पहिले आइल ओकरे के दीं', c:0, i:-6, res:'दूसर पक्ष तहसील गइल। गाँव में मुकदमा चलल।'} ] },

  { t:'halwai', place:'gali', tag:'मिठाई', who:'हलवाई बाबू', p:'halwai', c:'halwai', cost:500,
    line:'स्कूल के लइकन के इनाम के बात बा, मुखिया जी। मिठाई के डिब्बा कहाँ से आई।',
    o:[ {t:'मिठाई आ इनाम के इंतजाम करीं', c:500, i:4, res:'इनाम बँटल। लइकन के चेहरा देखे लायक रहल।'},
        {t:'सिरिफ ताली बजवाईं', c:0, i:-2, res:'लइका निराश भइल। हलवाई मुँह फेरि लिहलस।'} ] }
];

/* ================= phase 2: the demand loop, in the village ================= */

/* ---- the cast, as figures in the yard ---- */
const PERSON_STYLE = {
  ramlal:  { skin: 0x8a5d3b, top: 0xe6ddc4, low: 0xd8cfb2, head: 0xcbb894 },
  sunita:  { skin: 0x9a6a45, top: 0xa8443c, low: 0xc79a63, head: 0x2a1e15, female: true },
  bhola:   { skin: 0x83552f, top: 0x8f9a86, low: 0xcfc6ab, head: 0x3a3a3a },
  master:  { skin: 0x9b7048, top: 0xd8d2c0, low: 0xcfc7b0, head: 0x2a2a2a },
  maai:    { skin: 0x7d5232, top: 0xd8d0b8, low: 0xd8d0b8, head: 0xcfc7b0, female: true, stoop: true },
  fulwa:   { skin: 0x93653f, top: 0x7d4a63, low: 0xc9a06a, head: 0x2a1e15, female: true },
  ramdin:  { skin: 0x83572f, top: 0xd9d0b4, low: 0xc6bb9c, head: 0xb9a37c },
  babuji:  { skin: 0x8b5f3c, top: 0xded6bd, low: 0xd2c9ad, head: 0x8a8a8a },
  ladka:   { skin: 0x9a6b45, top: 0xc8d0dd, low: 0x8e8e8e, head: 0x2a1e15, small: true },
  sachiv:  { skin: 0x9c7149, top: 0xe4e0d2, low: 0x4c4c58, head: 0x2a2a2a },
  pradhan: { skin: 0x8a5f3b, top: 0xf0e8d4, low: 0xe0d8c0, head: 0xd8c8a4 },
  jangli:  { skin: 0x7d5330, top: 0x6d7a86, low: 0x5a5a52, head: 0x2a2a2a },
  chaprasi:{ skin: 0x8f6340, top: 0xcfc7a8, low: 0xb9b09a, head: 0xcfc7b0 },
  sugna:   { skin: 0x8a5e3a, top: 0x9c6a86, low: 0xc09a68, head: 0xd0c6b2, female: true },
  chowkidar:{ skin: 0x7f5430, top: 0x5f6a52, low: 0xd6ccb0, head: 0x3a3a3a },
  ajay:    { skin: 0x96663f, top: 0x3f5f86, low: 0x3a3a44, head: 0x1e1710 },
  munshi:  { skin: 0x9c7149, top: 0xe8e2d2, low: 0x3f4450, head: 0x2a2a2a },
  halwai:  { skin: 0x8c6038, top: 0xd8c9a4, low: 0xe2dcc8, head: 0x2a1e15 },
  guddi:   { skin: 0x9a6b45, top: 0xb8544c, low: 0x8e8e8e, head: 0x1e1710, small: true, female: true }
};
const personMat = {};
function pmat(hex){ if (!personMat[hex]) personMat[hex] = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.95 }); return personMat[hex]; }

function bakeChildren(root, skip){
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map(), drop = [];
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    let p = o;
    while (p && p !== root){ if (skip && skip.indexOf(p) >= 0) return; p = p.parent; }
    const k = matKey(o.material);
    if (!groups.has(k)) groups.set(k, { mat: o.material, geos: [] });
    const g = o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    groups.get(k).geos.push(g);
    drop.push(o);
  });
  for (const grp of groups.values()){
    const m = new THREE.Mesh(mergeGeos(grp.geos), grp.mat);
    m.castShadow = true; m.receiveShadow = true;
    root.add(m);
  }
  drop.forEach(o => { if (o.parent) o.parent.remove(o); });
}
function makeVillager(key){
  const st = PERSON_STYLE[key] || PERSON_STYLE.ramlal;
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  const scale = st.small ? 0.74 : (st.female ? 0.94 : 1.0);
  const kid = !!st.small, woman = !!st.female;
  const skin = pmat(st.skin), top = pmat(st.top), low = pmat(st.low), headM = pmat(st.head), dark = pmat(0x181210);
  // sleeves a shade under the shirt, so the arm separates from the torso instead of merging into
  // one white slab down the back
  const sleeve = pmat(new THREE.Color(st.top).multiplyScalar(0.80).getHex());

  // legs: thigh, knee, shin, ankle, foot
  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.085, 0.86, 0); legR.position.set(0.085, 0.86, 0);
  for (const [leg, s] of [[legL, -1], [legR, 1]]){
    const cover = woman ? low : skin;
    const th = limb(0.077, 0.060, 0.40, cover); th.position.y = -0.20; leg.add(th);
    const kn = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), cover); kn.position.y = -0.41; leg.add(kn);
    const sh = limb(0.055, 0.041, 0.38, skin); sh.position.y = -0.60; leg.add(sh);
    const an = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), skin); an.position.y = -0.80; leg.add(an);
    const ft = box(0.092, 0.052, 0.225, dark, 0, -0.842, 0.055); leg.add(ft);
    body.add(leg);
  }

  // hips: a dhoti for the men, a sari skirt with pleats for the women
  if (woman){
    const skirt = new THREE.Mesh(taperShell([
      [0.232, -0.30], [0.222, -0.22], [0.205, -0.12], [0.188, -0.02], [0.170, 0.08], [0.157, 0.18], [0.152, 0.30]
    ], 16), top);
    skirt.position.y = 0.90; skirt.castShadow = true; body.add(skirt);
    for (let i = 0; i < 5; i++){
      const a = -0.55 + i * 0.275;
      const pl = box(0.045, 0.56, 0.02, top, Math.sin(a) * 0.16, 0.90, Math.cos(a) * 0.20, false);
      pl.rotation.y = a; pl.rotation.z = -a * 0.05; body.add(pl);
    }
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.163, 0.163, 0.05, 16), low);
    band.position.y = 1.185; body.add(band);
  } else {
    const dhoti = new THREE.Mesh(taperShell([
      [0.208, -0.20], [0.200, -0.13], [0.184, -0.05], [0.168, 0.03], [0.155, 0.12], [0.150, 0.20]
    ], 16), low);
    dhoti.position.y = 0.98; dhoti.castShadow = true; body.add(dhoti);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.05, 16), low);
    band.position.y = 1.185; body.add(band);
    const pleat = box(0.13, 0.34, 0.03, low, 0, 0.96, 0.185, false); body.add(pleat);
  }

  // torso, tapered, with a chest and shoulder caps
  const torso = new THREE.Mesh(taperShell([
    [0.138, -0.22], [0.148, -0.15], [0.158, -0.06], [0.165, 0.02], [0.170, 0.10], [0.175, 0.17], [0.177, 0.22]
  ], 16), top);
  torso.position.y = 1.40; torso.castShadow = true; body.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.175, 16, 12), top);
  chest.scale.set(1.0, 0.62, 0.86); chest.position.y = 1.60; chest.castShadow = true; body.add(chest);

  // arms: shoulder cap, upper arm, elbow, forearm, hand
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(-0.196, 1.585, 0); armR.position.set(0.196, 1.585, 0);
  for (const arm of [armL, armR]){
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.060, 12, 10), sleeve); cap.position.y = -0.008; arm.add(cap);
    const up = limb(0.060, 0.050, 0.13, sleeve); up.position.y = -0.080; arm.add(up);
    const upSkin = limb(0.050, 0.041, 0.15, skin); upSkin.position.y = -0.215; arm.add(upSkin);
    const el = new THREE.Mesh(new THREE.SphereGeometry(0.041, 12, 10), skin); el.position.y = -0.290; arm.add(el);
    const fo = limb(0.041, 0.034, 0.25, skin); fo.position.y = -0.425; arm.add(fo);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.040, 10, 8), skin);
    hand.scale.set(1, 1.35, 0.62); hand.position.y = -0.565; arm.add(hand);
    body.add(arm);
  }

  if (woman){
    const pallu = box(0.28, 0.44, 0.032, top, -0.02, 1.42, 0.158, false);
    pallu.rotation.z = 0.24; body.add(pallu);
    const palluFold = box(0.05, 0.40, 0.02, top, 0.095, 1.38, 0.176, false);
    palluFold.rotation.z = 0.22; body.add(palluFold);
  } else {
    // gamchha over the left shoulder: a rolled bundle lying on the shoulder cap with two soft
    // ends, the same rounded read as the mukhiya's fold. Boxes here read as a board on the back.
    // the shoulder cloth is its own muted village colour: white cloth over a white dhoti read as a
    // flat board hanging down the back. Rolled bundle with a knot on the shoulder, one end hanging
    // at the front, and a short rounded tail at the back instead of a long strip to mid-back.
    const GAM_TONES = [0x8d4a3c, 0xa9763c, 0x5f6b47];
    const gmat = pmat(GAM_TONES[(key.charCodeAt(0) + key.length) % GAM_TONES.length]);
    const gam = new THREE.Group();
    gam.position.set(-0.150, 1.618, 0.0);
    gam.rotation.z = 0.10; gam.rotation.x = 0.04;
    const gamRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.040, 0.23, 10), gmat);
    gamRoll.rotation.x = Math.PI / 2; gamRoll.castShadow = true; gam.add(gamRoll);
    const gamKnot = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), gmat);
    gamKnot.scale.set(1.10, 0.80, 0.95); gamKnot.position.set(0.004, 0.016, -0.100); gam.add(gamKnot);
    const gamFront = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.022, 0.24, 10), gmat);
    gamFront.position.set(-0.006, -0.135, 0.100); gamFront.rotation.x = 0.18; gamFront.castShadow = true; gam.add(gamFront);
    const gamBack = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.018, 0.11, 10), gmat);
    gamBack.position.set(0.006, -0.052, -0.098); gamBack.rotation.x = -0.18; gamBack.castShadow = true; gam.add(gamBack);
    body.add(gam);
  }

  // neck and head: cranium with baked face shading, cheekbones, tapered jaw, chin
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.105, 12), skin);
  neck.position.y = 1.700; body.add(neck);
  const socketM = pmat(0x7a4c2e);
  const craniumGeo = new THREE.SphereGeometry(0.104, 24, 18);
  {
    const pv = craniumGeo.attributes.position, n = pv.count;
    const col = new Float32Array(n*3), base = new THREE.Color(st.skin);
    const masks = [
      [ 0.043, -0.004, 0.088, 0.050, 0.18], [-0.043, -0.004, 0.088, 0.050, 0.18],
      [ 0.000, -0.062, 0.080, 0.045, 0.14], [ 0.000, -0.095, 0.010, 0.055, 0.12],
      [ 0.100,  0.000, -0.020, 0.048, 0.10], [-0.100, 0.000, -0.020, 0.048, 0.10]
    ];
    for (let i = 0; i < n; i++){
      const x = pv.getX(i), y = pv.getY(i), z = pv.getZ(i);
      let k = 1;
      for (const m of masks){
        const d = Math.hypot(x - m[0], y - m[1], z - m[2]);
        if (d < m[3]) k -= m[4] * (1 - d / m[3]);
      }
      k = Math.max(0.60, k);
      col[i*3] = base.r*k; col[i*3+1] = base.g*k; col[i*3+2] = base.b*k;
    }
    craniumGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const faceMat = pmat(st.skin).clone();
  faceMat.vertexColors = true; faceMat.roughness = 0.94; faceMat.color.setHex(0xffffff);
  const cranium = new THREE.Mesh(craniumGeo, faceMat);
  cranium.scale.set(0.93, 0.99, 0.90); cranium.position.set(0, 1.848, 0.006);
  cranium.castShadow = true; body.add(cranium);
  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.047, 0.088, 16), skin);
  jaw.scale.set(1, 1, 0.90); jaw.position.set(0, 1.770, 0.008); body.add(jaw);
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), skin);
  chin.scale.set(1.0, 0.85, 0.95); chin.position.set(0, 1.748, 0.030); body.add(chin);
  for (const s of [-1, 1]){
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), skin);
    cheek.scale.set(1.25, 0.85, 0.45); cheek.position.set(s * 0.050, 1.818, 0.052); body.add(cheek);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), skin);
    ear.scale.set(0.42, 1.15, 0.85); ear.position.set(s * 0.094, 1.828, -0.004); body.add(ear);
  }
  // nose: a wedge from the brow to a tip, with the nostrils suggested underneath
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.027, 0.088, 4), skin);
  nose.rotation.y = Math.PI / 4; nose.rotation.x = Math.PI / 2.05;
  nose.scale.set(1.0, 1.0, 0.80); nose.position.set(0, 1.820, 0.072); body.add(nose);
  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.0175, 12, 10), skin);
  noseTip.scale.set(1.15, 0.82, 1.0); noseTip.position.set(0, 1.798, 0.091); body.add(noseTip);
  for (const s of [-1, 1]){
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 10, 8), skin);
    wing.scale.set(0.85, 0.70, 0.75); wing.position.set(s * 0.017, 1.798, 0.078); body.add(wing);
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 8, 6), socketM);
    nostril.scale.set(1.0, 0.6, 0.7); nostril.position.set(s * 0.0105, 1.7915, 0.0865); body.add(nostril);
  }
  // eyes: almond, set into a socket, dark iris, one catchlight, an upper lid line
  const eyeWhite = pmat(0xe6e0d4);
  for (const s of [-1, 1]){
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0200, 16, 12), pmat(0x2a1a11));
    eye.scale.set(1.0, 0.60, 0.26); eye.position.set(s * 0.040, 1.8450, 0.0880); body.add(eye);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0118, 12, 10), dark);
    iris.scale.set(1, 1, 0.24); iris.position.set(s * 0.040, 1.8446, 0.0905); body.add(iris);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 8, 6), eyeWhite);
    glint.position.set(s * 0.040 + 0.0048, 1.8482, 0.0922); body.add(glint);
    const lid = box(0.036, 0.0050, 0.010, socketM, s * 0.040, 1.8535, 0.0900, false);
    lid.rotation.z = -s * 0.10; body.add(lid);
    const brow = box(0.034, 0.0070, 0.011, dark, s * 0.040, 1.8705, 0.0865, false);
    brow.rotation.z = -s * 0.14; body.add(brow);
  }
  const mouth = box(0.024, 0.005, 0.007, dark, 0, 1.776, 0.0895, false); body.add(mouth);
  if (!woman && !kid){
    for (const s of [-1, 1]){
      const a1 = box(0.016, 0.0062, 0.013, dark, s * 0.0080, 1.7905, 0.0925, false); a1.rotation.z = -s * 0.05; body.add(a1);
      const a2 = box(0.014, 0.0058, 0.012, dark, s * 0.0205, 1.7885, 0.0905, false); a2.rotation.z = -s * 0.22; body.add(a2);
      const a3 = box(0.011, 0.0050, 0.010, dark, s * 0.0315, 1.7845, 0.0865, false); a3.rotation.z = -s * 0.45; body.add(a3);
    }
  }

  // head covering: hair and topi hug the skull instead of sitting on it like a helmet
  if (woman){
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.104, 24, 16, 0, Math.PI*2, 0, Math.PI*0.34), headM);
    crown.scale.set(0.955, 1.02, 0.99); crown.position.set(0, 1.848, 0); crown.castShadow = true; body.add(crown);
    const backHair = new THREE.Mesh(new THREE.SphereGeometry(0.104, 20, 16, Math.PI, Math.PI, 0, Math.PI*0.76), headM);
    backHair.scale.set(0.955, 1.02, 0.99); backHair.position.set(0, 1.848, 0); body.add(backHair);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), headM);
    bun.scale.set(1, 0.9, 0.8); bun.position.set(0, 1.800, -0.104); body.add(bun);
    const bindi = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 6, 5), dark);
    bindi.position.set(0, 1.879, 0.089); body.add(bindi);
  } else if (st.head){
    const hc = new THREE.Color(st.head);
    const pale = (hc.r + hc.g + hc.b) > 0.72;
    if (pale){
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.104, 22, 14, 0, Math.PI*2, 0, Math.PI*0.335), headM);
      cap.scale.set(0.925, 1.0, 0.965); cap.position.set(0, 1.856, 0); cap.castShadow = true; body.add(cap);
      const sideHair = new THREE.Mesh(new THREE.SphereGeometry(0.104, 18, 14, Math.PI, Math.PI, 0, Math.PI*0.62), dark);
      sideHair.scale.set(0.95, 1.02, 0.99); sideHair.position.set(0, 1.848, 0); body.add(sideHair);
    } else {
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.104, 22, 16, 0, Math.PI*2, 0, Math.PI*0.32), headM);
      crown.scale.set(0.955, 1.02, 0.99); crown.position.set(0, 1.848, 0); crown.castShadow = true; body.add(crown);
      const backHair = new THREE.Mesh(new THREE.SphereGeometry(0.104, 18, 14, Math.PI, Math.PI, 0, Math.PI*0.56), headM);
      backHair.scale.set(0.955, 1.02, 0.99); backHair.position.set(0, 1.848, 0); body.add(backHair);
    }
  }

  if (st.stoop){ body.rotation.x = 0.16; body.position.y = -0.04; }
  bakeChildren(body, [legL, legR, armL, armR]);
  bakeChildren(legL); bakeChildren(legR); bakeChildren(armL); bakeChildren(armR);
  g.scale.setScalar(scale);
  g.userData = { body, legL, legR, armL, armR, bob: Math.random() * 6 };
  return g;
}

/* ---- game state ---- */
const DAY_SECONDS = 150;
const DAYS = 7, PER_DAY = 4, DECAY = 3, DAY_INCOME = 3000;
const MAX_IZZAT = 160, WIN_IZZAT = 155, WIN_ALT = 152, WIN_ALT_ALLIES = 6;
const ALLY_REL = 58;   // the trust a man needs to stand with you on the day
const WORKS = {
  well:    { gain: 4, label: 'कुआँ' },
  school:  { gain: 3, label: 'स्कूल के छत' },
  lane:    { gain: 2, label: 'पक्का रस्ता' },
  canal:   { gain: 3, label: 'नहर' },
  ghat:    { gain: 2, label: 'पोखरा के घाट' },
  chaupal: { gain: 2, label: 'चौपाल के छप्पर' }
};
const G = {
  mode: 'idle', izzat: 70, money: 6000, timeLeft: DAY_SECONDS, rel: {},
  order: [], at: 0, current: null, villager: null, phase: 'idle', timer: 0,
  lastResult: '', peak: 70,
  day: 1, works: {}, used: {}, doneToday: 0, allies: 0, onceUsed: 0, dayMoves: [], history: [], task: null, actionDone: false, warned: false, shake: 0,
  callbacks: [], saidToday: false
};
const castGroup = new THREE.Group();
scene.add(castGroup);

// where the queue stands, and where the speaker stops to talk
// how high the walkable ground sits at a point: the two raised platforms, everything else flat
const PLATFORMS = [
  { x: 0, z: -20.5, hx: 4.5, hz: 3.2, y: 0.55 },     // chaupal
  { x: -5.4, z: 18.2, hx: 1.6, hz: 1.1, y: 0.42 }    // chabutara under the neem
];
function groundAt(x, z){
  for (const p of PLATFORMS){
    if (Math.abs(x - p.x) <= p.hx && Math.abs(z - p.z) <= p.hz) return p.y;
  }
  return 0;
}

// the physical jobs: a ring to stand in, a button to press, sometimes two stages
// a stable voice key per demand, in the order they are written
DEMANDS.forEach((d, i) => { d.vk = 'd' + String(i + 1).padStart(2, '0'); });

const ACTIONS = {
  sadak:    { short: 'गड्ढा नापीं', stages: [ { x: 2.2, z: 7.0, r: 2.2, btn: 'गड्ढा नापीं', hold: 0.6 } ] },
  pump:     { short: 'पंप चलाईं', stages: [ { x: -4.9, z: 3.6, r: 2.4, btn: 'पंप चलाईं', hold: 2.0 } ] },
  tractor:  { short: 'ट्रैक्टर लादीं', stages: [
                { x: -14.5, z: 20.0, r: 3.0, btn: 'बोरा लादीं', hold: 1.2 },
                { x: 12.0, z: -14.0, r: 3.4, btn: 'खेत में उतारीं', hold: 1.2 } ] },
  separate: { short: 'बीच में जाईं', stages: [ { x: 0.0, z: -19.2, r: 2.0, btn: 'बीच में खड़े रहीं', hold: 1.5 } ] }
};

const WAIT_SPOTS = [[-3.0, -17.4], [2.9, -17.6], [-1.2, -18.2], [4.0, -18.6], [-4.2, -18.4], [0.8, -18.9]];
const TALK_SPOT = [0.0, -16.6];
const APPROACH = [0.0, -11.5];

/* ---- HUD and card, drawn in HTML over the canvas ---- */
const ui = document.createElement('div');
ui.id = 'ui';
ui.innerHTML = `
<div id="hud">
  <div class="pill"><span>इज़्ज़त</span><b id="hudIzzat">70</b></div>
  <div class="pill"><span>पइसा</span><b id="hudMoney">₹6,000</b></div>
  <div class="pill"><span>समय</span><b id="hudTime">2:30</b></div>
  <div class="pill"><span>दिन</span><b id="hudDay">1/7</b></div>
  <div class="pill"><span>साथी</span><b id="hudAllies">0</b></div>
</div>
<div id="card" hidden>
  <div class="who"><b id="cardWho"></b><i id="cardRole"></i></div>
  <p id="cardLine"></p>
  <div id="cardOpts"></div>
</div>
<div id="radioPanel" hidden>
  <div class="rpHead"><b>रेडियो</b><span id="rpClose" role="button">बंद</span></div>
  <div class="rpRow" id="rpPresets"></div>
  <div class="rpSearch">
    <input id="rpQuery" type="search" placeholder="गाना खोजीं…" autocomplete="off">
    <button id="rpGo">खोजीं</button>
  </div>
  <div id="rpResults"></div>
  <div id="rpPlayerBox" hidden><div id="rpNow"></div><div id="rpFrame"></div></div>
</div>
<div id="tutCard" hidden>
  <h3>ई का बा?</h3>
  <p>गाँव के आदमी तोहरा से कुछ माँगत बा। <b>नीचे तीन में से एक चुनीं</b> — जे चुनब, ओकर असर पड़ी।</p>
  <p><b>इज़्ज़त</b> से गाँव के भरोसा बा, <b>पइसा</b> से काम होला। इज़्ज़त <b>155</b> भइल त चुनाव जीतब, नइखे त 152 अउरी 6 साथी से।</p>
  <p>चमकत गोला देखब? उहाँ चलीं, आप काम करीं — त पइसा ना लागी।</p>
  <button id="tutOk">समझ गइल</button>
</div>
<div id="joyHint" hidden>इहाँ से चलीं</div>
<div id="taskStrip" hidden></div>
<div id="actBtn" hidden><span id="actLabel"></span></div>
<div id="toast" hidden></div>
<div id="endScreen" hidden>
  <h2 id="endTitle"></h2>
  <div class="rule"></div>
  <p id="endLine"></p>
  <div id="endStats"></div>
  <div id="endPeople"></div>
  <button id="again">फेर खेलीं</button>
</div>`;
document.body.appendChild(ui);

const style = document.createElement('style');
style.textContent = `
#ui{position:fixed;inset:0;pointer-events:none;font-family:inherit;color:#f3ede0}
#hud{position:absolute;top:92px;left:10px;right:10px;display:flex;gap:6px;justify-content:center}
#hud .pill{background:rgba(16,13,10,.62);border:1px solid rgba(242,232,213,.16);border-radius:999px;
  padding:5px 10px;font-size:11px;display:flex;gap:6px;align-items:baseline;backdrop-filter:blur(4px)}
#hud .pill span{color:#b9ac93}
#hud .pill b{font-size:13px;color:#f6efdf}
#card{position:absolute;left:8px;right:8px;bottom:8px;background:rgba(13,10,8,.985);border:1px solid rgba(242,232,213,.26);
  box-shadow:0 10px 34px rgba(0,0,0,.55);backdrop-filter:blur(6px);
  border-radius:14px;padding:12px 12px 10px;pointer-events:auto;max-height:62vh;overflow:auto}
body.card-open #hint{display:none}
/* portrait: card clears the joystick completely (pad top = 18+120 = 138px) */
@media (orientation:portrait){
  #card{left:8px;right:8px;bottom:calc(150px + env(safe-area-inset-bottom));max-height:44vh}
  #hud{top:calc(84px + env(safe-area-inset-top))}
}
/* landscape: card docked to the right, joystick and walking space on the left */
@media (orientation:landscape){
  #card{left:auto;right:8px;top:calc(54px + env(safe-area-inset-top));bottom:auto;
    width:min(44vw,400px);max-height:calc(100% - 66px - env(safe-area-inset-top))}
  #note{display:none}
  #hud{top:calc(54px + env(safe-area-inset-top));left:10px;right:auto;justify-content:flex-start}
  #hint{bottom:calc(18px + env(safe-area-inset-bottom));right:auto;left:150px;text-align:left}
}
#cardOpts button.poor{cursor:not-allowed}
#cardOpts button.defer{background:rgba(242,232,213,.03);border-style:dashed}
#card.strip{padding:10px 12px;border-radius:12px}
#card.strip .who{display:none}
#card.strip p{margin:0 0 6px;font-size:12.5px;line-height:1.45}
#taskStrip{position:absolute;left:8px;right:8px;bottom:8px;background:rgba(13,10,8,.985);
  border:1px solid rgba(224,168,106,.5);border-radius:12px;padding:9px 12px;pointer-events:none;
  font-size:12px;line-height:1.45;color:#e9e1cf;box-shadow:0 10px 30px rgba(0,0,0,.5)}
#taskStrip b{color:#f0c48a;font-weight:600}
#actBtn{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(24px + env(safe-area-inset-bottom));
  background:#8a5a2b;border:1px solid #e0a86a;color:#fff6e6;border-radius:999px;
  padding:14px 26px;font:inherit;font-size:15px;font-weight:600;pointer-events:auto;
  box-shadow:0 8px 24px rgba(0,0,0,.5);min-width:170px;text-align:center}
#actBtn[hidden],#taskStrip[hidden]{display:none!important}
#topTools{margin-left:auto;display:flex;align-items:center;gap:6px;pointer-events:none}
#tutCard{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(330px,86vw);
  background:rgba(13,10,8,.985);border:1px solid rgba(224,168,106,.55);border-radius:14px;padding:16px 16px 12px;
  pointer-events:auto;z-index:12;box-shadow:0 18px 50px rgba(0,0,0,.7)}
#tutCard[hidden]{display:none!important}
#tutCard h3{margin:0 0 8px;font-size:15px;color:#f0c48a}
#tutCard p{margin:0 0 9px;font-size:12.5px;line-height:1.6;color:#e9e1cf}
#tutCard b{color:#f6efdf}
#tutCard button{width:100%;margin-top:4px;background:#8a5a2b;border:1px solid #e0a86a;color:#fff6e6;
  border-radius:10px;padding:11px;font:inherit;font-size:14px;font-weight:600}
#joyHint{position:absolute;left:22px;bottom:calc(150px + env(safe-area-inset-bottom));pointer-events:none;
  background:rgba(13,10,8,.9);border:1px solid rgba(224,168,106,.5);color:#f0c48a;border-radius:999px;
  padding:6px 12px;font-size:11.5px;z-index:9;transition:opacity .8s}
#joyHint[hidden]{display:none!important}
#radioBtn{pointer-events:auto;font:inherit;font-size:10.5px;letter-spacing:.04em;text-transform:none;
  background:rgba(16,13,10,.55);border:1px solid var(--line);color:var(--muted);border-radius:999px;padding:4px 10px;cursor:pointer}
#radioBtn.on{border-color:#e0a86a;color:#f0c48a}
#radioPanel{position:absolute;top:calc(88px + env(safe-area-inset-top));right:10px;width:min(320px,86vw);
  max-height:56vh;overflow:auto;background:rgba(13,10,8,.98);border:1px solid rgba(242,232,213,.24);
  border-radius:12px;padding:10px;pointer-events:auto;z-index:8;box-shadow:0 14px 40px rgba(0,0,0,.6)}
#radioPanel[hidden]{display:none!important}
#radioPanel .rpHead{display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#f0c48a;margin-bottom:8px}
#radioPanel #rpClose{color:#b9ac93;font-size:11px;padding:2px 8px;border:1px solid rgba(242,232,213,.2);border-radius:999px}
#radioPanel .rpRow{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
#radioPanel .rpRow button{flex:1;min-width:88px;background:rgba(242,232,213,.06);border:1px solid rgba(242,232,213,.18);
  color:#e9e1cf;border-radius:8px;padding:7px 6px;font:inherit;font-size:11px}
#radioPanel .rpRow button.on{border-color:#e0a86a;color:#f0c48a;background:rgba(224,168,106,.14)}
#radioPanel .rpSearch{display:flex;gap:6px;margin-bottom:6px}
#radioPanel input{flex:1;background:rgba(242,232,213,.06);border:1px solid rgba(242,232,213,.2);border-radius:8px;
  color:#f3ede0;font:inherit;font-size:12px;padding:7px 9px;min-width:0}
#radioPanel #rpGo{background:#8a5a2b;border:1px solid #e0a86a;color:#fff6e6;border-radius:8px;padding:7px 12px;font:inherit;font-size:12px}
#radioPanel #rpResults{display:flex;flex-direction:column;gap:5px}
#radioPanel .rpRes{text-align:left;background:rgba(242,232,213,.04);border:1px solid rgba(242,232,213,.14);
  color:#e9e1cf;border-radius:8px;padding:6px 8px;font:inherit;font-size:11px;line-height:1.4}
#radioPanel #rpPlayerBox{margin-top:8px}
#radioPanel #rpNow{font-size:11px;color:#b9ac93;margin-bottom:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#radioPanel #rpFrame iframe{width:100%;height:150px;border:0;border-radius:8px;background:#000}
@media (orientation:landscape){
  #radioPanel{left:10px;right:auto;top:calc(54px + env(safe-area-inset-top));width:min(300px,40vw);
    max-height:calc(100% - 200px)}
}
@media (orientation:portrait){
  #radioPanel{max-height:calc(100% - 480px)}
}
@media (orientation:portrait){
  /* strip sits above the joystick, the action button sits above the strip */
  #taskStrip{bottom:calc(150px + env(safe-area-inset-bottom))}
  #actBtn{bottom:calc(226px + env(safe-area-inset-bottom))}
}
@media (orientation:landscape){
  #taskStrip{bottom:calc(10px + env(safe-area-inset-bottom))}
  #actBtn{left:calc(50% - 90px);bottom:calc(86px + env(safe-area-inset-bottom))}
}
#card .who{display:flex;gap:8px;align-items:baseline;margin-bottom:6px}
#card .who b{font-size:13px;color:#f6efdf}
#card .who i{font-size:10px;color:#b9ac93;font-style:normal}
#card p{margin:0 0 9px;font-size:12.5px;line-height:1.55;color:#e9e1cf}
#cardOpts{display:flex;flex-direction:column;gap:7px}
#cardOpts button{pointer-events:auto;text-align:left;background:rgba(242,232,213,.07);border:1px solid rgba(242,232,213,.2);
  color:#f3ede0;border-radius:10px;padding:9px 11px;font:inherit;font-size:12.5px;line-height:1.4}
#cardOpts button:active{background:rgba(242,232,213,.16)}
#cardOpts button .cost{display:block;font-size:10.5px;color:#b9ac93;margin-top:3px}
#cardOpts button.poor{opacity:.45}
/* the toast lives at the top: it must never cover the card's choices or the joystick */
#toast{position:absolute;left:8px;right:8px;top:calc(120px + env(safe-area-inset-top));background:rgba(18,14,11,.94);border-radius:12px;
  padding:9px 12px;font-size:12.5px;line-height:1.5;color:#e9e1cf;border:1px solid rgba(242,232,213,.16);text-align:center;
  box-shadow:0 8px 24px rgba(0,0,0,.45)}
@media (orientation:landscape){
  #toast{top:auto;bottom:calc(10px + env(safe-area-inset-bottom));left:150px;right:auto;
    width:min(40vw,320px);text-align:left}
}
#card[hidden],#toast[hidden],#endScreen[hidden]{display:none!important}
#endScreen{position:absolute;inset:0;background:rgba(8,6,5,.985);display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:10px;padding:22px;text-align:center;pointer-events:auto}
#endScreen h2{margin:0;font-size:26px;color:#f6efdf;letter-spacing:.4px}
#endScreen .rule{width:64px;height:1px;background:rgba(224,168,106,.6);margin:4px 0 6px}
#endScreen .rule{width:54px;height:1px;background:rgba(242,232,213,.35);margin:2px 0 4px}
#endScreen p{margin:0;font-size:13.5px;color:#e6dcc6;max-width:30em;line-height:1.6}
#endStats{font-size:14px;color:#f6efdf;font-weight:500}
#endStats b{color:#f0c48a}
#endPeople{font-size:13.5px;color:#e2d8c2;line-height:1.85}
#endStats .endSmall{font-size:13.5px;line-height:1.55;color:#ded3bd;margin-top:7px}
#endStats .endSmall b{color:#f7dca6}
#endStats .endHead{color:#e8dfcb;margin-top:9px}
#endStats .endWin{color:#c2ea9f}
#endStats .endGap{color:#f5d59e}
#endScreen button{pointer-events:auto;margin-top:6px;background:#3b4a44;color:#f3ede0;border:0;border-radius:10px;
  padding:11px 18px;font:inherit;font-size:13px}
/* the radio, voice and ambience controls sit under the end overlays and cannot be clicked there:
   hide them while an overlay is up so they do not read as broken buttons */
body.overlay-open #topTools,body.overlay-open #radioPanel{visibility:hidden}
`;
document.head.appendChild(style);
const elHudIzzat = document.getElementById('hudIzzat'), elHudMoney = document.getElementById('hudMoney'),
      elHudTime = document.getElementById('hudTime'), elCard = document.getElementById('card'),
      elCardWho = document.getElementById('cardWho'), elCardRole = document.getElementById('cardRole'),
      elCardLine = document.getElementById('cardLine'), elCardOpts = document.getElementById('cardOpts'),
      elToast = document.getElementById('toast'), elEnd = document.getElementById('endScreen'),
      elHudDay = document.getElementById('hudDay'), elHudAllies = document.getElementById('hudAllies'),
      elStrip = document.getElementById('taskStrip'), elAct = document.getElementById('actBtn'),
      elActLabel = document.getElementById('actLabel');

// the end overlays cover the top bar: its sound controls are dead there, so hide them while one is up
function showEndOverlay(){ document.body.classList.add('overlay-open'); elEnd.hidden = false; }
function hideEndOverlay(){ document.body.classList.remove('overlay-open'); elEnd.hidden = true; }

function money(n){ return '₹' + n.toLocaleString('en-IN'); }
function syncHud(){
  elHudIzzat.textContent = Math.round(G.izzat);
  elHudMoney.textContent = money(G.money);
  const t = Math.max(0, Math.ceil(G.timeLeft));
  elHudTime.textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  if (elHudDay) elHudDay.textContent = G.day + '/' + DAYS;
  if (elHudAllies) elHudAllies.textContent = String(allies().length);
}

/* ---- voice: recorded files first, the browser voice only if a file is missing ---- */
let voiceOn = true;
const VOICE_DIR = 'voice/';
const VOICE_FILES = {};          // key -> filename; filled by VOICE_MANIFEST below
const VOICE_MANIFEST = {
  // one file per demand, numbered in DEMANDS order: d01 .. d45
  d01: 'd01.mp3',
  d02: 'd02.mp3',
  d03: 'd03.mp3',
  d04: 'd04.mp3',
  d05: 'd05.mp3',
  d06: 'd06.mp3',
  d07: 'd07.mp3',
  d08: 'd08.mp3',
  d09: 'd09.mp3',
  d10: 'd10.mp3',
  d11: 'd11.mp3',
  d12: 'd12.mp3',
  d13: 'd13.mp3',
  d14: 'd14.mp3',
  d15: 'd15.mp3',
  d16: 'd16.mp3',
  d17: 'd17.mp3',
  d18: 'd18.mp3',
  d19: 'd19.mp3',
  d20: 'd20.mp3',
  d21: 'd21.mp3',
  d22: 'd22.mp3',
  d23: 'd23.mp3',
  d24: 'd24.mp3',
  d25: 'd25.mp3',
  d26: 'd26.mp3',
  d27: 'd27.mp3',
  d28: 'd28.mp3',
  d29: 'd29.mp3',
  d30: 'd30.mp3',
  d31: 'd31.mp3',
  d32: 'd32.mp3',
  d33: 'd33.mp3',
  d34: 'd34.mp3',
  d35: 'd35.mp3',
  d36: 'd36.mp3',
  d37: 'd37.mp3',
  d38: 'd38.mp3',
  d39: 'd39.mp3',
  d40: 'd40.mp3',
  d41: 'd41.mp3',
  d42: 'd42.mp3',
  d43: 'd43.mp3',
  d44: 'd44.mp3',
  d45: 'd45.mp3',
  day_hi: 'day_hi.mp3',
  day_mid: 'day_mid.mp3',
  day_low: 'day_low.mp3',
  hint_work: 'hint_work.mp3',
  pass1: 'pass1.mp3',
  pass2: 'pass2.mp3',
  pass3: 'pass3.mp3',
  pass4: 'pass4.mp3',
  arg1: 'arg1.mp3',
  arg2: 'arg2.mp3',
  arg3: 'arg3.mp3',
  arg4: 'arg4.mp3',
};
for (const k in VOICE_MANIFEST) VOICE_FILES[k] = VOICE_MANIFEST[k];
const VOICE_CACHE = {};          // key -> HTMLAudioElement
const VOICE_READY = {};          // key -> true once the file can play
let voiceNow = null;

function voiceKeyFor(tag){ return VOICE_FILES[tag] || null; }

function preloadVoice(keys){
  for (const k of keys){
    const f = VOICE_FILES[k];
    if (!f || VOICE_CACHE[k]) continue;
    try {
      const a = new Audio(VOICE_DIR + f + '?v=2');
      a.preload = 'auto';
      a.addEventListener('canplaythrough', () => { VOICE_READY[k] = true; });
      a.addEventListener('error', () => { VOICE_READY[k] = false; });
      VOICE_CACHE[k] = a;
    } catch (e) {}
  }
}

const VOICE = { now: null, busy: false, prio: 0, timer: null };
function voiceRelease(){
  clearTimeout(VOICE.timer);
  VOICE.now = null; VOICE.busy = false; VOICE.prio = 0;
  duckMusic(false);
}
function voiceStop(){
  if (VOICE.now){ try { VOICE.now.pause(); VOICE.now.currentTime = 0; } catch (e) {} }
  try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
  voiceRelease();
}
/* one line at a time. prio 0 is a greeting or village chatter: dropped if anything is already
   speaking. prio 2 belongs to the moment (a demand, a result, the day's close) and takes the channel. */
function voiceClaim(prio, ms){
  if (VOICE.busy && prio <= VOICE.prio) return false;
  voiceStop();
  VOICE.busy = true; VOICE.prio = prio;
  clearTimeout(VOICE.timer);
  VOICE.timer = setTimeout(voiceRelease, ms || 9000);   // a clip that never fires 'ended' cannot hold the channel
  duckMusic(true);
  return true;
}
function playVoiceFile(key, onDone, prio){
  const a = VOICE_CACHE[key];
  if (!a || !voiceOn) return false;
  if (VOICE_READY[key] === false) return false;      // the file itself failed: the caller may fall back
  if (!voiceClaim(prio === undefined ? 2 : prio, 12000)) return false;
  VOICE.now = a;
  a.volume = 1;
  a.onended = () => { if (VOICE.now === a) voiceRelease(); if (onDone) onDone(); };
  a.onerror = () => { if (VOICE.now === a) voiceRelease(); if (onDone) onDone(); };
  const go = () => {
    try {
      const pr = a.play();
      if (pr && pr.catch) pr.catch(() => { if (VOICE.now === a) voiceRelease(); if (onDone) onDone(); });
    } catch (e) { if (VOICE.now === a) voiceRelease(); }
  };
  if (VOICE_READY[key] || a.readyState >= 2){
    a.currentTime = 0;
    go();
  } else {
    // the clip exists but is still buffering: start it the moment it can play, do not hand the line to the browser voice
    const once = () => { a.removeEventListener('canplay', once); a.currentTime = 0; go(); };
    a.addEventListener('canplay', once);
    try { a.load(); } catch (e) {}
  }
  return true;
}
function syncSoundBtn(){
  const b = document.getElementById('sndBtn');
  if (b) b.textContent = voiceOn ? 'आवाज चालू' : 'आवाज बंद';
  if (typeof syncAmbienceBtn === 'function') syncAmbienceBtn();
}
/* ---- the radio panel: our own presets, and a YouTube search that plays in a visible embed ---- */
const RADIO = { open: false, videoId: null, videoTitle: '', results: [] };
const PIPED = 'https://api.piped.private.coffee/search';

function renderPresets(){
  const row = document.getElementById('rpPresets');
  row.innerHTML = '';
  for (const id in PRESETS){
    const b = document.createElement('button');
    b.textContent = PRESETS[id].name;
    b.className = (MUSIC_STATE.current === id && !RADIO.videoId) ? 'on' : '';
    b.onclick = () => {
      RADIO.videoId = null;
      document.getElementById('rpPlayerBox').hidden = true;
      document.getElementById('rpFrame').innerHTML = '';
      MUSIC_STATE.current = id;
      try { sessionStorage.setItem('mj_radio', JSON.stringify({ preset: id })); } catch (e) {}
      if (!music.started) startGeneratedMusic();
      if (music.master && music.ctx) music.master.gain.setTargetAtTime(1, music.ctx.currentTime, 0.4);
      renderPresets();
    };
    row.appendChild(b);
  }
}

function playVideo(id, title){
  RADIO.videoId = id; RADIO.videoTitle = title || '';
  document.getElementById('rpPlayerBox').hidden = false;
  document.getElementById('rpNow').textContent = title || '';
  document.getElementById('rpFrame').innerHTML =
    '<iframe src="https://www.youtube.com/embed/' + id + '?autoplay=1&rel=0" allow="autoplay; encrypted-media" ' +
    'allowfullscreen title="' + (title || 'YouTube').replace(/"/g, '') + '"></iframe>';
  // our own loop steps aside while the embed plays
  if (music.master && music.ctx) music.master.gain.setTargetAtTime(0.0001, music.ctx.currentTime, 0.15);
  try { sessionStorage.setItem('mj_radio', JSON.stringify({ video: id, title: title || '' })); } catch (e) {}
  renderPresets();
}

async function searchSongs(q){
  const box = document.getElementById('rpResults');
  box.innerHTML = '<div style="font-size:11px;color:#b9ac93;padding:4px">खोजत बानी…</div>';
  try {
    const r = await fetch(PIPED + '?q=' + encodeURIComponent(q) + '&filter=videos', { headers: { Accept: 'application/json' } });
    const j = await r.json();
    const items = (j.items || []).filter(it => it.url && it.url.indexOf('v=') > 0).slice(0, 6);
    RADIO.results = items;
    box.innerHTML = '';
    if (!items.length){ box.innerHTML = '<div style="font-size:11px;color:#b9ac93;padding:4px">कुछ नइखे मिलल।</div>'; return; }
    for (const it of items){
      const id = it.url.split('v=')[1].split('&')[0];
      const b = document.createElement('button');
      b.className = 'rpRes';
      b.textContent = (it.title || '').slice(0, 70);
      b.onclick = () => playVideo(id, it.title || '');
      box.appendChild(b);
    }
  } catch (e){
    box.innerHTML = '<div style="font-size:11px;color:#e08a6a;padding:4px">खोज नइखे चलल — फेर कोसिस करीं।</div>';
  }
}

document.getElementById('radioBtn').addEventListener('click', () => {
  const panel = document.getElementById('radioPanel');
  panel.hidden = !panel.hidden;
  RADIO.open = !panel.hidden;
  document.getElementById('radioBtn').classList.toggle('on', RADIO.open);
  if (RADIO.open) renderPresets();
});
document.getElementById('rpClose').addEventListener('click', () => {
  document.getElementById('radioPanel').hidden = true; RADIO.open = false;
  document.getElementById('radioBtn').classList.remove('on');
});
document.getElementById('rpGo').addEventListener('click', () => {
  const q = document.getElementById('rpQuery').value.trim();
  if (q) searchSongs(q);
});
document.getElementById('rpQuery').addEventListener('keydown', e => {
  if (e.key === 'Enter'){ e.preventDefault(); const q = e.target.value.trim(); if (q) searchSongs(q); }
});

document.getElementById('sndBtn').addEventListener('click', () => {
  voiceOn = !voiceOn;
  syncSoundBtn();
  if (!voiceOn){
    try { speechSynthesis.cancel(); } catch (e) {}
    if (VOICE.now){ try { VOICE.now.pause(); } catch (e) {} }
    voiceRelease();
    if (MUSIC_STATE.el) MUSIC_STATE.el.volume = 0;
    if (RADIO.videoId){
      RADIO.mutedSrc = document.getElementById('rpFrame').innerHTML;
      document.getElementById('rpFrame').innerHTML = '';
    }
    if (music.master && music.ctx) music.master.gain.setTargetAtTime(0.0001, music.ctx.currentTime, 0.12);
  } else {
    if (MUSIC_STATE.el) MUSIC_STATE.el.volume = (MUSIC_MANIFEST[MUSIC_STATE.current] || {}).volume || 0.5;
    if (RADIO.videoId && RADIO.mutedSrc){
      document.getElementById('rpFrame').innerHTML = RADIO.mutedSrc;
      RADIO.mutedSrc = null;
    }
    if (music.master && music.ctx) music.master.gain.setTargetAtTime(1, music.ctx.currentTime, 0.4);
    duckMusic(false);
  }
});
function speak(text, who, key, prio){
  if (!voiceOn) return;
  prio = prio === undefined ? 2 : prio;
  const k = key && VOICE_FILES[key] ? key : null;
  if (k && playVoiceFile(k, null, prio)) return;
  // no clip for this line: the browser voice covers it only when the line belongs to the moment.
  // village chatter with no clip stays silent rather than talking over the card in a robot voice.
  if (prio <= 0) return;
  if (!window.speechSynthesis) return;
  if (!voiceClaim(prio, 9000)) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    const st = CAST[who] || {};
    u.lang = 'hi-IN'; u.pitch = st.pitch || 1; u.rate = st.rate || 1;
    const hi = speechSynthesis.getVoices().find(v => /hi|Hindi/i.test(v.lang + v.name));
    if (hi) u.voice = hi;
    u.onend = voiceRelease; u.onerror = voiceRelease;
    speechSynthesis.speak(u);
  } catch (e) { voiceRelease(); }
}

let audioCtx = null;
let music = { started: false, ctx: null, master: null, gain: null, noise: null, next: 0, step: 0, timer: null };
const PRESETS = {
  folk1: { name: 'सुबह के रेडियो', beat: 0.375,
    scale: [293.66, 329.63, 349.23, 392.00, 440.00],
    melody: [0, -1, 2, 1, 0, 3, -1, 2, 4, 3, 2, 1, 0, 2, -1, 0] },
  folk2: { name: 'खेत के धुन', beat: 0.32,
    scale: [261.63, 293.66, 311.13, 349.23, 392.00],
    melody: [0, 2, -1, 3, 2, -1, 1, 0, 4, -1, 3, 2, 1, -1, 0, -1] },
  folk3: { name: 'चुनाव के ढोल', beat: 0.43,
    scale: [220.00, 261.63, 293.66, 329.63, 392.00],
    melody: [0, -1, 0, 2, 3, -1, 2, 1, 0, 2, -1, 4, 3, -1, 2, 0] }
};
const BEAT = 0.375;

// one slot, one file. Drop an audio file in and set its src here; nothing in the game changes.
const MUSIC_MANIFEST = {
  folk1: { title: 'गाँव के रेडियो', src: null, volume: 0.5 }
};
const MUSIC_STATE = { current: 'folk1', el: null, usingFile: false, video: null };

function startMusic(){
  const track = MUSIC_MANIFEST[MUSIC_STATE.current];
  if (track && track.src && !MUSIC_STATE.el){
    try {
      const a = new Audio(track.src);
      a.loop = true; a.volume = (track.volume || 0.5);
      a.play().then(() => { MUSIC_STATE.el = a; MUSIC_STATE.usingFile = true; }).catch(() => {});
    } catch (e) {}
  }
  startGeneratedMusic();
  startAmbience();
}
function setMusicTrack(id, src){
  if (src !== undefined && MUSIC_MANIFEST[id]) MUSIC_MANIFEST[id].src = src;
  MUSIC_STATE.current = id;
  if (MUSIC_STATE.el){ try { MUSIC_STATE.el.pause(); } catch (e) {} MUSIC_STATE.el = null; MUSIC_STATE.usingFile = false; }
  startMusic();
}

function startGeneratedMusic(){
  if (music.started) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    const ctx = audioCtx;
    if (ctx.state === 'suspended') ctx.resume();
    music.ctx = ctx;
    music.master = ctx.createGain(); music.master.gain.value = 0.0001; music.master.connect(ctx.destination);
    music.gain = ctx.createGain(); music.gain.gain.value = 0.20; music.gain.connect(music.master);
    const drone = ctx.createOscillator(); drone.type = 'sine'; drone.frequency.value = 146.83;
    const dg = ctx.createGain(); dg.gain.value = 0.05; drone.connect(dg); dg.connect(music.gain); drone.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.16;
    const lg = ctx.createGain(); lg.gain.value = 0.02; lfo.connect(lg); lg.connect(dg.gain); lfo.start();
    music.noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
    const nd = music.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / nd.length, 2.2);
    music.next = ctx.currentTime + 0.15; music.step = 0;
    music.master.gain.setTargetAtTime(1, ctx.currentTime, 1.4);
    music.timer = setInterval(scheduleMusic, 40);
    music.started = true;
  } catch (e) {}
}

/* ---- ambience: wind, birds and crickets, all synthesized here; no recording is loaded ---- */
const AMBI = { started: false, on: true, master: null, ctx: null, nextBird: 0, nextCricket: 0, timer: null };
window.__ambi = AMBI;
function startAmbience(){
  if (AMBI.started) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    const ctx = audioCtx;
    if (ctx.state === 'suspended') ctx.resume();
    AMBI.ctx = ctx;
    const master = ctx.createGain(); master.gain.value = 0.0001; master.connect(ctx.destination);
    AMBI.master = master;
    const len = Math.floor(ctx.sampleRate * 4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++){
      const w = Math.random() * 2 - 1;
      last = last * 0.96 + w * 0.04;
      d[i] = last * 5.5 + w * 0.18;
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 430; lp.Q.value = 0.55;
    const wg = ctx.createGain(); wg.gain.value = 0.15;
    src.connect(lp); lp.connect(wg); wg.connect(master);
    const l1 = ctx.createOscillator(); l1.frequency.value = 0.07;
    const l1g = ctx.createGain(); l1g.gain.value = 0.055; l1.connect(l1g); l1g.connect(wg.gain);
    const l2 = ctx.createOscillator(); l2.frequency.value = 0.031;
    const l2g = ctx.createGain(); l2g.gain.value = 140; l2.connect(l2g); l2g.connect(lp.frequency);
    src.start(); l1.start(); l2.start();
    AMBI.nextBird = ctx.currentTime + 2.0; AMBI.nextCricket = ctx.currentTime + 1.0;
    master.gain.setTargetAtTime((AMBI.on && voiceOn) ? 1 : 0.0001, ctx.currentTime, 2.0);
    AMBI.timer = setInterval(tickAmbience, 120);
    AMBI.started = true;
  } catch (e) {}
}
function birdChirp(t){
  const ctx = AMBI.ctx; if (!ctx) return;
  const n = 2 + Math.floor(Math.random() * 3);
  const base = 1900 + Math.random() * 1300;
  for (let i = 0; i < n; i++){
    const at = t + i * (0.07 + Math.random() * 0.06);
    const o = ctx.createOscillator(); o.type = 'sine';
    const g = ctx.createGain();
    const f0 = base * (0.9 + Math.random() * 0.25);
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f0 * (1.16 + Math.random() * 0.2), at + 0.05);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.030 + Math.random() * 0.026, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0004, at + 0.09);
    o.connect(g); g.connect(AMBI.master);
    o.start(at); o.stop(at + 0.11);
  }
}
function cricketPulse(t){
  const ctx = AMBI.ctx; if (!ctx) return;
  const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 4200 + Math.random() * 600;
  const g = ctx.createGain();
  const dur = 0.55 + Math.random() * 0.45, n = 13;
  for (let i = 0; i < n; i++){
    const at = t + (i / n) * dur;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.009, at + 0.008);
    g.gain.linearRampToValueAtTime(0, at + 0.021);
  }
  o.connect(g); g.connect(AMBI.master);
  o.start(t); o.stop(t + dur + 0.05);
}
function tickAmbience(){
  const ctx = AMBI.ctx; if (!ctx) return;
  const live = AMBI.on && voiceOn && !document.hidden;
  if (AMBI.master) AMBI.master.gain.setTargetAtTime(live ? 1 : 0.0001, ctx.currentTime, live ? 1.2 : 0.3);
  if (!live) return;
  const now = ctx.currentTime;
  if (now >= AMBI.nextBird){ birdChirp(now + 0.05); AMBI.nextBird = now + 3 + Math.random() * 6; }
  if (now >= AMBI.nextCricket){ cricketPulse(now + 0.05); AMBI.nextCricket = now + 4.5 + Math.random() * 7; }
}
function syncAmbienceBtn(){
  const b = document.getElementById('ambiBtn');
  if (b) b.textContent = AMBI.on ? 'माहौल चालू' : 'माहौल बंद';
}
const _ambiBtn = document.getElementById('ambiBtn');
if (_ambiBtn) _ambiBtn.addEventListener('click', () => {
  AMBI.on = !AMBI.on;
  if (!AMBI.started) startAmbience();
  syncAmbienceBtn();
});
window.addEventListener('pointerdown', () => { startAmbience(); syncAmbienceBtn(); }, { once: true });

function dholakLow(t){
  const ctx = music.ctx;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(105, t); o.frequency.exponentialRampToValueAtTime(62, t + 0.16);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.30, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  o.connect(g); g.connect(music.gain); o.start(t); o.stop(t + 0.24);
}
function dholakSlap(t, v){
  const ctx = music.ctx;
  const src = ctx.createBufferSource(); src.buffer = music.noise;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1750; bp.Q.value = 1.1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * (v || 0.6), t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  src.connect(bp); bp.connect(g); g.connect(music.gain); src.start(t); src.stop(t + 0.14);
}
function reed(t, f, dur){
  const ctx = music.ctx;
  const g = ctx.createGain(), lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 1500;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.085, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  lp.connect(g); g.connect(music.gain);
  for (const det of [-4, 4]){
    const o = ctx.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
    o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
  }
}
function scheduleMusic(){
  const ctx = music.ctx; if (!ctx) return;
  while (music.next < ctx.currentTime + 0.3){
    const P = PRESETS[MUSIC_STATE.current] || PRESETS.folk1;
    const t = music.next, s = music.step % 16;
    if (s % 4 === 0) dholakLow(t);
    if (s % 4 === 2) dholakSlap(t, 0.5);
    if (s === 7 || s === 15) dholakSlap(t, 0.85);
    const m = P.melody[s];
    if (m >= 0) reed(t, P.scale[m], P.beat * 1.05);
    music.step++;
    music.next += P.beat;
  }
}
function duckMusic(on){
  if (MUSIC_STATE.el){ MUSIC_STATE.el.volume = on ? 0.12 : ((MUSIC_MANIFEST[MUSIC_STATE.current] || {}).volume || 0.5); }
  if (!music.gain || !music.ctx) return;
  const g = music.gain.gain, now = music.ctx.currentTime;
  g.cancelScheduledValues(now);
  g.setTargetAtTime(on ? 0.045 : 0.20, now, on ? 0.05 : 0.28);
}

function blip(freq, dur){
  if (!voiceOn) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'triangle'; o.frequency.value = freq || 160;
    g.gain.value = 0.0001;
    o.connect(g); g.connect(audioCtx.destination);
    const t0 = audioCtx.currentTime;
    g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (dur || 0.18));
    o.start(t0); o.stop(t0 + (dur || 0.18) + 0.02);
  } catch (e) {}
}

/* ---- the round ---- */
function shuffled(a){ const b = a.slice(); for (let i = b.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }

function allies(){ return Object.keys(CAST).filter(k => (G.rel[k] || 45) >= ALLY_REL); }

/* the night cut, the works gain and the election rule each live in exactly one place:
   the day-end screen and the vote both read these, so a label can never drift from the number */
function nightDecayFor(izzat){
  return DECAY + Math.max(0, Math.min(11, Math.round((izzat - 100) * 11 / 30)));
}
function worksGainOf(works){
  const list = Array.isArray(works) ? works : Object.keys(works || {});
  return list.reduce((a, k) => a + (WORKS[k] ? WORKS[k].gain : 0), 0);
}
function dayEndIzzat(izzat, works){
  return Math.max(0, Math.min(MAX_IZZAT, izzat + worksGainOf(works) - nightDecayFor(izzat)));
}
function winCheck(){
  const al = allies().length;
  const shown = Math.round(G.izzat);
  const izzatGap = Math.max(0, WIN_IZZAT - shown);
  const altAllyGap = Math.max(0, WIN_ALT_ALLIES - al);
  // the words that say why the vote is still out of reach come from the same numbers the
  // vote itself uses, so the day-end screen and the election can never tell two stories
  const altPart = altAllyGap > 0
    ? WIN_ALT + ' इज़्ज़त आ ' + altAllyGap + ' साथी अउरी चाहीं'
    : WIN_ALT + ' इज़्ज़त के साथ साथी पूरा बा';
  return {
    al, shown, izzatGap, altAllyGap,
    won: (G.izzat >= WIN_IZZAT) || (G.izzat >= WIN_ALT && al >= WIN_ALT_ALLIES),
    altIzzatGap: Math.max(0, WIN_ALT - shown),
    gapText: 'इज़्ज़त ' + WIN_IZZAT + ' चाहीं, ' + izzatGap + ' अउरी चाहीं; या ' + altPart
  };
}

const CHARACTERS = {
  mukhiya: { name: 'मुखिया जी', tag: 'गाँव के पुराना मुखिया', izzat: 70, money: 6000, rel: {},
             tint: null, note: 'सब के भरोसा बराबर' },
  pradhan: { name: 'प्रधान जी के आदमी', tag: 'पइसा बा, भरोसा कम', izzat: 60, money: 9000,
             rel: { sunita: -10, maai: -12, ramdin: -8 }, tint: 0xd9d2b4,
             note: 'पइसा ढेर · इज़्ज़त कम' },
  naujawan:{ name: 'नौजवान मुखिया', tag: 'नया, जोशीला, गरीब', izzat: 78, money: 4000,
             rel: { maai: -12, babuji: -10, master: -8 }, tint: 0xcfd8e0,
             note: 'इज़्ज़त ढेर · पइसा कम' }
};
const GAME = { character: 'mukhiya', mode: 'campaign' };

function startCampaign(){
  const ch = CHARACTERS[GAME.character] || CHARACTERS.mukhiya;
  (window.__gameLog = window.__gameLog || []).push({ev:'campaign', ch: GAME.character, mode: GAME.mode});
  (window.__gameLog = window.__gameLog || []).push({ev:'campaign'});
  G.mode = 'play'; G.izzat = ch.izzat; G.money = ch.money; G.peak = ch.izzat;
  G.rel = {}; for (const k in CAST) G.rel[k] = 45;
  for (const k in (ch.rel || {})) G.rel[k] = Math.max(0, 45 + ch.rel[k]);
  G.works = {}; G.used = {}; G.onceUsed = 0; G.day = 1; G.callbacks = []; G.saidToday = false; G.decisions = []; G.suddenToday = false;
  G.history = [];
  for (const k in builtWorks) delete builtWorks[k];
  hideEndOverlay(); elToast.hidden = true; elCard.hidden = true;
  castGroup.clear(); G.villager = null;
  if (ch.tint) tintMukhiya(ch.tint); else tintMukhiya(null);
  startDay(1);
}

// a day is four demands: the day's story beat first, then three from the pool
function startDay(n){
  G.mode = 'play';
  G.day = n;
  G.timeLeft = DAY_SECONDS;
  if (n > 1){
    G.money += DAY_INCOME;                   // the village pays its lagaan overnight
    setTimeout(() => {
      elToast.textContent = 'सुबह के लगान: +₹' + DAY_INCOME.toLocaleString('en-IN');
      elToast.hidden = false;
      clearTimeout(startDay._t);
      startDay._t = setTimeout(() => { if (G.phase === 'idle' || G.phase === 'approach') elToast.hidden = true; }, 3200);
    }, 300);
  }
  G.doneToday = 0; G.dayMoves = []; G.warned = false; G.saidToday = false; G.suddenToday = false;
  // dedupe by the individual card (d.vk), not by type: there are 17 types across 28 cards, so
  // type-keying would collapse a campaign to about 18 demands
  const story = DEMANDS.filter(d => d.day === n && !G.used[d.vk]);
  const pool = shuffled(DEMANDS.filter(d => !d.day && !G.used[d.vk]));
  const want = GAME.mode === 'day' ? 5 : PER_DAY;
  const order = [];
  for (const d of story){ if (order.length >= want) break; order.push(d); }
  for (const d of pool){ if (order.length >= want) break; order.push(d); }
  G.order = order.slice(0, want);
  for (const d of G.order) G.used[d.vk] = true;
  preloadVoice(G.order.map(d => d.vk).concat(['day_hi', 'day_mid', 'day_low', 'hint_work']));
  G.at = 0; G.phase = 'idle'; G.timer = 0.6;
  hideEndOverlay(); elToast.hidden = true; elCard.hidden = true;
  castGroup.clear(); G.villager = null;
  syncHud();
  saveRun();
}

function startRound(){ startCampaign(); }

function spawnVillager(key, at){
  const v = makeVillager(key);
  v.position.set(at[0], 0, at[1]);
  castGroup.add(v);
  return v;
}

// the queue: everyone waiting stands about, the speaker walks up
function populateQueue(){
  G.task = null; G.actionDone = false; G.warned = false;
  hideMarker(); if (elAct) elAct.hidden = true; if (elStrip) elStrip.hidden = true;
  castGroup.clear();
  const d = G.order[G.at];
  if (!d) return;
  const who = Array.isArray(d.p) ? d.p[0] : d.p;
  const others = Object.keys(CAST).filter(k => k !== who).slice(0, 4);
  others.forEach((k, i) => {
    const s = WAIT_SPOTS[i];
    const sx = s[0] + (Math.random() - 0.5) * 0.6, sz = s[1] + (Math.random() - 0.5) * 0.6;
    const v = spawnVillager(k, [sx, sz]);
    v.position.y = groundAt(sx, sz);
    bakeSolid(v);                       // the queue only stands there: one mesh per material
    v.rotation.y = Math.PI + (Math.random() - 0.5) * 0.8;
    v.userData.idle = true;
  });
  G.villager = spawnVillager(who, APPROACH);
  G.villager.position.y = groundAt(APPROACH[0], APPROACH[1]);
  G.villager.rotation.y = Math.PI;
  G.phase = 'approach';
}

let tutSeen = false;
try { tutSeen = localStorage.getItem('mj_tut') === '1'; } catch (e) {}
function maybeTutorial(){
  if (tutSeen) return false;
  tutSeen = true;
  try { localStorage.setItem('mj_tut', '1'); } catch (e) {}
  const t = document.getElementById('tutCard');
  t.hidden = false;
  document.getElementById('tutOk').onclick = () => { t.hidden = true; };
  return true;
}
let joySeen = false;
try { joySeen = localStorage.getItem('mj_joy') === '1'; } catch (e) {}
function maybeJoyHint(){
  if (joySeen) return;
  joySeen = true;
  try { localStorage.setItem('mj_joy', '1'); } catch (e) {}
  const j = document.getElementById('joyHint');
  j.hidden = false;
  setTimeout(() => { j.style.opacity = '0'; }, 5200);
  setTimeout(() => { j.hidden = true; }, 6200);
}

function showCard(){
  const d = G.order[G.at];
  // the shortfall note lives in the card itself, not inside #cardOpts, so emptying the options
  // never removed it and the next card inherited the last card's number. Drop it with the card.
  const staleNote = document.getElementById('cardNote');
  if (staleNote) staleNote.remove();
  if (d && d.t === 'chaupal' && !G.works.chaupal) setChaupalRoof(false);
  // the first-run explanation has to reach the task-first branch too: startTask returns before
  // the card opens, so the tutorial card would otherwise wait until after the job was done
  maybeTutorial();
  if (d && d.act && ACTIONS[d.act] && !G.actionDone){ startTask(d); return; }
  const who = Array.isArray(d.who) ? d.who.join(' · ') : d.who;
  elCardWho.textContent = who;
  elCardRole.textContent = (CAST[Array.isArray(d.p) ? d.p[0] : d.p] || {}).role || '';
  let cbLine = '';
  if (!G.saidToday && G.callbacks.length){
    const cb = CALLBACKS[G.callbacks[0]];
    if (cb){ cbLine = cb.who + ': “' + cb.line + '”'; G.saidToday = true; }
  }
  elCardLine.innerHTML = (cbLine
    ? '<span style="display:block;color:#a89a7c;font-size:11px;line-height:1.5;margin:0 0 8px;padding:0 0 0 9px;' +
      'border-left:2px solid rgba(224,168,106,.45);font-style:italic">— ' + cbLine + '</span>' +
      '<span style="display:block;border-top:1px solid rgba(242,232,213,.10);margin:0 0 8px"></span>'
    : '') + d.line;
  elCardOpts.innerHTML = '';
  // the irreversible choice of the card: the strongest option, marked for the player
  let onceIdx = -1, bestGain = 0;
  d.o.forEach((o, i) => { if (o.i > bestGain){ bestGain = o.i; onceIdx = i; } });
  if (onceIdx >= 0 && bestGain >= 4) d.o[onceIdx].once = true; else onceIdx = -1;
  // the job the player did himself pays for the work: the dearest option comes free
  let freeIdx = -1;
  if (G.actionDone){ let best = 0; d.o.forEach((o, i) => { if (o.c > best){ best = o.c; freeIdx = i; } }); }
  d.o.forEach((o, i) => {
    const relKey = d.c;
    const surcharge = (G.rel[relKey] || 45) <= 25 && o.c > 0 ? 1.3 : 1;
    const cost = i === freeIdx ? 0 : Math.round(o.c * surcharge);
    const poor = cost > G.money;
    const b = document.createElement('button');
    b.className = poor ? 'poor' : '';
    if (poor) b.setAttribute('aria-disabled', 'true');
    b.innerHTML = (i === freeIdx ? '✔ ' : '') + o.t + (i === freeIdx
      ? '<span class="cost" style="color:#9fc08a">आप काम कइलें · पइसा ना लागी</span>'
      : (o.c > 0 || cost > 0
        ? '<span class="cost">' + money(cost) + (poor ? ' · पइसा कम' : (surcharge > 1 ? ' · रुकावट' : '')) + '</span>' : ''));
    b.onclick = () => { if (poor) refuse(cost); else choose(i); };
    if (i === onceIdx) b.innerHTML += '<span class="cost" style="color:#e0a86a">एक बार · पलट ना सके</span>';
    elCardOpts.appendChild(b);
  });
  const allPoor = d.o.every(o => {
    const sur = (G.rel[d.c] || 45) <= 25 && o.c > 0 ? 1.3 : 1;
    return Math.round(o.c * sur) > G.money;
  });
  if (allPoor){
    const def = document.createElement('button');
    def.className = 'defer';
    def.innerHTML = 'टाल दीं<span class="cost">अभी नइखीं · इज़्ज़त -3</span>';
    def.onclick = () => deferDemand();
    elCardOpts.appendChild(def);
  }
  elCard.hidden = false;
  document.body.classList.add('card-open');
  maybeTutorial();
  blip(660, 0.05);
  G.shotSince = performance.now();
  if (G.villager){
    if (!G.faceLight){
      G.faceLight = new THREE.PointLight(0xffe9c9, 1.15, 3.2, 2);
      G.faceLight.position.set(0, 1.78, 0.62);
      G.faceLight.castShadow = false;
    }
    G.villager.add(G.faceLight);
    G.faceLight.visible = true;
  }
  window.__shotSnap = true;
  if (G.villager){
    G.villager.rotation.y = Math.atan2(player.x - G.villager.position.x, player.z - G.villager.position.z);
    player.facing = Math.atan2(G.villager.position.x - player.x, G.villager.position.z - player.z);
  }
  speak(d.line, Array.isArray(d.p) ? d.p[0] : d.p, d.vk);
  G.phase = 'talking';
}

/* ---- the physical job: walk to the ring, press the button, hold it ---- */
let taskRing = null;
function markerAt(x, z, r){
  if (!taskRing){
    const g = new THREE.RingGeometry(0.9, 1.25, 28);
    taskRing = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xe0a86a, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    taskRing.rotation.x = -Math.PI / 2;
    scene.add(taskRing);
  }
  taskRing.position.set(x, 0.06 + groundAt(x, z), z);
  taskRing.scale.setScalar(Math.max(0.7, r / 1.1));
  taskRing.visible = true;
}
function hideMarker(){ if (taskRing) taskRing.visible = false; }

function startTask(d){
  const a = ACTIONS[d.act];
  G.task = { kind: d.act, stage: 0, stages: a.stages, holding: 0, demand: d };
  G.phase = 'task';
  G.actionDone = false;
  elCard.hidden = true;
  document.body.classList.remove('card-open');
  const s = a.stages[0];
  markerAt(s.x, s.z, s.r);
  elStrip.innerHTML = '<b>' + (d.who || '') + '</b> · ' + a.short + ' · <span id="stripDist"></span>' +
    '<br><span style="color:#f0c48a">पहिले काम करीं</span> ' +
    '<button id="stripSkip" style="pointer-events:auto;margin-left:8px;background:rgba(242,232,213,.08);' +
    'border:1px solid rgba(224,168,106,.5);color:#f6efdf;border-radius:8px;padding:5px 9px;font:inherit;font-size:11.5px">' +
    '₹1,000 · आप कराईं</button>';
  elStrip.hidden = false;
  elAct.hidden = true;
  // the first time any job starts, name the ring and the button before anything else happens
  if (!G.taskCue){
    G.taskCue = true;
    elStrip.innerHTML += '<br><span id="stripCue" style="color:#f0c48a">गोला में चलीं, बटन दबा के रखीं</span>';
  }
  speak('पहिले काम करीं, मुखिया जी।', Array.isArray(d.p) ? d.p[0] : d.p, 'hint_work');
}

let elStripDist = null, stripDistShown = '';
function updateTask(dt){
  const T = G.task;
  if (!T) return;
  const s = T.stages[T.stage];
  const dist = Math.hypot(player.x - s.x, player.z - s.z);
  if (!elStripDist || !elStripDist.isConnected) elStripDist = document.getElementById('stripDist');
  if (elStripDist){
    const txt = dist <= s.r ? s.btn : 'गोला ' + Math.round(dist) + ' मी दूर';
    if (txt !== stripDistShown){ elStripDist.textContent = txt; stripDistShown = txt; }
  }
  const cueEl = document.getElementById('stripCue');
  if (cueEl){
    const inside = dist <= s.r;
    const cueTxt = inside ? 'बटन दबा के रखीं' : 'गोला में चलीं, बटन दबा के रखीं';
    if (cueEl.textContent !== cueTxt) cueEl.textContent = cueTxt;
  }
  if (dist <= s.r){
    elAct.hidden = false;
    elActLabel.textContent = s.btn;
    if (T.holding > 0){
      T.holding += dt;
      elActLabel.textContent = s.btn + ' ' + Math.min(100, Math.round(T.holding / s.hold * 100)) + '%';
      if (T.holding >= s.hold){ T.holding = 0; nextStage(); }
    }
  } else {
    elAct.hidden = true;
    T.holding = 0;
  }
  if (taskRing && taskRing.visible){
    const k = 1 + Math.sin(performance.now() / 240) * 0.06;
    taskRing.scale.setScalar(Math.max(0.7, s.r / 1.1) * k);
  }
}

function nextStage(){
  const T = G.task;
  T.stage++;
  if (T.stage < T.stages.length){
    const s = T.stages[T.stage];
    markerAt(s.x, s.z, s.r);
    elStrip.innerHTML = '<b>' + (T.demand.who || '') + '</b> · ' + ACTIONS[T.kind].short +
      ' · <span id="stripDist"></span>' +
      '<br><span style="color:#f0c48a">अगिला काम:</span> ' + s.btn;
    return;
  }
  finishTask();
}

function finishTask(){
  G.task = null;
  G.actionDone = true;
  hideMarker();
  elAct.hidden = true;
  elStrip.hidden = true;
  G.phase = 'talking';
  showCard();
}

elAct.addEventListener('pointerdown', e => {
  if (G.task) { G.task.holding = 0.0001; e.stopPropagation(); return; }
  if (ARGUE && !ARGUE.done && elActLabel.textContent === 'बीच में पड़ीं') settleArgument();
});
elAct.addEventListener('pointerup', () => { if (G.task) G.task.holding = 0; });
elAct.addEventListener('pointercancel', () => { if (G.task) G.task.holding = 0; });

function skipTask(){
  if (!G.task) return;
  if (G.money < 1000) { refuse(1000); return; }
  G.money -= 1000;
  G.izzat = Math.max(0, G.izzat - 2);
  G.task = null; G.actionDone = true;
  hideMarker(); elAct.hidden = true; elStrip.hidden = true;
  G.phase = 'talking';
  syncHud();
  showCard();
}
elStrip.addEventListener('pointerdown', e => { if (e.target && e.target.id === 'stripSkip') skipTask(); });

function choose(i){
  const d = G.order[G.at];
  const o = d.o[i];
  if (!o) return;
  const surcharge = (G.rel[d.c] || 45) <= 25 && o.c > 0 ? 1.3 : 1;
  // the job the player did himself pays for the dearest option
  let freeIdx = -1;
  if (G.actionDone){ let best = 0; d.o.forEach((oo, k) => { if (oo.c > best){ best = oo.c; freeIdx = k; } }); }
  const cost = i === freeIdx ? 0 : Math.round(o.c * surcharge);
  if (cost > G.money) return;
  G.money -= cost;
  // the gain from a choice is capped at +4: the big jumps have to come from works, not words
  const gain = Math.max(-6, Math.min(4, o.i));
  G.izzat = Math.max(0, Math.min(MAX_IZZAT, G.izzat + gain));
  G.peak = Math.max(G.peak, G.izzat);
  if (o.rel) for (const k in o.rel) G.rel[k] = Math.max(0, Math.min(100, (G.rel[k] || 45) + o.rel[k]));
  if (d.c){
    const dRel = o.i > 0 ? 7 : -6;
    G.rel[d.c] = Math.max(0, Math.min(100, (G.rel[d.c] || 45) + dRel));
    G.dayMoves.push([d.c, dRel]);
  }
  // the marked "एक बार" choice: two villagers move for good
  if (o.once){
    G.onceUsed++;
    const others = Object.keys(CAST).filter(k => k !== d.c);
    const foe = others[Math.floor(Math.random() * others.length)];
    if (d.c) G.rel[d.c] = Math.min(100, (G.rel[d.c] || 45) + 12);
    G.rel[foe] = Math.max(0, (G.rel[foe] || 45) - 18);
    G.dayMoves.push([d.c || foe, 12], [foe, -18]);
  }
  // an option that carries a work ID builds that work, whatever it cost — ₹0 included
  if (o.w && WORKS[o.w] && !G.works[o.w]){
    G.works[o.w] = true;
    buildWork(o.w);
  }
  if (o.w === 'chaupal') setChaupalRoof(true);
  syncHud();
  elCard.hidden = true;
  document.body.classList.remove('card-open');
  G.lastResult = o.res;
  elToast.textContent = o.res;
  elToast.hidden = false;
  speak(o.res, Array.isArray(d.p) ? d.p[0] : d.p);
  // now and then a demand walks in on its own, off the day's schedule
  if (!G.suddenToday && Math.random() < 0.30){
    const s = DEMANDS.filter(x => x.sudden && !G.used[x.vk] && !G.order.slice(G.at).includes(x));
    if (s.length){
      const pick = s[Math.floor(Math.random() * s.length)];
      G.used[pick.vk] = true;          // spent: a sudden demand must not come round again later
      G.order.splice(G.at + 1, 0, pick);
      G.suddenToday = true;
      setTimeout(() => {
        elToast.textContent = 'अचानक: ' + (pick.who || '') + ' दौड़ल आइलन।';
        elToast.hidden = false;
        blip(300, 0.14); setTimeout(() => blip(240, 0.16), 130);
      }, 1200);
    }
  }
  G.decisions = G.decisions || [];
  G.decisions.push({ day: G.day, who: (CAST[d.c] || {}).name || (Array.isArray(d.p) ? d.p[0] : d.p) || '',
                     t: o.t, gain: gain, once: !!o.once });
  juice(gain, cost, Math.abs(gain) >= 4 || !!o.once);
  G.phase = 'leave';
  G.timer = 2.2;
  if (G.faceLight) G.faceLight.visible = false;
  saveRun();
  if (G.izzat <= 0){ endDay(); }
}

function popNumber(text, color){
  if (!G.villager) return;
  const v = G.villager.position;
  const p3 = new THREE.Vector3(v.x, 2.05, v.z);
  p3.project(camera);
  const x = (p3.x * 0.5 + 0.5) * innerWidth, y = (-p3.y * 0.5 + 0.5) * innerHeight;
  const d = document.createElement('div');
  d.textContent = text;
  d.style.cssText = 'position:fixed;left:' + x + 'px;top:' + y + 'px;transform:translate(-50%,-50%);' +
    'font:600 15px/1.2 inherit;color:' + color + ';text-shadow:0 2px 6px rgba(0,0,0,.85);' +
    'pointer-events:none;z-index:9;transition:opacity .9s ease-out,transform .9s ease-out';
  document.body.appendChild(d);
  requestAnimationFrame(() => { d.style.opacity = '0'; d.style.transform = 'translate(-50%,-160%)'; });
  setTimeout(() => d.remove(), 1000);
}

function juice(gain, cost, big){
  if (gain > 0) { blip(520, 0.10); setTimeout(() => blip(720, 0.12), 90); }
  else if (gain < 0) { blip(190, 0.16); setTimeout(() => blip(140, 0.20), 110); }
  else blip(320, 0.10);
  if (cost > 0) setTimeout(() => blip(260, 0.08), 200);
  if (big) G.shake = 0.34;
  if (gain !== 0) popNumber((gain > 0 ? '+' : '') + gain + ' इज़्ज़त', gain > 0 ? '#a8d18d' : '#e08a6a');
  if (cost > 0) setTimeout(() => popNumber('−' + money(cost), '#e0b06a'), 130);
}

function refuse(cost){
  const need = cost - G.money;
  let note = document.getElementById('cardNote');
  if (!note && elCardOpts && elCardOpts.parentNode){
    note = document.createElement('div');
    note.id = 'cardNote';
    note.style.cssText = 'margin-top:9px;font-size:12px;line-height:1.5;color:#f0a86a';
    elCardOpts.parentNode.appendChild(note);
  }
  if (note) note.textContent = 'पइसा कम बा — ' + money(need) + ' अउरी चाहीं। कम खरचे के काम चुनीं, या टाल दीं।';
  elToast.textContent = 'पइसा नइखे — ' + money(need) + ' कम बा। टाल दीं या कम खरचे के काम करीं।';
  elToast.hidden = false;
  blip(150, 0.18);
  clearTimeout(refuse._t);
  refuse._t = setTimeout(() => { if (G.phase === 'talking') elToast.hidden = true; }, 2600);
}

function deferDemand(){
  const d = G.order[G.at];
  G.izzat = Math.max(0, Math.min(MAX_IZZAT, G.izzat - 3));
  if (d.c) G.rel[d.c] = Math.max(0, Math.min(100, (G.rel[d.c] || 45) - 4));
  syncHud();
  elCard.hidden = true;
  document.body.classList.remove('card-open');
  G.lastResult = 'टरका गइल — बाद में देखब।';
  elToast.textContent = G.lastResult;
  elToast.hidden = false;
  speak('ठीक बा, बाद में देखब।', Array.isArray(d.p) ? d.p[0] : d.p);
  G.phase = 'leave';
  G.timer = 2.2;
  if (G.faceLight) G.faceLight.visible = false;
  saveRun();
  if (G.izzat <= 0){ endDay(); }
}

function endDay(){
  const before = G.izzat;
  const worksGain = worksGainOf(G.works);
  // holding a high score costs more each night: this is what keeps the late days honest
  const nightDecay = nightDecayFor(before);
  G.izzat = dayEndIzzat(before, G.works);
  syncHud();
  (window.__gameLog = window.__gameLog || []).push({ev:'dayend', day: G.day, izzat: G.izzat, money: G.money, works: worksGain});
  G.history = G.history || [];
  G.history.push({ day: G.day, izzat: Math.round(G.izzat), money: G.money, works: Object.keys(G.works).length });
  const moves = G.dayMoves.slice().sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2);
  const gossip = moves.length
    ? moves.map(m => CAST[m[0]] ? CAST[m[0]].name + ' ' + (m[1] > 0 ? '+' : '') + m[1] : '').filter(Boolean).join(' · ')
    : 'गाँव में सब चुपचाप बा।';
  G.mode = 'dayend';
  saveRun();
  elCard.hidden = true; elToast.hidden = true;
  document.body.classList.remove('card-open');
  if (G.faceLight) G.faceLight.visible = false;
  document.getElementById('endTitle').textContent = 'दिन ' + G.day + ' पूरा';
  document.getElementById('endLine').textContent = gossip;
  document.getElementById('endStats').innerHTML =
    'इज़्ज़त <b>' + Math.round(G.izzat) + '</b> / ' + MAX_IZZAT + ' &nbsp;·&nbsp; पइसा <b>' + money(G.money) + '</b>' +
    ' &nbsp;·&nbsp; साथी <b>' + allies().length + '</b>' +
    (worksGain
      ? '<div class="endSmall">काम से <b>+' + worksGain + '</b> · गाँव के उम्मीद <b>−' + nightDecay + '</b> · आज का हिसाब <b>' + (worksGain - nightDecay >= 0 ? '+' : '−') + Math.abs(worksGain - nightDecay) + '</b></div>'
      : '<div class="endSmall">गाँव के उम्मीद <b>−' + nightDecay + '</b> इज़्ज़त</div>');
  const dayKey = G.izzat >= 70 ? 'day_hi' : (G.izzat >= 40 ? 'day_mid' : 'day_low');
  speak(G.izzat >= 70 ? 'आज के दिन गाँव खुश बा।' : (G.izzat >= 40 ? 'दिन कट गइल। कल फेर देखब।' : 'गाँव में बोल उठल बा, मुखिया जी।'), 'maai', dayKey);
  document.getElementById('endPeople').innerHTML =
    '<div>दिन ' + G.day + ' / ' + DAYS + ' · ' + G.doneToday + ' फैसला</div>' +
    '<div>' + (Object.keys(G.works).length ? 'बनल काम: ' + Object.keys(G.works).map(k => WORKS[k].label).join(', ') : 'कोई काम नइखे बनल') + '</div>';
  // what the vote will actually use, on the same screen as the numbers it uses
  const w = winCheck();
  const wonNow = w.won;
  const gapLine = wonNow
    ? '<div class="endSmall endWin">' + (G.day >= DAYS
        ? 'जीत के रास्ता साफ बा — ई नंबर वोट में जाई।'
        : 'आज वोट होखत त जीत जीतनीं — ' + w.shown + ' इज़्ज़त, ' + w.al + ' साथी। रात के कटौती अभी बाकी बा।') + '</div>'
    : '<div class="endSmall endGap">' + (G.day >= DAYS ? 'जीत अभी दूर बा — ' : 'अभी के हिसाब: ') + w.gapText + '।</div>';
  document.getElementById('endStats').innerHTML += gapLine;
  const btn = document.getElementById('again');
  btn.textContent = G.day >= DAYS ? 'चुनाव देखीं' : 'अगिला दिन';
  if (G.day >= DAYS){
    document.getElementById('endTitle').textContent = 'सातवीं रात · चुनाव';
    document.getElementById('endLine').textContent = 'आज रात वोट पड़त बा। ऊपर के इज़्ज़त आ साथी — ओही से चुनाव होई।';
    if (!wonNow) document.getElementById('endPeople').innerHTML += '<div class="endSmall endGap">अगिला बटन दबीं, त चुनाव के नतीजा देखब।</div>';
  }
  showEndOverlay();
  if (GAME.mode === 'day'){ return dayScore(); }
  if (G.izzat < 25){ return finish(false, 'गाँव के भरोसा टूट गइल'); }
  if (G.day >= DAYS){ return; }
}

function finish(won, why){
  G.mode = 'end';
  clearSave();
  elCard.hidden = true; elToast.hidden = true;
  const ranked = Object.keys(CAST).map(k => [k, G.rel[k] || 45]).sort((a, b) => b[1] - a[1]);
  // the count has to be the list the HUD counts: every ally, with only the name line capped at six
  const allAllies = ranked.filter(r => r[1] >= ALLY_REL);
  const al = allAllies.slice(0, 6);
  const alRest = allAllies.length - al.length;
  const foes = ranked.filter(r => r[1] <= 37).slice(-4).reverse();
  document.getElementById('endTitle').textContent = won ? 'मुखिया जी, गाँव तोहर बा' : 'चुनाव में हार';
  document.getElementById('endLine').textContent = won
    ? 'सात दिन, इज़्ज़त ' + Math.round(G.izzat) + ', ' + allAllies.length + ' साथी। गाँव ने तोहरा चुन लिहल।'
    : why + ' · इज़्ज़त ' + Math.round(G.izzat) + ' · साथी ' + allAllies.length;
  document.getElementById('endStats').innerHTML =
    'इज़्ज़त <b>' + Math.round(G.izzat) + '</b> / ' + MAX_IZZAT + ' &nbsp;·&nbsp; पइसा <b>' + money(G.money) + '</b>';
  const dec = (G.decisions || []).slice();
  let key = '';
  if (won){
    const top = dec.slice().sort((a, b) => b.gain - a.gain).slice(0, 3);
    key = '<div class="endSmall endHead">ई तीन फैसला काम आइल:</div>' +
      top.map(d => '<div class="endSmall">दिन ' + d.day + ' · ' + d.who + ' — ' + d.t + '</div>').join('');
  } else {
    const worst = dec.slice().sort((a, b) => a.gain - b.gain)[0];
    key = worst ? '<div class="endSmall endHead">ई एक फैसला भारी पड़ल:</div>' +
      '<div class="endSmall endGap">दिन ' + worst.day + ' · ' + worst.who + ' — ' + worst.t + ' (' + worst.gain + ' इज़्ज़त)</div>' : '';
  }
  document.getElementById('endPeople').innerHTML =
    '<div>साथी: ' + (al.length
      ? al.map(a => CAST[a[0]].name).join(', ') + (alRest > 0 ? ' <b>+ ' + alRest + ' अउरी</b>' : '')
      : 'कोई नइखे') + '</div>' +
    '<div>खिलाफ: ' + (foes.length ? foes.map(a => CAST[a[0]].name).join(', ') : 'कोई नइखे') + '</div>' +
    '<div>' + (Object.keys(G.works).length ? 'बनल काम: ' + Object.keys(G.works).map(k => WORKS[k].label).join(', ') : 'कोई काम नइखे बनल') + '</div>' + key;
  document.getElementById('again').textContent = 'फेर खेलीं';
  showEndOverlay();
  speak(won ? 'गाँव खुश बा, मुखिया जी।' : 'गाँव ने मुँह फेर लिहल।', 'maai');
}

function dayScore(){
  G.mode = 'end';
  const best = (G.decisions || []).slice().sort((a, b) => b.gain - a.gain)[0];
  document.getElementById('endTitle').textContent = 'दिन के हिसाब';
  document.getElementById('endLine').textContent = 'इज़्ज़त ' + Math.round(G.izzat) + ' · ' + (best ? 'सबसे बढ़िया फैसला: ' + best.who + ' — ' + best.t : 'कोई फैसला नइखे');
  document.getElementById('endStats').innerHTML = 'इज़्ज़त <b>' + Math.round(G.izzat) + '</b> / ' + MAX_IZZAT + ' &nbsp;·&nbsp; पइसा <b>' + money(G.money) + '</b> &nbsp;·&nbsp; ' + (G.decisions || []).length + ' फैसला';
  document.getElementById('endPeople').innerHTML =
    '<div>साथी: ' + (allies().length ? allies().map(k => CAST[k].name).join(', ') : 'कोई नइखे') + '</div>' +
    '<div class="endSmall endHead">“मुखिया जी · एक दिन · इज़्ज़त ' + Math.round(G.izzat) + '”</div>' +
    '<div class="endSmall">ई आपन अभ्यास के स्कोर बा, कवनो ऑफिशियल नतीजा नइखे।</div>';
  document.getElementById('again').textContent = 'फेर खेलीं';
  showEndOverlay();
  speak('दिन कट गइल, मुखिया जी।', 'maai');
}

function chunav(){
  const w = winCheck();
  if (w.won) return finish(true, '');
  return finish(false, w.gapText);
}

function endRound(reason){ endDay(); }
document.getElementById('again').onclick = () => {
  if (G.mode === 'dayend'){
    if (G.day >= DAYS){ chunav(); return; }
    startDay(G.day + 1); populateQueue(); return;
  }
  hideEndOverlay();
  document.getElementById('boot').style.display = 'grid';
  document.body.classList.add('intro');
  G.intro = true; G.mode = 'idle';
};

/* ---- per-frame ---- */
function updateGame(dt, t){
  if (G.mode !== 'play') return;
  G.timeLeft -= dt;
  syncHud();
  if (G.timeLeft <= 2 && !G.warned){
    G.warned = true;
    elToast.textContent = 'समय खतम होत बा, मुखिया जी।';
    elToast.hidden = false;
    blip(120, 0.25);
  }
  if (G.timeLeft <= 0){
    if (G.task){ G.task = null; hideMarker(); elAct.hidden = true; elStrip.hidden = true; G.izzat = Math.max(0, G.izzat - 4); }
    elToast.hidden = true;
    endDay(); return;
  }
  if (G.phase === 'task'){ updateTask(dt); return; }
  const v = G.villager;
  if (!v) return;
  if (G.phase === 'approach'){
    const tx = TALK_SPOT[0], tz = TALK_SPOT[1];
    const dx = tx - v.position.x, dz = tz - v.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.35){ G.phase = 'arrive'; G.timer = 0.35; }
    else {
      const sp = 2.4 * dt;
      v.position.x += dx / d * sp; v.position.z += dz / d * sp;
      v.position.y = groundAt(v.position.x, v.position.z);
      v.rotation.y = Math.atan2(dx, dz);
      v.userData.bob += dt * 7;
      const sw = Math.sin(v.userData.bob) * 0.5;
      v.userData.legL.rotation.x = sw; v.userData.legR.rotation.x = -sw;
      v.userData.armL.rotation.x = -sw * 0.6; v.userData.armR.rotation.x = sw * 0.5;
    }
  } else if (G.phase === 'arrive'){
    v.userData.legL.rotation.x *= 0.85; v.userData.legR.rotation.x *= 0.85;
    v.rotation.y = Math.atan2(player.x - v.position.x, player.z - v.position.z);
    G.timer -= dt;
    if (G.timer <= 0) showCard();
  } else if (G.phase === 'leave'){
    G.timer -= dt;
    const tx = APPROACH[0], tz = APPROACH[1] + 4;
    const dx = tx - v.position.x, dz = tz - v.position.z;
    const d = Math.hypot(dx, dz) || 1;
    v.position.x += dx / d * 2.2 * dt; v.position.z += dz / d * 2.2 * dt;
    v.rotation.y = Math.atan2(dx, dz);
    v.userData.bob += dt * 7;
    const sw = Math.sin(v.userData.bob) * 0.5;
    v.userData.legL.rotation.x = sw; v.userData.legR.rotation.x = -sw;
    if (G.timer <= 0){
      elToast.hidden = true;
      castGroup.remove(v); G.villager = null;
      G.at++; G.doneToday++;
      if (G.at >= G.order.length){ endDay(); return; }
      populateQueue();
    }
  }
  // idle villagers shift their weight
  for (const c of castGroup.children){
    if (c === v) continue;
    const u = c.userData;
    if (!u.idle) continue;
    u.bob += dt * 1.4;
    if (u.armL) u.armL.rotation.x = Math.sin(u.bob) * 0.06;
    if (u.armR) u.armR.rotation.x = -Math.sin(u.bob) * 0.06;
    if (u.body) u.body.position.y = Math.sin(u.bob * 1.3) * 0.012;
  }
}
// the camera gets its own shot while somebody is talking, wherever the player has wandered to
function gameShot(){
  if (G.mode === 'end') return { pos: new THREE.Vector3(3.0, 7.0, -9.0), look: new THREE.Vector3(0, 1.2, -20.0), fov: 50 };
  if (G.phase !== 'talking' || !G.villager) return null;
  const a = G.villager.position;
  const dx = player.x - a.x, dz = player.z - a.z;
  const dist = Math.hypot(dx, dz) || 1;
  const ux = dx / dist, uz = dz / dist;            // from the speaker towards the mukhiya
  const px = -uz, pz = ux;                          // sideways
  const face = new THREE.Vector3(a.x, 1.56, a.z);
  // one shot whatever the approach: the camera goes on the mukhiya's side of the speaker,
  // never further than 5.2 m out, so the speaker's face stays readable.
  const portrait = innerWidth / innerHeight < 1;
  const camDist = Math.min(portrait ? 6.0 : 5.2, Math.max(portrait ? 3.6 : 3.0, (dist + 1.6) * (portrait ? 1.15 : 1)));
  const shoulder = dist <= 4.2 ? 1.0 : 0.8;
  return {
    pos: new THREE.Vector3(a.x + ux * camDist + px * shoulder, 1.62, a.z + uz * camDist + pz * shoulder),
    look: new THREE.Vector3(a.x, 1.58, a.z),
    fov: portrait ? 56 : 46
  };
}
window.__gameShot = gameShot;
window.__gameUpdate = updateGame;
window.__game = { G, GAME, CHARACTERS, DEMANDS, MUSIC_MANIFEST, startRound, startCampaign, populateQueue, showCard, choose, endRound, buildWork, startDay, renderer, camera, scene };

// boot straight into a round once the player starts walking
function initAmbient(){
  walkers = [makeWalker('chaprasi', 2.2, 22.0, -1.6, -6.0), makeWalker('ladka', -2.4, -12.0, 1.8, 16.0)];
  startArgument();
}
initAmbient();

// the play button is wired once, at the bottom of the module (see the boot handler)


/* ---------------- controls ---------------- */
const keys = Object.create(null);
addEventListener('keydown', e => { keys[e.key.toLowerCase()] = true; if ([' ','arrowup','arrowdown','arrowleft','arrowright'].includes(e.key.toLowerCase())) e.preventDefault(); });
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

const cam = { yaw: 0, pitch: 0.38, dist: 11.5 };
let dragging = false, lastX = 0, lastY = 0;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; lastY = e.clientY; try { canvas.setPointerCapture(e.pointerId); } catch (err) {} });
canvas.addEventListener('pointermove', e => {
  if (!dragging) return;
  cam.yaw -= (e.clientX - lastX) * 0.006;
  cam.pitch = Math.max(0.02, Math.min(0.75, cam.pitch + (e.clientY - lastY) * 0.004));
  lastX = e.clientX; lastY = e.clientY;
});
addEventListener('pointerup', () => { dragging = false; });
addEventListener('pointercancel', () => { dragging = false; });

// joystick for touch
const pad = document.getElementById('pad'), knob = pad.querySelector('i');
const stick = { x: 0, y: 0, active: false, id: null };
function padMove(e){
  const r = pad.getBoundingClientRect();
  const dx = e.clientX - (r.left + r.width/2), dy = e.clientY - (r.top + r.height/2);
  const max = Math.max(1, r.width * 0.38);
  const d = Math.min(max, Math.hypot(dx, dy)) || 0;
  const a = Math.atan2(dy, dx);
  stick.x = Math.cos(a) * (d/max) || 0; stick.y = Math.sin(a) * (d/max) || 0;
  knob.style.transform = 'translate(' + (stick.x*max) + 'px,' + (stick.y*max) + 'px)';
}
pad.addEventListener('pointerdown', e => { stick.active = true; stick.id = e.pointerId; try { pad.setPointerCapture(e.pointerId); } catch (err) {} padMove(e); e.stopPropagation(); });
pad.addEventListener('pointermove', e => { if (stick.active && e.pointerId === stick.id) { padMove(e); e.stopPropagation(); } });
function releaseStick(){ stick.active = false; stick.id = null; stick.x = 0; stick.y = 0; knob.style.transform = 'translate(0,0)'; }
pad.addEventListener('pointerup', releaseStick);
pad.addEventListener('pointercancel', releaseStick);
pad.addEventListener('lostpointercapture', releaseStick);
addEventListener('blur', releaseStick);
document.addEventListener('visibilitychange', () => { if (document.hidden){ releaseStick(); dragging = false; } });
function syncPad(){
  const coarse = matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window && matchMedia('(hover: none)').matches);
  pad.style.display = (coarse || location.search.indexOf('touch=1') >= 0) ? 'block' : 'none';
}
syncPad();
addEventListener('resize', syncPad);
addEventListener('orientationchange', syncPad);

/* ---------------- loop ---------------- */
const player = { x: 0, z: 17.5, vx: 0, vz: 0, facing: Math.PI, bob: 0 };
const BODY_R = 0.34;
// deepest-overlap push-out against every solid, repeated until clear: one normal per step,
// so he slides along a wall instead of sticking, and overlapping shapes cannot trap him
function penetration(){
  let best = null;
  for (let i = 0; i < SOLID_BOXES.length; i++){
    const b = SOLID_BOXES[i];
    const dx = player.x - b.x, dz = player.z - b.z;
    const ox = b.hx + BODY_R - Math.abs(dx), oz = b.hz + BODY_R - Math.abs(dz);
    if (ox <= 0 || oz <= 0) continue;
    const depth = Math.min(ox, oz);
    if (!best || depth > best.depth){
      if (ox < oz) best = { nx: Math.sign(dx || 1), nz: 0, depth };
      else best = { nx: 0, nz: Math.sign(dz || 1), depth };
    }
  }
  for (let i = 0; i < SOLID_CIRCLES.length; i++){
    const c = SOLID_CIRCLES[i];
    const dx = player.x - c.x, dz = player.z - c.z;
    const need = c.r + BODY_R;
    const d = Math.hypot(dx, dz);
    if (d >= need) continue;
    const depth = need - d;
    if (!best || depth > best.depth){
      const inv = 1 / (d || 1e-4);
      best = { nx: dx * inv || 1, nz: dz * inv, depth };
    }
  }
  return best;
}
function camBlocked(px, pz){
  for (let i = 0; i < SOLID_BOXES.length; i++){
    const b = SOLID_BOXES[i];
    if (Math.abs(px - b.x) < b.hx + 0.2 && Math.abs(pz - b.z) < b.hz + 0.2) return true;
  }
  for (let i = 0; i < SOLID_CIRCLES.length; i++){
    const c = SOLID_CIRCLES[i];
    if (Math.hypot(px - c.x, pz - c.z) < c.r + 0.2) return true;
  }
  return false;
}
// how far back the camera can sit, and at what angle: it climbs rather than sit inside a wall
function solveCamera(){
  const base = cam.pitch;
  const tries = [base, base + 0.28, base + 0.56, Math.min(1.2, base + 0.86), 1.36, 1.5];
  for (let k = 0; k < tries.length; k++){
    const pit = tries[k];
    const hx = Math.sin(cam.yaw) * Math.cos(pit), hz = Math.cos(cam.yaw) * Math.cos(pit);
    let free = cam.dist;
    for (let s = 0.5; s <= cam.dist; s += 0.12){
      if (camBlocked(player.x + hx * s, player.z + hz * s)){ free = s - 0.16; break; }
    }
    if (free >= 2.6 || k === tries.length - 1){
      const cap = pit > 1.0 ? 7.0 : cam.dist;
      return { dist: Math.max(0.22, Math.min(cap, free)), pitch: pit };
    }
  }
  return { dist: cam.dist, pitch: base };
}
function resolveCollisions(){
  for (let i = 0; i < 8; i++){
    const p = penetration();
    if (!p) break;
    player.x += p.nx * (p.depth + 0.002);
    player.z += p.nz * (p.depth + 0.002);
    const vn = player.vx * p.nx + player.vz * p.nz;
    if (vn < 0){ player.vx -= vn * p.nx; player.vz -= vn * p.nz; }
  }
}
const clock = new THREE.Clock();
let realPrev = (typeof performance !== 'undefined' ? performance.now() : Date.now());
let fpsAcc = 0, fpsN = 0, fpsShown = 0;
const fpsEl = document.getElementById('fps');

const frameErrSeen = {};
function frameError(where, e){
  // log the first one of each kind, keep drawing: a freeze on a phone is the worst failure there is
  if (!frameErrSeen[where]){ frameErrSeen[where] = true; try { console.error('[frame] ' + where, e && (e.stack || e.message || e)); } catch (x) {} }
}
function tick(){
  try { tickBody(); } catch (e) { frameError('frame', e); requestAnimationFrame(tick); }
}
function tickBody(){
  const dt = Math.min(0.05, clock.getDelta());
  const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let rdt = (nowMs - realPrev) / 1000; realPrev = nowMs;
  if (!isFinite(rdt) || rdt < 0) rdt = 0;
  if (rdt > 5) rdt = 5;            // tab slept: do not eat the whole round at once
  const t = clock.elapsedTime;

  let ix = 0, iz = 0;
  if (keys['w'] || keys['arrowup']) iz -= 1;
  if (keys['s'] || keys['arrowdown']) iz += 1;
  if (keys['a'] || keys['arrowleft']) ix -= 1;
  if (keys['d'] || keys['arrowright']) ix += 1;
  if (stick.active){ ix += stick.x; iz += stick.y; }
  if (!isFinite(ix)) ix = 0;
  if (!isFinite(iz)) iz = 0;
  const len = Math.hypot(ix, iz);
  if (len > 1){ ix /= len; iz /= len; }

  // move relative to where the camera is looking
  const fwdX = -Math.sin(cam.yaw), fwdZ = -Math.cos(cam.yaw);
  const rightX = Math.cos(cam.yaw), rightZ = -Math.sin(cam.yaw);
  const speed = (keys['shift'] ? 5.6 : 3.3);
  const wantX = (fwdX * -iz + rightX * ix) * speed;
  const wantZ = (fwdZ * -iz + rightZ * ix) * speed;
  player.vx += (wantX - player.vx) * Math.min(1, dt * 9);
  player.vz += (wantZ - player.vz) * Math.min(1, dt * 9);
  player.x += player.vx * dt;
  player.z += player.vz * dt;
  if (!isFinite(player.x) || !isFinite(player.z) || !isFinite(player.vx) || !isFinite(player.vz)){
    player.x = 0; player.z = 17.5; player.vx = 0; player.vz = 0;   // never leave him nowhere
  }
  player.x = Math.max(-57.5, Math.min(57.5, player.x));
  player.z = Math.max(-57.5, Math.min(57.5, player.z));
  resolveCollisions();

  const moving = Math.hypot(player.vx, player.vz) > 0.25;
  if (moving) player.facing = Math.atan2(player.vx, player.vz);
  const gy = groundAt(player.x, player.z);
  player.y = (player.y || 0) + (gy - (player.y || 0)) * Math.min(1, dt * 11);
  if (Math.abs(player.y - gy) < 0.004) player.y = gy;
  mukhiya.position.set(player.x, player.y, player.z);
  let d = player.facing - mukhiya.rotation.y;
  while (d > Math.PI) d -= Math.PI*2;
  while (d < -Math.PI) d += Math.PI*2;
  mukhiya.rotation.y += d * Math.min(1, dt * 10);

  // walk cycle
  const u = mukhiya.userData;
  player.bob += dt * (moving ? 9 : 2.2);
  const swing = moving ? Math.sin(player.bob) * 0.5 : Math.sin(player.bob) * 0.04;
  u.legL.rotation.x = swing; u.legR.rotation.x = -swing;
  u.armL.rotation.x = -swing * 0.7; u.armR.rotation.x = swing * 0.4;
  u.body.position.y = moving ? Math.abs(Math.sin(player.bob)) * 0.045 : Math.sin(player.bob * 0.6) * 0.008;
  if (window.__gameUpdate){ try { window.__gameUpdate(rdt, t); } catch (e) { frameError('game', e); } }

  // third-person camera, pulled in when a wall is behind him
  const want = solveCamera();
  cam.cur = cam.cur === undefined ? want.dist : cam.cur + (want.dist - cam.cur) * Math.min(1, dt * (want.dist < cam.cur ? 16 : 5));
  cam.pitchCur = cam.pitchCur === undefined ? want.pitch : cam.pitchCur + (want.pitch - cam.pitchCur) * Math.min(1, dt * 6);
  const shot = window.__gameShot ? window.__gameShot() : null;
  if (shot){
    const talking = G.phase === 'talking';
    camera.position.lerp(shot.pos, Math.min(1, dt * (talking ? 3.0 : 5.0)));
    if (Math.abs(camera.fov - shot.fov) > 0.05){
      camera.fov += (shot.fov - camera.fov) * Math.min(1, dt * 3.0);
      camera.updateProjectionMatrix();
    }
    camera.lookAt(shot.look);
  } else {
    const off = new THREE.Vector3(
      Math.sin(cam.yaw) * Math.cos(cam.pitchCur),
      Math.sin(cam.pitchCur),
      Math.cos(cam.yaw) * Math.cos(cam.pitchCur)
    ).multiplyScalar(cam.cur);
    const py = player.y || 0;
    // in landscape the card docks on the right, so swing the view a little left: the mukhiya
    // always ends up on the side of the screen the card is not covering
    const bias = (elCard && !elCard.hidden && innerWidth / innerHeight >= 1) ? 1.55 : 0;
    const bx = Math.cos(cam.yaw) * bias, bz = -Math.sin(cam.yaw) * bias;
    camera.position.lerp(new THREE.Vector3(player.x + off.x + bx * 0.35, 1.5 + off.y + py * 0.85, player.z + off.z + bz * 0.35), Math.min(1, dt * 7));
    camera.lookAt(player.x - Math.sin(cam.yaw) * 4.2 + bx, 1.15 + py * 0.85, player.z - Math.cos(cam.yaw) * 4.2 + bz);
    if (Math.abs(camera.fov - 58) > 0.05){
      camera.fov += (58 - camera.fov) * Math.min(1, dt * 4);
      camera.updateProjectionMatrix();
    }
  }

  // a little handheld life: slow, small, never a shake
  if (!G.intro){
    camera.position.x += Math.sin(t * 0.21) * 0.015;
    camera.position.y += Math.sin(t * 0.27 + 1.3) * 0.011;
    camera.rotation.z += Math.sin(t * 0.17 + 0.6) * 0.0034;
  }

  if (G.mode !== 'end'){
    try { updateAmbient(dt); } catch (e) { frameError('ambient', e); }
    try { updateArgument(dt); } catch (e) { frameError('argument', e); }
  }
  const dust = scene.getObjectByName('dust');
  if (dust){ dust.rotation.y = t * 0.006; dust.position.y = Math.sin(t * 0.25) * 0.25; }

  if (G.intro){
    G.introT = (G.introT || 0) + dt;
    const k = Math.min(1, G.introT / 30), e = k * k * (3 - 2 * k);
    const r = 46 - e * 13, y = 9.2 + e * 0.8;
    const a = 0.62 + Math.sin(G.introT * 0.045) * 0.12;
    camera.position.set(Math.sin(a) * r, y, Math.cos(a) * r - 2);
    camera.lookAt(0, 3.4 - e * 0.6, -12 - e * 2);
    camera.rotation.z += Math.sin(G.introT * 0.35) * 0.0032;
    const fovWant = 58 - e * 5;
    if (Math.abs(camera.fov - fovWant) > 0.05){ camera.fov += (fovWant - camera.fov) * Math.min(1, dt * 2); camera.updateProjectionMatrix(); }
    // the opening frame carries a little more light than play does, and gives it back on the way in
    renderer.toneMappingExposure = 1.06 + (1 - e) * 0.26;
  } else if (renderer.toneMappingExposure > 1.061){
    renderer.toneMappingExposure = Math.max(1.06, renderer.toneMappingExposure - dt * 0.25);
  }
  if (G.shake > 0.001){
    camera.position.x += (Math.random() - 0.5) * G.shake * 0.55;
    camera.position.y += (Math.random() - 0.5) * G.shake * 0.45;
    G.shake *= 0.86;
  }
  skyMat.uniforms.time.value = t;
  renderer.render(scene, camera);

  fpsAcc += rdt; fpsN++;
  if (fpsAcc > 0.5){
    // never show a 0: a slow session is still a working one, and a 0 in the corner reads as broken
    fpsShown = Math.max(1, Math.round(fpsN / fpsAcc));
    fpsEl.textContent = fpsShown + ' fps'; fpsAcc = 0; fpsN = 0;
  }
  requestAnimationFrame(tick);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const MODES = {
  campaign: { name: 'पूरा कार्यकाल', sub: '7 दिन · चुनाव तक' },
  day:      { name: 'एक दिन', sub: '5 फैसला · 2 मिनट' }
};
function renderPicks(){
  const cr = document.getElementById('charRow');
  cr.innerHTML = '';
  for (const k in CHARACTERS){
    const c = CHARACTERS[k];
    const b = document.createElement('button');
    b.className = 'pick' + (GAME.character === k ? ' on' : '');
    b.innerHTML = '<b>' + c.name + '</b><span>इज़्ज़त ' + c.izzat + ' · ₹' + c.money.toLocaleString('en-IN') +
      '<br>' + c.note + '</span>';
    b.onclick = () => { GAME.character = k; renderPicks(); };
    cr.appendChild(b);
  }
  const mr = document.getElementById('modeRow');
  mr.innerHTML = '';
  for (const k in MODES){
    const m = MODES[k];
    const b = document.createElement('button');
    b.className = 'pick' + (GAME.mode === k ? ' on' : '');
    b.innerHTML = '<b>' + m.name + '</b><span>' + m.sub + '</span>';
    b.onclick = () => { GAME.mode = k; renderPicks(); };
    mr.appendChild(b);
  }
}
renderPicks();

/* ---------------- local save: one run, in this browser only ---------------- */
const SAVE_KEY = 'mj_save', SAVE_VER = 1;
function saveRun(){
  if (G.mode !== 'play') return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: SAVE_VER, day: G.day, izzat: G.izzat, money: G.money, timeLeft: G.timeLeft,
      rel: G.rel, works: Object.keys(G.works), used: G.used,
      order: (G.order || []).map(d => d.vk), at: G.at, actionDone: !!G.actionDone,
      suddenToday: !!G.suddenToday, decisions: G.decisions, history: G.history,
      dayMoves: G.dayMoves, doneToday: G.doneToday, onceUsed: G.onceUsed,
      char: GAME.character, mode: GAME.mode, phase: G.phase
    }));
  } catch (e) {}
}
function readSave(){
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!s || s.v !== SAVE_VER) return null;
    return s;
  } catch (e) { return null; }
}
function clearSave(){ try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }
// what Continue will actually land on. A save taken as a day's last demand was resolved
// finishes that day when it resumes, so the label has to show the post-night number, not the
// pre-night one; anything else resumes on the number it saved.
function resumePreview(s){
  let day = s.day || 1, izzat = Math.round(s.izzat);
  if (s.phase === 'leave'){
    if ((s.at || 0) + 1 >= (s.order || []).length) izzat = Math.round(dayEndIzzat(izzat, s.works || []));
  } else if (s.phase === 'dayend' && day < DAYS){
    day = day + 1;
  }
  return { day, izzat };
}
function resumeRun(s){
  document.getElementById('boot').style.display = 'none';
  document.body.classList.remove('intro');
  G.intro = false;
  clock.start(); startMusic();
  GAME.character = s.char || 'mukhiya'; GAME.mode = s.mode || 'full';
  const ch = CHARACTERS[GAME.character] || CHARACTERS.mukhiya;
  G.mode = 'play'; G.izzat = s.izzat; G.money = s.money; G.peak = Math.max(ch.izzat, s.izzat);
  G.rel = s.rel || {}; G.works = {};
  (s.works || []).forEach(k => { if (WORKS[k]){ G.works[k] = true; buildWork(k); } });
  if ((s.day || 1) >= DAYS && !G.works.chaupal) setChaupalRoof(false);
  G.used = s.used || {}; G.day = s.day || 1; G.timeLeft = s.timeLeft || DAY_SECONDS;
  G.decisions = s.decisions || []; G.history = s.history || []; G.dayMoves = s.dayMoves || [];
  G.doneToday = s.doneToday || 0; G.onceUsed = s.onceUsed || 0; G.suddenToday = !!s.suddenToday;
  G.order = (s.order || []).map(vk => DEMANDS.find(d => d.vk === vk)).filter(Boolean);
  G.at = Math.min(s.at || 0, Math.max(0, G.order.length - 1)); G.actionDone = !!s.actionDone;
  G.phase = 'idle'; G.timer = 0.6; G.task = null; G.villager = null;
  castGroup.clear();
  hideEndOverlay(); elToast.hidden = true; elCard.hidden = true;
  if (ch.tint) tintMukhiya(ch.tint); else tintMukhiya(null);
  // resume where the run actually stood: a save taken as a demand was resolved must move past it,
  // one taken on the day-end screen must open the next day, and neither may replay a spent card
  if (s.phase === 'leave'){
    G.at = (s.at || 0) + 1;
    G.doneToday = (s.doneToday || 0) + 1;
    if (G.at >= G.order.length){ endDay(); return; }
    populateQueue(); return;
  }
  if (s.phase === 'dayend' && s.day < DAYS){
    startDay(s.day + 1); populateQueue(); return;
  }
  syncHud();
  maybeJoyHint();
  populateQueue();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
// the radio remembers the session: the preset and the last embed
try {
  const saved = JSON.parse(sessionStorage.getItem('mj_radio') || 'null');
  if (saved && saved.preset && PRESETS[saved.preset]) MUSIC_STATE.current = saved.preset;
  if (saved && saved.video){ RADIO.videoId = saved.video; RADIO.videoTitle = saved.title || ''; }
} catch (e) {}

{
  const sv = readSave();
  const playBtn = document.getElementById('start') || document.getElementById('play');
  if (sv && playBtn && !document.getElementById('resume')){
    const b = document.createElement('button');
    b.id = 'resume';
    const pv = resumePreview(sv);
    b.textContent = 'जारी रखीं · दिन ' + pv.day + ' · इज़्ज़त ' + pv.izzat;
    b.style.cssText = 'display:block;width:100%;margin:0 0 8px;background:#2f4a2a;border:1px solid #9ad38a;' +
      'color:#eef7e6;border-radius:12px;padding:12px;font:inherit;font-size:15px';
    b.onclick = () => resumeRun(sv);
    playBtn.parentNode.insertBefore(b, playBtn);
  }
}
G.intro = true;
G.introAngle = 0.6;
document.body.classList.add('intro');
function beginGame(){
  clearSave();
  document.getElementById('boot').style.display = 'none';
  document.body.classList.remove('intro');
  G.intro = false;
  clock.start();
  startMusic();
  startCampaign();
  populateQueue();
  preloadVoice(['pass1', 'pass2', 'pass3', 'pass4', 'arg1', 'arg2', 'arg3', 'arg4']);
  maybeJoyHint();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
window.__MJ_START = beginGame;
if (window.__MJ_READY) window.__MJ_READY();
requestAnimationFrame(tick);
window.__v3d = { music, duckMusic, startMusic, setMusicTrack, MUSIC_STATE, MUSIC_MANIFEST, VOICE, player, cam, scene, camera, renderer, getFps: () => fpsShown, resolve: resolveCollisions, solveCamera, solids: { boxes: SOLID_BOXES, circles: SOLID_CIRCLES } };

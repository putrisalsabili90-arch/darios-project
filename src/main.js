import * as THREE from "three";

// Dario's Project — Prototype 0.1 "Air"
// The sea is the foundation of the world. Land comes later.

const canvas = document.getElementById("scene");
const loading = document.getElementById("loading");
const sunsetButton = document.getElementById("sunsetToggle");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbfeaf2, 90, 320);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 800);

// The scene behind the water is rendered into this target each frame so the
// water shader can refract it, which is what makes the sea look clear.
const refractionTarget = new THREE.WebGLRenderTarget(2, 2, {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
});
refractionTarget.depthTexture = new THREE.DepthTexture(2, 2);
refractionTarget.depthTexture.type = THREE.UnsignedInt248Type;

// ---------------------------------------------------------------- palettes
const DAY = {
  deep: new THREE.Color(0x1293b8),
  shallow: new THREE.Color(0x2fc4b2),
  foam: new THREE.Color(0xffffff),
  skyTop: new THREE.Color(0x3fa9e0),
  skyHorizon: new THREE.Color(0xd8f4ef),
  sun: new THREE.Color(0xfff2c4),
  fog: new THREE.Color(0xbfeaf2),
  sunDir: new THREE.Vector3(-0.45, 0.62, -0.64).normalize(),
  hemiSky: new THREE.Color(0xbfe8ff),
  hemiGround: new THREE.Color(0x2e8fa3),
  lightIntensity: 2.4,
};

const SUNSET = {
  deep: new THREE.Color(0x274b8f),
  shallow: new THREE.Color(0x2a9db8),
  foam: new THREE.Color(0xffe9d6),
  skyTop: new THREE.Color(0x5a5fb8),
  skyHorizon: new THREE.Color(0xffb37c),
  sun: new THREE.Color(0xffb36b),
  fog: new THREE.Color(0xf2c49b),
  sunDir: new THREE.Vector3(-0.72, 0.16, -0.62).normalize(),
  hemiSky: new THREE.Color(0xffc9a3),
  hemiGround: new THREE.Color(0x31597e),
  lightIntensity: 1.9,
};

let sunsetTarget = 0;
let sunsetMix = 0;

// ------------------------------------------------------------------- lights
const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, 1.15);
scene.add(hemi);

const sunLight = new THREE.DirectionalLight(DAY.sun, DAY.lightIntensity);
sunLight.position.copy(DAY.sunDir).multiplyScalar(120);
scene.add(sunLight);

// ---------------------------------------------------------------------- sky
const skyUniforms = {
  uTop: { value: DAY.skyTop.clone() },
  uHorizon: { value: DAY.skyHorizon.clone() },
  uSunColor: { value: DAY.sun.clone() },
  uSunDir: { value: DAY.sunDir.clone() },
};

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(420, 32, 20),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      void main() {
        float h = clamp(vDir.y, -0.08, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.62));
        float sunAmount = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunAmount, 220.0) * 1.6;  // sun disc
        col += uSunColor * pow(sunAmount, 8.0) * 0.28;   // warm glow
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }),
);
scene.add(sky);

// -------------------------------------------------------------------- water
// One wave formula, shared by the shader and by JavaScript (buoy bobbing).
function waveHeight(x, z, t) {
  return (
    Math.sin(x * 0.11 + t * 1.15) * 0.22 +
    Math.sin(z * 0.14 - t * 0.9) * 0.18 +
    Math.sin((x + z) * 0.055 + t * 0.55) * 0.28 +
    Math.sin(Math.hypot(x, z) * 0.075 - t * 0.7) * 0.08
  );
}

const waterUniforms = {
  uTime: { value: 0 },
  uDeep: { value: DAY.deep.clone() },
  uShallow: { value: DAY.shallow.clone() },
  uFoam: { value: DAY.foam.clone() },
  uSky: { value: DAY.skyHorizon.clone() },
  uSunColor: { value: DAY.sun.clone() },
  uSunDir: { value: DAY.sunDir.clone() },
  uFogColor: { value: DAY.fog.clone() },
  uFogNear: { value: 90 },
  uFogFar: { value: 320 },
  tRefraction: { value: refractionTarget.texture },
  tDepth: { value: refractionTarget.depthTexture },
  uNear: { value: camera.near },
  uFar: { value: camera.far },
};

const water = new THREE.Mesh(
  new THREE.PlaneGeometry(520, 520, 210, 210),
  new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vHeight;
      varying vec4 vClip;
      varying float vViewZ;

      float waveHeight(vec2 p, float t) {
        return sin(p.x * 0.11 + t * 1.15) * 0.22
             + sin(p.y * 0.14 - t * 0.9) * 0.18
             + sin((p.x + p.y) * 0.055 + t * 0.55) * 0.28
             + sin(length(p) * 0.075 - t * 0.7) * 0.08;
      }

      void main() {
        vec3 pos = position;
        // Plane is rotated -90 degrees around X, so local XY maps to world XZ.
        vec2 p = vec2(pos.x, -pos.y);
        float h = waveHeight(p, uTime);
        float e = 1.4;
        float hx = waveHeight(p + vec2(e, 0.0), uTime);
        float hz = waveHeight(p + vec2(0.0, e), uTime);
        pos.z += h;
        vHeight = h;
        vNormal = normalize(vec3(-(hx - h) / e, 1.0, -(hz - h) / e));
        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        vViewZ = mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
        vClip = gl_Position;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uFoam;
      uniform vec3 uSky;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform sampler2D tRefraction;
      uniform sampler2D tDepth;
      uniform float uNear;
      uniform float uFar;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vHeight;
      varying vec4 vClip;
      varying float vViewZ;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float causticPattern(vec2 p, float t) {
        float c = 0.0;
        c += sin(p.x * 1.6 + t * 1.3 + sin(p.y * 1.3 - t));
        c += sin(p.y * 1.9 - t * 1.1 + sin(p.x * 1.1 + t * 0.8));
        c += sin((p.x + p.y) * 1.2 + t * 0.7);
        return pow(clamp(c / 3.0 * 0.5 + 0.5, 0.0, 1.0), 4.0);
      }

      float viewZFromDepth(float depth) {
        return (uNear * uFar) / ((uFar - uNear) * depth - uFar);
      }

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vNormal);

        // Gentle moving detail so the surface feels alive up close.
        float detail = noise(vWorld.xz * 0.55 + vec2(uTime * 0.35, uTime * 0.22));
        float detail2 = noise(vWorld.xz * 1.6 - vec2(uTime * 0.5, 0.0));
        n = normalize(n + vec3(detail - 0.5, 0.0, detail2 - 0.5) * 0.07);

        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
        float crest = smoothstep(-0.35, 0.62, vHeight);

        // Refraction: sample the scene behind the surface, bent by the
        // wave normal, so the seabed wobbles and stays visible (bening).
        vec2 screenUv = (vClip.xy / vClip.w) * 0.5 + 0.5;
        vec2 distort = n.xz * 0.028 + vec2(detail - 0.5, detail2 - 0.5) * 0.016;
        vec2 refractionUv = clamp(screenUv + distort, 0.001, 0.999);
        vec3 refracted = pow(texture2D(tRefraction, refractionUv).rgb, vec3(0.4545));

        // Water absorbs light with depth: shallow stays clear and sandy,
        // deeper water turns teal. Thickness comes from the depth texture.
        float seabedY = -3.8;
        float thickness = (vWorld.y - seabedY) / max(viewDir.y, 0.08);
        float absorption = 1.0 - exp(-thickness * 0.02);
        vec3 waterBody = mix(refracted * mix(vec3(1.0), uShallow * 1.5, 0.22), uDeep, absorption);
        waterBody = mix(waterBody, uShallow, crest * 0.16);

        vec3 col = mix(waterBody, uSky, fresnel * 0.38);

        // Water caustics: sunlight focused by the waves, dancing over the
        // seabed and fading as the water gets deeper.
        float caustics = causticPattern(vWorld.xz * 0.32, uTime);
        float caustics2 = causticPattern(vWorld.xz * 0.7 + 7.3, uTime * 1.25);
        col += uSunColor * (caustics * 0.11 + caustics2 * 0.05) * (1.0 - absorption);

        // Sun sparkle.
        vec3 halfDir = normalize(viewDir + normalize(uSunDir));
        float spec = pow(max(dot(n, halfDir), 0.0), 180.0);
        col += uSunColor * spec * 0.65;
        float glitter = smoothstep(0.93, 1.0, noise(vWorld.xz * 3.2 + uTime * 1.4));
        col += uSunColor * glitter * 0.07;

        // Soft foam on the highest crests, broken up by noise.
        float foamNoise = noise(vWorld.xz * 0.9 + vec2(0.0, uTime * 0.28));
        float foam = smoothstep(0.52, 0.78, vHeight + (foamNoise - 0.5) * 0.34);
        float edgeFoam = smoothstep(1.1, 0.12, thickness) * (0.55 + foamNoise * 0.45);
        foam = max(foam, edgeFoam);
        col = mix(col, uFoam, foam * 0.75);

        float dist = length(cameraPosition - vWorld);
        float fogFactor = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, uFogColor, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }),
);
water.rotation.x = -Math.PI / 2;
scene.add(water);

// ------------------------------------------------------------- underwater
// What the refraction reveals: a sandy seabed with moving caustic light,
// rocks, coral, seaweed, and a small school of fish.
const underwater = new THREE.Group();
scene.add(underwater);

const seabedUniforms = {
  uTime: { value: 0 },
  uSand: { value: new THREE.Color(0xf2d492) },
  uSandShadow: { value: new THREE.Color(0xe6c88f) },
  uFogColor: { value: DAY.fog.clone() },
};
const seabed = new THREE.Mesh(
  new THREE.PlaneGeometry(520, 520, 1, 1),
  new THREE.ShaderMaterial({
    uniforms: seabedUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSand;
      uniform vec3 uSandShadow;
      uniform vec3 uFogColor;
      varying vec3 vWorld;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float caustic(vec2 p, float t) {
        float c = 0.0;
        c += sin(p.x * 1.6 + t * 1.3 + sin(p.y * 1.3 - t)) ;
        c += sin(p.y * 1.9 - t * 1.1 + sin(p.x * 1.1 + t * 0.8));
        c += sin((p.x + p.y) * 1.2 + t * 0.7);
        return pow(clamp(c / 3.0 * 0.5 + 0.5, 0.0, 1.0), 4.0);
      }
      void main() {
        float patch = noise(vWorld.xz * 0.045);
        vec3 col = mix(uSandShadow, uSand, patch);
        float ca = caustic(vWorld.xz * 0.32, uTime);
        col += vec3(1.0, 0.98, 0.9) * ca * 0.42;
        float dist = length(cameraPosition - vWorld);
        col = mix(col, uFogColor, smoothstep(80.0, 300.0, dist));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }),
);
seabed.rotation.x = -Math.PI / 2;
seabed.position.y = -3.8;
underwater.add(seabed);

{
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xe2d7c4, roughness: 0.95, flatShading: true, emissive: 0x9a8c74, emissiveIntensity: 0.55 });
  const coralMats = [0xff8fa3, 0xffa26b, 0xc39bff].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, flatShading: true, emissive: c, emissiveIntensity: 0.6 }),
  );
  const weedMat = new THREE.MeshStandardMaterial({ color: 0x35c47e, roughness: 0.8, flatShading: true, emissive: 0x1d7a4c, emissiveIntensity: 0.45 });

  const spots = [
    [-16, -22], [14, -30], [-30, -6], [26, -12], [-8, -42],
    [34, -38], [-38, -30], [6, -18], [-22, 8], [20, 4],
  ];
  for (const [x, z] of spots) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.0 + Math.random() * 1.1, 0), rockMat);
    rock.position.set(x, -3.6 + Math.random() * 0.7, z);
    rock.scale.y = 0.62;
    rock.rotation.set(Math.random(), Math.random() * 3, Math.random());
    underwater.add(rock);

    for (let i = 0; i < 3; i++) {
      const coral = new THREE.Mesh(
        new THREE.ConeGeometry(0.58, 1.5 + Math.random() * 1.1, 7),
        coralMats[Math.floor(Math.random() * coralMats.length)],
      );
      coral.position.set(x + (Math.random() * 3 - 1.5), -3.2, z + (Math.random() * 3 - 1.5));
      coral.rotation.z = Math.random() * 0.5 - 0.25;
      underwater.add(coral);
    }
    for (let i = 0; i < 4; i++) {
      const weed = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.4 + Math.random() * 1.6, 6), weedMat);
      weed.position.set(x + (Math.random() * 4 - 2), -2.6, z + (Math.random() * 4 - 2));
      weed.rotation.z = Math.random() * 0.45 - 0.22;
      underwater.add(weed);
    }
  }
}

const fishes = [];
{
  const fishMat = new THREE.MeshStandardMaterial({ color: 0xff9f43, roughness: 0.55, flatShading: true, emissive: 0xcc6a1a, emissiveIntensity: 0.45 });
  const fishMat2 = new THREE.MeshStandardMaterial({ color: 0xffd93d, roughness: 0.55, flatShading: true, emissive: 0xc9a227, emissiveIntensity: 0.45 });
  for (let i = 0; i < 14; i++) {
    const fish = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), i % 2 ? fishMat : fishMat2);
    body.scale.set(1.7, 0.85, 0.55);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.62, 4), i % 2 ? fishMat : fishMat2);
    tail.rotation.z = Math.PI / 2;
    tail.position.x = -0.85;
    tail.scale.z = 0.35;
    fish.add(body, tail);
    fish.scale.setScalar(1.45);
    underwater.add(fish);
    fishes.push({
      group: fish,
      radius: 13 + (i % 5) * 3.2,
      height: -1.5 - (i % 3) * 0.55,
      speed: 0.14 + (i % 4) * 0.02,
      phase: i * 0.85,
      centerZ: -20,
    });
  }
}

// ------------------------------------------------------------------- clouds
const cloudMaterial = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  roughness: 1,
  metalness: 0,
  emissive: 0xffffff,
  emissiveIntensity: 0.55,
  flatShading: true,
});

const clouds = [];
function makeCloud(x, y, z, scale) {
  const group = new THREE.Group();
  const puffs = 5 + Math.floor(Math.random() * 3);
  for (let i = 0; i < puffs; i++) {
    const r = 2.2 + Math.random() * 2.6;
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), cloudMaterial);
    puff.position.set((i - puffs / 2) * 2.7 + Math.random(), Math.random() * 1.1, Math.random() * 2 - 1);
    puff.scale.y = 0.58;
    group.add(puff);
  }
  group.position.set(x, y, z);
  group.scale.setScalar(scale);
  scene.add(group);
  clouds.push({ group, speed: 0.35 + Math.random() * 0.5 });
}

makeCloud(-70, 42, -120, 2.4);
makeCloud(55, 52, -150, 3.1);
makeCloud(-130, 48, -40, 2.0);
makeCloud(120, 44, -70, 2.2);
makeCloud(10, 60, -190, 3.8);
makeCloud(-40, 38, 90, 1.8);
makeCloud(95, 46, 80, 2.1);

// --------------------------------------------------------------------- buoy
// A little red-and-white buoy gives the sea scale, and proves the waves move
// things. Land and characters arrive in later milestones.
const buoy = new THREE.Group();
{
  const red = new THREE.MeshStandardMaterial({ color: 0xe23b2e, roughness: 0.55 });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.45, 1.5, 24), red);
  base.position.y = 0.4;
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.18, 0.55, 24), white);
  stripe.position.y = 1.25;
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 18), red);
  top.position.y = 2.05;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 10), white);
  mast.position.y = 2.8;
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 18, 14),
    new THREE.MeshStandardMaterial({ color: 0xffd76a, emissive: 0xffb52e, emissiveIntensity: 1.6 }),
  );
  lamp.position.y = 3.45;
  buoy.add(base, stripe, top, mast, lamp);
}
buoy.position.set(9, 0, -14);
scene.add(buoy);

// -------------------------------------------------------------------- gulls
const gulls = [];
{
  const wingGeo = new THREE.BoxGeometry(1.7, 0.05, 0.42);
  const wingMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (let i = 0; i < 6; i++) {
    const gull = new THREE.Group();
    const left = new THREE.Mesh(wingGeo, wingMat);
    left.position.x = -0.82;
    const right = new THREE.Mesh(wingGeo, wingMat);
    right.position.x = 0.82;
    const leftPivot = new THREE.Group();
    const rightPivot = new THREE.Group();
    leftPivot.add(left);
    rightPivot.add(right);
    gull.add(leftPivot, rightPivot);
    scene.add(gull);
    gulls.push({
      group: gull,
      leftPivot,
      rightPivot,
      radius: 34 + i * 9,
      height: 17 + (i % 3) * 4,
      speed: 0.05 + i * 0.008,
      phase: i * 1.7,
    });
  }
}

// ------------------------------------------------------------- tap ripples
const ripples = [];
const rippleGeo = new THREE.RingGeometry(0.86, 1, 48);
const droplets = [];

function spawnRipple(point, t) {
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(rippleGeo, mat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(point.x, waveHeight(point.x, point.z, t) + 0.22, point.z);
  ring.scale.setScalar(0.6);
  scene.add(ring);
  ripples.push({ ring, age: 0 });

  const count = 26;
  const positions = new Float32Array(count * 3);
  const velocities = [];
  for (let i = 0; i < count; i++) {
    positions[i * 3] = point.x;
    positions[i * 3 + 1] = ring.position.y;
    positions[i * 3 + 2] = point.z;
    const angle = Math.random() * Math.PI * 2;
    const spread = Math.random() * 2.2;
    velocities.push(new THREE.Vector3(Math.cos(angle) * spread, 3.4 + Math.random() * 2.6, Math.sin(angle) * spread));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color: 0xeafcff, size: 0.34, transparent: true, opacity: 0.95, depthWrite: false }),
  );
  scene.add(points);
  droplets.push({ points, velocities, age: 0 });
}

// ------------------------------------------------------------------ camera
const orbit = {
  theta: 0.35,
  phi: 1.08, // from vertical; smaller looks more downward
  radius: 46,
  target: new THREE.Vector3(0, 2.2, -4),
  velTheta: 0,
  velPhi: 0,
  lastInteract: -10,
};

const pointers = new Map();
let pinchDistance = 0;
let downInfo = null;

canvas.addEventListener("pointerdown", (event) => {
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  orbit.lastInteract = clockTime;
  if (pointers.size === 1) {
    downInfo = { x: event.clientX, y: event.clientY, time: performance.now() };
  }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    downInfo = null;
  }
});

canvas.addEventListener("pointermove", (event) => {
  if (!pointers.has(event.pointerId)) return;
  const prev = pointers.get(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  orbit.lastInteract = clockTime;

  if (pointers.size === 1) {
    const dx = event.clientX - prev.x;
    const dy = event.clientY - prev.y;
    orbit.velTheta = -dx * 0.00045;
    orbit.velPhi = -dy * 0.00035;
    orbit.theta -= dx * 0.0052;
    orbit.phi = THREE.MathUtils.clamp(orbit.phi - dy * 0.0042, 0.42, 1.38);
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDistance > 0) {
      orbit.radius = THREE.MathUtils.clamp(orbit.radius * (pinchDistance / dist), 18, 95);
    }
    pinchDistance = dist;
  }
});

function endPointer(event) {
  const wasSingle = pointers.size === 1 && pointers.has(event.pointerId);
  pointers.delete(event.pointerId);
  orbit.lastInteract = clockTime;
  if (wasSingle && downInfo) {
    const moved = Math.hypot(event.clientX - downInfo.x, event.clientY - downInfo.y);
    const held = performance.now() - downInfo.time;
    if (moved < 8 && held < 350) {
      tapWater(event.clientX, event.clientY);
    }
  }
  downInfo = null;
  pinchDistance = 0;
}

canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    orbit.radius = THREE.MathUtils.clamp(orbit.radius * (1 + Math.sign(event.deltaY) * 0.08), 18, 95);
    orbit.lastInteract = clockTime;
  },
  { passive: false },
);

function tapWater(clientX, clientY) {
  const ndc = new THREE.Vector2(
    (clientX / window.innerWidth) * 2 - 1,
    -(clientY / window.innerHeight) * 2 + 1,
  );
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, camera);
  const { origin, direction } = ray.ray;
  if (direction.y >= -0.02) return;
  const t = -origin.y / direction.y;
  const point = origin.clone().add(direction.clone().multiplyScalar(t));
  if (Math.hypot(point.x, point.z) > 190) return;
  spawnRipple(point, clockTime);
}

// ------------------------------------------------------------------ sunset
sunsetButton.addEventListener("click", () => {
  sunsetTarget = sunsetTarget === 0 ? 1 : 0;
  sunsetButton.setAttribute("aria-pressed", String(sunsetTarget === 1));
  sunsetButton.textContent = sunsetTarget === 1 ? "☀️" : "🌇";
  sunsetButton.setAttribute("aria-label", sunsetTarget === 1 ? "Mode siang" : "Mode senja");
});

function applyPalette(mix) {
  const lerpColor = (a, b) => a.clone().lerp(b, mix);
  waterUniforms.uDeep.value = lerpColor(DAY.deep, SUNSET.deep);
  waterUniforms.uShallow.value = lerpColor(DAY.shallow, SUNSET.shallow);
  waterUniforms.uFoam.value = lerpColor(DAY.foam, SUNSET.foam);
  waterUniforms.uSky.value = lerpColor(DAY.skyHorizon, SUNSET.skyHorizon);
  waterUniforms.uSunColor.value = lerpColor(DAY.sun, SUNSET.sun);
  waterUniforms.uFogColor.value = lerpColor(DAY.fog, SUNSET.fog);
  const sunDir = DAY.sunDir.clone().lerp(SUNSET.sunDir, mix).normalize();
  waterUniforms.uSunDir.value = sunDir;
  skyUniforms.uTop.value = lerpColor(DAY.skyTop, SUNSET.skyTop);
  skyUniforms.uHorizon.value = lerpColor(DAY.skyHorizon, SUNSET.skyHorizon);
  skyUniforms.uSunColor.value = lerpColor(DAY.sun, SUNSET.sun);
  skyUniforms.uSunDir.value = sunDir;
  scene.fog.color = lerpColor(DAY.fog, SUNSET.fog);
  hemi.color = lerpColor(DAY.hemiSky, SUNSET.hemiSky);
  hemi.groundColor = lerpColor(DAY.hemiGround, SUNSET.hemiGround);
  sunLight.color = lerpColor(DAY.sun, SUNSET.sun);
  sunLight.intensity = THREE.MathUtils.lerp(DAY.lightIntensity, SUNSET.lightIntensity, mix);
  sunLight.position.copy(sunDir).multiplyScalar(120);
  cloudMaterial.emissiveIntensity = THREE.MathUtils.lerp(0.55, 0.3, mix);
  seabedUniforms.uFogColor.value = lerpColor(DAY.fog, SUNSET.fog);
}

// ------------------------------------------------------------------- resize
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
  refractionTarget.setSize(
    Math.max(2, Math.floor(buffer.x * 0.5)),
    Math.max(2, Math.floor(buffer.y * 0.5)),
  );
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

// --------------------------------------------------------------------- loop
const clock = new THREE.Clock();
let clockTime = 0;
let frames = 0;
let fpsTimer = 0;
let firstFrame = true;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  clockTime += dt;
  const t = clockTime;

  waterUniforms.uTime.value = t;
  seabedUniforms.uTime.value = t;

  for (const fish of fishes) {
    const a = t * fish.speed + fish.phase;
    fish.group.position.set(
      Math.cos(a) * fish.radius,
      fish.height + Math.sin(t * 1.6 + fish.phase * 2.0) * 0.28,
      Math.sin(a) * fish.radius * 0.72 + fish.centerZ,
    );
    fish.group.rotation.y = -a - Math.PI / 2 + Math.PI;
    fish.group.rotation.z = Math.sin(t * 6 + fish.phase * 4.0) * 0.14;
  }

  // Palette transition.
  if (Math.abs(sunsetMix - sunsetTarget) > 0.001) {
    sunsetMix += (sunsetTarget - sunsetMix) * Math.min(1, dt * 2.2);
    applyPalette(sunsetMix);
  }

  // Camera inertia and gentle idle drift.
  if (pointers.size === 0) {
    orbit.theta += orbit.velTheta * 60 * dt;
    orbit.phi = THREE.MathUtils.clamp(orbit.phi + orbit.velPhi * 60 * dt, 0.42, 1.38);
    orbit.velTheta *= Math.pow(0.04, dt);
    orbit.velPhi *= Math.pow(0.04, dt);
    if (t - orbit.lastInteract > 5) {
      orbit.theta += dt * 0.018;
    }
  }
  const sinPhi = Math.sin(orbit.phi);
  camera.position.set(
    orbit.target.x + orbit.radius * sinPhi * Math.sin(orbit.theta),
    orbit.target.y + orbit.radius * Math.cos(orbit.phi),
    orbit.target.z + orbit.radius * sinPhi * Math.cos(orbit.theta),
  );
  camera.lookAt(orbit.target);

  // Buoy rides the same waves the shader draws.
  const bx = buoy.position.x;
  const bz = buoy.position.z;
  buoy.position.y = waveHeight(bx, bz, t) - 0.25;
  buoy.rotation.x = (waveHeight(bx, bz + 1.6, t) - waveHeight(bx, bz - 1.6, t)) * 0.16;
  buoy.rotation.z = (waveHeight(bx - 1.6, bz, t) - waveHeight(bx + 1.6, bz, t)) * 0.16;

  // Clouds drift and wrap around.
  for (const cloud of clouds) {
    cloud.group.position.x += cloud.speed * dt;
    if (cloud.group.position.x > 210) cloud.group.position.x = -210;
  }

  // Gulls circle and flap.
  for (const gull of gulls) {
    const a = t * gull.speed + gull.phase;
    gull.group.position.set(Math.cos(a) * gull.radius, gull.height + Math.sin(t * 0.9 + gull.phase) * 1.2, Math.sin(a) * gull.radius - 18);
    gull.group.rotation.y = -a;
    const flap = Math.sin(t * 7 + gull.phase * 3) * 0.55;
    gull.leftPivot.rotation.z = flap;
    gull.rightPivot.rotation.z = -flap;
  }

  // Ripples expand and fade.
  for (let i = ripples.length - 1; i >= 0; i--) {
    const ripple = ripples[i];
    ripple.age += dt;
    const k = ripple.age / 1.6;
    if (k >= 1) {
      scene.remove(ripple.ring);
      ripple.ring.material.dispose();
      ripples.splice(i, 1);
    } else {
      ripple.ring.scale.setScalar(0.6 + k * 9);
      ripple.ring.material.opacity = 0.85 * (1 - k);
    }
  }

  // Droplets splash and fall.
  for (let i = droplets.length - 1; i >= 0; i--) {
    const drop = droplets[i];
    drop.age += dt;
    const pos = drop.points.geometry.attributes.position;
    for (let j = 0; j < drop.velocities.length; j++) {
      const v = drop.velocities[j];
      v.y -= 9.8 * dt;
      pos.array[j * 3] += v.x * dt;
      pos.array[j * 3 + 1] += v.y * dt;
      pos.array[j * 3 + 2] += v.z * dt;
    }
    pos.needsUpdate = true;
    drop.points.material.opacity = Math.max(0, 0.95 - drop.age * 1.1);
    if (drop.age > 0.95) {
      scene.remove(drop.points);
      drop.points.geometry.dispose();
      drop.points.material.dispose();
      droplets.splice(i, 1);
    }
  }

  // Refraction pass: only what is under the water. Clouds, gulls, and the
  // buoy stay out, otherwise their distorted images smear across the
  // surface as dark blotches. Sky reflection comes from the fresnel term.
  water.visible = false;
  buoy.visible = false;
  for (const cloud of clouds) cloud.group.visible = false;
  for (const gull of gulls) gull.group.visible = false;
  for (const ripple of ripples) ripple.ring.visible = false;
  for (const drop of droplets) drop.points.visible = false;
  renderer.setRenderTarget(refractionTarget);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  water.visible = true;
  buoy.visible = true;
  for (const cloud of clouds) cloud.group.visible = true;
  for (const gull of gulls) gull.group.visible = true;
  for (const ripple of ripples) ripple.ring.visible = true;
  for (const drop of droplets) drop.points.visible = true;

  renderer.render(scene, camera);

  if (firstFrame) {
    firstFrame = false;
    loading.classList.add("done");
  }

  // FPS meter and adaptive quality for weaker phones.
  frames += 1;
  fpsTimer += dt;
  if (fpsTimer >= 0.75) {
    const fps = frames / fpsTimer;
    if (fps < 42 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.5);
      renderer.setPixelRatio(pixelRatio);
      resize();
    }
    frames = 0;
    fpsTimer = 0;
  }
}

applyPalette(0);
animate();

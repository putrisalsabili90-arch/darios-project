import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// Dario's Project — Prototype 0.1 "Air"
// The sea is the foundation of the world. Land comes later.

const canvas = document.getElementById("scene");
const loading = document.getElementById("loading");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x9fdcec, 90, 320);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 4000);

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
  deep: new THREE.Color(0x024e7d),
  shallow: new THREE.Color(0x0a9db8),
  foam: new THREE.Color(0xffffff),
  skyTop: new THREE.Color(0x0f6fc4),
  skyHorizon: new THREE.Color(0x9fdcf0),
  sun: new THREE.Color(0xfff2c4),
  fog: new THREE.Color(0x9fdcec),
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
  uUnderwater: { value: 0 },
};

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(1700, 32, 20),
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
      uniform float uUnderwater;
      void main() {
        float h = clamp(vDir.y, -0.08, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.62));
        float sunAmount = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunAmount, 220.0) * 1.6;  // sun disc
        col += uSunColor * pow(sunAmount, 8.0) * 0.28;   // warm glow
        // Underwater the world beyond the surface becomes deep blue.
        vec3 under = mix(vec3(0.004, 0.1, 0.24), vec3(0.03, 0.38, 0.56), pow(max(h, 0.0), 0.7));
        under += uSunColor * pow(sunAmount, 24.0) * 0.5;
        float azimuth = atan(vDir.x, vDir.z);
        float rays = pow(0.5 + 0.5 * sin(azimuth * 14.0 + sin(azimuth * 5.0) * 2.0), 6.0);
        under += vec3(0.35, 0.75, 0.85) * rays * pow(max(h, 0.0), 1.6) * 0.16;
        col = mix(col, under, uUnderwater);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }),
);
scene.add(sky);

// -------------------------------------------------------------------- water
// One wave formula for the water shader.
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
  uRefraction: { value: 1.35 },
  uAbsorption: { value: 0.066 },
  uWaveHeight: { value: 1 },
  uCaustics: { value: 1 },
  uFoamAmount: { value: 1 },
  uRipples: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -10, 0)) },
};

const water = new THREE.Mesh(
  new THREE.PlaneGeometry(2500, 2500, 220, 220),
  new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: waterUniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWaveHeight;
      uniform vec4 uRipples[8];
      varying vec3 vWorld;
      varying float vRipple;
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

      float rippleHeight(vec2 p) {
        float total = 0.0;
        for (int i = 0; i < 8; i++) {
          vec4 r = uRipples[i];
          float age = uTime - r.z;
          if (age < 0.0 || age > 2.6 || r.w <= 0.0) continue;
          float d = length(p - r.xy);
          float front = age * 4.4;
          float envelope = exp(-abs(d - front) * 0.95) * exp(-age * 1.15);
          total += sin((d - front) * 4.6) * envelope * 0.3 * r.w;
        }
        return total;
      }

      void main() {
        vec3 pos = position;
        // Plane is rotated -90 degrees around X, so local XY maps to world XZ.
        vec2 p = vec2(pos.x, -pos.y);
        float rip = rippleHeight(p);
        vRipple = rip;
        float h = waveHeight(p, uTime) * uWaveHeight + rip;
        float e = 1.4;
        float hx = waveHeight(p + vec2(e, 0.0), uTime) * uWaveHeight + rippleHeight(p + vec2(e, 0.0));
        float hz = waveHeight(p + vec2(0.0, e), uTime) * uWaveHeight + rippleHeight(p + vec2(0.0, e));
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
      uniform float uRefraction;
      uniform float uAbsorption;
      uniform float uCaustics;
      uniform float uFoamAmount;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vHeight;
      varying vec4 vClip;
      varying float vViewZ;
      varying float vRipple;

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

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * noise(p);
          p = p * 2.13 + vec2(17.3, 9.1);
          amp *= 0.5;
        }
        return v;
      }

      float causticPattern(vec2 p, float t) {
        vec2 ip = floor(p);
        vec2 fp = fract(p);
        float f1 = 8.0;
        float f2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = vec2(hash(ip + g), hash(ip + g + 19.7));
            o = 0.5 + 0.38 * sin(t * 0.9 + 6.2831 * o);
            float d = length(g + o - fp);
            if (d < f1) { f2 = f1; f1 = d; }
            else if (d < f2) { f2 = d; }
          }
        }
        float edge = f2 - f1;
        return pow(1.0 - smoothstep(0.0, 0.32, edge), 3.0);
      }

      float viewZFromDepth(float depth) {
        return (uNear * uFar) / ((uFar - uNear) * depth - uFar);
      }

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vNormal);

        if (!gl_FrontFacing) {
          float detail = noise(vWorld.xz * 0.8 + vec2(uTime * 0.4, uTime * 0.3));
          float detail2 = noise(vWorld.xz * 2.2 - vec2(uTime * 0.55, 0.0));
          vec3 nn = normalize(n + vec3(detail - 0.5, 0.0, detail2 - 0.5) * 0.35);
          float fres = pow(1.0 - abs(dot(viewDir, nn)), 2.0);
          vec3 col = mix(uShallow * 1.35, uDeep * 1.4, fres);
          float ripple = noise(vWorld.xz * 0.35 + vec2(uTime * 0.25, 0.0));
          col *= 0.82 + ripple * 0.36;
          vec3 halfDir = normalize(viewDir + normalize(uSunDir));
          col += uSunColor * pow(max(dot(nn, halfDir), 0.0), 90.0) * 0.8;
          float dist = length(cameraPosition - vWorld);
          col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));
          if (length(vWorld.xz) > 1200.0) discard;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }

        // Gentle moving detail so the surface feels alive up close.
        float detail = noise(vWorld.xz * 0.55 + vec2(uTime * 0.35, uTime * 0.22));
        float detail2 = noise(vWorld.xz * 1.6 - vec2(uTime * 0.5, 0.0));
        n = normalize(n + vec3(detail - 0.5, 0.0, detail2 - 0.5) * 0.07);

        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
        float crest = smoothstep(-0.35, 0.62, vHeight);

        // Refraction: sample the scene behind the surface, bent by the
        // wave normal, so the seabed wobbles and stays visible (bening).
        vec2 screenUv = (vClip.xy / vClip.w) * 0.5 + 0.5;
        vec2 distort = (n.xz * 0.05 + vec2(detail - 0.5, detail2 - 0.5) * 0.028) * uRefraction;
        vec2 refractionUv = clamp(screenUv + distort, 0.001, 0.999);
        vec3 refracted = texture2D(tRefraction, refractionUv).rgb;

        // Water absorbs light with depth: shallow stays clear and sandy,
        // deeper water turns teal. Thickness comes from the depth texture.
        float seabedY = -2.2;
        float thickness = (vWorld.y - seabedY) / max(viewDir.y, 0.38);
        float absorption = 1.0 - exp(-thickness * uAbsorption);
        vec3 waterBody = mix(refracted * mix(vec3(1.0), uShallow * 1.6, 0.52), uDeep, absorption);
        waterBody = mix(waterBody, uShallow, crest * 0.16);

        vec3 col = mix(waterBody, uSky, fresnel * 0.3);

        // Water caustics: sunlight focused by the waves, dancing over the
        // seabed and fading as the water gets deeper.
        float caustics = causticPattern(vWorld.xz * 0.32, uTime);
        float caustics2 = causticPattern(vWorld.xz * 0.7 + 7.3, uTime * 1.25);
        col += uSunColor * (caustics * 0.015 + caustics2 * 0.008) * (1.0 - absorption) * uCaustics;

        // Sun sparkle.
        vec3 halfDir = normalize(viewDir + normalize(uSunDir));
        float spec = pow(max(dot(n, halfDir), 0.0), 180.0);
        col += uSunColor * spec * 0.45;
        float glitter = smoothstep(0.93, 1.0, noise(vWorld.xz * 3.2 + uTime * 1.4));
        col += uSunColor * glitter * 0.07;

        // Crisp lacy foam on the highest crests: layered noise with a
        // sharp threshold, so edges stay defined instead of blurry.
        float lace = fbm(vWorld.xz * 1.35 + vec2(uTime * 0.22, uTime * 0.16));
        float breakup = smoothstep(0.3, 0.75, fbm(vWorld.xz * 2.6 - uTime * 0.35));
        float foam = smoothstep(0.68 - 0.08 * uFoamAmount, 0.76 - 0.08 * uFoamAmount, lace * 0.68 + vHeight * 0.42) * breakup;
        float edgeFoam = smoothstep(1.1, 0.12, thickness)
          * smoothstep(0.45, 0.62, lace + breakup * 0.25);
        foam = max(foam, edgeFoam);
        col = mix(col, uFoam, foam * 0.88);
        col = mix(col, uFoam, clamp(vRipple * 1.9, 0.0, 0.6));

        float dist = length(cameraPosition - vWorld);
        float fogFactor = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, uFogColor, fogFactor);
        // Round world, no square corners: fade the rim into the horizon.
        float rim = smoothstep(980.0, 1180.0, length(vWorld.xz));
        col = mix(col, uFogColor, rim);
        if (length(vWorld.xz) > 1200.0) discard;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }),
);
water.rotation.x = -Math.PI / 2;
scene.add(water);

// ------------------------------------------------------------- underwater
// Pure water first: what the refraction reveals is only a plain sandy
// seabed with moving caustic light. No buoy, birds, fish, or coral yet.
const underwater = new THREE.Group();
scene.add(underwater);

const seabedUniforms = {
  uTime: { value: 0 },
  uSand: { value: new THREE.Color(0xa8dcc8) },
  uSandShadow: { value: new THREE.Color(0x4faeaa) },
  uFogColor: { value: DAY.fog.clone() },
  uFogNear: { value: 90 },
  uFogFar: { value: 320 },
  uCaustics: { value: 1 },
  uCausticBlur: { value: 0.45 },
};
const seabed = new THREE.Mesh(
  new THREE.PlaneGeometry(2500, 2500, 160, 160),
  new THREE.ShaderMaterial({
    // Double-sided so the sand never vanishes when the camera dips
    // below a dune crest while diving.
    side: THREE.DoubleSide,
    uniforms: seabedUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying float vDune;
      float duneHeight(vec2 p) {
        return sin(p.x * 0.08 + sin(p.y * 0.05) * 2.0) * 0.32
             + sin(p.y * 0.11 + sin(p.x * 0.04) * 2.0) * 0.24
             + sin((p.x + p.y) * 0.03) * 0.3;
      }
      void main() {
        vec3 pos = position;
        vec2 p = vec2(pos.x, -pos.y);
        float h = duneHeight(p);
        pos.z += h;
        vDune = h;
        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSand;
      uniform vec3 uSandShadow;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uCaustics;
      uniform float uCausticBlur;
      varying vec3 vWorld;
      varying float vDune;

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
        vec2 ip = floor(p);
        vec2 fp = fract(p);
        float f1 = 8.0;
        float f2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = vec2(noise(ip + g), noise(ip + g + 19.7));
            o = 0.5 + 0.38 * sin(t * 0.9 + 6.2831 * o);
            float d = length(g + o - fp);
            if (d < f1) { f2 = f1; f1 = d; }
            else if (d < f2) { f2 = d; }
          }
        }
        float edge = f2 - f1;
        float width = mix(0.07, 0.55, uCausticBlur);
        float sharp = mix(3.2, 1.4, uCausticBlur);
        return pow(1.0 - smoothstep(0.0, width, edge), sharp);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 5; i++) {
          v += amp * noise(p);
          p = p * 2.17 + vec2(13.7, 7.9);
          amp *= 0.5;
        }
        return v;
      }
      void main() {
        float patchNoise = fbm(vWorld.xz * 0.06);
        float detail = fbm(vWorld.xz * 0.85);
        vec3 col = mix(uSandShadow, uSand, clamp(patchNoise * 0.85 + detail * 0.55, 0.0, 1.0));
        // Wind-blown ripple ridges across the sand.
        float ridge = sin(vWorld.x * 2.4 + fbm(vWorld.xz * 0.22) * 9.0);
        col *= 0.86 + ridge * 0.14;
        // Dune crests catch more light than troughs.
        col *= 0.92 + vDune * 0.16;
        // Fine sand grain sparkle.
        float grain = hash(floor(vWorld.xz * 14.0));
        col *= 0.96 + grain * 0.08;
        float ca = caustic(vWorld.xz * 1.1, uTime);
        col += vec3(0.85, 1.0, 1.0) * ca * 0.34 * uCaustics;
        // Sun shading gives the terrain solid volume.
        float diff = clamp(dot(normalize(vNormalW), normalize(vec3(-0.45, 0.8, 0.35))), 0.0, 1.0);
        col *= 0.72 + diff * 0.5;
        float dist = length(cameraPosition - vWorld);
        col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar * 1.5, dist));
        if (length(vWorld.xz) > 1200.0) discard;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }),
);
seabed.rotation.x = -Math.PI / 2;
seabed.position.y = -2.2;
underwater.add(seabed);
// ------------------------------------------------------------------- clouds
// Soft billboard clouds: a procedurally painted puff texture with feathered
// alpha edges, so they read as real vapor instead of solid 3D shapes.
function makeCloudTexture(seed) {
  let state = seed;
  const rand = () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
  const puffCanvas = document.createElement("canvas");
  puffCanvas.width = 512;
  puffCanvas.height = 256;
  const ctx = puffCanvas.getContext("2d");
  for (let i = 0; i < 90; i++) {
    const t = rand() * 2 - 1;
    const spread = Math.sqrt(Math.max(0, 1 - t * t));
    const x = 256 + t * 185 + (rand() * 2 - 1) * 26;
    const y = 148 - spread * 62 * rand() + (rand() * 2 - 1) * 12;
    const r = 26 + spread * 58 * (0.6 + rand() * 0.7);
    const shade = y > 150 ? "226,238,248" : "255,255,255";
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${shade},${0.16 + spread * 0.2})`);
    grad.addColorStop(0.55, `rgba(${shade},${0.08 + spread * 0.1})`);
    grad.addColorStop(1, `rgba(${shade},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const soft = document.createElement("canvas");
  soft.width = 512;
  soft.height = 256;
  const sctx = soft.getContext("2d");
  sctx.filter = "blur(7px)";
  sctx.drawImage(puffCanvas, 0, 0);
  sctx.filter = "blur(2px)";
  sctx.globalAlpha = 0.65;
  sctx.drawImage(puffCanvas, 0, 0);
  const texture = new THREE.CanvasTexture(soft);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const cloudTextures = [makeCloudTexture(12345), makeCloudTexture(98765), makeCloudTexture(55555)];
const cloudMaterials = cloudTextures.map(
  (texture) =>
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      fog: false,
    }),
);

const clouds = [];
function makeCloud(x, y, z, width) {
  const sprite = new THREE.Sprite(
    cloudMaterials[Math.floor(Math.random() * cloudMaterials.length)],
  );
  sprite.position.set(x, y, z);
  sprite.scale.set(width, width * 0.42, 1);
  scene.add(sprite);
  clouds.push({ sprite, speed: 0.35 + Math.random() * 0.5 });
}

makeCloud(-90, 46, -150, 130);
makeCloud(70, 56, -180, 160);
makeCloud(-160, 50, -60, 110);
makeCloud(150, 48, -90, 120);
makeCloud(0, 66, -230, 200);
makeCloud(-60, 42, 120, 100);
makeCloud(120, 52, 110, 115);
makeCloud(-190, 58, 40, 140);
makeCloud(200, 62, -20, 150);

// ------------------------------------------------------------- tap ripples
const ripples = [];
const rippleGeo = new THREE.RingGeometry(0.965, 1, 72);
const droplets = [];
let rippleStrength = 1;
let splashStrength = 1;

// Soft round droplet sprite, so splashes are not square pixels.
const dropletTexture = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.55, "rgba(220,245,255,0.85)");
  grad.addColorStop(1, "rgba(220,245,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

let rippleSlot = 0;
function spawnRipple(point, t) {
  // A real wave in the water surface, not a flat ring mesh.
  waterUniforms.uRipples.value[rippleSlot].set(point.x, point.z, waterTime, rippleStrength);
  rippleSlot = (rippleSlot + 1) % 8;

  // 3D droplet spheres with gravity, stretched by their velocity.
  const count = Math.max(0, Math.round(64 * splashStrength));
  if (count === 0) return;
  const mesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.07, 10, 8),
    new THREE.MeshStandardMaterial({
      color: 0xe8f7ff,
      emissive: 0x9fd4e8,
      emissiveIntensity: 0.35,
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      opacity: 0.6,
    }),
    count,
  );
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const origin = new THREE.Vector3(point.x, waveHeight(point.x, point.z, t) + 0.15, point.z);
  const positions = [];
  const velocities = [];
  for (let i = 0; i < count; i++) {
    positions.push(origin.clone());
    const angle = Math.random() * Math.PI * 2;
    // Crown splash: most droplets fly outward in a ring, a few go straight up.
    const crown = Math.random() < 0.75;
    const spread = (crown ? 1.1 + Math.random() * 1.5 : Math.random() * 0.5) * splashStrength;
    velocities.push(new THREE.Vector3(
      Math.cos(angle) * spread,
      (crown ? 2.2 + Math.random() * 1.8 : 3.6 + Math.random() * 2.2) * splashStrength,
      Math.sin(angle) * spread,
    ));
  }
  scene.add(mesh);
  droplets.push({ mesh, positions, velocities, age: 0, originY: origin.y });
}

// ------------------------------------------------------------- islands
// Five islands, each with its own realistic silhouette: noise-shaped
// coastline, white sand beach at the waterline, grass above, rock on
// steep slopes, and animated foam where beach meets sea.
const islandUniforms = {
  uTime: { value: 0 },
  uIslandScale: { value: 1 },
  uIslandHeight: { value: 1 },
  uBeachWidth: { value: 1 },
  uFogColor: { value: DAY.fog.clone() },
  uFogNear: { value: 90 },
  uFogFar: { value: 320 },
};

function hash2(x, y) {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}
function valueNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return (
    hash2(ix, iy) * (1 - ux) * (1 - uy) +
    hash2(ix + 1, iy) * ux * (1 - uy) +
    hash2(ix, iy + 1) * (1 - ux) * uy +
    hash2(ix + 1, iy + 1) * ux * uy
  );
}
function fbm2(x, y) {
  let v = 0, amp = 0.5;
  for (let i = 0; i < 4; i++) {
    v += amp * valueNoise(x, y);
    x = x * 2.13 + 17.3; y = y * 2.13 + 9.1;
    amp *= 0.5;
  }
  return v;
}

let lakeMesh = null;
let terrainHeightAt = () => -2.2;
const lakeUniforms = {
  uTime: { value: 0 },
  uRipple: { value: 1 },
  uOpacity: { value: 0.9 },
  uSpeed: { value: 1 },
};
function makeIsland({ x, z, radius, height, seed }) {
  // One large solid island like a game map: lowland plains, highland
  // hills, a lake basin, and a river channel running to the sea.
  // Closed mesh: terrain grid + skirt walls + bottom cap.
  const seg = 190;
  const size = radius * 2.5;
  const positions = [];
  const indices = [];

  const gauss = (lx, lz, cx, cz, r) => {
    const dx = lx - cx, dz = lz - cz;
    return Math.exp(-(dx * dx + dz * dz) / (r * r));
  };
  // River path from the lake to the south-west coast.
  const riverPath = [
    [-18, -112], [-40, -64], [-30, -18], [-64, 30], [-100, 76], [-152, 116], [-216, 152],
  ];
  const riverDist = (lx, lz) => {
    let best = 1e9;
    for (let i = 0; i < riverPath.length - 1; i++) {
      const [ax, az] = riverPath[i];
      const [bx, bz] = riverPath[i + 1];
      const abx = bx - ax, abz = bz - az;
      const t = Math.max(0, Math.min(1, ((lx - ax) * abx + (lz - az) * abz) / (abx * abx + abz * abz)));
      const dx = lx - (ax + abx * t), dz = lz - (az + abz * t);
      best = Math.min(best, Math.hypot(dx, dz));
    }
    return best;
  };

  const heightAt = (lx, lz) => {
    const d = Math.hypot(lx, lz) / radius;
    const angle = Math.atan2(lz, lx);
    const coast =
      1 +
      0.22 * Math.sin(angle * 3 + seed) +
      0.14 * Math.sin(angle * 5 + seed * 2.7) +
      0.3 * (fbm2(Math.cos(angle) * 1.7 + seed * 10, Math.sin(angle) * 1.7) - 0.5);
    const t = d / coast;
    if (t >= 1.1) return 0;
    const shore = Math.pow(Math.max(0, 1 - Math.pow(t, 3)), 0.7);
    // Lowland plain base with gentle undulation.
    let h = 0.16 + 0.1 * fbm2(lx * 0.03 + seed, lz * 0.03);
    // Highlands: several hill masses.
    h += 0.85 * gauss(lx, lz, -152, -124, 100);
    h += 0.7 * gauss(lx, lz, 140, -88, 88);
    h += 0.95 * gauss(lx, lz, 88, 124, 104);
    h += 0.55 * gauss(lx, lz, -116, 140, 76);
    h += 0.4 * Math.pow(fbm2(lx * 0.025 + seed * 5, lz * 0.025), 2);
    h *= shore;
    // Lake basin carved into the north-center.
    h -= 0.34 * gauss(lx, lz, -18, -124, 50) * shore;
    // River channel carved from lake to coast.
    const rd = riverDist(lx, lz);
    h -= 0.16 * Math.exp(-(rd * rd) / 120) * shore;
    return Math.max(0, h);
  };

  for (let j = 0; j <= seg; j++) {
    for (let i = 0; i <= seg; i++) {
      const lx = (i / seg - 0.5) * size;
      const lz = (j / seg - 0.5) * size;
      positions.push(lx, heightAt(lx, lz), lz);
    }
  }
  const row = seg + 1;
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * row + i;
      const b = a + row;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // Skirt walls around the grid boundary, down below the seabed.
  const boundary = [];
  for (let i = 0; i <= seg; i++) boundary.push(i);
  for (let j = 1; j <= seg; j++) boundary.push(j * row + seg);
  for (let i = seg - 1; i >= 0; i--) boundary.push(seg * row + i);
  for (let j = seg - 1; j >= 1; j--) boundary.push(j * row);
  const skirtStart = positions.length / 3;
  for (const vi of boundary) {
    positions.push(positions[vi * 3], -0.35, positions[vi * 3 + 2]);
  }
  for (let i = 0; i < boundary.length; i++) {
    const a = boundary[i];
    const a2 = boundary[(i + 1) % boundary.length];
    const b = skirtStart + i;
    const b2 = skirtStart + ((i + 1) % boundary.length);
    indices.push(a, b, a2, b, b2, a2);
  }
  const capCenter = positions.length / 3;
  positions.push(0, -0.35, 0);
  for (let i = 0; i < boundary.length; i++) {
    indices.push(capCenter, skirtStart + ((i + 1) % boundary.length), skirtStart + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: islandUniforms,
    vertexShader: /* glsl */ `
      uniform float uIslandScale;
      uniform float uIslandHeight;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vH;
      void main() {
        vec3 pos = position;
        pos.xz *= uIslandScale;
        pos.y = pos.y < 0.0 ? pos.y : pos.y * ${height.toFixed(2)} * uIslandHeight;
        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorld = world.xyz;
        vH = world.y;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBeachWidth;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vH;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
                   mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0; float amp = 0.5;
        for (int i = 0; i < 4; i++) { v += amp * noise(p); p = p * 2.17 + vec2(13.7, 7.9); amp *= 0.5; }
        return v;
      }
      void main() {
        float detail = fbm(vWorld.xz * 0.55);
        float detail2 = fbm(vWorld.xz * 0.07);
        vec3 sand = mix(vec3(0.93, 0.84, 0.64), vec3(0.99, 0.94, 0.80), detail);
        vec3 grass = mix(vec3(0.15, 0.44, 0.18), vec3(0.38, 0.64, 0.25), detail2 * 0.7 + detail * 0.4);
        vec3 dry = mix(vec3(0.62, 0.58, 0.34), vec3(0.76, 0.70, 0.44), detail);
        vec3 rock = mix(vec3(0.36, 0.34, 0.32), vec3(0.54, 0.51, 0.46), detail);
        float beachTop = 0.45 * uBeachWidth;
        vec3 col = sand;
        col = mix(col, grass, smoothstep(beachTop, beachTop + 0.8, vH + (detail2 - 0.5) * 0.7));
        col = mix(col, dry, smoothstep(3.2, 5.2, vH) * 0.55);
        float slope = 1.0 - clamp(vNormalW.y, 0.0, 1.0);
        col = mix(col, rock, smoothstep(0.3, 0.55, slope) * smoothstep(0.6, 2.2, vH));
        col *= 1.0 - 0.16 * smoothstep(0.35, 0.02, abs(vH - 0.05));
        float foamBand = smoothstep(0.34, 0.05, abs(vH - 0.02 + sin(uTime * 1.3 + detail * 6.0) * 0.07));
        float foamTex = smoothstep(0.45, 0.75, fbm(vWorld.xz * 1.4 + uTime * 0.25));
        col = mix(col, vec3(1.0), foamBand * (0.35 + foamTex * 0.6));
        col = mix(vec3(0.42, 0.68, 0.64), col, smoothstep(-1.6, 0.05, vH));
        float diff = clamp(dot(normalize(vNormalW), normalize(vec3(-0.45, 0.8, 0.35))), 0.0, 1.0);
        col *= 0.7 + diff * 0.5;
        float dist = length(cameraPosition - vWorld);
        col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar * 1.6, dist));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, -1.9, z);
  scene.add(mesh);
  terrainHeightAt = (wx, wz) =>
    heightAt(wx - x, wz - z) * height * islandUniforms.uIslandHeight.value - 1.9;

  // Lake surface sitting in the basin.
  lakeMesh = new THREE.Mesh(
    new THREE.CircleGeometry(46, 72),
    new THREE.ShaderMaterial({
      transparent: true,
      uniforms: lakeUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uRipple;
        uniform float uSpeed;
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vUv = uv;
          vec3 pos = position;
          pos.z += sin(pos.x * 0.55 + uTime * uSpeed * 1.6) * 0.05 * uRipple
                 + sin(pos.y * 0.7 - uTime * uSpeed * 1.2) * 0.04 * uRipple;
          vec4 world = modelMatrix * vec4(pos, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uRipple;
        uniform float uOpacity;
        uniform float uSpeed;
        varying vec2 vUv;
        varying vec3 vWorld;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
                     mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
        }
        void main() {
          vec2 p = vWorld.xz;
          float n1 = noise(p * 0.35 + vec2(uTime * uSpeed * 0.22, 0.0));
          float n2 = noise(p * 0.9 - vec2(0.0, uTime * uSpeed * 0.3));
          float sparkle = smoothstep(0.72, 0.95, n1 * 0.6 + n2 * 0.55) * uRipple;
          vec3 deep = vec3(0.02, 0.45, 0.62);
          vec3 shallow = vec3(0.10, 0.66, 0.78);
          vec3 col = mix(deep, shallow, n1 * 0.7 + n2 * 0.3);
          col += vec3(0.9, 1.0, 1.0) * sparkle * 0.35;
          float edge = smoothstep(0.5, 0.465, length(vUv - 0.5));
          float foam = smoothstep(0.475, 0.5, length(vUv - 0.5) + sin(uTime * 1.4 + n2 * 7.0) * 0.006);
          col = mix(col, vec3(1.0), foam * 0.55);
          gl_FragColor = vec4(col, uOpacity * edge + foam * 0.1);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  lakeMesh.rotation.x = -Math.PI / 2;
  lakeMesh.position.set(x - 18, 0.62, z - 124);
  scene.add(lakeMesh);
  return mesh;
}

const islands = [
  makeIsland({ x: 0, z: -170, radius: 310, height: 15, seed: 1.7 }),
];

// ------------------------------------------------------------- bubbles
// Rising bubble particles that fill the underwater view.
let bubbleAmount = 1;
const BUBBLE_COUNT = 240;
const bubbleMesh = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.07, 10, 8),
  new THREE.MeshStandardMaterial({
    color: 0xdff4ff,
    emissive: 0x8fc8e0,
    emissiveIntensity: 0.25,
    roughness: 0.05,
    transparent: true,
    opacity: 0,
  }),
  BUBBLE_COUNT,
);
bubbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
const bubbleData = [];
for (let i = 0; i < BUBBLE_COUNT; i++) {
  bubbleData.push({
    x: (Math.random() - 0.5) * 90,
    y: -2.1 + Math.random() * 2.1,
    z: -4 + (Math.random() - 0.5) * 90,
    speed: 0.35 + Math.random() * 0.8,
    wobble: Math.random() * Math.PI * 2,
    size: 0.5 + Math.random() * 1.5,
  });
}
scene.add(bubbleMesh);

// ------------------------------------------------------------------ camera
// Free camera: full 360-degree orbit, from almost top-down to almost
// water level, zooming from close-up to a wide view of the whole sea.
const MIN_PHI = 0.06;
const MAX_PHI = 1.94;
const MIN_RADIUS = 5;
const MAX_RADIUS = 1050;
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
    if (event.shiftKey) {
      // Shift+drag pans across the world instead of orbiting.
      const k = orbit.radius * 0.0016 * panSpeed;
      const sinT = Math.sin(orbit.theta);
      const cosT = Math.cos(orbit.theta);
      orbit.target.x -= cosT * dx * k;
      orbit.target.z -= -sinT * dx * k;
      // Shift+drag up/down raises and lowers the POV itself, from the
      // ground up to the sky. The island does not move.
      povHeight = THREE.MathUtils.clamp(
        povHeight - dy * orbit.radius * 0.004 * panSpeed,
        0,
        300,
      );
      const povSlider = document.getElementById("s-povHeight");
      if (povSlider) {
        povSlider.value = String(Math.round(povHeight));
        document.getElementById("v-povHeight").textContent = `${Math.round(povHeight)} m`;
      }
      orbit.velTheta = 0;
      orbit.velPhi = 0;
    } else {
      orbit.velTheta = -dx * 0.00045;
      orbit.velPhi = -dy * 0.00035;
      orbit.theta -= dx * 0.0065;
      orbit.phi = THREE.MathUtils.clamp(orbit.phi - dy * 0.005, MIN_PHI, MAX_PHI);
    }
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDistance > 0) {
      orbit.radius = THREE.MathUtils.clamp(orbit.radius * (pinchDistance / dist), MIN_RADIUS, MAX_RADIUS);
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
    const delta = THREE.MathUtils.clamp(event.deltaY, -120, 120);
    orbit.radius = THREE.MathUtils.clamp(
      orbit.radius * Math.exp(delta * 0.0016),
      MIN_RADIUS,
      MAX_RADIUS,
    );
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

function applyPalette(mix) {
  const lerpColor = (a, b) => a.clone().lerp(b, mix);
  waterUniforms.uDeep.value = lerpColor(DAY.deep, SUNSET.deep);
  waterUniforms.uShallow.value = lerpColor(DAY.shallow, SUNSET.shallow);
  waterUniforms.uFoam.value = lerpColor(DAY.foam, SUNSET.foam);
  waterUniforms.uSky.value = lerpColor(DAY.skyTop, SUNSET.skyTop).lerp(lerpColor(DAY.skyHorizon, SUNSET.skyHorizon), 0.35);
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
  for (const m of cloudMaterials) m.color.copy(lerpColor(new THREE.Color(0xffffff), new THREE.Color(0xffc4a3)));
  seabedUniforms.uFogColor.value = lerpColor(DAY.fog, SUNSET.fog);
}


// ------------------------------------------------------------- character
// Dario: red cap with white D emblem, white mustache, red shirt, blue
// overalls, white gloves, brown boots. Procedural human animation:
// idle breathing, walk/run limb swing with knee lift and arm counter-
// swing, jump tuck with arms up. Terrain collision keeps him grounded.
let walkSpeedMul = 1;
let runSpeedMul = 1;
let jumpPowerMul = 1;
let charSizeMul = 1;
let camDist = 11;
let showCollision = false;
let collisionHelper = null;
let collisionMeshes = [];
let secondaryMul = 1;
let limbSwingMul = 1;
let buoyancyMul = 1;
let swimSpeedMul = 1;
let swimSplashMul = 1;
let swimRippleTimer = 0;
let outlineMul = 1;
let outlineMeshes = [];
let blobShadow = null;
let shadowOpacity = 0.55;
let squashMul = 1;
let landSquash = 0;
const player = {
  group: null,
  parts: {},
  pos: new THREE.Vector3(0, 0, 30),
  velY: 0,
  grounded: true,
  heading: Math.PI,
  animTime: 0,
  speedBlend: 0,
};

function buildDario() {
  const g = new THREE.Group();
  const mat = (color, rough = 0.6) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough });
  const skin = mat(0xffc79a, 0.5);
  const fabricCanvas = document.createElement("canvas");
  fabricCanvas.width = fabricCanvas.height = 128;
  const fctx = fabricCanvas.getContext("2d");
  fctx.fillStyle = "#e0231f";
  fctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 2) {
    fctx.fillStyle = i % 4 === 0 ? "rgba(255,255,255,0.06)" : "rgba(90,0,0,0.08)";
    fctx.fillRect(i, 0, 1, 128);
    fctx.fillRect(0, i, 128, 1);
  }
  const fabricTex = new THREE.CanvasTexture(fabricCanvas);
  fabricTex.wrapS = fabricTex.wrapT = THREE.RepeatWrapping;
  fabricTex.repeat.set(3, 3);
  const red = new THREE.MeshStandardMaterial({ map: fabricTex, roughness: 0.75 });
  const white = mat(0xffffff, 0.45);
  const brown = mat(0x5d3317, 0.65);
  const gold = mat(0xd9a441, 0.35);

  // Denim texture painted on canvas: blue weave with stitching lines.
  const denimCanvas = document.createElement("canvas");
  denimCanvas.width = denimCanvas.height = 256;
  const dctx = denimCanvas.getContext("2d");
  dctx.fillStyle = "#17409e";
  dctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 3) {
    dctx.fillStyle = i % 6 === 0 ? "rgba(255,255,255,0.04)" : "rgba(0,0,60,0.06)";
    dctx.fillRect(i, 0, 1, 256);
    dctx.fillRect(0, i, 256, 1);
  }
  dctx.strokeStyle = "rgba(255,170,60,0.9)";
  dctx.lineWidth = 6;
  dctx.setLineDash([16, 10]);
  for (const x of [32, 128, 224]) {
    dctx.beginPath(); dctx.moveTo(x, 0); dctx.lineTo(x, 256); dctx.stroke();
  }
  for (const y of [64, 192]) {
    dctx.beginPath(); dctx.moveTo(0, y); dctx.lineTo(256, y); dctx.stroke();
  }
  dctx.setLineDash([]);
  const denimTex = new THREE.CanvasTexture(denimCanvas);
  denimTex.wrapS = denimTex.wrapT = THREE.RepeatWrapping;
  denimTex.repeat.set(1, 1);
  const denim = new THREE.MeshStandardMaterial({ map: denimTex, roughness: 0.8 });

  collisionMeshes = [];
  const addCollision = (parent, geo, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0x00ff88, wireframe: true, transparent: true, opacity: 0.5 }),
    );
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.visible = showCollision;
    parent.add(m);
    collisionMeshes.push(m);
    return m;
  };

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  g.add(hips);

  // Chubby torso: red t-shirt under denim overalls with bib pocket.
  const bellyProfile = [
    [0.02, -0.42], [0.26, -0.4], [0.36, -0.28], [0.4, -0.05],
    [0.38, 0.18], [0.33, 0.36], [0.23, 0.46], [0.02, 0.5],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const belly = new THREE.Mesh(new THREE.LatheGeometry(bellyProfile, 36), denim);
  belly.position.y = 0.22;
  belly.scale.set(1.05, 1.0, 0.9);
  hips.add(belly);
  addCollision(hips, new THREE.SphereGeometry(0.47, 14, 10), 0, 0.35, 0, 1.05, 1.15, 0.92);
  const shirt = new THREE.Mesh(new THREE.SphereGeometry(0.4, 28, 22), red);
  shirt.position.y = 0.58;
  shirt.scale.set(1.12, 0.82, 0.86);
  hips.add(shirt);
  const bib = new THREE.Mesh(new THREE.SphereGeometry(0.45, 28, 20), denim);
  bib.position.set(0, 0.38, 0.06);
  bib.scale.set(0.62, 0.62, 0.82);
  
  hips.add(bib);
  for (const sx of [-0.2, 0.2]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.34, 0.05), mat(0x17409e, 0.8));
    strap.position.set(sx, 0.74, 0.28);
    strap.rotation.x = -0.1;
    hips.add(strap);
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 18), gold);
    btn.rotation.x = Math.PI / 2;
    btn.position.set(sx, 0.6, 0.34);
    hips.add(btn);
  }

  // Head: big, round, blue eyes, white brows and side hair, handlebar
  // mustache, red cap with D emblem.
  const head = new THREE.Group();
  head.position.y = 1.1;
  head.scale.setScalar(1.14);
  hips.add(head);
  const headProfile = [
    [0.02, -0.38], [0.2, -0.36], [0.33, -0.26], [0.4, -0.08],
    [0.41, 0.08], [0.38, 0.24], [0.3, 0.36], [0.16, 0.43], [0.02, 0.45],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const skull = new THREE.Mesh(new THREE.LatheGeometry(headProfile, 40), skin);
  skull.scale.set(1.02, 0.95, 0.95);
  head.add(skull);
  addCollision(head, new THREE.SphereGeometry(0.43, 16, 12), 0, 0.02, 0, 1.02, 1.0, 0.98);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 18), skin);
  nose.position.set(0, -0.03, 0.39);
  nose.scale.set(1.15, 0.95, 0.9);
  head.add(nose);
  for (const sx of [-0.14, 0.14]) {
    const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 14), white);
    eyeWhite.position.set(sx, 0.06, 0.34);
    eyeWhite.scale.set(0.85, 1.15, 0.6);
    head.add(eyeWhite);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), mat(0x1a6fd4, 0.25));
    iris.position.set(sx, 0.07, 0.41);
    head.add(iris);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), mat(0x101418, 0.25));
    pupil.position.set(sx, 0.07, 0.46);
    head.add(pupil);
    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.07, 4, 10), white);
    brow.position.set(sx, 0.22, 0.35);
    brow.rotation.z = Math.PI / 2 + (sx < 0 ? -0.25 : 0.25);
    head.add(brow);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), skin);
    ear.position.set(sx * 2.6, -0.02, 0);
    ear.scale.set(0.55, 1, 0.8);
    head.add(ear);
    const sideHair = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), white);
    sideHair.position.set(sx * 2.45, 0.12, -0.08);
    sideHair.scale.set(0.6, 1.1, 1);
    head.add(sideHair);
    // Handlebar mustache halves sweeping out and up.
    const mo = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.08, 12, 20, Math.PI * 0.85), white);
    mo.position.set(sx * 0.85, -0.12, 0.36);
    mo.rotation.z = sx < 0 ? Math.PI * 1.05 : -Math.PI * 0.9;
    mo.scale.set(1.15, 0.75, 0.8);
    head.add(mo);
  }
  const capTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.5),
    red,
  );
  capTop.position.y = 0.13;
  capTop.scale.set(1, 0.92, 1);
  head.add(capTop);
  const brim = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 12), red);
  brim.position.set(0, 0.18, 0.34);
  brim.scale.set(0.95, 0.22, 1.0);
  brim.rotation.x = 0.18;
  head.add(brim);
  const emblemCanvas = document.createElement("canvas");
  emblemCanvas.width = emblemCanvas.height = 128;
  const ectx = emblemCanvas.getContext("2d");
  ectx.fillStyle = "#ffffff";
  ectx.beginPath();
  ectx.arc(64, 64, 60, 0, Math.PI * 2);
  ectx.fill();
  ectx.fillStyle = "#e0231f";
  ectx.font = "900 84px Arial";
  ectx.textAlign = "center";
  ectx.textBaseline = "middle";
  ectx.fillText("D", 64, 70);
  const emblem = new THREE.Mesh(
    new THREE.CircleGeometry(0.15, 28),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(emblemCanvas), transparent: true }),
  );
  emblem.position.set(0, 0.34, 0.36);
  emblem.rotation.x = -0.32;
  head.add(emblem);

  // Arms: red short sleeves, skin forearms, white gloves with cuffs.
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.58 * side, 0.68, 0.06);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.175, 0.14, 8, 16), red);
    sleeve.position.y = -0.14;
    shoulder.add(sleeve);
    addCollision(shoulder, new THREE.CapsuleGeometry(0.17, 0.2, 4, 10), 0, -0.16, 0);
    const elbow = new THREE.Group();
    elbow.position.y = -0.34;
    shoulder.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.24, 6, 12), skin);
    fore.position.y = -0.17;
    elbow.add(fore);
    addCollision(elbow, new THREE.CapsuleGeometry(0.14, 0.34, 4, 10), 0, -0.3, 0);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.12, 16), white);
    cuff.position.y = -0.36;
    elbow.add(cuff);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 16), white);
    glove.position.y = -0.5;
    glove.scale.set(0.95, 1.2, 1.05);
    elbow.add(glove);
    hips.add(shoulder);
    return { shoulder, elbow };
  };
  // Legs: denim overalls, rounded brown boots.
  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(0.19 * side, -0.02, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.22, 8, 16), denim);
    thigh.position.y = -0.22;
    hip.add(thigh);
    addCollision(hip, new THREE.CapsuleGeometry(0.21, 0.26, 4, 10), 0, -0.22, 0);
    const knee = new THREE.Group();
    knee.position.y = -0.46;
    hip.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.22, 8, 14), denim);
    shin.position.y = -0.17;
    knee.add(shin);
    addCollision(knee, new THREE.CapsuleGeometry(0.17, 0.24, 4, 10), 0, -0.17, 0);
    const boot = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 16), brown);
    boot.position.set(0, -0.42, 0.09);
    boot.scale.set(0.95, 0.6, 1.7);
    knee.add(boot);
    addCollision(knee, new THREE.BoxGeometry(0.3, 0.2, 0.58), 0, -0.42, 0.09);
    hips.add(hip);
    return { hip, knee };
  };
  player.parts = {
    hips,
    head,
    mustaches: head.children.filter((c) => c.geometry && c.geometry.type === "TorusGeometry"),
    cap: capTop,
    armL: makeArm(-1),
    armR: makeArm(1),
    legL: makeLeg(-1),
    legR: makeLeg(1),
  };
  g.scale.setScalar(1.6 * charSizeMul);
  return g;
}

function setupBlenderLimbs(model) {
  // The Blender GLB is a static, flat mesh list (no armature). Re-parent the
  // limb meshes under pivot groups at the real joints so walk/run/jump can
  // swing arms and legs without detaching gloves or boots. attach() keeps
  // every mesh exactly where Blender placed it.
  model.updateMatrixWorld(true);
  const mkPivot = (parent, x, y, z) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    parent.add(pivot);
    return pivot;
  };
  const limbs = {
    armL: {}, armR: {}, legL: {}, legR: {},
  };
  for (const [key, sign] of [["armL", -1], ["armR", 1]]) {
    limbs[key].shoulder = mkPivot(model, sign * 0.42, 1.08, 0.01);
    limbs[key].elbow = mkPivot(limbs[key].shoulder, sign * 0.09, -0.28, 0.055);
  }
  for (const [key, sign] of [["legL", -1], ["legR", 1]]) {
    limbs[key].hip = mkPivot(model, sign * 0.165, 0.5, 0);
    limbs[key].knee = mkPivot(limbs[key].hip, sign * 0.005, -0.23, 0);
  }
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse((node) => { if (node.isMesh) meshes.push(node); });
  for (const node of meshes) {
    const name = (node.name || "").toLowerCase();
    node.geometry.computeBoundingBox();
    const center = node.geometry.boundingBox.getCenter(new THREE.Vector3());
    node.updateMatrix();
    center.applyMatrix4(node.matrix);
    const side = center.x < 0 ? "L" : "R";
    let pivot = null;
    if (name.startsWith("sleeve")) pivot = limbs["arm" + side].shoulder;
    else if (/^(forearm|cuff|glove|thumb)/.test(name)) pivot = limbs["arm" + side].elbow;
    else if (name.startsWith("thigh")) pivot = limbs["leg" + side].hip;
    else if (/^(shin|boot)/.test(name)) pivot = limbs["leg" + side].knee;
    if (pivot) pivot.attach(node);
  }
  return limbs;
}

function spawnDario() {
  const btn = document.getElementById("spawnDario");
  if (player.group) {
    // Unspawn (off).
    scene.remove(player.group);
    player.group = null;
    player.model = null;
    player.limbs = null;
    if (collisionHelper) { scene.remove(collisionHelper); collisionHelper = null; }
    if (blobShadow) { scene.remove(blobShadow); blobShadow = null; }
    if (btn) btn.textContent = "🧢 Dario Character";
    return;
  }
  buildDario(); // rig parts for animation state; visual is the Blender model
  player.group = new THREE.Group();
  scene.add(player.group);
  new GLTFLoader().load("assets/models/dario.glb?v=71", (gltf) => {
    const model = gltf.scene;
    model.scale.setScalar(1.9);
    // The GLB's front (nose, bib, boot toes) is +Z, same as the group
    // heading direction (sin/cos). Do NOT rotate Y by PI: that made
    // Dario face the spawn camera but walk backwards (v70 bug, caught
    // 2026-12-30 afternoon audit) and flipped his forward lean.
    model.rotation.y = 0;
    player.group.add(model);
    player.model = model;
    player.limbs = setupBlenderLimbs(model);
    // Cartoon outline: inverted hull around every character mesh.
    outlineMeshes = [];
    const outlineMat = new THREE.MeshBasicMaterial({ color: 0x1a1426, side: THREE.BackSide });
    const meshes = [];
    model.traverse((node) => { if (node.isMesh) meshes.push(node); });
    for (const mesh of meshes) {
      const hull = new THREE.Mesh(mesh.geometry, outlineMat);
      hull.scale.setScalar(1 + 0.035 * outlineMul);
      hull.visible = outlineMul > 0;
      mesh.add(hull);
      outlineMeshes.push(hull);
    }
  }, undefined, () => {
    const fallback = buildDario();
    player.group.add(fallback);
  });
  collisionHelper = new THREE.Group();
  const groundRing = new THREE.Mesh(
    new THREE.RingGeometry(0.7, 0.85, 32),
    new THREE.MeshBasicMaterial({ color: 0x00ff88, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
  );
  groundRing.rotation.x = -Math.PI / 2;
  groundRing.position.y = 0.03;
  collisionHelper.add(groundRing);
  collisionHelper.visible = showCollision;
  scene.add(collisionHelper);
  const shadowCanvas = document.createElement("canvas");
  shadowCanvas.width = shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext("2d");
  const grad = sctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, "rgba(10,30,20,0.85)");
  grad.addColorStop(1, "rgba(10,30,20,0)");
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  blobShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, opacity: shadowOpacity, depthWrite: false }),
  );
  blobShadow.rotation.x = -Math.PI / 2;
  scene.add(blobShadow);
  if (btn) btn.textContent = "🚫 Unspawn Dario";
  // Spawn on the south lowland of the island.
  player.pos.set(6, 0, -30);
  player.pos.y = Math.max(terrainHeightAt(player.pos.x, player.pos.z), 0.2);
  player.velY = 0;
  player.heading = Math.PI;
  orbit.target.set(player.pos.x, player.pos.y + 2.2, player.pos.z);
  orbit.radius = camDist;
  orbit.phi = 1.18;
  // Camera in FRONT of Dario at spawn so Jack sees his face right away;
  // pressing W turns him around and he walks away from the camera.
  orbit.theta = player.heading;
  povHeight = 0;
  const povSlider = document.getElementById("s-povHeight");
  if (povSlider) {
    povSlider.value = "0";
    document.getElementById("v-povHeight").textContent = "0 m";
  }
}

function updatePlayer(dt) {
  if (!player.group) return;
  const fwd = (keysDown.has("w") ? 1 : 0) - (keysDown.has("s") ? 1 : 0);
  const strafe = (keysDown.has("d") ? 1 : 0) - (keysDown.has("a") ? 1 : 0);
  const running = keysDown.has("shift");
  const moving = fwd !== 0 || strafe !== 0;
  const terrainHere = terrainHeightAt(player.pos.x, player.pos.z);
  const swimming = terrainHere < -0.7 && player.pos.y < 0.4;
  player.swimming = swimming;
  const speed = swimming
    ? (running ? 8.5 : 5) * swimSpeedMul
    : (running ? 13 * runSpeedMul : 6.5 * walkSpeedMul);
  if (moving) {
    const moveAngle = Math.atan2(strafe, fwd) + orbit.theta + Math.PI;
    let diff = moveAngle - player.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    player.heading += diff * Math.min(1, dt * 10);
    player.pos.x += Math.sin(player.heading) * speed * dt;
    player.pos.z += Math.cos(player.heading) * speed * dt;
  }
  // Jump and gravity.
  if (keysDown.has(" ") && player.grounded) {
    player.velY = 8.5 * jumpPowerMul;
    player.grounded = false;
  }
  if (swimming) {
    // Buoyancy: body floats chest-deep, head above water, gentle bobbing.
    const floatY = -1.55 * buoyancyMul + Math.sin(clockTime * 2.2) * 0.08;
    player.velY += (floatY - player.pos.y) * 6 * dt;
    player.velY *= Math.max(0, 1 - 4 * dt);
    player.grounded = false;
    swimRippleTimer -= dt;
    if (moving && swimRippleTimer <= 0 && swimSplashMul > 0) {
      spawnRipple(player.pos, waterTime);
      swimRippleTimer = 0.45 / swimSplashMul;
    }
  } else {
    player.velY -= 24 * dt;
  }
  player.pos.y += player.velY * dt;
  // Terrain collision: never sink into the island.
  const ground = swimming ? -3 : Math.max(terrainHeightAt(player.pos.x, player.pos.z), -0.35);
  if (player.pos.y <= ground) {
    if (!player.grounded && player.velY < -3) landSquash = 1;
    player.pos.y = ground;
    player.velY = 0;
    player.grounded = true;
  }
  player.group.position.set(player.pos.x, player.pos.y + 0.13 * charSizeMul, player.pos.z);
  player.group.rotation.y = player.heading;
  landSquash = Math.max(0, landSquash - dt * 5);
  const stretch = player.grounded ? 0 : THREE.MathUtils.clamp(player.velY * 0.012, -0.08, 0.14);
  const sy = 1 - landSquash * 0.16 * squashMul + stretch * squashMul;
  const sxz = 1 + landSquash * 0.12 * squashMul - stretch * 0.5 * squashMul;
  player.group.scale.set(1.6 * charSizeMul * sxz, 1.6 * charSizeMul * sy, 1.6 * charSizeMul * sxz);
  if (collisionHelper) collisionHelper.position.copy(player.pos);
  if (blobShadow) {
    const groundY = Math.max(terrainHeightAt(player.pos.x, player.pos.z), -0.3);
    blobShadow.position.set(player.pos.x, groundY + 0.04, player.pos.z);
    const airH = Math.max(0, player.pos.y - groundY);
    const shrink = Math.max(0.45, 1 - airH * 0.06);
    blobShadow.scale.setScalar(shrink * charSizeMul);
    blobShadow.material.opacity = shadowOpacity * shrink;
  }

  // Animation: idle / walk / run / jump, blended by speed.
  const targetBlend = moving ? (running ? 2 : 1) : 0;
  player.speedBlend += (targetBlend - player.speedBlend) * Math.min(1, dt * 8);
  const b = player.speedBlend;
  player.animTime += dt * (2 + b * 5.2);
  const t = player.animTime;
  const P = player.parts;
  const swing = Math.sin(t) * 0.75 * Math.min(b, 1.6);
  const swing2 = Math.sin(t + Math.PI) * 0.75 * Math.min(b, 1.6);
  if (!player.grounded) {
    // Jump pose: knees tucked, arms thrown up.
    P.legL.hip.rotation.x = -0.7;
    P.legR.hip.rotation.x = 0.35;
    P.legL.knee.rotation.x = 1.15;
    P.legR.knee.rotation.x = 0.55;
    P.armL.shoulder.rotation.x = -2.7;
    P.armR.shoulder.rotation.x = -2.7;
    P.armL.shoulder.rotation.z = 0.5;
    P.armR.shoulder.rotation.z = -0.5;
    P.armL.elbow.rotation.x = -0.3;
    P.armR.elbow.rotation.x = -0.3;
    P.hips.position.y = 0.92;
    P.hips.rotation.x = 0.12;
  } else {
    P.legL.hip.rotation.x = swing;
    P.legR.hip.rotation.x = swing2;
    P.legL.knee.rotation.x = Math.max(0, -Math.cos(t)) * 0.95 * Math.min(b, 1.6);
    P.legR.knee.rotation.x = Math.max(0, Math.cos(t)) * 0.95 * Math.min(b, 1.6);
    P.armL.shoulder.rotation.x = swing2 * 0.85;
    P.armR.shoulder.rotation.x = swing * 0.85;
    P.armL.shoulder.rotation.z = 0.34 + Math.sin(clockTime * 1.6) * 0.03;
    P.armR.shoulder.rotation.z = -0.34 - Math.sin(clockTime * 1.6) * 0.03;
    P.armL.elbow.rotation.x = -0.55 - Math.max(0, swing) * 0.4;
    P.armR.elbow.rotation.x = -0.55 - Math.max(0, swing2) * 0.4;
    // Arm-vs-body collision: forearms are pushed outward so they can
    // never sink into the belly, in idle, walk and run alike.
    P.armL.elbow.rotation.z = 0.22;
    P.armR.elbow.rotation.z = -0.22;
    // Bob and lean: more with speed; idle is gentle breathing.
    P.hips.position.y = 0.92 + Math.abs(Math.cos(t)) * 0.07 * b + Math.sin(clockTime * 1.8) * 0.012;
    P.hips.rotation.x = 0.06 * b;
    P.hips.rotation.z = Math.sin(t) * 0.05 * Math.min(b, 1);
  }
  if (player.limbs) {
    const L = player.limbs;
    if (player.swimming) {
      // Freestyle stroke: arms windmill, legs flutter-kick.
      const st = clockTime * (moving ? 6 : 2.5);
      L.armL.shoulder.rotation.x = Math.sin(st) * 2.6;
      L.armR.shoulder.rotation.x = Math.sin(st + Math.PI) * 2.6;
      L.armL.shoulder.rotation.z = -0.25; L.armR.shoulder.rotation.z = 0.25;
      L.armL.elbow.rotation.x = -0.5 + Math.cos(st) * 0.4;
      L.armR.elbow.rotation.x = -0.5 - Math.cos(st) * 0.4;
      L.legL.hip.rotation.x = Math.sin(st * 2) * 0.55;
      L.legR.hip.rotation.x = Math.sin(st * 2 + Math.PI) * 0.55;
      L.legL.knee.rotation.x = 0.35 + Math.cos(st * 2) * 0.3;
      L.legR.knee.rotation.x = 0.35 - Math.cos(st * 2) * 0.3;
    } else if (!player.grounded) {
      L.legL.hip.rotation.x = -0.7; L.legR.hip.rotation.x = 0.35;
      L.legL.knee.rotation.x = 1.15; L.legR.knee.rotation.x = 0.55;
      L.armL.shoulder.rotation.set(-2.7, 0, 0.5);
      L.armR.shoulder.rotation.set(-2.7, 0, -0.5);
      L.armL.elbow.rotation.x = -0.3; L.armR.elbow.rotation.x = -0.3;
    } else {
      const ls = swing * limbSwingMul, ls2 = swing2 * limbSwingMul;
      L.legL.hip.rotation.x = ls; L.legR.hip.rotation.x = ls2;
      L.legL.knee.rotation.x = Math.max(0, -Math.cos(t)) * 0.95 * Math.min(b, 1.6);
      L.legR.knee.rotation.x = Math.max(0, Math.cos(t)) * 0.95 * Math.min(b, 1.6);
      L.armL.shoulder.rotation.x = ls2 * 0.85;
      L.armR.shoulder.rotation.x = ls * 0.85;
      // Outward = away from the belly. armL sits at -X, so its Z sign is
      // negative (a hanging arm rotated +Z moves toward +X, i.e. inward
      // for the -X arm). Signs flipped in the 2026-12-30 afternoon audit
      // so gloves can never sink into the belly.
      L.armL.shoulder.rotation.z = -0.05 - Math.sin(clockTime * 1.6) * 0.03;
      L.armR.shoulder.rotation.z = 0.05 + Math.sin(clockTime * 1.6) * 0.03;
      L.armL.elbow.rotation.x = -0.35 - Math.max(0, swing) * 0.4;
      L.armR.elbow.rotation.x = -0.35 - Math.max(0, swing2) * 0.4;
      L.armL.elbow.rotation.z = -0.08; L.armR.elbow.rotation.z = 0.08;
    }
  }
  P.head.rotation.y = Math.sin(clockTime * 0.5) * 0.08 * (1 - Math.min(b, 1));
  if (player.model) {
    player.model.position.y = Math.abs(Math.cos(t)) * 0.09 * b + Math.sin(clockTime * 1.8) * 0.015;
    player.model.rotation.x = player.swimming ? (moving ? 0.55 : 0.18) : 0.07 * b;
    player.model.rotation.z = Math.sin(t) * 0.05 * Math.min(b, 1);
  }
  // Secondary motion: mustache and cap lag behind body movement (spring).
  const bounce = Math.sin(t * 2) * 0.06 * b * secondaryMul
    + THREE.MathUtils.clamp(-player.velY * 0.02, -0.15, 0.2) * secondaryMul;
  if (P.mustaches) for (const mo of P.mustaches) mo.rotation.x = bounce;
  if (P.cap) P.cap.rotation.x = bounce * 0.5;
  // Camera follows the character.
  orbit.target.x += (player.pos.x - orbit.target.x) * Math.min(1, dt * 8);
  orbit.target.z += (player.pos.z - orbit.target.z) * Math.min(1, dt * 8);
}

// ---------------------------------------------------------- settings panel
let waveSpeed = 1;
const panel = document.getElementById("panel");
const panelToggle = document.getElementById("panelToggle");
function setPanel(open) {
  panel.classList.toggle("hidden", !open);
  panelToggle.setAttribute("aria-expanded", String(open));
}
const keysDown = new Set();
window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key === "h") setPanel(panel.classList.contains("hidden"));
  if (key === "r") {
    orbit.theta = 0.35;
    orbit.phi = 1.08;
    orbit.radius = 46;
    orbit.target.x = 0;
    orbit.target.z = -4;
    povHeight = 0;
  }
  keysDown.add(key);
});
window.addEventListener("keyup", (event) => keysDown.delete(event.key.toLowerCase()));
panelToggle.addEventListener("click", () =>
  setPanel(panel.classList.contains("hidden")),
);
document.getElementById("panelClose").addEventListener("click", () => setPanel(false));

function bindSlider(id, format, apply) {
  const input = document.getElementById(`s-${id}`);
  const label = document.getElementById(`v-${id}`);
  const update = () => {
    const value = parseFloat(input.value);
    label.textContent = format(value);
    apply(value);
  };
  input.addEventListener("input", update);
  update();
}
const times = (v) => `${v.toFixed(2)}×`;
bindSlider("refraction", times, (v) => { waterUniforms.uRefraction.value = v; });
bindSlider("clarity", (v) => `${Math.round(v)}%`, (v) => {
  waterUniforms.uAbsorption.value = 0.16 * (1 - v / 100) + 0.008;
});
bindSlider("waveHeight", times, (v) => { waterUniforms.uWaveHeight.value = v; });
bindSlider("waveSpeed", times, (v) => { waveSpeed = v; });
bindSlider("caustics", times, (v) => {
  waterUniforms.uCaustics.value = v;
  seabedUniforms.uCaustics.value = v;
});
bindSlider("causticBlur", (v) => `${Math.round(v)}%`, (v) => {
  seabedUniforms.uCausticBlur.value = v / 100;
});
bindSlider("foam", times, (v) => { waterUniforms.uFoamAmount.value = v; });
bindSlider("ripple", times, (v) => { rippleStrength = v; });
bindSlider("splash", times, (v) => { splashStrength = v; });
bindSlider("bubbles", times, (v) => { bubbleAmount = v; });
bindSlider("islandSize", times, (v) => { islandUniforms.uIslandScale.value = v; });
bindSlider("islandHeight", times, (v) => { islandUniforms.uIslandHeight.value = v; });
bindSlider("beach", times, (v) => { islandUniforms.uBeachWidth.value = v; });
let camSpeed = 1;
let panSpeed = 1;
let povHeight = 0;
bindSlider("camSpeed", times, (v) => { camSpeed = v; });
bindSlider("panSpeed", times, (v) => { panSpeed = v; });
bindSlider("povHeight", (v) => `${Math.round(v)} m`, (v) => { povHeight = v; });
bindSlider("lakeRipple", times, (v) => { lakeUniforms.uRipple.value = v; });
bindSlider("lakeClarity", (v) => `${Math.round(v)}%`, (v) => { lakeUniforms.uOpacity.value = v / 100; });
bindSlider("lakeSpeed", times, (v) => { lakeUniforms.uSpeed.value = v; });
bindSlider("walkSpeed", times, (v) => { walkSpeedMul = v; });
bindSlider("runSpeed", times, (v) => { runSpeedMul = v; });
bindSlider("jumpPower", times, (v) => { jumpPowerMul = v; });
bindSlider("charSize", times, (v) => {
  charSizeMul = v;
  if (player.group) player.group.scale.setScalar(1.6 * v);
});
bindSlider("camDist", (v) => `${Math.round(v)} m`, (v) => {
  camDist = v;
  if (player.group) orbit.radius = v;
});
document.getElementById("spawnDario").addEventListener("click", spawnDario);
bindSlider("limbSwing", times, (v) => { limbSwingMul = v; });
bindSlider("buoyancy", times, (v) => { buoyancyMul = v; });
bindSlider("swimSpeed", times, (v) => { swimSpeedMul = v; });
bindSlider("swimSplash", times, (v) => { swimSplashMul = v; });
bindSlider("outline", times, (v) => {
  outlineMul = v;
  for (const hull of outlineMeshes) {
    hull.scale.setScalar(1 + 0.035 * v);
    hull.visible = v > 0;
  }
});
const applyGrade = () => {
  const sat = document.getElementById("s-saturation").value;
  const con = document.getElementById("s-contrast").value;
  canvas.style.filter = `saturate(${sat}%) contrast(${con}%)`;
};
bindSlider("saturation", (v) => `${Math.round(v)}%`, applyGrade);
bindSlider("contrast", (v) => `${Math.round(v)}%`, applyGrade);
bindSlider("secondary", times, (v) => { secondaryMul = v; });
bindSlider("shadow", (v) => `${Math.round(v)}%`, (v) => { shadowOpacity = v / 100; });
bindSlider("squash", times, (v) => { squashMul = v; });
document.getElementById("s-showCollision").addEventListener("change", (e) => {
  showCollision = e.target.checked;
  if (collisionHelper) collisionHelper.visible = showCollision;
  for (const m of collisionMeshes) m.visible = showCollision;
});
bindSlider("lake", times, (v) => {
  if (lakeMesh) {
    lakeMesh.position.y = 0.62 * v;
    lakeMesh.scale.setScalar(0.7 + v * 0.3);
    lakeMesh.visible = v > 0.02;
  }
});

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
let waterTime = 0;
let frames = 0;
let fpsTimer = 0;
let firstFrame = true;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  clockTime += dt;
  const t = clockTime;

  waterTime += dt * waveSpeed;
  waterUniforms.uTime.value = waterTime;
  seabedUniforms.uTime.value = waterTime;

  // Palette transition.
  if (Math.abs(sunsetMix - sunsetTarget) > 0.001) {
    sunsetMix += (sunsetTarget - sunsetMix) * Math.min(1, dt * 2.2);
    applyPalette(sunsetMix);
  }

  // Camera inertia and gentle idle drift.
  if (pointers.size === 0) {
    orbit.theta += orbit.velTheta * 60 * dt;
    orbit.phi = THREE.MathUtils.clamp(orbit.phi + orbit.velPhi * 60 * dt, MIN_PHI, MAX_PHI);
    orbit.velTheta *= Math.pow(0.04, dt);
    orbit.velPhi *= Math.pow(0.04, dt);
    if (t - orbit.lastInteract > 5) {
      orbit.theta += dt * 0.018;
    }
  }
  // Zooming in lowers the focus into the water, so a close zoom plus a
  // downward drag takes the camera under the surface to check clarity.
  const focusK = THREE.MathUtils.clamp((34 - orbit.radius) / 26, 0, 1);
  // Zooming in close pierces the surface by itself: the camera slips
  // underwater and aims at the seabed. Zooming back out resurfaces.
  const zoomDiveK = THREE.MathUtils.clamp((16 - orbit.radius) / 8, 0, 1);
  const diveK = Math.max(
    THREE.MathUtils.clamp((orbit.phi - 1.5) / 0.35, 0, 1),
    zoomDiveK,
  );
  orbit.target.y = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(2.2, -1.1, focusK),
    -1.85,
    diveK,
  );
  const sinPhi = Math.sin(orbit.phi);
  camera.position.set(
    orbit.target.x + orbit.radius * sinPhi * Math.sin(orbit.theta),
    Math.max(orbit.target.y + orbit.radius * Math.cos(orbit.phi), -1.7),
    orbit.target.z + orbit.radius * sinPhi * Math.cos(orbit.theta),
  );
  if (!player.group) camera.position.y = THREE.MathUtils.lerp(camera.position.y, -0.95, zoomDiveK);
  camera.position.y += povHeight;
  const lookTarget = orbit.target.clone();
  lookTarget.y += povHeight;
  camera.lookAt(lookTarget);

  // Underwater atmosphere: blue fog closes in, sky turns deep.
  const underwaterK = THREE.MathUtils.clamp((0.4 - camera.position.y) / 1.6, 0, 1);
  skyUniforms.uUnderwater.value = underwaterK;
  const fogNear = THREE.MathUtils.lerp(90, 26, underwaterK);
  const fogFar = THREE.MathUtils.lerp(1150, 190, underwaterK);
  waterUniforms.uFogNear.value = fogNear;
  waterUniforms.uFogFar.value = fogFar;
  seabedUniforms.uFogNear.value = fogNear;
  seabedUniforms.uFogFar.value = fogFar;
  islandUniforms.uTime.value = waterTime;
  lakeUniforms.uTime.value = waterTime;
  islandUniforms.uFogNear.value = fogNear;
  islandUniforms.uFogFar.value = fogFar;
  islandUniforms.uFogColor.value.copy(waterUniforms.uFogColor.value);
  const underFog = new THREE.Color(0x046a9e);
  const baseFog = DAY.fog.clone().lerp(SUNSET.fog, sunsetMix);
  waterUniforms.uFogColor.value.copy(baseFog).lerp(underFog, underwaterK);
  seabedUniforms.uFogColor.value.copy(baseFog).lerp(underFog, underwaterK);
  scene.fog.color.copy(baseFog).lerp(underFog, underwaterK);
  scene.fog.near = fogNear;
  scene.fog.far = fogFar;

  updatePlayer(dt);

  // Keyboard camera controls (see Keybindings in the panel).
  if (keysDown.size) {
    const step = dt * camSpeed;
    if (keysDown.has("arrowleft")) orbit.theta -= step * 1.4;
    if (keysDown.has("arrowright")) orbit.theta += step * 1.4;
    if (keysDown.has("arrowup")) orbit.radius *= Math.exp(-step * 1.6);
    if (keysDown.has("arrowdown")) orbit.radius *= Math.exp(step * 1.6);
    if (keysDown.has("q")) orbit.phi += step * 0.9;
    if (keysDown.has("e")) orbit.phi -= step * 0.9;
    orbit.radius = THREE.MathUtils.clamp(orbit.radius, MIN_RADIUS, MAX_RADIUS);
    orbit.phi = THREE.MathUtils.clamp(orbit.phi, MIN_PHI, MAX_PHI);
    orbit.lastInteract = clockTime;
  }

  // Clouds drift and wrap around.
  for (const cloud of clouds) {
    cloud.sprite.position.x += cloud.speed * dt;
    if (cloud.sprite.position.x > 240) cloud.sprite.position.x = -240;
  }

  // Ripples expand and fade.
  for (let i = ripples.length - 1; i >= 0; i--) {
    const ripple = ripples[i];
    ripple.age += dt;
    const k = ripple.age / 2.2;
    if (k >= 1) {
      scene.remove(ripple.ring);
      ripple.ring.material.dispose();
      ripples.splice(i, 1);
    } else if (k > 0) {
      // Fast at first, slowing as the ripple spreads and loses energy.
      const ease = 1 - Math.pow(1 - k, 2.2);
      ripple.ring.scale.setScalar(0.4 + ease * 7.5 * rippleStrength);
      ripple.ring.position.y = waveHeight(ripple.x, ripple.z, waterTime) + 0.18;
      ripple.ring.material.opacity = 0.55 * Math.pow(1 - k, 1.6) * Math.min(rippleStrength, 1.4);
    }
  }

  // Droplet spheres splash, stretch, and fall back into the sea.
  const dummy = new THREE.Object3D();
  for (let i = droplets.length - 1; i >= 0; i--) {
    const drop = droplets[i];
    drop.age += dt;
    for (let j = 0; j < drop.velocities.length; j++) {
      const v = drop.velocities[j];
      const pos = drop.positions[j];
      v.y -= 9.8 * dt;
      pos.addScaledVector(v, dt);
      const speed = v.length();
      const alive = pos.y > drop.originY - 0.25 || v.y > 0;
      dummy.position.copy(pos);
      const base = 0.7 + ((j * 37) % 10) / 14;
      dummy.scale.set(base, alive ? base * (1 + speed * 0.14) : 0.0001, base);
      dummy.updateMatrix();
      drop.mesh.setMatrixAt(j, dummy.matrix);
    }
    drop.mesh.instanceMatrix.needsUpdate = true;
    drop.mesh.material.opacity = Math.max(0, 0.6 - drop.age * 0.5);
    if (drop.age > 1.25) {
      scene.remove(drop.mesh);
      drop.mesh.geometry.dispose();
      drop.mesh.material.dispose();
      droplets.splice(i, 1);
    }
  }

  // Bubbles rise, wobble, and recycle at the seabed.
  {
    const dummy = new THREE.Object3D();
    const active = Math.round(BUBBLE_COUNT * Math.min(bubbleAmount, 1));
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const b = bubbleData[i];
      b.y += b.speed * dt * (0.6 + bubbleAmount * 0.4);
      if (b.y > -0.08) {
        b.y = -2.15;
        b.x = camera.position.x + (Math.random() - 0.5) * 70;
        b.z = camera.position.z + (Math.random() - 0.5) * 70;
      }
      const wob = Math.sin(clockTime * 2.4 + b.wobble) * 0.14;
      dummy.position.set(b.x + wob, b.y, b.z + Math.cos(clockTime * 1.9 + b.wobble) * 0.1);
      const grow = 0.75 + (b.y + 2.15) * 0.18;
      const sc = i < active ? b.size * grow : 0.0001;
      dummy.scale.set(sc, sc * 1.08, sc);
      dummy.updateMatrix();
      bubbleMesh.setMatrixAt(i, dummy.matrix);
    }
    bubbleMesh.instanceMatrix.needsUpdate = true;
    bubbleMesh.material.opacity = 0.5 * underwaterK * Math.min(bubbleAmount, 1.6);
    bubbleMesh.visible = underwaterK > 0.03 && bubbleAmount > 0;
  }

  // Refraction pass: only what is under the water. Clouds stay out,
  // otherwise their distorted images smear across the surface as dark
  // blotches. Sky reflection comes from the fresnel term.
  water.visible = false;
  for (const cloud of clouds) cloud.sprite.visible = false;
  for (const ripple of ripples) ripple.ring.visible = false;
  for (const drop of droplets) drop.mesh.visible = false;
  bubbleMesh.visible = false;
  renderer.setRenderTarget(refractionTarget);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  water.visible = true;
  for (const cloud of clouds) cloud.sprite.visible = true;
  for (const ripple of ripples) ripple.ring.visible = true;
  for (const drop of droplets) drop.mesh.visible = true;
  bubbleMesh.visible = underwaterK > 0.03 && bubbleAmount > 0;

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

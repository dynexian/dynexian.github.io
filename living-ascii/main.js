/* ───────────────────────────────────────────────────────────
   LIVING ASCII — MOBILE-FIRST WEBGL GLYPH ATLAS + PHYSICS
   ─────────────────────────────────────────────────────────── */

const RAMPS = {
  classic: ' .:-=+*#%@',
  blocks: ' ░▒▓█',
  dots: ' ·•●',
  binary: ' 01'
};

const MODE_HINTS = {
  water: 'Tap or drag to send water ripples across the ASCII',
  curtain: 'Hover or drag to billow the ASCII curtain like fabric',
  fluid: 'Swipe to swirl the image like glowing liquid ink',
  magnet: 'Swipe to permanently scatter characters (Reset to restore)',
  melt: 'Swipe to melt and drip characters like wax (Reset to restore)',
  orbit: 'Hold or hover to pull characters into a gravitational orbit',
  fire: 'Click or drag to ignite flames that spread across the ASCII',
  glitch: 'Swipe to tear scanlines and scramble digital signals',
  cmatrix: 'CMatrix digital rain cascades over the image (tap to spawn streams)',
  rain: 'Blue rain permanently erodes & wets ASCII sand (hold/drag to spray hose)',
  freeze: 'Swipe to crystallize ASCII into frost shards before they thaw',
  shockwave: 'Tap anywhere to fire an expanding shockwave blast ring',
  pinball: 'Drag back anywhere & release to shoot through the ASCII sand',
  wind: 'Swipe to send directional wind gusts across the characters',
  pulse: 'Harmonic sonar waves pulse outward (tap to trigger a beat)',
  sand: 'Swipe to turn characters into falling sand that piles up',
  firework: 'Tap anywhere to launch rockets that explode in glowing sparks',
  antifirework: 'Tap to detonate Dune-style black-ink void fireworks',
  lightning: 'Hold or drag to shoot crackling Tesla arcs across bright ASCII',
  lens: 'Hover to warp space-time; tap to ignite a 3D singularity collapse',
  kaleidoscope: 'Tap = new pattern & fling. Slide sideways to spin, up/down to dive through the tunnel'
};

const PALETTES = {
  original: null,
  phosphor: [0, 255, 157],
  amber: [255, 176, 32],
  ice: [103, 232, 249],
  mono: [236, 242, 248]
};

const isMobileViewport = () => window.innerWidth <= 640;

// ── DOM Elements ──────────────────────────────────────────
const canvas = document.getElementById('ascii-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const hudCtx = hudCanvas.getContext('2d');
const sampleCanvas = document.createElement('canvas');
const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
const atlasCanvas = document.createElement('canvas');
const atlasCtx = atlasCanvas.getContext('2d');

const uploadInput = document.getElementById('image-upload');
const uploadBtn = document.getElementById('upload-btn');
const presetBtn = document.getElementById('preset-btn');
const webcamBtn = document.getElementById('webcam-btn');
const soundBtn = document.getElementById('sound-btn');
const soundIconOff = document.getElementById('sound-icon-off');
const soundIconOn = document.getElementById('sound-icon-on');
const togglePanelBtn = document.getElementById('toggle-panel-btn');
const closePanelBtn = document.getElementById('close-panel-btn');
const topBar = document.querySelector('.top-bar');
const studioPanel = document.getElementById('studio-panel');
const dropOverlay = document.getElementById('drop-overlay');
const modeHint = document.getElementById('mode-hint');
const toastEl = document.getElementById('toast');

const modeButtons = document.querySelectorAll('.mode-btn');
const rampSelect = document.getElementById('ramp-select');
const colorSelect = document.getElementById('color-select');
const customWordGroup = document.getElementById('custom-word-group');
const customWordInput = document.getElementById('custom-word-input');
const densitySlider = document.getElementById('density-slider');
const densityVal = document.getElementById('density-val');
const forceSlider = document.getElementById('force-slider');
const forceVal = document.getElementById('force-val');
const calmBtn = document.getElementById('calm-btn');
const invertBtn = document.getElementById('invert-btn');
const copyBtn = document.getElementById('copy-btn');
const saveBtn = document.getElementById('save-btn');

// ── App State ─────────────────────────────────────────────
const initialCellSize = isMobileViewport() ? 13 : 11;
densitySlider.value = String(initialCellSize);
densityVal.textContent = `${initialCellSize}px`;

const state = {
  mode: 'water',
  rampKey: 'classic',
  colorKey: 'original',
  customWord: 'LIVING ASCII',
  cellSize: initialCellSize,
  force: 1.0,
  invert: false,
  presetIndex: 2 + Math.floor(Math.random() * 6), // random artwork (indices 2-7; Nebula/Mandala removed)
  sourceType: 'preset', // 'preset' | 'image' | 'webcam'
  loadedImage: null,
  webcamStream: null,
  webcamVideo: null,
  soundEnabled: false,
  width: 0,
  height: 0,
  dpr: Math.min(window.devicePixelRatio || 1, 2)
};

// Collapse panel by default on mobile so canvas is immediately playable
if (isMobileViewport()) {
  studioPanel.classList.add('collapsed');
  togglePanelBtn.setAttribute('aria-expanded', 'false');
}

// ── WebGL1 Renderer State ─────────────────────────────────
const gl = canvas.getContext('webgl', {
  alpha: false,
  antialias: false,
  preserveDrawingBuffer: true
});

let glProgram = null;
let instanceBuffer = null;
let instanceData = new Float32Array(0); // [x, y, r, g, b, charIdx] per cell (6 floats)
let atlasTexture = null;
let atlasCharCount = 10;
let loc = {};

function initWebGL() {
  if (!gl) return false;

  const vsSrc = `
    attribute vec2 aPos;
    attribute vec3 aColor;
    attribute float aChar;

    uniform vec2 uResolution;
    uniform float uPointSize;

    varying vec3 vColor;
    varying float vChar;

    void main() {
      vec2 zeroToOne = aPos / uResolution;
      vec2 clip = zeroToOne * 2.0 - 1.0;
      gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
      gl_PointSize = uPointSize;
      vColor = aColor;
      vChar = aChar;
    }
  `;

  const fsSrc = `
    precision mediump float;
    uniform sampler2D uAtlas;
    uniform float uCharCount;
    uniform float uGlowPass;

    varying vec3 vColor;
    varying float vChar;

    void main() {
      if (vChar < -0.5) discard;
      float lum = dot(vColor, vec3(0.3, 0.59, 0.11));
      float dist = length(gl_PointCoord - vec2(0.5));

      if (uGlowPass > 0.5) {
        // Additive wide neon bloom pass for bright highlights & fluid plumes
        float energy = max(0.0, lum - 0.62);
        if (energy <= 0.001) discard;
        float radial = smoothstep(0.5, 0.0, dist);
        float glowAlpha = radial * radial * min(0.85, energy * 0.65);
        gl_FragColor = vec4(vColor * 1.15, glowAlpha);
        return;
      }

      float u = (vChar + gl_PointCoord.x) / uCharCount;
      float v = gl_PointCoord.y;
      float alpha = texture2D(uAtlas, vec2(u, v)).a;

      // Soft colored under-glow so thin glyphs don't leave pitch-black gaps
      float cellTint = smoothstep(0.72, 0.05, dist) * 0.24;
      float finalAlpha = min(1.0, alpha + cellTint);
      if (finalAlpha < 0.03) discard;

      vec3 col = vColor * (alpha * 1.38 + cellTint * 0.95);
      gl_FragColor = vec4(col / max(0.05, finalAlpha), finalAlpha);
    }
  `;

  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  glProgram = gl.createProgram();
  gl.attachShader(glProgram, vs);
  gl.attachShader(glProgram, fs);
  gl.linkProgram(glProgram);
  gl.useProgram(glProgram);

  loc = {
    aPos: gl.getAttribLocation(glProgram, 'aPos'),
    aColor: gl.getAttribLocation(glProgram, 'aColor'),
    aChar: gl.getAttribLocation(glProgram, 'aChar'),
    uResolution: gl.getUniformLocation(glProgram, 'uResolution'),
    uPointSize: gl.getUniformLocation(glProgram, 'uPointSize'),
    uAtlas: gl.getUniformLocation(glProgram, 'uAtlas'),
    uCharCount: gl.getUniformLocation(glProgram, 'uCharCount'),
    uGlowPass: gl.getUniformLocation(glProgram, 'uGlowPass')
  };

  instanceBuffer = gl.createBuffer();
  atlasTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0.027, 0.035, 0.055, 1.0);
  return true;
}

function getActiveRamp() {
  if (state.rampKey === 'custom') {
    const cleaned = state.customWord.trim();
    return cleaned.length > 0 ? cleaned : 'LIVING ASCII';
  }
  return RAMPS[state.rampKey] || RAMPS.classic;
}

function rebuildGlyphAtlas() {
  if (!gl) return;
  const ramp = getActiveRamp();
  atlasCharCount = ramp.length;

  const glyphSize = 64;
  atlasCanvas.width = glyphSize * atlasCharCount;
  atlasCanvas.height = glyphSize;

  atlasCtx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);
  atlasCtx.fillStyle = '#ffffff';
  atlasCtx.font = `700 ${Math.round(glyphSize * 0.86)}px "JetBrains Mono", monospace`;
  atlasCtx.textAlign = 'center';
  atlasCtx.textBaseline = 'middle';

  for (let i = 0; i < atlasCharCount; i++) {
    atlasCtx.fillText(ramp[i], i * glyphSize + glyphSize * 0.5, glyphSize * 0.53);
  }

  gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
  gl.uniform1f(loc.uCharCount, atlasCharCount);
}

// ── Grid & Physics Buffers ────────────────────────────────
let cols = 0;
let rows = 0;
let gridStartX = 0;
let gridStartY = 0;
let gridPixelW = 0;
let gridPixelH = 0;
let cells = [];

// Water height-field
let waveCurr = new Float32Array(0);
let wavePrev = new Float32Array(0);

// Coarse Eulerian Incompressible Fluid Solver (Vorticity Confinement + Dye Advection)
const FLUID_N = 80; // 80x80 grid -> silky curling tendrils at 60fps mobile
const FLUID_SIZE = (FLUID_N + 2) * (FLUID_N + 2);
let fU = new Float32Array(FLUID_SIZE);
let fV = new Float32Array(FLUID_SIZE);
let fU0 = new Float32Array(FLUID_SIZE);
let fV0 = new Float32Array(FLUID_SIZE);
let fP = new Float32Array(FLUID_SIZE);
let fDiv = new Float32Array(FLUID_SIZE);
let fCurl = new Float32Array(FLUID_SIZE);

// Advected RGB dye & original image memory on fluid grid
let dyeR = new Float32Array(FLUID_SIZE);
let dyeG = new Float32Array(FLUID_SIZE);
let dyeB = new Float32Array(FLUID_SIZE);
let dyeR0 = new Float32Array(FLUID_SIZE);
let dyeG0 = new Float32Array(FLUID_SIZE);
let dyeB0 = new Float32Array(FLUID_SIZE);
let origR = new Float32Array(FLUID_SIZE);
let origG = new Float32Array(FLUID_SIZE);
let origB = new Float32Array(FLUID_SIZE);
let fluidHue = 0;

const fIdx = (i, j) => i + (FLUID_N + 2) * j;

// CMatrix columns, Blue Rain + Splashes, Shockwaves, and Pinball game state
let rainDrops = [];
let blueRain = [];
let splashes = [];
let shockwaves = [];
let fwRockets = [];
let fwSparks = [];
let voidBursts = [];
let lightningBolts = [];
let kaleidoAngle = 0;
let kaleidoSpin = 0.004;
let kaleidoBlend = 0;
let kaleidoZoom = 1.0;
let kaleidoLogZoom = 0;
let kaleidoZoomVel = 0.0035;
let kaleidoSectors = 8;
let kaleidoCenter = { x: -1, y: -1 };
let kaleidoTime = 0;
const blackHole = {
  x: -1,
  y: -1,
  mass: 0,
  implode: 1,
  rebirth: 1,
  voidTimer: 0,
  phase: 'idle' // 'idle' | 'devour' | 'implode' | 'void' | 'rebirth'
};
const pinball = {
  balls: [],
  goal: { x: 0, y: 0, r: 22 },
  launcher: { x: 0, y: 0 },
  aiming: false,
  dragStartX: 0,
  dragStartY: 0,
  aimX: 0,
  aimY: 0,
  score: 0
};
let windGust = { vx: 0, vy: 0 };
let pulseOrigin = { x: -1, y: -1, phase: 0 };
// Pointer state
const pointer = {
  x: -9999,
  y: -9999,
  prevX: -9999,
  prevY: -9999,
  vx: 0,
  vy: 0,
  down: false,
  shift: false
};

// Procedural audio
let audioCtx = null;
let lastAudioTime = 0;

// ── Toast Helper ──────────────────────────────────────────
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

// ── Procedural Sound FX ───────────────────────────────────
function playPlink(pitch = 420) {
  if (!state.soundEnabled) return;
  const now = performance.now();
  if (now - lastAudioTime < 65) return;
  lastAudioTime = now;

  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();

  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(pitch, t);
  osc.frequency.exponentialRampToValueAtTime(pitch * 1.45, t + 0.09);

  gain.gain.setValueAtTime(0.035, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + 0.16);
}

// ── Built-in Procedural Artworks ──────────────────────────
const PRESET_NAMES = [
  'Cosmic Nebula',
  'Sacred Mandala',
  'Sunset Peaks',
  'Moonlit Lake',
  'Neon Skyline',
  'Aurora Pines',
  'Golden Bloom',
  'Spiral Galaxy'
];

let presetOffCanvas = null;

function presetRand(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// Portrait-friendly artworks drawn at true screen aspect on a 4x supersampled canvas,
// then downsampled into the ASCII grid (so shapes stay round and edges stay smooth).
function renderPortraitPreset(targetCtx, w, h, index) {
  if (!presetOffCanvas) presetOffCanvas = document.createElement('canvas');
  const SS = 4;
  const H = h * SS;
  const aspect = gridPixelW > 0 && gridPixelH > 0 ? gridPixelW / gridPixelH : w / h;
  const W = Math.max(16, Math.round(H * aspect));
  presetOffCanvas.width = W;
  presetOffCanvas.height = H;
  const c = presetOffCanvas.getContext('2d');
  const u = W / 100; // 1 unit = 1% of width

  const stars = (count, maxY, seed, bright) => {
    for (let i = 0; i < count; i++) {
      const x = presetRand(i + seed) * W;
      const y = presetRand(i + seed + 500) * maxY;
      const r = u * (0.25 + presetRand(i + seed + 900) * 0.55);
      c.fillStyle = `rgba(255,255,255,${bright * (0.45 + presetRand(i + seed + 1300) * 0.55)})`;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  };

  if (index === 3) {
    // ── Moonlit Lake ──────────────────────────────────────
    const hor = H * 0.64;
    const sky = c.createLinearGradient(0, 0, 0, hor);
    sky.addColorStop(0, '#070b1f');
    sky.addColorStop(0.55, '#2b2a63');
    sky.addColorStop(1, '#f0a8bd');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, hor + 1);
    stars(52, hor * 0.55, 11, 0.95);

    const mx = W * 0.5;
    const my = H * 0.27;
    const mr = W * 0.2;
    const halo = c.createRadialGradient(mx, my, mr * 0.9, mx, my, mr * 2.8);
    halo.addColorStop(0, 'rgba(255,244,214,0.6)');
    halo.addColorStop(1, 'rgba(255,244,214,0)');
    c.fillStyle = halo;
    c.fillRect(0, 0, W, hor);
    c.fillStyle = '#fff4d6';
    c.beginPath();
    c.arc(mx, my, mr, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(214,196,160,0.55)';
    [[-0.3, -0.25, 0.16], [0.28, 0.1, 0.2], [-0.1, 0.38, 0.12], [0.1, -0.42, 0.09]].forEach(([ox, oy, rr]) => {
      c.beginPath();
      c.arc(mx + ox * mr, my + oy * mr, rr * mr, 0, Math.PI * 2);
      c.fill();
    });

    const ridges = [
      { base: 0.17, amp: 0.07, f: 0.07, ph: 0.8, col: '#262a56' },
      { base: 0.1, amp: 0.06, f: 0.11, ph: 2.4, col: '#12163a' }
    ];
    ridges.forEach((rg) => {
      c.fillStyle = rg.col;
      c.beginPath();
      c.moveTo(0, hor);
      for (let x = 0; x <= W; x += u) {
        const xn = x / u;
        const y = hor - H * (rg.base + Math.abs(Math.sin(xn * rg.f + rg.ph)) * rg.amp + Math.sin(xn * rg.f * 2.7) * 0.012);
        c.lineTo(x, y);
      }
      c.lineTo(W, hor);
      c.closePath();
      c.fill();
    });

    const lake = c.createLinearGradient(0, hor, 0, H);
    lake.addColorStop(0, '#4a3f86');
    lake.addColorStop(0.35, '#1c1f52');
    lake.addColorStop(1, '#04060f');
    c.fillStyle = lake;
    c.fillRect(0, hor, W, H - hor);

    const steps = 26;
    for (let k = 0; k < steps; k++) {
      const y = hor + (k * (H - hor)) / (steps + 2);
      const ww = mr * (1.7 - k * 0.045);
      const wob = Math.sin(k * 1.35) * u * (1 + k * 0.12);
      c.fillStyle = `rgba(255,240,200,${0.75 * (1 - k / steps)})`;
      c.fillRect(mx - ww * 0.5 + wob, y, ww, ((H - hor) / (steps + 2)) * 0.5);
    }
  } else if (index === 4) {
    // ── Neon Skyline (retrowave) ──────────────────────────
    const yg = H * 0.72;
    const sky = c.createLinearGradient(0, 0, 0, yg);
    sky.addColorStop(0, '#0b0224');
    sky.addColorStop(0.55, '#3a0ca3');
    sky.addColorStop(1, '#f72585');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, yg + 1);
    stars(40, yg * 0.45, 77, 0.8);

    const sx = W * 0.5;
    const sy = H * 0.47;
    const sr = W * 0.31;
    const sun = c.createLinearGradient(0, sy - sr, 0, sy + sr);
    sun.addColorStop(0, '#fff176');
    sun.addColorStop(1, '#ff2e93');
    c.fillStyle = sun;
    c.beginPath();
    c.arc(sx, sy, sr, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = sky;
    for (let k = 0; k < 8; k++) {
      const y = sy + sr * 0.05 + k * sr * 0.115;
      c.fillRect(sx - sr, y, sr * 2, sr * 0.014 * (k + 1));
    }

    const neon = ['#22d3ee', '#f472b6', '#fde047'];
    let x = -u * 2;
    let bi = 0;
    while (x < W) {
      const bw = u * (7 + presetRand(bi + 31) * 9);
      const bh = H * (0.12 + presetRand(bi + 61) * 0.3);
      const top = yg - bh;
      c.fillStyle = '#0a0618';
      c.fillRect(x, top, bw, bh + 1);
      c.fillStyle = neon[bi % 3];
      c.globalAlpha = 0.85;
      c.fillRect(x, top, bw, u * 0.5);
      c.globalAlpha = 1;
      for (let wy = top + u * 2; wy < yg - u * 2; wy += u * 3) {
        for (let wx = x + u * 1.3; wx < x + bw - u * 1.5; wx += u * 2.3) {
          if (presetRand(wx * 3.1 + wy * 1.7 + bi) < 0.42) {
            c.fillStyle = neon[Math.floor(presetRand(wx + wy * 2.3) * 3)];
            c.fillRect(wx, wy, u * 1.1, u * 1.5);
          }
        }
      }
      x += bw + u * (0.5 + presetRand(bi + 91) * 1.6);
      bi++;
    }

    const ground = c.createLinearGradient(0, yg, 0, H);
    ground.addColorStop(0, '#2a0a4d');
    ground.addColorStop(1, '#05010f');
    c.fillStyle = ground;
    c.fillRect(0, yg, W, H - yg);
    c.strokeStyle = 'rgba(255,60,170,0.75)';
    c.lineWidth = u * 0.4;
    for (let k = -9; k <= 9; k++) {
      c.beginPath();
      c.moveTo(W * 0.5, yg);
      c.lineTo(W * 0.5 + k * W * 0.2, H);
      c.stroke();
    }
    for (let k = 1; k <= 8; k++) {
      const y = yg + (H - yg) * Math.pow(k / 8, 2);
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y);
      c.stroke();
    }
  } else if (index === 5) {
    // ── Aurora Pines ──────────────────────────────────────
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#01030b');
    sky.addColorStop(0.6, '#0a1a33');
    sky.addColorStop(1, '#0d2b3a');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);
    stars(70, H * 0.7, 23, 0.9);

    for (let r = 0; r < 3; r++) {
      const baseY = H * (0.18 + r * 0.12);
      const hue = 150 + r * 55;
      for (let x = 0; x < W; x += u * 0.45) {
        const xn = x / u;
        const y = baseY + Math.sin(xn * 0.09 + r * 1.7) * H * 0.07 + Math.sin(xn * 0.23 + r) * H * 0.025;
        const len = H * (0.24 + 0.1 * Math.sin(xn * 0.15 + r * 2));
        const g = c.createLinearGradient(0, y, 0, y + len);
        g.addColorStop(0, `hsla(${hue},95%,62%,0.0)`);
        g.addColorStop(0.18, `hsla(${hue},95%,62%,0.55)`);
        g.addColorStop(1, `hsla(${hue + 40},90%,55%,0)`);
        c.fillStyle = g;
        c.fillRect(x, y, u * 0.5, len);
      }
    }

    const mist = c.createLinearGradient(0, H * 0.72, 0, H);
    mist.addColorStop(0, 'rgba(160,220,255,0)');
    mist.addColorStop(1, 'rgba(160,220,255,0.2)');
    c.fillStyle = mist;
    c.fillRect(0, H * 0.72, W, H * 0.28);

    const pine = (px, py, ph, col) => {
      c.fillStyle = col;
      for (let t = 0; t < 4; t++) {
        const ty = py - ph * (0.18 + t * 0.2);
        const tw = ph * (0.34 - t * 0.065);
        c.beginPath();
        c.moveTo(px, ty - ph * 0.3);
        c.lineTo(px - tw, ty + ph * 0.12);
        c.lineTo(px + tw, ty + ph * 0.12);
        c.closePath();
        c.fill();
      }
      c.fillRect(px - ph * 0.025, py - ph * 0.1, ph * 0.05, ph * 0.12);
    };
    for (let i = 0; i < 9; i++) {
      pine(W * (i / 8) + (presetRand(i + 5) - 0.5) * u * 4, H * 0.9, H * (0.15 + presetRand(i + 40) * 0.07), '#07202b');
    }
    for (let i = 0; i < 7; i++) {
      pine(W * ((i + 0.5) / 7) + (presetRand(i + 70) - 0.5) * u * 5, H * 1.0, H * (0.24 + presetRand(i + 90) * 0.1), '#02070d');
    }
  } else if (index === 6) {
    // ── Golden Bloom (sunflower) ──────────────────────────
    const cx = W * 0.5;
    const cy = H * 0.4;
    const R = Math.min(W * 0.44, H * 0.26);
    const bg = c.createRadialGradient(cx, cy, R * 0.2, cx, cy, H * 0.75);
    bg.addColorStop(0, '#0e6f78');
    bg.addColorStop(0.55, '#06323c');
    bg.addColorStop(1, '#010c10');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    c.strokeStyle = '#2f9a4c';
    c.lineWidth = u * 2.6;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(cx, cy + R * 0.8);
    c.quadraticCurveTo(cx - W * 0.1, H * 0.7, cx + W * 0.03, H);
    c.stroke();
    [[0.62, -1], [0.78, 1]].forEach(([ty, dir]) => {
      c.save();
      c.translate(cx + (dir > 0 ? W * 0.02 : -W * 0.06), H * ty);
      c.rotate(dir * -0.55);
      const lg = c.createLinearGradient(0, 0, dir * W * 0.3, 0);
      lg.addColorStop(0, '#2f9a4c');
      lg.addColorStop(1, '#7ee08a');
      c.fillStyle = lg;
      c.beginPath();
      c.ellipse(dir * W * 0.14, 0, W * 0.15, W * 0.055, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    });

    const petals = (n, off, len, wid, c1, c2) => {
      for (let i = 0; i < n; i++) {
        c.save();
        c.translate(cx, cy);
        c.rotate(off + (i * Math.PI * 2) / n);
        const pg = c.createLinearGradient(R * 0.4, 0, R * (0.55 + len), 0);
        pg.addColorStop(0, c1);
        pg.addColorStop(1, c2);
        c.fillStyle = pg;
        c.beginPath();
        c.ellipse(R * (0.55 + len * 0.5), 0, R * len * 0.5, R * wid, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
    };
    petals(20, 0, 0.62, 0.115, '#d97706', '#fbbf24');
    petals(20, Math.PI / 20, 0.5, 0.1, '#f59e0b', '#fff176');

    const disc = c.createRadialGradient(cx, cy, 0, cx, cy, R * 0.62);
    disc.addColorStop(0, '#3b1d08');
    disc.addColorStop(1, '#6b3a0e');
    c.fillStyle = disc;
    c.beginPath();
    c.arc(cx, cy, R * 0.6, 0, Math.PI * 2);
    c.fill();
    const N = 380;
    for (let n = 1; n < N; n++) {
      const t = n / N;
      const rr = R * 0.58 * Math.sqrt(t);
      const a = n * 2.39996;
      c.fillStyle = `hsl(${28 + t * 18},${70 + t * 20}%,${16 + t * 34}%)`;
      c.beginPath();
      c.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, u * (0.4 + t * 0.35), 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i < 30; i++) {
      c.fillStyle = `rgba(255,236,150,${0.3 + presetRand(i + 3) * 0.6})`;
      c.beginPath();
      c.arc(presetRand(i + 8) * W, presetRand(i + 18) * H * 0.85, u * (0.25 + presetRand(i + 28) * 0.4), 0, Math.PI * 2);
      c.fill();
    }
  } else {
    // ── Spiral Galaxy ─────────────────────────────────────
    const cx = W * 0.5;
    const cy = H * 0.5;
    const R = Math.min(W * 0.48, H * 0.34);
    const bg = c.createRadialGradient(cx, cy, 0, cx, cy, H * 0.7);
    bg.addColorStop(0, '#1c0a3d');
    bg.addColorStop(0.5, '#080320');
    bg.addColorStop(1, '#01010a');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    stars(130, H, 303, 0.85);

    c.save();
    c.globalCompositeOperation = 'lighter';
    c.translate(cx, cy);
    c.rotate(-0.55);
    c.scale(1, 0.66);
    for (let arm = 0; arm < 2; arm++) {
      for (let i = 0; i < 1100; i++) {
        const t = i / 1100;
        const r = R * Math.pow(t, 0.85);
        const jitter = (presetRand(i * 3 + arm * 7) - 0.5) * (0.25 + t * 0.6);
        const a = arm * Math.PI + t * 5.4 + jitter;
        const x = Math.cos(a) * r + (presetRand(i + arm * 41) - 0.5) * R * 0.08;
        const y = Math.sin(a) * r + (presetRand(i + arm * 53) - 0.5) * R * 0.08;
        c.fillStyle = `hsla(${300 - t * 95},85%,${86 - t * 34}%,${0.6 * (1 - 0.55 * t)})`;
        c.beginPath();
        c.arc(x, y, u * (0.3 + presetRand(i + 9) * 0.45), 0, Math.PI * 2);
        c.fill();
      }
    }
    const core = c.createRadialGradient(0, 0, 0, 0, 0, R * 0.4);
    core.addColorStop(0, 'rgba(255,240,205,0.98)');
    core.addColorStop(0.4, 'rgba(255,170,120,0.45)');
    core.addColorStop(1, 'rgba(255,120,160,0)');
    c.fillStyle = core;
    c.beginPath();
    c.arc(0, 0, R * 0.4, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  targetCtx.fillStyle = '#05060a';
  targetCtx.fillRect(0, 0, w, h);
  targetCtx.imageSmoothingEnabled = true;
  targetCtx.imageSmoothingQuality = 'high';
  targetCtx.drawImage(presetOffCanvas, 0, 0, w, h);
}

function renderPresetToCanvas(targetCtx, w, h, index) {
  targetCtx.clearRect(0, 0, w, h);

  if (index >= 3) {
    renderPortraitPreset(targetCtx, w, h, index);
    return;
  }

  if (index === 0) {
    const bg = targetCtx.createRadialGradient(w * 0.5, h * 0.45, w * 0.04, w * 0.5, h * 0.5, w * 0.65);
    bg.addColorStop(0, '#fff7ed');
    bg.addColorStop(0.18, '#fb7185');
    bg.addColorStop(0.42, '#8b5cf6');
    bg.addColorStop(0.72, '#0ea5e9');
    bg.addColorStop(1, '#07090e');
    targetCtx.fillStyle = bg;
    targetCtx.fillRect(0, 0, w, h);

    for (let i = 0; i < 5; i++) {
      targetCtx.beginPath();
      const yBase = h * (0.28 + i * 0.11);
      targetCtx.moveTo(0, yBase);
      for (let x = 0; x <= w; x += 12) {
        const y = yBase + Math.sin(x * 0.02 + i * 1.3) * (h * 0.09);
        targetCtx.lineTo(x, y);
      }
      targetCtx.lineWidth = Math.max(1.5, w * 0.045);
      targetCtx.strokeStyle = i % 2 === 0 ? 'rgba(56, 189, 248, 0.36)' : 'rgba(244, 114, 182, 0.3)';
      targetCtx.stroke();
    }
  } else if (index === 1) {
    targetCtx.fillStyle = '#06080f';
    targetCtx.fillRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.min(w, h) * 0.44;

    for (let ring = 7; ring >= 1; ring--) {
      const r = (maxR * ring) / 7;
      const petals = ring * 6;
      for (let p = 0; p < petals; p++) {
        const a = (p / petals) * Math.PI * 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        const grad = targetCtx.createRadialGradient(px, py, 0.5, px, py, maxR * 0.14);
        const hue = (ring * 38 + p * 8) % 360;
        grad.addColorStop(0, `hsla(${hue}, 95%, 72%, 0.9)`);
        grad.addColorStop(1, `hsla(${hue}, 85%, 40%, 0)`);
        targetCtx.fillStyle = grad;
        targetCtx.beginPath();
        targetCtx.arc(px, py, maxR * 0.14, 0, Math.PI * 2);
        targetCtx.fill();
      }
    }
  } else {
    const sky = targetCtx.createLinearGradient(0, 0, 0, h * 0.62);
    sky.addColorStop(0, '#0f172a');
    sky.addColorStop(0.5, '#7c3aed');
    sky.addColorStop(0.85, '#f97316');
    sky.addColorStop(1, '#fde047');
    targetCtx.fillStyle = sky;
    targetCtx.fillRect(0, 0, w, h);

    targetCtx.fillStyle = '#fffbeb';
    targetCtx.beginPath();
    targetCtx.arc(w * 0.5, h * 0.44, Math.min(w, h) * 0.13, 0, Math.PI * 2);
    targetCtx.fill();

    const layers = [
      { y: 0.56, amp: 0.14, freq: 0.04, color: '#312e81' },
      { y: 0.63, amp: 0.1, freq: 0.06, color: '#1e1b4b' }
    ];
    for (const layer of layers) {
      targetCtx.fillStyle = layer.color;
      targetCtx.beginPath();
      targetCtx.moveTo(0, h);
      for (let x = 0; x <= w; x += 2) {
        const ridge =
          Math.sin(x * layer.freq) * (h * layer.amp) +
          Math.cos(x * layer.freq * 2.3) * (h * layer.amp * 0.45);
        targetCtx.lineTo(x, h * layer.y - Math.abs(ridge));
      }
      targetCtx.lineTo(w, h);
      targetCtx.closePath();
      targetCtx.fill();
    }

    const water = targetCtx.createLinearGradient(0, h * 0.65, 0, h);
    water.addColorStop(0, 'rgba(251, 146, 60, 0.55)');
    water.addColorStop(0.5, 'rgba(56, 189, 248, 0.35)');
    water.addColorStop(1, '#090d16');
    targetCtx.fillStyle = water;
    targetCtx.fillRect(0, h * 0.65, w, h * 0.35);
  }
}

// ── Grid Sampling ─────────────────────────────────────────
function rebuildGrid() {
  const cellW = state.cellSize * 0.66;
  const cellH = state.cellSize;

  const padX = isMobileViewport() ? 10 : 24;
  const padTop = isMobileViewport() ? 66 : 78;
  const padBottom = isMobileViewport() ? 16 : 24;
  const availW = Math.max(140, state.width - padX * 2);
  const availH = Math.max(140, state.height - padTop - padBottom);

  let srcW = availW;
  let srcH = availH;

  if (state.sourceType === 'image' && state.loadedImage) {
    srcW = state.loadedImage.naturalWidth || state.loadedImage.width;
    srcH = state.loadedImage.naturalHeight || state.loadedImage.height;
  } else if (state.sourceType === 'webcam' && state.webcamVideo && state.webcamVideo.videoWidth) {
    srcW = state.webcamVideo.videoWidth;
    srcH = state.webcamVideo.videoHeight;
  }

  const aspect = srcW / srcH;
  let targetW = availW;
  let targetH = targetW / aspect;
  if (targetH > availH) {
    targetH = availH;
    targetW = targetH * aspect;
  }

  cols = Math.max(16, Math.floor(targetW / cellW));
  rows = Math.max(12, Math.floor(targetH / cellH));

  gridPixelW = cols * cellW;
  gridPixelH = rows * cellH;
  gridStartX = (state.width - gridPixelW) * 0.5 + cellW * 0.5;
  gridStartY = padTop + (availH - gridPixelH) * 0.5 + cellH * 0.5;

  sampleCanvas.width = cols;
  sampleCanvas.height = rows;

  const total = cols * rows;
  cells = new Array(total);
  instanceData = new Float32Array(total * 6);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const hx = gridStartX + c * cellW;
      const hy = gridStartY + r * cellH;
      cells[idx] = {
        homeX: hx,
        homeY: hy,
        x: hx,
        y: hy,
        oldX: hx,
        oldY: hy,
        vx: 0,
        vy: 0,
        r: 0.8,
        g: 0.9,
        b: 1.0,
        lum: 0.5,
        heat: 0,
        fire: 0,
        burned: 0,
        glitch: 0,
        frost: 0,
        rainLit: 0,
        matrixChar: Math.floor(Math.random() * 10),
        wet: 0,
        fwGlow: 0,
        fwR: 0,
        fwG: 0,
        fwB: 0,
        voidInk: 0,
        boltGlow: 0,
        consumed: false,
        bhR: 0,
        bhTheta: 0,
        bhPlane: 0,
        bhFront: 0,
        sand: 1,
        seed: (Math.sin(idx * 12.9898) * 43758.5453) % 1,
        pinned: r === 0
      };
    }
  }

  waveCurr = new Float32Array(total);
  wavePrev = new Float32Array(total);
  initRainDrops();
  initPinballArena();
  calmPhysics();
  sampleSourcePixels();

  if (state.mode === 'water') {
    dropRippleAtCell(Math.floor(cols * 0.5), Math.floor(rows * 0.5), 2.4);
  }
}

function sampleSourcePixels() {
  if (cols === 0 || rows === 0) return;

  if (state.sourceType === 'preset') {
    renderPresetToCanvas(sampleCtx, cols, rows, state.presetIndex);
  } else if (state.sourceType === 'image' && state.loadedImage) {
    sampleCtx.clearRect(0, 0, cols, rows);
    sampleCtx.drawImage(state.loadedImage, 0, 0, cols, rows);
  } else if (state.sourceType === 'webcam' && state.webcamVideo && state.webcamVideo.readyState >= 2) {
    sampleCtx.save();
    sampleCtx.scale(-1, 1);
    sampleCtx.drawImage(state.webcamVideo, -cols, 0, cols, rows);
    sampleCtx.restore();
  }

  const data = sampleCtx.getImageData(0, 0, cols, rows).data;
  const lift = state.sourceType === 'preset' ? 0.86 : 0.65; // strong shadow lift for photos & live camera

  // First pass: find dynamic range for auto-levels on photos & webcam
  let minL = 1.0;
  let maxL = 0.0;
  if (state.sourceType !== 'preset') {
    for (let i = 0; i < cells.length; i++) {
      const p = i * 4;
      const rawL = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
      if (rawL < minL) minL = rawL;
      if (rawL > maxL) maxL = rawL;
    }
  } else {
    minL = 0;
    maxL = 1;
  }
  const range = Math.max(0.25, maxL - minL);

  for (let i = 0; i < cells.length; i++) {
    const p = i * 4;
    const a = data[p + 3] / 255;

    // Auto-levels + gamma lift + saturation boost
    let r = Math.max(0, (data[p] / 255 - minL * 0.65) / range);
    let g = Math.max(0, (data[p + 1] / 255 - minL * 0.65) / range);
    let b = Math.max(0, (data[p + 2] / 255 - minL * 0.65) / range);

    r = Math.pow(Math.min(1, r), lift);
    g = Math.pow(Math.min(1, g), lift);
    b = Math.pow(Math.min(1, b), lift);

    // Contrast & saturation punch
    r = Math.max(0, Math.min(1, (r - 0.48) * 1.24 + 0.54));
    g = Math.max(0, Math.min(1, (g - 0.48) * 1.24 + 0.54));
    b = Math.max(0, Math.min(1, (b - 0.48) * 1.24 + 0.54));

    const avg = (r + g + b) / 3;
    const sat = 1.38;
    r = Math.max(0, Math.min(1, avg + (r - avg) * sat));
    g = Math.max(0, Math.min(1, avg + (g - avg) * sat));
    b = Math.max(0, Math.min(1, avg + (b - avg) * sat));

    let lum = (0.299 * r + 0.587 * g + 0.114 * b) * a;
    if (state.invert) {
      r = 1 - r;
      g = 1 - g;
      b = 1 - b;
      lum = (1 - lum) * a;
    }
    cells[i].r = r;
    cells[i].g = g;
    cells[i].b = b;
    cells[i].lum = lum;
  }

  // Update origR/G/B on every frame (including live camera), reset dye only for static images
  seedFluidDyeFromCells(state.sourceType !== 'webcam');
}

function seedFluidDyeFromCells(resetDye = true) {
  if (cols === 0 || rows === 0) return;
  for (let j = 1; j <= FLUID_N; j++) {
    const r = Math.min(rows - 1, Math.floor(((j - 1) / (FLUID_N - 1)) * (rows - 1)));
    for (let i = 1; i <= FLUID_N; i++) {
      const c = Math.min(cols - 1, Math.floor(((i - 1) / (FLUID_N - 1)) * (cols - 1)));
      const cell = cells[r * cols + c];
      const idx = fIdx(i, j);
      origR[idx] = cell.r;
      origG[idx] = cell.g;
      origB[idx] = cell.b;
      if (resetDye) {
        dyeR[idx] = cell.r;
        dyeG[idx] = cell.g;
        dyeB[idx] = cell.b;
      }
    }
  }
}

function initRainDrops() {
  rainDrops = [];
  const count = Math.max(20, Math.floor(cols * 0.45));
  for (let i = 0; i < count; i++) {
    rainDrops.push({
      col: Math.floor(Math.random() * cols),
      row: Math.random() * rows - rows * 0.4,
      speed: 0.20 + Math.random() * 0.35,
      len: 8 + Math.floor(Math.random() * 11)
    });
  }
  blueRain = [];
  splashes = [];
}

function initPinballArena() {
  pinball.balls = [];
  pinball.launcher.x = gridStartX + gridPixelW * 0.5;
  pinball.launcher.y = Math.min(state.height - 44, gridStartY + gridPixelH + 22);
  spawnPinballGoal();
}

function spawnPinballGoal() {
  const marginX = Math.max(40, gridPixelW * 0.18);
  pinball.goal.x = gridStartX + marginX + Math.random() * Math.max(20, gridPixelW - marginX * 2);
  pinball.goal.y = Math.max(84, gridStartY + 28 + Math.random() * Math.max(20, gridPixelH * 0.22));
}

function calmPhysics() {
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    cell.x = cell.homeX;
    cell.y = cell.homeY;
    cell.oldX = cell.homeX;
    cell.oldY = cell.homeY;
    cell.vx = 0;
    cell.vy = 0;
    cell.heat = 0;
    cell.fire = 0;
    cell.burned = 0;
    cell.glitch = 0;
    cell.frost = 0;
    cell.rainLit = 0;
    cell.wet = 0;
    cell.fwGlow = 0;
    cell.voidInk = 0;
    cell.boltGlow = 0;
    cell.consumed = false;
    cell.bhPlane = 0;
    cell.bhFront = 0;
    cell.sand = 1;
  }
  shockwaves = [];
  blueRain = [];
  splashes = [];
  fwRockets = [];
  fwSparks = [];
  voidBursts = [];
  lightningBolts = [];
  kaleidoBlend = 0;
  kaleidoZoom = 1.0;
  kaleidoLogZoom = 0;
  kaleidoZoomVel = 0.0035;
  kaleidoCenter.x = -1;
  kaleidoCenter.y = -1;
  resetBlackHoleUI();
  pinball.balls = [];
  waveCurr.fill(0);
  wavePrev.fill(0);
  fU.fill(0);
  fV.fill(0);
  fU0.fill(0);
  fV0.fill(0);
  dyeR.set(origR);
  dyeG.set(origG);
  dyeB.set(origB);
}

// ── Incompressible 2D Fluid Solver ────────────────────────
function resetBlackHoleUI() {
  blackHole.mass = 0;
  blackHole.implode = 1;
  blackHole.rebirth = 1;
  blackHole.voidTimer = 0;
  blackHole.phase = 'idle';
  if (gl) gl.clearColor(0.027, 0.035, 0.055, 1.0);
  if (topBar) {
    topBar._bhTx = 0;
    topBar._bhTy = 0;
    topBar.style.transform = '';
    topBar.style.opacity = '';
    topBar.style.filter = '';
  }
  if (studioPanel) {
    studioPanel._bhTx = 0;
    studioPanel._bhTy = 0;
    studioPanel.style.transform = '';
    studioPanel.style.opacity = '';
    studioPanel.style.filter = '';
  }
}

function igniteBlackHole(x, y) {
  blackHole.x = x;
  blackHole.y = y;
  blackHole.mass = 0.04;
  blackHole.implode = 1;
  blackHole.phase = 'devour';
  if (gl) gl.clearColor(0.008, 0.01, 0.016, 1.0);
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const dx = cell.x - x;
    const dy = cell.y - y;
    cell.bhR = Math.hypot(dx, dy) + 0.5;
    cell.bhTheta = Math.atan2(dy, dx);
    cell.bhPlane = 0;
    cell.bhFront = 0;
    cell.consumed = false;
    cell.heat = 0;
  }
  playPlink(95);
}

function setBnd(b, x) {
  for (let i = 1; i <= FLUID_N; i++) {
    x[fIdx(0, i)] = b === 1 ? -x[fIdx(1, i)] : x[fIdx(1, i)];
    x[fIdx(FLUID_N + 1, i)] = b === 1 ? -x[fIdx(FLUID_N, i)] : x[fIdx(FLUID_N, i)];
    x[fIdx(i, 0)] = b === 2 ? -x[fIdx(i, 1)] : x[fIdx(i, 1)];
    x[fIdx(i, FLUID_N + 1)] = b === 2 ? -x[fIdx(i, FLUID_N)] : x[fIdx(i, FLUID_N)];
  }
  x[fIdx(0, 0)] = 0.5 * (x[fIdx(1, 0)] + x[fIdx(0, 1)]);
  x[fIdx(0, FLUID_N + 1)] = 0.5 * (x[fIdx(1, FLUID_N + 1)] + x[fIdx(0, FLUID_N)]);
  x[fIdx(FLUID_N + 1, 0)] = 0.5 * (x[fIdx(FLUID_N, 0)] + x[fIdx(FLUID_N + 1, 1)]);
  x[fIdx(FLUID_N + 1, FLUID_N + 1)] = 0.5 * (x[fIdx(FLUID_N, FLUID_N + 1)] + x[fIdx(FLUID_N + 1, FLUID_N)]);
}

function projectFluid(u, v, p, div) {
  const h = 1.0 / FLUID_N;
  for (let j = 1; j <= FLUID_N; j++) {
    for (let i = 1; i <= FLUID_N; i++) {
      div[fIdx(i, j)] = -0.5 * h * (
        u[fIdx(i + 1, j)] - u[fIdx(i - 1, j)] +
        v[fIdx(i, j + 1)] - v[fIdx(i, j - 1)]
      );
      p[fIdx(i, j)] = 0;
    }
  }
  setBnd(0, div);
  setBnd(0, p);

  for (let k = 0; k < 8; k++) {
    for (let j = 1; j <= FLUID_N; j++) {
      for (let i = 1; i <= FLUID_N; i++) {
        p[fIdx(i, j)] = (
          div[fIdx(i, j)] +
          p[fIdx(i - 1, j)] + p[fIdx(i + 1, j)] +
          p[fIdx(i, j - 1)] + p[fIdx(i, j + 1)]
        ) * 0.25;
      }
    }
    setBnd(0, p);
  }

  for (let j = 1; j <= FLUID_N; j++) {
    for (let i = 1; i <= FLUID_N; i++) {
      u[fIdx(i, j)] -= 0.5 * (p[fIdx(i + 1, j)] - p[fIdx(i - 1, j)]) / h;
      v[fIdx(i, j)] -= 0.5 * (p[fIdx(i, j + 1)] - p[fIdx(i, j - 1)]) / h;
    }
  }
  setBnd(1, u);
  setBnd(2, v);
}

function advectFluid(b, d, d0, u, v, dt) {
  const dt0 = dt * FLUID_N;
  for (let j = 1; j <= FLUID_N; j++) {
    for (let i = 1; i <= FLUID_N; i++) {
      let x = i - dt0 * u[fIdx(i, j)];
      let y = j - dt0 * v[fIdx(i, j)];
      if (x < 0.5) x = 0.5;
      if (x > FLUID_N + 0.5) x = FLUID_N + 0.5;
      if (y < 0.5) y = 0.5;
      if (y > FLUID_N + 0.5) y = FLUID_N + 0.5;

      const i0 = x | 0;
      const i1 = i0 + 1;
      const j0 = y | 0;
      const j1 = j0 + 1;

      const s1 = x - i0;
      const s0 = 1 - s1;
      const t1 = y - j0;
      const t0 = 1 - t1;

      d[fIdx(i, j)] =
        s0 * (t0 * d0[fIdx(i0, j0)] + t1 * d0[fIdx(i0, j1)]) +
        s1 * (t0 * d0[fIdx(i1, j0)] + t1 * d0[fIdx(i1, j1)]);
    }
  }
  setBnd(b, d);
}

function applyVorticity(u, v, curl, dt) {
  const curlStrength = 14.0;
  for (let j = 1; j <= FLUID_N; j++) {
    for (let i = 1; i <= FLUID_N; i++) {
      const duDy = (u[fIdx(i, j + 1)] - u[fIdx(i, j - 1)]) * 0.5;
      const dvDx = (v[fIdx(i + 1, j)] - v[fIdx(i - 1, j)]) * 0.5;
      curl[fIdx(i, j)] = dvDx - duDy;
    }
  }

  for (let j = 2; j < FLUID_N; j++) {
    for (let i = 2; i < FLUID_N; i++) {
      const idx = fIdx(i, j);
      const dx = (Math.abs(curl[fIdx(i + 1, j)]) - Math.abs(curl[fIdx(i - 1, j)])) * 0.5;
      const dy = (Math.abs(curl[fIdx(i, j + 1)]) - Math.abs(curl[fIdx(i, j - 1)])) * 0.5;
      const len = Math.hypot(dx, dy) + 1e-5;
      const nx = dx / len;
      const ny = dy / len;
      const cVal = curl[idx];
      u[idx] += ny * cVal * curlStrength * dt;
      v[idx] -= nx * cVal * curlStrength * dt;
    }
  }
}

function stepFluidGrid(dt) {
  for (let i = 0; i < FLUID_SIZE; i++) {
    fU[i] *= 0.965;
    fV[i] *= 0.965;
  }

  applyVorticity(fU, fV, fCurl, dt);
  projectFluid(fU, fV, fP, fDiv);
  fU0.set(fU);
  fV0.set(fV);
  advectFluid(1, fU, fU0, fU0, fV0, dt);
  advectFluid(2, fV, fV0, fU0, fV0, dt);
  projectFluid(fU, fV, fP, fDiv);

  dyeR0.set(dyeR);
  dyeG0.set(dyeG);
  dyeB0.set(dyeB);
  advectFluid(0, dyeR, dyeR0, fU, fV, dt);
  advectFluid(0, dyeG, dyeG0, fU, fV, dt);
  advectFluid(0, dyeB, dyeB0, fU, fV, dt);
}

function sampleFluidDye(px, py) {
  const uNorm = Math.max(0, Math.min(1, (px - gridStartX) / Math.max(1, gridPixelW)));
  const vNorm = Math.max(0, Math.min(1, (py - gridStartY) / Math.max(1, gridPixelH)));
  const fx = 1 + uNorm * (FLUID_N - 1);
  const fy = 1 + vNorm * (FLUID_N - 1);
  const i0 = fx | 0;
  const j0 = fy | 0;
  const i1 = Math.min(FLUID_N + 1, i0 + 1);
  const j1 = Math.min(FLUID_N + 1, j0 + 1);
  const sx = fx - i0;
  const sy = fy - j0;

  const w00 = (1 - sx) * (1 - sy);
  const w10 = sx * (1 - sy);
  const w01 = (1 - sx) * sy;
  const w11 = sx * sy;

  const k00 = fIdx(i0, j0);
  const k10 = fIdx(i1, j0);
  const k01 = fIdx(i0, j1);
  const k11 = fIdx(i1, j1);

  return [
    w00 * dyeR[k00] + w10 * dyeR[k10] + w01 * dyeR[k01] + w11 * dyeR[k11],
    w00 * dyeG[k00] + w10 * dyeG[k10] + w01 * dyeG[k01] + w11 * dyeG[k11],
    w00 * dyeB[k00] + w10 * dyeB[k10] + w01 * dyeB[k01] + w11 * dyeB[k11]
  ];
}

// ── Physics Helpers ───────────────────────────────────────
function dropRippleAtCell(cx, cy, strength = 1.6) {
  const radius = Math.max(2, Math.round(3 * state.force));
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx <= 0 || nx >= cols - 1 || ny <= 0 || ny >= rows - 1) continue;
      const dist = Math.hypot(dx, dy);
      if (dist <= radius) {
        const falloff = 1 - dist / (radius + 0.1);
        wavePrev[ny * cols + nx] += strength * falloff * state.force;
      }
    }
  }
}

function injectPointerInteraction() {
  if (pointer.x < 0) return;

  const cellW = state.cellSize * 0.66;
  const cellH = state.cellSize;
  const c = Math.round((pointer.x - gridStartX) / cellW);
  const r = Math.round((pointer.y - gridStartY) / cellH);
  const speed = Math.hypot(pointer.vx, pointer.vy);

  if (state.mode === 'water') {
    if (pointer.down || speed > 3.5) {
      dropRippleAtCell(c, r, pointer.down ? 1.55 : 0.75);
      if (pointer.down) playPlink(320 + Math.random() * 260);
    }
  } else if (state.mode === 'curtain') {
    if (pointer.down || speed > 0.4) {
      const grabRadius = (pointer.down ? 115 : 85) * state.force;
      const strength = pointer.down ? 0.65 : 0.32;
      const cvx = Math.max(-18, Math.min(18, pointer.vx));
      const cvy = Math.max(-18, Math.min(18, pointer.vy));
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        if (cell.pinned) continue;
        const dx = cell.x - pointer.x;
        const dy = cell.y - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < grabRadius) {
          const w = Math.pow(1 - d / grabRadius, 2);
          const sx = cvx * w * strength;
          const sy = cvy * w * strength;
          cell.x += sx;
          cell.y += sy;
          // Dampen Verlet history so touch/center hover glides like silk without wobble spikes
          cell.oldX += sx * 0.65;
          cell.oldY += sy * 0.65;
        }
      }
    }
  } else if (state.mode === 'fluid') {
    if (pointer.down || speed > 1.2) {
      const uNorm = (pointer.x - gridStartX) / Math.max(1, gridPixelW);
      const vNorm = (pointer.y - gridStartY) / Math.max(1, gridPixelH);
      if (uNorm >= 0 && uNorm <= 1 && vNorm >= 0 && vNorm <= 1) {
        const fi = Math.max(1, Math.min(FLUID_N, Math.round(1 + uNorm * (FLUID_N - 1))));
        const fj = Math.max(1, Math.min(FLUID_N, Math.round(1 + vNorm * (FLUID_N - 1))));
        const splatR = 3;
        const clampedVx = Math.max(-35, Math.min(35, pointer.vx));
        const clampedVy = Math.max(-35, Math.min(35, pointer.vy));
        const fxForce = clampedVx * 0.042 * state.force;
        const fyForce = clampedVy * 0.042 * state.force;

        for (let dj = -splatR; dj <= splatR; dj++) {
          for (let di = -splatR; di <= splatR; di++) {
            const ni = fi + di;
            const nj = fj + dj;
            if (ni < 1 || ni > FLUID_N || nj < 1 || nj > FLUID_N) continue;
            const d2 = di * di + dj * dj;
            const w = Math.exp(-d2 / (splatR * 1.1));
            const k = fIdx(ni, nj);
            fU[k] = Math.max(-3.0, Math.min(3.0, fU[k] + fxForce * w));
            fV[k] = Math.max(-3.0, Math.min(3.0, fV[k] + fyForce * w));

            // Extreme vibrant glow in the exact local colors of the hovered area
            const or = origR[k];
            const og = origG[k];
            const ob = origB[k];
            const avg = (or + og + ob) / 3;
            const sat = 1.65;
            const vr = Math.max(0.05, avg + (or - avg) * sat);
            const vg = Math.max(0.05, avg + (og - avg) * sat);
            const vb = Math.max(0.05, avg + (ob - avg) * sat);
            const glowGain = 1 + Math.min(1.35, (speed * 0.035 + (pointer.down ? 0.65 : 0.3)) * w * state.force);
            const liftAmt = 0.24 * w * state.force;
            dyeR[k] = Math.min(2.4, Math.max(dyeR[k], vr) * glowGain + liftAmt * (vr + 0.25));
            dyeG[k] = Math.min(2.4, Math.max(dyeG[k], vg) * glowGain + liftAmt * (vg + 0.25));
            dyeB[k] = Math.min(2.4, Math.max(dyeB[k], vb) * glowGain + liftAmt * (vb + 0.25));
          }
        }
        if (pointer.down && speed > 7) playPlink(240 + Math.min(speed * 8, 300));
      }
    }
  } else if (state.mode === 'magnet') {
    if (pointer.down || speed > 1.5) {
      const rad = 85 * state.force;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const dx = cell.x - pointer.x;
        const dy = cell.y - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.001 && d < rad) {
          const falloff = Math.pow(1 - d / rad, 1.2);
          const angle = cell.seed * Math.PI * 2;
          const power = (pointer.down ? 9 : 4.5) * state.force * falloff;
          const nx = dx / d;
          const ny = dy / d;
          cell.vx += (nx * 0.7 + Math.cos(angle) * 0.6) * power + pointer.vx * 0.18 * falloff;
          cell.vy += (ny * 0.7 + Math.sin(angle) * 0.6) * power + pointer.vy * 0.18 * falloff;
        }
      }
    }
  } else if (state.mode === 'melt') {
    if (pointer.down || speed > 1.2) {
      const rad = 60 * state.force;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const dx = cell.x - pointer.x;
        const dy = cell.y - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < rad) {
          const w = 1 - d / rad;
          cell.heat = Math.min(1.5, cell.heat + w * (pointer.down ? 0.5 : 0.25) * state.force);
        }
      }
    }
  } else if (state.mode === 'orbit') {
    const rad = 180 * state.force;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const dx = pointer.x - cell.x;
      const dy = pointer.y - cell.y;
      const d = Math.hypot(dx, dy);
      if (d > 2 && d < rad) {
        const falloff = 1 - d / rad;
        // Gravity toward center + Keplerian orbital swirl around it
        const gravity = (pointer.down ? 3.2 : 1.4) * falloff * state.force;
        const orbitalSpeed = (pointer.down ? 4.8 : 2.6) * Math.sqrt(falloff) * state.force;
        const nx = dx / d;
        const ny = dy / d;
        cell.vx += nx * gravity - ny * orbitalSpeed;
        cell.vy += ny * gravity + nx * orbitalSpeed;
      }
    }
  } else if (state.mode === 'fire') {
    if (pointer.down || speed > 2.5) {
      const rad = Math.max(2, Math.round(3 * state.force));
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const nx = c + dx;
          const ny = r + dy;
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
          if (Math.hypot(dx, dy) <= rad) {
            const cell = cells[ny * cols + nx];
            if (cell.lum > 0.05) {
              cell.fire = Math.max(cell.fire, 1.0);
              cell.burned = Math.min(cell.burned, 0.2);
            }
          }
        }
      }
      if (pointer.down) playPlink(180 + Math.random() * 140);
    }
  } else if (state.mode === 'glitch') {
    if (pointer.down || speed > 1.5) {
      const bandH = 48 * state.force;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const dy = Math.abs(cell.homeY - pointer.y);
        if (dy < bandH) {
          const w = 1 - dy / bandH;
          cell.glitch = Math.min(1.0, cell.glitch + w * (pointer.down ? 0.65 : 0.3) * state.force);
        }
      }
    }
  } else if (state.mode === 'cmatrix') {
    if (pointer.down || speed > 2.5) {
      if (c >= 0 && c < cols && r >= 0 && r < rows) {
        for (let k = -2; k <= 2; k++) {
          const nc = c + k;
          if (nc >= 0 && nc < cols && Math.random() < 0.5) {
            rainDrops.push({
              col: nc,
              row: Math.max(0, r - 2),
              speed: 0.30 + Math.random() * 0.35,
              len: 8 + Math.floor(Math.random() * 10)
            });
          }
        }
        if (rainDrops.length > cols * 1.1) rainDrops.splice(0, rainDrops.length - cols);
      }
    }
  } else if (state.mode === 'rain') {
    if (pointer.down) {
      // High-pressure water hose spray from cursor + storm burst
      for (let i = 0; i < 10; i++) {
        const spread = (Math.random() - 0.5) * 4.2;
        const jetVx = Math.max(-14, Math.min(14, pointer.vx * 0.45)) + spread;
        const jetVy = Math.max(-8, Math.min(18, pointer.vy * 0.45)) + 8 + Math.random() * 6;
        blueRain.push({
          x: pointer.x + (Math.random() - 0.5) * 10,
          y: pointer.y + (Math.random() - 0.5) * 10,
          vx: jetVx * state.force,
          vy: jetVy * state.force,
          len: 14 + Math.random() * 10,
          hose: true
        });
      }
      // Also call a storm burst from the sky
      for (let i = 0; i < 4; i++) {
        blueRain.push({
          x: Math.random() * (state.width + 80),
          y: -15 - Math.random() * 25,
          vx: -2.6 * state.force,
          vy: (14 + Math.random() * 6) * state.force,
          len: 16 + Math.random() * 10,
          hose: false
        });
      }
      if (Math.random() < 0.25) playPlink(380 + Math.random() * 240);
    }
  } else if (state.mode === 'freeze') {
    if (pointer.down || speed > 1.2) {
      const rad = 75 * state.force;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const dx = cell.homeX - pointer.x;
        const dy = cell.homeY - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < rad) {
          const w = 1 - d / rad;
          cell.frost = Math.min(1.0, cell.frost + w * (pointer.down ? 0.55 : 0.28) * state.force);
        }
      }
    }
  } else if (state.mode === 'wind') {
    if (pointer.down || speed > 1.2) {
      const gustRad = (pointer.down ? 140 : 100) * state.force;
      const gvx = Math.max(-22, Math.min(22, pointer.vx)) * 0.28 * state.force;
      const gvy = Math.max(-22, Math.min(22, pointer.vy)) * 0.28 * state.force;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const dx = cell.x - pointer.x;
        const dy = cell.y - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < gustRad) {
          const w = Math.pow(1 - d / gustRad, 1.5);
          cell.vx += (gvx + Math.cos(cell.seed * 6.28) * 0.8) * w;
          cell.vy += (gvy + Math.sin(cell.seed * 6.28) * 0.8) * w;
        }
      }
    }
  } else if (state.mode === 'firework') {
    if (pointer.down && Math.random() < 0.18) {
      launchFirework(
        40 + Math.random() * Math.max(40, state.width - 80),
        70 + Math.random() * Math.max(80, state.height * 0.48)
      );
    }
  } else if (state.mode === 'antifirework') {
    if (pointer.down && Math.random() < 0.14) {
      spawnInkBurst(
        60 + Math.random() * Math.max(40, state.width - 120),
        80 + Math.random() * Math.max(80, state.height * 0.55)
      );
    }
  } else if (state.mode === 'lightning') {
    if ((pointer.down || speed > 2.5) && Math.random() < (pointer.down ? 0.55 : 0.25)) {
      spawnLightningBolt(pointer.x, pointer.y);
    }
  } else if (state.mode === 'kaleidoscope') {
    if (pointer.down || speed > 1.2) {
      kaleidoBlend = Math.min(1.0, kaleidoBlend + (pointer.down ? 0.03 : 0.018));
      // Horizontal slide spins, vertical slide flings the zoom tunnel in/out
      kaleidoSpin += Math.max(-0.05, Math.min(0.05, pointer.vx * 0.0016 * state.force));
      kaleidoZoomVel = Math.max(-0.06, Math.min(0.06, kaleidoZoomVel - pointer.vy * 0.00045 * state.force));
    }
  } else if (state.mode === 'sand') {
    if (pointer.down || speed > 1.5) {
      const rad = 52 * state.force;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        if (cell.sand === 1 && cell.lum > 0.08) {
          const dx = cell.x - pointer.x;
          const dy = cell.y - pointer.y;
          if (Math.hypot(dx, dy) < rad) {
            cell.sand = 0;
            cell.vx = (Math.random() - 0.5) * 2.5 + pointer.vx * 0.12;
            cell.vy = Math.random() * 1.5;
          }
        }
      }
    }
  }
}

function stepPhysics(time, dtScale) {
  injectPointerInteraction();

  if (state.mode === 'water') {
    const damping = 0.974;
    for (let r = 1; r < rows - 1; r++) {
      const rowOff = r * cols;
      for (let c = 1; c < cols - 1; c++) {
        const idx = rowOff + c;
        const val =
          (waveCurr[idx - 1] +
            waveCurr[idx + 1] +
            waveCurr[idx - cols] +
            waveCurr[idx + cols]) *
            0.5 -
          wavePrev[idx];
        wavePrev[idx] = val * damping;
      }
    }
    const tmp = waveCurr;
    waveCurr = wavePrev;
    wavePrev = tmp;
  } else if (state.mode === 'curtain') {
    const cellW = state.cellSize * 0.66;
    const cellH = state.cellSize;
    const wind = Math.sin(time * 0.0014) * 0.04 * state.force * dtScale;

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.pinned) {
        cell.x = cell.homeX;
        cell.y = cell.homeY;
        continue;
      }
      const vx = (cell.x - cell.oldX) * 0.905;
      const vy = (cell.y - cell.oldY) * 0.905;
      cell.oldX = cell.x;
      cell.oldY = cell.y;
      cell.x += vx + wind + (cell.homeX - cell.x) * 0.012 * dtScale;
      cell.y += vy + 0.035 * dtScale + (cell.homeY - cell.y) * 0.022 * dtScale;
    }

    for (let iter = 0; iter < 5; iter++) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = cells[r * cols + c];
          if (c < cols - 1) solveConstraint(a, cells[r * cols + (c + 1)], cellW);
          if (r < rows - 1) solveConstraint(a, cells[(r + 1) * cols + c], cellH);
        }
      }
    }
  } else if (state.mode === 'fluid') {
    stepFluidGrid(0.016 * dtScale);

    // Gently restore swirled fluid dye back toward the original image (faster for live camera)
    const heal = (state.sourceType === 'webcam' ? 0.075 : 0.007) * dtScale;
    for (let i = 0; i < FLUID_SIZE; i++) {
      dyeR[i] += (origR[i] - dyeR[i]) * heal;
      dyeG[i] += (origG[i] - dyeG[i]) * heal;
      dyeB[i] += (origB[i] - dyeB[i]) * heal;
    }
  } else if (state.mode === 'magnet') {
    // Permanent scatter with friction and soft screen bounds
    const damp = Math.pow(0.92, dtScale);
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      cell.vx *= damp;
      cell.vy *= damp;
      cell.x += cell.vx * dtScale;
      cell.y += cell.vy * dtScale;
      if (cell.x < 8) { cell.x = 8; cell.vx *= -0.5; }
      if (cell.x > state.width - 8) { cell.x = state.width - 8; cell.vx *= -0.5; }
      if (cell.y < 60) { cell.y = 60; cell.vy *= -0.5; }
      if (cell.y > state.height - 12) { cell.y = state.height - 12; cell.vy *= -0.5; }
    }
  } else if (state.mode === 'orbit') {
    // Weak home spring while pointer is active so particles can orbit around cursor
    const spring = pointer.x >= 0 ? 0.015 : 0.075;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      cell.vx = cell.vx * 0.91 + (cell.homeX - cell.x) * spring * dtScale;
      cell.vy = cell.vy * 0.91 + (cell.homeY - cell.y) * spring * dtScale;
      cell.x += cell.vx * dtScale;
      cell.y += cell.vy * dtScale;
    }
  } else if (state.mode === 'melt') {
    // Melted cells drip downward and stay where they cool (no elastic snap-back)
    const damp = Math.pow(0.90, dtScale);
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.heat > 0.01) {
        const dripSpeed = (1.5 + Math.abs(cell.seed) * 1.5) * cell.heat * state.force;
        cell.vy = cell.vy * damp + dripSpeed * 0.35 * dtScale;
        cell.vx = cell.vx * damp + Math.sin(time * 0.004 + cell.seed * 6.28) * 0.14 * cell.heat * dtScale;
        cell.heat = Math.max(0, cell.heat - 0.012 * dtScale);
      } else {
        cell.vx *= damp;
        cell.vy *= damp;
      }
      cell.x += cell.vx * dtScale;
      cell.y = Math.min(state.height - 12, cell.y + cell.vy * dtScale);
    }
  } else if (state.mode === 'fire') {
    // Cellular fire spread (upward & outward)
    const spreadChance = 0.085 * state.force * dtScale;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const cell = cells[idx];
        if (cell.fire > 0.25) {
          const neighbors = [
            r > 0 ? (r - 1) * cols + c : -1,
            r > 0 && c > 0 ? (r - 1) * cols + (c - 1) : -1,
            r > 0 && c < cols - 1 ? (r - 1) * cols + (c + 1) : -1,
            c > 0 ? r * cols + (c - 1) : -1,
            c < cols - 1 ? r * cols + (c + 1) : -1,
            r < rows - 1 ? (r + 1) * cols + c : -1
          ];
          for (let n = 0; n < neighbors.length; n++) {
            const ni = neighbors[n];
            if (ni < 0) continue;
            const nb = cells[ni];
            if (nb.fire === 0 && nb.burned < 0.7 && nb.lum > 0.06) {
              const upBias = n < 3 ? 1.5 : 0.75;
              if (Math.random() < spreadChance * upBias) {
                nb.fire = 0.9 + Math.random() * 0.2;
              }
            }
          }
          cell.fire = Math.max(0, cell.fire - 0.018 * dtScale);
          cell.burned = Math.min(1.0, cell.burned + 0.012 * dtScale);
          cell.y -= (0.4 + Math.random() * 0.6) * cell.fire * dtScale;
          cell.x += Math.sin(time * 0.015 + cell.seed * 12) * 0.35 * cell.fire * dtScale;
        }
      }
    }
  } else if (state.mode === 'glitch') {
    // Permanent horizontal scanline tear until Reset
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.glitch > 0.01) {
        const band = Math.floor(cell.homeY / 16);
        const tear = Math.sin(band * 4.7 + cell.seed * 0.4) * 26 * cell.glitch * state.force;
        cell.x = cell.homeX + tear;
        cell.y = cell.homeY + Math.cos(band * 2.3) * 2.5 * cell.glitch;
      } else {
        cell.x = cell.homeX;
        cell.y = cell.homeY;
      }
    }
  } else if (state.mode === 'cmatrix') {
    // Decay rainLit glow
    for (let i = 0; i < cells.length; i++) {
      cells[i].rainLit *= Math.pow(0.92, dtScale);
      if (cells[i].rainLit > 0.2 && Math.random() < 0.08 * dtScale) {
        cells[i].matrixChar = Math.floor(Math.random() * 32);
      }
    }
    // Advance CMatrix columns
    for (let i = 0; i < rainDrops.length; i++) {
      const d = rainDrops[i];
      d.row += d.speed * state.force * dtScale;
      const headR = Math.floor(d.row);
      for (let t = 0; t < d.len; t++) {
        const rr = headR - t;
        if (rr >= 0 && rr < rows) {
          const val = t === 0 ? 1.3 : Math.max(0, 1 - t / d.len) * 0.85;
          const cell = cells[rr * cols + d.col];
          if (val > cell.rainLit) cell.rainLit = val;
        }
      }
      if (headR - d.len > rows) {
        d.row = -Math.random() * 8;
        d.col = Math.floor(Math.random() * cols);
      }
    }
  } else if (state.mode === 'rain') {
    const cellW = state.cellSize * 0.66;
    const cellH = state.cellSize;
    const spawnCount = Math.max(2, Math.round(4 * state.force));
    for (let s = 0; s < spawnCount; s++) {
      if (blueRain.length < 180) {
        blueRain.push({
          x: Math.random() * (state.width + 80),
          y: -15 - Math.random() * 30,
          vx: -1.1 * state.force,
          vy: (11 + Math.random() * 5) * state.force,
          len: 12 + Math.random() * 10
        });
      }
    }

    // Permanent wet & erosion state (no elastic snap-back until Reset)
    const damp = Math.pow(0.88, dtScale);
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      cell.vx *= damp;
      cell.vy *= damp;
      cell.x = Math.max(8, Math.min(state.width - 8, cell.x + cell.vx * dtScale));
      cell.y = Math.min(state.height - 12, cell.y + cell.vy * dtScale);
    }

    // Update falling raindrops & collide with ASCII sand / umbrella / floor
    for (let i = blueRain.length - 1; i >= 0; i--) {
      const d = blueRain[i];
      if (d.hose) d.vy += 0.35 * dtScale; // gravity arc on hose spray
      d.x += d.vx * dtScale;
      d.y += d.vy * dtScale;

      // Hover umbrella deflection (only for sky rain)
      if (!d.hose && pointer.x >= 0 && !pointer.down) {
        const dx = d.x - pointer.x;
        const dy = d.y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 42 && dist > 0.1) {
          d.vx += (dx / dist) * 2.4;
          d.vy *= 0.85;
          if (Math.random() < 0.35) {
            splashes.push({ x: d.x, y: d.y, vx: (dx / dist) * 2.5, vy: -1.5 - Math.random() * 1.5, life: 1.0 });
          }
        }
      }

      // Check collision with ASCII "sand" cell
      const cc = Math.round((d.x - gridStartX) / cellW);
      const rr = Math.round((d.y - gridStartY) / cellH);
      let hit = false;
      if (cc >= 0 && cc < cols && rr >= 0 && rr < rows) {
        const cell = cells[rr * cols + cc];
        const hitChance = d.hose ? 0.85 : cell.lum * 0.42;
        if (cell.lum > 0.14 && Math.random() < hitChance) {
          hit = true;
          cell.wet = 1.0;
          const washPower = d.hose ? 3.8 : 1.2;
          cell.vy += washPower * state.force;
          cell.vx += (d.hose ? d.vx * 0.4 : (Math.random() - 0.5) * 1.6) * state.force;
          // Wet immediate neighbors permanently
          if (cc > 0) cells[rr * cols + cc - 1].wet = Math.max(cells[rr * cols + cc - 1].wet, 0.75);
          if (cc < cols - 1) cells[rr * cols + cc + 1].wet = Math.max(cells[rr * cols + cc + 1].wet, 0.75);

          const splashN = d.hose ? 4 : 3;
          for (let k = 0; k < splashN; k++) {
            splashes.push({
              x: d.x,
              y: d.y,
              vx: (Math.random() - 0.5) * (d.hose ? 6.5 : 4.5),
              vy: -1.8 - Math.random() * (d.hose ? 3.8 : 2.8),
              life: 1.0
            });
          }
          if (Math.random() < 0.08) playPlink(520 + Math.random() * 320);
        }
      }

      // Floor splash
      if (!hit && d.y >= state.height - 12) {
        hit = true;
        for (let k = 0; k < 2; k++) {
          splashes.push({
            x: d.x,
            y: state.height - 12,
            vx: (Math.random() - 0.5) * 3.5,
            vy: -1.5 - Math.random() * 2.2,
            life: 1.0
          });
        }
      }

      if (hit || d.x < -30 || d.y > state.height + 20) {
        blueRain.splice(i, 1);
      }
    }

    // Update bouncing splash droplets
    for (let i = splashes.length - 1; i >= 0; i--) {
      const sp = splashes[i];
      sp.vy += 0.28 * dtScale;
      sp.x += sp.vx * dtScale;
      sp.y += sp.vy * dtScale;
      sp.life -= 0.055 * dtScale;
      if (sp.life <= 0) splashes.splice(i, 1);
    }
  } else if (state.mode === 'freeze') {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.frost > 0.01) {
        cell.frost = Math.max(0, cell.frost - 0.0025 * dtScale);
        cell.x = cell.homeX + Math.sin(cell.seed * 40) * cell.frost * 1.4;
        cell.y = cell.homeY + Math.cos(cell.seed * 40) * cell.frost * 1.4;
      } else {
        cell.x = cell.homeX;
        cell.y = cell.homeY;
      }
    }
  } else if (state.mode === 'shockwave') {
    // Expand shockwaves and blast cells along wavefront
    for (let s = shockwaves.length - 1; s >= 0; s--) {
      const sw = shockwaves[s];
      sw.r += 9.5 * state.force * dtScale;
      const band = 26 * state.force;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const dx = cell.x - sw.x;
        const dy = cell.y - sw.y;
        const d = Math.hypot(dx, dy);
        const diff = Math.abs(d - sw.r);
        if (diff < band && d > 0.1) {
          const push = (1 - diff / band) * sw.strength * (1 - sw.r / sw.maxR) * dtScale;
          cell.vx += (dx / d) * push;
          cell.vy += (dy / d) * push;
        }
      }
      if (sw.r > sw.maxR) shockwaves.splice(s, 1);
    }
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      cell.vx = cell.vx * 0.88 + (cell.homeX - cell.x) * 0.075 * dtScale;
      cell.vy = cell.vy * 0.88 + (cell.homeY - cell.y) * 0.075 * dtScale;
      cell.x += cell.vx * dtScale;
      cell.y += cell.vy * dtScale;
    }
  } else if (state.mode === 'pinball') {
    const cellW = state.cellSize * 0.66;
    const cellH = state.cellSize;
    const damp = Math.pow(0.92, dtScale);

    // Update blasted sand cells
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.sand === 0) {
        cell.vx *= damp;
        cell.vy *= damp;
        cell.x += cell.vx * dtScale;
        cell.y += cell.vy * dtScale;
      }
    }

    // Update flying balls
    for (let b = pinball.balls.length - 1; b >= 0; b--) {
      const ball = pinball.balls[b];
      ball.vy += 0.16 * dtScale; // subtle gravity arc
      ball.x += ball.vx * dtScale;
      ball.y += ball.vy * dtScale;

      // Wall bounce
      if (ball.x < 10) { ball.x = 10; ball.vx = Math.abs(ball.vx) * 0.82; }
      if (ball.x > state.width - 10) { ball.x = state.width - 10; ball.vx = -Math.abs(ball.vx) * 0.82; }
      if (ball.y < 64) { ball.y = 64; ball.vy = Math.abs(ball.vy) * 0.82; }

      // Sand collision: carve/blast ASCII sand grains in ball radius
      const cCenter = Math.round((ball.x - gridStartX) / cellW);
      const rCenter = Math.round((ball.y - gridStartY) / cellH);
      const hitR = 2;
      let hits = 0;
      for (let dr = -hitR; dr <= hitR; dr++) {
        for (let dc = -hitR; dc <= hitR; dc++) {
          const nc = cCenter + dc;
          const nr = rCenter + dr;
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const cell = cells[nr * cols + nc];
          if (cell.sand === 1 && cell.lum > 0.14) {
            const dx = cell.x - ball.x;
            const dy = cell.y - ball.y;
            const d = Math.hypot(dx, dy);
            if (d < ball.r + state.cellSize * 0.6) {
              cell.sand = 0;
              const nx = d > 0.1 ? dx / d : Math.cos(cell.seed * 6.28);
              const ny = d > 0.1 ? dy / d : Math.sin(cell.seed * 6.28);
              cell.vx = nx * 6 + ball.vx * 0.35;
              cell.vy = ny * 6 + ball.vy * 0.35;
              hits++;
            }
          }
        }
      }
      if (hits > 0) {
        const drag = Math.max(0.75, 1 - hits * 0.045);
        ball.vx *= drag;
        ball.vy *= drag;
        playPlink(260 + Math.min(hits * 30, 240));
      }

      // Check goal!
      if (Math.hypot(ball.x - pinball.goal.x, ball.y - pinball.goal.y) < ball.r + pinball.goal.r) {
        pinball.score++;
        showToast(`Target reached! Score: ${pinball.score}`);
        playPlink(660);
        spawnPinballGoal();
        pinball.balls.splice(b, 1);
        continue;
      }

      // Remove out-of-bounds or stalled balls
      if (ball.y > state.height + 20 || (Math.hypot(ball.vx, ball.vy) < 0.25 && ball.y > state.height - 60)) {
        pinball.balls.splice(b, 1);
      }
    }
  } else if (state.mode === 'wind') {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      // Traveling breeze wave across space (not uniform whole-image shift)
      const wave = Math.sin(time * 0.0022 - cell.homeX * 0.012 + cell.homeY * 0.006);
      const flutter = Math.sin(time * 0.005 + cell.seed * 12) * 0.35;
      const ambientX = (wave * 0.28 + flutter * 0.15) * state.force;
      const ambientY = Math.cos(time * 0.0018 + cell.homeX * 0.01) * 0.12 * state.force;
      cell.vx = cell.vx * 0.89 + ambientX * dtScale + (cell.homeX - cell.x) * 0.055 * dtScale;
      cell.vy = cell.vy * 0.89 + ambientY * dtScale + (cell.homeY - cell.y) * 0.055 * dtScale;
      cell.x += cell.vx * dtScale;
      cell.y += cell.vy * dtScale;
    }
  } else if (state.mode === 'pulse') {
    const ox = pulseOrigin.x >= 0 ? pulseOrigin.x : state.width * 0.5;
    const oy = pulseOrigin.y >= 0 ? pulseOrigin.y : state.height * 0.5;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const dx = cell.homeX - ox;
      const dy = cell.homeY - oy;
      const d = Math.hypot(dx, dy) || 1;
      const wave = Math.sin(d * 0.045 - time * 0.006 * state.force);
      const offset = wave * 5.5 * state.force;
      cell.x = cell.homeX + (dx / d) * offset;
      cell.y = cell.homeY + (dy / d) * offset;
      cell.heat = Math.max(0, wave); // reuse heat for pulse crest glow
    }
  } else if (state.mode === 'sand') {
    const floorY = state.height - 14;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.sand === 0) {
        if (cell.y < floorY - Math.abs(cell.seed) * 18) {
          cell.vy = Math.min(14, cell.vy + 0.35 * state.force * dtScale);
          cell.vx *= Math.pow(0.96, dtScale);
          cell.x += cell.vx * dtScale;
          cell.y = Math.min(floorY - Math.abs(cell.seed) * 18, cell.y + cell.vy * dtScale);
        } else {
          cell.vx = 0;
          cell.vy = 0;
        }
      }
    }
  } else if (state.mode === 'firework') {
    // Launch rockets upward toward target point
    for (let i = fwRockets.length - 1; i >= 0; i--) {
      const rk = fwRockets[i];
      rk.x += rk.vx * dtScale;
      rk.y += rk.vy * dtScale;
      rk.vy += 0.14 * dtScale;
      if (rk.y <= rk.targetY || rk.vy >= 0) {
        // Explode!
        const sparkN = 52;
        for (let s = 0; s < sparkN; s++) {
          const ang = (s / sparkN) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
          const spd = (2.5 + Math.random() * 5.5) * state.force;
          fwSparks.push({
            x: rk.x,
            y: rk.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            r: rk.r,
            g: rk.g,
            b: rk.b,
            life: 1.0
          });
        }
        // Illuminate & blast nearby ASCII cells
        const blastR = 120 * state.force;
        for (let c = 0; c < cells.length; c++) {
          const cell = cells[c];
          const dx = cell.x - rk.x;
          const dy = cell.y - rk.y;
          const d = Math.hypot(dx, dy);
          if (d < blastR) {
            const w = 1 - d / blastR;
            cell.fwGlow = Math.max(cell.fwGlow, w * 1.4);
            cell.fwR = rk.r;
            cell.fwG = rk.g;
            cell.fwB = rk.b;
            if (d > 1) {
              cell.vx += (dx / d) * w * 6.5 * state.force;
              cell.vy += (dy / d) * w * 6.5 * state.force;
            }
          }
        }
        playPlink(460 + Math.random() * 240);
        fwRockets.splice(i, 1);
      }
    }

    for (let i = fwSparks.length - 1; i >= 0; i--) {
      const sp = fwSparks[i];
      sp.vy += 0.12 * dtScale;
      sp.vx *= Math.pow(0.965, dtScale);
      sp.vy *= Math.pow(0.965, dtScale);
      sp.x += sp.vx * dtScale;
      sp.y += sp.vy * dtScale;
      sp.life -= 0.02 * dtScale;
      if (sp.life <= 0) fwSparks.splice(i, 1);
    }

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      // Gradual fade so 5-6 fireworks linger before normalizing
      cell.fwGlow *= Math.pow(0.992, dtScale);
      cell.vx = cell.vx * 0.87 + (cell.homeX - cell.x) * 0.065 * dtScale;
      cell.vy = cell.vy * 0.87 + (cell.homeY - cell.y) * 0.065 * dtScale;
      cell.x += cell.vx * dtScale;
      cell.y += cell.vy * dtScale;
    }
  } else if (state.mode === 'antifirework') {
    // Giedi Prime (Dune 2) ink-blots falling & blooming in clear liquid
    const cellW = state.cellSize * 0.66;
    const cellH = state.cellSize;
    for (let i = voidBursts.length - 1; i >= 0; i--) {
      const vb = voidBursts[i];
      vb.vy += 0.028 * dtScale; // ink sinks slowly like in liquid
      vb.vx *= Math.pow(0.90, dtScale); // strong fluid drag
      vb.vy *= Math.pow(0.90, dtScale);
      vb.x += vb.vx * dtScale;
      vb.y += vb.vy * dtScale;
      vb.r += 0.14 * state.force * dtScale; // ink cloud blooms as it settles
      vb.life -= 0.011 * dtScale;

      // Suck light out of ASCII cells along the ink blot (mobile-friendly cap)
      if (vb.life > 0.25) {
        const cc = Math.round((vb.x - gridStartX) / cellW);
        const rr = Math.round((vb.y - gridStartY) / cellH);
        const rad = Math.min(2, Math.max(1, Math.round(vb.r / state.cellSize)));
        for (let dr = -rad; dr <= rad; dr++) {
          for (let dc = -rad; dc <= rad; dc++) {
            const nc = cc + dc;
            const nr = rr + dr;
            if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
            const d2 = dc * dc + dr * dr;
            if (d2 <= rad * rad) {
              const cell = cells[nr * cols + nc];
              const falloff = 1 - Math.sqrt(d2) / (rad + 0.5);
              cell.voidInk = Math.min(1.0, cell.voidInk + 0.35 * falloff);
            }
          }
        }
      }
      if (vb.life <= 0) voidBursts.splice(i, 1);
    }
    for (let i = 0; i < cells.length; i++) {
      cells[i].voidInk *= Math.pow(0.991, dtScale);
      cells[i].x = cells[i].homeX;
      cells[i].y = cells[i].homeY;
    }
  } else if (state.mode === 'lightning') {
    for (let i = lightningBolts.length - 1; i >= 0; i--) {
      lightningBolts[i].life -= 0.085 * dtScale;
      if (lightningBolts[i].life <= 0) lightningBolts.splice(i, 1);
    }
    for (let i = 0; i < cells.length; i++) {
      cells[i].boltGlow *= Math.pow(0.86, dtScale);
      cells[i].x = cells[i].homeX;
      cells[i].y = cells[i].homeY;
    }
  } else if (state.mode === 'lens') {
    const shadowR = 26 * state.force;

    if (blackHole.phase === 'idle') {
      // Stage 1: Pure Relativistic Gravitational Lensing + Kerr Frame-Dragging on Hover
      const hasPtr = pointer.x >= 0;
      const lx = pointer.x;
      const ly = pointer.y;
      const rE = 46 * state.force;
      const hoverShadow = 19 * state.force;

      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        cell.consumed = false;
        cell.bhPlane = 0;
        cell.bhFront = 0;
        if (!hasPtr) {
          cell.x += (cell.homeX - cell.x) * 0.18 * dtScale;
          cell.y += (cell.homeY - cell.y) * 0.18 * dtScale;
          cell.heat = 0;
          continue;
        }
        const dx = cell.homeX - lx;
        const dy = cell.homeY - ly;
        const d = Math.hypot(dx, dy);
        if (d < hoverShadow * 0.72) {
          cell.heat = -1; // inside event horizon shadow
          cell.x = cell.homeX;
          cell.y = cell.homeY;
        } else if (d < rE * 3.8) {
          // Real Schwarzschild Einstein deflection + subtle Kerr spin twist
          const rLensed = 0.5 * (d + Math.sqrt(d * d + 4 * rE * rE));
          const twist = (rE * 0.55) / (d + 14);
          const ang = Math.atan2(dy, dx) + twist;
          const tx = lx + Math.cos(ang) * rLensed;
          const ty = ly + Math.sin(ang) * rLensed;
          cell.x += (tx - cell.x) * 0.32 * dtScale;
          cell.y += (ty - cell.y) * 0.32 * dtScale;
          const ringProx = Math.max(0, 1 - Math.abs(rLensed - rE * 1.06) / (rE * 0.85));
          cell.heat = ringProx * ringProx * 0.95;
        } else {
          cell.x += (cell.homeX - cell.x) * 0.22 * dtScale;
          cell.y += (cell.homeY - cell.y) * 0.22 * dtScale;
          cell.heat = 0;
        }
      }
    } else if (blackHole.phase === 'devour') {
      // Stage 2: 3D Relativistic Gargantua Accretion Disk & Total Collapse
      if (pointer.down && pointer.x >= 0) {
        blackHole.x += (pointer.x - blackHole.x) * 0.14 * dtScale;
        blackHole.y += (pointer.y - blackHole.y) * 0.14 * dtScale;
      }
      const cx = blackHole.x;
      const cy = blackHole.y;

      blackHole.mass += (0.0038 + Math.min(1.2, blackHole.mass) * 0.0085) * state.force * dtScale;
      const maxDiag = Math.hypot(state.width, state.height);
      const captureWave = shadowR * 2.4 + Math.pow(Math.min(1.5, blackHole.mass), 1.2) * maxDiag * 1.1;

      let aliveCount = 0;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        if (cell.consumed) continue;

        // Smooth capture from flat 2D image into 3D tilted accretion disk
        if (cell.bhR < captureWave) {
          const capRate = (0.022 + Math.min(1.5, blackHole.mass) * 0.038) * dtScale;
          cell.bhPlane = Math.min(1, cell.bhPlane + capRate);
        }

        if (cell.bhPlane > 0.005) {
          const effR = Math.max(shadowR * 0.9, cell.bhR);
          // Keplerian differential angular velocity (inner disk spins dramatically faster)
          const omega = (0.028 + 2.5 / Math.pow(effR, 0.68)) * state.force * (0.4 + 0.6 * cell.bhPlane);
          cell.bhTheta += omega * dtScale;

          // Relativistic radial infall accelerating near ISCO / photon sphere
          const infall = (0.5 + blackHole.mass * 4.6 + 48 / Math.pow(effR, 0.75)) * state.force * cell.bhPlane;
          cell.bhR -= infall * dtScale;

          if (cell.bhR <= shadowR * 0.94) {
            cell.consumed = true;
            cell.heat = -1;
            continue;
          }

          // 3D Gargantua Projection + General-Relativistic Light Bending (continuous at limbs!)
          const cosT = Math.cos(cell.bhTheta);
          const sinT = Math.sin(cell.bhTheta);
          const diskX = cell.bhR * cosT;
          let diskY;

          if (sinT >= 0) {
            // Foreground equatorial disk slicing across the front of the black shadow
            diskY = cell.bhR * sinT * 0.19;
            cell.bhFront = cell.bhPlane > 0.55 ? 1 : 0;
          } else {
            // Far-side disk gravitationally lensed into upper & lower photon arches around shadow
            const behind = -sinT;
            const archR = shadowR * 1.07 + Math.max(0, cell.bhR - shadowR) * 0.34;
            const signY = cell.seed >= 0 ? -1 : 1;
            diskY = signY * behind * archR;
            cell.bhFront = 0;
          }

          // Subtle -4 deg monumental framing angle (no wobble or pulsation)
          const rotX = diskX * 0.997 - diskY * 0.07;
          const rotY = diskX * 0.07 + diskY * 0.997;

          const ease = cell.bhPlane * cell.bhPlane * (3 - 2 * cell.bhPlane);
          cell.x = cell.homeX * (1 - ease) + (cx + rotX) * ease;
          cell.y = cell.homeY * (1 - ease) + (cy + rotY) * ease;

          // Relativistic Doppler beaming (approaching left side blazing white-gold, receding right warm amber)
          const prox = Math.max(0, Math.min(1, 1 - (cell.bhR - shadowR) / (shadowR * 5.5)));
          const doppler = 1.0 - cosT * 0.48;
          cell.heat = cell.bhPlane * (0.18 + Math.pow(prox, 1.45) * 1.35) * doppler;
        }
        aliveCount++;
      }

      // Sleek gravitational UI collapse (radial warp + blur into singularity, zero cartoon spin)
      const uiProgress = Math.max(0, Math.min(1, (blackHole.mass - 0.65) / 1.15));
      const uiPull = uiProgress * uiProgress * uiProgress;
      const applyUiCollapse = (el) => {
        if (!el) return;
        if (uiPull > 0.005) {
          const rect = el.getBoundingClientRect();
          const ox = rect.left + rect.width * 0.5 - (el._bhTx || 0);
          const oy = rect.top + rect.height * 0.5 - (el._bhTy || 0);
          const tx = (cx - ox) * uiPull;
          const ty = (cy - oy) * uiPull;
          el._bhTx = tx;
          el._bhTy = ty;
          el.style.transform = `translate(${tx}px, ${ty}px) scale(${1 - uiPull * 0.96})`;
          el.style.filter = `blur(${(uiPull * 7).toFixed(1)}px)`;
          el.style.opacity = String(Math.max(0, 1 - uiPull * 1.05));
        } else {
          el._bhTx = 0;
          el._bhTy = 0;
          el.style.transform = '';
          el.style.filter = '';
          el.style.opacity = '';
        }
      };
      applyUiCollapse(topBar);
      if (studioPanel && !studioPanel.classList.contains('collapsed')) {
        applyUiCollapse(studioPanel);
      }

      if (aliveCount === 0 || blackHole.mass >= 3.2) {
        for (let i = 0; i < cells.length; i++) cells[i].consumed = true;
        if (topBar) topBar.style.opacity = '0';
        if (studioPanel && !studioPanel.classList.contains('collapsed')) studioPanel.style.opacity = '0';
        if (gl) gl.clearColor(0, 0, 0, 1);
        blackHole.phase = 'implode';
        blackHole.implode = 1.0;
        playPlink(180);
      }
    } else if (blackHole.phase === 'implode') {
      // Stage 3: Dying photon ring contracts to a single pinpoint and vanishes
      blackHole.implode = Math.max(0, blackHole.implode - 0.042 * dtScale);
      if (blackHole.implode <= 0) {
        blackHole.phase = 'void';
        blackHole.voidTimer = 0;
      }
    } else if (blackHole.phase === 'void') {
      // Stage 4: Total pitch-black silence
      blackHole.voidTimer += dtScale;
      if (blackHole.voidTimer > 88) {
        blackHole.phase = 'rebirth';
        blackHole.rebirth = 0;
        if (gl) gl.clearColor(0.027, 0.035, 0.055, 1.0);
        for (let i = 0; i < cells.length; i++) {
          const cell = cells[i];
          cell.consumed = false;
          cell.bhPlane = 0;
          cell.bhFront = 0;
          cell.heat = 0;
          cell.x = cell.homeX;
          cell.y = cell.homeY;
        }
        if (topBar) {
          topBar._bhTx = 0;
          topBar._bhTy = 0;
          topBar.style.transform = '';
          topBar.style.filter = '';
          topBar.style.opacity = '0';
        }
        if (studioPanel) {
          studioPanel._bhTx = 0;
          studioPanel._bhTy = 0;
          studioPanel.style.transform = '';
          studioPanel.style.filter = '';
          if (!studioPanel.classList.contains('collapsed')) studioPanel.style.opacity = '0';
        }
      }
    } else if (blackHole.phase === 'rebirth') {
      // Stage 5: Smooth materialization back from darkness
      blackHole.rebirth = Math.min(1, blackHole.rebirth + 0.024 * dtScale);
      const op = String(blackHole.rebirth);
      if (topBar) topBar.style.opacity = op;
      if (studioPanel && !studioPanel.classList.contains('collapsed')) studioPanel.style.opacity = op;
      if (blackHole.rebirth >= 1) {
        resetBlackHoleUI();
      }
    }
  } else if (state.mode === 'kaleidoscope') {
    kaleidoTime += dtScale;
    kaleidoSpin = kaleidoSpin * Math.pow(0.97, dtScale) + 0.006 * (1 - Math.pow(0.97, dtScale));
    kaleidoAngle += kaleidoSpin * kaleidoBlend * state.force * dtScale;

    // Endless zoom journey: drifts in & out, bounces softly at the limits, keeps its momentum from flings
    if (kaleidoBlend > 0.01) {
      kaleidoLogZoom += kaleidoZoomVel * dtScale;
      if (kaleidoLogZoom > 1.7) { kaleidoLogZoom = 1.7; kaleidoZoomVel = -Math.abs(kaleidoZoomVel); }
      if (kaleidoLogZoom < -1.6) { kaleidoLogZoom = -1.6; kaleidoZoomVel = Math.abs(kaleidoZoomVel); }
      const idleDrift = 0.0035 * (kaleidoZoomVel >= 0 ? 1 : -1);
      kaleidoZoomVel += (idleDrift - kaleidoZoomVel) * 0.03 * dtScale;
      kaleidoZoom = Math.exp(kaleidoLogZoom);
    }
    for (let i = 0; i < cells.length; i++) {
      cells[i].x = cells[i].homeX;
      cells[i].y = cells[i].homeY;
    }
  }

  pointer.vx *= 0.45;
  pointer.vy *= 0.45;
}

function solveConstraint(a, b, restLen) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const diff = (dist - restLen) / dist;
  if (a.pinned && b.pinned) return;
  if (a.pinned) {
    b.x -= dx * diff;
    b.y -= dy * diff;
  } else if (b.pinned) {
    a.x += dx * diff;
    a.y += dy * diff;
  } else {
    const half = diff * 0.5;
    a.x += dx * half;
    a.y += dy * half;
    b.x -= dx * half;
    b.y -= dy * half;
  }
}

// ── Rendering (Single WebGL Draw Call) ────────────────────
let lastFrameTime = performance.now();

function renderFrame(time) {
  const dtMs = Math.min(34, Math.max(4, time - lastFrameTime));
  lastFrameTime = time;
  const dtScale = dtMs / 16.667;

  if (state.sourceType === 'webcam' && state.webcamVideo && state.webcamVideo.readyState >= 2) {
    sampleSourcePixels();
  }

  stepPhysics(time, dtScale);

  const ramp = getActiveRamp();
  const rampLen = ramp.length;
  const palette = PALETTES[state.colorKey];
  const isCustomWord = state.rampKey === 'custom';

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const cell = cells[idx];
      const out = idx * 6;

      let drawX = cell.x;
      let drawY = cell.y;
      let rCol = cell.r;
      let gCol = cell.g;
      let bCol = cell.b;
      let lum = cell.lum;
      let lumBoost = 0;

      if (state.mode === 'water' && r > 0 && r < rows - 1 && c > 0 && c < cols - 1) {
        const gx = waveCurr[idx - 1] - waveCurr[idx + 1];
        const gy = waveCurr[idx - cols] - waveCurr[idx + cols];
        drawX += gx * 9 * state.force;
        drawY += gy * 9 * state.force;
        lumBoost = Math.max(-0.2, Math.min(0.45, waveCurr[idx] * 0.25));
        lum = Math.max(0, Math.min(1, lum + lumBoost));
      } else if (state.mode === 'fluid') {
        const [fr, fg, fb] = sampleFluidDye(cell.homeX, cell.homeY);
        rCol = fr;
        gCol = fg;
        bCol = fb;
        lum = Math.max(0, Math.min(1, 0.299 * rCol + 0.587 * gCol + 0.114 * bCol));
      } else if (state.mode === 'fire') {
        if (cell.fire > 0.02) {
          const f = cell.fire;
          rCol = Math.min(1.3, 1.15 * f + 0.25);
          gCol = Math.min(1.1, f * f * 0.95);
          bCol = Math.max(0, (f - 0.65) * 2.2);
          lum = Math.max(lum, Math.min(1, 0.35 + f * 0.65));
        } else if (cell.burned > 0.05) {
          const ash = 1 - cell.burned * 0.82;
          rCol *= ash;
          gCol *= ash * 0.85;
          bCol *= ash * 0.75;
          lum *= ash;
        }
      } else if (state.mode === 'glitch' && cell.glitch > 0.05) {
        lum = Math.min(1, lum + cell.glitch * 0.35);
        if (Math.abs(cell.seed) > 0.55) {
          rCol = Math.min(1.25, rCol * 1.35);
          bCol = Math.min(1.25, bCol * 1.25);
        }
      } else if (state.mode === 'cmatrix') {
        if (cell.rainLit > 0.05) {
          const isHead = cell.rainLit > 1.0;
          rCol = isHead ? 0.88 : 0.08 * cell.rainLit;
          gCol = isHead ? 1.25 : Math.min(1.15, 0.25 + cell.rainLit * 0.95);
          bCol = isHead ? 0.92 : 0.25 * cell.rainLit;
          lum = Math.max(lum * 0.4, Math.min(1, cell.rainLit * 0.95));
        } else {
          // Subtle dark green silhouette of original image behind CMatrix
          rCol *= 0.08;
          gCol = gCol * 0.28 + lum * 0.14;
          bCol *= 0.08;
          lum *= 0.65;
        }
      } else if (state.mode === 'rain' && cell.wet > 0.04) {
        const w = cell.wet;
        rCol = rCol * (1 - w * 0.35) + 0.15 * w;
        gCol = gCol * (1 - w * 0.15) + 0.55 * w;
        bCol = Math.min(1.25, bCol * (1 - w * 0.1) + 0.95 * w);
        lum = Math.min(1, lum + w * 0.25);
      } else if (state.mode === 'freeze' && cell.frost > 0.03) {
        const f = cell.frost;
        rCol = rCol * (1 - f * 0.55) + 0.65 * f;
        gCol = gCol * (1 - f * 0.25) + 0.92 * f;
        bCol = bCol * (1 - f * 0.1) + 1.05 * f;
        lum = Math.min(1, lum + f * 0.35);
      } else if (state.mode === 'shockwave') {
        const spd = Math.hypot(cell.vx, cell.vy);
        if (spd > 0.6) lum = Math.min(1, lum + Math.min(0.4, spd * 0.04));
      } else if (state.mode === 'pulse' && cell.heat > 0.1) {
        lum = Math.min(1, lum + cell.heat * 0.25);
      } else if (state.mode === 'pinball' && cell.sand === 0) {
        rCol *= 0.22;
        gCol *= 0.22;
        bCol *= 0.22;
        lum *= 0.25;
      } else if (state.mode === 'firework' && cell.fwGlow > 0.03) {
        const g = cell.fwGlow;
        rCol = Math.min(2.2, rCol + cell.fwR * g * 1.4);
        gCol = Math.min(2.2, gCol + cell.fwG * g * 1.4);
        bCol = Math.min(2.2, bCol + cell.fwB * g * 1.4);
        lum = Math.min(1, lum + g * 0.55);
      } else if (state.mode === 'antifirework' && cell.voidInk > 0.02) {
        // Suck light out of the image's own colors
        const inkSuck = 1 - cell.voidInk;
        rCol *= inkSuck;
        gCol *= inkSuck;
        bCol *= inkSuck;
        lum = Math.max(0.01, lum * inkSuck);
      } else if (state.mode === 'lightning' && cell.boltGlow > 0.03) {
        const b = cell.boltGlow;
        rCol = Math.min(2.2, rCol + 0.45 * b);
        gCol = Math.min(2.3, gCol + 0.95 * b);
        bCol = Math.min(2.5, bCol + 1.45 * b);
        lum = Math.min(1, lum + b * 0.65);
      } else if (state.mode === 'lens') {
        if (cell.consumed || cell.heat < 0) {
          rCol = 0; gCol = 0; bCol = 0; lum = 0;
        } else if (blackHole.phase === 'devour') {
          // 3D depth occlusion: shadow sphere blocks background cells, while foreground disk passes in front!
          const shadowR = 26 * state.force;
          const distToCenter = Math.hypot(drawX - blackHole.x, drawY - blackHole.y);
          if (distToCenter < shadowR && cell.bhFront < 0.5) {
            rCol = 0; gCol = 0; bCol = 0; lum = 0;
          } else if (cell.heat > 0.03) {
            // Relativistic plasma palette: warm amber outer disk -> searing white-gold inner photon sphere
            const e = cell.heat;
            const hot = Math.max(0, e - 0.75);
            rCol = Math.min(2.4, rCol * (1 - Math.min(0.7, e * 0.5)) + e * 1.35 + hot * 0.7);
            gCol = Math.min(2.3, gCol * (1 - Math.min(0.7, e * 0.5)) + e * 0.88 + hot * 0.9);
            bCol = Math.min(2.2, bCol * (1 - Math.min(0.7, e * 0.5)) + e * 0.35 + hot * 1.1);
            lum = Math.min(1, lum + e * 0.55);
          }
        } else if (blackHole.phase === 'rebirth') {
          const rb = blackHole.rebirth * blackHole.rebirth;
          rCol *= rb;
          gCol *= rb;
          bCol *= rb;
          lum *= rb;
        } else if (cell.heat > 0.04) {
          // Hover Einstein ring highlight
          const e = cell.heat;
          rCol = Math.min(2.1, rCol * (1 + e * 0.8) + 0.45 * e);
          gCol = Math.min(2.0, gCol * (1 + e * 0.7) + 0.35 * e);
          bCol = Math.min(1.9, bCol * (1 + e * 0.6) + 0.2 * e);
          lum = Math.min(1, lum + e * 0.4);
        }
      } else if (state.mode === 'kaleidoscope' && kaleidoBlend > 0.005) {
        const cx = kaleidoCenter.x >= 0 ? kaleidoCenter.x : gridStartX + gridPixelW * 0.5;
        const cy = kaleidoCenter.y >= 0 ? kaleidoCenter.y : gridStartY + gridPixelH * 0.5;
        const dx = cell.homeX - cx;
        const dy = cell.homeY - cy;
        const distPx = Math.hypot(dx, dy);
        const dist = distPx / kaleidoZoom;
        const origAng = Math.atan2(dy, dx);

        // Breathing swirl twist: the further from the center, the more the pattern spirals
        const twist = Math.sin(kaleidoTime * 0.012) * 0.0062 * distPx * kaleidoBlend;
        let foldAng = origAng + kaleidoAngle + twist;
        const sector = (Math.PI * 2) / kaleidoSectors;
        foldAng = ((foldAng % sector) + sector) % sector;
        if (foldAng > sector * 0.5) foldAng = sector - foldAng;

        // Progressive morph from full image (kaleidoBlend=0) to infinite mirror-tiled mandala (1)
        const ang = origAng + (foldAng - origAng) * kaleidoBlend;
        const sx = cx + Math.cos(ang) * dist;
        const sy = cy + Math.sin(ang) * dist;
        const rawC = Math.round((sx - gridStartX) / (state.cellSize * 0.66));
        const rawR = Math.round((sy - gridStartY) / state.cellSize);

        const pC = Math.max(1, (cols - 1) * 2);
        const pR = Math.max(1, (rows - 1) * 2);
        let mC = ((rawC % pC) + pC) % pC;
        let mR = ((rawR % pR) + pR) % pR;
        const sc = mC >= cols ? pC - mC : mC;
        const sr = mR >= rows ? pR - mR : mR;

        const src = cells[sr * cols + sc];
        rCol = rCol * (1 - kaleidoBlend) + src.r * kaleidoBlend;
        gCol = gCol * (1 - kaleidoBlend) + src.g * kaleidoBlend;
        bCol = bCol * (1 - kaleidoBlend) + src.b * kaleidoBlend;
        lum = lum * (1 - kaleidoBlend) + src.lum * kaleidoBlend;

        // Psychedelic hue waves rolling outward + pulsing brightness rings
        const wave = distPx * 0.021 - kaleidoTime * 0.045;
        const hueAmt = 0.34 * kaleidoBlend;
        rCol = Math.min(2.2, Math.max(0, rCol * (1 + hueAmt * Math.sin(wave))));
        gCol = Math.min(2.2, Math.max(0, gCol * (1 + hueAmt * Math.sin(wave + 2.094))));
        bCol = Math.min(2.2, Math.max(0, bCol * (1 + hueAmt * Math.sin(wave + 4.188))));
        const ring = 0.5 + 0.5 * Math.sin(distPx * 0.055 - kaleidoTime * 0.09);
        lum = Math.min(1, lum * (1 + 0.28 * ring * kaleidoBlend));
        const glow = 1 + 0.35 * ring * kaleidoBlend;
        rCol *= glow;
        gCol *= glow;
        bCol *= glow;
      }

      let charIdx = -1;

      if (state.mode === 'glitch' && cell.glitch > 0.2 && Math.abs(cell.seed) > 0.5) {
        charIdx = Math.floor(Math.abs(cell.seed) * rampLen) % rampLen;
      } else if (state.mode === 'cmatrix' && cell.rainLit > 0.12) {
        charIdx = cell.matrixChar % rampLen;
      } else if (isCustomWord) {
        if (lum >= 0.05) charIdx = idx % rampLen;
      } else if (lum >= 0.02) {
        charIdx = Math.min(rampLen - 1, Math.floor(lum * (rampLen - 1)));
        if (ramp[charIdx] === ' ') charIdx = -1;
      }

      instanceData[out] = drawX;
      instanceData[out + 1] = drawY;

      if (palette) {
        const intensity = 0.28 + lum * 0.85;
        instanceData[out + 2] = (palette[0] / 255) * intensity;
        instanceData[out + 3] = (palette[1] / 255) * intensity;
        instanceData[out + 4] = (palette[2] / 255) * intensity;
      } else {
        const boost = 1 + Math.max(0, lumBoost * 0.9);
        instanceData[out + 2] = Math.min(2.5, rCol * boost);
        instanceData[out + 3] = Math.min(2.5, gCol * boost);
        instanceData[out + 4] = Math.min(2.5, bCol * boost);
      }

      instanceData[out + 5] = charIdx;
    }
  }

  if (gl) {
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, instanceData, gl.DYNAMIC_DRAW);

    const stride = 24;
    gl.enableVertexAttribArray(loc.aPos);
    gl.vertexAttribPointer(loc.aPos, 2, gl.FLOAT, false, stride, 0);

    gl.enableVertexAttribArray(loc.aColor);
    gl.vertexAttribPointer(loc.aColor, 3, gl.FLOAT, false, stride, 8);

    gl.enableVertexAttribArray(loc.aChar);
    gl.vertexAttribPointer(loc.aChar, 1, gl.FLOAT, false, stride, 20);

    gl.uniform2f(loc.uResolution, state.width, state.height);

    // Pass 1: Crisp glyphs + soft cell color backing
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(loc.uGlowPass, 0.0);
    gl.uniform1f(loc.uPointSize, state.cellSize * 1.28 * state.dpr);
    gl.drawArrays(gl.POINTS, 0, cells.length);

    // Pass 2: Additive wide neon bloom for fluid plumes, fire, and highlights
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.uniform1f(loc.uGlowPass, 1.0);
    gl.uniform1f(loc.uPointSize, state.cellSize * 2.8 * state.dpr);
    gl.drawArrays(gl.POINTS, 0, cells.length);
  }

  renderHud(time);
  requestAnimationFrame(renderFrame);
}

function renderHud(time) {
  hudCtx.clearRect(0, 0, state.width, state.height);

  if (state.mode === 'rain') {
    hudCtx.save();
    hudCtx.lineCap = 'round';
    hudCtx.strokeStyle = 'rgba(96, 165, 250, 0.78)';
    hudCtx.lineWidth = 1.5;
    hudCtx.beginPath();
    for (let i = 0; i < blueRain.length; i++) {
      const d = blueRain[i];
      hudCtx.moveTo(d.x, d.y);
      hudCtx.lineTo(d.x - d.vx * 0.9, d.y - d.len);
    }
    hudCtx.stroke();

    for (let i = 0; i < splashes.length; i++) {
      const sp = splashes[i];
      hudCtx.fillStyle = `rgba(147, 197, 253, ${Math.max(0, sp.life * 0.9)})`;
      hudCtx.beginPath();
      hudCtx.arc(sp.x, sp.y, 1.6, 0, Math.PI * 2);
      hudCtx.fill();
    }
    hudCtx.restore();
  }

  if (state.mode === 'firework') {
    hudCtx.save();
    for (const rk of fwRockets) {
      hudCtx.fillStyle = `rgb(${Math.round(rk.r * 255)}, ${Math.round(rk.g * 255)}, ${Math.round(rk.b * 255)})`;
      hudCtx.beginPath();
      hudCtx.arc(rk.x, rk.y, 3, 0, Math.PI * 2);
      hudCtx.fill();
    }
    for (const sp of fwSparks) {
      hudCtx.fillStyle = `rgba(${Math.round(sp.r * 255)}, ${Math.round(sp.g * 255)}, ${Math.round(sp.b * 255)}, ${Math.max(0, sp.life)})`;
      hudCtx.beginPath();
      hudCtx.arc(sp.x, sp.y, 2.2, 0, Math.PI * 2);
      hudCtx.fill();
    }
    hudCtx.restore();
  }

  if (state.mode === 'antifirework') {
    // Fast solid-circle ink blots (zero per-droplet radial gradients for 60fps mobile)
    hudCtx.save();
    for (let i = 0; i < voidBursts.length; i++) {
      const vb = voidBursts[i];
      hudCtx.fillStyle = `rgba(3, 4, 6, ${0.82 * vb.life})`;
      hudCtx.beginPath();
      hudCtx.arc(vb.x, vb.y, vb.r, 0, Math.PI * 2);
      hudCtx.fill();
    }
    hudCtx.restore();
  }

  if (state.mode === 'lens' && blackHole.phase === 'implode') {
    // Only during the final 0.4s Hawking collapse: a dying pinpoint of light shrinking into pure void
    const r = 26 * state.force * blackHole.implode * blackHole.implode;
    if (r > 0.3) {
      hudCtx.save();
      hudCtx.strokeStyle = `rgba(255, 236, 195, ${blackHole.implode * 0.85})`;
      hudCtx.lineWidth = Math.max(0.8, 1.8 * blackHole.implode);
      hudCtx.beginPath();
      hudCtx.arc(blackHole.x, blackHole.y, r, 0, Math.PI * 2);
      hudCtx.stroke();
      hudCtx.restore();
    }
  }

  if (state.mode === 'lightning') {
    hudCtx.save();
    hudCtx.lineCap = 'round';
    hudCtx.lineJoin = 'round';
    for (let i = 0; i < lightningBolts.length; i++) {
      const bolt = lightningBolts[i];
      hudCtx.strokeStyle = `rgba(186, 230, 253, ${Math.max(0, bolt.life)})`;
      hudCtx.lineWidth = 2.2 * bolt.life;
      hudCtx.beginPath();
      hudCtx.moveTo(bolt.pts[0].x, bolt.pts[0].y);
      for (let p = 1; p < bolt.pts.length; p++) {
        hudCtx.lineTo(bolt.pts[p].x, bolt.pts[p].y);
      }
      hudCtx.stroke();
    }
    hudCtx.restore();
  }

  if (state.mode === 'pinball') {
    // Pulsing Target Goal
    const pulse = 1 + Math.sin(time * 0.006) * 0.12;
    hudCtx.save();
    hudCtx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
    hudCtx.lineWidth = 2;
    hudCtx.beginPath();
    hudCtx.arc(pinball.goal.x, pinball.goal.y, pinball.goal.r * pulse, 0, Math.PI * 2);
    hudCtx.stroke();

    hudCtx.fillStyle = 'rgba(56, 189, 248, 0.2)';
    hudCtx.fill();

    // Launcher dot
    hudCtx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    hudCtx.beginPath();
    hudCtx.arc(pinball.launcher.x, pinball.launcher.y, 6, 0, Math.PI * 2);
    hudCtx.fill();

    // Slingshot aim line while dragging anywhere on screen
    if (pinball.aiming) {
      const dx = pinball.dragStartX - pinball.aimX;
      const dy = pinball.dragStartY - pinball.aimY;
      const len = Math.hypot(dx, dy);
      if (len > 4) {
        // Pull indicator at touch point
        hudCtx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        hudCtx.lineWidth = 1.5;
        hudCtx.beginPath();
        hudCtx.moveTo(pinball.dragStartX, pinball.dragStartY);
        hudCtx.lineTo(pinball.aimX, pinball.aimY);
        hudCtx.stroke();

        // Aimed trajectory vector from launcher
        const scale = Math.min(220, len * 2.1);
        const nx = dx / len;
        const ny = dy / len;
        hudCtx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        hudCtx.setLineDash([6, 5]);
        hudCtx.lineWidth = 2;
        hudCtx.beginPath();
        hudCtx.moveTo(pinball.launcher.x, pinball.launcher.y);
        hudCtx.lineTo(pinball.launcher.x + nx * scale, pinball.launcher.y + ny * scale);
        hudCtx.stroke();
        hudCtx.setLineDash([]);
      }
    }

    // Active balls
    for (const ball of pinball.balls) {
      hudCtx.fillStyle = '#ffffff';
      hudCtx.shadowColor = '#38bdf8';
      hudCtx.shadowBlur = 12;
      hudCtx.beginPath();
      hudCtx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      hudCtx.fill();
    }
    hudCtx.restore();
  }
}

// ── Image & Webcam Loading ────────────────────────────────
function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Please choose a valid image file');
    return;
  }
  stopWebcam();
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    state.loadedImage = img;
    state.sourceType = 'image';
    rebuildGrid();
    showToast('Image converted to Living ASCII');
  };
  img.src = url;
}

function stopWebcam() {
  if (state.webcamStream) {
    state.webcamStream.getTracks().forEach((t) => t.stop());
    state.webcamStream = null;
  }
  if (state.webcamVideo) {
    state.webcamVideo.srcObject = null;
    state.webcamVideo = null;
  }
  webcamBtn.classList.remove('active');
}

async function toggleWebcam() {
  if (state.sourceType === 'webcam') {
    stopWebcam();
    state.sourceType = state.loadedImage ? 'image' : 'preset';
    rebuildGrid();
    showToast('Webcam stopped');
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('Webcam not supported in this browser');
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.srcObject = stream;
    await video.play();

    state.webcamStream = stream;
    state.webcamVideo = video;
    state.sourceType = 'webcam';
    webcamBtn.classList.add('active');
    rebuildGrid();
    showToast('Live webcam active');
  } catch (err) {
    showToast('Could not access webcam');
  }
}

// ── Export Actions ────────────────────────────────────────
function copyAsciiText() {
  const ramp = getActiveRamp();
  const rampLen = ramp.length;
  const isCustomWord = state.rampKey === 'custom';
  const lines = [];

  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const lum = cells[r * cols + c].lum;
      if (isCustomWord) {
        line += lum < 0.08 ? ' ' : ramp[(r * cols + c) % rampLen];
      } else {
        line += ramp[Math.min(rampLen - 1, Math.floor(lum * (rampLen - 1)))];
      }
    }
    lines.push(line);
  }

  navigator.clipboard.writeText(lines.join('\n')).then(
    () => showToast('ASCII art copied to clipboard'),
    () => showToast('Clipboard permission denied')
  );
}

function savePng() {
  const link = document.createElement('a');
  link.download = `living-ascii-${state.mode}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  showToast('Saved PNG snapshot');
}

// ── Event Listeners ───────────────────────────────────────
function handleResize() {
  state.width = window.innerWidth;
  state.height = window.innerHeight;
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.floor(state.width * state.dpr);
  canvas.height = Math.floor(state.height * state.dpr);
  hudCanvas.width = Math.floor(state.width * state.dpr);
  hudCanvas.height = Math.floor(state.height * state.dpr);
  hudCtx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  if (gl) gl.viewport(0, 0, canvas.width, canvas.height);

  rebuildGrid();
}

window.addEventListener('resize', handleResize);

function launchFirework(targetX, targetY) {
  const hue = Math.random() * Math.PI * 2;
  const rCol = 0.6 + 0.4 * Math.sin(hue);
  const gCol = 0.6 + 0.4 * Math.sin(hue + 2.094);
  const bCol = 0.6 + 0.4 * Math.sin(hue + 4.188);
  const startX = targetX + (Math.random() - 0.5) * 90;
  const startY = state.height - 10;
  const dy = Math.min(-60, targetY - startY);
  const speedY = -Math.sqrt(2 * 0.14 * Math.abs(dy));
  const frames = Math.max(14, Math.abs(speedY) / 0.14);
  fwRockets.push({
    x: startX,
    y: startY,
    vx: (targetX - startX) / frames,
    vy: speedY,
    targetY,
    r: rCol,
    g: gCol,
    b: bCol
  });
  playPlink(320);
}

function spawnInkBurst(x, y) {
  // 14 irregular ink-blots per burst, capped at 56 active blots for 60fps mobile
  const count = 14;
  for (let t = 0; t < count; t++) {
    const cluster = Math.floor(t / 2) * (Math.PI * 2 / 7);
    const ang = cluster + (Math.random() - 0.5) * 0.65;
    const spd = (1.8 + Math.random() * 7.8) * state.force;
    voidBursts.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 0.4,
      r: 7 + Math.random() * 11,
      life: 0.85 + Math.random() * 0.35
    });
  }
  if (voidBursts.length > 56) voidBursts.splice(0, voidBursts.length - 56);
  playPlink(110);
}

function spawnLightningBolt(x, y) {
  const ang = Math.random() * Math.PI * 2;
  const dist = (70 + Math.random() * 130) * state.force;
  const endX = x + Math.cos(ang) * dist;
  const endY = y + Math.sin(ang) * dist;
  const segs = 7;
  const pts = [{ x, y }];
  const cellW = state.cellSize * 0.66;
  const cellH = state.cellSize;

  for (let s = 1; s <= segs; s++) {
    const t = s / segs;
    const jx = (s < segs ? (Math.random() - 0.5) * 28 * state.force : 0);
    const jy = (s < segs ? (Math.random() - 0.5) * 28 * state.force : 0);
    const px = x + (endX - x) * t + jx;
    const py = y + (endY - y) * t + jy;
    pts.push({ x: px, y: py });

    const cc = Math.round((px - gridStartX) / cellW);
    const rr = Math.round((py - gridStartY) / cellH);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nc = cc + dc;
        const nr = rr + dr;
        if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) {
          cells[nr * cols + nc].boltGlow = Math.min(1.5, cells[nr * cols + nc].boltGlow + 0.9);
        }
      }
    }
  }
  lightningBolts.push({ pts, life: 1.0 });
  if (lightningBolts.length > 18) lightningBolts.shift();
  playPlink(640 + Math.random() * 260);
}

canvas.addEventListener('pointerdown', (e) => {
  // On mobile, touching the canvas auto-collapses the drawer so it never blocks play
  if (isMobileViewport() && !studioPanel.classList.contains('collapsed')) {
    studioPanel.classList.add('collapsed');
    togglePanelBtn.setAttribute('aria-expanded', 'false');
  }

  pointer.down = true;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.prevX = e.clientX;
  pointer.prevY = e.clientY;
  pointer.shift = e.shiftKey || e.button === 2;
  canvas.setPointerCapture(e.pointerId);

  if (state.mode === 'shockwave') {
    shockwaves.push({
      x: e.clientX,
      y: e.clientY,
      r: 4,
      maxR: Math.hypot(state.width, state.height) * 0.65,
      strength: 12 * state.force
    });
    playPlink(150);
  } else if (state.mode === 'pulse') {
    pulseOrigin.x = e.clientX;
    pulseOrigin.y = e.clientY;
    playPlink(300);
  } else if (state.mode === 'firework') {
    launchFirework(e.clientX, e.clientY);
  } else if (state.mode === 'antifirework') {
    spawnInkBurst(e.clientX, e.clientY);
  } else if (state.mode === 'lightning') {
    spawnLightningBolt(e.clientX, e.clientY);
    spawnLightningBolt(e.clientX, e.clientY);
  } else if (state.mode === 'kaleidoscope') {
    // Every tap: new center, new symmetry, and a random fling of spin + zoom for a fresh pattern
    kaleidoCenter.x = e.clientX;
    kaleidoCenter.y = e.clientY;
    const choices = [5, 6, 7, 8, 9, 10, 12, 16];
    kaleidoSectors = choices[Math.floor(Math.random() * choices.length)];
    kaleidoSpin += (Math.random() < 0.5 ? -1 : 1) * (0.03 + Math.random() * 0.05);
    kaleidoZoomVel = (Math.random() < 0.5 ? -1 : 1) * (0.018 + Math.random() * 0.03);
    kaleidoBlend = Math.max(0.35, kaleidoBlend);
    playPlink(380 + kaleidoSectors * 22);
  } else if (state.mode === 'lens') {
    if (blackHole.phase === 'void') {
      calmPhysics();
    } else if (blackHole.phase === 'idle') {
      igniteBlackHole(e.clientX, e.clientY);
    }
  } else if (state.mode === 'pinball') {
    pinball.aiming = true;
    pinball.dragStartX = e.clientX;
    pinball.dragStartY = e.clientY;
    pinball.aimX = e.clientX;
    pinball.aimY = e.clientY;
  }
});

canvas.addEventListener('pointermove', (e) => {
  pointer.prevX = pointer.x < 0 ? e.clientX : pointer.x;
  pointer.prevY = pointer.y < 0 ? e.clientY : pointer.y;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.vx = pointer.x - pointer.prevX;
  pointer.vy = pointer.y - pointer.prevY;
  pointer.shift = e.shiftKey;

  if (pinball.aiming) {
    pinball.aimX = e.clientX;
    pinball.aimY = e.clientY;
  }
});

window.addEventListener('pointerup', () => {
  if (state.mode === 'pinball' && pinball.aiming) {
    const dx = pinball.dragStartX - pinball.aimX;
    const dy = pinball.dragStartY - pinball.aimY;
    const len = Math.hypot(dx, dy);
    if (len > 8) {
      const speed = Math.min(24, len * 0.22) * state.force;
      pinball.balls.push({
        x: pinball.launcher.x,
        y: pinball.launcher.y,
        vx: (dx / len) * speed,
        vy: (dy / len) * speed,
        r: 7
      });
      playPlink(420);
    }
    pinball.aiming = false;
  }
  pointer.down = false;
});

canvas.addEventListener('pointerleave', () => {
  pointer.x = -9999;
  pointer.y = -9999;
  pointer.down = false;
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropOverlay.classList.add('visible');
});

window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) dropOverlay.classList.remove('visible');
});

window.addEventListener('drop', (e) => {
  e.preventDefault();
  dropOverlay.classList.remove('visible');
  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
    loadImageFile(e.dataTransfer.files[0]);
  }
});

uploadBtn.addEventListener('click', () => uploadInput.click());
uploadInput.addEventListener('change', (e) => {
  if (e.target.files && e.target.files[0]) loadImageFile(e.target.files[0]);
});

presetBtn.addEventListener('click', () => {
  stopWebcam();
  state.sourceType = 'preset';
  state.presetIndex = state.presetIndex >= PRESET_NAMES.length - 1 ? 2 : state.presetIndex + 1;
  rebuildGrid();
  showToast(`Artwork: ${PRESET_NAMES[state.presetIndex]}`);
});

webcamBtn.addEventListener('click', toggleWebcam);

soundBtn.addEventListener('click', () => {
  state.soundEnabled = !state.soundEnabled;
  soundBtn.classList.toggle('active', state.soundEnabled);
  soundBtn.setAttribute('aria-pressed', String(state.soundEnabled));
  soundIconOff.hidden = state.soundEnabled;
  soundIconOn.hidden = !state.soundEnabled;
  if (state.soundEnabled) playPlink(520);
});

togglePanelBtn.addEventListener('click', () => {
  const collapsed = studioPanel.classList.toggle('collapsed');
  togglePanelBtn.setAttribute('aria-expanded', String(!collapsed));
});

closePanelBtn.addEventListener('click', () => {
  studioPanel.classList.add('collapsed');
  togglePanelBtn.setAttribute('aria-expanded', 'false');
});

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    modeButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.mode = btn.dataset.mode;
    modeHint.textContent = MODE_HINTS[state.mode];
    calmPhysics();
    if (state.mode === 'water') {
      dropRippleAtCell(Math.floor(cols * 0.5), Math.floor(rows * 0.5), 2.4);
    } else if (state.mode === 'fluid') {
      // Seed a gentle opening swirl in the center
      const mid = Math.floor(FLUID_N * 0.5);
      for (let dj = -3; dj <= 3; dj++) {
        for (let di = -3; di <= 3; di++) {
          const w = Math.exp(-(di * di + dj * dj) / 4);
          fU[fIdx(mid + di, mid + dj)] = -dj * 0.35 * w;
          fV[fIdx(mid + di, mid + dj)] = di * 0.35 * w;
        }
      }
    }
  });
});

rampSelect.addEventListener('change', () => {
  state.rampKey = rampSelect.value;
  customWordGroup.hidden = state.rampKey !== 'custom';
  rebuildGlyphAtlas();
});

customWordInput.addEventListener('input', () => {
  state.customWord = customWordInput.value;
  rebuildGlyphAtlas();
});

colorSelect.addEventListener('change', () => {
  state.colorKey = colorSelect.value;
});

densitySlider.addEventListener('input', () => {
  state.cellSize = Number(densitySlider.value);
  densityVal.textContent = `${state.cellSize}px`;
  rebuildGrid();
});

forceSlider.addEventListener('input', () => {
  state.force = Number(forceSlider.value);
  forceVal.textContent = `${state.force.toFixed(1)}x`;
});

invertBtn.addEventListener('click', () => {
  state.invert = !state.invert;
  invertBtn.classList.toggle('active', state.invert);
  invertBtn.setAttribute('aria-pressed', String(state.invert));
  sampleSourcePixels();
});

calmBtn.addEventListener('click', () => {
  calmPhysics();
  showToast('Canvas calmed');
});

copyBtn.addEventListener('click', copyAsciiText);
saveBtn.addEventListener('click', savePng);

// ── Boot ──────────────────────────────────────────────────
initWebGL();
rebuildGlyphAtlas();
handleResize();
requestAnimationFrame(renderFrame);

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
  rain: 'Digital rain cascades down (tap or swipe to trigger bursts)',
  freeze: 'Swipe to crystallize ASCII into frost shards before they thaw',
  shockwave: 'Tap anywhere to fire an expanding shockwave blast ring',
  pinball: 'Drag back anywhere & release to shoot through the ASCII sand',
  wind: 'Swipe to send directional wind gusts across the characters',
  pulse: 'Harmonic sonar waves pulse outward (tap to trigger a beat)',
  sand: 'Swipe to turn characters into falling sand that piles up'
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
  presetIndex: 0,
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

    varying vec3 vColor;
    varying float vChar;

    void main() {
      if (vChar < -0.5) discard;
      float u = (vChar + gl_PointCoord.x) / uCharCount;
      float v = gl_PointCoord.y;
      float alpha = texture2D(uAtlas, vec2(u, v)).a;
      if (alpha < 0.03) discard;

      // Subtle soft halo around luminous glyphs
      float dist = length(gl_PointCoord - vec2(0.5));
      float halo = smoothstep(0.55, 0.05, dist) * 0.14 * dot(vColor, vec3(0.3, 0.59, 0.11));
      vec3 col = vColor * alpha + vColor * halo;
      gl_FragColor = vec4(col, min(1.0, alpha + halo));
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
    uCharCount: gl.getUniformLocation(glProgram, 'uCharCount')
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
  atlasCtx.font = `700 ${Math.round(glyphSize * 0.78)}px "JetBrains Mono", monospace`;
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

// Rain / Matrix columns, Shockwaves, and Pinball game state
let rainDrops = [];
let shockwaves = [];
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
function renderPresetToCanvas(targetCtx, w, h, index) {
  targetCtx.clearRect(0, 0, w, h);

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
  for (let i = 0; i < cells.length; i++) {
    const p = i * 4;
    const r = data[p] / 255;
    const g = data[p + 1] / 255;
    const b = data[p + 2] / 255;
    const a = data[p + 3] / 255;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) * a;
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
  const count = Math.max(12, Math.floor(cols * 0.28));
  for (let i = 0; i < count; i++) {
    rainDrops.push({
      col: Math.floor(Math.random() * cols),
      row: Math.random() * rows,
      speed: 0.22 + Math.random() * 0.35,
      len: 6 + Math.floor(Math.random() * 10)
    });
  }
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
    cell.sand = 1;
  }
  shockwaves = [];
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

            // Keep image's own colors and add a luminous glow along the fluid plume
            const glowGain = 1 + Math.min(0.65, (speed * 0.02 + (pointer.down ? 0.25 : 0.08)) * w * state.force);
            dyeR[k] = Math.min(1.35, Math.max(dyeR[k], origR[k]) * glowGain);
            dyeG[k] = Math.min(1.35, Math.max(dyeG[k], origG[k]) * glowGain);
            dyeB[k] = Math.min(1.35, Math.max(dyeB[k], origB[k]) * glowGain);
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
  } else if (state.mode === 'rain') {
    if (pointer.down || speed > 2.5) {
      if (c >= 0 && c < cols && r >= 0 && r < rows) {
        for (let k = -1; k <= 1; k++) {
          const nc = c + k;
          if (nc >= 0 && nc < cols && Math.random() < 0.45) {
            rainDrops.push({
              col: nc,
              row: Math.max(0, r - 2),
              speed: 0.32 + Math.random() * 0.35,
              len: 7 + Math.floor(Math.random() * 8)
            });
          }
        }
        if (rainDrops.length > cols * 0.8) rainDrops.splice(0, rainDrops.length - Math.floor(cols * 0.8));
      }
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
    if (pointer.down || speed > 1.5) {
      windGust.vx = Math.max(-18, Math.min(18, windGust.vx + pointer.vx * 0.25 * state.force));
      windGust.vy = Math.max(-18, Math.min(18, windGust.vy + pointer.vy * 0.25 * state.force));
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
  } else if (state.mode === 'rain') {
    // Decay rainLit glow
    for (let i = 0; i < cells.length; i++) {
      cells[i].rainLit *= Math.pow(0.91, dtScale);
    }
    // Advance rain columns
    for (let i = 0; i < rainDrops.length; i++) {
      const d = rainDrops[i];
      d.row += d.speed * state.force * dtScale;
      const headR = Math.floor(d.row);
      for (let t = 0; t < d.len; t++) {
        const rr = headR - t;
        if (rr >= 0 && rr < rows) {
          const val = t === 0 ? 1.25 : Math.max(0, 1 - t / d.len) * 0.75;
          const cell = cells[rr * cols + d.col];
          if (val > cell.rainLit) cell.rainLit = val;
        }
      }
      if (headR - d.len > rows) {
        d.row = -Math.random() * 6;
        d.col = Math.floor(Math.random() * cols);
      }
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
    windGust.vx *= Math.pow(0.95, dtScale);
    windGust.vy *= Math.pow(0.95, dtScale);
    const ambientX = Math.sin(time * 0.0014) * 1.4 * state.force;
    const ambientY = Math.cos(time * 0.0011) * 0.5 * state.force;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const flutter = Math.sin(time * 0.005 + cell.homeX * 0.02 + cell.seed * 8) * 0.6;
      const gx = (windGust.vx + ambientX + flutter) * 0.16;
      const gy = (windGust.vy + ambientY) * 0.16;
      cell.vx = cell.vx * 0.88 + gx * dtScale + (cell.homeX - cell.x) * 0.06 * dtScale;
      cell.vy = cell.vy * 0.88 + gy * dtScale + (cell.homeY - cell.y) * 0.06 * dtScale;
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
      } else if (state.mode === 'rain' && cell.rainLit > 0.05) {
        const isHead = cell.rainLit > 1.0;
        rCol = isHead ? 0.85 : rCol * 0.35 + 0.05;
        gCol = Math.min(1.25, isHead ? 1.2 : gCol * 0.5 + cell.rainLit * 0.85);
        bCol = isHead ? 0.9 : bCol * 0.4 + cell.rainLit * 0.25;
        lum = Math.max(lum, Math.min(1, cell.rainLit * 0.9));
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
      }

      let charIdx = -1;

      if (state.mode === 'glitch' && cell.glitch > 0.2 && Math.abs(cell.seed) > 0.5) {
        charIdx = Math.floor(Math.abs(cell.seed) * rampLen) % rampLen;
      } else if (state.mode === 'rain' && cell.rainLit > 0.8 && Math.random() < 0.35) {
        charIdx = Math.floor(Math.random() * rampLen);
      } else if (isCustomWord) {
        if (lum >= 0.08) charIdx = idx % rampLen;
      } else if (lum >= 0.04) {
        charIdx = Math.min(rampLen - 1, Math.floor(lum * (rampLen - 1)));
        if (ramp[charIdx] === ' ') charIdx = -1;
      }

      instanceData[out] = drawX;
      instanceData[out + 1] = drawY;

      if (palette) {
        const intensity = 0.25 + lum * 0.75;
        instanceData[out + 2] = (palette[0] / 255) * intensity;
        instanceData[out + 3] = (palette[1] / 255) * intensity;
        instanceData[out + 4] = (palette[2] / 255) * intensity;
      } else {
        const boost = 1 + Math.max(0, lumBoost * 0.9);
        instanceData[out + 2] = Math.min(1, rCol * boost);
        instanceData[out + 3] = Math.min(1, gCol * boost);
        instanceData[out + 4] = Math.min(1, bCol * boost);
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
    gl.uniform1f(loc.uPointSize, state.cellSize * 1.15 * state.dpr);

    gl.drawArrays(gl.POINTS, 0, cells.length);
  }

  renderHud(time);
  requestAnimationFrame(renderFrame);
}

function renderHud(time) {
  hudCtx.clearRect(0, 0, state.width, state.height);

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
  state.presetIndex = (state.presetIndex + 1) % 3;
  rebuildGrid();
  const names = ['Cosmic Nebula', 'Sacred Mandala', 'Sunset Peaks'];
  showToast(`Artwork: ${names[state.presetIndex]}`);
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

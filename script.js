/* ============================================================================
   CAR CLASH COURSE
   A fully playable 2D top-down arcade racing game — 10 cars, 1 human driver.
   Pure HTML5 Canvas + vanilla JS. No external game libraries.
   ============================================================================ */

// ---------------------------------------------------------------------------
// 1. CANVAS SETUP
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// ---------------------------------------------------------------------------
// 2. TRACK GENERATION
//    We build a closed racing circuit from a handful of "anchor" points using
//    Catmull-Rom spline interpolation, which gives us smooth curves instead
//    of sharp corners between the anchors.
// ---------------------------------------------------------------------------

// Anchor points that rough out the shape of the circuit (world space, px).
const trackAnchors = [
  { x: 700,  y: 350 },
  { x: 1500, y: 220 },
  { x: 2300, y: 300 },
  { x: 2750, y: 650 },
  { x: 2700, y: 1150 },
  { x: 2250, y: 1400 },
  { x: 2500, y: 1750 },
  { x: 1850, y: 1900 },
  { x: 1250, y: 1750 },
  { x: 800,  y: 1550 },
  { x: 420,  y: 1200 },
  { x: 330,  y: 700  },
];

const SEGMENTS_PER_ANCHOR = 16; // smoothness of the spline
const TRACK_WIDTH = 240;        // road width in world px

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
  };
}

function buildCenterline(anchors, segmentsPerAnchor) {
  const pts = [];
  const n = anchors.length;
  for (let i = 0; i < n; i++) {
    const p0 = anchors[(i - 1 + n) % n];
    const p1 = anchors[i];
    const p2 = anchors[(i + 1) % n];
    const p3 = anchors[(i + 2) % n];
    for (let s = 0; s < segmentsPerAnchor; s++) {
      const t = s / segmentsPerAnchor;
      pts.push(catmullRom(p0, p1, p2, p3, t));
    }
  }
  return pts;
}

const centerline = buildCenterline(trackAnchors, SEGMENTS_PER_ANCHOR);
const TRACK_POINT_COUNT = centerline.length;

// Pre-compute per-point direction, normal and cumulative distance along track.
const trackDir = [];
const trackNormal = [];
const cumDist = [0];
for (let i = 0; i < TRACK_POINT_COUNT; i++) {
  const a = centerline[i];
  const b = centerline[(i + 1) % TRACK_POINT_COUNT];
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  trackDir.push({ x: dx / len, y: dy / len });
  trackNormal.push({ x: -dy / len, y: dx / len }); // left-hand normal
  if (i < TRACK_POINT_COUNT - 1) cumDist.push(cumDist[i] + len);
}
const TRACK_LENGTH = cumDist[TRACK_POINT_COUNT - 1] +
  Math.hypot(centerline[0].x - centerline[TRACK_POINT_COUNT - 1].x, centerline[0].y - centerline[TRACK_POINT_COUNT - 1].y);

// Left / right boundary polylines (for rendering the road + barriers)
const leftEdge = centerline.map((p, i) => ({
  x: p.x + trackNormal[i].x * (TRACK_WIDTH / 2),
  y: p.y + trackNormal[i].y * (TRACK_WIDTH / 2)
}));
const rightEdge = centerline.map((p, i) => ({
  x: p.x - trackNormal[i].x * (TRACK_WIDTH / 2),
  y: p.y - trackNormal[i].y * (TRACK_WIDTH / 2)
}));

// Decorative scenery (trees / barriers / signs) placed just outside the track.
const scenery = [];
for (let i = 0; i < TRACK_POINT_COUNT; i += 6) {
  const side = (i % 12 === 0) ? 1 : -1; // alternate sides sometimes
  const offset = TRACK_WIDTH / 2 + 55 + (i % 3) * 20;
  const p = centerline[i];
  const n = trackNormal[i];
  const type = (i % 24 === 0) ? 'sign' : (i % 3 === 0 ? 'barrier' : 'tree');
  scenery.push({
    x: p.x + n.x * offset * side,
    y: p.y + n.y * offset * side,
    type
  });
}

// ---------------------------------------------------------------------------
// 3. CAR SETUP
// ---------------------------------------------------------------------------
const CAR_COLORS = [
  '#00e5ff', '#ff2e88', '#ffd23f', '#7cff6b', '#ff7a3d',
  '#c17bff', '#3dd9c9', '#ff5566', '#5b8dff', '#f4f6ff'
];
const NUM_CARS = 10;
const LAPS = 3;
const CAR_LENGTH = 26;
const CAR_WIDTH = 14;
const CAR_RADIUS = 15; // collision radius

let cars = [];
let playerCar = null;

function makeStartPositions() {
  // Grid of starting slots just behind the start/finish line (index 0),
  // arranged 2 per row, staggered backwards along the track.
  const idx0 = 0;
  const dir = trackDir[idx0];
  const norm = trackNormal[idx0];
  const start = centerline[idx0];
  const positions = [];
  for (let i = 0; i < NUM_CARS; i++) {
    const row = Math.floor(i / 2);
    const col = i % 2 === 0 ? 1 : -1;
    const back = row * 46 + 30;
    const side = col * 44;
    positions.push({
      x: start.x - dir.x * back + norm.x * side,
      y: start.y - dir.y * back + norm.y * side,
      angle: Math.atan2(dir.y, dir.x)
    });
  }
  return positions;
}

function createCars() {
  cars = [];
  const positions = makeStartPositions();
  for (let i = 0; i < NUM_CARS; i++) {
    const isPlayer = i === 0;
    cars.push({
      id: i,
      isPlayer,
      color: CAR_COLORS[i % CAR_COLORS.length],
      x: positions[i].x,
      y: positions[i].y,
      angle: positions[i].angle,
      speed: 0,
      // AI-specific
      aiTargetSpeed: 205 + Math.random() * 55,
      aiWobble: Math.random() * Math.PI * 2,
      // Progress tracking
      trackIndex: 0,
      lap: 0,
      finished: false,
      finishTime: null,
      progress: 0,
      position: i + 1,
      _prevFrac: 0,
      // Nitro (player-driven, but the system works for any car)
      nitro: 100,
      nitroActive: false,
      // visuals
      flameTimer: 0
    });
  }
  playerCar = cars[0];
}
createCars();

// ---------------------------------------------------------------------------
// 4. INPUT HANDLING
// ---------------------------------------------------------------------------
const keys = { w: false, s: false, a: false, d: false, n: false };
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k in keys) keys[k] = true;
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k in keys) keys[k] = false;
});

// ---------------------------------------------------------------------------
// 5. TRACK HELPERS (nearest point search, boundary offset)
// ---------------------------------------------------------------------------
function findNearestTrackIndex(car) {
  // Search a window around the car's last known index for performance,
  // instead of scanning the whole centerline every frame.
  const windowSize = 25;
  let bestIdx = car.trackIndex;
  let bestDist = Infinity;
  for (let d = -windowSize; d <= windowSize; d++) {
    const idx = ((car.trackIndex + d) % TRACK_POINT_COUNT + TRACK_POINT_COUNT) % TRACK_POINT_COUNT;
    const p = centerline[idx];
    const dist = (p.x - car.x) ** 2 + (p.y - car.y) ** 2;
    if (dist < bestDist) { bestDist = dist; bestIdx = idx; }
  }
  return bestIdx;
}

function lateralOffset(car, idx) {
  const p = centerline[idx];
  const n = trackNormal[idx];
  const dx = car.x - p.x, dy = car.y - p.y;
  return dx * n.x + dy * n.y; // signed distance from centerline
}

// ---------------------------------------------------------------------------
// 6. PHYSICS CONSTANTS & UPDATE
// ---------------------------------------------------------------------------
const MAX_SPEED = 300;          // px/s, normal top speed
const NITRO_MAX_SPEED = 460;    // px/s during nitro
const REVERSE_MAX_SPEED = 130;
const ACCEL = 260;              // px/s^2
const NITRO_ACCEL = 380;
const BRAKE_DECEL = 420;
const FRICTION_DECEL = 160;
const OFFTRACK_DECEL = 340;     // extra drag when off the road
const TURN_RATE = 2.6;          // rad/s at full speed
const NITRO_DRAIN_RATE = 34;    // per second
const NITRO_REGEN_RATE = 14;    // per second

function updateCarPhysics(car, dt, isPlayer) {
  let throttle = 0, brake = false, steer = 0, wantsNitro = false;

  if (isPlayer) {
    throttle = keys.w ? 1 : 0;
    brake = keys.s;
    steer = (keys.a ? -1 : 0) + (keys.d ? 1 : 0);
    wantsNitro = keys.n;
  } else {
    const ai = driveAI(car);
    throttle = ai.throttle;
    brake = ai.brake;
    steer = ai.steer;
    wantsNitro = false;
  }

  // --- Nitro (built for the player, but harmless if ever used on an AI car) ---
  if (wantsNitro && car.nitro > 0 && throttle > 0) {
    car.nitroActive = true;
    car.nitro = Math.max(0, car.nitro - NITRO_DRAIN_RATE * dt);
    if (car.nitro === 0) car.nitroActive = false;
  } else {
    car.nitroActive = false;
    car.nitro = Math.min(100, car.nitro + NITRO_REGEN_RATE * dt);
  }

  const maxFwdSpeed = car.nitroActive ? NITRO_MAX_SPEED : MAX_SPEED;
  const accelRate = car.nitroActive ? NITRO_ACCEL : ACCEL;

  // --- Acceleration / braking ---
  if (throttle > 0) {
    car.speed += accelRate * dt;
  } else if (brake) {
    if (car.speed > 0) car.speed -= BRAKE_DECEL * dt;
    else car.speed -= ACCEL * 0.6 * dt; // reverse
  } else {
    // natural friction toward zero
    if (car.speed > 0) car.speed = Math.max(0, car.speed - FRICTION_DECEL * dt);
    else if (car.speed < 0) car.speed = Math.min(0, car.speed + FRICTION_DECEL * dt);
  }

  car.speed = Math.max(-REVERSE_MAX_SPEED, Math.min(maxFwdSpeed, car.speed));

  // --- Track index + off-track drag ---
  const idx = findNearestTrackIndex(car);
  car.trackIndex = idx;
  const offset = lateralOffset(car, idx);
  const onTrack = Math.abs(offset) < TRACK_WIDTH / 2 + 6;
  if (!onTrack) {
    if (car.speed > 0) car.speed = Math.max(0, car.speed - OFFTRACK_DECEL * dt);
    else if (car.speed < 0) car.speed = Math.min(0, car.speed + OFFTRACK_DECEL * dt);
    // gently nudge back toward the road so cars don't get permanently stuck in the grass
    const pushDir = offset > 0 ? -1 : 1;
    car.x += trackNormal[idx].x * pushDir * 30 * dt;
    car.y += trackNormal[idx].y * pushDir * 30 * dt;
  }

  // --- Steering (scales with speed so parked cars can't pirouette) ---
  const speedFactor = Math.min(1, Math.abs(car.speed) / 120);
  const turnDir = car.speed < 0 ? -1 : 1;
  car.angle += steer * TURN_RATE * speedFactor * turnDir * dt;

  // --- Integrate position ---
  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;

  // --- Lap / progress tracking ---
  const frac = idx / TRACK_POINT_COUNT;
  if (car._prevFrac > 0.8 && frac < 0.2 && !car.finished) {
    car.lap += 1;
    if (car.lap >= LAPS) {
      car.finished = true;
      car.finishTime = raceTime;
    }
  }
  car._prevFrac = frac;

  // --- Nitro flame particle timer ---
  if (car.nitroActive) car.flameTimer += dt;
  else car.flameTimer = 0;
}

// ---------------------------------------------------------------------------
// 7. SIMPLE WAYPOINT-BASED AI
// ---------------------------------------------------------------------------
function driveAI(car) {
  const lookAhead = 10; // points ahead to steer toward
  const targetIdx = (car.trackIndex + lookAhead) % TRACK_POINT_COUNT;
  const target = centerline[targetIdx];

  // small per-car wandering so 9 AI cars don't drive in an identical line
  car.aiWobble += 0.6 * (1 / 60);
  const wobbleOffset = Math.sin(car.aiWobble) * 18;
  const n = trackNormal[targetIdx];
  const tx = target.x + n.x * wobbleOffset;
  const ty = target.y + n.y * wobbleOffset;

  const desiredAngle = Math.atan2(ty - car.y, tx - car.x);
  let angleDiff = desiredAngle - car.angle;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

  const steer = Math.max(-1, Math.min(1, angleDiff * 2.2));

  // slow down for sharper turns, speed up on straights
  const sharpness = Math.min(1, Math.abs(angleDiff) / 0.6);
  const targetSpeed = car.aiTargetSpeed * (1 - sharpness * 0.55);

  return {
    throttle: car.speed < targetSpeed ? 1 : 0,
    brake: car.speed > targetSpeed + 40,
    steer
  };
}

// ---------------------------------------------------------------------------
// 8. CAR-VS-CAR COLLISION
// ---------------------------------------------------------------------------
function resolveCollisions() {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const minDist = CAR_RADIUS * 2;
      if (dist < minDist) {
        const overlap = (minDist - dist) / 2;
        const nx = dx / dist, ny = dy / dist;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        // dampen speeds slightly on impact for an "arcade bump" feel
        a.speed *= 0.85;
        b.speed *= 0.85;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 9. RACE POSITION RANKING
// ---------------------------------------------------------------------------
function updateStandings() {
  for (const car of cars) {
    car.progress = car.lap * TRACK_LENGTH + cumDist[car.trackIndex];
  }
  const ranked = [...cars].sort((a, b) => b.progress - a.progress);
  ranked.forEach((car, i) => { car.position = i + 1; });
}

// ---------------------------------------------------------------------------
// 10. CAMERA
// ---------------------------------------------------------------------------
const camera = { x: playerCar.x, y: playerCar.y, shakeX: 0, shakeY: 0 };
function updateCamera(dt) {
  const lerp = 1 - Math.pow(0.001, dt); // smooth follow
  camera.x += (playerCar.x - camera.x) * lerp;
  camera.y += (playerCar.y - camera.y) * lerp;

  if (playerCar.nitroActive) {
    camera.shakeX = (Math.random() - 0.5) * 6;
    camera.shakeY = (Math.random() - 0.5) * 6;
  } else {
    camera.shakeX *= 0.8;
    camera.shakeY *= 0.8;
  }
}

// ---------------------------------------------------------------------------
// 11. RENDERING
// ---------------------------------------------------------------------------
function drawGrass() {
  ctx.fillStyle = '#0c1a14';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function worldToScreen(x, y) {
  return {
    x: x - camera.x - camera.shakeX + canvas.width / 2,
    y: y - camera.y - camera.shakeY + canvas.height / 2
  };
}

function drawTrack() {
  // Road surface
  ctx.beginPath();
  leftEdge.forEach((p, i) => {
    const s = worldToScreen(p.x, p.y);
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  for (let i = rightEdge.length - 1; i >= 0; i--) {
    const s = worldToScreen(rightEdge[i].x, rightEdge[i].y);
    ctx.lineTo(s.x, s.y);
  }
  ctx.closePath();
  ctx.fillStyle = '#1c2036';
  ctx.fill();

  // Road edge glow lines
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.55)';
  ctx.beginPath();
  leftEdge.forEach((p, i) => {
    const s = worldToScreen(p.x, p.y);
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 46, 136, 0.55)';
  ctx.beginPath();
  rightEdge.forEach((p, i) => {
    const s = worldToScreen(p.x, p.y);
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
  ctx.stroke();

  // Dashed centerline
  ctx.setLineDash([18, 18]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 210, 63, 0.55)';
  ctx.beginPath();
  centerline.forEach((p, i) => {
    const s = worldToScreen(p.x, p.y);
    if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);

  // Start / finish line (checkered)
  drawStartLine();
}

function drawStartLine() {
  const idx = 0;
  const p = centerline[idx];
  const n = trackNormal[idx];
  const tiles = 10;
  const tileLen = TRACK_WIDTH / tiles;
  for (let i = 0; i < tiles; i++) {
    const off = -TRACK_WIDTH / 2 + i * tileLen;
    const cx = p.x + n.x * off;
    const cy = p.y + n.y * off;
    const s1 = worldToScreen(cx - trackDir[idx].x * 6, cy - trackDir[idx].y * 6);
    const s2 = worldToScreen(cx + trackDir[idx].x * 6, cy + trackDir[idx].y * 6);
    ctx.strokeStyle = (i % 2 === 0) ? '#f4f6ff' : '#111323';
    ctx.lineWidth = tileLen;
    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();
  }
}

function isOnScreen(x, y, margin) {
  const s = worldToScreen(x, y);
  return s.x > -margin && s.x < canvas.width + margin && s.y > -margin && s.y < canvas.height + margin;
}

function drawScenery() {
  for (const item of scenery) {
    if (!isOnScreen(item.x, item.y, 80)) continue;
    const s = worldToScreen(item.x, item.y);
    if (item.type === 'tree') {
      ctx.fillStyle = '#0f3d2e';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a7a4a';
      ctx.beginPath();
      ctx.arc(s.x - 3, s.y - 3, 8, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.type === 'barrier') {
      ctx.fillStyle = '#ff2e88';
      ctx.fillRect(s.x - 10, s.y - 4, 20, 8);
      ctx.fillStyle = '#f4f6ff';
      ctx.fillRect(s.x - 10, s.y - 4, 6, 8);
    } else if (item.type === 'sign') {
      ctx.fillStyle = '#151a2e';
      ctx.fillRect(s.x - 2, s.y - 18, 4, 24);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(s.x - 12, s.y - 30, 24, 16);
    }
  }
}

function drawCar(car) {
  const s = worldToScreen(car.x, car.y);
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(car.angle);

  // Nitro flame
  if (car.nitroActive) {
    const flicker = 6 + Math.random() * 6;
    const grad = ctx.createLinearGradient(-CAR_LENGTH / 2 - flicker, 0, -CAR_LENGTH / 2, 0);
    grad.addColorStop(0, 'rgba(255,140,0,0)');
    grad.addColorStop(0.5, 'rgba(255,140,0,0.85)');
    grad.addColorStop(1, 'rgba(0,229,255,0.9)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-CAR_LENGTH / 2, -5);
    ctx.lineTo(-CAR_LENGTH / 2 - flicker, 0);
    ctx.lineTo(-CAR_LENGTH / 2, 5);
    ctx.closePath();
    ctx.fill();
  }

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(-CAR_LENGTH / 2 + 2, -CAR_WIDTH / 2 + 2, CAR_LENGTH, CAR_WIDTH);

  // Body
  ctx.fillStyle = car.color;
  ctx.fillRect(-CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH);

  // Windshield
  ctx.fillStyle = 'rgba(10,14,26,0.85)';
  ctx.fillRect(1, -CAR_WIDTH / 2 + 2, CAR_LENGTH / 3, CAR_WIDTH - 4);

  // Wheels
  ctx.fillStyle = '#0a0c16';
  ctx.fillRect(-CAR_LENGTH / 2 + 3, -CAR_WIDTH / 2 - 2, 6, 3);
  ctx.fillRect(-CAR_LENGTH / 2 + 3, CAR_WIDTH / 2 - 1, 6, 3);
  ctx.fillRect(CAR_LENGTH / 2 - 9, -CAR_WIDTH / 2 - 2, 6, 3);
  ctx.fillRect(CAR_LENGTH / 2 - 9, CAR_WIDTH / 2 - 1, 6, 3);

  // Player outline highlight
  if (car.isPlayer) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(-CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 - 2, CAR_LENGTH + 4, CAR_WIDTH + 4);
  }

  ctx.restore();
}

function render() {
  drawGrass();
  drawTrack();
  drawScenery();

  // draw cars, player last so it always stays visible among the pack
  const sorted = [...cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const car of sorted) drawCar(car);
}

// ---------------------------------------------------------------------------
// 12. GAME STATE MACHINE
// ---------------------------------------------------------------------------
const STATE = { MENU: 'menu', CONTROLS: 'controls', COUNTDOWN: 'countdown', RACING: 'racing', FINISHED: 'finished' };
let state = STATE.MENU;
let raceTime = 0;
let countdownValue = 3;
let countdownTimer = 0;

// DOM references
const menuScreen = document.getElementById('menu-screen');
const controlsScreen = document.getElementById('controls-screen');
const countdownScreen = document.getElementById('countdown-screen');
const countdownNumberEl = document.getElementById('countdown-number');
const hud = document.getElementById('hud');
const resultsScreen = document.getElementById('results-screen');

const hudPosition = document.getElementById('hud-position');
const hudLap = document.getElementById('hud-lap');
const hudSpeed = document.getElementById('hud-speed');
const hudTimer = document.getElementById('hud-timer');
const nitroFill = document.getElementById('nitro-fill');

const resultsTitle = document.getElementById('results-title');
const resultsPosition = document.getElementById('results-position');
const resultsTime = document.getElementById('results-time');

function showOnly(...elements) {
  [menuScreen, controlsScreen, countdownScreen, hud, resultsScreen].forEach(el => el.classList.add('hidden'));
  elements.forEach(el => el.classList.remove('hidden'));
}

function goToMenu() {
  state = STATE.MENU;
  showOnly(menuScreen);
}

function goToControls() {
  state = STATE.CONTROLS;
  showOnly(controlsScreen);
}

function startRace() {
  createCars();
  camera.x = playerCar.x;
  camera.y = playerCar.y;
  raceTime = 0;
  countdownValue = 3;
  countdownTimer = 0;
  state = STATE.COUNTDOWN;
  countdownNumberEl.textContent = '3';
  restartCountdownAnim();
  showOnly(countdownScreen);
}

function restartCountdownAnim() {
  countdownNumberEl.style.animation = 'none';
  void countdownNumberEl.offsetWidth; // force reflow to restart CSS animation
  countdownNumberEl.style.animation = '';
}

function finishRace() {
  state = STATE.FINISHED;
  resultsTitle.textContent = ordinal(playerCar.position) + ' PLACE';
  resultsPosition.textContent = `${playerCar.position} / ${NUM_CARS}`;
  resultsTime.textContent = formatTime(raceTime);
  showOnly(resultsScreen);
}

function ordinal(n) {
  const s = ['TH', 'ST', 'ND', 'RD'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function formatTime(t) {
  const minutes = Math.floor(t / 60);
  const seconds = Math.floor(t % 60);
  const centis = Math.floor((t * 100) % 100);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

document.getElementById('btn-start').addEventListener('click', startRace);
document.getElementById('btn-controls').addEventListener('click', goToControls);
document.getElementById('btn-back').addEventListener('click', goToMenu);
document.getElementById('btn-restart').addEventListener('click', startRace);

// ---------------------------------------------------------------------------
// 13. HUD UPDATE
// ---------------------------------------------------------------------------
function updateHUD() {
  hudPosition.innerHTML = `${playerCar.position}<span class="hud-sub">/${NUM_CARS}</span>`;
  hudLap.innerHTML = `${Math.min(playerCar.lap + 1, LAPS)}<span class="hud-sub">/${LAPS}</span>`;
  hudSpeed.textContent = Math.round(Math.abs(playerCar.speed) * 1.3); // scaled to feel like km/h
  hudTimer.textContent = formatTime(raceTime);
  const pct = Math.max(0, Math.min(100, playerCar.nitro));
  nitroFill.style.width = pct + '%';
  nitroFill.classList.toggle('empty', pct < 8);
}

// ---------------------------------------------------------------------------
// 14. MAIN LOOP
// ---------------------------------------------------------------------------
let lastTime = performance.now();

function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000); // clamp for tab-switch hiccups
  lastTime = now;

  if (state === STATE.COUNTDOWN) {
    countdownTimer += dt;
    if (countdownTimer >= 1) {
      countdownTimer = 0;
      countdownValue -= 1;
      if (countdownValue <= 0) {
        countdownNumberEl.textContent = 'GO!';
        restartCountdownAnim();
        state = STATE.RACING;
        setTimeout(() => { if (state === STATE.RACING) showOnly(hud); }, 400);
      } else {
        countdownNumberEl.textContent = String(countdownValue);
        restartCountdownAnim();
      }
    }
    updateCamera(dt);
    render();
  } else if (state === STATE.RACING) {
    raceTime += dt;
    for (const car of cars) updateCarPhysics(car, dt, car.isPlayer);
    resolveCollisions();
    updateStandings();
    updateCamera(dt);
    render();
    updateHUD();
    if (playerCar.finished) finishRace();
  } else if (state === STATE.FINISHED) {
    updateCamera(dt);
    render();
  } else {
    // MENU / CONTROLS — still render a subtle animated world behind overlays
    updateCamera(dt);
    render();
  }

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);

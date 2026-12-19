
const video = document.getElementById('webcam');
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const damageFlash = document.getElementById('damageFlash');

const startScreen = document.getElementById('startScreen');
const startBtn = document.getElementById('startBtn');
const errorMsg = document.getElementById('errorMsg');

const resultScreen = document.getElementById('resultScreen');
const resultTitle = document.getElementById('resultTitle');
const resultDesc = document.getElementById('resultDesc');
const restartBtn = document.getElementById('restartBtn');

const playerHpBar = document.getElementById('playerHpBar');
const playerHpText = document.getElementById('playerHpText');
const enemyHpBar = document.getElementById('enemyHpBar');
const enemyHpText = document.getElementById('enemyHpText');
const shieldBar = document.getElementById('shieldBar');
const waveBadge = document.getElementById('waveBadge');
const scoreBadge = document.getElementById('scoreBadge');
const gestureStatus = document.getElementById('gestureStatus');
const switchCamBtn = document.getElementById('switchCamBtn');

const tracker = new AstraHandTracker();
const multiplayer = new AstraMultiplayer();

let facingMode = 'user';
let currentStream = null;
let isRunning = false;

// Player & Combat State
let playerHP = 100;
let shieldEnergy = 100;
let isShieldActive = false;
let shieldPos = { x: 0, y: 0 };
let megaCharge = 0; // 0 to 100
let score = 0;
let wave = 1;

let playerLasers = [];
let enemyShots = [];
let particles = [];
let lastFireTime = 0;

// AI Enemy Drone
const drone = {
  x: window.innerWidth / 2,
  y: window.innerHeight * 0.25,
  hp: 100,
  maxHp: 100,
  radius: 36,
  angle: 0,
  flash: 0,
  lastAttack: 0
};

// Web Audio SFX Engine
let audioCtx = null;
function playTone(type, startFreq, endFreq, duration, volume = 0.18) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, audioCtx.currentTime + duration);

    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (e) {}
}

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

async function startCamera() {
  if (currentStream) {
    currentStream.getTracks().forEach((t) => t.stop());
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Camera access nahi mila. HTTPS (Vercel) link par open karein.');
  }
  currentStream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode,
      width: { ideal: 1280 },
      height: { ideal: 720 }
    }
  });
  video.srcObject = currentStream;
  await video.play();
}

function getCoverTransform() {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const cw = canvas.width;
  const ch = canvas.height;
  const vAspect = vw / vh;
  const cAspect = cw / ch;

  let drawW, drawH, offsetX, offsetY;
  if (cAspect > vAspect) {
    drawW = cw;
    drawH = cw / vAspect;
    offsetX = 0;
    offsetY = (ch - drawH) / 2;
  } else {
    drawH = ch;
    drawW = ch * vAspect;
    offsetX = (cw - drawW) / 2;
    offsetY = 0;
  }
  return { drawW, drawH, offsetX, offsetY };
}

function spawnParticles(x, y, color, count, speedMax = 6) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 1.5 + Math.random() * speedMax;
    particles.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      alpha: 1,
      color
    });
  }
}

function fireLaser(tip, pip, isMega = false) {
  const now = performance.now();
  if (!isMega && now - lastFireTime < 170) return;
  lastFireTime = now;

  let vx = tip.x - pip.x;
  let vy = tip.y - pip.y;
  let len = Math.hypot(vx, vy);

  // Auto-assist aim toward upper center / drone if pointing straight at camera
  if (len < 22) {
    vx = drone.x - tip.x;
    vy = drone.y - tip.y;
    len = Math.hypot(vx, vy) || 1;
  }

  const speed = isMega ? 24 : 30;
  playerLasers.push({
    x: tip.x,
    y: tip.y,
    vx: (vx / len) * speed,
    vy: (vy / len) * speed,
    isMega,
    damage: isMega ? 35 : 8,
    life: 65
  });

  if (isMega) {
    spawnParticles(tip.x, tip.y, '#c084fc', 24, 9);
    playTone('sawtooth', 520, 75, 0.35, 0.3);
    if (navigator.vibrate) navigator.vibrate([40, 20, 60]);
  } else {
    spawnParticles(tip.x, tip.y, '#00f0ff', 5, 4);
    playTone('sawtooth', 920, 150, 0.13, 0.16);
    if (navigator.vibrate) navigator.vibrate(20);
  }
}

function updateHUD() {
  playerHpBar.style.width = `${Math.max(0, playerHP)}%`;
  playerHpText.textContent = `${Math.max(0, playerHP)} HP`;

  const enemyPct = (drone.hp / drone.maxHp) * 100;
  enemyHpBar.style.width = `${Math.max(0, enemyPct)}%`;
  enemyHpText.textContent = `${Math.max(0, drone.hp)} HP`;

  shieldBar.style.width = `${Math.max(0, shieldEnergy)}%`;
  waveBadge.textContent = `WAVE ${wave}`;
  scoreBadge.textContent = `SCORE: ${score}`;
}

function resetMatch(nextWave = false) {
  if (nextWave) {
    wave++;
  } else {
    wave = 1;
    score = 0;
  }
  playerHP = 100;
  shieldEnergy = 100;
  megaCharge = 0;
  drone.maxHp = 100 + (wave - 1) * 25;
  drone.hp = drone.maxHp;
  drone.lastAttack = performance.now() + 1000;
  playerLasers = [];
  enemyShots = [];
  particles = [];
  resultScreen.style.display = 'none';
  updateHUD();
  isRunning = true;
  renderLoop();
}

function endMatch(won) {
  isRunning = false;
  resultScreen.style.display = 'flex';
  if (won) {
    resultTitle.textContent = `WAVE ${wave} CLEARED!`;
    resultTitle.style.color = '#00ffaa';
    resultDesc.textContent = `Zabardast! Score: ${score}. Agle wave mein AI Drone aur tez attack karega.`;
    restartBtn.textContent = `START WAVE ${wave + 1}`;
    restartBtn.dataset.next = 'true';
  } else {
    resultTitle.textContent = 'SYSTEM DEFEATED';
    resultTitle.style.color = '#ff2a85';
    resultDesc.textContent = `Enemy plasma se shield break ho gayi! Final Score: ${score}`;
    restartBtn.textContent = 'PLAY AGAIN';
    restartBtn.dataset.next = 'false';
  }
}

function drawShield(x, y) {
  ctx.save();
  ctx.translate(x, y);

  // Outer Glowing Shield Ring
  ctx.beginPath();
  ctx.arc(0, 0, 72, 0, Math.PI * 2);
  ctx.strokeStyle = '#00ffaa';
  ctx.lineWidth = 4;
  ctx.shadowBlur = 24;
  ctx.shadowColor = '#00ffaa';
  ctx.stroke();

  // Inner Translucent Forcefield
  const grad = ctx.createRadialGradient(0, 0, 10, 0, 0, 72);
  grad.addColorStop(0, 'rgba(0, 255, 170, 0.08)');
  grad.addColorStop(1, 'rgba(0, 240, 255, 0.35)');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

function drawHandEffects(pts, gesture) {
  const palm = pts[9];
  const tip = pts[8];

  if (gesture === 'FIST') {
    const radius = 18 + (megaCharge / 100) * 28;
    const color = megaCharge >= 100 ? '#facc15' : '#c084fc';
    ctx.save();
    ctx.beginPath();
    ctx.arc(palm.x, palm.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.shadowBlur = 25;
    ctx.shadowColor = color;
    ctx.stroke();

    ctx.fillStyle = 'rgba(192, 132, 252, 0.25)';
    ctx.fill();
    ctx.restore();
  } else {
    const color = gesture === 'POINT' ? '#ff2a85' : '#00f0ff';
    ctx.save();
    ctx.beginPath();
    ctx.arc(palm.x, palm.y, 24, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.shadowBlur = 14;
    ctx.shadowColor = color;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tip.x, tip.y, gesture === 'POINT' ? 12 : 7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }
}

function updateAndDrawDrone(now) {
  const speedMult = 1 + (wave - 1) * 0.15;
  drone.angle += 0.022 * speedMult;
  drone.x = canvas.width / 2 + Math.sin(drone.angle) * (canvas.width * 0.3);
  drone.y = canvas.height * 0.24 + Math.cos(drone.angle * 2) * 24;

  if (drone.flash > 0) drone.flash--;

  // Drone fires back every ~2.3 seconds
  const attackInterval = Math.max(1200, 2400 - (wave - 1) * 200);
  if (now - drone.lastAttack > attackInterval) {
    drone.lastAttack = now;
    const targetX = canvas.width / 2;
    const targetY = canvas.height * 0.72;
    const dx = targetX - drone.x;
    const dy = targetY - drone.y;
    const len = Math.hypot(dx, dy) || 1;
    const shotSpeed = 8 + wave * 1.2;

    enemyShots.push({
      x: drone.x,
      y: drone.y,
      vx: (dx / len) * shotSpeed,
      vy: (dy / len) * shotSpeed,
      radius: 14
    });
    playTone('triangle', 320, 120, 0.2, 0.15);
  }

  // Draw Drone
  ctx.save();
  ctx.translate(drone.x, drone.y);

  ctx.beginPath();
  ctx.arc(0, 0, drone.radius, 0, Math.PI * 2);
  ctx.strokeStyle = drone.flash > 0 ? '#ffffff' : '#ff2a85';
  ctx.lineWidth = 4;
  ctx.shadowBlur = 22;
  ctx.shadowColor = '#ff2a85';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fillStyle = drone.flash > 0 ? '#00f0ff' : 'rgba(255, 42, 133, 0.85)';
  ctx.fill();
  ctx.restore();
}

async function renderLoop() {
  if (!isRunning) return;
  const now = performance.now();
  const isMirrored = facingMode === 'user';
  const transform = getCoverTransform();

  // 1. Draw Camera Feed
  ctx.save();
  if (isMirrored) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, transform.offsetX, transform.offsetY, transform.drawW, transform.drawH);
  ctx.restore();

  ctx.fillStyle = 'rgba(4, 10, 24, 0.24)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 2. Process Hand Tracking
  tracker.processVideo(video);

  // 3. Drone Update
  updateAndDrawDrone(now);

  // 4. Evaluate Hand Gestures
  isShieldActive = false;
  let activeGesture = 'NONE';
  let activePalm = null;
  let activeTip = null;
  let activePip = null;

  for (const lmList of tracker.latestLandmarks) {
    const pts = tracker.mapLandmarks(lmList, transform, canvas.width, isMirrored);
    const gesture = tracker.detectGesture(pts);
    drawHandEffects(pts, gesture);

    if (gesture !== 'NONE') {
      activeGesture = gesture;
      activePalm = pts[9];
      activeTip = pts[8];
      activePip = pts[6];
    }
  }

  // Handle Gesture States
  if (activeGesture === 'FIST') {
    megaCharge = Math.min(100, megaCharge + 1.8);
    gestureStatus.textContent =
      megaCharge >= 100
        ? '⚡ MEGA READY! Haath khol kar Blast chhodo!'
        : `✊ CHARGING MEGA: ${Math.floor(megaCharge)}%`;
    gestureStatus.style.color = megaCharge >= 100 ? '#facc15' : '#c084fc';
  } else if (megaCharge >= 100 && activeTip && activePip) {
    // Release Mega Blast when opening fist!
    fireLaser(activeTip, activePip, true);
    megaCharge = 0;
    gestureStatus.textContent = '💥 MEGA ASTRA BLAST!';
    gestureStatus.style.color = '#facc15';
  } else {
    if (megaCharge > 0) megaCharge = Math.max(0, megaCharge - 2);

    if (activeGesture === 'SHIELD' && shieldEnergy > 5 && activePalm) {
      isShieldActive = true;
      shieldPos = activePalm;
      shieldEnergy = Math.max(0, shieldEnergy - 0.45);
      drawShield(shieldPos.x, shieldPos.y);
      gestureStatus.textContent = '🛡️ ENERGY SHIELD ACTIVE';
      gestureStatus.style.color = '#00ffaa';
    } else if (activeGesture === 'POINT' && activeTip && activePip) {
      fireLaser(activeTip, activePip, false);
      gestureStatus.textContent = '🔥 LASER FIRING';
      gestureStatus.style.color = '#ff2a85';
    } else {
      gestureStatus.textContent = '👉 Point: Fire | ✋ Palm: Shield | ✊ Fist: Mega';
      gestureStatus.style.color = '#00f0ff';
    }
  }

  // Recharge Shield slowly when not active
  if (!isShieldActive && shieldEnergy < 100) {
    shieldEnergy = Math.min(100, shieldEnergy + 0.35);
  }

  // 5. Update & Draw Player Lasers
  for (let i = playerLasers.length - 1; i >= 0; i--) {
    const l = playerLasers[i];
    const prevX = l.x;
    const prevY = l.y;
    l.x += l.vx;
    l.y += l.vy;
    l.life--;

    ctx.save();
    if (l.isMega) {
      ctx.beginPath();
      ctx.arc(l.x, l.y, 22, 0, Math.PI * 2);
      ctx.fillStyle = '#c084fc';
      ctx.shadowBlur = 30;
      ctx.shadowColor = '#facc15';
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.lineTo(l.x, l.y);
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.shadowBlur = 20;
      ctx.shadowColor = '#00f0ff';
      ctx.stroke();
    }
    ctx.restore();

    // Hit Drone
    if (tracker.dist(l, drone) < drone.radius + (l.isMega ? 24 : 12)) {
      drone.hp -= l.damage;
      score += l.isMega ? 50 : 10;
      drone.flash = 8;
      spawnParticles(drone.x, drone.y, l.isMega ? '#facc15' : '#ff2a85', l.isMega ? 30 : 14);
      playTone('square', 220, 50, 0.22, 0.24);
      playerLasers.splice(i, 1);

      if (drone.hp <= 0) {
        updateHUD();
        endMatch(true);
        return;
      }
      continue;
    }

    if (l.life <= 0 || l.x < 0 || l.x > canvas.width || l.y < 0 || l.y > canvas.height) {
      playerLasers.splice(i, 1);
    }
  }

  // 6. Update & Draw Enemy Plasma Shots
  for (let i = enemyShots.length - 1; i >= 0; i--) {
    const s = enemyShots[i];
    s.x += s.vx;
    s.y += s.vy;

    ctx.save();
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#ff2a85';
    ctx.shadowBlur = 20;
    ctx.shadowColor = '#ff2a85';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    // Blocked by Player Energy Shield!
    if (isShieldActive && tracker.dist(s, shieldPos) < 85) {
      score += 15;
      shieldEnergy = Math.max(0, shieldEnergy - 12);
      spawnParticles(s.x, s.y, '#00ffaa', 18, 7);
      playTone('sine', 650, 950, 0.16, 0.22);
      if (navigator.vibrate) navigator.vibrate(35);
      enemyShots.splice(i, 1);
      continue;
    }

    // Hits Player when reaching lower screen zone
    if (s.y > canvas.height * 0.78) {
      playerHP -= 12;
      damageFlash.style.opacity = '1';
      setTimeout(() => (damageFlash.style.opacity = '0'), 140);
      playTone('sawtooth', 140, 45, 0.25, 0.28);
      if (navigator.vibrate) navigator.vibrate([60, 30, 60]);
      enemyShots.splice(i, 1);

      if (playerHP <= 0) {
        updateHUD();
        endMatch(false);
        return;
      }
    }
  }

  // 7. Sparks & Particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.alpha -= 0.05;
    if (p.alpha <= 0) {
      particles.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  updateHUD();
  requestAnimationFrame(renderLoop);
}

// Button Listeners
startBtn.addEventListener('click', async () => {
  startBtn.disabled = true;
  startBtn.textContent = 'STARTING CAMERA...';
  errorMsg.textContent = '';

  try {
    await startCamera();
    startScreen.style.display = 'none';
    resetMatch(false);
  } catch (err) {
    startBtn.disabled = false;
    startBtn.textContent = 'TRY AGAIN';
    errorMsg.textContent = err.message || 'Camera permission denied.';
  }
});

restartBtn.addEventListener('click', () => {
  const isNext = restartBtn.dataset.next === 'true';
  resetMatch(isNext);
});

switchCamBtn.addEventListener('click', async () => {
  facingMode = facingMode === 'user' ? 'environment' : 'user';
  try {
    await startCamera();
  } catch (e) {
    alert('Camera switch nahi ho paya.');
  }
});

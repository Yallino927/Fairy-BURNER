/* ==========================================================================
   Fairy BURNER — Complete Offline PWA Game Engine
   ========================================================================== */

(() => {
  'use strict';

  // ------------------------------------------------------------------------
  // 1. ROSTER & GADGET DEFINITIONS
  // ------------------------------------------------------------------------
  const DRAGONS = {
    leafclaw: {
      id: 'leafclaw',
      name: 'Leafclaw',
      color: '#39ff14',
      weaponName: 'Rapid Fireball',
      desc: 'Fires fast orange fireballs with rapid reload.',
      statLine: '4 DMG • 0.3s Reload • 3 Ammo',
      damage: 4,
      reloadTime: 0.3,
      maxAmmo: 3,
      type: 'projectile',
      range: 310,
      projSpeed: 540,
      projRadius: 7,
      pierce: false
    },
    deepblue: {
      id: 'deepblue',
      name: 'DeepBlue',
      color: '#00f3ff',
      weaponName: 'Flame Ring',
      desc: 'Emits an expanding ring of fire around himself.',
      statLine: '5 DMG • 1.0s Reload • 3 Ammo',
      damage: 5,
      reloadTime: 1.0,
      maxAmmo: 3,
      type: 'ring',
      range: 145,
      ringDuration: 0.28
    },
    firestarter: {
      id: 'firestarter',
      name: 'Firestarter',
      color: '#ff3131',
      weaponName: 'Fire Breath',
      desc: 'Sprays a continuous cone of scorching flames.',
      statLine: '3 DMG/s • 2.0s Tank • 5.0s Refill',
      damagePerSec: 3,
      maxFuel: 2.0,
      fullReloadTime: 5.0,
      type: 'flame',
      range: 195,
      coneAngle: 0.52 // radians half-angle (~30 deg each side)
    },
    windslayer: {
      id: 'windslayer',
      name: 'Windslayer',
      color: '#ff2a9d',
      weaponName: 'Piercing Bolt',
      desc: 'Long-range fireball that pierces through fairies.',
      statLine: '6 DMG • 1.5s Reload • Piercing',
      damage: 6,
      reloadTime: 1.5,
      maxAmmo: 3,
      type: 'projectile',
      range: 490,
      projSpeed: 680,
      projRadius: 8,
      pierce: true
    }
  };

  const GADGETS = {
    snipe: {
      id: 'snipe',
      name: 'Snipe Bolt',
      shortName: 'SNIPE',
      cooldown: 10,
      desc: 'Shoots an infinite-range fire bolt dealing 10 DMG.',
      statLine: '10 DMG • ∞ Range • 10s CD'
    },
    dash: {
      id: 'dash',
      name: 'Flame Dash',
      shortName: 'DASH',
      cooldown: 3,
      desc: 'Dashes forward and leaves burning fire in your path.',
      statLine: 'Dash + Burn Trail • 3s CD'
    },
    nova: {
      id: 'nova',
      name: 'Fire Nova',
      shortName: 'NOVA',
      cooldown: 8,
      desc: 'Blasts a knockback ring of fire dealing 5 DMG.',
      statLine: '5 DMG + Knockback • 8s CD'
    },
    refill: {
      id: 'refill',
      name: 'Quick Refill',
      shortName: 'REFILL',
      cooldown: 12,
      desc: 'Instantly refills all ammo bars or full fuel tank.',
      statLine: 'Instant Full Ammo • 12s CD'
    }
  };

  const FAIRY_COLORS = ['#00f3ff', '#ff2a9d', '#39ff14', '#bf5af2', '#ff9f0a', '#5ac8fa'];
  const MODE_COUNTS = [5, 10, 15, 20, 30, 40, 100];

  // ------------------------------------------------------------------------
  // 2. PROCEDURAL WEB AUDIO SYNTHESIZER (100% OFFLINE)
  // ------------------------------------------------------------------------
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.volume = 0.75;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
    }

    playTone(freq, endFreq, duration, type = 'sawtooth', gainScale = 0.25) {
      if (!this.ctx || this.volume <= 0) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      const vol = this.volume * gainScale;
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    fireball() { this.playTone(420, 130, 0.14, 'sawtooth', 0.22); }
    ring()     { this.playTone(260, 90, 0.22, 'triangle', 0.28); }
    flame()    { this.playTone(150 + Math.random() * 60, 85, 0.08, 'sawtooth', 0.12); }
    snipe()    { this.playTone(880, 180, 0.28, 'sawtooth', 0.32); }
    dash()     { this.playTone(300, 620, 0.18, 'sine', 0.25); }
    refill()   { this.playTone(440, 880, 0.2, 'triangle', 0.25); }
    fairyPop() { this.playTone(580, 160, 0.16, 'square', 0.2); }
    dust()     { this.playTone(950, 650, 0.07, 'sine', 0.1); }
    hurt()     { this.playTone(140, 55, 0.2, 'sawtooth', 0.3); }
    win()      {
      this.playTone(523, 523, 0.12, 'triangle', 0.25);
      setTimeout(() => this.playTone(659, 659, 0.12, 'triangle', 0.25), 110);
      setTimeout(() => this.playTone(784, 1046, 0.3, 'triangle', 0.28), 220);
    }
  }

  const sfx = new SoundFX();

  // ------------------------------------------------------------------------
  // 3. LOCAL STORAGE & PROFILE STATE
  // ------------------------------------------------------------------------
  const STORAGE_KEY = 'fairy_burner_data_v1';

  function loadStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      currentUser: null,
      users: {},
      settings: {
        volume: 75,
        shake: true,
        autoAim: true
      }
    };
  }

  let appData = loadStorage();

  function saveStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
    } catch (_) {}
  }

  function getCurrentProfile() {
    if (!appData.currentUser || !appData.users[appData.currentUser]) return null;
    return appData.users[appData.currentUser];
  }

  // ------------------------------------------------------------------------
  // 4. DOM REFERENCES & UI NAVIGATION
  // ------------------------------------------------------------------------
  const screens = {
    splash: document.getElementById('screen-splash'),
    auth: document.getElementById('screen-auth'),
    menu: document.getElementById('screen-menu'),
    loadout: document.getElementById('screen-loadout'),
    game: document.getElementById('screen-game')
  };

  function showScreen(name) {
    Object.values(screens).forEach(s => s.classList.remove('active'));
    screens[name].classList.add('active');
  }

  // Splash -> Auth or Main Menu
  document.getElementById('btn-splash-start').addEventListener('click', () => {
    sfx.unlock();
    sfx.refill();
    if (getCurrentProfile()) {
      refreshMenuUI();
      showScreen('menu');
    } else {
      showScreen('auth');
    }
  });

  // Auth Form (Offline Account Creation & Login)
  document.getElementById('auth-form').addEventListener('submit', (e) => {
    e.preventDefault();
    sfx.unlock();
    const username = document.getElementById('auth-username').value.trim();
    const password = document.getElementById('auth-password').value;
    const errEl = document.getElementById('auth-error');

    if (!username || !password) return;

    if (appData.users[username]) {
      if (appData.users[username].password !== password) {
        errEl.textContent = 'Incorrect password for existing profile.';
        errEl.classList.remove('hidden');
        return;
      }
    } else {
      appData.users[username] = {
        password,
        dragon: 'leafclaw',
        gadget: 'snipe',
        bestTimes: {}
      };
    }

    errEl.classList.add('hidden');
    appData.currentUser = username;
    saveStorage();
    refreshMenuUI();
    showScreen('menu');
  });

  // Main Menu Refresh
  function refreshMenuUI() {
    const profile = getCurrentProfile();
    if (!profile) return;

    document.getElementById('user-greeting').textContent = `Hello ${appData.currentUser}`;

    const dragon = DRAGONS[profile.dragon] || DRAGONS.leafclaw;
    const gadget = GADGETS[profile.gadget] || GADGETS.snipe;

    const dot = document.getElementById('preview-dragon-dot');
    dot.style.background = dragon.color;
    dot.style.boxShadow = `0 0 18px ${dragon.color}`;

    document.getElementById('preview-dragon-name').textContent = dragon.name;
    document.getElementById('preview-dragon-weapon').textContent = `${dragon.weaponName}`;
    document.getElementById('preview-gadget-name').textContent = `⚡ ${gadget.name}`;
  }

  // Build Loadout Cards
  function renderLoadoutCards() {
    const profile = getCurrentProfile();
    if (!profile) return;

    const dragonGrid = document.getElementById('dragon-grid');
    dragonGrid.innerHTML = '';
    Object.values(DRAGONS).forEach(d => {
      const card = document.createElement('div');
      card.className = `select-card ${profile.dragon === d.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div>
          <div class="card-top">
            <span class="mini-dot" style="background:${d.color};box-shadow:0 0 10px ${d.color}"></span>
            <span class="card-title" style="color:${d.color}">${d.name}</span>
          </div>
          <div class="card-desc">${d.desc}</div>
        </div>
        <div class="card-stat">${d.statLine}</div>
      `;
      card.addEventListener('click', () => {
        profile.dragon = d.id;
        saveStorage();
        sfx.ring();
        renderLoadoutCards();
        refreshMenuUI();
      });
      dragonGrid.appendChild(card);
    });

    const gadgetGrid = document.getElementById('gadget-grid');
    gadgetGrid.innerHTML = '';
    Object.values(GADGETS).forEach(g => {
      const card = document.createElement('div');
      card.className = `select-card ${profile.gadget === g.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div>
          <div class="card-top">
            <span class="card-title" style="color:#ffe600">⚡ ${g.name}</span>
          </div>
          <div class="card-desc">${g.desc}</div>
        </div>
        <div class="card-stat">${g.statLine}</div>
      `;
      card.addEventListener('click', () => {
        profile.gadget = g.id;
        saveStorage();
        sfx.refill();
        renderLoadoutCards();
        refreshMenuUI();
      });
      gadgetGrid.appendChild(card);
    });
  }

  document.getElementById('btn-open-loadout').addEventListener('click', () => {
    renderLoadoutCards();
    showScreen('loadout');
  });

  document.getElementById('btn-close-loadout').addEventListener('click', () => {
    refreshMenuUI();
    showScreen('menu');
  });

  // High Scores Modal
  document.getElementById('btn-highscores').addEventListener('click', () => {
    const profile = getCurrentProfile();
    const list = document.getElementById('highscores-list');
    list.innerHTML = '';
    MODE_COUNTS.forEach(count => {
      const best = profile && profile.bestTimes ? profile.bestTimes[count] : null;
      const row = document.createElement('div');
      row.className = 'score-row';
      row.innerHTML = `
        <span>${count} Fairies</span>
        <span>${best != null ? formatTime(best) : '--:--.-'}</span>
      `;
      list.appendChild(row);
    });
    document.getElementById('modal-highscores').classList.remove('hidden');
  });

  // Settings Modal
  const volInput = document.getElementById('set-volume');
  const shakeInput = document.getElementById('set-shake');
  const autoAimInput = document.getElementById('set-autoaim');

  volInput.value = appData.settings.volume;
  shakeInput.checked = appData.settings.shake;
  autoAimInput.checked = appData.settings.autoAim;
  sfx.volume = appData.settings.volume / 100;

  document.getElementById('btn-settings').addEventListener('click', () => {
    document.getElementById('modal-settings').classList.remove('hidden');
  });

  volInput.addEventListener('input', () => {
    appData.settings.volume = Number(volInput.value);
    sfx.volume = appData.settings.volume / 100;
    saveStorage();
  });

  shakeInput.addEventListener('change', () => {
    appData.settings.shake = shakeInput.checked;
    saveStorage();
  });

  autoAimInput.addEventListener('change', () => {
    appData.settings.autoAim = autoAimInput.checked;
    saveStorage();
  });

  document.getElementById('btn-logout').addEventListener('click', () => {
    appData.currentUser = null;
    saveStorage();
    document.getElementById('modal-settings').classList.add('hidden');
    document.getElementById('auth-username').value = '';
    document.getElementById('auth-password').value = '';
    showScreen('auth');
  });

  document.querySelectorAll('.close-modal').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.close).classList.add('hidden');
    });
  });

  // ------------------------------------------------------------------------
  // 5. GAME ENGINE & COMBAT SIMULATION
  // ------------------------------------------------------------------------
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const miniCanvas = document.getElementById('minimap-canvas');
  const miniCtx = miniCanvas.getContext('2d');

  const hudTimer = document.getElementById('hud-timer');
  const hudFairies = document.getElementById('hud-fairies');
  const gadgetBtn = document.getElementById('btn-gadget');
  const gadgetBtnLabel = document.getElementById('gadget-btn-label');
  const gadgetCdText = document.getElementById('gadget-cd-text');

  let gameState = null;
  let animFrameId = null;
  let lastTimestamp = 0;

  function formatTime(sec) {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const whole = Math.floor(rem);
    const tenths = Math.floor((rem - whole) * 10);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
  }

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resizeCanvas);

  // Start Game Button on Main Menu
  document.getElementById('btn-play').addEventListener('click', () => {
    sfx.unlock();
    const count = Number(document.getElementById('fairy-count-select').value) || 5;
    startNewGame(count);
  });

  function startNewGame(fairyCount) {
    resizeCanvas();
    showScreen('game');
    document.getElementById('modal-pause').classList.add('hidden');
    document.getElementById('modal-end').classList.add('hidden');

    const profile = getCurrentProfile();
    const dragonCfg = DRAGONS[profile.dragon] || DRAGONS.leafclaw;
    const gadgetCfg = GADGETS[profile.gadget] || GADGETS.snipe;

    gadgetBtnLabel.textContent = gadgetCfg.shortName;

    const viewW = window.innerWidth;
    const viewH = window.innerHeight;

    // Arena width fits screen; height scales vertically for 15+ fairies
    const arenaW = Math.max(540, viewW);
    let arenaH = viewH;
    if (fairyCount >= 15) {
      arenaH = viewH + (fairyCount - 10) * 42;
    }

    // Player spawns safely at the bottom center
    const player = {
      x: arenaW / 2,
      y: arenaH - 75,
      radius: 13,
      speed: 215,
      hp: 100,
      maxHp: 100,
      regenTimer: 0,
      facingAngle: -Math.PI / 2,
      dragon: dragonCfg,
      gadget: gadgetCfg,
      ammo: dragonCfg.maxAmmo || 0,
      reloadProgress: 0,
      fuel: dragonCfg.maxFuel || 0,
      fuelReloading: false,
      fuelReloadTimer: 0,
      firingFlame: false,
      flameTickTimer: 0,
      gadgetCd: 0,
      dashTimer: 0,
      dashAngle: 0,
      dashTrailTimer: 0,
      invulnFlash: 0
    };

    // Spawn Fairies (1 Boss at top + (fairyCount - 1) standard fairies)
    const fairies = [];
    const safeSpawnRadius = 250; // Guaranteed outside any fairy's detection range

    // Boss Fairy at the furthest top point
    fairies.push({
      isBoss: true,
      x: arenaW / 2,
      y: 75,
      homeX: arenaW / 2,
      homeY: 75,
      patrolAngle: 0,
      patrolRadius: 28,
      radius: 20,
      hp: 30,
      maxHp: 30,
      color: '#ffe600',
      detectRadius: 225,
      leashRadius: 310,
      chaseSpeed: 95,
      shootTimer: 0.5,
      damage: 5,
      state: 'patrol'
    });

    const regularCount = Math.max(0, fairyCount - 1);
    for (let i = 0; i < regularCount; i++) {
      let fx = 0;
      let fy = 0;
      let attempts = 0;
      do {
        fx = 55 + Math.random() * (arenaW - 110);
        fy = 110 + Math.random() * (arenaH - 220);
        attempts++;
      } while (
        Math.hypot(fx - player.x, fy - player.y) < safeSpawnRadius &&
        attempts < 60
      );

      fairies.push({
        isBoss: false,
        x: fx,
        y: fy,
        homeX: fx,
        homeY: fy,
        patrolAngle: Math.random() * Math.PI * 2,
        patrolRadius: 20 + Math.random() * 14,
        radius: 11,
        hp: 10,
        maxHp: 10,
        color: FAIRY_COLORS[i % FAIRY_COLORS.length],
        detectRadius: 185,
        leashRadius: 265,
        chaseSpeed: 105,
        shootTimer: Math.random() * 1.0,
        damage: 1,
        state: 'patrol'
      });
    }

    gameState = {
      paused: false,
      ended: false,
      fairyCount,
      arenaW,
      arenaH,
      cameraY: Math.max(0, arenaH - viewH),
      elapsed: 0,
      shakeTime: 0,
      player,
      fairies,
      projectiles: [],
      rings: [],
      firePatches: [],
      dustBullets: [],
      particles: []
    };

    resetJoysticks();
    lastTimestamp = performance.now();
    if (animFrameId) cancelAnimationFrame(animFrameId);
    animFrameId = requestAnimationFrame(gameLoop);
  }

  // ------------------------------------------------------------------------
  // 6. DUAL VIRTUAL JOYSTICKS & GADGET INPUT
  // ------------------------------------------------------------------------
  const joyMove = { active: false, id: null, startX: 0, startY: 0, dx: 0, dy: 0 };
  const joyAim  = { active: false, id: null, startX: 0, startY: 0, dx: 0, dy: 0, moved: false };

  const moveZone = document.getElementById('joy-move-zone');
  const moveBase = document.getElementById('joy-move-base');
  const moveStick = document.getElementById('joy-move-stick');

  const aimZone = document.getElementById('joy-aim-zone');
  const aimBase = document.getElementById('joy-aim-base');
  const aimStick = document.getElementById('joy-aim-stick');

  const MAX_JOY_DIST = 38;

  function resetJoysticks() {
    joyMove.active = false;
    joyMove.id = null;
    joyMove.dx = 0;
    joyMove.dy = 0;
    moveBase.classList.add('hidden');

    joyAim.active = false;
    joyAim.id = null;
    joyAim.dx = 0;
    joyAim.dy = 0;
    joyAim.moved = false;
    aimBase.classList.add('hidden');
    if (gameState) gameState.player.firingFlame = false;
  }

  moveZone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (joyMove.active) return;
    const t = e.changedTouches[0];
    joyMove.active = true;
    joyMove.id = t.identifier;
    joyMove.startX = t.clientX;
    joyMove.startY = t.clientY;
    joyMove.dx = 0;
    joyMove.dy = 0;

    moveBase.style.left = `${t.clientX}px`;
    moveBase.style.top = `${t.clientY}px`;
    moveStick.style.transform = 'translate(0px, 0px)';
    moveBase.classList.remove('hidden');
  }, { passive: false });

  moveZone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (!joyMove.active) return;
    for (const t of e.changedTouches) {
      if (t.identifier === joyMove.id) {
        let rx = t.clientX - joyMove.startX;
        let ry = t.clientY - joyMove.startY;
        const dist = Math.hypot(rx, ry);
        if (dist > MAX_JOY_DIST) {
          rx = (rx / dist) * MAX_JOY_DIST;
          ry = (ry / dist) * MAX_JOY_DIST;
        }
        joyMove.dx = rx / MAX_JOY_DIST;
        joyMove.dy = ry / MAX_JOY_DIST;
        moveStick.style.transform = `translate(${rx}px, ${ry}px)`;
      }
    }
  }, { passive: false });

  function endMoveTouch(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === joyMove.id) {
        joyMove.active = false;
        joyMove.id = null;
        joyMove.dx = 0;
        joyMove.dy = 0;
        moveBase.classList.add('hidden');
      }
    }
  }
  moveZone.addEventListener('touchend', endMoveTouch);
  moveZone.addEventListener('touchcancel', endMoveTouch);

  // Aim Joystick
  aimZone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (joyAim.active || !gameState || gameState.paused || gameState.ended) return;
    const t = e.changedTouches[0];
    joyAim.active = true;
    joyAim.id = t.identifier;
    joyAim.startX = t.clientX;
    joyAim.startY = t.clientY;
    joyAim.dx = 0;
    joyAim.dy = 0;
    joyAim.moved = false;

    aimBase.style.left = `${t.clientX}px`;
    aimBase.style.top = `${t.clientY}px`;
    aimStick.style.transform = 'translate(0px, 0px)';
    aimBase.classList.remove('hidden');

    if (gameState.player.dragon.type === 'flame') {
      gameState.player.firingFlame = true;
    }
  }, { passive: false });

  aimZone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (!joyAim.active) return;
    for (const t of e.changedTouches) {
      if (t.identifier === joyAim.id) {
        let rx = t.clientX - joyAim.startX;
        let ry = t.clientY - joyAim.startY;
        const dist = Math.hypot(rx, ry);
        if (dist > 8) joyAim.moved = true;
        if (dist > MAX_JOY_DIST) {
          rx = (rx / dist) * MAX_JOY_DIST;
          ry = (ry / dist) * MAX_JOY_DIST;
        }
        joyAim.dx = rx / MAX_JOY_DIST;
        joyAim.dy = ry / MAX_JOY_DIST;
        aimStick.style.transform = `translate(${rx}px, ${ry}px)`;
      }
    }
  }, { passive: false });

  function endAimTouch(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === joyAim.id) {
        if (gameState && !gameState.paused && !gameState.ended) {
          const p = gameState.player;
          if (p.dragon.type === 'flame') {
            p.firingFlame = false;
          } else {
            let aimAngle = p.facingAngle;
            if (joyAim.moved && Math.hypot(joyAim.dx, joyAim.dy) > 0.15) {
              aimAngle = Math.atan2(joyAim.dy, joyAim.dx);
            } else if (appData.settings.autoAim) {
              aimAngle = getAutoAimAngle();
            }
            triggerPrimaryAttack(aimAngle);
          }
        }
        joyAim.active = false;
        joyAim.id = null;
        joyAim.dx = 0;
        joyAim.dy = 0;
        joyAim.moved = false;
        aimBase.classList.add('hidden');
      }
    }
  }
  aimZone.addEventListener('touchend', endAimTouch);
  aimZone.addEventListener('touchcancel', endAimTouch);

  // Desktop Mouse/Keyboard Fallback for testing on PC
  const keys = {};
  window.addEventListener('keydown', e => {
    keys[e.code] = true;
    if (e.code === 'Space') activateGadget();
  });
  window.addEventListener('keyup', e => { keys[e.code] = false; });

  canvas.addEventListener('mousedown', (e) => {
    if (!gameState || gameState.paused || gameState.ended) return;
    const rect = canvas.getBoundingClientRect();
    const wx = e.clientX - rect.left;
    const wy = (e.clientY - rect.top) + gameState.cameraY;
    const angle = Math.atan2(wy - gameState.player.y, wx - gameState.player.x);
    if (gameState.player.dragon.type === 'flame') {
      gameState.player.facingAngle = angle;
      gameState.player.firingFlame = true;
    } else {
      triggerPrimaryAttack(angle);
    }
  });
  window.addEventListener('mouseup', () => {
    if (gameState) gameState.player.firingFlame = false;
  });

  // Gadget Button
  gadgetBtn.addEventListener('touchstart', (e) => {
    e.preventDefault();
    e.stopPropagation();
    activateGadget();
  }, { passive: false });
  gadgetBtn.addEventListener('click', activateGadget);

  // Pause & End Controls
  document.getElementById('btn-pause').addEventListener('click', () => {
    if (!gameState || gameState.ended) return;
    gameState.paused = true;
    resetJoysticks();
    document.getElementById('modal-pause').classList.remove('hidden');
  });

  document.getElementById('btn-resume').addEventListener('click', () => {
    if (!gameState) return;
    gameState.paused = false;
    lastTimestamp = performance.now();
    document.getElementById('modal-pause').classList.add('hidden');
  });

  document.getElementById('btn-restart').addEventListener('click', () => {
    if (gameState) startNewGame(gameState.fairyCount);
  });

  document.getElementById('btn-quit').addEventListener('click', () => {
    gameState = null;
    refreshMenuUI();
    showScreen('menu');
  });

  document.getElementById('btn-end-retry').addEventListener('click', () => {
    if (gameState) startNewGame(gameState.fairyCount);
  });

  document.getElementById('btn-end-menu').addEventListener('click', () => {
    gameState = null;
    refreshMenuUI();
    showScreen('menu');
  });

  // ------------------------------------------------------------------------
  // 7. ATTACKS & GADGET EXECUTION
  // ------------------------------------------------------------------------
  function getAutoAimAngle() {
    if (!gameState || gameState.fairies.length === 0) {
      return gameState ? gameState.player.facingAngle : -Math.PI / 2;
    }
    const p = gameState.player;
    let nearest = null;
    let bestDist = Infinity;
    for (const f of gameState.fairies) {
      const d = Math.hypot(f.x - p.x, f.y - p.y);
      if (d < bestDist) {
        bestDist = d;
        nearest = f;
      }
    }
    return nearest ? Math.atan2(nearest.y - p.y, nearest.x - p.x) : p.facingAngle;
  }

  function triggerPrimaryAttack(angle) {
    const p = gameState.player;
    const d = p.dragon;
    if (p.ammo < 1) return;

    p.ammo -= 1;
    p.facingAngle = angle;

    if (d.type === 'projectile') {
      sfx.fireball();
      gameState.projectiles.push({
        x: p.x + Math.cos(angle) * (p.radius + 6),
        y: p.y + Math.sin(angle) * (p.radius + 6),
        vx: Math.cos(angle) * d.projSpeed,
        vy: Math.sin(angle) * d.projSpeed,
        radius: d.projRadius,
        damage: d.damage,
        distLeft: d.range,
        pierce: d.pierce,
        hitSet: new Set(),
        isSnipe: false
      });
    } else if (d.type === 'ring') {
      sfx.ring();
      gameState.rings.push({
        x: p.x,
        y: p.y,
        maxRadius: d.range,
        currentRadius: p.radius,
        elapsed: 0,
        duration: d.ringDuration,
        damage: d.damage,
        knockback: 0,
        hitSet: new Set()
      });
    }
  }

  function activateGadget() {
    if (!gameState || gameState.paused || gameState.ended) return;
    const p = gameState.player;
    if (p.gadgetCd > 0) return;

    const g = p.gadget;
    p.gadgetCd = g.cooldown;

    if (g.id === 'snipe') {
      // Infinite range 10 DMG fire bolt aimed at stick or nearest fairy
      let angle = p.facingAngle;
      if (joyAim.active && joyAim.moved) {
        angle = Math.atan2(joyAim.dy, joyAim.dx);
      } else {
        angle = getAutoAimAngle();
      }
      p.facingAngle = angle;
      sfx.snipe();
      addShake(0.14);
      gameState.projectiles.push({
        x: p.x + Math.cos(angle) * 18,
        y: p.y + Math.sin(angle) * 18,
        vx: Math.cos(angle) * 950,
        vy: Math.sin(angle) * 950,
        radius: 10,
        damage: 10,
        distLeft: 99999,
        pierce: false,
        hitSet: new Set(),
        isSnipe: true
      });
    } else if (g.id === 'dash') {
      // Dash forward and leave burning fire patches in path
      let angle = p.facingAngle;
      if (joyMove.active && Math.hypot(joyMove.dx, joyMove.dy) > 0.1) {
        angle = Math.atan2(joyMove.dy, joyMove.dx);
      }
      p.dashAngle = angle;
      p.dashTimer = 0.22;
      p.dashTrailTimer = 0;
      sfx.dash();
    } else if (g.id === 'nova') {
      // Knockback ring dealing 5 DMG
      sfx.ring();
      addShake(0.16);
      gameState.rings.push({
        x: p.x,
        y: p.y,
        maxRadius: 185,
        currentRadius: p.radius,
        elapsed: 0,
        duration: 0.3,
        damage: 5,
        knockback: 140,
        hitSet: new Set()
      });
    } else if (g.id === 'refill') {
      // Instant full ammo / fuel refill
      sfx.refill();
      if (p.dragon.type === 'flame') {
        p.fuel = p.dragon.maxFuel;
        p.fuelReloading = false;
        p.fuelReloadTimer = 0;
      } else {
        p.ammo = p.dragon.maxAmmo;
        p.reloadProgress = 0;
      }
      spawnBurst(p.x, p.y, '#ffe600', 16);
    }
  }

  function addShake(dur) {
    if (appData.settings.shake && gameState) {
      gameState.shakeTime = Math.max(gameState.shakeTime, dur);
    }
  }

  function spawnBurst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 140;
      gameState.particles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.25 + Math.random() * 0.25,
        maxLife: 0.5,
        color,
        size: 2.5 + Math.random() * 3
      });
    }
  }

  function damageFairy(fairy, amount, knockX = 0, knockY = 0) {
    fairy.hp -= amount;
    fairy.x = Math.max(24, Math.min(gameState.arenaW - 24, fairy.x + knockX));
    fairy.y = Math.max(24, Math.min(gameState.arenaH - 24, fairy.y + knockY));
    spawnBurst(fairy.x, fairy.y, '#ff7b00', 6);

    if (fairy.hp <= 0) {
      sfx.fairyPop();
      addShake(fairy.isBoss ? 0.25 : 0.08);
      spawnBurst(fairy.x, fairy.y, fairy.color, fairy.isBoss ? 32 : 16);
      const idx = gameState.fairies.indexOf(fairy);
      if (idx !== -1) gameState.fairies.splice(idx, 1);
    }
  }

  // ------------------------------------------------------------------------
  // 8. MAIN UPDATE LOOP
  // ------------------------------------------------------------------------
  function gameLoop(ts) {
    if (!gameState) return;
    const dt = Math.min(0.05, (ts - lastTimestamp) / 1000);
    lastTimestamp = ts;

    if (!gameState.paused && !gameState.ended) {
      updateGame(dt);
    }
    renderGame();
    renderMinimap();

    animFrameId = requestAnimationFrame(gameLoop);
  }

  function updateGame(dt) {
    const gs = gameState;
    const p = gs.player;
    gs.elapsed += dt;
    if (gs.shakeTime > 0) gs.shakeTime = Math.max(0, gs.shakeTime - dt);
    if (p.invulnFlash > 0) p.invulnFlash = Math.max(0, p.invulnFlash - dt);

    // 1. Dragon Passive Regen (+1 HP every 2 seconds)
    if (p.hp < p.maxHp) {
      p.regenTimer += dt;
      if (p.regenTimer >= 2.0) {
        p.regenTimer -= 2.0;
        p.hp = Math.min(p.maxHp, p.hp + 1);
      }
    } else {
      p.regenTimer = 0;
    }

    // 2. Gadget Cooldown
    if (p.gadgetCd > 0) {
      p.gadgetCd = Math.max(0, p.gadgetCd - dt);
    }

    // 3. Weapon Reload / Fuel Management
    const d = p.dragon;
    if (d.type === 'flame') {
      if (p.fuelReloading) {
        p.firingFlame = false;
        p.fuelReloadTimer += dt;
        p.fuel = (p.fuelReloadTimer / d.fullReloadTime) * d.maxFuel;
        if (p.fuelReloadTimer >= d.fullReloadTime) {
          p.fuel = d.maxFuel;
          p.fuelReloading = false;
          p.fuelReloadTimer = 0;
        }
      } else if (p.firingFlame) {
        if (joyAim.active && joyAim.moved) {
          p.facingAngle = Math.atan2(joyAim.dy, joyAim.dx);
        }
        p.fuel -= dt;
        p.flameTickTimer += dt;

        // Visual flame particles
        if (Math.random() < 0.75) {
          const spread = (Math.random() - 0.5) * d.coneAngle * 1.8;
          const fa = p.facingAngle + spread;
          const spd = 230 + Math.random() * 140;
          gs.particles.push({
            x: p.x + Math.cos(p.facingAngle) * 14,
            y: p.y + Math.sin(p.facingAngle) * 14,
            vx: Math.cos(fa) * spd,
            vy: Math.sin(fa) * spd,
            life: 0.35,
            maxLife: 0.35,
            color: Math.random() < 0.5 ? '#ff5500' : '#ffaa00',
            size: 5
          });
        }

        // Apply 3 DMG/sec continuously in 0.2s ticks (0.6 DMG per tick)
        if (p.flameTickTimer >= 0.2) {
          const tickDmg = d.damagePerSec * p.flameTickTimer;
          p.flameTickTimer = 0;
          sfx.flame();
          for (let i = gs.fairies.length - 1; i >= 0; i--) {
            const f = gs.fairies[i];
            const dist = Math.hypot(f.x - p.x, f.y - p.y);
            if (dist <= d.range + f.radius) {
              const ang = Math.atan2(f.y - p.y, f.x - p.x);
              let diff = Math.abs(((ang - p.facingAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
              if (diff <= d.coneAngle) {
                damageFairy(f, tickDmg);
              }
            }
          }
        }

        if (p.fuel <= 0) {
          p.fuel = 0;
          p.firingFlame = false;
          p.fuelReloading = true;
          p.fuelReloadTimer = 0;
        }
      }
    } else {
      // Standard 3-slot ammo reload
      if (p.ammo < d.maxAmmo) {
        p.reloadProgress += dt / d.reloadTime;
        if (p.reloadProgress >= 1) {
          p.ammo += 1;
          p.reloadProgress = p.ammo < d.maxAmmo ? p.reloadProgress - 1 : 0;
        }
      }
    }

    // 4. Dragon Movement (Dash or Joystick/Keyboard)
    if (p.dashTimer > 0) {
      p.dashTimer -= dt;
      const dashSpeed = 760;
      p.x += Math.cos(p.dashAngle) * dashSpeed * dt;
      p.y += Math.sin(p.dashAngle) * dashSpeed * dt;
      p.dashTrailTimer += dt;
      if (p.dashTrailTimer >= 0.03) {
        p.dashTrailTimer = 0;
        gs.firePatches.push({
          x: p.x,
          y: p.y,
          radius: 22,
          life: 1.6,
          tickTimer: 0,
          damage: 4
        });
      }
    } else {
      let mx = joyMove.dx;
      let my = joyMove.dy;
      if (keys['KeyW'] || keys['ArrowUp']) my -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) my += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) mx += 1;

      const mag = Math.hypot(mx, my);
      if (mag > 0.05) {
        const norm = Math.min(1, mag);
        const ang = Math.atan2(my, mx);
        p.x += Math.cos(ang) * p.speed * norm * dt;
        p.y += Math.sin(ang) * p.speed * norm * dt;
        if (!joyAim.active) p.facingAngle = ang;
      }
    }

    // Clamp player to arena bounds
    p.x = Math.max(p.radius + 6, Math.min(gs.arenaW - p.radius - 6, p.x));
    p.y = Math.max(p.radius + 6, Math.min(gs.arenaH - p.radius - 6, p.y));

    // Smooth vertical camera follow (top-to-bottom scroll)
    const viewH = window.innerHeight;
    if (gs.arenaH > viewH) {
      const targetCamY = Math.max(0, Math.min(gs.arenaH - viewH, p.y - viewH * 0.55));
      gs.cameraY += (targetCamY - gs.cameraY) * Math.min(1, dt * 10);
    } else {
      gs.cameraY = 0;
    }

    // 5. Update Dragon Projectiles
    for (let i = gs.projectiles.length - 1; i >= 0; i--) {
      const proj = gs.projectiles[i];
      const stepX = proj.vx * dt;
      const stepY = proj.vy * dt;
      proj.x += stepX;
      proj.y += stepY;
      proj.distLeft -= Math.hypot(stepX, stepY);

      if (Math.random() < 0.6) {
        gs.particles.push({
          x: proj.x, y: proj.y,
          vx: (Math.random() - 0.5) * 40,
          vy: (Math.random() - 0.5) * 40,
          life: 0.18, maxLife: 0.18,
          color: proj.isSnipe ? '#ffe600' : '#ff7b00',
          size: proj.radius * 0.6
        });
      }

      let removeProj = false;
      if (
        proj.distLeft <= 0 ||
        proj.x < 0 || proj.x > gs.arenaW ||
        proj.y < 0 || proj.y > gs.arenaH
      ) {
        removeProj = true;
      }

      for (let j = gs.fairies.length - 1; j >= 0; j--) {
        const f = gs.fairies[j];
        if (proj.hitSet.has(f)) continue;
        if (Math.hypot(proj.x - f.x, proj.y - f.y) <= proj.radius + f.radius) {
          proj.hitSet.add(f);
          damageFairy(f, proj.damage);
          if (!proj.pierce) {
            removeProj = true;
            break;
          }
        }
      }

      if (removeProj) gs.projectiles.splice(i, 1);
    }

    // 6. Update Expanding Fire Rings (DeepBlue & Fire Nova)
    for (let i = gs.rings.length - 1; i >= 0; i--) {
      const ring = gs.rings[i];
      ring.elapsed += dt;
      const progress = Math.min(1, ring.elapsed / ring.duration);
      ring.currentRadius = p.radius + (ring.maxRadius - p.radius) * progress;

      for (let j = gs.fairies.length - 1; j >= 0; j--) {
        const f = gs.fairies[j];
        if (ring.hitSet.has(f)) continue;
        if (Math.hypot(f.x - ring.x, f.y - ring.y) <= ring.currentRadius + f.radius) {
          ring.hitSet.add(f);
          let kx = 0, ky = 0;
          if (ring.knockback > 0) {
            const ka = Math.atan2(f.y - ring.y, f.x - ring.x);
            kx = Math.cos(ka) * ring.knockback;
            ky = Math.sin(ka) * ring.knockback;
          }
          damageFairy(f, ring.damage, kx, ky);
        }
      }

      if (ring.elapsed >= ring.duration) gs.rings.splice(i, 1);
    }

    // 7. Update Flame Dash Fire Patches
    for (let i = gs.firePatches.length - 1; i >= 0; i--) {
      const patch = gs.firePatches[i];
      patch.life -= dt;
      patch.tickTimer += dt;
      if (patch.tickTimer >= 0.25) {
        patch.tickTimer = 0;
        for (let j = gs.fairies.length - 1; j >= 0; j--) {
          const f = gs.fairies[j];
          if (Math.hypot(f.x - patch.x, f.y - patch.y) <= patch.radius + f.radius) {
            damageFairy(f, patch.damage * 0.25);
          }
        }
      }
      if (patch.life <= 0) gs.firePatches.splice(i, 1);
    }

    // 8. Update Fairies AI (Patrol -> Stop & Shoot -> Brief Chase -> Return)
    for (const f of gs.fairies) {
      const distToPlayer = Math.hypot(p.x - f.x, p.y - f.y);
      const distFromHome = Math.hypot(f.x - f.homeX, f.y - f.homeY);

      if (distToPlayer <= f.detectRadius) {
        // Player inside radius: stop moving and shoot every 1.0s
        f.state = 'shoot';
        f.shootTimer += dt;
        if (f.shootTimer >= 1.0) {
          f.shootTimer -= 1.0;
          const ang = Math.atan2(p.y - f.y, p.x - f.x);
          sfx.dust();
          gs.dustBullets.push({
            x: f.x + Math.cos(ang) * f.radius,
            y: f.y + Math.sin(ang) * f.radius,
            vx: Math.cos(ang) * (f.isBoss ? 290 : 235),
            vy: Math.sin(ang) * (f.isBoss ? 290 : 235),
            radius: f.isBoss ? 7 : 4,
            damage: f.damage,
            color: f.color,
            life: 2.2
          });
        }
      } else if (
        (f.state === 'shoot' || f.state === 'chase') &&
        distToPlayer <= f.leashRadius &&
        distFromHome < 130
      ) {
        // Player ran out of range: chase briefly before giving up
        f.state = 'chase';
        const ang = Math.atan2(p.y - f.y, p.x - f.x);
        f.x += Math.cos(ang) * f.chaseSpeed * dt;
        f.y += Math.sin(ang) * f.chaseSpeed * dt;
      } else {
        // Give up and resume circular patrol around home anchor
        f.state = 'patrol';
        f.patrolAngle += dt * 1.4;
        const targetX = f.homeX + Math.cos(f.patrolAngle) * f.patrolRadius;
        const targetY = f.homeY + Math.sin(f.patrolAngle) * f.patrolRadius;
        f.x += (targetX - f.x) * Math.min(1, dt * 3);
        f.y += (targetY - f.y) * Math.min(1, dt * 3);
      }
    }

    // 9. Update Fairy Dust Bullets
    for (let i = gs.dustBullets.length - 1; i >= 0; i--) {
      const b = gs.dustBullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      if (Math.hypot(b.x - p.x, b.y - p.y) <= b.radius + p.radius) {
        p.hp = Math.max(0, p.hp - b.damage);
        p.invulnFlash = 0.14;
        sfx.hurt();
        addShake(0.1);
        spawnBurst(p.x, p.y, b.color, 6);
        gs.dustBullets.splice(i, 1);
        continue;
      }

      if (
        b.life <= 0 ||
        b.x < 0 || b.x > gs.arenaW ||
        b.y < 0 || b.y > gs.arenaH
      ) {
        gs.dustBullets.splice(i, 1);
      }
    }

    // 10. Update Particles
    for (let i = gs.particles.length - 1; i >= 0; i--) {
      const pt = gs.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) gs.particles.splice(i, 1);
    }

    // 11. HUD & Win/Loss Checks
    hudTimer.textContent = formatTime(gs.elapsed);
    hudFairies.textContent = `Fairies: ${gs.fairies.length}`;

    if (p.gadgetCd > 0) {
      gadgetBtn.classList.add('on-cooldown');
      gadgetCdText.classList.remove('hidden');
      gadgetCdText.textContent = `${p.gadgetCd.toFixed(1)}s`;
    } else {
      gadgetBtn.classList.remove('on-cooldown');
      gadgetCdText.classList.add('hidden');
    }

    if (p.hp <= 0) {
      endRound(false);
    } else if (gs.fairies.length === 0) {
      endRound(true);
    }
  }

  function endRound(victory) {
    gameState.ended = true;
    resetJoysticks();

    const titleEl = document.getElementById('end-title');
    const subEl = document.getElementById('end-subtitle');
    const recEl = document.getElementById('end-record');
    recEl.classList.add('hidden');

    if (victory) {
      sfx.win();
      titleEl.textContent = 'ALL FAIRIES BURNED!';
      titleEl.style.color = '#39ff14';
      subEl.textContent = `Final Time: ${formatTime(gameState.elapsed)} (${gameState.fairyCount} Fairies)`;

      const profile = getCurrentProfile();
      if (profile) {
        const prev = profile.bestTimes[gameState.fairyCount];
        if (prev == null || gameState.elapsed < prev) {
          profile.bestTimes[gameState.fairyCount] = Number(gameState.elapsed.toFixed(2));
          saveStorage();
          recEl.classList.remove('hidden');
        }
      }
    } else {
      sfx.hurt();
      titleEl.textContent = 'DRAGON DEFEATED!';
      titleEl.style.color = '#ff3131';
      subEl.textContent = `${gameState.fairies.length} fairies remained.`;
    }

    document.getElementById('modal-end').classList.remove('hidden');
  }

  // ------------------------------------------------------------------------
  // 9. CANVAS RENDERING & MINIMAP
  // ------------------------------------------------------------------------
  function renderGame() {
    if (!gameState) return;
    const gs = gameState;
    const p = gs.player;
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();

    // Screen shake offset
    if (gs.shakeTime > 0) {
      const sx = (Math.random() - 0.5) * 9;
      const sy = (Math.random() - 0.5) * 9;
      ctx.translate(sx, sy);
    }

    // Center horizontally if screen is wider than arenaW, and apply vertical scroll
    const offsetX = Math.max(0, (viewW - gs.arenaW) / 2);
    ctx.translate(offsetX, -gs.cameraY);

    // Subtle Neon Arena Grid & Border
    ctx.strokeStyle = 'rgba(0, 243, 255, 0.07)';
    ctx.lineWidth = 1;
    const gridStep = 80;
    for (let gx = 0; gx <= gs.arenaW; gx += gridStep) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, gs.arenaH);
      ctx.stroke();
    }
    for (let gy = 0; gy <= gs.arenaH; gy += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(gs.arenaW, gy);
      ctx.stroke();
    }

    ctx.strokeStyle = '#ff7b00';
    ctx.lineWidth = 3;
    ctx.shadowBlur = 12;
    ctx.shadowColor = '#ff7b00';
    ctx.strokeRect(2, 2, gs.arenaW - 4, gs.arenaH - 4);
    ctx.shadowBlur = 0;

    // Flame Dash Trail Patches
    for (const patch of gs.firePatches) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, patch.life * 0.6);
      ctx.fillStyle = '#ff5500';
      ctx.shadowBlur = 16;
      ctx.shadowColor = '#ff7b00';
      ctx.beginPath();
      ctx.arc(patch.x, patch.y, patch.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Expanding Fire Rings
    for (const ring of gs.rings) {
      ctx.save();
      ctx.strokeStyle = ring.knockback > 0 ? '#ffe600' : '#ff7b00';
      ctx.lineWidth = 5;
      ctx.shadowBlur = 18;
      ctx.shadowColor = '#ff5500';
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.currentRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Aim Trajectory Guide when dragging Right Joystick
    if (joyAim.active && joyAim.moved) {
      const aimAng = Math.atan2(joyAim.dy, joyAim.dx);
      const d = p.dragon;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 140, 0, 0.45)';
      ctx.fillStyle = 'rgba(255, 123, 0, 0.12)';
      ctx.lineWidth = 2;

      if (d.type === 'projectile') {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + Math.cos(aimAng) * d.range, p.y + Math.sin(aimAng) * d.range);
        ctx.stroke();
      } else if (d.type === 'ring') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, d.range, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (d.type === 'flame') {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.arc(p.x, p.y, d.range, aimAng - d.coneAngle, aimAng + d.coneAngle);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Fairies (Multicolor Neon Triangles + Boss Triangle)
    for (const f of gs.fairies) {
      ctx.save();
      ctx.translate(f.x, f.y);

      // Subtle aggro radius ring when engaged
      if (f.state !== 'patrol') {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, f.detectRadius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw Triangle
      ctx.rotate(f.patrolAngle * 0.5);
      ctx.strokeStyle = f.color;
      ctx.fillStyle = f.isBoss ? 'rgba(255, 230, 0, 0.25)' : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = f.isBoss ? 3.5 : 2.2;
      ctx.shadowBlur = f.isBoss ? 20 : 12;
      ctx.shadowColor = f.color;

      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
        const vx = Math.cos(a) * f.radius;
        const vy = Math.sin(a) * f.radius;
        if (k === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Fairy HP Bar above triangle
      const barW = f.isBoss ? 42 : 24;
      const barH = f.isBoss ? 5 : 3.5;
      const bx = f.x - barW / 2;
      const by = f.y - f.radius - 10;
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = f.isBoss ? '#ffe600' : f.color;
      ctx.fillRect(bx, by, barW * Math.max(0, f.hp / f.maxHp), barH);
    }

    // Fairy Dust Bullets
    for (const b of gs.dustBullets) {
      ctx.save();
      ctx.fillStyle = b.color;
      ctx.shadowBlur = 10;
      ctx.shadowColor = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Dragon Fireballs / Snipe Bolts
    for (const proj of gs.projectiles) {
      ctx.save();
      ctx.fillStyle = proj.isSnipe ? '#ffe600' : '#ff7b00';
      ctx.shadowBlur = 16;
      ctx.shadowColor = proj.isSnipe ? '#ffe600' : '#ff4500';
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, proj.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Particles
    for (const pt of gs.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Dragon Player Dot
    ctx.save();
    const dColor = p.invulnFlash > 0 ? '#ffffff' : p.dragon.color;
    ctx.fillStyle = dColor;
    ctx.shadowBlur = 20;
    ctx.shadowColor = dColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();

    // Direction Indicator Nib
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(
      p.x + Math.cos(p.facingAngle) * (p.radius + 5),
      p.y + Math.sin(p.facingAngle) * (p.radius + 5)
    );
    ctx.stroke();
    ctx.restore();

    // Brawl Stars-Style Health + Segmented Ammo / Fuel Bar UNDER Dragon
    const hudW = 46;
    const hudX = p.x - hudW / 2;
    const hpY = p.y + p.radius + 7;

    // Health Bar (100 HP)
    ctx.fillStyle = '#18202c';
    ctx.fillRect(hudX, hpY, hudW, 5);
    ctx.fillStyle = p.hp > 30 ? '#39ff14' : '#ff3131';
    ctx.fillRect(hudX, hpY, hudW * (p.hp / p.maxHp), 5);

    // Ammo / Fuel Bar right beneath Health Bar
    const ammoY = hpY + 7;
    if (p.dragon.type === 'flame') {
      ctx.fillStyle = '#18202c';
      ctx.fillRect(hudX, ammoY, hudW, 4);
      ctx.fillStyle = p.fuelReloading ? '#6b7280' : '#ff7b00';
      ctx.fillRect(hudX, ammoY, hudW * (p.fuel / p.dragon.maxFuel), 4);
    } else {
      const slots = p.dragon.maxAmmo;
      const gap = 2;
      const slotW = (hudW - gap * (slots - 1)) / slots;
      for (let s = 0; s < slots; s++) {
        const sx = hudX + s * (slotW + gap);
        ctx.fillStyle = '#18202c';
        ctx.fillRect(sx, ammoY, slotW, 4);
        if (s < p.ammo) {
          ctx.fillStyle = '#ff8c00';
          ctx.fillRect(sx, ammoY, slotW, 4);
        } else if (s === p.ammo) {
          ctx.fillStyle = 'rgba(255, 140, 0, 0.45)';
          ctx.fillRect(sx, ammoY, slotW * p.reloadProgress, 4);
        }
      }
    }

    ctx.restore();
  }

  function renderMinimap() {
    if (!gameState) return;
    const gs = gameState;
    const mw = miniCanvas.width;
    const mh = miniCanvas.height;

    miniCtx.fillStyle = '#030508';
    miniCtx.fillRect(0, 0, mw, mh);

    // Viewport Frame indicator on minimap
    const viewH = window.innerHeight;
    const camTopRatio = gs.cameraY / gs.arenaH;
    const camHeightRatio = Math.min(1, viewH / gs.arenaH);
    miniCtx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    miniCtx.lineWidth = 1;
    miniCtx.strokeRect(1, camTopRatio * mh, mw - 2, camHeightRatio * mh);

    // Fairies on Minimap (Yellow dot for Boss, glowing dots for regular fairies)
    for (const f of gs.fairies) {
      const mx = (f.x / gs.arenaW) * mw;
      const my = (f.y / gs.arenaH) * mh;
      miniCtx.fillStyle = f.isBoss ? '#ffe600' : f.color;
      miniCtx.beginPath();
      miniCtx.arc(mx, my, f.isBoss ? 3.8 : 2.1, 0, Math.PI * 2);
      miniCtx.fill();
    }

    // Dragon Marker on Minimap
    const px = (gs.player.x / gs.arenaW) * mw;
    const py = (gs.player.y / gs.arenaH) * mh;
    miniCtx.fillStyle = '#ffffff';
    miniCtx.beginPath();
    miniCtx.arc(px, py, 3.2, 0, Math.PI * 2);
    miniCtx.fill();
  }

  // ------------------------------------------------------------------------
  // 10. OFFLINE SERVICE WORKER REGISTRATION
  // ------------------------------------------------------------------------
  if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        reg.update();
      })
      .catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
  });

  let isRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (isRefreshing) return;
    isRefreshing = true;
    window.location.reload();
  });
}
})();

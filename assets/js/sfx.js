/**
 * Rihla v3 Audio Engine
 * - Background Ambience: User's Gemini-generated audio (`assets/audio/ambient_city.mp3`),
 *   looping cleanly at ~40% reduced volume (0.52) so it sits comfortably beneath gameplay SFX.
 * - Sound Effects: Surface-aware footsteps (cobblestone, lush grass, desert sand) + UI clicks.
 * - Proximity Spatial SFX: Stereo-panned oasis water waves, stone well & stone fountain
 *   water trickles, and gentle camel proximity grumbles.
 */
(function (global) {
  'use strict';

  const AudioCtx = global.AudioContext || global.webkitAudioContext;
  const BG_URL = 'assets/audio/ambient_city.mp3';
  const BG_VOLUME = 0.52; // Reduced ~35-40% from full loudness for comfortable background ambience

  let ctx = null;
  let whiteBuf = null;
  let pinkBuf = null;
  let muted = false;
  let masterGain = null;
  let proxStarted = false;

  // User's background ambience track (HTML5 Audio — works seamlessly online & offline)
  let bgAudio = null;
  let bgPlayRequested = false;

  // Proximity-only continuous water beds (silent at 0.0001 unless standing near water/fountain/well)
  let oasisGain = null;
  let oasisPanner = null;
  let oasisFilter = null;
  let wellGain = null;
  let wellPanner = null;

  const anchors = {
    water: [],
    fountains: [],
    camels: []
  };

  let nextDripIn = 0.7;
  let nextCamelIn = 2.0;
  let wavePhase = 0;

  function initBgAudio() {
    if (bgAudio) return bgAudio;
    try {
      bgAudio = new Audio(BG_URL);
      bgAudio.loop = true;
      bgAudio.preload = 'auto';
      bgAudio.volume = muted ? 0 : BG_VOLUME;
    } catch (_) {
      bgAudio = null;
    }
    return bgAudio;
  }

  function startBgAudio() {
    const el = initBgAudio();
    if (!el || muted) return;
    el.volume = BG_VOLUME;
    if (el.paused) {
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    bgPlayRequested = true;
  }

  function createNoiseBuffers(ac) {
    if (whiteBuf && pinkBuf) return;
    const len = Math.floor(ac.sampleRate * 3.0);
    whiteBuf = ac.createBuffer(1, len, ac.sampleRate);
    pinkBuf = ac.createBuffer(1, len, ac.sampleRate);
    const wd = whiteBuf.getChannelData(0);
    const pd = pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      wd[i] = w;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045;
      b6 = w * 0.115926;
    }
  }

  function makePanner(ac, panVal) {
    if (typeof ac.createStereoPanner === 'function') {
      const p = ac.createStereoPanner();
      p.pan.value = Math.max(-0.9, Math.min(0.9, panVal || 0));
      return p;
    }
    const g = ac.createGain();
    g.pan = { value: 0, setTargetAtTime: () => {} };
    return g;
  }

  function startProximityWaterBeds(ac) {
    if (proxStarted) return;
    proxStarted = true;
    createNoiseBuffers(ac);

    // 1. Proximity Oasis Water Lapping (silent unless near Eastern Oasis!)
    const oasisSrc = ac.createBufferSource();
    oasisSrc.buffer = pinkBuf;
    oasisSrc.loop = true;
    oasisFilter = ac.createBiquadFilter();
    oasisFilter.type = 'bandpass';
    oasisFilter.frequency.value = 600;
    oasisFilter.Q.value = 0.85;
    oasisGain = ac.createGain();
    oasisGain.gain.value = 0.0001;
    oasisPanner = makePanner(ac, 0);
    oasisSrc.connect(oasisFilter);
    oasisFilter.connect(oasisGain);
    oasisGain.connect(oasisPanner);
    oasisPanner.connect(masterGain);
    oasisSrc.start(0, 0.4);

    // 2. Proximity Stone Well & Stone Fountain Water Trickle
    const wellSrc = ac.createBufferSource();
    wellSrc.buffer = whiteBuf;
    wellSrc.loop = true;
    const wellFlt = ac.createBiquadFilter();
    wellFlt.type = 'bandpass';
    wellFlt.frequency.value = 1620;
    wellFlt.Q.value = 2.5;
    wellGain = ac.createGain();
    wellGain.gain.value = 0.0001;
    wellPanner = makePanner(ac, 0);
    wellSrc.connect(wellFlt);
    wellFlt.connect(wellGain);
    wellGain.connect(wellPanner);
    wellPanner.connect(masterGain);
    wellSrc.start(0, 1.1);
  }

  function ensure() {
    startBgAudio();
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 1;
      masterGain.connect(ctx.destination);
      createNoiseBuffers(ctx);
      startProximityWaterBeds(ctx);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function registerWorld(data) {
    anchors.water.length = 0;
    anchors.fountains.length = 0;
    anchors.camels.length = 0;

    const tile = data.tileSize;
    for (let r = 0; r < data.rows; r++) {
      for (let c = 0; c < data.cols; c++) {
        if (data.grid[r][c] === 4) {
          anchors.water.push({ x: (c + 0.5) * tile, y: (r + 0.5) * tile });
        }
      }
    }

    data.props.forEach((p) => {
      if (p.t === 'stone_well' || p.t === 'stone_fountain') {
        anchors.fountains.push({ x: p.x, y: p.y });
      } else if (p.t === 'animal_camel') {
        anchors.camels.push({ x: p.x, y: p.y });
      }
    });
  }

  function findNearest(list, px, py) {
    let best = null;
    let bestD2 = Infinity;
    for (let i = 0; i < list.length; i++) {
      const dx = list[i].x - px;
      const dy = list[i].y - py;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = { x: list[i].x, y: list[i].y, dx, dy, dist: Math.sqrt(d2) };
      }
    }
    return best;
  }

  function playWaterDrop(vol, pan) {
    if (muted || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const panner = makePanner(ctx, pan);
    panner.connect(masterGain);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const base = 780 + Math.random() * 500;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base * 0.72, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.065);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol * 0.04, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    osc.connect(g);
    g.connect(panner);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  function playCamelSound(vol, pan) {
    if (muted || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const panner = makePanner(ctx, pan);
    panner.connect(masterGain);

    const dur = 0.65 + Math.random() * 0.3;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const fStart = 92 + Math.random() * 16;
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.linearRampToValueAtTime(fStart * 0.84, now + dur * 0.55);
    osc.frequency.exponentialRampToValueAtTime(68, now + dur);

    const vib = ctx.createOscillator();
    const vibG = ctx.createGain();
    vib.frequency.value = 18 + Math.random() * 6;
    vibG.gain.value = 9;
    vib.connect(vibG);
    vibG.connect(osc.frequency);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(300, now);
    formant.frequency.linearRampToValueAtTime(215, now + dur);
    formant.Q.value = 3.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol * 0.12, now + 0.12);
    g.gain.setValueAtTime(vol * 0.10, now + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(formant);
    formant.connect(g);
    g.connect(panner);
    osc.start(now);
    vib.start(now);
    osc.stop(now + dur + 0.03);
    vib.stop(now + dur + 0.03);
  }

  function updateSpatial(px, py, dt) {
    if (muted || !ctx || ctx.state !== 'running' || !proxStarted) return;
    const now = ctx.currentTime;

    // 1. Proximity Oasis Water Lapping
    const nearWater = findNearest(anchors.water, px, py);
    const waterMaxDist = 720;
    let waterProx = 0;
    if (nearWater && nearWater.dist < waterMaxDist) {
      waterProx = Math.pow(1 - nearWater.dist / waterMaxDist, 1.65);
      wavePhase += dt * 1.35;
      const swell = 0.65 + 0.35 * Math.sin(wavePhase);
      oasisGain.gain.setTargetAtTime(waterProx * 0.14 * swell, now, 0.14);
      oasisFilter.frequency.setTargetAtTime(480 + 340 * swell, now, 0.16);
      const pan = Math.max(-0.88, Math.min(0.88, nearWater.dx / 380));
      oasisPanner.pan.setTargetAtTime(pan, now, 0.1);
    } else {
      oasisGain.gain.setTargetAtTime(0.0001, now, 0.2);
    }

    // 2. Proximity Stone Well & Stone Fountain Trickle
    const nearFountain = findNearest(anchors.fountains, px, py);
    const fountainMaxDist = 380;
    let fountainProx = 0;
    if (nearFountain && nearFountain.dist < fountainMaxDist) {
      fountainProx = Math.pow(1 - nearFountain.dist / fountainMaxDist, 1.55);
      wellGain.gain.setTargetAtTime(fountainProx * 0.055, now, 0.12);
      const pan = Math.max(-0.85, Math.min(0.85, nearFountain.dx / 250));
      wellPanner.pan.setTargetAtTime(pan, now, 0.1);
    } else {
      wellGain.gain.setTargetAtTime(0.0001, now, 0.2);
    }

    // Gentle water droplets only when close to oasis, fountain or well
    const maxWaterDrop = Math.max(waterProx * 0.72, fountainProx);
    if (maxWaterDrop > 0.14) {
      nextDripIn -= dt;
      if (nextDripIn <= 0) {
        const src = fountainProx >= waterProx * 0.72 ? nearFountain : nearWater;
        const pan = src ? Math.max(-0.85, Math.min(0.85, src.dx / 280)) : 0;
        playWaterDrop(maxWaterDrop, pan);
        nextDripIn = 0.6 + Math.random() * 1.2;
      }
    }

    // 3. Proximity Camel Sound (only when walking right near a camel!)
    const nearCamel = findNearest(anchors.camels, px, py);
    if (nearCamel && nearCamel.dist < 520) {
      nextCamelIn -= dt;
      if (nextCamelIn <= 0) {
        const prox = Math.pow(1 - nearCamel.dist / 520, 1.4);
        const pan = Math.max(-0.88, Math.min(0.88, nearCamel.dx / 300));
        playCamelSound(0.24 + prox * 0.76, pan);
        nextCamelIn = 5.0 + Math.random() * 5.2;
      }
    } else {
      nextCamelIn = Math.min(nextCamelIn, 1.4);
    }
  }

  /* =========================================================
     SURFACE-AWARE FOOTSTEPS ('stone' | 'grass' | 'sand') & CLICKS
     ========================================================= */
  function playFootstep(stepIdx, surface) {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;

    const now = ac.currentTime;
    const jitter = (Math.random() - 0.5) * 14;
    const isStone = surface === 'stone';
    const isGrass = surface === 'grass';

    const baseFreq = (isStone ? 128 : isGrass ? 78 : 92) + (stepIdx % 2 === 0 ? 9 : -6) + jitter;

    const osc = ac.createOscillator();
    const og = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.065);

    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(isStone ? 0.13 : isGrass ? 0.065 : 0.09, now + 0.008);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(og);
    og.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.08);

    const src = ac.createBufferSource();
    src.buffer = whiteBuf;
    const flt = ac.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime((isStone ? 1420 : isGrass ? 1850 : 960) + jitter * 15, now);
    flt.Q.setValueAtTime(isGrass ? 1.1 : 1.4, now);

    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(isStone ? 0.065 : isGrass ? 0.075 : 0.085, now + 0.01);
    ng.gain.exponentialRampToValueAtTime(0.001, now + (isGrass ? 0.085 : 0.072));

    src.connect(flt);
    flt.connect(ng);
    ng.connect(masterGain);
    src.start(now, Math.random() * 1.5, 0.09);
  }

  function playClick() {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.04);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.065, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  function toggleMute() {
    muted = !muted;
    if (bgAudio) {
      if (muted) {
        bgAudio.pause();
      } else {
        bgAudio.volume = BG_VOLUME;
        bgAudio.play().catch(() => {});
      }
    } else if (!muted) {
      startBgAudio();
    }

    if (!muted) ensure();
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.06);
    }
    return muted;
  }

  global.RIHLA_CITY_SFX = {
    unlock: ensure,
    registerWorld,
    updateSpatial,
    playFootstep,
    playClick,
    isMuted: () => muted,
    toggleMute
  };
})(window);

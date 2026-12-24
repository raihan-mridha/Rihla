/**
 * Rihla v4 — Walkable 2.5D Ancient City Engine
 * - Organic 16-bitmask feathered grass edges (zero hard square grid borders against cobble/sand/gravel!)
 * - Soft watercolor-blended wildflower meadows inside lush green lawns
 * - Full 4-Direction Animation for Shaykh Sulayman + 10 Patrolling Street Citizens
 * - True Multi-Frame Walking & Running Animations for 6 Desert Cats & 5 Village Dogs
 * - 5 Flying Doves & 3 Soaring Falcons overhead with drifting ground shadows
 * - Custom ambient MP3 background audio + surface-aware footsteps & proximity water/camel SFX
 */
(function () {
  'use strict';

  const DATA = window.RIHLA_CITY_DATA;
  const SFX  = window.RIHLA_CITY_SFX;

  const TILE = DATA.tileSize;
  const COLS = DATA.cols;
  const ROWS = DATA.rows;
  const WORLD_W = COLS * TILE;
  const WORLD_H = ROWS * TILE;

  const canvas       = document.getElementById('worldCanvas');
  const ctx          = canvas.getContext('2d', { alpha: false });
  const minimapFrame = document.getElementById('minimapFrame');
  const miniCanvas   = document.getElementById('minimapCanvas');
  const miniCtx      = miniCanvas.getContext('2d');

  const loadingOverlay = document.getElementById('loadingOverlay');
  const loadingBarFill = document.getElementById('loadingBarFill');
  const loadingPct     = document.getElementById('loadingPct');
  const districtLabel  = document.getElementById('districtLabel');

  const zoomOutBtn    = document.getElementById('zoomOutBtn');
  const zoomInBtn     = document.getElementById('zoomInBtn');
  const mapToggleBtn  = document.getElementById('mapToggleBtn');
  const muteBtn       = document.getElementById('muteBtn');
  const fullscreenBtn = document.getElementById('fullscreenBtn');

  /* =========================================================
     4-DIRECTION SPRITE SETS (Shaykh + 2 Patrolling NPC Variants)
     ========================================================= */
  const FRAME_KEYS = [
    'idle', 'walk0', 'walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6', 'walk7',
    'front_idle', 'front_walk0', 'front_walk1',
    'back_idle', 'back_walk0', 'back_walk1'
  ];
  const SIDE_WALK_KEYS  = ['walk0', 'walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6', 'walk7'];
  const FRONT_WALK_KEYS = ['front_walk0', 'front_idle', 'front_walk1', 'front_idle'];
  const BACK_WALK_KEYS  = ['back_walk0',  'back_idle',  'back_walk1',  'back_idle'];

  const images = {
    tiles: {},
    props: {},
    char: {},
    npc_blue: {},
    npc_olive: {}
  };

  /* =========================================================
     SOFT ORGANIC GRASS EDGE AUTOTILE SYSTEM (Pre-baked once at startup!)
     Eliminates EVERY hard square edge where grass meets cobble, sand, gravel,
     or where wildflower grass meets lush green grass!
     ========================================================= */
  const BLEED = 18; // px of soft organic grass feather extending past tile boundary
  const SOFT_SZ = TILE + BLEED * 2;
  const grassEdgeTiles = new Array(16);  // 16 bitmasks (N=1, E=2, S=4, W=8) for lush grass
  let flowerSoftBlob = null;             // Soft scalloped watercolor wash for wildflower meadow
  const flowerEdgeTiles = new Array(16); // Soft wildflower wash clipped cleanly at road/sand edges
  const tileMeta = new Array(ROWS);      // Precomputed { mask, underVal } for every tile

  function isGrassTile(v) {
    return v === 7 || v === 8;
  }

  function precomputeTileMeta() {
    for (let r = 0; r < ROWS; r++) {
      tileMeta[r] = new Array(COLS);
      for (let c = 0; c < COLS; c++) {
        const v = DATA.grid[r][c];
        if (!isGrassTile(v)) {
          tileMeta[r][c] = null;
          continue;
        }
        const nVal = r > 0 ? DATA.grid[r - 1][c] : 0;
        const eVal = c < COLS - 1 ? DATA.grid[r][c + 1] : 0;
        const sVal = r < ROWS - 1 ? DATA.grid[r + 1][c] : 0;
        const wVal = c > 0 ? DATA.grid[r][c - 1] : 0;

        const nG = isGrassTile(nVal);
        const eG = isGrassTile(eVal);
        const sG = isGrassTile(sVal);
        const wG = isGrassTile(wVal);
        const mask = (nG ? 1 : 0) | (eG ? 2 : 0) | (sG ? 4 : 0) | (wG ? 8 : 0);

        // Pick the underlying ground tile for exposed grass edges (prefer cobble > gravel > sand)
        let underVal = 0;
        if (mask !== 15) {
          const adj = [nVal, eVal, sVal, wVal].filter((x) => !isGrassTile(x));
          if (adj.includes(3)) underVal = 3;
          else if (adj.includes(1)) underVal = 1;
          else if (adj.includes(2) || adj.includes(6)) underVal = 0; // sand sits smoothly under caravan edge
          else underVal = 0;
        }
        tileMeta[r][c] = { mask, underVal };
      }
    }
  }

  function createOrganicMaskCanvas(mask, isBlobOnly) {
    const mc = document.createElement('canvas');
    mc.width = SOFT_SZ;
    mc.height = SOFT_SZ;
    const mctx = mc.getContext('2d');
    const imgData = mctx.createImageData(SOFT_SZ, SOFT_SZ);
    const d = imgData.data;

    const nConn = !isBlobOnly && !!(mask & 1);
    const eConn = !isBlobOnly && !!(mask & 2);
    const sConn = !isBlobOnly && !!(mask & 4);
    const wConn = !isBlobOnly && !!(mask & 8);

    const xMin = BLEED;
    const xMax = BLEED + TILE;
    const yMin = BLEED;
    const yMax = BLEED + TILE;
    const feather = isBlobOnly ? 26.0 : 18.0;
    const cornerR = isBlobOnly ? 22.0 : 14.0;

    for (let y = 0; y < SOFT_SZ; y++) {
      for (let x = 0; x < SOFT_SZ; x++) {
        // Compute signed distance outside the allowed opaque region
        // Connected sides stay strictly flush at tile seam (0 overshoot) so adjacent grass tiles never double-stack!
        // Exposed sides bleed slightly (+3px) with organic scalloped grass-tuft modulation and feather smoothly out.
        if (nConn && y < yMin) continue;
        if (sConn && y >= yMax) continue;
        if (wConn && x < xMin) continue;
        if (eConn && x >= xMax) continue;

        // Periodic organic scalloped grass-tuft wobble so adjacent tiles connect seamlessly with zero notch
        const kPer = (Math.PI * 2) / TILE;
        const py = (y - BLEED) * kPer;
        const px = (x - BLEED) * kPer;
        const wx = Math.sin(py * 2 + 0.6) * 3.6 + Math.cos(py * 4 - 1.0) * 2.0 + Math.sin(py * 7 + 1.7) * 1.2;
        const wy = Math.sin(px * 2 - 0.5) * 3.6 + Math.cos(px * 4 + 1.2) * 2.0 + Math.sin(px * 7 - 1.4) * 1.2;

        // Effective distance outside each exposed edge (inset slightly so soft edge sits right over grid line!)
        const dN = nConn ? 0 : Math.max(0, (yMin + 5.0 + wy) - y);
        const dS = sConn ? 0 : Math.max(0, y - (yMax - 5.0 + wy));
        const dW = wConn ? 0 : Math.max(0, (xMin + 5.0 + wx) - x);
        const dE = eConn ? 0 : Math.max(0, x - (xMax - 5.0 + wx));

        // Combine perpendicular exposed edges smoothly (rounds exposed 90-degree corners naturally!)
        const dx = Math.max(dW, dE);
        const dy = Math.max(dN, dS);
        let dist = 0;
        if (dx > 0 && dy > 0) {
          dist = Math.hypot(dx, dy) + cornerR * 0.18;
        } else {
          dist = Math.max(dx, dy);
        }

        // Smooth Hermite fade from 1 (inside) to 0 (outside)
        let alpha = 1.0 - (dist / feather);
        if (alpha <= 0) continue;
        if (alpha > 1) alpha = 1;
        alpha = alpha * alpha * (3.0 - 2.0 * alpha);

        const off = (y * SOFT_SZ + x) * 4;
        d[off] = 255;
        d[off + 1] = 255;
        d[off + 2] = 255;
        d[off + 3] = Math.round(alpha * 255);
      }
    }

    mctx.putImageData(imgData, 0, 0);
    return mc;
  }

  function bakeTileWithMask(tileImg, maskCanvas) {
    const out = document.createElement('canvas');
    out.width = SOFT_SZ;
    out.height = SOFT_SZ;
    const octx = out.getContext('2d');
    // Tile seamlessly across the 128x128 canvas (wrapping cleanly over the 18px bleed margin!)
    for (let oy = -TILE; oy <= TILE; oy += TILE) {
      for (let ox = -TILE; ox <= TILE; ox += TILE) {
        octx.drawImage(tileImg, BLEED + ox, BLEED + oy, TILE, TILE);
      }
    }
    octx.globalCompositeOperation = 'destination-in';
    octx.drawImage(maskCanvas, 0, 0);
    octx.globalCompositeOperation = 'source-over';
    return out;
  }

  function buildSoftTerrainBrushes() {
    precomputeTileMeta();
    const lushImg = images.tiles.grass_lush;
    const flwImg  = images.tiles.grass_flowers;
    if (!lushImg || !flwImg) return;

    // 1. All-around feathered watercolor wildflower wash (blends seamlessly into lush green lawns!)
    const blobMask = createOrganicMaskCanvas(0, true);
    flowerSoftBlob = bakeTileWithMask(flwImg, blobMask);

    // 2. 16 directional organic grass edge tiles (for any grass tile touching road/sand/gravel)
    for (let mask = 0; mask < 16; mask++) {
      const mCanvas = createOrganicMaskCanvas(mask, false);
      grassEdgeTiles[mask] = bakeTileWithMask(lushImg, mCanvas);
      // Clip the already-feathered wildflower watercolor wash to the exact road/sand edge mask
      const fClip = document.createElement('canvas');
      fClip.width = SOFT_SZ;
      fClip.height = SOFT_SZ;
      const fctx = fClip.getContext('2d');
      fctx.drawImage(flowerSoftBlob, 0, 0);
      fctx.globalCompositeOperation = 'destination-in';
      fctx.drawImage(mCanvas, 0, 0);
      flowerEdgeTiles[mask] = fClip;
    }
  }

  /* =========================================================
     BUILD COLLISION RECTANGLES & SEPARATE GROUND VS Y-SORT PROPS
     ========================================================= */
  const groundProps = [];
  const yProps = [];
  const colliders = [];

  DATA.props.forEach((p, idx) => {
    const spec = DATA.catalog[p.t];
    if (!spec) return;
    const s = p.s || 1.0;
    const flip = p.f ? -1 : 1;
    const dw = spec.w * s;
    const dh = spec.h * s;
    const yOff = (spec.yOff || 0) * s;

    let aliveMode = null;
    if (p.t === 'npc_scholars' || p.t === 'npc_traveler') aliveMode = 'npc';
    else if (p.t === 'npc_children') aliveMode = 'children';
    else if (p.t === 'animal_camel' || p.t === 'animal_donkey') aliveMode = 'animal';

    const item = {
      t: p.t,
      x: p.x,
      y: p.y,
      w: dw,
      h: dh,
      yOff: yOff,
      flip: !!p.f,
      aliveMode: aliveMode,
      phase: (idx * 1.73) % (Math.PI * 2),
      minX: p.x - dw * 0.5,
      maxX: p.x + dw * 0.5,
      minY: p.y - dh + yOff,
      maxY: p.y + yOff
    };

    if (spec.layer === 'ground') groundProps.push(item);
    else if (spec.layer === 'y') yProps.push(item);

    if (spec.cols && spec.cols.length) {
      spec.cols.forEach((c) => {
        const cx = p.x + c[0] * s * flip;
        const cy = p.y + c[1] * s;
        const hw = c[2] * s;
        const hh = c[3] * s;
        colliders.push({ x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh });
      });
    }
  });

  /* =========================================================
     10 PATROLLING STREET NPCS
     ========================================================= */
  const patrolNpcs = (DATA.patrols || []).map((cfg, idx) => {
    const start = cfg.route[0];
    const next = cfg.route[1] || start;
    const dx = next[0] - start[0];
    const dy = next[1] - start[1];
    const initFrac = (idx * 0.27) % 0.78;
    const ix = start[0] + dx * initFrac;
    const iy = start[1] + dy * initFrac;

    let initDir = 'down';
    if (Math.abs(dx) >= Math.abs(dy)) initDir = dx >= 0 ? 'right' : 'left';
    else initDir = dy >= 0 ? 'down' : 'up';

    return {
      id: cfg.id,
      variant: cfg.variant || 'npc_blue',
      route: cfg.route,
      wpIdx: 1,
      dirSign: 1,
      x: ix,
      y: iy,
      speed: cfg.speed || 86,
      height: cfg.height || 130,
      aspect: 540 / 768,
      dir: initDir,
      walking: true,
      walkDist: 0,
      strideCyclePx: 142,
      pauseDur: cfg.pause || 2.2,
      pauseTimer: 0,
      phase: idx * 1.37
    };
  });

  /* =========================================================
     6 MULTI-FRAME WALKING/RUNNING CATS & 5 VILLAGE DOGS
     ========================================================= */
  const roamingAnimals = (DATA.roamingAnimals || []).map((cfg, idx) => {
    const start = cfg.route[0];
    const next = cfg.route[1] || start;
    const dx = next[0] - start[0];
    const dy = next[1] - start[1];
    const initFrac = (idx * 0.31) % 0.80;
    const isCat = cfg.species === 'cat';
    const spec = DATA.catalog[isCat ? 'cat_idle' : 'dog_idle'];
    const w = cfg.w || spec.w;
    const h = w * (spec.h / spec.w);
    const isLoop = cfg.route.length >= 3;

    return {
      id: cfg.id,
      species: isCat ? 'cat' : 'dog',
      isCat: isCat,
      baseFacing: cfg.baseFacing || (isCat ? -1 : 1),
      route: cfg.route,
      isLoop: isLoop,
      wpIdx: 1,
      dirSign: 1,
      x: start[0] + dx * initFrac,
      y: start[1] + dy * initFrac,
      w: w,
      h: h,
      walkSpeed: cfg.walkSpeed || (isCat ? 78 : 92),
      runSpeed:  cfg.runSpeed  || (isCat ? 148 : 172),
      mode: (idx % 3 === 0) ? 'run' : 'walk', // mix of strolling & lively trotting/running!
      facing: dx >= 0 ? 1 : -1,
      moving: true,
      travelDist: 0,
      pauseDur: cfg.pause || 2.2,
      pauseTimer: 0,
      legCount: idx,
      phase: idx * 1.91
    };
  });

  /* =========================================================
     8 FLYING OVERHEAD BIRDS (5 DOVES + 3 FALCONS)
     ========================================================= */
  const flyingBirds = (DATA.birds || []).map((b, idx) => {
    const spec = DATA.catalog[b.t];
    const w = b.w || spec.w;
    const h = w * (spec.h / spec.w);
    return {
      id: b.id,
      t: b.t,
      isFalcon: b.t === 'bird_falcon',
      cx: b.cx,
      cy: b.cy,
      rx: b.rx,
      ry: b.ry,
      speed: b.speed,
      angle: b.phase || 0,
      w: w,
      h: h,
      alt: b.alt || 160,
      flapFreq: b.flapFreq || 8.0,
      phase: idx * 1.4,
      x: b.cx + Math.cos(b.phase || 0) * b.rx,
      y: b.cy + Math.sin(b.phase || 0) * b.ry,
      vx: 1,
      vy: 0
    };
  });

  /* =========================================================
     SHAYKH SULAYMAN (PLAYER) & CAMERA STATE
     ========================================================= */
  const player = {
    x: DATA.spawn.x,
    y: DATA.spawn.y,
    radius: 15,
    speed: 255,
    dir: 'down',
    height: 138,
    aspect: 540 / 768,
    walking: false,
    walkDist: 0,
    lastStepBeat: -1,
    strideCyclePx: 148,
    target: null,
    ripple: null
  };

  const camera = {
    x: player.x,
    y: player.y,
    zoom: window.innerWidth < 760 ? 0.78 : 0.96,
    minZoom: 0.58,
    maxZoom: 1.38
  };

  const keys = {};
  const dpad = { up: false, down: false, left: false, right: false };
  let pointerDown = false;
  let lastDistrict = '';

  /* =========================================================
     ASSET PRELOADER
     ========================================================= */
  function loadAllAssets(onReady) {
    const queue = [];
    Object.keys(DATA.tiles).forEach((k) => queue.push({ group: 'tiles', key: k, url: DATA.tiles[k] }));
    Object.keys(DATA.catalog).forEach((k) => queue.push({ group: 'props', key: k, url: `assets/img/props/${k}.webp` }));

    FRAME_KEYS.forEach((k) => {
      queue.push({ group: 'char',      key: k, url: `assets/img/char/man_${k}.webp` });
      queue.push({ group: 'npc_blue',  key: k, url: `assets/img/npc_blue/${k}.webp` });
      queue.push({ group: 'npc_olive', key: k, url: `assets/img/npc_olive/${k}.webp` });
    });

    const total = queue.length;
    let loaded = 0;

    queue.forEach((item) => {
      const img = new Image();
      const done = () => {
        loaded++;
        const pct = Math.round((loaded / total) * 100);
        loadingBarFill.style.width = pct + '%';
        loadingPct.textContent = pct + '%';
        if (loaded === total) onReady();
      };
      img.onload = () => {
        images[item.group][item.key] = img;
        done();
      };
      img.onerror = done;
      img.src = item.url;
    });
  }

  /* =========================================================
     COLLISION, SURFACE & DISTRICT HELPERS
     ========================================================= */
  function isBlocked(nx, ny) {
    const r = player.radius;
    if (nx < 48 || ny < 48 || nx > WORLD_W - 48 || ny > WORLD_H - 48) return true;

    const tc = Math.floor(nx / TILE);
    const tr = Math.floor(ny / TILE);
    if (tr >= 0 && tr < ROWS && tc >= 0 && tc < COLS) {
      if (DATA.grid[tr][tc] === 4) return true;
    }

    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (nx + r > b.x0 && nx - r < b.x1 && ny + r > b.y0 && ny - r < b.y1) {
        return true;
      }
    }
    return false;
  }

  function getSurfaceAt(x, y) {
    const tc = Math.max(0, Math.min(COLS - 1, Math.floor(x / TILE)));
    const tr = Math.max(0, Math.min(ROWS - 1, Math.floor(y / TILE)));
    const v = DATA.grid[tr][tc];
    if (v === 3) return 'stone';
    if (v === 7 || v === 8) return 'grass';
    return 'sand';
  }

  function updateDistrictLabel() {
    const tc = player.x / TILE;
    const tr = player.y / TILE;
    let found = 'Desert Outskirts';
    for (let i = 0; i < DATA.districts.length; i++) {
      const d = DATA.districts[i];
      if (tc >= d.c0 && tc <= d.c1 && tr >= d.r0 && tr <= d.r1) {
        found = d.name;
        break;
      }
    }
    if (found !== lastDistrict) {
      lastDistrict = found;
      districtLabel.textContent = found;
    }
  }

  function pickDirection(vx, vy, prevDir) {
    const ax = Math.abs(vx);
    const ay = Math.abs(vy);
    if (ax < 0.05 && ay < 0.05) return prevDir;
    const wasHoriz = (prevDir === 'left' || prevDir === 'right');
    const ratio = wasHoriz ? 0.85 : 1.18;
    if (ax >= ay * ratio) return vx > 0 ? 'right' : 'left';
    return vy > 0 ? 'down' : 'up';
  }

  /* =========================================================
     4-DIRECTION HUMANOID RENDERER (Shaykh + Patrolling NPCs)
     ========================================================= */
  function drawDirectionalCharacter(actor, spriteBank, timeSec) {
    let imgKey = 'idle';
    let flipX = 1;
    let bobY = 0;
    let wideShadow = false;
    let breathScaleY = 1;

    const cycleFrac = (actor.walkDist % actor.strideCyclePx) / actor.strideCyclePx;

    if (actor.dir === 'left' || actor.dir === 'right') {
      flipX = actor.dir === 'right' ? -1 : 1;
      if (actor.walking) {
        const idx = Math.floor(cycleFrac * SIDE_WALK_KEYS.length) % SIDE_WALK_KEYS.length;
        imgKey = SIDE_WALK_KEYS[idx];
        wideShadow = (idx === 0 || idx === 1 || idx === 4 || idx === 5);
        bobY = Math.abs(Math.sin(cycleFrac * Math.PI * 2)) * 2.2;
      } else {
        imgKey = 'idle';
        breathScaleY = 1 + Math.sin(timeSec * 1.9 + (actor.phase || 0)) * 0.006;
      }
    } else if (actor.dir === 'down') {
      flipX = 1;
      if (actor.walking) {
        const idx = Math.floor(cycleFrac * FRONT_WALK_KEYS.length) % FRONT_WALK_KEYS.length;
        imgKey = FRONT_WALK_KEYS[idx];
        wideShadow = (idx === 0 || idx === 2);
        bobY = (idx === 1 || idx === 3) ? 2.6 : 0;
      } else {
        imgKey = 'front_idle';
        breathScaleY = 1 + Math.sin(timeSec * 1.9 + (actor.phase || 0)) * 0.006;
      }
    } else {
      flipX = 1;
      if (actor.walking) {
        const idx = Math.floor(cycleFrac * BACK_WALK_KEYS.length) % BACK_WALK_KEYS.length;
        imgKey = BACK_WALK_KEYS[idx];
        wideShadow = (idx === 0 || idx === 2);
        bobY = (idx === 1 || idx === 3) ? 2.6 : 0;
      } else {
        imgKey = 'back_idle';
        breathScaleY = 1 + Math.sin(timeSec * 1.9 + (actor.phase || 0)) * 0.006;
      }
    }

    const img = spriteBank[imgKey] || spriteBank.idle;
    if (!img) return;

    const h = actor.height;
    const w = h * actor.aspect;

    ctx.save();
    ctx.translate(actor.x, actor.y);

    ctx.fillStyle = 'rgba(34, 24, 12, 0.30)';
    ctx.beginPath();
    ctx.ellipse(0, -2, wideShadow ? 28 : 23, 8.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bobY);
    ctx.scale(flipX, breathScaleY);
    ctx.drawImage(img, -w / 2, -h + 4, w, h);
    ctx.restore();
  }

  /* =========================================================
     REALISTIC MULTI-FRAME CAT & DOG MOVEMENT + RENDERING
     ========================================================= */
  function updatePatrolNpcs(dt) {
    for (let i = 0; i < patrolNpcs.length; i++) {
      const npc = patrolNpcs[i];
      if (npc.pauseTimer > 0) {
        npc.pauseTimer -= dt;
        npc.walking = false;
        continue;
      }
      const target = npc.route[npc.wpIdx];
      const dx = target[0] - npc.x;
      const dy = target[1] - npc.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 6) {
        npc.x = target[0];
        npc.y = target[1];
        npc.walking = false;
        npc.pauseTimer = npc.pauseDur + (i % 3) * 0.45;
        if (npc.wpIdx + npc.dirSign >= npc.route.length || npc.wpIdx + npc.dirSign < 0) {
          npc.dirSign *= -1;
        }
        npc.wpIdx += npc.dirSign;
        continue;
      }

      const pdx = player.x - npc.x;
      const pdy = player.y - npc.y;
      const pdist = Math.hypot(pdx, pdy);
      const vx = dx / dist;
      const vy = dy / dist;
      if (pdist < 46 && (pdx * vx + pdy * vy) > 8) {
        npc.walking = false;
        npc.dir = pickDirection(pdx, pdy, npc.dir);
        continue;
      }

      const step = Math.min(dist, npc.speed * dt);
      npc.x += vx * step;
      npc.y += vy * step;
      npc.walkDist += step;
      npc.walking = true;
      npc.dir = pickDirection(vx, vy, npc.dir);
    }
  }

  function updateRoamingAnimals(dt) {
    for (let i = 0; i < roamingAnimals.length; i++) {
      const a = roamingAnimals[i];
      if (a.pauseTimer > 0) {
        a.pauseTimer -= dt;
        a.moving = false;
        continue;
      }
      const target = a.route[a.wpIdx];
      const dx = target[0] - a.x;
      const dy = target[1] - a.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 6) {
        a.x = target[0];
        a.y = target[1];
        a.moving = false;
        a.travelDist = 0;
        a.legCount++;
        // Alternate naturally between calm walking and playful brisk running bursts!
        a.mode = (a.legCount % 3 === 0) ? 'run' : 'walk';
        a.pauseTimer = a.pauseDur + (i % 3) * 0.65;

        if (a.isLoop) {
          a.wpIdx = (a.wpIdx + 1) % a.route.length;
        } else {
          if (a.wpIdx + a.dirSign >= a.route.length || a.wpIdx + a.dirSign < 0) {
            a.dirSign *= -1;
          }
          a.wpIdx += a.dirSign;
        }
        continue;
      }

      const pdx = player.x - a.x;
      const pdy = player.y - a.y;
      const pdist = Math.hypot(pdx, pdy);
      const vx = dx / dist;
      const vy = dy / dist;
      if (pdist < 40 && (pdx * vx + pdy * vy) > 6) {
        a.moving = false;
        continue;
      }

      const curSpeed = a.mode === 'run' ? a.runSpeed : a.walkSpeed;
      const step = Math.min(dist, curSpeed * dt);
      a.x += vx * step;
      a.y += vy * step;
      a.travelDist += step;
      a.moving = true;
      if (Math.abs(vx) > 0.08) a.facing = vx > 0 ? 1 : -1;
    }
  }

  function drawRoamingAnimal(a, timeSec) {
    const prefix = a.isCat ? 'cat' : 'dog';
    let frameKey = prefix + '_idle';
    let bobY = 0;
    let breathY = 1;
    let shadowW = a.isCat ? 22 : 33;

    if (!a.moving) {
      frameKey = prefix + '_idle';
      breathY = 1 + Math.sin(timeSec * 2.2 + a.phase) * 0.008;
    } else if (a.mode === 'run') {
      // Real multi-frame brisk run/trot cycle: stretched run -> gathered passing -> extended stride -> gathered
      const stridePx = a.isCat ? 104 : 132;
      const phase = (a.travelDist % stridePx) / stridePx;
      const idx = Math.floor(phase * 4) % 4;
      if (idx === 0) {
        frameKey = prefix + '_run';
        bobY = 2.4;
        shadowW = a.isCat ? 25 : 37;
      } else if (idx === 2) {
        frameKey = prefix + '_walk0';
        bobY = 1.0;
        shadowW = a.isCat ? 24 : 35;
      } else {
        frameKey = prefix + '_idle';
        bobY = 0.0;
        shadowW = a.isCat ? 21 : 31;
      }
    } else {
      // Calm, grounded natural walk cycle: extended stride <-> gathered passing stride
      const stridePx = a.isCat ? 64 : 84;
      const phase = (a.travelDist % stridePx) / stridePx;
      const idx = Math.floor(phase * 2) % 2;
      frameKey = idx === 0 ? (prefix + '_walk0') : (prefix + '_idle');
      bobY = idx === 0 ? 0.6 : 0.0;
      shadowW = idx === 0 ? (a.isCat ? 23 : 35) : (a.isCat ? 21 : 32);
    }

    const img = images.props[frameKey] || images.props[prefix + '_idle'];
    if (!img) return;

    const flipX = (a.facing === a.baseFacing) ? 1 : -1;

    ctx.save();
    ctx.translate(a.x, a.y);

    // Grounded soft contact shadow right under paws (zero awkward wobble!)
    ctx.fillStyle = 'rgba(32, 22, 10, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, -1, shadowW, 5.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bobY);
    ctx.scale(flipX, breathY);
    ctx.drawImage(img, -a.w / 2, -a.h + 4, a.w, a.h);
    ctx.restore();
  }

  /* =========================================================
     OVERHEAD FLYING BIRDS (DOVES & FALCONS)
     ========================================================= */
  function updateFlyingBirds(dt) {
    for (let i = 0; i < flyingBirds.length; i++) {
      const b = flyingBirds[i];
      b.angle += b.speed * dt;
      const nx = b.cx + Math.cos(b.angle) * b.rx;
      const ny = b.cy + Math.sin(b.angle) * b.ry;
      b.vx = nx - b.x;
      b.vy = ny - b.y;
      b.x = nx;
      b.y = ny;
    }
  }

  function drawBirdShadows(viewLeft, viewRight, viewTop, viewBottom) {
    ctx.save();
    ctx.fillStyle = 'rgba(28, 20, 10, 0.14)';
    for (let i = 0; i < flyingBirds.length; i++) {
      const b = flyingBirds[i];
      const sx = b.x + 26;
      const sy = b.y + b.alt * 0.55;
      if (sx + 60 < viewLeft || sx - 60 > viewRight || sy + 40 < viewTop || sy - 40 > viewBottom) continue;
      ctx.beginPath();
      ctx.ellipse(sx, sy, b.w * 0.34, b.w * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawFlyingBirds(timeSec, viewLeft, viewRight, viewTop, viewBottom) {
    for (let i = 0; i < flyingBirds.length; i++) {
      const b = flyingBirds[i];
      const bx = b.x;
      const by = b.y - b.alt * 0.38;
      if (bx + b.w < viewLeft || bx - b.w > viewRight || by + b.h < viewTop || by - b.h > viewBottom) continue;

      const img = images.props[b.t];
      if (!img) continue;

      const facingRight = b.vx >= 0;
      const flipX = facingRight ? 1 : -1;
      const flap = Math.sin(timeSec * b.flapFreq + b.phase);
      const wingScaleY = b.isFalcon ? (0.94 + flap * 0.08) : (0.84 + flap * 0.20);
      const bobY = Math.cos(timeSec * b.flapFreq + b.phase) * (b.isFalcon ? 2.5 : 4.2);
      const bank = Math.max(-0.22, Math.min(0.22, (b.vy / (Math.abs(b.vx) + 0.001)) * 0.16)) * flipX;

      ctx.save();
      ctx.translate(bx, by + bobY);
      ctx.scale(flipX, 1);
      ctx.rotate(bank);
      ctx.scale(1, wingScaleY);
      ctx.drawImage(img, -b.w / 2, -b.h / 2, b.w, b.h);
      ctx.restore();
    }
  }

  /* =========================================================
     OFFSCREEN STATIC MINIMAP BASE
     ========================================================= */
  let miniBase = null;

  function buildMinimapBase() {
    miniBase = document.createElement('canvas');
    miniBase.width = miniCanvas.width;
    miniBase.height = miniCanvas.height;
    const m = miniBase.getContext('2d');
    const sx = miniBase.width / COLS;
    const sy = miniBase.height / ROWS;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const v = DATA.grid[r][c];
        if (v === 0) m.fillStyle = '#ebd4a2';
        else if (v === 1) m.fillStyle = '#d7bc88';
        else if (v === 2 || v === 6) m.fillStyle = '#c59e63';
        else if (v === 3) m.fillStyle = '#baa27b';
        else if (v === 4) m.fillStyle = '#4e9b9b';
        else if (v === 7) m.fillStyle = '#89ad62';
        else if (v === 8) m.fillStyle = '#a4bd74';
        else m.fillStyle = '#9ec0a3';
        m.fillRect(Math.floor(c * sx), Math.floor(r * sy), Math.ceil(sx), Math.ceil(sy));
      }
    }

    DATA.props.forEach((p) => {
      const px = (p.x / WORLD_W) * miniBase.width;
      const py = (p.y / WORLD_H) * miniBase.height;
      if (p.t.startsWith('house_') || p.t === 'city_gate') {
        m.fillStyle = '#80502a';
        m.fillRect(px - 2.6, py - 2.6, 5.2, 4.5);
      } else if (p.t === 'market_stall' || p.t === 'produce_cart') {
        m.fillStyle = '#b9442e';
        m.fillRect(px - 2.2, py - 1.8, 4.4, 3.6);
      } else if (p.t === 'tree_flower') {
        m.fillStyle = '#d16d76';
        m.beginPath();
        m.arc(px, py, 2.0, 0, Math.PI * 2);
        m.fill();
      } else if (p.t.startsWith('tree_palm') || p.t === 'tree_acacia' || p.t === 'tree_pomegranate') {
        m.fillStyle = '#3f6c32';
        m.beginPath();
        m.arc(px, py, 2.0, 0, Math.PI * 2);
        m.fill();
      } else if (p.t === 'stone_well' || p.t === 'stone_fountain') {
        m.fillStyle = '#256c72';
        m.beginPath();
        m.arc(px, py, 2.5, 0, Math.PI * 2);
        m.fill();
      }
    });
  }

  function drawMinimap() {
    if (!miniBase || minimapFrame.classList.contains('hidden')) return;
    miniCtx.drawImage(miniBase, 0, 0);

    miniCtx.fillStyle = '#184e5e';
    for (let i = 0; i < patrolNpcs.length; i++) {
      const nx = (patrolNpcs[i].x / WORLD_W) * miniCanvas.width;
      const ny = (patrolNpcs[i].y / WORLD_H) * miniCanvas.height;
      miniCtx.beginPath();
      miniCtx.arc(nx, ny, 1.8, 0, Math.PI * 2);
      miniCtx.fill();
    }

    const vw = window.innerWidth / camera.zoom;
    const vh = window.innerHeight / camera.zoom;
    const rx = ((camera.x - vw / 2) / WORLD_W) * miniCanvas.width;
    const ry = ((camera.y - vh / 2) / WORLD_H) * miniCanvas.height;
    const rw = (vw / WORLD_W) * miniCanvas.width;
    const rh = (vh / WORLD_H) * miniCanvas.height;
    miniCtx.strokeStyle = 'rgba(34, 22, 12, 0.55)';
    miniCtx.lineWidth = 1.2;
    miniCtx.strokeRect(rx, ry, rw, rh);

    const px = (player.x / WORLD_W) * miniCanvas.width;
    const py = (player.y / WORLD_H) * miniCanvas.height;
    miniCtx.fillStyle = '#ffffff';
    miniCtx.beginPath();
    miniCtx.arc(px, py, 4.6, 0, Math.PI * 2);
    miniCtx.fill();
    miniCtx.fillStyle = '#b82c1d';
    miniCtx.beginPath();
    miniCtx.arc(px, py, 3.1, 0, Math.PI * 2);
    miniCtx.fill();
  }

  /* =========================================================
     SOFT-EDGE TERRAIN & PROP RENDERING
     ========================================================= */
  function drawBaseGroundTile(c, r, val) {
    const x = c * TILE;
    const y = r * TILE;

    if (val === 0) { ctx.drawImage(images.tiles.sand, x, y, TILE + 0.6, TILE + 0.6); return; }
    if (val === 1) { ctx.drawImage(images.tiles.gravel, x, y, TILE + 0.6, TILE + 0.6); return; }
    if (val === 2) { ctx.drawImage(images.tiles.caravan_road, x, y, TILE + 0.6, TILE + 0.6); return; }
    if (val === 3) { ctx.drawImage(images.tiles.cobble_road, x, y, TILE + 0.6, TILE + 0.6); return; }
    if (val === 4) { ctx.drawImage(images.tiles.water, x, y, TILE + 0.6, TILE + 0.6); return; }

    ctx.save();
    ctx.translate(x + TILE / 2, y + TILE / 2);

    if (val === 6) {
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(images.tiles.caravan_road, -TILE / 2, -TILE / 2, TILE + 0.6, TILE + 0.6);
    } else if (val >= 50 && val <= 53) {
      if (val === 50) {
        if (r % 2 === 1) ctx.scale(1, -1);
      } else if (val === 51) {
        ctx.rotate(Math.PI / 2);
        if (c % 2 === 1) ctx.scale(1, -1);
      } else if (val === 52) {
        ctx.rotate(Math.PI);
        if (r % 2 === 1) ctx.scale(1, -1);
      } else if (val === 53) {
        ctx.rotate(-Math.PI / 2);
        if (c % 2 === 1) ctx.scale(1, -1);
      }
      ctx.drawImage(images.tiles.shoreline, -TILE / 2, -TILE / 2, TILE + 0.6, TILE + 0.6);
    }

    ctx.restore();
  }

  function drawTerrainRegion(c0, c1, r0, r1) {
    // Pass 1: Solid base tiles (non-grass tiles, interior lush grass, and underlying road/sand beneath grass borders)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const v = DATA.grid[r][c];
        if (!isGrassTile(v)) {
          drawBaseGroundTile(c, r, v);
        } else {
          const meta = tileMeta[r][c];
          if (meta.mask === 15) {
            ctx.drawImage(images.tiles.grass_lush, c * TILE, r * TILE, TILE + 0.6, TILE + 0.6);
          } else {
            drawBaseGroundTile(c, r, meta.underVal);
          }
        }
      }
    }

    // Pass 2: Soft organic feathered lush grass borders (overlaps smoothly over cobble/sand/gravel!)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const v = DATA.grid[r][c];
        if (!isGrassTile(v)) continue;
        const meta = tileMeta[r][c];
        if (meta.mask !== 15) {
          const edgeIm = grassEdgeTiles[meta.mask];
          if (edgeIm) ctx.drawImage(edgeIm, c * TILE - BLEED, r * TILE - BLEED);
        }
      }
    }

    // Pass 3: Soft feathered wildflower meadow wash (blends seamlessly into lush grass & road borders!)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (DATA.grid[r][c] !== 8) continue;
        const meta = tileMeta[r][c];
        if (meta.mask === 15) {
          if (flowerSoftBlob) ctx.drawImage(flowerSoftBlob, c * TILE - BLEED, r * TILE - BLEED);
        } else {
          const fEdge = flowerEdgeTiles[meta.mask];
          if (fEdge) ctx.drawImage(fEdge, c * TILE - BLEED, r * TILE - BLEED);
        }
      }
    }
  }

  function drawProp(item, timeSec) {
    const img = images.props[item.t];
    if (!img) return;

    if (!item.aliveMode) {
      if (item.flip) {
        ctx.save();
        ctx.translate(item.x, item.y);
        ctx.scale(-1, 1);
        ctx.drawImage(img, -item.w / 2, -item.h + item.yOff, item.w, item.h);
        ctx.restore();
      } else {
        ctx.drawImage(img, item.x - item.w / 2, item.y - item.h + item.yOff, item.w, item.h);
      }
      return;
    }

    let sy = 1;
    let sx = item.flip ? -1 : 1;
    let rot = 0;
    let bob = 0;

    if (item.aliveMode === 'npc') {
      sy = 1 + Math.sin(timeSec * 1.65 + item.phase) * 0.011;
      rot = Math.sin(timeSec * 0.95 + item.phase) * 0.008;
    } else if (item.aliveMode === 'children') {
      const wave = Math.sin(timeSec * 2.8 + item.phase);
      sy = 1 + wave * 0.014;
      bob = Math.max(0, wave) * 1.8;
      rot = Math.sin(timeSec * 1.5 + item.phase) * 0.012;
    } else if (item.aliveMode === 'animal') {
      sy = 1 + Math.sin(timeSec * 1.25 + item.phase) * 0.013;
      rot = Math.sin(timeSec * 0.72 + item.phase) * 0.009;
    }

    ctx.save();
    ctx.translate(item.x, item.y - bob);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.drawImage(img, -item.w / 2, -item.h + item.yOff, item.w, item.h);
    ctx.restore();
  }

  /* =========================================================
     INPUT HANDLING (WASD, ARROWS, TAP/DRAG, D-PAD, MINIMAP)
     ========================================================= */
  function screenToWorld(clientX, clientY) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return {
      x: camera.x + (clientX - vw / 2) / camera.zoom,
      y: camera.y + (clientY - vh / 2) / camera.zoom
    };
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
      SFX.unlock();
      keys[k] = true;
      player.target = null;
    }
  });
  window.addEventListener('keyup', (e) => {
    keys[e.key.toLowerCase()] = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    SFX.unlock();
    pointerDown = true;
    const wp = screenToWorld(e.clientX, e.clientY);
    player.target = { x: wp.x, y: wp.y };
    player.ripple = { x: wp.x, y: wp.y, t: 0 };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointerDown) return;
    const wp = screenToWorld(e.clientX, e.clientY);
    player.target = { x: wp.x, y: wp.y };
  });

  window.addEventListener('pointerup', () => { pointerDown = false; });
  window.addEventListener('pointercancel', () => { pointerDown = false; });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.08 : 0.08;
    camera.zoom = Math.max(camera.minZoom, Math.min(camera.maxZoom, camera.zoom + delta));
  }, { passive: false });

  miniCanvas.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    SFX.unlock();
    SFX.playClick();
    const rect = miniCanvas.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    const wx = u * WORLD_W;
    const wy = v * WORLD_H;
    player.target = { x: wx, y: wy };
    player.ripple = { x: wx, y: wy, t: 0 };
  });

  document.querySelectorAll('.dpad-btn').forEach((btn) => {
    const dir = btn.dataset.dir;
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      SFX.unlock();
      btn.setPointerCapture && btn.setPointerCapture(e.pointerId);
      dpad[dir] = true;
      btn.classList.add('pressed');
      player.target = null;
    };
    const up = (e) => {
      e.stopPropagation();
      dpad[dir] = false;
      btn.classList.remove('pressed');
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
  });

  zoomInBtn.addEventListener('click', () => {
    SFX.unlock();
    SFX.playClick();
    camera.zoom = Math.min(camera.maxZoom, +(camera.zoom + 0.14).toFixed(2));
  });
  zoomOutBtn.addEventListener('click', () => {
    SFX.unlock();
    SFX.playClick();
    camera.zoom = Math.max(camera.minZoom, +(camera.zoom - 0.14).toFixed(2));
  });
  mapToggleBtn.addEventListener('click', () => {
    SFX.unlock();
    SFX.playClick();
    const hidden = minimapFrame.classList.toggle('hidden');
    mapToggleBtn.classList.toggle('active', !hidden);
  });
  muteBtn.addEventListener('click', () => {
    const muted = SFX.toggleMute();
    muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
    if (!muted) SFX.playClick();
  });
  fullscreenBtn.addEventListener('click', async () => {
    SFX.unlock();
    SFX.playClick();
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) {
      (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document);
    } else {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) try { await req.call(el); } catch (_) {}
    }
  });

  /* =========================================================
     MAIN 60FPS GAME LOOP
     ========================================================= */
  let lastTs = performance.now();

  function tick(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    const timeSec = now * 0.001;

    // 1. Player Movement Input
    let vx = 0, vy = 0;
    if (keys.arrowleft  || keys.a || dpad.left)  vx -= 1;
    if (keys.arrowright || keys.d || dpad.right) vx += 1;
    if (keys.arrowup    || keys.w || dpad.up)    vy -= 1;
    if (keys.arrowdown  || keys.s || dpad.down)  vy += 1;

    if (vx === 0 && vy === 0 && player.target) {
      const dx = player.target.x - player.x;
      const dy = player.target.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 10) {
        vx = dx / dist;
        vy = dy / dist;
      } else {
        player.target = null;
      }
    } else if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy);
      vx /= len;
      vy /= len;
    }

    // 2. Smooth Axis-Sliding Movement + 4-Direction Facing
    const prevX = player.x;
    const prevY = player.y;
    if (vx !== 0 || vy !== 0) {
      player.dir = pickDirection(vx, vy, player.dir);
      const stepX = vx * player.speed * dt;
      const stepY = vy * player.speed * dt;
      if (!isBlocked(player.x + stepX, player.y)) player.x += stepX;
      if (!isBlocked(player.x, player.y + stepY)) player.y += stepY;
    }

    // 3. Distance-Locked 4-Direction Walk Cycle + Surface-Aware Footsteps
    const moved = Math.hypot(player.x - prevX, player.y - prevY);
    const wasWalking = player.walking;
    player.walking = moved > 0.35;

    if (player.walking) {
      if (!wasWalking) {
        player.walkDist = 0;
        player.lastStepBeat = 0;
        SFX.playFootstep(0, getSurfaceAt(player.x, player.y));
      } else {
        player.walkDist += moved;
        const beat = Math.floor((player.walkDist / player.strideCyclePx) * 2);
        if (beat !== player.lastStepBeat) {
          player.lastStepBeat = beat;
          SFX.playFootstep(beat % 2, getSurfaceAt(player.x, player.y));
        }
      }
    } else if (wasWalking) {
      player.walkDist = 0;
      player.lastStepBeat = -1;
    }

    if (player.ripple) {
      player.ripple.t += dt;
      if (player.ripple.t > 0.55) player.ripple = null;
    }

    // 4. Update Living City Entities & Proximity Audio
    updatePatrolNpcs(dt);
    updateRoamingAnimals(dt);
    updateFlyingBirds(dt);
    updateDistrictLabel();
    SFX.updateSpatial(player.x, player.y, dt);

    // 5. Smooth Clamped Camera Follow
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const halfW = (vw / 2) / camera.zoom;
    const halfH = (vh / 2) / camera.zoom;

    const targetCamX = Math.max(halfW, Math.min(WORLD_W - halfW, player.x));
    const targetCamY = Math.max(halfH, Math.min(WORLD_H - halfH, player.y - 26));
    const lerp = 1 - Math.exp(-10 * dt);
    camera.x += (targetCamX - camera.x) * lerp;
    camera.y += (targetCamY - camera.y) * lerp;

    // 6. Render Visible Viewport
    ctx.fillStyle = '#e5ce9c';
    ctx.fillRect(0, 0, vw, vh);

    ctx.save();
    ctx.translate(vw / 2, vh / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    const viewLeft   = camera.x - halfW - 44;
    const viewRight  = camera.x + halfW + 44;
    const viewTop    = camera.y - halfH - 44;
    const viewBottom = camera.y + halfH + 44;

    // A. Frustum-culled Soft-Edge Terrain (3-pass organic grass & wildflower blending)
    const c0 = Math.max(0, Math.floor(viewLeft / TILE) - 1);
    const c1 = Math.min(COLS - 1, Math.ceil(viewRight / TILE) + 1);
    const r0 = Math.max(0, Math.floor(viewTop / TILE) - 1);
    const r1 = Math.min(ROWS - 1, Math.ceil(viewBottom / TILE) + 1);
    drawTerrainRegion(c0, c1, r0, r1);

    // B. Flat Ground Decals
    for (let i = 0; i < groundProps.length; i++) {
      const g = groundProps[i];
      if (g.maxX < viewLeft || g.minX > viewRight || g.maxY < viewTop || g.minY > viewBottom) continue;
      drawProp(g, timeSec);
    }

    // C. Soft Ground Shadows of Flying Birds Overhead
    drawBirdShadows(viewLeft, viewRight, viewTop, viewBottom);

    // D. Subtle Tap Destination Ring
    if (player.ripple) {
      const prog = player.ripple.t / 0.55;
      ctx.save();
      ctx.strokeStyle = `rgba(21, 78, 82, ${(1 - prog) * 0.72})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(player.ripple.x, player.ripple.y, 10 + prog * 22, 4 + prog * 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // E. 2.5D Y-Sorted Render List
    const drawList = [];
    for (let i = 0; i < yProps.length; i++) {
      const p = yProps[i];
      if (p.maxX < viewLeft || p.minX > viewRight || p.maxY < viewTop || p.minY > viewBottom) continue;
      drawList.push(p);
    }
    for (let i = 0; i < patrolNpcs.length; i++) {
      const npc = patrolNpcs[i];
      if (npc.x + 80 < viewLeft || npc.x - 80 > viewRight || npc.y + 30 < viewTop || npc.y - 160 > viewBottom) continue;
      drawList.push({ isPatrol: true, npc: npc, y: npc.y });
    }
    for (let i = 0; i < roamingAnimals.length; i++) {
      const a = roamingAnimals[i];
      if (a.x + 70 < viewLeft || a.x - 70 > viewRight || a.y + 24 < viewTop || a.y - 96 > viewBottom) continue;
      drawList.push({ isAnimal: true, animal: a, y: a.y });
    }
    drawList.push({ isPlayer: true, y: player.y });
    drawList.sort((a, b) => a.y - b.y);

    for (let i = 0; i < drawList.length; i++) {
      const entry = drawList[i];
      if (entry.isPlayer) {
        drawDirectionalCharacter(player, images.char, timeSec);
      } else if (entry.isPatrol) {
        drawDirectionalCharacter(entry.npc, images[entry.npc.variant] || images.npc_blue, timeSec);
      } else if (entry.isAnimal) {
        drawRoamingAnimal(entry.animal, timeSec);
      } else {
        drawProp(entry, timeSec);
      }
    }

    // F. Overhead Sky Layer: Flying Doves & Soaring Falcons
    drawFlyingBirds(timeSec, viewLeft, viewRight, viewTop, viewBottom);

    ctx.restore();

    // 7. Live Parchment Minimap
    drawMinimap();

    requestAnimationFrame(tick);
  }

  /* =========================================================
     START
     ========================================================= */
  SFX.registerWorld(DATA);
  loadAllAssets(() => {
    buildSoftTerrainBrushes();
    buildMinimapBase();
    updateDistrictLabel();
    loadingOverlay.classList.add('done');
    requestAnimationFrame(tick);
  });
})();

/* Hanemono Gekijo - physics + Zero Tiger style rules */
(function (G) {
  'use strict';
  const BR = 4;                          // ball radius
  const W = 400, H = 412;                // board (logical units)
  const CX = 200, CY = 210, RAD = 196;   // round playfield
  const RAIL_R = 184, RAIL_A0 = 104, RAIL_A1 = 222;  // inner launch rail (degrees)
  const GRAV = 900;
  const DT = 1 / 240;

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ================= machine: HANEMONO GEKIJO =================
     Layout traced from the reference photo of the board (left half measured, mirrored).
     Photo coords -> board: x' = 200 + (x - 666) * 0.324, y' = 210 + (y - 795) * 0.3025          */
  const NAILS_LEFT = [
    // upper-left short rail
    [266,348],[281,360],[298,375],[313,390],[324,406],
    // two rails that lean toward the top center
    [467,383],[454,400],[443,419],[435,436],[430,458],[424,480],[423,501],
    [547,363],[535,380],[521,399],[511,417],[505,437],[500,460],
    // top row (tenkugi)
    [586,335],[636,335],
    [347,462],[351,482],[356,501],
    [180,525],[237,525],[294,522],
    // arc over the dome
    [639,465],[624,486],[609,494],[593,503],[581,516],[572,530],
    [556,577],[539,591],[501,622],[462,658],[401,658],
    // left field
    [148,570],[205,570],[261,571],[170,614],[231,616],[288,615],[136,660],[193,660],[253,658],[165,703],[224,701],[195,748],
    // rail along the left edge
    [64,677],[83,688],[95,700],[111,713],[124,726],[138,745],[146,763],[155,781],[160,799],[165,818],
    // "(" rail
    [301,709],[286,719],[274,731],[261,744],[253,762],[243,780],[240,798],[240,817],
    // rail that leads to the shoulder of the yakumono
    [352,711],[370,719],[385,732],[400,747],
    [434,705],[487,704],[329,775],[400,776],[422,798],[307,815],[354,815],
    // lower-left field rows
    [149,956],[205,953],[261,954],[317,950],[124,1000],[182,997],[240,995],[290,994],[342,988],[150,1040],[210,1039],[267,1041],[320,1035],
    // columns above the pockets
    [405,1015],[405,1035],[404,1054],[405,1073],[407,1092],
    [457,995],[503,995],
    [459,1042],[458,1058],[459,1077],[456,1094],[451,1113],[442,1127],[432,1142],
    [505,1042],[504,1059],[504,1077],[508,1093],[512,1110],[521,1125],[533,1140],
    [567,1052],[583,1065],[601,1072],[615,1082],
    [577,1128],[632,1124],[606,1165]
  ];
  const NAILS_CENTER = [[666,1082]];
  const PX = x => 200 + (x - 666) * 0.324, PY = y => 210 + (y - 795) * 0.3025;

  const DEFAULT_TUNE = { bumpPeak: 6.5, bumpH: 7, cupHalf: 7.5, guardY: 1165, post: 9, sideHalf: 6.0, vHalf: 6.0, open: 0.6, roundOpen: 0.7 };
  function buildMachine(tune) {
    tune = Object.assign({}, DEFAULT_TUNE, tune || {});
    const m = {
      name: '羽根モノ劇場',
      maxRound: 8, countMax: 10, roundOpens: 18,
      payAll: 13,
      roundOpen: tune.roundOpen || 0.7, roundClose: tune.roundClose || 0.5,
      patterns: { one: [[1, tune.open || 0.6], [0, 0.35]], two: [[1, tune.open || 0.6], [0, 0.35], [1, tune.open || 0.6], [0, 0.35]] },
      pins: [], segs: [], wings: [], pockets: [], windmills: []
    };
    const S = (x1, y1, x2, y2, kind, e) => m.segs.push({ x1, y1, x2, y2, kind: kind || 'frame', e: e == null ? 0.35 : e });
    const pin = (x, y, kind) => m.pins.push({ x: +x.toFixed(2), y: +y.toFixed(2), r: 2.2, kind: kind || 'field' });

    /* ---- airplane-shaped yakumono ---- */
    const Y = { L: 161, R: 239, IL: 161, top: 134, pivotY: 244, gapTop: 227, passY: 252, passTop: 232, floor: 273,
                shoulderL: 133, shoulderTop: 196, shoulderBot: 243, domeC: [200, 170], domeR: 36, bodyL: 164 };
    m.yaku = Y;
    // dome
    let prev = null;
    for (let a = 180; a <= 360; a += 15) {
      const p = [200 + Math.cos(a * Math.PI / 180) * Y.domeR, Y.domeC[1] + Math.sin(a * Math.PI / 180) * Y.domeR];
      if (prev) S(prev[0], prev[1], p[0], p[1], 'dome', 0.3);
      prev = p;
    }
    for (const sg of [1, -1]) {
      const X = x => 200 + sg * (x - 200);
      S(X(164), 170, X(164), Y.shoulderTop - 1, 'body');
      S(X(164), Y.shoulderTop - 1, X(Y.shoulderL), Y.shoulderTop + 1, 'wingtop');
      S(X(Y.shoulderL), Y.shoulderTop + 1, X(Y.shoulderL), Y.gapTop, 'body');          // shoulder side, open below gapTop
      S(X(Y.shoulderL), Y.pivotY + 2, X(Y.L), Y.passY, 'floor', 0.2);                    // passage floor into the yakumono
      S(X(Y.L), 182, X(Y.L), Y.passTop, 'inner');                                        // interior side wall (upper)
      S(X(Y.L), Y.passY, X(Y.L), Y.floor - 7, 'body');                                   // lower body
      S(X(Y.L), Y.floor - 7, X(171), Y.floor + 3, 'body');                              // chamfered corner
      S(X(Y.L), Y.passY + 1, X(176), Y.passY + 5, 'ramp', 0.2);
    }
    S(Y.L, 182, Y.R, 182, 'inner');
    S(171, Y.floor + 3, 229, Y.floor + 3, 'body');
    // stage bumps around the V zone
    const vh = tune.vHalf || 6, bp = tune.bumpPeak || 11, bh = tune.bumpH || 6, fl = Y.floor - 1, ho = tune.hzEdge || 182;
    S(ho, fl, 200 - bp, fl - bh, 'bump', 0.25); S(200 - bp, fl - bh, 200 - vh, fl, 'bump', 0.25);
    S(200 + vh, fl, 200 + bp, fl - bh, 'bump', 0.25); S(200 + bp, fl - bh, 400 - ho, fl, 'bump', 0.25);
    Y.vx1 = 200 - vh; Y.vx2 = 200 + vh; Y.hz = [[Y.L, ho], [400 - ho, Y.R]]; Y.bumpH = bh; Y.bumpPeak = bp;
    Y.inside = { x1: Y.shoulderL + 1, x2: 400 - Y.shoulderL - 1, y1: 184, y2: Y.floor }; Y.exitY = Y.floor - 3;
    m.prop = { x: 200, y: tune.propY || 246, len: tune.propLen || 15, hub: 3.5, w: 0, inertia: tune.inertia || 0.8, drag: tune.drag || 0.6 };
    const wo = (tune.wingDeg || 30) * Math.PI / 180, wl = tune.wingLen || 16;
    m.wings = [
      { px: Y.shoulderL, py: Y.pivotY, len: wl, closed: -Math.PI / 2, open: -(Math.PI - wo) },
      { px: 400 - Y.shoulderL, py: Y.pivotY, len: wl, closed: -Math.PI / 2, open: -wo }
    ];

    /* ---- pockets ---- */
    const pk = (x, y, type, half, cls) => { m.pockets.push({ x, y, type, half, cls: cls || type }); pin(x - half, y, 'post'); pin(x + half, y, 'post'); };
    const ppy = PY(1205);
    pk(PX(482), ppy, 'one', tune.post || 8.1); pk(200, ppy, 'two', tune.post2 || 8.1); pk(PX(850), ppy, 'one', tune.post || 8.1);
    // side plates and horseshoe cups: also pay 13, do not open the wings
    const side = tune.sideHalf || 7.3, cup = tune.cupHalf || 9;
    pk(PX(267), PY(1080), 'side', side); pk(400 - PX(267), PY(1080), 'side', side);
    pk(PX(336), PY(866), 'cup', cup); pk(400 - PX(336), PY(866), 'cup', cup);
    m.outHole = { x: 200, y: CY + RAD - 8, half: 14 };

    /* ---- windmills (small spinners at the centre of the decorative discs) ---- */
    const mill = (x, y, w, disc) => m.windmills.push({ x: PX(x), y: PY(y), r: 6, w, disc });
    mill(393, 587, 6, 16); mill(939, 587, -6, 16);
    mill(210, 890, 6, 16); mill(1122, 890, -6, 16);
    mill(tune.lmx || 469, tune.lmy || 929, tune.lmw || -8, 15); mill(1332 - (tune.lmx || 469), tune.lmy || 929, -(tune.lmw || -8), 15);

    /* ---- nails (traced) ---- */
    for (const [x, y] of NAILS_LEFT) { pin(PX(x), PY(y), 'nail'); pin(400 - PX(x), PY(y), 'nail'); }
    for (const [x, y] of NAILS_CENTER) pin(200, PY(y), 'nail');
    pin(200, PY(tune.guardY || 1150), 'nail');
    // keep nails off the outer ring and the launch band
    m.pins = m.pins.filter(p => Math.hypot(p.x - CX, p.y - CY) < RAD - (p.x < 200 && p.y < 330 ? 20 : 9));
    return m;
  }

  /* ================= engine ================= */
  function Engine(machine, opts) {
    opts = opts || {};
    this.m = machine;
    this.rng = opts.rng || Math.random;
    this.balls = [];
    this.t = 0; this.acc = 0;
    this.tray = 0;
    this.power = 0.5;
    this.firing = false;
    this.fireTimer = 0;
    this.fireInterval = 0.6;               // 100 balls / minute
    this.wingA = machine.wings.map(w => w.closed);
    this.wingW = machine.wings.map(() => 0);
    this.wingTarget = false;
    this.queue = [];
    this.mode = 'normal';                  // normal | jpStart | round | roundEnd | interval
    this.round = 0; this.count = 0; this.opens = 0; this.vRound = false;
    this.phase = 0; this.timer = 0;
    this.events = [];
    this.nextId = 1;
    this.stats = { fired: 0, one: 0, two: 0, side: 0, cup: 0, yaku: 0, v: 0, hits: 0, rounds: 0, paid: 0, foul: 0, hazure: 0, roundLog: [] };
    this.propA = 0; this.propW = machine.prop.w;
    this.millA = machine.windmills.map(() => 0);
    this.flash = {};
    this.cell = 24; this.grid = new Map();
    machine.pins.forEach(p => {
      const k = this.key(Math.floor(p.x / this.cell), Math.floor(p.y / this.cell));
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(p);
    });
  }
  Engine.prototype.key = (i, j) => i * 1000 + j;
  Engine.prototype.emit = function (type, data) { this.events.push({ type, data }); };
  // handle position 0..1 -> launch speed (weak = falls left, middle = near the yakumono, strong = right side)
  Engine.prototype.speedFor = function (p) { return 852 + p * 208; };

  Engine.prototype.fireBall = function () {
    if (this.tray <= 0) return false;
    this.tray--; this.stats.fired++;
    const sp = this.speedFor(this.power) * (1 + (this.rng() - 0.5) * 0.008);   // tiny per-ball variation
    const a0 = (RAIL_A0 + 3) * Math.PI / 180, r0 = (RAIL_R + RAD) / 2;
    this.balls.push({ id: this.nextId++, x: CX + Math.cos(a0) * r0, y: CY + Math.sin(a0) * r0, vx: -Math.sin(a0) * sp, vy: Math.cos(a0) * sp, inLane: true, inYaku: false, still: 0 });
    this.emit('fire');
    return true;
  };
  Engine.prototype.pay = function (n, why) { this.tray += n; this.stats.paid += n; this.emit('pay', { n, why }); };

  Engine.prototype.openWings = function (type) {
    if (this.mode !== 'normal') return;
    if (this.queue.length) return;            // wings already moving: do not stack up openings
    for (const s of this.m.patterns[type]) this.queue.push([s[0], s[1]]);
    this.emit('wingSeq', { type });
  };

  Engine.prototype.updateRules = function (dt) {
    const m = this.m;
    if (this.mode === 'normal') {
      if (this.queue.length) {
        const q = this.queue[0];
        this.wingTarget = !!q[0];
        q[1] -= dt;
        if (q[1] <= 0) this.queue.shift();
      } else this.wingTarget = false;
    } else if (this.mode === 'jpStart' || this.mode === 'interval') {
      this.wingTarget = false;
      this.timer -= dt;
      if (this.timer <= 0) {
        this.mode = 'round'; this.phase = 0; this.timer = 0; this.opens = 0; this.count = 0; this.vRound = false;
        this.stats.rounds++;
        this.emit('roundStart', { round: this.round });
      }
    } else if (this.mode === 'round') {
      this.timer -= dt;
      if (this.count >= m.countMax) { this.endRound('count'); return; }     // 10 entries: round over
      if (this.timer <= 0) {
        if (this.phase === 0) {
          if (this.opens >= m.roundOpens) { this.endRound('opens'); return; }
          this.opens++; this.phase = 1; this.timer = m.roundOpen; this.wingTarget = true;
          this.emit('roundOpen', { n: this.opens });
        } else { this.phase = 0; this.timer = m.roundClose; this.wingTarget = false; }
      }
    } else if (this.mode === 'roundEnd') {
      this.wingTarget = false;
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.vRound && this.round < m.maxRound) {
          this.round++; this.mode = 'interval'; this.timer = 1.2;
          this.emit('continue', { round: this.round });
        } else {
          this.stats.roundLog.push(this.round);
          this.emit('jackpotEnd', { rounds: this.round, full: this.round >= m.maxRound });
          this.mode = 'normal'; this.round = 0; this.queue = [];
        }
      }
    }
  };
  Engine.prototype.endRound = function (why) {
    this.mode = 'roundEnd'; this.timer = 1.8; this.wingTarget = false; this.phase = 0;
    this.emit('roundEnd', { round: this.round, v: this.vRound, why });
  };
  Engine.prototype.onV = function () {
    this.stats.v++;
    this.flash.v = 1.2;
    if (this.mode === 'normal') {
      this.stats.hits++;
      this.mode = 'jpStart'; this.timer = 1.6; this.round = 1; this.queue = [];
      this.emit('jackpot');
    } else if ((this.mode === 'round' || this.mode === 'roundEnd') && !this.vRound) {
      this.vRound = true;
      this.emit('vRound', { round: this.round });
    }
    this.emit('v');
  };
  Engine.prototype.onYaku = function () {
    this.stats.yaku++;
    this.pay(this.m.payAll, 'yaku');
    if (this.mode === 'round') this.count++;
    this.emit('yaku');
  };

  function hitCircle(b, cx, cy, cr, e, fr, sx, sy, rng, jit) {
    const dx = b.x - cx, dy = b.y - cy, R = cr + BR;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R || d2 < 1e-9) return 0;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
    b.x += nx * (R - d); b.y += ny * (R - d);
    const rvx = b.vx - sx, rvy = b.vy - sy;
    let vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      const tx = -ny, ty = nx;
      let vt = rvx * tx + rvy * ty;
      const imp = -vn;
      vn = imp * e; vt = vt * fr + (jit ? (rng() - 0.5) * jit : 0);
      b.vx = sx + nx * vn + tx * vt; b.vy = sy + ny * vn + ty * vt;
      return imp + 0.001;
    }
    return 0.001;
  }
  function hitSeg(b, x1, y1, x2, y2, th, e, fr, velAt, rng) {
    const ex = x2 - x1, ey = y2 - y1, L2 = ex * ex + ey * ey;
    let t = ((b.x - x1) * ex + (b.y - y1) * ey) / L2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = x1 + ex * t, py = y1 + ey * t;
    const dx = b.x - px, dy = b.y - py, R = th + BR;
    if (dx * dx + dy * dy >= R * R) return 0;
    let sx = 0, sy = 0;
    if (velAt) { const v = velAt(px, py); sx = v[0]; sy = v[1]; }
    return hitCircle(b, px, py, th, e, fr, sx, sy, rng, 3);
  }

  Engine.prototype.substep = function (dt) {
    const m = this.m, rng = this.rng, Y = m.yaku, I = Y.inside, pr = m.prop;
    this.t += dt;
    for (let i = 0; i < m.wings.length; i++) {
      const w = m.wings[i], target = this.wingTarget ? w.open : w.closed;
      const diff = target - this.wingA[i], sp = 16 * dt;
      const d = Math.abs(diff) <= sp ? diff : Math.sign(diff) * sp;
      this.wingA[i] += d; this.wingW[i] = d / dt;
    }
    this.propA += this.propW * dt;
    this.propW *= Math.exp(-this.m.prop.drag * dt);
    for (let i = 0; i < m.windmills.length; i++) this.millA[i] += m.windmills[i].w * dt * 0.5;

    const balls = this.balls;
    for (let bi = balls.length - 1; bi >= 0; bi--) {
      const b = balls[bi];
      b.vy += GRAV * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      // round outer rail
      const dx0 = b.x - CX, dy0 = b.y - CY, d0 = Math.hypot(dx0, dy0);
      if (d0 > RAD - BR) {
        const nx = -dx0 / d0, ny = -dy0 / d0;
        b.x = CX - nx * (RAD - BR); b.y = CY - ny * (RAD - BR);
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) { b.vx -= 1.25 * vn * nx; b.vy -= 1.25 * vn * ny; b.vx *= 0.9985; b.vy *= 0.9985; }
      }
      const d1 = Math.hypot(b.x - CX, b.y - CY);
      let ang = Math.atan2(b.y - CY, b.x - CX) * 180 / Math.PI; if (ang < 0) ang += 360;
      const railOut = RAIL_R + 1.2 + BR, railIn = RAIL_R - 1.2 - BR;
      if (b.inLane) {
        // the ball runs up between the outer rail and the inner launch rail
        if (ang > RAIL_A1) b.inLane = false;
        else {
          if (d1 < railOut) { const k = railOut / d1; b.x = CX + (b.x - CX) * k; b.y = CY + (b.y - CY) * k; const nx = (b.x - CX) / railOut, ny = (b.y - CY) / railOut, vn = b.vx * nx + b.vy * ny; if (vn < 0) { b.vx -= vn * nx; b.vy -= vn * ny; } }
          // too weak: it falls back down the lane (returned to the tray)
          const tv = -(b.y - CY) / d1 * b.vx + (b.x - CX) / d1 * b.vy;
          if (tv < 0 && ang < RAIL_A0 + 6) { this.removeBall(bi, 'foul'); continue; }
          continue;
        }
      } else if (ang >= RAIL_A0 && ang <= RAIL_A1) {
        if (d1 > RAIL_R) { this.removeBall(bi, 'foul'); continue; }       // fell back into the lane
        if (d1 > railIn) { const k = railIn / d1; b.x = CX + (b.x - CX) * k; b.y = CY + (b.y - CY) * k; const nx = -(b.x - CX) / railIn, ny = -(b.y - CY) / railIn, vn = b.vx * nx + b.vy * ny; if (vn < 0) { b.vx -= 1.3 * vn * nx; b.vy -= 1.3 * vn * ny; } }
      }
      { const ea = RAIL_A1 * Math.PI / 180; hitCircle(b, CX + Math.cos(ea) * RAIL_R, CY + Math.sin(ea) * RAIL_R, 1.5, 0.3, 0.95, 0, 0, rng, 4); }

      // nails
      const ci = Math.floor(b.x / this.cell), cj = Math.floor(b.y / this.cell);
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
        const arr = this.grid.get(this.key(i, j));
        if (arr) for (const p of arr) { const im = hitCircle(b, p.x, p.y, p.r, 0.42, 0.9, 0, 0, rng, 14); if (im > 40) this.emit('tick', im); }
      }
      // windmills (spinning discs)
      for (const wm of m.windmills) {
        const dx = b.x - wm.x, dy = b.y - wm.y;
        if (dx * dx + dy * dy < (wm.r + BR + 1) ** 2) {
          const d = Math.hypot(dx, dy) || 1, sp = wm.w * wm.r * 8;
          const im = hitCircle(b, wm.x, wm.y, wm.r, 0.35, 0.8, -dy / d * sp, dx / d * sp, rng, 10);
          if (im > 40) this.emit('tick', im * 0.7);
        }
      }
      for (const s of m.segs) { const im = hitSeg(b, s.x1, s.y1, s.x2, s.y2, 1.2, s.e, 0.995, null, rng); if (im > 80) this.emit('clack', im); }
      // hane (wings)
      for (let i = 0; i < m.wings.length; i++) {
        const w = m.wings[i], a = this.wingA[i], om = this.wingW[i];
        hitSeg(b, w.px, w.py, w.px + Math.cos(a) * w.len, w.py + Math.sin(a) * w.len, 2.2, 0.3, 0.99,
          (px, py) => [-om * (py - w.py), om * (px - w.px)], rng);
      }
      // propeller (inside only)
      if (b.inYaku) {
        const om = this.propW;
        const vel = (px, py) => [-om * (py - pr.y), om * (px - pr.x)];
        for (let k = 0; k < 3; k++) {
          const a = this.propA + k * Math.PI * 2 / 3;
          const vx0 = b.vx, vy0 = b.vy;
          const im = hitSeg(b, pr.x, pr.y, pr.x + Math.cos(a) * pr.len, pr.y + Math.sin(a) * pr.len, 2.4, 0.55, 0.95, vel, rng);
          if (im) {
            // free-spinning propeller: the ball's impulse turns it
            const rx = b.x - pr.x, ry = b.y - pr.y, dvx = b.vx - vx0, dvy = b.vy - vy0;
            this.propW -= (rx * dvy - ry * dvx) / (pr.inertia * pr.len * pr.len);
            if (this.propW > 30) this.propW = 30; if (this.propW < -30) this.propW = -30;
            if (im > 30) this.emit('prop', im);
          }
        }
        hitCircle(b, pr.x, pr.y, pr.hub, 0.5, 0.9, 0, 0, rng, 6);
      }
      // yakumono entry / exit
      if (!b.inYaku && ((b.x > Y.L + 1 && b.x < Y.R - 1 && b.y > I.y1 && b.y < I.y2) || (b.x > I.x1 && b.x < I.x2 && b.y > Y.shoulderTop + 5 && b.y < Y.passY + 2))) { b.inYaku = true; this.onYaku(); }
      if (b.inYaku && b.y > Y.exitY && b.x > Y.L && b.x < Y.R) {
        if (b.x > Y.vx1 && b.x < Y.vx2) { this.removeBall(bi, 'v'); this.onV(); }
        else { this.stats.hazure++; this.removeBall(bi, 'hazure'); }
        continue;
      }
      // pockets 1 / 2 / 1
      let caught = false;
      for (const p of m.pockets) {
        if (Math.abs(b.x - p.x) < p.half - 5 && b.y > p.y + 1 && b.y < p.y + 8 && b.vy > 0) {
          this.removeBall(bi, 'pocket'); caught = true;
          this.flash[p.x] = 1;
          this.stats[p.type]++;
          this.pay(m.payAll, 'pocket');
          this.emit('pocket', { type: p.type, x: p.x });
          if (p.type === 'one' || p.type === 'two') this.openWings(p.type);
          break;
        }
      }
      if (caught) continue;
      if (b.y > m.outHole.y - 4 && Math.abs(b.x - m.outHole.x) < m.outHole.half) { this.removeBall(bi, 'out'); continue; }
      if (b.y > H + BR) { this.removeBall(bi, 'out'); continue; }
      if (b.vx * b.vx + b.vy * b.vy < 64) { b.still += dt; if (b.still > 2) { b.vx += (rng() - 0.5) * 120; b.vy -= 30; b.still = 0; } }
      else b.still = 0;
    }
    // ball-ball
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      for (let j = i + 1; j < balls.length; j++) {
        const c = balls[j];
        const dx = c.x - a.x, dy = c.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 < 4 * BR * BR && d2 > 1e-9) {
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, pen = (2 * BR - d) / 2;
          a.x -= nx * pen; a.y -= ny * pen; c.x += nx * pen; c.y += ny * pen;
          const vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
          if (vn < 0) {
            const imp = -(1 + 0.5) * vn / 2;
            a.vx -= imp * nx; a.vy -= imp * ny; c.vx += imp * nx; c.vy += imp * ny;
            if (-vn > 60) this.emit('tick', -vn * 0.6);
          }
        }
      }
    }
  };

  Engine.prototype.removeBall = function (i, why) {
    this.balls.splice(i, 1);
    if (why === 'foul') { this.tray++; this.stats.foul++; }
    this.emit('remove', why);
  };

  Engine.prototype.update = function (frameDt) {
    this.acc += Math.min(frameDt, 0.1);
    while (this.acc >= DT) {
      this.acc -= DT;
      if (this.firing) {
        this.fireTimer -= DT;
        if (this.fireTimer <= 0) { this.fireTimer += this.fireInterval; if (!this.fireBall()) this.fireTimer = 0; }
      } else this.fireTimer = Math.max(0, this.fireTimer - DT);
      this.updateRules(DT);
      this.substep(DT);
    }
    for (const k in this.flash) { this.flash[k] -= frameDt * 1.5; if (this.flash[k] <= 0) delete this.flash[k]; }
  };

  G.Hanemono = { Engine, buildMachine, mulberry32, BR, W, H, CX, CY, RAD, RAIL_R, RAIL_A0, RAIL_A1, VERSION: 'v1.1' };
})(typeof window !== 'undefined' ? window : globalThis);

#!/usr/bin/env node
/**
 * Automated verification suite for Lis The Game.
 * Tests deterministic 120Hz physics, reduced single jump, double jump, wall slide,
 * wall jump, air dash, coyote time, jump buffer, corner correction, springs,
 * crumble blocks, hazards, 6-level geometry invariants, Lis skins & soundtrack.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MODULE_ORDER = [
  'src/constants.js',
  'src/input.js',
  'src/soundtrack.js',
  'src/audio.js',
  'src/levels.js',
  'src/entities.js',
  'src/physics.js',
  'src/sprites.js',
];

for (const relPath of MODULE_ORDER) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const fn = new Function(code);
  fn();
}

const G = globalThis.LisGame;
const C = G.CONSTANTS;
const DT = C.FIXED_DT;

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n    ${err.message}`);
  }
}

function makeTestWorld(mapRows, movingPlatforms = [], patrollers = []) {
  return G.Entities.buildWorld({
    id: 99,
    name: 'Test Chamber',
    theme: G.THEMES.tutorial,
    medals: { gold: 5, silver: 10, bronze: 15 },
    map: mapRows,
    movingPlatforms,
    patrollers,
  });
}

function idleInput(overrides = {}) {
  return {
    moveX: 0,
    jumpHeld: false,
    jumpPressed: false,
    jumpReleased: false,
    dashPressed: false,
    ...overrides,
  };
}

console.log('\n=== Lis The Game — Automated Verification Suite ===\n');

// ---------------------------------------------------------------------------
// 1. Physics & Parkour Mechanics Tests
// ---------------------------------------------------------------------------
console.log('[1] Physics, Double Jump, Wall Jump & Dash');

test('Reduced single jump achieves tight ~58–70px height; double jump reaches ~110–130px', () => {
  const world = makeTestWorld([
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '..P.................',
    '####################',
  ]);
  const pSingle = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  const pDouble = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  for (let i = 0; i < 3; i++) {
    G.Physics.stepPlayerPhysics(pSingle, world, idleInput(), DT);
    G.Physics.stepPlayerPhysics(pDouble, world, idleInput(), DT);
  }
  const startY = pSingle.y;
  let minSingle = startY;
  let minDouble = startY;
  let doubleFired = false;

  for (let i = 0; i < 120; i++) {
    G.Physics.stepPlayerPhysics(pSingle, world, idleInput({ jumpHeld: true, jumpPressed: i === 0 }), DT);
    // Fire double jump near apex of first jump (~step 38)
    const ev = G.Physics.stepPlayerPhysics(
      pDouble,
      world,
      idleInput({ jumpHeld: true, jumpPressed: i === 0 || i === 38 }),
      DT
    );
    if (ev.doubleJumped) doubleFired = true;
    minSingle = Math.min(minSingle, pSingle.y);
    minDouble = Math.min(minDouble, pDouble.y);
  }

  const hSingle = startY - minSingle;
  const hDouble = startY - minDouble;
  assert.ok(hSingle >= 56 && hSingle <= 72, `Expected single jump in [56,72], got ${hSingle.toFixed(1)}`);
  assert.equal(doubleFired, true, 'Double jump must trigger in mid-air');
  assert.ok(hDouble >= 105 && hDouble <= 135, `Expected double jump in [105,135], got ${hDouble.toFixed(1)}`);
});

test('Variable jump height: short tap is significantly lower than full hold', () => {
  const world = makeTestWorld([
    '....................',
    '....................',
    '....................',
    '....................',
    '..P.................',
    '####################',
  ]);
  const pFull = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  const pShort = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  for (let i = 0; i < 3; i++) {
    G.Physics.stepPlayerPhysics(pFull, world, idleInput(), DT);
    G.Physics.stepPlayerPhysics(pShort, world, idleInput(), DT);
  }
  const startY = pFull.y;
  let minFull = startY;
  let minShort = startY;

  for (let i = 0; i < 72; i++) {
    G.Physics.stepPlayerPhysics(pFull, world, idleInput({ jumpHeld: true, jumpPressed: i === 0 }), DT);
    G.Physics.stepPlayerPhysics(
      pShort,
      world,
      idleInput({ jumpHeld: i < 4, jumpPressed: i === 0, jumpReleased: i === 4 }),
      DT
    );
    minFull = Math.min(minFull, pFull.y);
    minShort = Math.min(minShort, pShort.y);
  }
  const hFull = startY - minFull;
  const hShort = startY - minShort;
  assert.ok(hShort < hFull * 0.65, `Short hop (${hShort.toFixed(1)}) should be < 65% of full jump (${hFull.toFixed(1)})`);
});

test('Wall Slide clamps fall speed and Wall Jump kicks away + refreshes air jump & dash', () => {
  const world = makeTestWorld([
    '.....#..............',
    '.....#..............',
    '.....#..............',
    '.....#..............',
    '.....#..............',
    '####################',
  ]);
  // Place player falling right next to left side of wall at col 5
  const p = G.Physics.createPlayer(5 * C.TILE - C.PLAYER_W, 1 * C.TILE);
  p.vy = 260;
  p.airJumpsLeft = 0;
  p.dashAvailable = false;

  // Step while pressing right into wall -> should wall-slide
  const evSlide = G.Physics.stepPlayerPhysics(p, world, idleInput({ moveX: 1 }), DT);
  assert.equal(evSlide.wallSliding, true, 'Should detect wall slide');
  assert.ok(p.vy <= C.WALL_SLIDE_MAX_FALL + 1, `Wall slide vy (${p.vy}) must be <= ${C.WALL_SLIDE_MAX_FALL}`);

  // Press jump -> should wall-jump left, upward, and refresh double jump & dash!
  const evWJ = G.Physics.stepPlayerPhysics(p, world, idleInput({ moveX: 1, jumpPressed: true, jumpHeld: true }), DT);
  assert.equal(evWJ.wallJumped, true, 'Should execute wall jump');
  assert.ok(p.vx < -200, `Wall jump must kick away from right wall (vx=${p.vx})`);
  assert.ok(p.vy < -340, `Wall jump must kick upward (vy=${p.vy})`);
  assert.equal(p.airJumpsLeft, C.MAX_AIR_JUMPS, 'Wall jump must refresh double jump');
  assert.equal(p.dashAvailable, true, 'Wall jump must refresh dash');
});

test('Air Dash delivers horizontal burst with zero gravity, afterimages & single-use until ground', () => {
  const world = makeTestWorld([
    '....................',
    '..P.................',
    '....................',
    '....................',
    '....................',
    '####################',
  ]);
  const p = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  p.onGround = false;
  const startX = p.x;
  const startY = p.y;

  const evDash = G.Physics.stepPlayerPhysics(p, world, idleInput({ moveX: 1, dashPressed: true }), DT);
  assert.equal(evDash.dashed, true, 'Dash must fire');
  assert.equal(p.dashAvailable, false, 'Air dash must be consumed until landing/wall-jump/spring');
  assert.ok(p.afterimages.length >= 1, 'Dash must spawn visual afterimage');

  // Step through dash duration (~16 steps)
  for (let i = 0; i < 15; i++) {
    G.Physics.stepPlayerPhysics(p, world, idleInput({ moveX: 1 }), DT);
  }
  assert.ok(p.x - startX >= 45, `Dash should cover >=45px horizontally, got ${(p.x - startX).toFixed(1)}`);
  assert.ok(Math.abs(p.y - startY) < 2, `Dash should hold altitude (dy=${(p.y - startY).toFixed(2)})`);
});

test('Coyote time allows jumping within 80ms after walking off ledge, blocks after 120ms', () => {
  const world = makeTestWorld([
    '....................',
    '....................',
    '....................',
    '.....P..............',
    '######..............',
    '....................',
    '....................',
  ]);
  const pOk = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  for (let i = 0; i < 3; i++) G.Physics.stepPlayerPhysics(pOk, world, idleInput(), DT);
  let airSteps = 0;
  let jumped = false;
  for (let i = 0; i < 120; i++) {
    if (!pOk.onGround) airSteps++;
    const press = airSteps === 7;
    const ev = G.Physics.stepPlayerPhysics(pOk, world, idleInput({ moveX: 1, jumpHeld: press, jumpPressed: press }), DT);
    if (ev.jumped) {
      jumped = true;
      break;
    }
  }
  assert.equal(jumped, true, 'Coyote jump at ~58ms should succeed');

  const pLate = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  for (let i = 0; i < 3; i++) G.Physics.stepPlayerPhysics(pLate, world, idleInput(), DT);
  pLate.airJumpsLeft = 0; // Disable double jump to isolate coyote check
  airSteps = 0;
  let lateJumped = false;
  for (let i = 0; i < 120; i++) {
    if (!pLate.onGround) airSteps++;
    const press = airSteps === 16;
    const ev = G.Physics.stepPlayerPhysics(pLate, world, idleInput({ moveX: 1, jumpHeld: press, jumpPressed: press }), DT);
    if (ev.jumped) lateJumped = true;
  }
  assert.equal(lateJumped, false, 'Coyote jump at ~133ms after ledge should not succeed');
});

test('Jump buffer triggers immediately upon landing when pressed before touchdown', () => {
  const world = makeTestWorld([
    '....................',
    '..P.................',
    '....................',
    '....................',
    '....................',
    '####################',
  ]);
  const p = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  p.airJumpsLeft = 0; // Isolate landing jump buffer
  let pressed = false;
  let bufferedJumpFired = false;
  for (let i = 0; i < 150; i++) {
    const distToFloor = 5 * C.TILE - (p.y + p.h);
    const shouldPress = !pressed && distToFloor < 22 && distToFloor > 4;
    if (shouldPress) pressed = true;
    const ev = G.Physics.stepPlayerPhysics(p, world, idleInput({ jumpPressed: shouldPress, jumpHeld: pressed }), DT);
    if (ev.jumped) {
      bufferedJumpFired = true;
      break;
    }
  }
  assert.equal(pressed, true);
  assert.equal(bufferedJumpFired, true, 'Buffered jump should fire immediately upon landing');
});

test('Corner correction nudges player smoothly past ceiling edge instead of bonking', () => {
  const world = makeTestWorld([
    '....................',
    '.....#..............',
    '....................',
    '....................',
    '....P...............',
    '####################',
  ]);
  const p = G.Physics.createPlayer(5 * C.TILE - C.PLAYER_W + 3, 2 * C.TILE + 2);
  p.vy = -300;
  p.onGround = false;
  const startX = p.x;
  G.Physics.stepPlayerPhysics(p, world, idleInput({ jumpHeld: true }), DT);
  assert.ok(p.x < startX, 'Player should have been nudged left around ceiling corner');
  assert.ok(p.vy < -200, 'Upward momentum should be preserved after corner nudge');
});

// ---------------------------------------------------------------------------
// 2. Entities, Springs, Crumble, Hazards & Goal Tests
// ---------------------------------------------------------------------------
console.log('\n[2] Entities, Collisions & Goal Mechanics');

test('Spring triggers ONCE per bounce, ignores jump-cut, and refreshes double jump & dash', () => {
  const world = makeTestWorld([
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....S...............',
    '####################',
  ]);
  const p = G.Physics.createPlayer(4 * C.TILE + 8, 5 * C.TILE - 10);
  p.airJumpsLeft = 0;
  p.dashAvailable = false;
  let bounceCount = 0;
  let minY = p.y;
  for (let i = 0; i < 90; i++) {
    G.Entities.stepWorldEntities(world, DT, null, p);
    const ev = G.Physics.stepPlayerPhysics(
      p,
      world,
      idleInput({ jumpReleased: bounceCount > 0 && i % 5 === 0 }),
      DT
    );
    if (ev.springBounced) bounceCount++;
    if (p.y < minY) minY = p.y;
  }
  assert.equal(bounceCount, 1, `Spring should trigger once, got ${bounceCount}`);
  assert.equal(p.airJumpsLeft, C.MAX_AIR_JUMPS);
  assert.equal(p.dashAvailable, true);
  const bounceRise = 6 * C.TILE + 14 - C.PLAYER_H - minY;
  assert.ok(bounceRise >= 158, `Spring bounce rise should stay full (~172px), got ${bounceRise.toFixed(1)}px`);
});

test('Crumble block breaks after standing on it and waits to respawn while player overlaps', () => {
  const world = makeTestWorld([
    '....................',
    '....................',
    '...P................',
    '...B................',
    '####################',
  ]);
  const p = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  const cb = world.crumbleMap.get('3,3');
  let broke = false;
  for (let i = 0; i < 70; i++) {
    G.Entities.stepWorldEntities(world, DT, () => { broke = true; }, p);
    G.Physics.stepPlayerPhysics(p, world, idleInput(), DT);
  }
  assert.equal(broke, true);
  assert.equal(cb.state, 'broken');

  p.x = cb.x + 4;
  p.y = cb.y - 4;
  cb.timer = 0.005;
  G.Entities.stepWorldEntities(world, DT, null, p);
  assert.equal(cb.state, 'broken', 'Crumble must not embed player on respawn');

  p.x = 0;
  cb.timer = 0.005;
  G.Entities.stepWorldEntities(world, DT, null, p);
  assert.equal(cb.state, 'idle');
});

test('No tunneling at terminal fall velocity, spikes kill, and goal triggers kiss', () => {
  const world = makeTestWorld([
    '....P...............',
    '....................',
    '....................',
    '....^....G..........',
    '####################',
  ]);
  const p = G.Physics.createPlayer(0, 0);
  p.vy = C.MAX_FALL_SPEED;
  for (let i = 0; i < 120; i++) G.Physics.stepPlayerPhysics(p, world, idleInput(), DT);
  assert.equal(p.onGround, true);
  assert.equal(p.y + p.h, 4 * C.TILE);

  const pSpike = G.Physics.createPlayer(4 * C.TILE + 8, 3 * C.TILE + C.TILE - C.PLAYER_H);
  assert.equal(G.Physics.stepPlayerPhysics(pSpike, world, idleInput(), DT).died, true);

  const pGoal = G.Physics.createPlayer(9 * C.TILE + 4, 3 * C.TILE + C.TILE - C.PLAYER_H);
  assert.equal(G.Physics.stepPlayerPhysics(pGoal, world, idleInput(), DT).reachedGoal, true);
});

// ---------------------------------------------------------------------------
// 3. All 6 Levels Integrity & Geometry Verification (Fase 0..5)
// ---------------------------------------------------------------------------
console.log('\n[3] All 6 Levels (Fase 0 Tutorial + Fases 1–5) Verification');

const VALID_CHARS = new Set(['.', '#', '=', '^', 'v', 'S', 'B', 'H', 'P', 'G', 'C']);

test('Campaign has 6 stages (Fase 0..5) with increasing length', () => {
  assert.equal(G.LEVELS.length, 6, `Expected 6 levels (0..5), got ${G.LEVELS.length}`);
  assert.equal(G.LEVELS[0].id, 0, 'First level must be Fase 0 (Tutorial)');
  for (let i = 1; i < G.LEVELS.length; i++) {
    assert.ok(
      G.LEVELS[i].map[0].length > G.LEVELS[i - 1].map[0].length,
      `Level ${G.LEVELS[i].id} should be longer than Level ${G.LEVELS[i - 1].id}`
    );
  }
});

for (const lv of G.LEVELS) {
  test(`Fase ${lv.id} (${lv.name}, ${lv.map[0].length} cols): structure, spawn/goal/CP, 3 hearts & MP clearance`, () => {
    assert.equal(lv.map.length, 12, `Map must have 12 rows, got ${lv.map.length}`);
    const cols = lv.map[0].length;
    let spawnCount = 0;
    let goalCount = 0;

    for (let r = 0; r < lv.map.length; r++) {
      assert.equal(lv.map[r].length, cols, `Row ${r} length mismatch (${lv.map[r].length} vs ${cols})`);
      for (let c = 0; c < cols; c++) {
        const ch = lv.map[r][c];
        assert.ok(VALID_CHARS.has(ch), `Invalid tile '${ch}' at (${c},${r})`);
        if (ch === 'P') spawnCount++;
        if (ch === 'G') goalCount++;
      }
    }
    assert.equal(spawnCount, 1);
    assert.equal(goalCount, 1);

    const world = G.Entities.buildWorld(lv);
    assert.equal(world.hearts.length, 3, `Expected 3 hearts, got ${world.hearts.length}`);

    const spawnCol = Math.floor((world.spawn.x + C.PLAYER_W * 0.5) / C.TILE);
    const spawnFloorRow = Math.floor((world.spawn.y + C.PLAYER_H) / C.TILE);
    assert.equal(lv.map[spawnFloorRow][spawnCol], '#', 'Spawn must stand on solid floor');

    const goalCol = Math.floor((world.goal.x + C.TILE * 0.5) / C.TILE);
    const goalFloorRow = Math.floor((world.goal.y + C.TILE) / C.TILE);
    assert.equal(lv.map[goalFloorRow][goalCol], '#', 'Goal partner must stand on solid floor');

    for (const cp of world.checkpoints) {
      const cpCol = Math.floor((cp.x + C.TILE * 0.5) / C.TILE);
      const cpFloorRow = Math.floor((cp.y + C.TILE) / C.TILE);
      assert.equal(lv.map[cpFloorRow][cpCol], '#', `Checkpoint at col ${cpCol} must stand on solid floor`);
    }

    // Every spike '^' and spring 'S' must stand directly on solid '#' (no floating hazards/pads)
    for (let r = 0; r < lv.map.length - 1; r++) {
      for (let c = 0; c < cols; c++) {
        const ch = lv.map[r][c];
        if (ch === '^' || ch === 'S') {
          assert.equal(
            lv.map[r + 1][c],
            '#',
            `Tile '${ch}' at (${c},${r}) must stand on solid '#' (found '${lv.map[r + 1][c]}')`
          );
        }
      }
    }

    // No 1-tile-tall un-enterable squeeze under row 8 walls above row 10 floor
    for (let c = 0; c < cols; c++) {
      if (lv.map[8][c] === '#' && lv.map[9][c] === '.' && lv.map[10][c] === '#') {
        assert.fail(`1-tile (32px) un-enterable squeeze at col ${c} (row 8 '#' over row 9 '.' over row 10 '#')`);
      }
    }

    assert.ok(
      lv.medals.gold > 0 && lv.medals.gold < lv.medals.silver && lv.medals.silver < lv.medals.bronze
    );

    for (const [idx, mp] of (lv.movingPlatforms || []).entries()) {
      const c0 = Math.min(mp.col, mp.col + (mp.dxTiles || 0));
      const c1 = Math.max(mp.col, mp.col + (mp.dxTiles || 0)) + (mp.widthTiles || 3) - 1;
      const r0 = Math.min(mp.row, mp.row + (mp.dyTiles || 0));
      const r1 = Math.max(mp.row, mp.row + (mp.dyTiles || 0));
      for (let r = Math.floor(r0); r <= Math.ceil(r1); r++) {
        for (let c = Math.floor(c0); c <= Math.ceil(c1); c++) {
          assert.equal(lv.map[r][c], '.', `MP#${idx} overlaps '${lv.map[r][c]}' at (${c},${r})`);
          const a1 = lv.map[r - 1]?.[c];
          const a2 = lv.map[r - 2]?.[c];
          assert.ok(a1 !== '#' && a1 !== 'B', `MP#${idx} blocked 1 tile above at (${c},${r - 1})`);
          assert.ok(a2 !== '#' && a2 !== 'B', `MP#${idx} blocked 2 tiles above at (${c},${r - 2})`);
        }
      }
    }
  });
}

// ---------------------------------------------------------------------------
// 4. Sprites (Jho + 3 Lis Skins) & Soundtrack Verification
// ---------------------------------------------------------------------------
console.log('\n[4] Sprites (Jho + 3 Lis Skins) & Soundtrack');

test('All 5 sprite sheets (jho + 4 Lis skins) exist as valid 512x64 PNGs and SpriteManager maps wall-cling, wall-kick & dash frames', () => {
  for (const name of [
    'assets/jho.png',
    'assets/lis.png',
    'assets/lis_glasses.png',
    'assets/lis_purple.png',
    'assets/lis_gold.png',
  ]) {
    const buf = fs.readFileSync(path.join(ROOT, name));
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50);
    assert.equal(buf[2], 0x4e);
    assert.equal(buf[3], 0x47);
    assert.equal(buf.readUInt32BE(16), 512, `${name} width must be 512 (8x64)`);
    assert.equal(buf.readUInt32BE(20), 64, `${name} height must be 64`);
  }

  // Verify high-res kiss couple sprite sheet (512x128 = 4 skins x 128x128)
  const kissBuf = fs.readFileSync(path.join(ROOT, 'assets/kiss.png'));
  assert.equal(kissBuf[0], 0x89);
  assert.equal(kissBuf.readUInt32BE(16), 512, 'assets/kiss.png width must be 512 (4x128)');
  assert.equal(kissBuf.readUInt32BE(20), 128, 'assets/kiss.png height must be 128');

  const sm = new G.SpriteManager();
  assert.equal(sm.resolveSheetKey('lis', 'glasses'), 'lis_glasses');
  assert.equal(sm.resolveSheetKey('lis', 'purple'), 'lis_purple');
  assert.equal(sm.resolveSheetKey('lis', 'gold'), 'lis_gold');
  assert.equal(sm.resolveKissIndex('default'), 0);
  assert.equal(sm.resolveKissIndex('glasses'), 1);
  assert.equal(sm.resolveKissIndex('purple'), 2);
  assert.equal(sm.resolveKissIndex('gold'), 3);

  // Verify dedicated parkour animation frames
  assert.equal(sm.getPlayerFrameIndex({ onGround: false, dashTimer: 0.1 }), 4, 'Dash frame');
  assert.equal(sm.getPlayerFrameIndex({ onGround: false, dashTimer: 0, isWallSliding: true, wallDir: 1 }), 5, 'Wall cling frame');
  assert.equal(sm.getPlayerRenderFacing({ onGround: false, isWallSliding: true, wallDir: -1, facing: 1 }), -1, 'Wall cling faces into wall');
  assert.equal(sm.getPlayerFrameIndex({ onGround: false, dashTimer: 0, isWallSliding: false, wallJumpAnimTimer: 0.12 }), 6, 'Wall kick frame');
  assert.equal(sm.getPlayerRenderFacing({ onGround: false, isWallSliding: false, wallJumpAnimTimer: 0.12, lastWallDir: 1, facing: -1 }), 1, 'Wall kick pushes off wall');
  assert.equal(sm.getPlayerFrameIndex({ onGround: false, dashTimer: 0, isWallSliding: false, wallJumpAnimTimer: 0 }), 7, 'Jump frame');
});

test('Soundtrack has all 10 original audio files and SoundEngine handles volume mode, mute & track switching', () => {
  assert.ok(Array.isArray(G.SOUNDTRACK) && G.SOUNDTRACK.length === 10, `Expected 10 tracks, got ${G.SOUNDTRACK?.length}`);
  assert.equal(G.SOUNDTRACK[0].title, 'Água-viva');
  for (const t of G.SOUNDTRACK) {
    const fullStat = fs.statSync(path.join(ROOT, t.full));
    assert.ok(fullStat.size > 100_000, `${t.full} should be a valid audio file`);
  }

  assert.equal(
    G.encodePathSegments('Musicas/Ai, Amor#1?x.mp3'),
    'Musicas/Ai%2C%20Amor%231%3Fx.mp3'
  );

  const origAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.src = '';
      this.paused = true;
      this.currentTime = 0;
      this.duration = 180;
      this.volume = 1;
      this.listeners = new Map();
    }
    addEventListener(evt, fn) {
      if (!this.listeners.has(evt)) this.listeners.set(evt, []);
      this.listeners.get(evt).push(fn);
    }
    emit(evt) {
      const fns = (this.listeners.get(evt) || []).splice(0);
      for (const fn of fns) fn();
    }
    load() {}
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }

  globalThis.Audio = MockAudio;
  try {
    const se = new G.SoundEngine();
    se.muted = true;
    se.unlockMusic();
    assert.equal(se._bgm, null);
    se.toggleMute();
    assert.equal(se.muted, false);
    assert.ok(se._bgm.src.includes(encodeURIComponent('Água-viva - ANAVITÓRIA.m4a')), 'Menu must play first track (Água-viva)');
    assert.equal(se._bgm.volume, se.menuVolume);

    se._bgm.currentTime = 42.5;
    const seqBefore = se._loadSeq;
    se.setMusicMode('gameplay');
    assert.equal(se._loadSeq, seqBefore, 'Switching menu->gameplay must not reload track');
    assert.equal(se._bgm.currentTime, 42.5, 'Playback position must continue seamlessly');
    assert.equal(se._bgm.volume, se.gameplayVolume);

    se.unlockMusic();
    assert.equal(se._loadSeq, seqBefore);

    const next = se.nextTrack(true);
    assert.equal(next.title, 'Lisboa');
    assert.ok(se._bgm.src.includes('Lisboa_spotdown.org.mp3'));
  } finally {
    globalThis.Audio = origAudio;
  }
});

console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);

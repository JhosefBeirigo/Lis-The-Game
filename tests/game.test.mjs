#!/usr/bin/env node
/**
 * Automated verification suite for Lis The Game.
 * Tests deterministic 120Hz physics, jump responsiveness (coyote time, jump buffer,
 * variable jump height, corner correction, springs), AABB collisions, entities,
 * input edge isolation, and geometry/playability invariants for all 5 levels.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Load game modules into globalThis.LisGame in the exact same order as index.html
const MODULE_ORDER = [
  'src/constants.js',
  'src/input.js',
  'src/soundtrack.js',
  'src/audio.js',
  'src/levels.js',
  'src/entities.js',
  'src/physics.js',
];

for (const relPath of MODULE_ORDER) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  // Execute cleanly in global scope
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
    theme: G.THEMES.garden,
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
    ...overrides,
  };
}

console.log('\n=== Lis The Game — Automated Verification Suite ===\n');

// ---------------------------------------------------------------------------
// 1. Physics & Jump Responsiveness Tests
// ---------------------------------------------------------------------------
console.log('[1] Physics & Speedrun Responsiveness');

test('Full jump achieves expected height (~80–90px) and clears 2-tile ledges', () => {
  const world = makeTestWorld([
    '....................',
    '....................',
    '....................',
    '....................',
    '..P.................',
    '####################',
  ]);
  const player = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  // Settle on ground for 2 steps
  for (let i = 0; i < 3; i++) G.Physics.stepPlayerPhysics(player, world, idleInput(), DT);
  assert.equal(player.onGround, true);

  const startY = player.y;
  let minY = startY;
  // Hold jump for 0.6s
  for (let i = 0; i < 72; i++) {
    const inp = idleInput({ jumpHeld: true, jumpPressed: i === 0 });
    G.Physics.stepPlayerPhysics(player, world, inp, DT);
    if (player.y < minY) minY = player.y;
  }
  const jumpHeight = startY - minY;
  assert.ok(jumpHeight >= 76 && jumpHeight <= 92, `Expected jumpHeight in [76,92], got ${jumpHeight.toFixed(2)}`);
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
  assert.ok(hShort >= 22, `Short hop (${hShort.toFixed(1)}) should still clear small obstacles`);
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
  // Case A: jump 60ms after leaving ledge -> succeeds
  const pOk = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  for (let i = 0; i < 3; i++) G.Physics.stepPlayerPhysics(pOk, world, idleInput(), DT);
  // Walk right until off ledge
  let airSteps = 0;
  let jumped = false;
  for (let i = 0; i < 120; i++) {
    if (!pOk.onGround) airSteps++;
    const press = airSteps === 7; // ~58ms in air (< 95ms coyote)
    const ev = G.Physics.stepPlayerPhysics(pOk, world, idleInput({ moveX: 1, jumpHeld: press, jumpPressed: press }), DT);
    if (ev.jumped) {
      jumped = true;
      break;
    }
  }
  assert.equal(jumped, true, 'Coyote jump at ~58ms should succeed');

  // Case B: jump 125ms after leaving ledge -> fails
  const pLate = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  for (let i = 0; i < 3; i++) G.Physics.stepPlayerPhysics(pLate, world, idleInput(), DT);
  airSteps = 0;
  let lateJumped = false;
  for (let i = 0; i < 120; i++) {
    if (!pLate.onGround) airSteps++;
    const press = airSteps === 16; // ~133ms in air (> 95ms coyote)
    const ev = G.Physics.stepPlayerPhysics(pLate, world, idleInput({ moveX: 1, jumpHeld: press, jumpPressed: press }), DT);
    if (ev.jumped) lateJumped = true;
  }
  assert.equal(lateJumped, false, 'Jump at ~133ms after ledge should not succeed');
});

test('Jump buffer triggers immediately upon landing when pressed ~75ms before touchdown', () => {
  const world = makeTestWorld([
    '....................',
    '..P.................',
    '....................',
    '....................',
    '....................',
    '####################',
  ]);
  const p = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  // Drop until close to floor (feet ~20px above y=160)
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
  assert.equal(pressed, true, 'Should have pressed jump right before landing');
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
  // Place player so right edge overlaps tile (5,1) by only 3px (<= CORNER_CORRECTION_PX = 6)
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

test('Spring triggers exactly ONCE per bounce and ignores jump-release cut', () => {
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
  // Drop player right onto spring at col 4, row 6
  const p = G.Physics.createPlayer(4 * C.TILE + 8, 5 * C.TILE - 10);
  let bounceCount = 0;
  let minY = p.y;
  for (let i = 0; i < 90; i++) {
    G.Entities.stepWorldEntities(world, DT, null, p);
    // Simulate player releasing jump 3 frames after bouncing
    const ev = G.Physics.stepPlayerPhysics(
      p,
      world,
      idleInput({ jumpReleased: bounceCount > 0 && i % 5 === 0 }),
      DT
    );
    if (ev.springBounced) bounceCount++;
    if (p.y < minY) minY = p.y;
  }
  assert.equal(bounceCount, 1, `Spring should trigger exactly once, got ${bounceCount}`);
  const bounceRise = 6 * C.TILE + 14 - C.PLAYER_H - minY;
  assert.ok(bounceRise >= 165, `Spring bounce rise should stay full (~180px), got ${bounceRise.toFixed(1)}px`);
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
  assert.equal(cb.state, 'idle');

  // Stand on crumble block until it breaks (~0.4s = 48 steps)
  let broke = false;
  for (let i = 0; i < 70; i++) {
    G.Entities.stepWorldEntities(world, DT, () => { broke = true; }, p);
    G.Physics.stepPlayerPhysics(p, world, idleInput(), DT);
  }
  assert.equal(broke, true, 'Crumble block should break');
  assert.equal(cb.state, 'broken');

  // Position player overlapping the broken crumble tile and fast-forward respawn timer
  p.x = cb.x + 4;
  p.y = cb.y - 4;
  cb.timer = 0.005;
  G.Entities.stepWorldEntities(world, DT, null, p);
  assert.equal(cb.state, 'broken', 'Crumble block must not respawn while player overlaps it');

  // Move player away -> should respawn cleanly
  p.x = 0;
  cb.timer = 0.005;
  G.Entities.stepWorldEntities(world, DT, null, p);
  assert.equal(cb.state, 'idle', 'Crumble block should respawn once player is clear');
});

test('No tunneling at terminal fall velocity through 1-tile solid floor', () => {
  const world = makeTestWorld([
    '....P...............',
    '....................',
    '....................',
    '....................',
    '....................',
    '####################',
  ]);
  const p = G.Physics.createPlayer(world.spawn.x, world.spawn.y);
  p.vy = C.MAX_FALL_SPEED;
  for (let i = 0; i < 120; i++) {
    G.Physics.stepPlayerPhysics(p, world, idleInput(), DT);
  }
  assert.equal(p.onGround, true);
  assert.equal(p.y + p.h, 5 * C.TILE, 'Player feet should rest cleanly at floor top');
});

test('Spikes kill on contact and goal triggers kiss victory', () => {
  const world = makeTestWorld([
    '....................',
    '....................',
    '..P..^..G...........',
    '####################',
  ]);
  // Test spike kill
  const pSpike = G.Physics.createPlayer(5 * C.TILE + 8, 2 * C.TILE + C.TILE - C.PLAYER_H);
  const evSpike = G.Physics.stepPlayerPhysics(pSpike, world, idleInput(), DT);
  assert.equal(evSpike.died, true, 'Touching spike core should kill player');

  // Test goal kiss trigger
  const pGoal = G.Physics.createPlayer(8 * C.TILE + 4, 2 * C.TILE + C.TILE - C.PLAYER_H);
  const evGoal = G.Physics.stepPlayerPhysics(pGoal, world, idleInput(), DT);
  assert.equal(evGoal.reachedGoal, true, 'Reaching partner should trigger kiss victory');
});

test('InputManager clears edges cleanly and resets gamepad axes on disconnect', () => {
  const input = new G.InputManager();
  input.jumpPressedFrame = true;
  input.confirmPressed = true;
  input.clearEdges();
  const snap = input.consumeStepInput();
  assert.equal(snap.jumpPressed, false, 'clearEdges must prevent Space confirm from jumping on frame 1');

  // Simulate held gamepad then disconnect
  input._lastPadAxes = { left: false, right: true, jumpHeld: true };
  const origNav = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [null] },
    configurable: true,
  });
  input.consumeMenuActions();
  const afterDisconnect = input.consumeStepInput();
  Object.defineProperty(globalThis, 'navigator', {
    value: origNav,
    configurable: true,
  });
  assert.equal(afterDisconnect.moveX, 0, 'Disconnected gamepad must not keep moving');
  assert.equal(afterDisconnect.jumpHeld, false, 'Disconnected gamepad must not keep jump held');
});

// ---------------------------------------------------------------------------
// 3. Level Integrity & Geometry Verification (All 5 Levels)
// ---------------------------------------------------------------------------
console.log('\n[3] All 5 Levels Integrity & Geometry Verification');

const VALID_CHARS = new Set(['.', '#', '=', '^', 'v', 'S', 'B', 'H', 'P', 'G', 'C']);

for (const lv of G.LEVELS) {
  test(`Level ${lv.id} (${lv.name}): structure, spawn/goal/checkpoints, 3 hearts, MP sweeps & medals`, () => {
    assert.equal(lv.map.length, 12, `Map must have exactly 12 rows, got ${lv.map.length}`);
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
    assert.equal(spawnCount, 1, 'Must have exactly 1 spawn P');
    assert.equal(goalCount, 1, 'Must have exactly 1 goal G');

    const world = G.Entities.buildWorld(lv);
    assert.equal(world.hearts.length, 3, `Expected 3 hearts, got ${world.hearts.length}`);

    // Spawn & goal must stand on solid ground
    const spawnCol = Math.floor((world.spawn.x + C.PLAYER_W * 0.5) / C.TILE);
    const spawnFloorRow = Math.floor((world.spawn.y + C.PLAYER_H) / C.TILE);
    assert.equal(lv.map[spawnFloorRow][spawnCol], '#', 'Spawn must stand on solid floor');

    const goalCol = Math.floor((world.goal.x + C.TILE * 0.5) / C.TILE);
    const goalFloorRow = Math.floor((world.goal.y + C.TILE) / C.TILE);
    assert.equal(lv.map[goalFloorRow][goalCol], '#', 'Goal partner must stand on solid floor');

    // Medals strictly ordered
    assert.ok(
      lv.medals.gold > 0 && lv.medals.gold < lv.medals.silver && lv.medals.silver < lv.medals.bronze,
      'Medals must satisfy 0 < gold < silver < bronze'
    );

    // Moving platform sweeps must never collide with non-empty tiles or leave < 2 tiles headroom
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

// Verify sprite assets exist and are valid PNGs
test('Extracted sprite sheets assets/jho.png and assets/lis.png exist as valid PNGs', () => {
  for (const name of ['assets/jho.png', 'assets/lis.png']) {
    const buf = fs.readFileSync(path.join(ROOT, name));
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50);
    assert.equal(buf[2], 0x4e);
    assert.equal(buf[3], 0x47);
    // Read IHDR width & height (big-endian uint32 at bytes 16..24)
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(width, 448, `${name} width must be 448 (7 * 64)`);
    assert.equal(height, 64, `${name} height must be 64`);
  }
});

// Verify soundtrack manifest, paired 8-bit/full MP3 files & SoundEngine playback behavior
test('Soundtrack has all 9 paired full + 8-bit MP3 files and SoundEngine handles sync, mute & encoding', () => {
  assert.ok(Array.isArray(G.SOUNDTRACK) && G.SOUNDTRACK.length === 9, `Expected 9 tracks, got ${G.SOUNDTRACK?.length}`);
  assert.equal(G.SOUNDTRACK[0].title, 'Lisboa', 'First track should be Lisboa');
  for (const t of G.SOUNDTRACK) {
    const fullStat = fs.statSync(path.join(ROOT, t.full));
    const bitStat = fs.statSync(path.join(ROOT, t.menu8bit));
    assert.ok(fullStat.size > 100_000, `${t.full} should be a valid full MP3`);
    assert.ok(bitStat.size > 50_000, `${t.menu8bit} should be a valid 8-bit MP3`);
  }

  // Per-segment URI encoding check (commas, spaces, #, ?)
  assert.equal(
    G.encodePathSegments('Musicas/Ai, Amor#1?x.mp3'),
    'Musicas/Ai%2C%20Amor%231%3Fx.mp3',
    'encodePathSegments must safely encode special URL characters per segment'
  );

  // Mock Audio element to test real playback transitions, loadedmetadata sync, unlock no-op & unmute-from-muted
  const origAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.src = '';
      this.paused = true;
      this.currentTime = 0;
      this.duration = 180;
      this.volume = 1;
      this.listeners = new Map();
      this.playCalls = 0;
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
      this.playCalls++;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }

  globalThis.Audio = MockAudio;
  try {
    // 1) Booting muted -> unmuting must create _bgm and start playing 8-bit menu track
    const se = new G.SoundEngine();
    se.muted = true;
    se.unlockMusic();
    assert.equal(se._bgm, null, 'Muted startup should not eagerly play');
    se.toggleMute(); // unmute
    assert.equal(se.muted, false);
    assert.ok(se._bgm !== null, 'Unmuting must create Audio element');
    assert.equal(se._bgm.paused, false, 'Unmuting must start playback');
    assert.ok(se._bgm.src.includes('Musicas/8bit/lisboa_8bit.mp3'), 'Menu mode must play 8-bit version');

    // 2) Transition Menu -> Gameplay preserves timestamp via loadedmetadata even if unlockMusic() fires mid-load
    se._bgm.currentTime = 42.5;
    se.setMusicMode('gameplay', true);
    assert.equal(se._pendingLoad, true);
    assert.ok(se._bgm.src.includes('Musicas/Lisboa_spotdown.org.mp3'), 'Gameplay mode must switch to full original');
    // Calling unlockMusic() during pending load must NOT cancel loadedmetadata sync
    const seqBefore = se._loadSeq;
    se.unlockMusic();
    assert.equal(se._loadSeq, seqBefore, 'unlockMusic must not stomp in-flight loadSeq');
    se._bgm.emit('loadedmetadata');
    assert.equal(se._pendingLoad, false);
    assert.equal(se._bgm.currentTime, 42.5, 'Gameplay full song must sync timestamp from 8-bit menu');
    assert.equal(se._bgm.paused, false);

    // 3) Next track switches cleanly
    const next = se.nextTrack(true);
    assert.notEqual(next.title, 'Lisboa');
    assert.ok(se._bgm.src.includes('Ai%2C%20Amor'), 'Track with comma/space must be URI-encoded');
  } finally {
    globalThis.Audio = origAudio;
  }
});

console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);

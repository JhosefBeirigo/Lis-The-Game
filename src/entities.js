(function (G) {
  'use strict';

  function buildWorld(levelDef) {
    const C = G.CONSTANTS;
    const T = C.TILE;
    const rows = levelDef.map.length;
    const cols = levelDef.map[0].length;
    const grid = levelDef.map.map((line) => line.split(''));

    let spawn = { x: T * 2, y: (rows - 3) * T };
    let goal = { x: (cols - 3) * T, y: (rows - 2) * T };

    const spikes = [];
    const springs = [];
    const crumbles = [];
    const crumbleMap = new Map();
    const hearts = [];
    const checkpoints = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const ch = grid[r][c];
        const wx = c * T;
        const wy = r * T;

        if (ch === C.TILES.SPAWN) {
          spawn = {
            x: wx + (T - C.PLAYER_W) * 0.5,
            y: wy + T - C.PLAYER_H,
          };
          grid[r][c] = C.TILES.EMPTY;
        } else if (ch === C.TILES.GOAL) {
          goal = { x: wx, y: wy, animTime: 0 };
          grid[r][c] = C.TILES.EMPTY;
        } else if (ch === C.TILES.SPIKE_UP) {
          spikes.push({ x: wx, y: wy, dir: 'up' });
          grid[r][c] = C.TILES.EMPTY;
        } else if (ch === C.TILES.SPIKE_DOWN) {
          spikes.push({ x: wx, y: wy, dir: 'down' });
          grid[r][c] = C.TILES.EMPTY;
        } else if (ch === C.TILES.SPRING) {
          springs.push({ x: wx, y: wy, bounceAnim: 0, cooldown: 0 });
          grid[r][c] = C.TILES.EMPTY;
        } else if (ch === C.TILES.CRUMBLE) {
          const cb = {
            col: c,
            row: r,
            x: wx,
            y: wy,
            state: 'idle', // idle | shaking | broken
            timer: 0,
          };
          crumbles.push(cb);
          crumbleMap.set(`${c},${r}`, cb);
        } else if (ch === C.TILES.HEART) {
          hearts.push({
            x: wx,
            y: wy,
            collected: false,
            bobOffset: (c * 0.7 + r) % 6.28,
          });
          grid[r][c] = C.TILES.EMPTY;
        } else if (ch === C.TILES.CHECKPOINT) {
          checkpoints.push({
            x: wx,
            y: wy,
            active: false,
            spawnX: wx + (T - C.PLAYER_W) * 0.5,
            spawnY: wy + T - C.PLAYER_H,
          });
          grid[r][c] = C.TILES.EMPTY;
        }
      }
    }

    const movingPlatforms = (levelDef.movingPlatforms || []).map((cfg) => {
      const startX = cfg.col * T;
      const startY = cfg.row * T;
      return {
        startX,
        startY,
        x: startX,
        y: startY,
        dx: 0,
        dy: 0,
        w: (cfg.widthTiles || 3) * T,
        h: 12,
        rangeX: (cfg.dxTiles || 0) * T,
        rangeY: (cfg.dyTiles || 0) * T,
        speed: cfg.speed || 1.2,
        phase: cfg.phase || 0,
        t: cfg.phase || 0,
      };
    });

    const patrollers = (levelDef.patrollers || []).map((cfg) => {
      const r = cfg.radius || 12;
      const startX = cfg.col * T + T * 0.5 - r;
      const startY = cfg.row * T + T * 0.5 - r;
      return {
        startX,
        startY,
        x: startX,
        y: startY,
        r,
        rangeX: (cfg.dxTiles || 0) * T,
        rangeY: (cfg.dyTiles || 0) * T,
        speed: cfg.speed || 1.6,
        phase: cfg.phase || 0,
        t: cfg.phase || 0,
        angle: 0,
      };
    });

    return {
      levelDef,
      rows,
      cols,
      width: cols * T,
      height: rows * T,
      grid,
      spawn,
      activeSpawn: { x: spawn.x, y: spawn.y },
      goal,
      spikes,
      springs,
      crumbles,
      crumbleMap,
      hearts,
      checkpoints,
      movingPlatforms,
      patrollers,
      signs: (levelDef.signs || []).map((s) => ({
        x: s.col * T + T * 0.5,
        y: s.row * T,
        text: s.text,
      })),
      particles: [],
      time: 0,
      shakeTime: 0,
      shakeMag: 0,
    };
  }

  function spawnParticles(world, x, y, count, opts) {
    const o = opts || {};
    const colors = o.colors || ['#ffffff'];
    const speedMin = o.speedMin !== undefined ? o.speedMin : 25;
    const speedMax = o.speedMax !== undefined ? o.speedMax : 110;
    const gravity = o.gravity !== undefined ? o.gravity : 260;
    const lifeMin = o.lifeMin || 0.25;
    const lifeMax = o.lifeMax || 0.6;
    const size = o.size || 3;
    const kind = o.kind || 'pixel'; // pixel | heart

    for (let i = 0; i < count; i++) {
      const angle =
        o.angleMin !== undefined && o.angleMax !== undefined
          ? o.angleMin + Math.random() * (o.angleMax - o.angleMin)
          : Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const maxLife = lifeMin + Math.random() * (lifeMax - lifeMin);
      world.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        gravity,
        life: maxLife,
        maxLife,
        size: size + (Math.random() > 0.6 ? 1 : 0),
        color: colors[Math.floor(Math.random() * colors.length)],
        kind,
      });
    }
  }

  function stepWorldEntities(world, dt, onCrumbleBreak, player) {
    const C = G.CONSTANTS;
    const T = C.TILE;
    world.time += dt;
    if (world.shakeTime > 0) {
      world.shakeTime = Math.max(0, world.shakeTime - dt);
    }

    // Moving platforms (smooth sinusoidal ping-pong for predictable speedrun timing)
    for (const mp of world.movingPlatforms) {
      const prevX = mp.x;
      const prevY = mp.y;
      mp.t += dt * mp.speed;
      const factor = (1 - Math.cos(mp.t)) * 0.5;
      mp.x = mp.startX + mp.rangeX * factor;
      mp.y = mp.startY + mp.rangeY * factor;
      mp.dx = mp.x - prevX;
      mp.dy = mp.y - prevY;
    }

    // Patrolling saw hazards
    for (const e of world.patrollers) {
      e.t += dt * e.speed;
      const factor = (1 - Math.cos(e.t)) * 0.5;
      e.x = e.startX + e.rangeX * factor;
      e.y = e.startY + e.rangeY * factor;
      e.angle += dt * 9;
    }

    // Crumbling blocks
    for (const cb of world.crumbles) {
      if (cb.state === 'shaking') {
        cb.timer -= dt;
        if (cb.timer <= 0) {
          cb.state = 'broken';
          cb.timer = C.CRUMBLE_RESPAWN;
          spawnParticles(world, cb.x + 16, cb.y + 16, 10, {
            colors: ['#d7c4a5', '#9e8268', '#5c4738'],
            speedMin: 30,
            speedMax: 120,
            gravity: 420,
            size: 3,
          });
          if (onCrumbleBreak) onCrumbleBreak(cb);
        }
      } else if (cb.state === 'broken') {
        cb.timer -= dt;
        if (cb.timer <= 0) {
          // Do not embed player if they are occupying the crumble tile
          const overlapsPlayer =
            player &&
            player.x < cb.x + T &&
            player.x + player.w > cb.x &&
            player.y < cb.y + T &&
            player.y + player.h > cb.y;
          if (overlapsPlayer) {
            cb.timer = 0.12;
          } else {
            cb.state = 'idle';
            cb.timer = 0;
          }
        }
      }
    }

    // Springs bounce & cooldown decay
    for (const sp of world.springs) {
      if (sp.bounceAnim > 0) {
        sp.bounceAnim = Math.max(0, sp.bounceAnim - dt * 4.5);
      }
      if (sp.cooldown > 0) {
        sp.cooldown = Math.max(0, sp.cooldown - dt);
      }
    }

    // Goal partner idle clock
    if (world.goal) {
      world.goal.animTime += dt;
    }

    // Particles update
    for (let i = world.particles.length - 1; i >= 0; i--) {
      const p = world.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        world.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  function resetDynamicEntities(world) {
    for (const cb of world.crumbles) {
      cb.state = 'idle';
      cb.timer = 0;
    }
    for (const sp of world.springs) {
      sp.bounceAnim = 0;
      sp.cooldown = 0;
    }
    for (const mp of world.movingPlatforms) {
      mp.t = mp.phase;
      const factor = (1 - Math.cos(mp.t)) * 0.5;
      mp.x = mp.startX + mp.rangeX * factor;
      mp.y = mp.startY + mp.rangeY * factor;
      mp.dx = 0;
      mp.dy = 0;
    }
    for (const e of world.patrollers) {
      e.t = e.phase;
      const factor = (1 - Math.cos(e.t)) * 0.5;
      e.x = e.startX + e.rangeX * factor;
      e.y = e.startY + e.rangeY * factor;
    }
  }

  G.Entities = {
    buildWorld,
    spawnParticles,
    stepWorldEntities,
    resetDynamicEntities,
  };
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

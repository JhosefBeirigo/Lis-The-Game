(function (G) {
  'use strict';

  function createPlayer(spawnX, spawnY) {
    const C = G.CONSTANTS;
    return {
      x: spawnX,
      y: spawnY,
      w: C.PLAYER_W,
      h: C.PLAYER_H,
      vx: 0,
      vy: 0,
      facing: 1, // 1 = right, -1 = left
      onGround: false,
      wasOnGround: false,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      jumpHeld: false,
      isJumping: false,
      launchedBySpring: false,
      animTime: 0,
      squashX: 1,
      squashY: 1,
      ridingPlatform: null,
      hasMoved: false,
    };
  }

  function aabbOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function isTileSolid(world, col, row) {
    if (col < 0 || col >= world.cols) return true; // Keep player inside level walls
    if (row < 0) return false; // Open sky above
    if (row >= world.rows) return false; // Pit below causes fall death
    const ch = world.grid[row][col];
    if (ch === G.CONSTANTS.TILES.SOLID) return true;
    if (ch === G.CONSTANTS.TILES.CRUMBLE) {
      const cb = world.crumbleMap.get(`${col},${row}`);
      return cb ? cb.state !== 'broken' : true;
    }
    return false;
  }

  function isTileOneWay(world, col, row) {
    if (col < 0 || col >= world.cols || row < 0 || row >= world.rows) return false;
    return world.grid[row][col] === G.CONSTANTS.TILES.ONE_WAY;
  }

  function collidesSolidAt(world, x, y, w, h) {
    const T = G.CONSTANTS.TILE;
    const minC = Math.floor(x / T);
    const maxC = Math.floor((x + w - 0.001) / T);
    const minR = Math.floor(y / T);
    const maxR = Math.floor((y + h - 0.001) / T);
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (isTileSolid(world, c, r)) return true;
      }
    }
    return false;
  }

  function triggerCrumbleBelow(world, player) {
    const T = G.CONSTANTS.TILE;
    const footRow = Math.floor((player.y + player.h + 1) / T);
    const minC = Math.floor((player.x + 1) / T);
    const maxC = Math.floor((player.x + player.w - 1) / T);
    for (let c = minC; c <= maxC; c++) {
      const cb = world.crumbleMap.get(`${c},${footRow}`);
      if (cb && cb.state === 'idle') {
        cb.state = 'shaking';
        cb.timer = G.CONSTANTS.CRUMBLE_TIME;
      }
    }
  }

  /**
   * Advances player movement, jump feel helpers, axis-separated tile & platform
   * collisions, and returns events produced during this fixed step.
   */
  function stepPlayerPhysics(player, world, input, dt) {
    const C = G.CONSTANTS;
    const T = C.TILE;
    const events = {
      jumped: false,
      landed: false,
      springBounced: false,
      died: false,
      reachedGoal: false,
      collectedHeart: null,
      hitCheckpoint: null,
    };

    player.wasOnGround = player.onGround;

    // Start speedrun timer upon first intentional movement/jump input
    if (!player.hasMoved && (input.moveX !== 0 || input.jumpPressed)) {
      player.hasMoved = true;
    }

    // 1. Carry player with moving platform they stood on last frame
    if (player.onGround && player.ridingPlatform) {
      const mp = player.ridingPlatform;
      player.x += mp.dx;
      if (collidesSolidAt(world, player.x, player.y, player.w, player.h)) {
        player.x -= mp.dx;
      }
      player.y += mp.dy;
      if (collidesSolidAt(world, player.x, player.y, player.w, player.h)) {
        player.y -= mp.dy;
      }
    }

    // 2. Horizontal velocity with snappy turnarounds
    const targetVx = input.moveX * C.MAX_RUN_SPEED;
    if (input.moveX !== 0) {
      player.facing = input.moveX > 0 ? 1 : -1;
      const reversing = player.vx !== 0 && Math.sign(player.vx) !== input.moveX;
      const accel = player.onGround
        ? reversing
          ? C.GROUND_TURN_ACCEL
          : C.GROUND_ACCEL
        : C.AIR_ACCEL;
      if (player.vx < targetVx) {
        player.vx = Math.min(targetVx, player.vx + accel * dt);
      } else if (player.vx > targetVx) {
        player.vx = Math.max(targetVx, player.vx - accel * dt);
      }
    } else {
      const decel = player.onGround ? C.GROUND_DECEL : C.AIR_DECEL;
      if (player.vx > 0) {
        player.vx = Math.max(0, player.vx - decel * dt);
      } else if (player.vx < 0) {
        player.vx = Math.min(0, player.vx + decel * dt);
      }
    }

    // 3. Coyote time & jump buffer timers
    if (player.onGround) {
      player.coyoteTimer = C.COYOTE_TIME;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }

    if (input.jumpPressed) {
      player.jumpBufferTimer = C.JUMP_BUFFER_TIME;
    } else {
      player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
    }

    // Execute buffered jump if grounded or within coyote window
    if (player.jumpBufferTimer > 0 && player.coyoteTimer > 0) {
      player.vy = C.JUMP_VEL;
      player.onGround = false;
      player.ridingPlatform = null;
      player.coyoteTimer = 0;
      player.jumpBufferTimer = 0;
      player.isJumping = true;
      player.launchedBySpring = false;
      player.squashX = 0.82;
      player.squashY = 1.22;
      events.jumped = true;
    }

    // Variable jump height: release jump early to cut upward momentum
    // Never cut spring bounce arc!
    if (input.jumpReleased && player.vy < -60 && !player.launchedBySpring) {
      player.vy *= C.JUMP_CUT_MULT;
    }

    // 4. Gravity (asymmetric rise/fall + subtle hang at jump apex)
    let grav = player.vy < 0 ? C.GRAVITY_RISE : C.GRAVITY_FALL;
    if (Math.abs(player.vy) < C.APEX_VEL_THRESHOLD && input.jumpHeld && !player.onGround) {
      grav *= C.APEX_GRAVITY_MULT;
    }
    player.vy = Math.min(C.MAX_FALL_SPEED, player.vy + grav * dt);
    if (player.vy >= 0) {
      player.launchedBySpring = false;
    }

    // 5. Axis-separated movement: X first
    player.x += player.vx * dt;
    if (player.vx > 0) {
      const rightCol = Math.floor((player.x + player.w - 0.001) / T);
      const minR = Math.floor((player.y + 0.01) / T);
      const maxR = Math.floor((player.y + player.h - 0.01) / T);
      for (let r = minR; r <= maxR; r++) {
        if (isTileSolid(world, rightCol, r)) {
          player.x = rightCol * T - player.w;
          player.vx = 0;
          break;
        }
      }
    } else if (player.vx < 0) {
      const leftCol = Math.floor(player.x / T);
      const minR = Math.floor((player.y + 0.01) / T);
      const maxR = Math.floor((player.y + player.h - 0.01) / T);
      for (let r = minR; r <= maxR; r++) {
        if (isTileSolid(world, leftCol, r)) {
          player.x = (leftCol + 1) * T;
          player.vx = 0;
          break;
        }
      }
    }

    // 6. Axis-separated movement: Y second
    const prevBottom = player.y + player.h;
    player.y += player.vy * dt;
    player.onGround = false;
    player.ridingPlatform = null;

    if (player.vy > 0) {
      const bottomRow = Math.floor((player.y + player.h - 0.001) / T);
      const minC = Math.floor((player.x + 0.01) / T);
      const maxC = Math.floor((player.x + player.w - 0.01) / T);
      let landedSolid = false;

      for (let c = minC; c <= maxC; c++) {
        if (isTileSolid(world, c, bottomRow)) {
          player.y = bottomRow * T - player.h;
          player.vy = 0;
          player.onGround = true;
          landedSolid = true;
          break;
        }
      }

      // One-way platforms: only collide when crossing top surface from above
      if (!landedSolid) {
        for (let c = minC; c <= maxC; c++) {
          if (isTileOneWay(world, c, bottomRow)) {
            const tileTop = bottomRow * T;
            if (prevBottom <= tileTop + 2.5) {
              player.y = tileTop - player.h;
              player.vy = 0;
              player.onGround = true;
              break;
            }
          }
        }
      }

      // Moving platforms (one-way solid top)
      if (!player.onGround && world.movingPlatforms) {
        for (const mp of world.movingPlatforms) {
          const overlapX = player.x + player.w > mp.x + 1 && player.x < mp.x + mp.w - 1;
          const prevPlatTop = mp.y - mp.dy;
          if (
            overlapX &&
            prevBottom <= prevPlatTop + 5 &&
            player.y + player.h >= mp.y - 0.5
          ) {
            player.y = mp.y - player.h;
            player.vy = 0;
            player.onGround = true;
            player.ridingPlatform = mp;
            break;
          }
        }
      }
    } else if (player.vy < 0) {
      const topRow = Math.floor(player.y / T);
      const minC = Math.floor((player.x + 0.01) / T);
      const maxC = Math.floor((player.x + player.w - 0.01) / T);
      let hitCeiling = false;
      for (let c = minC; c <= maxC; c++) {
        if (isTileSolid(world, c, topRow)) {
          hitCeiling = true;
          break;
        }
      }

      if (hitCeiling) {
        // Corner correction: nudge slightly left or right if barely grazing a ceiling corner
        let nudged = false;
        for (let offset = 1; offset <= C.CORNER_CORRECTION_PX; offset++) {
          if (!collidesSolidAt(world, player.x + offset, player.y, player.w, player.h)) {
            player.x += offset;
            nudged = true;
            break;
          }
          if (!collidesSolidAt(world, player.x - offset, player.y, player.w, player.h)) {
            player.x -= offset;
            nudged = true;
            break;
          }
        }
        if (!nudged) {
          player.y = (topRow + 1) * T;
          player.vy = 0;
        }
      }
    }

    if (player.onGround && !player.wasOnGround) {
      player.isJumping = false;
      player.launchedBySpring = false;
      player.squashX = 1.2;
      player.squashY = 0.84;
      events.landed = true;
    }

    // Trigger crumbling blocks beneath feet
    if (player.onGround) {
      triggerCrumbleBelow(world, player);
    }

    // Relax squash & stretch smoothly
    player.squashX += (1 - player.squashX) * Math.min(1, dt * 18);
    player.squashY += (1 - player.squashY) * Math.min(1, dt * 18);
    player.animTime += dt;

    // 7. Fall out of world check
    if (player.y > world.rows * T + 48) {
      events.died = true;
      return events;
    }

    // 8. Springs (bounce pad - single trigger with cooldown & upward-launch guard)
    if (world.springs) {
      for (const sp of world.springs) {
        if (
          sp.cooldown <= 0 &&
          player.vy >= -40 &&
          aabbOverlap(
            player.x,
            player.y,
            player.w,
            player.h,
            sp.x + 4,
            sp.y + 14,
            T - 8,
            T - 14
          )
        ) {
          // Snap feet neatly onto pad top so it triggers cleanly once
          const padTopY = sp.y + 14 - player.h;
          if (!collidesSolidAt(world, player.x, padTopY, player.w, player.h)) {
            player.y = padTopY;
          }
          player.vy = C.SPRING_VEL;
          player.onGround = false;
          player.ridingPlatform = null;
          player.coyoteTimer = 0;
          player.jumpBufferTimer = 0;
          player.isJumping = true;
          player.launchedBySpring = true;
          player.squashX = 0.74;
          player.squashY = 1.32;
          sp.bounceAnim = 1;
          sp.cooldown = 0.14;
          events.springBounced = true;
          break;
        }
      }
    }

    // 9. Hazards: Spikes (forgiving inner hitbox so edge grazes feel fair)
    if (world.spikes) {
      for (const sk of world.spikes) {
        const hx = sk.x + 6;
        const hy = sk.dir === 'up' ? sk.y + 16 : sk.y;
        const hw = T - 12;
        const hh = 16;
        if (aabbOverlap(player.x + 2, player.y + 3, player.w - 4, player.h - 4, hx, hy, hw, hh)) {
          events.died = true;
          return events;
        }
      }
    }

    // 10. Hazards: Patrolling saws / enemies
    if (world.patrollers) {
      for (const e of world.patrollers) {
        const cx = e.x + e.r;
        const cy = e.y + e.r;
        const px = Math.max(player.x + 2, Math.min(cx, player.x + player.w - 2));
        const py = Math.max(player.y + 3, Math.min(cy, player.y + player.h - 2));
        const dx = cx - px;
        const dy = cy - py;
        const hitR = e.r - 3;
        if (dx * dx + dy * dy < hitR * hitR) {
          events.died = true;
          return events;
        }
      }
    }

    // 11. Hearts (optional collectibles)
    if (world.hearts) {
      for (const h of world.hearts) {
        if (!h.collected && aabbOverlap(player.x - 2, player.y - 2, player.w + 4, player.h + 4, h.x + 6, h.y + 6, 20, 20)) {
          h.collected = true;
          events.collectedHeart = h;
        }
      }
    }

    // 12. Checkpoints
    if (world.checkpoints) {
      for (const cp of world.checkpoints) {
        if (!cp.active && aabbOverlap(player.x, player.y, player.w, player.h, cp.x + 4, cp.y - 8, 24, 40)) {
          cp.active = true;
          events.hitCheckpoint = cp;
        }
      }
    }

    // 13. Goal (partner waiting for a kiss!)
    if (world.goal) {
      const pcx = player.x + player.w * 0.5;
      const pcy = player.y + player.h * 0.5;
      const gcx = world.goal.x + T * 0.5;
      const gcy = world.goal.y + T - C.PLAYER_H * 0.5;
      const dx = pcx - gcx;
      const dy = pcy - gcy;
      if (Math.abs(dx) <= C.GOAL_TRIGGER_RADIUS && Math.abs(dy) <= 34) {
        events.reachedGoal = true;
      }
    }

    return events;
  }

  G.Physics = {
    createPlayer,
    aabbOverlap,
    isTileSolid,
    collidesSolidAt,
    stepPlayerPhysics,
  };
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

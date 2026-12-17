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
      airJumpsLeft: C.MAX_AIR_JUMPS,
      wallDir: 0, // -1 touching wall on left, +1 on right, 0 none
      wallCoyoteTimer: 0,
      wallStickTimer: 0,
      lastWallDir: 0,
      wallJumpLockTimer: 0,
      wallJumpAnimTimer: 0,
      isWallSliding: false,
      dashAvailable: true,
      dashTimer: 0,
      dashCooldown: 0,
      dashDir: 1,
      afterimages: [],
      _afterimageClock: 0,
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

  function detectWallContact(world, player, margin) {
    const T = G.CONSTANTS.TILE;
    const pad = typeof margin === 'number' ? margin : 1.5;
    const minR = Math.floor((player.y + 5) / T);
    const maxR = Math.floor((player.y + player.h - 5) / T);

    // Check outside right edge
    const rightCol = Math.floor((player.x + player.w + pad) / T);
    if (rightCol < world.cols) {
      for (let r = minR; r <= maxR; r++) {
        if (isTileSolid(world, rightCol, r)) return 1;
      }
    }
    // Check outside left edge
    const leftCol = Math.floor((player.x - pad) / T);
    if (leftCol >= 0) {
      for (let r = minR; r <= maxR; r++) {
        if (isTileSolid(world, leftCol, r)) return -1;
      }
    }
    return 0;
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
   * Advances player movement (run, double jump, wall slide/jump, dash),
   * axis-separated tile & platform collisions, and returns events produced.
   */
  function stepPlayerPhysics(player, world, input, dt) {
    const C = G.CONSTANTS;
    const T = C.TILE;
    const events = {
      jumped: false,
      doubleJumped: false,
      wallJumped: false,
      dashed: false,
      wallSliding: false,
      landed: false,
      springBounced: false,
      died: false,
      reachedGoal: false,
      collectedHeart: null,
      hitCheckpoint: null,
    };

    player.wasOnGround = player.onGround;

    // Fade existing afterimages
    for (let i = player.afterimages.length - 1; i >= 0; i--) {
      player.afterimages[i].alpha -= dt * 4.2;
      if (player.afterimages[i].alpha <= 0) {
        player.afterimages.splice(i, 1);
      }
    }

    // Start speedrun timer upon first intentional movement/jump/dash input
    if (!player.hasMoved && (input.moveX !== 0 || input.jumpPressed || input.dashPressed)) {
      player.hasMoved = true;
    }

    // Tick cooldowns
    if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    if (player.wallJumpLockTimer > 0) player.wallJumpLockTimer = Math.max(0, player.wallJumpLockTimer - dt);
    if (player.wallJumpAnimTimer > 0) player.wallJumpAnimTimer = Math.max(0, player.wallJumpAnimTimer - dt);
    if (player.wallStickTimer > 0) player.wallStickTimer = Math.max(0, player.wallStickTimer - dt);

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

    // 2. Trigger Air / Ground Dash
    if (input.dashPressed && player.dashAvailable && player.dashCooldown <= 0 && player.dashTimer <= 0) {
      const dir = input.moveX !== 0 ? input.moveX : player.facing;
      player.facing = dir;
      player.dashDir = dir;
      player.dashTimer = C.DASH_DURATION;
      player.dashCooldown = C.DASH_COOLDOWN;
      player.dashAvailable = false;
      player.vx = dir * C.DASH_SPEED;
      player.vy = 0;
      player.launchedBySpring = false;
      player.isWallSliding = false;
      player.wallJumpAnimTimer = 0;
      player.squashX = 1.32;
      player.squashY = 0.76;
      player._afterimageClock = 0;
      player.afterimages.push({
        x: player.x + player.w * 0.5,
        y: player.y + player.h,
        facing: player.facing,
        frame: 4,
        alpha: 0.75,
      });
      events.dashed = true;
    }

    // 3. Coyote time, wall coyote time & jump buffer timers
    if (player.onGround) {
      player.coyoteTimer = C.COYOTE_TIME;
      player.airJumpsLeft = C.MAX_AIR_JUMPS;
      if (player.dashTimer <= 0) {
        player.dashAvailable = true;
      }
      player.wallCoyoteTimer = 0;
      player.wallStickTimer = 0;
      player.wallJumpAnimTimer = 0;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
      const nearWall = detectWallContact(world, player, C.WALL_JUMP_GRACE_PX);
      if (player.wallDir !== 0 || nearWall !== 0) {
        player.wallCoyoteTimer = C.WALL_COYOTE_TIME;
        player.lastWallDir = player.wallDir !== 0 ? player.wallDir : nearWall;
      } else {
        player.wallCoyoteTimer = Math.max(0, player.wallCoyoteTimer - dt);
      }
    }

    if (input.jumpPressed) {
      player.jumpBufferTimer = C.JUMP_BUFFER_TIME;
    } else {
      player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
    }

    // 4. Horizontal acceleration (skipped during dash or brief wall-jump push lock)
    if (player.dashTimer > 0) {
      player.dashTimer = Math.max(0, player.dashTimer - dt);
      player.vx = player.dashDir * C.DASH_SPEED;
      player.vy = 0;
      player._afterimageClock += dt;
      if (player._afterimageClock >= 0.028) {
        player._afterimageClock = 0;
        player.afterimages.push({
          x: player.x + player.w * 0.5,
          y: player.y + player.h,
          facing: player.facing,
          frame: 4,
          alpha: 0.68,
        });
      }
      if (player.dashTimer <= 0) {
        // Carry crisp momentum out of dash
        player.vx = player.dashDir * C.MAX_RUN_SPEED * 1.05;
      }
    } else if (player.wallJumpLockTimer <= 0) {
      // Brief wall-stick grace: when clinging to a wall and rolling thumb away to wall-jump,
      // hold horizontal position briefly so the player doesn't detach before tapping Jump.
      const tryingToPullOffWall =
        !player.onGround &&
        player.wallDir !== 0 &&
        input.moveX === -player.wallDir &&
        player.wallStickTimer > 0;

      if (tryingToPullOffWall) {
        player.vx = 0;
      } else {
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
      }
    }

    // 5. Execute Jump: Ground/Coyote -> Wall Jump -> Double Jump (in strict priority order)
    if (player.jumpBufferTimer > 0) {
      if (player.coyoteTimer > 0) {
        // Primary ground/coyote jump
        player.dashTimer = 0;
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
      } else if (player.wallCoyoteTimer > 0 && player.lastWallDir !== 0) {
        // Parkour Wall Jump: kick away from wall and refresh air jump + dash!
        const kickDir = -player.lastWallDir;
        player.dashTimer = 0;
        player.vx = kickDir * C.WALL_JUMP_VX;
        player.vy = C.WALL_JUMP_VY;
        player.facing = kickDir;
        player.wallCoyoteTimer = 0;
        player.wallStickTimer = 0;
        player.wallDir = 0;
        player.wallJumpLockTimer = C.WALL_JUMP_LOCK_TIME;
        player.wallJumpAnimTimer = 0.14;
        player.jumpBufferTimer = 0;
        player.airJumpsLeft = C.MAX_AIR_JUMPS;
        player.dashAvailable = true;
        player.isJumping = true;
        player.isWallSliding = false;
        player.launchedBySpring = false;
        player.squashX = 0.78;
        player.squashY = 1.25;
        player.afterimages.push({
          x: player.x + player.w * 0.5,
          y: player.y + player.h,
          facing: player.lastWallDir,
          frame: 6,
          alpha: 0.55,
        });
        events.wallJumped = true;
      } else if (input.jumpPressed && player.airJumpsLeft > 0) {
        // Mid-air Double Jump! (requires fresh press so jumpBuffer doesn't accidentally eat air jump)
        player.dashTimer = 0;
        player.vy = C.DOUBLE_JUMP_VEL;
        player.airJumpsLeft--;
        player.jumpBufferTimer = 0;
        player.isJumping = true;
        player.launchedBySpring = false;
        player.squashX = 0.8;
        player.squashY = 1.24;
        player.afterimages.push({
          x: player.x + player.w * 0.5,
          y: player.y + player.h,
          facing: player.facing,
          frame: 7,
          alpha: 0.55,
        });
        events.doubleJumped = true;
      }
    }

    // Variable jump height: release jump early to cut upward momentum (never cut spring or dash!)
    if (input.jumpReleased && player.vy < -60 && !player.launchedBySpring && player.dashTimer <= 0) {
      player.vy *= C.JUMP_CUT_MULT;
    }

    // 6. Gravity (disabled during dash; capped while wall-sliding)
    player.isWallSliding = false;
    if (player.dashTimer <= 0) {
      let grav = player.vy < 0 ? C.GRAVITY_RISE : C.GRAVITY_FALL;
      if (Math.abs(player.vy) < C.APEX_VEL_THRESHOLD && input.jumpHeld && !player.onGround) {
        grav *= C.APEX_GRAVITY_MULT;
      }
      player.vy = Math.min(C.MAX_FALL_SPEED, player.vy + grav * dt);
      if (player.vy >= 0) {
        player.launchedBySpring = false;
      }
    }

    // 7. Axis-separated movement: X first
    player.x += player.vx * dt;
    if (player.vx > 0) {
      const rightCol = Math.floor((player.x + player.w - 0.001) / T);
      const minR = Math.floor((player.y + 0.01) / T);
      const maxR = Math.floor((player.y + player.h - 0.01) / T);
      for (let r = minR; r <= maxR; r++) {
        if (isTileSolid(world, rightCol, r)) {
          player.x = rightCol * T - player.w;
          player.vx = 0;
          player.dashTimer = 0;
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
          player.dashTimer = 0;
          break;
        }
      }
    }

    // 8. Axis-separated movement: Y second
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
    } else if (player.dashTimer > 0 && player.wasOnGround) {
      // Preserve grounded state while dashing along a flat surface
      const probeRow = Math.floor((player.y + player.h + 1) / T);
      const minC = Math.floor((player.x + 0.01) / T);
      const maxC = Math.floor((player.x + player.w - 0.01) / T);
      for (let c = minC; c <= maxC; c++) {
        if (
          isTileSolid(world, c, probeRow) ||
          (isTileOneWay(world, c, probeRow) && Math.abs(player.y + player.h - probeRow * T) <= 2.5)
        ) {
          player.onGround = true;
          break;
        }
      }
      if (!player.onGround && world.movingPlatforms) {
        for (const mp of world.movingPlatforms) {
          if (
            player.x + player.w > mp.x + 1 &&
            player.x < mp.x + mp.w - 1 &&
            Math.abs(player.y + player.h - mp.y) <= 3
          ) {
            player.onGround = true;
            player.ridingPlatform = mp;
            break;
          }
        }
      }
    }

    // 9. Wall contact & Wall Slide clamping (only when airborne)
    if (!player.onGround) {
      player.wallDir = detectWallContact(world, player, 1.5);
      const pressingToward = input.moveX !== 0 && input.moveX === player.wallDir;
      const pressingAway = input.moveX !== 0 && input.moveX === -player.wallDir;
      if (player.wallDir !== 0 && pressingToward) {
        player.wallStickTimer = C.WALL_STICK_TIME;
      }
      if (player.wallDir !== 0 && player.vy > 0 && player.dashTimer <= 0 && (!pressingAway || player.wallStickTimer > 0)) {
        // Grip immediately when pressing toward the wall, or gently once falling past 24px/s
        if (pressingToward || player.vy >= 24) {
          player.vy = Math.min(player.vy, C.WALL_SLIDE_MAX_FALL);
          player.isWallSliding = true;
          player.wallJumpAnimTimer = 0;
          events.wallSliding = true;
        }
      }
    } else {
      player.wallDir = 0;
      player.wallStickTimer = 0;
    }

    if (player.onGround && !player.wasOnGround) {
      player.isJumping = false;
      player.launchedBySpring = false;
      player.airJumpsLeft = C.MAX_AIR_JUMPS;
      player.dashAvailable = true;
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

    // 10. Fall out of world check
    if (player.y > world.rows * T + 48) {
      events.died = true;
      return events;
    }

    // 11. Springs (bounce pad - single trigger with cooldown & refreshes double jump + dash!)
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
          const padTopY = sp.y + 14 - player.h;
          if (!collidesSolidAt(world, player.x, padTopY, player.w, player.h)) {
            player.y = padTopY;
          }
          player.dashTimer = 0;
          player.vy = C.SPRING_VEL;
          player.onGround = false;
          player.ridingPlatform = null;
          player.coyoteTimer = 0;
          player.jumpBufferTimer = 0;
          player.airJumpsLeft = C.MAX_AIR_JUMPS;
          player.dashAvailable = true;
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

    // 12. Hazards: Spikes (forgiving inner hitbox)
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

    // 13. Hazards: Patrolling saws / drones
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

    // 14. Hearts (optional collectibles)
    if (world.hearts) {
      for (const h of world.hearts) {
        if (!h.collected && aabbOverlap(player.x - 2, player.y - 2, player.w + 4, player.h + 4, h.x + 6, h.y + 6, 20, 20)) {
          h.collected = true;
          events.collectedHeart = h;
        }
      }
    }

    // 15. Checkpoints
    if (world.checkpoints) {
      for (const cp of world.checkpoints) {
        if (!cp.active && aabbOverlap(player.x, player.y, player.w, player.h, cp.x + 4, cp.y - 8, 24, 40)) {
          cp.active = true;
          events.hitCheckpoint = cp;
        }
      }
    }

    // 16. Goal (partner waiting for a kiss!)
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

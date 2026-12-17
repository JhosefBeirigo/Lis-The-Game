(function (G) {
  'use strict';

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    const whole = Math.floor(rem);
    const ms = Math.floor((rem - whole) * 1000);
    const mStr = mins > 0 ? `${String(mins).padStart(2, '0')}:` : '';
    return `${mStr}${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }

  class GameRenderer {
    constructor(canvas, spriteManager, tilesetRenderer) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.ctx.imageSmoothingEnabled = false;
      this.sprites = spriteManager;
      this.tileset = tilesetRenderer;
      this.camX = 0;
      this.camY = 0;

      // Deterministic star positions for starry themes
      this.stars = [];
      let seed = 1337;
      for (let i = 0; i < 42; i++) {
        seed = (seed * 16807) % 2147483647;
        const x = seed % G.CONSTANTS.VIEW_W;
        seed = (seed * 16807) % 2147483647;
        const y = seed % 190;
        this.stars.push({ x, y, phase: i * 0.9, size: i % 5 === 0 ? 2 : 1 });
      }
    }

    snapCamera(player, world) {
      const C = G.CONSTANTS;
      const targetX = player.x + player.w * 0.5 - C.VIEW_W * 0.42;
      const targetY = player.y + player.h * 0.5 - C.VIEW_H * 0.58;
      this.camX = Math.max(0, Math.min(Math.max(0, world.width - C.VIEW_W), targetX));
      this.camY = Math.max(0, Math.min(Math.max(0, world.height - C.VIEW_H), targetY));
    }

    updateCamera(player, world, dt) {
      const C = G.CONSTANTS;
      const lookAhead = player.facing * 44;
      const targetX = player.x + player.w * 0.5 + lookAhead - C.VIEW_W * 0.46;
      const targetY = player.y + player.h * 0.5 - C.VIEW_H * 0.58;
      const maxCamX = Math.max(0, world.width - C.VIEW_W);
      const maxCamY = Math.max(0, world.height - C.VIEW_H);
      const clampedX = Math.max(0, Math.min(maxCamX, targetX));
      const clampedY = Math.max(0, Math.min(maxCamY, targetY));

      const smooth = 1 - Math.exp(-9.5 * dt);
      this.camX += (clampedX - this.camX) * smooth;
      this.camY += (clampedY - this.camY) * smooth;
    }

    render(gameState) {
      const ctx = this.ctx;
      const C = G.CONSTANTS;
      const { world, player, selectedChar, partnerChar, state, timer, kissTimer, bestTime } = gameState;
      const theme = world.levelDef.theme;

      ctx.imageSmoothingEnabled = false;
      this._drawBackground(ctx, theme, world.time);

      // Camera shake offset
      let shakeX = 0;
      let shakeY = 0;
      if (world.shakeTime > 0) {
        shakeX = Math.round((Math.random() * 2 - 1) * world.shakeMag);
        shakeY = Math.round((Math.random() * 2 - 1) * world.shakeMag);
      }

      const cx = Math.round(this.camX) + shakeX;
      const cy = Math.round(this.camY) + shakeY;

      ctx.save();
      ctx.translate(-cx, -cy);

      this._drawTilemap(ctx, world, theme, cx, cy);
      this._drawEntities(ctx, world, player, partnerChar, state, kissTimer);
      this._drawPlayer(ctx, player, selectedChar, state, kissTimer);
      this._drawParticles(ctx, world);

      if (state === C.STATE.KISS_CUTSCENE || state === C.STATE.LEVEL_COMPLETE) {
        this._drawKissOverlayInWorld(ctx, world, player, kissTimer);
      }

      ctx.restore();

      // Speedrun HUD
      this._drawHUD(ctx, gameState, timer, bestTime);
    }

    _drawBackground(ctx, theme, time) {
      const W = G.CONSTANTS.VIEW_W;
      const H = G.CONSTANTS.VIEW_H;

      // Retro banded sky gradient
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, theme.skyTop);
      grad.addColorStop(0.58, theme.skyMid);
      grad.addColorStop(1, theme.skyBot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Stars if night/twilight theme
      if (theme.stars) {
        for (const st of this.stars) {
          const twinkle = 0.45 + 0.55 * Math.sin(time * 2.5 + st.phase);
          ctx.fillStyle = `rgba(255, 250, 235, ${twinkle.toFixed(2)})`;
          const sx = ((st.x - this.camX * 0.05) % W + W) % W;
          ctx.fillRect(Math.round(sx), st.y, st.size, st.size);
        }
      }

      // Sun / Moon disc
      const orbX = Math.round(W * 0.78 - this.camX * 0.03);
      ctx.fillStyle = theme.sunColor;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(orbX, 76, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(orbX, 76, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Drifting pixel clouds
      ctx.fillStyle = theme.cloudColor;
      for (let i = 0; i < 6; i++) {
        const span = W + 140;
        const rawX = i * 135 + time * (6 + (i % 3) * 3) - this.camX * 0.12;
        const x = Math.round(((rawX % span) + span) % span - 70);
        const y = 44 + (i % 3) * 34;
        ctx.fillRect(x, y, 52, 12);
        ctx.fillRect(x + 10, y - 6, 30, 8);
      }

      // Far parallax hills / skyline
      this._drawParallaxHills(ctx, theme.hillFar, 0.18, 255, 42, 130);
      this._drawParallaxHills(ctx, theme.hillNear, 0.34, 295, 32, 95);
    }

    _drawParallaxHills(ctx, color, factor, baseY, amp, step) {
      const W = G.CONSTANTS.VIEW_W;
      const H = G.CONSTANTS.VIEW_H;
      ctx.fillStyle = color;
      const offset = Math.floor(this.camX * factor);
      const startSeg = Math.floor(offset / step) - 1;
      const endSeg = startSeg + Math.ceil(W / step) + 3;
      for (let seg = startSeg; seg <= endSeg; seg++) {
        const sx = seg * step - offset;
        const h = Math.round(amp * (0.55 + 0.45 * Math.sin(seg * 1.7 + 0.4)));
        ctx.fillRect(sx, baseY - h, step + 1, H - (baseY - h));
        ctx.fillRect(sx + 10, baseY - h - 8, step - 20, 8);
      }
    }

    _drawTilemap(ctx, world, theme, camX, camY) {
      const C = G.CONSTANTS;
      const T = C.TILE;
      const tiles = this.tileset.getThemeTiles(theme);
      const minC = Math.max(0, Math.floor(camX / T) - 1);
      const maxC = Math.min(world.cols - 1, Math.ceil((camX + C.VIEW_W) / T) + 1);
      const minR = Math.max(0, Math.floor(camY / T) - 1);
      const maxR = Math.min(world.rows - 1, Math.ceil((camY + C.VIEW_H) / T) + 1);

      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          const ch = world.grid[r][c];
          const wx = c * T;
          const wy = r * T;

          if (ch === C.TILES.SOLID) {
            const aboveSolid = r > 0 && world.grid[r - 1][c] === C.TILES.SOLID;
            ctx.drawImage(aboveSolid ? tiles.fillTile : tiles.topTile, wx, wy);
          } else if (ch === C.TILES.ONE_WAY) {
            ctx.drawImage(tiles.oneWayTile, wx, wy);
          } else if (ch === C.TILES.CRUMBLE) {
            const cb = world.crumbleMap.get(`${c},${r}`);
            if (cb && cb.state !== 'broken') {
              const jitterX = cb.state === 'shaking' ? Math.round((Math.random() * 2 - 1) * 2) : 0;
              const jitterY = cb.state === 'shaking' ? Math.round((Math.random() * 2 - 1) * 1) : 0;
              ctx.drawImage(tiles.crumbleTile, wx + jitterX, wy + jitterY);
            } else if (cb && cb.state === 'broken') {
              // Faint ghost outline showing where it will respawn
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
              ctx.lineWidth = 1;
              ctx.strokeRect(wx + 2.5, wy + 2.5, T - 5, T - 5);
            }
          }
        }
      }
    }

    _drawEntities(ctx, world, player, partnerChar, state, kissTimer) {
      const C = G.CONSTANTS;
      const T = C.TILE;

      // Checkpoints
      for (const cp of world.checkpoints) {
        this.tileset.drawCheckpoint(ctx, cp, world.time);
      }

      // Moving platforms
      for (const mp of world.movingPlatforms) {
        this.tileset.drawMovingPlatform(ctx, mp);
      }

      // Springs
      for (const sp of world.springs) {
        this.tileset.drawSpring(ctx, sp.x, sp.y, sp.bounceAnim);
      }

      // Spikes
      for (const sk of world.spikes) {
        this.tileset.drawSpike(ctx, sk.x, sk.y, sk.dir);
      }

      // Patrolling saws
      for (const e of world.patrollers) {
        this.tileset.drawPatroller(ctx, e);
      }

      // Collectible hearts
      for (const h of world.hearts) {
        if (h.collected) continue;
        const bob = Math.sin(world.time * 4.2 + h.bobOffset) * 3.5;
        this.tileset.drawHeartPixel(ctx, h.x + T * 0.5, h.y + T * 0.5 + bob, 2, '#ff4d8d', '#ffd6e8');
      }

      // Goal Partner waiting for the kiss!
      if (world.goal) {
        const gx = world.goal.x + T * 0.5;
        const gy = world.goal.y + T;
        const dist = Math.hypot(player.x + player.w * 0.5 - gx, player.y + player.h - gy);
        const isKiss = state === C.STATE.KISS_CUTSCENE || state === C.STATE.LEVEL_COMPLETE;
        const excited = isKiss || dist < 110;

        // Ground shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(gx, gy - 1, 13, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        // Cheerful hop when excited or celebrating
        const hop = isKiss
          ? Math.abs(Math.sin(kissTimer * 7.5)) * 10
          : excited
          ? Math.abs(Math.sin(world.time * 6)) * 5
          : 0;
        const frame = isKiss ? (Math.sin(kissTimer * 7.5) > 0.2 ? 6 : 0) : excited ? 6 : 0;

        // Floating heart beacon above partner so goal is unmistakable from afar
        if (!isKiss) {
          const beaconBob = Math.sin(world.time * 4.5) * 3;
          this.tileset.drawHeartPixel(ctx, gx, gy - 60 + beaconBob, 2, '#ff5c97', '#fff0f6');
        }

        // Partner faces left toward incoming player
        this.sprites.drawCharacter(ctx, partnerChar, frame, gx, gy - hop, -1, 1, 1);
      }
    }

    _drawPlayer(ctx, player, selectedChar, state, kissTimer) {
      const C = G.CONSTANTS;
      const footX = player.x + player.w * 0.5;
      const footY = player.y + player.h;

      if (state === C.STATE.DEAD) {
        // Brief flash on hit
        if (Math.floor(player.animTime * 30) % 2 === 0) return;
      }

      // Ground shadow beneath player when grounded
      if (player.onGround) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(footX, footY - 1, 12, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const isKiss = state === C.STATE.KISS_CUTSCENE || state === C.STATE.LEVEL_COMPLETE;
      const frame = isKiss
        ? Math.sin(kissTimer * 7.5 + 0.8) > 0.2
          ? 6
          : 0
        : this.sprites.getPlayerFrameIndex(player);
      const hop = isKiss ? Math.abs(Math.sin(kissTimer * 7.5 + 0.8)) * 9 : 0;

      this.sprites.drawCharacter(
        ctx,
        selectedChar,
        frame,
        footX,
        footY - hop,
        player.facing,
        player.squashX,
        player.squashY
      );
    }

    _drawKissOverlayInWorld(ctx, world, player, kissTimer) {
      if (!world.goal) return;
      const T = G.CONSTANTS.TILE;
      const midX = (player.x + player.w * 0.5 + world.goal.x + T * 0.5) * 0.5;
      const midY = world.goal.y + T - 58;
      const pulse = 1 + Math.sin(kissTimer * 10) * 0.12;
      const floatY = Math.min(18, kissTimer * 16);

      ctx.save();
      ctx.translate(Math.round(midX), Math.round(midY - floatY));
      ctx.scale(pulse, pulse);
      this.tileset.drawHeartPixel(ctx, 0, 0, 3, '#ff2e7a', '#ffe3ef');
      ctx.restore();

      // Cute floating pixel banner
      ctx.save();
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#240b24';
      ctx.fillText('MWAH! ♥', Math.round(midX) + 1, Math.round(midY - floatY - 14) + 1);
      ctx.fillStyle = '#ffe6f0';
      ctx.fillText('MWAH! ♥', Math.round(midX), Math.round(midY - floatY - 14));
      ctx.restore();
    }

    _drawParticles(ctx, world) {
      for (const p of world.particles) {
        const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
        ctx.globalAlpha = alpha;
        if (p.kind === 'heart') {
          this.tileset.drawHeartPixel(ctx, p.x, p.y, 1.5, p.color, '#ffffff');
        } else {
          ctx.fillStyle = p.color;
          ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
        }
      }
      ctx.globalAlpha = 1;
    }

    _drawHUD(ctx, gameState, timer, bestTime) {
      const { world, levelIndex, totalLevels, muted } = gameState;
      const W = G.CONSTANTS.VIEW_W;

      // Top translucent strip
      ctx.fillStyle = 'rgba(14, 10, 28, 0.58)';
      ctx.fillRect(0, 0, W, 28);
      ctx.fillStyle = 'rgba(255, 112, 166, 0.35)';
      ctx.fillRect(0, 27, W, 1);

      // Left: Level number & name
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffd1e3';
      ctx.fillText(`FASE ${levelIndex + 1}/${totalLevels}`, 10, 13);
      ctx.font = '10px monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(world.levelDef.name, 10, 24);

      // Center: Speedrun timer
      ctx.textAlign = 'center';
      ctx.font = 'bold 16px monospace';
      const timerColor =
        gameState.state === G.CONSTANTS.STATE.KISS_CUTSCENE ||
        gameState.state === G.CONSTANTS.STATE.LEVEL_COMPLETE
          ? '#6ee7b7'
          : '#ffffff';
      ctx.fillStyle = '#12081f';
      ctx.fillText(formatTime(timer), W * 0.5 + 1, 19);
      ctx.fillStyle = timerColor;
      ctx.fillText(formatTime(timer), W * 0.5, 18);

      // Right: Hearts collected (well clear of right-aligned text) + Best Time + Controls
      const collected = world.hearts.filter((h) => h.collected).length;
      const totalHearts = world.hearts.length;
      const heartStartX = W - 216;
      for (let i = 0; i < totalHearts; i++) {
        this.tileset.drawHeartPixel(
          ctx,
          heartStartX + i * 16,
          14,
          1.4,
          i < collected ? '#ff4d8d' : '#4a3f5c',
          i < collected ? '#ffe0ec' : '#6b5e80'
        );
      }

      ctx.textAlign = 'right';
      ctx.font = '10px monospace';
      ctx.fillStyle = '#fcd34d';
      const pbText = bestTime != null ? `PB ${formatTime(bestTime)}` : `OURO ${formatTime(world.levelDef.medals.gold)}`;
      ctx.fillText(pbText, W - 10, 12);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`[R] Reset  [M] ${muted ? 'Off' : 'On'}`, W - 10, 23);
    }
  }

  G.formatTime = formatTime;
  G.GameRenderer = GameRenderer;
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

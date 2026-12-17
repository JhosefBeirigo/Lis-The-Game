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
      for (let i = 0; i < 48; i++) {
        seed = (seed * 16807) % 2147483647;
        const x = seed % G.CONSTANTS.VIEW_W;
        seed = (seed * 16807) % 2147483647;
        const y = seed % 200;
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
      const lookAhead = player.facing * 46;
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
      const { world, player, selectedChar, partnerChar, lisSkin, state, timer, kissTimer, bestTime } = gameState;
      const theme = world.levelDef.theme;

      ctx.imageSmoothingEnabled = false;
      this._drawBackground(ctx, theme, world.time);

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
      this._drawTutorialSigns(ctx, world);
      this._drawEntities(ctx, world, player, partnerChar, selectedChar, lisSkin, state, kissTimer);
      this._drawPlayer(ctx, player, selectedChar, lisSkin, state, kissTimer);
      this._drawParticles(ctx, world);

      if (state === C.STATE.KISS_CUTSCENE || state === C.STATE.LEVEL_COMPLETE) {
        this._drawKissOverlayInWorld(ctx, world, player, selectedChar, kissTimer);
      }

      ctx.restore();

      this._drawHUD(ctx, gameState, timer, bestTime);
    }

    _drawBackground(ctx, theme, time) {
      const W = G.CONSTANTS.VIEW_W;
      const H = G.CONSTANTS.VIEW_H;
      const biome = theme.biome || 'garden';

      // Sky gradient
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, theme.skyTop);
      grad.addColorStop(0.58, theme.skyMid);
      grad.addColorStop(1, theme.skyBot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Stars
      if (theme.stars) {
        for (const st of this.stars) {
          const twinkle = 0.4 + 0.6 * Math.sin(time * 2.6 + st.phase);
          ctx.fillStyle = `rgba(255, 248, 255, ${twinkle.toFixed(2)})`;
          const sx = ((st.x - this.camX * 0.05) % W + W) % W;
          ctx.fillRect(Math.round(sx), st.y, st.size, st.size);
        }
      }

      // Biome-specific sky phenomena
      if (biome === 'starlight') {
        // Shimmering purple & mint aurora ribbons
        for (let band = 0; band < 2; band++) {
          ctx.fillStyle = band === 0 ? 'rgba(192, 132, 252, 0.18)' : 'rgba(94, 234, 212, 0.14)';
          for (let x = 0; x < W; x += 8) {
            const wave = Math.sin(x * 0.018 + time * (1.2 + band * 0.4) + band * 2) * 18;
            ctx.fillRect(x, Math.round(58 + band * 24 + wave), 8, 26);
          }
        }
        // Occasional shooting star
        const cycle = (time * 0.45) % 4;
        if (cycle < 0.7) {
          const sx = Math.round(520 - cycle * 420);
          const sy = Math.round(32 + cycle * 95);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(sx, sy, 3, 2);
          ctx.fillStyle = 'rgba(216, 180, 254, 0.65)';
          ctx.fillRect(sx + 3, sy - 1, 14, 2);
        }
      } else if (biome === 'park') {
        // Soft pastel rainbow arc in the park sky
        const rx = Math.round(W * 0.35 - this.camX * 0.03);
        const colors = ['rgba(255,107,157,0.16)', 'rgba(255,209,102,0.16)', 'rgba(168,85,247,0.18)'];
        colors.forEach((col, idx) => {
          ctx.strokeStyle = col;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(rx, 260, 160 - idx * 8, Math.PI, Math.PI * 2);
          ctx.stroke();
        });
      }

      // Sun / Moon disc
      const orbX = Math.round(W * 0.8 - this.camX * 0.03);
      ctx.fillStyle = theme.sunColor;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(orbX, 74, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.arc(orbX, 74, 18, 0, Math.PI * 2);
      ctx.fill();
      if (biome === 'starlight' || biome === 'castle') {
        // Crescent cut for moon
        ctx.fillStyle = theme.skyTop;
        ctx.beginPath();
        ctx.arc(orbX + 7, 70, 15, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Drifting pixel clouds
      ctx.fillStyle = theme.cloudColor;
      for (let i = 0; i < 6; i++) {
        const span = W + 140;
        const rawX = i * 135 + time * (6 + (i % 3) * 3) - this.camX * 0.12;
        const x = Math.round(((rawX % span) + span) % span - 70);
        const y = 42 + (i % 3) * 32;
        ctx.fillRect(x, y, 52, 12);
        ctx.fillRect(x + 10, y - 6, 30, 8);
      }

      // Distinct Parallax Scenery per Biome!
      if (biome === 'rooftops_sunset' || biome === 'rooftops_night') {
        this._drawCitySkyline(ctx, theme.hillFar, 0.16, 268, 72, 62, theme.windowGlow || '#ffe082', false);
        this._drawCitySkyline(ctx, theme.hillNear, 0.34, 308, 92, 54, theme.windowGlow || '#c084fc', true);
      } else if (biome === 'castle') {
        this._drawCastleSilhouette(ctx, theme.hillFar, 0.16, 264, 78, 110, '#c084fc');
        this._drawCastleSilhouette(ctx, theme.hillNear, 0.34, 300, 62, 88, '#a855f7');
      } else if (biome === 'starlight') {
        this._drawStarTowers(ctx, theme.hillFar, 0.16, 270, 80, 96);
        this._drawStarTowers(ctx, theme.hillNear, 0.34, 308, 66, 76);
      } else {
        // Garden & Park: hills + pixel trees + drifting petals
        this._drawParallaxHills(ctx, theme.hillFar, 0.18, 258, 42, 130);
        this._drawParallaxHills(ctx, theme.hillNear, 0.34, 296, 30, 96);
        this._drawParallaxTrees(ctx, biome === 'garden' ? '#241840' : '#1f4d57', 0.42, 296, 84);
        ctx.fillStyle = biome === 'garden' ? 'rgba(244, 162, 219, 0.7)' : 'rgba(255, 255, 255, 0.55)';
        for (let i = 0; i < 12; i++) {
          const px = ((i * 71 + time * 18 - this.camX * 0.25) % W + W) % W;
          const py = ((i * 43 + time * 12 + Math.sin(time * 2 + i) * 14) % H + H) % H;
          ctx.fillRect(Math.round(px), Math.round(py), 3, 2);
        }
      }
    }

    _drawCitySkyline(ctx, color, factor, baseY, maxH, step, windowColor, withAntennas) {
      const W = G.CONSTANTS.VIEW_W;
      const H = G.CONSTANTS.VIEW_H;
      const offset = Math.floor(this.camX * factor);
      const startSeg = Math.floor(offset / step) - 1;
      const endSeg = startSeg + Math.ceil(W / step) + 3;

      for (let seg = startSeg; seg <= endSeg; seg++) {
        const sx = seg * step - offset;
        const hash = Math.abs(Math.sin(seg * 12.9898) * 43758.5453) % 1;
        const bh = Math.round(28 + hash * maxH);
        const bw = step - 6;
        const topY = baseY - bh;

        ctx.fillStyle = color;
        ctx.fillRect(sx, topY, bw, H - topY);

        // Rooftop antenna / water tower detail
        if (withAntennas && seg % 3 === 0) {
          ctx.fillRect(sx + Math.floor(bw * 0.5), topY - 14, 2, 14);
          ctx.fillStyle = '#ff4d8d';
          ctx.fillRect(sx + Math.floor(bw * 0.5) - 1, topY - 16, 4, 3);
        }

        // Lit pixel apartment windows
        ctx.fillStyle = windowColor;
        ctx.globalAlpha = withAntennas ? 0.52 : 0.28;
        for (let wy = topY + 8; wy < H - 20; wy += 12) {
          for (let wx = sx + 6; wx < sx + bw - 8; wx += 10) {
            if (((seg * 7 + wx + wy) % 5) !== 0) {
              ctx.fillRect(wx, wy, 4, 5);
            }
          }
        }
        ctx.globalAlpha = 1;
      }
    }

    _drawCastleSilhouette(ctx, color, factor, baseY, maxH, step, glowColor) {
      const W = G.CONSTANTS.VIEW_W;
      const H = G.CONSTANTS.VIEW_H;
      const offset = Math.floor(this.camX * factor);
      const startSeg = Math.floor(offset / step) - 1;
      const endSeg = startSeg + Math.ceil(W / step) + 3;

      for (let seg = startSeg; seg <= endSeg; seg++) {
        const sx = seg * step - offset;
        const hash = Math.abs(Math.sin(seg * 7.31) * 9137.1) % 1;
        const h = Math.round(30 + hash * maxH);
        const topY = baseY - h;

        ctx.fillStyle = color;
        ctx.fillRect(sx, topY, step - 12, H - topY);
        // Battlements / crenellations
        for (let bx = sx; bx < sx + step - 16; bx += 14) {
          ctx.fillRect(bx, topY - 8, 8, 8);
        }
        // Tall gothic spire on alternating towers
        if (seg % 2 === 0) {
          ctx.beginPath();
          ctx.moveTo(sx + 10, topY - 8);
          ctx.lineTo(sx + 26, topY - 38);
          ctx.lineTo(sx + 42, topY - 8);
          ctx.closePath();
          ctx.fill();
        }
        // Glowing arched castle window
        ctx.fillStyle = glowColor;
        ctx.globalAlpha = 0.48;
        ctx.fillRect(sx + 22, topY + 14, 8, 16);
        ctx.globalAlpha = 1;
      }
    }

    _drawStarTowers(ctx, color, factor, baseY, maxH, step) {
      const W = G.CONSTANTS.VIEW_W;
      const H = G.CONSTANTS.VIEW_H;
      const offset = Math.floor(this.camX * factor);
      const startSeg = Math.floor(offset / step) - 1;
      const endSeg = startSeg + Math.ceil(W / step) + 3;

      for (let seg = startSeg; seg <= endSeg; seg++) {
        const sx = seg * step - offset;
        const hash = Math.abs(Math.sin(seg * 5.77) * 5113.3) % 1;
        const h = Math.round(26 + hash * maxH);
        const topY = baseY - h;

        ctx.fillStyle = color;
        ctx.fillRect(sx + 8, topY, step - 24, H - topY);
        // Observatory dome
        ctx.beginPath();
        ctx.arc(sx + (step - 8) * 0.5, topY, (step - 24) * 0.5, Math.PI, Math.PI * 2);
        ctx.fill();
        // Glowing crystal window
        ctx.fillStyle = '#e9d5ff';
        ctx.globalAlpha = 0.45;
        ctx.fillRect(sx + Math.floor(step * 0.42), topY + 10, 6, 12);
        ctx.globalAlpha = 1;
      }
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

    _drawParallaxTrees(ctx, color, factor, baseY, step) {
      const W = G.CONSTANTS.VIEW_W;
      const offset = Math.floor(this.camX * factor);
      const startSeg = Math.floor(offset / step) - 1;
      const endSeg = startSeg + Math.ceil(W / step) + 3;
      ctx.fillStyle = color;
      for (let seg = startSeg; seg <= endSeg; seg++) {
        const sx = seg * step - offset;
        const th = 22 + (Math.abs(seg * 13) % 16);
        ctx.fillRect(sx + 14, baseY - th, 6, th + 20);
        ctx.fillRect(sx + 4, baseY - th - 14, 26, 16);
        ctx.fillRect(sx + 8, baseY - th - 22, 18, 10);
      }
    }

    _drawTutorialSigns(ctx, world) {
      if (!world.signs || !world.signs.length) return;
      ctx.save();
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      for (const s of world.signs) {
        const tw = Math.max(70, ctx.measureText(s.text).width + 16);
        const bx = Math.round(s.x - tw * 0.5);
        const by = Math.round(s.y);
        // Signboard backing
        ctx.fillStyle = 'rgba(20, 12, 44, 0.85)';
        ctx.fillRect(bx, by, tw, 18);
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, 17);
        // Text
        ctx.fillStyle = '#f3e8ff';
        ctx.fillText(s.text, Math.round(s.x), by + 12);
      }
      ctx.restore();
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
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
              ctx.lineWidth = 1;
              ctx.strokeRect(wx + 2.5, wy + 2.5, T - 5, T - 5);
            }
          }
        }
      }
    }

    _drawEntities(ctx, world, player, partnerChar, selectedChar, lisSkin, state, kissTimer) {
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

      // Collectible hearts (vibrant purple for Lis / rich purple-violet palette!)
      const heartMain = selectedChar === 'lis' ? '#a855f7' : '#c084fc';
      const heartHi = '#f3e8ff';
      for (const h of world.hearts) {
        if (h.collected) continue;
        const bob = Math.sin(world.time * 4.2 + h.bobOffset) * 3.5;
        this.tileset.drawHeartPixel(ctx, h.x + T * 0.5, h.y + T * 0.5 + bob, 2, heartMain, heartHi);
      }

      // Goal Partner waiting for the kiss!
      if (world.goal) {
        let gx = world.goal.x + T * 0.5;
        const gy = world.goal.y + T;
        const dist = Math.hypot(player.x + player.w * 0.5 - gx, player.y + player.h - gy);
        const isKiss = state === C.STATE.KISS_CUTSCENE || state === C.STATE.LEVEL_COMPLETE;
        const excited = isKiss || dist < 110;

        // Animated Kiss Sequence for Partner:
        // Phase 1 (0..0.38s): step slightly toward player
        // Phase 2 (0.38..1.05s): lean in affectionately to kiss!
        // Phase 3 (1.05s+): joyful celebration hop!
        let leanRad = 0;
        let hop = 0;
        let frame = excited ? 6 : 0;
        if (isKiss) {
          if (kissTimer < 0.38) {
            const p = kissTimer / 0.38;
            gx -= p * 5;
            frame = Math.floor(kissTimer * 10) % 2 === 0 ? 1 : 2;
          } else if (kissTimer < 1.05) {
            gx -= 5;
            const k = Math.sin(Math.min(1, (kissTimer - 0.38) / 0.22) * (Math.PI * 0.5));
            leanRad = -0.13 * k; // Lean left toward player!
            frame = 0;
          } else {
            gx -= 3;
            hop = Math.abs(Math.sin((kissTimer - 1.05) * 7.5)) * 9;
            frame = Math.sin((kissTimer - 1.05) * 7.5) > 0.15 ? 6 : 0;
          }
        } else if (excited) {
          hop = Math.abs(Math.sin(world.time * 6)) * 4;
        }

        // Ground shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(gx, gy - 1, 13, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        // Floating heart beacon above partner
        if (!isKiss) {
          const beaconBob = Math.sin(world.time * 4.5) * 3;
          this.tileset.drawHeartPixel(ctx, gx, gy - 60 + beaconBob, 2, '#a855f7', '#f3e8ff');
        }

        this.sprites.drawCharacter(ctx, partnerChar, frame, gx, gy - hop, -1, 1, 1, lisSkin, leanRad);

        // Cute rosy blush during kiss phase
        if (isKiss && kissTimer >= 0.38 && kissTimer < 1.15) {
          ctx.fillStyle = 'rgba(255, 105, 165, 0.72)';
          ctx.fillRect(Math.round(gx - 6), Math.round(gy - 36), 3, 2);
        }
      }
    }

    _drawPlayer(ctx, player, selectedChar, lisSkin, state, kissTimer) {
      const C = G.CONSTANTS;

      // Draw parkour/dash afterimage trail (dark/black for Jho, vibrant purple for Lis!)
      if (player.afterimages && player.afterimages.length) {
        for (const ghost of player.afterimages) {
          this.sprites.drawAfterimage(
            ctx,
            selectedChar,
            ghost.frame,
            ghost.x,
            ghost.y,
            ghost.facing,
            ghost.alpha,
            lisSkin
          );
        }
      }

      let footX = player.x + player.w * 0.5;
      const footY = player.y + player.h;

      if (state === C.STATE.DEAD) {
        if (Math.floor(player.animTime * 30) % 2 === 0) return;
      }

      const isKiss = state === C.STATE.KISS_CUTSCENE || state === C.STATE.LEVEL_COMPLETE;
      let leanRad = 0;
      let hop = 0;
      let frame = this.sprites.getPlayerFrameIndex(player);

      if (isKiss) {
        if (kissTimer < 0.38) {
          const p = kissTimer / 0.38;
          footX += p * 6;
          frame = Math.floor(kissTimer * 10) % 2 === 0 ? 1 : 2;
        } else if (kissTimer < 1.05) {
          footX += 6;
          const k = Math.sin(Math.min(1, (kissTimer - 0.38) / 0.22) * (Math.PI * 0.5));
          leanRad = 0.13 * k; // Lean right to kiss partner!
          frame = 0;
        } else {
          footX += 3;
          hop = Math.abs(Math.sin((kissTimer - 1.05) * 7.5 + 0.7)) * 9;
          frame = Math.sin((kissTimer - 1.05) * 7.5 + 0.7) > 0.15 ? 6 : 0;
        }
      }

      if (player.onGround) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(footX, footY - 1, 12, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      this.sprites.drawCharacter(
        ctx,
        selectedChar,
        frame,
        footX,
        footY - hop,
        player.facing,
        player.squashX,
        player.squashY,
        lisSkin,
        leanRad
      );

      // Cute rosy blush during kiss phase
      if (isKiss && kissTimer >= 0.38 && kissTimer < 1.15) {
        ctx.fillStyle = 'rgba(255, 105, 165, 0.72)';
        ctx.fillRect(Math.round(footX + 3), Math.round(footY - 36), 3, 2);
      }
    }

    _drawKissOverlayInWorld(ctx, world, player, selectedChar, kissTimer) {
      if (!world.goal) return;
      const T = G.CONSTANTS.TILE;
      const midX = (player.x + player.w * 0.5 + world.goal.x + T * 0.5) * 0.5;
      const baseLipY = world.goal.y + T - 38;

      // Glowing kiss spark right between their faces during the kiss moment!
      if (kissTimer >= 0.38 && kissTimer < 1.12) {
        const kissPulse = 1 + Math.sin((kissTimer - 0.38) * 18) * 0.18;
        ctx.save();
        ctx.translate(Math.round(midX), Math.round(baseLipY));
        ctx.scale(kissPulse, kissPulse);
        this.tileset.drawHeartPixel(ctx, 0, 0, 1.8, '#c084fc', '#ffffff');
        ctx.restore();
      }

      // Rising big celebration heart & "MWAH! ♥" banner
      const floatY = Math.min(22, Math.max(0, kissTimer - 0.32) * 20);
      const pulse = 1 + Math.sin(kissTimer * 10) * 0.12;
      const heartColor = selectedChar === 'lis' ? '#a855f7' : '#d946ef';

      if (kissTimer >= 0.32) {
        ctx.save();
        ctx.translate(Math.round(midX), Math.round(baseLipY - 22 - floatY));
        ctx.scale(pulse, pulse);
        this.tileset.drawHeartPixel(ctx, 0, 0, 3, heartColor, '#f3e8ff');
        ctx.restore();

        ctx.save();
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#1b0829';
        ctx.fillText('MWAH! ♥', Math.round(midX) + 1, Math.round(baseLipY - 36 - floatY) + 1);
        ctx.fillStyle = '#f3e8ff';
        ctx.fillText('MWAH! ♥', Math.round(midX), Math.round(baseLipY - 36 - floatY));
        ctx.restore();
      }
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
      const { world, player, selectedChar, muted } = gameState;
      const W = G.CONSTANTS.VIEW_W;
      const lv = world.levelDef;

      // Top translucent strip with purple-violet accent
      ctx.fillStyle = 'rgba(14, 9, 30, 0.66)';
      ctx.fillRect(0, 0, W, 28);
      ctx.fillStyle = 'rgba(168, 85, 247, 0.55)';
      ctx.fillRect(0, 27, W, 1);

      // Left: Level badge & name
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#e9d5ff';
      const label = lv.id === 0 ? 'FASE 0 • TUTORIAL' : `FASE ${lv.id}/5 • ${lv.difficulty || ''}`;
      ctx.fillText(label, 10, 12);
      ctx.font = '10px monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(lv.name, 10, 24);

      // Center: Speedrun timer + Dash ready pip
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

      // Dash ready indicator pill just left of timer
      const dashReady = player && player.dashAvailable;
      ctx.fillStyle = dashReady
        ? selectedChar === 'lis'
          ? '#a855f7'
          : '#334155'
        : 'rgba(100, 116, 139, 0.35)';
      ctx.fillRect(W * 0.5 - 78, 8, 12, 12);
      ctx.strokeStyle = dashReady ? '#e9d5ff' : '#475569';
      ctx.lineWidth = 1;
      ctx.strokeRect(W * 0.5 - 77.5, 8.5, 11, 11);
      ctx.fillStyle = dashReady ? '#ffffff' : '#64748b';
      ctx.font = 'bold 9px monospace';
      ctx.fillText('⚡', W * 0.5 - 72, 17);

      // Right: Purple Hearts collected + Best Time + Controls
      const collected = world.hearts.filter((h) => h.collected).length;
      const totalHearts = world.hearts.length;
      const heartStartX = W - 216;
      for (let i = 0; i < totalHearts; i++) {
        this.tileset.drawHeartPixel(
          ctx,
          heartStartX + i * 16,
          14,
          1.4,
          i < collected ? '#a855f7' : '#3b2b52',
          i < collected ? '#f3e8ff' : '#624f80'
        );
      }

      ctx.textAlign = 'right';
      ctx.font = '10px monospace';
      ctx.fillStyle = '#fcd34d';
      const pbText = bestTime != null ? `PB ${formatTime(bestTime)}` : `OURO ${formatTime(lv.medals.gold)}`;
      ctx.fillText(pbText, W - 10, 12);
      ctx.fillStyle = '#a78bfa';
      ctx.fillText(`[R] Reset  [M] ${muted ? 'Off' : 'On'}`, W - 10, 23);
    }
  }

  G.formatTime = formatTime;
  G.GameRenderer = GameRenderer;
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

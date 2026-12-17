(function (G) {
  'use strict';

  const LIS_SKIN_KEYS = {
    default: 'lis',
    glasses: 'lis_glasses',
    purple: 'lis_purple',
    gold: 'lis_gold',
  };

  const KISS_SKIN_INDEX = {
    default: 0,
    glasses: 1,
    purple: 2,
    gold: 3,
  };

  class SpriteManager {
    constructor() {
      this.sheets = {
        jho: null,
        lis: null,
        lis_glasses: null,
        lis_purple: null,
        lis_gold: null,
        kiss: null,
      };
      this.loaded = false;
      this._tintCanvas = null;
      this._tintCtx = null;
    }

    loadAll() {
      const loadImg = (src) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`Falha ao carregar sprite: ${src}`));
          img.src = src;
        });

      return Promise.all([
        loadImg('assets/jho.png'),
        loadImg('assets/lis.png'),
        loadImg('assets/lis_glasses.png'),
        loadImg('assets/lis_purple.png'),
        loadImg('assets/lis_gold.png'),
        loadImg('assets/kiss.png'),
      ]).then(([jho, lis, lisGlasses, lisPurple, lisGold, kiss]) => {
        this.sheets.jho = jho;
        this.sheets.lis = lis;
        this.sheets.lis_glasses = lisGlasses;
        this.sheets.lis_purple = lisPurple;
        this.sheets.lis_gold = lisGold;
        this.sheets.kiss = kiss;
        this.loaded = true;
        return this.sheets;
      });
    }

    resolveSheetKey(charId, lisSkin) {
      if (charId === 'lis') {
        return LIS_SKIN_KEYS[lisSkin] || 'lis';
      }
      return 'jho';
    }

    resolveKissIndex(lisSkin) {
      return KISS_SKIN_INDEX[lisSkin] ?? 0;
    }

    /**
     * Draws the high-resolution hugging & kissing couple sprite (128x128 cell)
     * scaled cleanly to world proportions (~58px tall), so zooming in 2.3x stays crisp.
     */
    drawKissCouple(ctx, footX, footY, lisSkin, scaleX, scaleY) {
      const sheet = this.sheets.kiss;
      if (!sheet) return false;
      const cell = 128;
      const idx = this.resolveKissIndex(lisSkin);
      const sx = idx * cell;
      const drawSize = 62;

      ctx.save();
      ctx.translate(footX, footY);
      ctx.scale(scaleX || 1, scaleY || 1);
      ctx.drawImage(sheet, sx, 0, cell, cell, -drawSize * 0.5, -drawSize + 1, drawSize, drawSize);
      ctx.restore();
      return true;
    }

    /**
     * 8-frame sprite sheet contract (512x64, 8 cells of 64x64):
     *   0: idle
     *   1: walk_1
     *   2: walk_2
     *   3: run
     *   4: dash
     *   5: wall_cling (wall slide / climbing)
     *   6: wall_kick (wall jump push-off)
     *   7: jump / celebrate
     */
    getPlayerFrameIndex(player) {
      if (player.dashTimer > 0) {
        return 4; // Dash pose
      }
      if (!player.onGround) {
        if (player.isWallSliding) {
          return 5; // Wall cling / wall slide pose
        }
        if (player.wallJumpAnimTimer > 0) {
          return 6; // Wall kick push-off pose
        }
        return 7; // Jump pose
      }
      const speed = Math.abs(player.vx);
      if (speed >= 135) {
        return Math.floor(player.animTime * 11) % 2 === 0 ? 3 : 2;
      }
      if (speed >= 14) {
        const walkSeq = [1, 0, 2, 0];
        return walkSeq[Math.floor(player.animTime * 9) % walkSeq.length];
      }
      return 0; // Idle
    }

    getPlayerRenderFacing(player) {
      if (!player.onGround && player.isWallSliding && player.wallDir !== 0) {
        return player.wallDir; // Face into the wall so hand grabs and feet brace against it
      }
      if (!player.onGround && player.wallJumpAnimTimer > 0 && player.lastWallDir !== 0) {
        return player.lastWallDir; // Kicking foot pushes directly off the wall
      }
      return player.facing;
    }

    drawCharacter(ctx, charId, frameIndex, footX, footY, facing, squashX, squashY, lisSkin, rotateRad) {
      const key = this.resolveSheetKey(charId, lisSkin);
      const sheet = this.sheets[key] || this.sheets[charId];
      const cell = G.CONSTANTS.SPRITE_CELL;
      if (!sheet) {
        ctx.fillStyle = charId === 'lis' ? '#a855f7' : '#18151f';
        ctx.fillRect(Math.round(footX - 10), Math.round(footY - 40), 20, 40);
        return;
      }

      const sx = Math.max(0, Math.min(7, frameIndex)) * cell;
      const fx = Math.round(footX);
      const fy = Math.round(footY);
      const scaleX = (facing < 0 ? -1 : 1) * (squashX || 1);
      const scaleY = squashY || 1;

      ctx.save();
      ctx.translate(fx, fy);
      if (rotateRad) {
        ctx.rotate(rotateRad);
      }
      ctx.scale(scaleX, scaleY);
      ctx.drawImage(sheet, sx, 0, cell, cell, -cell * 0.5, -cell + 1, cell, cell);
      ctx.restore();
    }

    /**
     * Draws a crisp color-tinted silhouette afterimage for Dash / Parkour trails:
     * - Jho: dark/black shadow trail (#120f1a)
     * - Lis: vibrant purple magic trail (#a855f7)
     */
    drawAfterimage(ctx, charId, frameIndex, footX, footY, facing, alpha, lisSkin) {
      const key = this.resolveSheetKey(charId, lisSkin);
      const sheet = this.sheets[key] || this.sheets[charId];
      const cell = G.CONSTANTS.SPRITE_CELL;
      if (!sheet || alpha <= 0.02) return;

      if (!this._tintCanvas && typeof document !== 'undefined') {
        this._tintCanvas = document.createElement('canvas');
        this._tintCanvas.width = cell;
        this._tintCanvas.height = cell;
        this._tintCtx = this._tintCanvas.getContext('2d');
      }
      if (!this._tintCtx) return;

      const sx = Math.max(0, Math.min(7, frameIndex)) * cell;
      const tctx = this._tintCtx;
      tctx.clearRect(0, 0, cell, cell);
      tctx.globalCompositeOperation = 'source-over';
      tctx.drawImage(sheet, sx, 0, cell, cell, 0, 0, cell, cell);
      tctx.globalCompositeOperation = 'source-in';
      tctx.fillStyle = charId === 'lis' ? '#a855f7' : '#120f1a';
      tctx.fillRect(0, 0, cell, cell);
      tctx.globalCompositeOperation = 'source-over';

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(0.75, alpha));
      ctx.translate(Math.round(footX), Math.round(footY));
      ctx.scale(facing < 0 ? -1 : 1, 1);
      ctx.drawImage(this._tintCanvas, -cell * 0.5, -cell + 1);
      ctx.restore();
    }
  }

  G.SpriteManager = SpriteManager;
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

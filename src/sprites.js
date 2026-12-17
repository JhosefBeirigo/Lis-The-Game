(function (G) {
  'use strict';

  const LIS_SKIN_KEYS = {
    default: 'lis',
    purple: 'lis_purple',
    gold: 'lis_gold',
  };

  class SpriteManager {
    constructor() {
      this.sheets = {
        jho: null,
        lis: null,
        lis_purple: null,
        lis_gold: null,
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
        loadImg('assets/lis_purple.png'),
        loadImg('assets/lis_gold.png'),
      ]).then(([jho, lis, lisPurple, lisGold]) => {
        this.sheets.jho = jho;
        this.sheets.lis = lis;
        this.sheets.lis_purple = lisPurple;
        this.sheets.lis_gold = lisGold;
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

    getPlayerFrameIndex(player) {
      if (!player.onGround) {
        return 6; // Jump pose
      }
      const speed = Math.abs(player.vx);
      if (speed >= 135) {
        return Math.floor(player.animTime * 11) % 2 === 0 ? 4 : 5;
      }
      if (speed >= 14) {
        const walkSeq = [1, 2, 3, 2];
        return walkSeq[Math.floor(player.animTime * 9) % walkSeq.length];
      }
      return 0; // Idle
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

      const sx = Math.max(0, Math.min(6, frameIndex)) * cell;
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

      const sx = Math.max(0, Math.min(6, frameIndex)) * cell;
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

(function (G) {
  'use strict';

  class SpriteManager {
    constructor() {
      this.sheets = {
        jho: null,
        lis: null,
      };
      this.loaded = false;
    }

    loadAll() {
      const loadImg = (src) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`Falha ao carregar sprite: ${src}`));
          img.src = src;
        });

      return Promise.all([loadImg('assets/jho.png'), loadImg('assets/lis.png')]).then(
        ([jho, lis]) => {
          this.sheets.jho = jho;
          this.sheets.lis = lis;
          this.loaded = true;
          return this.sheets;
        }
      );
    }

    getPlayerFrameIndex(player) {
      if (!player.onGround) {
        return 6; // Jump pose
      }
      const speed = Math.abs(player.vx);
      if (speed >= 135) {
        // High-speed sprint cycle: frames 4 & 5
        return Math.floor(player.animTime * 11) % 2 === 0 ? 4 : 5;
      }
      if (speed >= 14) {
        // Walk cycle: frames 1, 2, 3, 2
        const walkSeq = [1, 2, 3, 2];
        return walkSeq[Math.floor(player.animTime * 9) % walkSeq.length];
      }
      return 0; // Idle
    }

    drawCharacter(ctx, charId, frameIndex, footX, footY, facing, squashX, squashY) {
      const sheet = this.sheets[charId];
      const cell = G.CONSTANTS.SPRITE_CELL;
      if (!sheet) {
        // Fallback pixel silhouette while loading
        ctx.fillStyle = charId === 'lis' ? '#a052d4' : '#2d2d35';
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
      ctx.scale(scaleX, scaleY);
      // Draw sprite anchored at bottom-center (feet sit flush at y=0)
      ctx.drawImage(sheet, sx, 0, cell, cell, -cell * 0.5, -cell + 1, cell, cell);
      ctx.restore();
    }
  }

  G.SpriteManager = SpriteManager;
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

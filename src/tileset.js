(function (G) {
  'use strict';

  const HEART_PIXELS = [
    '.XX.XX.',
    'XXXXXXX',
    'XXXXXXX',
    '.XXXXX.',
    '..XXX..',
    '...X...',
  ];

  class TilesetRenderer {
    constructor() {
      this.themeCache = new Map();
    }

    _makeCanvas(w, h) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }

    getThemeTiles(theme) {
      if (this.themeCache.has(theme.id)) {
        return this.themeCache.get(theme.id);
      }

      const T = G.CONSTANTS.TILE;
      const topTile = this._makeCanvas(T, T);
      const fillTile = this._makeCanvas(T, T);
      const oneWayTile = this._makeCanvas(T, 12);
      const crumbleTile = this._makeCanvas(T, T);

      // 1. Solid ground with decorative top cap
      this._paintGroundBlock(topTile.getContext('2d'), theme, true);
      // 2. Solid interior brick/earth tile
      this._paintGroundBlock(fillTile.getContext('2d'), theme, false);
      // 3. One-way platform bridge
      this._paintOneWay(oneWayTile.getContext('2d'), theme);
      // 4. Crumbling stone tile
      this._paintCrumble(crumbleTile.getContext('2d'));

      const bundle = { topTile, fillTile, oneWayTile, crumbleTile };
      this.themeCache.set(theme.id, bundle);
      return bundle;
    }

    _paintGroundBlock(ctx, theme, hasTopCap) {
      const T = G.CONSTANTS.TILE;
      ctx.fillStyle = theme.groundFill;
      ctx.fillRect(0, 0, T, T);

      // Pixel brick / stone pattern (4px pixel blocks)
      ctx.fillStyle = theme.groundDark;
      ctx.fillRect(0, 14, T, 2);
      ctx.fillRect(0, 30, T, 2);
      ctx.fillRect(14, 0, 2, 14);
      ctx.fillRect(6, 16, 2, 14);
      ctx.fillRect(24, 16, 2, 14);

      ctx.fillStyle = theme.groundLight;
      ctx.fillRect(2, 18, 3, 2);
      ctx.fillRect(18, 18, 4, 2);
      ctx.fillRect(18, 4, 4, 2);

      if (hasTopCap) {
        ctx.fillStyle = theme.topColor;
        ctx.fillRect(0, 0, T, 8);
        ctx.fillStyle = theme.topHighlight;
        ctx.fillRect(0, 0, T, 3);
        // Pixel overhang tufts
        ctx.fillStyle = theme.topColor;
        ctx.fillRect(2, 8, 6, 3);
        ctx.fillRect(14, 8, 8, 4);
        ctx.fillRect(26, 8, 4, 2);
        // Subtle shadow beneath cap
        ctx.fillStyle = theme.groundDark;
        ctx.fillRect(8, 8, 6, 2);
        ctx.fillRect(22, 8, 4, 2);
      }
    }

    _paintOneWay(ctx, theme) {
      const T = G.CONSTANTS.TILE;
      ctx.fillStyle = theme.oneWayBase;
      ctx.fillRect(0, 3, T, 7);
      ctx.fillStyle = theme.oneWayTop;
      ctx.fillRect(0, 0, T, 5);
      ctx.fillStyle = '#ffffff44';
      ctx.fillRect(0, 0, T, 2);
      ctx.fillStyle = '#00000040';
      ctx.fillRect(0, 10, T, 2);
      ctx.fillRect(15, 3, 2, 7);
    }

    _paintCrumble(ctx) {
      const T = G.CONSTANTS.TILE;
      ctx.fillStyle = '#a88c72';
      ctx.fillRect(0, 0, T, T);
      ctx.fillStyle = '#cfba9f';
      ctx.fillRect(0, 0, T, 4);
      ctx.fillRect(0, 0, 4, T);
      ctx.fillStyle = '#6b5442';
      ctx.fillRect(0, T - 4, T, 4);
      ctx.fillRect(T - 4, 0, 4, T);
      // Distinct dark fracture cracks
      ctx.fillStyle = '#36271e';
      ctx.fillRect(10, 4, 2, 8);
      ctx.fillRect(12, 10, 6, 2);
      ctx.fillRect(16, 12, 2, 10);
      ctx.fillRect(18, 20, 6, 2);
      ctx.fillRect(8, 20, 4, 2);
    }

    drawSpike(ctx, x, y, dir) {
      const T = G.CONSTANTS.TILE;
      ctx.save();
      ctx.translate(x, y);
      if (dir === 'down') {
        ctx.translate(0, T);
        ctx.scale(1, -1);
      }
      // Two crisp pixel-art spikes per 32px tile
      for (let i = 0; i < 2; i++) {
        const ox = i * 16;
        // Dark outline base
        ctx.fillStyle = '#24142c';
        ctx.beginPath();
        ctx.moveTo(ox + 1, T);
        ctx.lineTo(ox + 8, 12);
        ctx.lineTo(ox + 15, T);
        ctx.closePath();
        ctx.fill();

        // Crimson-steel inner spike
        ctx.fillStyle = '#ff4d6d';
        ctx.beginPath();
        ctx.moveTo(ox + 3, T);
        ctx.lineTo(ox + 8, 15);
        ctx.lineTo(ox + 13, T);
        ctx.closePath();
        ctx.fill();

        // Bright highlight edge
        ctx.fillStyle = '#ffd1dc';
        ctx.fillRect(ox + 7, 17, 2, 8);
      }
      ctx.restore();
    }

    drawSpring(ctx, x, y, bounceAnim) {
      const T = G.CONSTANTS.TILE;
      const lift = Math.round(Math.sin(bounceAnim * Math.PI) * 8);
      // Base plate
      ctx.fillStyle = '#362d47';
      ctx.fillRect(x + 4, y + T - 5, T - 8, 5);
      // Coil
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(x + 11, y + T - 13 - lift, 10, 8 + lift);
      ctx.fillStyle = '#b8832c';
      ctx.fillRect(x + 13, y + T - 11 - lift, 6, 2);
      // Red/pink bounce pad top
      ctx.fillStyle = '#ff4d8d';
      ctx.fillRect(x + 3, y + T - 18 - lift, T - 6, 6);
      ctx.fillStyle = '#ffc2d9';
      ctx.fillRect(x + 5, y + T - 18 - lift, T - 10, 2);
    }

    drawMovingPlatform(ctx, mp) {
      const x = Math.round(mp.x);
      const y = Math.round(mp.y);
      ctx.fillStyle = '#231b36';
      ctx.fillRect(x, y, mp.w, mp.h);
      ctx.fillStyle = '#5eead4';
      ctx.fillRect(x + 2, y + 1, mp.w - 4, 4);
      ctx.fillStyle = '#2a9d8f';
      ctx.fillRect(x + 2, y + 5, mp.w - 4, 5);
      // Rivets
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 6, y + 6, 3, 2);
      ctx.fillRect(x + mp.w - 9, y + 6, 3, 2);
    }

    drawPatroller(ctx, e) {
      const cx = Math.round(e.x + e.r);
      const cy = Math.round(e.y + e.r);
      const r = e.r;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(e.angle);
      // Pixel star/saw teeth
      ctx.fillStyle = '#2b1029';
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 4);
        ctx.fillRect(-3, -r - 2, 6, r * 2 + 4);
        ctx.restore();
      }
      ctx.fillStyle = '#ff4d6d';
      ctx.beginPath();
      ctx.arc(0, 0, r - 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd1dc';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2b1029';
      ctx.fillRect(-2, -2, 4, 4);
      ctx.restore();
    }

    drawHeartPixel(ctx, cx, cy, scale, color, highlight) {
      const s = scale || 2;
      const w = HEART_PIXELS[0].length * s;
      const h = HEART_PIXELS.length * s;
      const ox = Math.round(cx - w * 0.5);
      const oy = Math.round(cy - h * 0.5);
      // Dark outline shadow
      ctx.fillStyle = '#2e1026';
      for (let r = 0; r < HEART_PIXELS.length; r++) {
        for (let c = 0; c < HEART_PIXELS[r].length; c++) {
          if (HEART_PIXELS[r][c] === 'X') {
            ctx.fillRect(ox + c * s - 1, oy + r * s - 1, s + 2, s + 2);
          }
        }
      }
      ctx.fillStyle = color || '#ff477e';
      for (let r = 0; r < HEART_PIXELS.length; r++) {
        for (let c = 0; c < HEART_PIXELS[r].length; c++) {
          if (HEART_PIXELS[r][c] === 'X') {
            ctx.fillRect(ox + c * s, oy + r * s, s, s);
          }
        }
      }
      ctx.fillStyle = highlight || '#ffd6e4';
      ctx.fillRect(ox + s, oy + s, s, s);
    }

    drawCheckpoint(ctx, cp, time) {
      const x = Math.round(cp.x + 14);
      const y = Math.round(cp.y);
      const T = G.CONSTANTS.TILE;
      // Pole
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(x, y - 6, 3, T + 6);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(x - 1, y - 9, 5, 4);
      // Flag
      const wave = cp.active ? Math.round(Math.sin(time * 9) * 2) : 0;
      ctx.fillStyle = cp.active ? '#ff4d8d' : '#718096';
      ctx.fillRect(x + 3, y - 5, 14, 9);
      ctx.fillRect(x + 14, y - 4 + wave, 6, 7);
    }
  }

  G.TilesetRenderer = TilesetRenderer;
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

(function (G) {
  'use strict';

  G.CONSTANTS = Object.freeze({
    // Logical canvas resolution (16:9 pixel-crisp)
    VIEW_W: 640,
    VIEW_H: 360,
    TILE: 32,

    // Fixed simulation timestep (120Hz for deterministic speedrun physics)
    FIXED_DT: 1 / 120,
    MAX_FRAME_DT: 0.05,

    // Player collision box (forgiving inner AABB anchored at feet)
    PLAYER_W: 16,
    PLAYER_H: 38,
    SPRITE_CELL: 64,

    // Horizontal movement tuning (snappy, high-control speedrun feel)
    MAX_RUN_SPEED: 225,
    GROUND_ACCEL: 1950,
    GROUND_DECEL: 2500,
    GROUND_TURN_ACCEL: 3400,
    AIR_ACCEL: 1450,
    AIR_DECEL: 680,

    // Vertical movement & jump tuning
    GRAVITY_RISE: 1120,
    GRAVITY_FALL: 1580,
    APEX_GRAVITY_MULT: 0.72,
    APEX_VEL_THRESHOLD: 45,
    JUMP_VEL: -435,
    JUMP_CUT_MULT: 0.48,
    SPRING_VEL: -635,
    MAX_FALL_SPEED: 560,

    // Precision game-feel helpers
    COYOTE_TIME: 0.095,
    JUMP_BUFFER_TIME: 0.115,
    CORNER_CORRECTION_PX: 6,

    // Hazard & entity timings
    CRUMBLE_TIME: 0.38,
    CRUMBLE_RESPAWN: 2.4,
    DEATH_FREEZE_TIME: 0.24,
    GOAL_TRIGGER_RADIUS: 26,

    // Tile codes
    TILES: Object.freeze({
      EMPTY: '.',
      SOLID: '#',
      ONE_WAY: '=',
      SPIKE_UP: '^',
      SPIKE_DOWN: 'v',
      SPRING: 'S',
      CRUMBLE: 'B',
      HEART: 'H',
      SPAWN: 'P',
      GOAL: 'G',
      CHECKPOINT: 'C',
    }),

    // Game states
    STATE: Object.freeze({
      MENU: 'menu',
      PLAYING: 'playing',
      PAUSED: 'paused',
      DEAD: 'dead',
      KISS_CUTSCENE: 'kiss_cutscene',
      LEVEL_COMPLETE: 'level_complete',
      CAMPAIGN_COMPLETE: 'campaign_complete',
    }),
  });
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

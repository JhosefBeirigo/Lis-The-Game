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

    // Horizontal movement tuning (crisp, precise speedrun & mobile feel)
    MAX_RUN_SPEED: 225,
    GROUND_ACCEL: 2200,
    GROUND_DECEL: 2900,
    GROUND_TURN_ACCEL: 3800,
    AIR_ACCEL: 1750,
    AIR_DECEL: 920,

    // Vertical movement & double-jump tuning
    GRAVITY_RISE: 1120,
    GRAVITY_FALL: 1580,
    APEX_GRAVITY_MULT: 0.7,
    APEX_VEL_THRESHOLD: 50,
    JUMP_VEL: -390,          // Crisp single jump (~68px / ~2.1 tiles)
    DOUBLE_JUMP_VEL: -368,   // Mid-air second jump (~125px combined)
    MAX_AIR_JUMPS: 1,
    JUMP_CUT_MULT: 0.52,
    SPRING_VEL: -620,
    MAX_FALL_SPEED: 560,

    // Parkour: Wall Slide, Wall Jump & Dash (forgiving & controllable on PC & mobile)
    WALL_SLIDE_MAX_FALL: 58,
    WALL_STICK_TIME: 0.075,
    WALL_COYOTE_TIME: 0.15,
    WALL_JUMP_GRACE_PX: 4,
    WALL_JUMP_VX: 255,
    WALL_JUMP_VY: -405,
    WALL_JUMP_LOCK_TIME: 0.145,

    DASH_SPEED: 435,
    DASH_DURATION: 0.135,
    DASH_COOLDOWN: 0.18,

    // Precision game-feel helpers
    COYOTE_TIME: 0.115,
    JUMP_BUFFER_TIME: 0.15,
    CORNER_CORRECTION_PX: 7,

    // Hazard & entity timings
    CRUMBLE_TIME: 0.36,
    CRUMBLE_RESPAWN: 2.3,
    DEATH_FREEZE_TIME: 0.24,
    GOAL_TRIGGER_RADIUS: 28,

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

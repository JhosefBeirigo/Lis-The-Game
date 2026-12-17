(function (G) {
  'use strict';

  const MOVE_LEFT = new Set(['ArrowLeft', 'KeyA']);
  const MOVE_RIGHT = new Set(['ArrowRight', 'KeyD']);
  const JUMP_KEYS = new Set(['ArrowUp', 'KeyW', 'Space', 'KeyZ', 'KeyK']);
  const DASH_KEYS = new Set(['ShiftLeft', 'ShiftRight', 'KeyX', 'KeyJ', 'KeyL']);

  class InputManager {
    constructor() {
      this.keysDown = new Set();
      this.touchLeft = false;
      this.touchRight = false;
      this.touchJumpHeld = false;
      this.jumpPressedFrame = false;
      this.jumpReleasedFrame = false;
      this.dashPressedFrame = false;
      this.restartPressed = false;
      this.pausePressed = false;
      this.confirmPressed = false;
      this.mutePressed = false;

      // Edge-tracking for gamepad
      this._prevPadJump = false;
      this._prevPadDash = false;
      this._prevPadRestart = false;
      this._prevPadPause = false;

      this._onKeyDown = this._onKeyDown.bind(this);
      this._onKeyUp = this._onKeyUp.bind(this);
      this._onBlur = this._onBlur.bind(this);
    }

    attach(target) {
      const el = target || window;
      el.addEventListener('keydown', this._onKeyDown);
      el.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
    }

    detach(target) {
      const el = target || window;
      el.removeEventListener('keydown', this._onKeyDown);
      el.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
    }

    _onKeyDown(e) {
      const code = e.code;
      if (
        MOVE_LEFT.has(code) ||
        MOVE_RIGHT.has(code) ||
        JUMP_KEYS.has(code) ||
        code === 'ArrowDown' ||
        code === 'Space' ||
        code === 'Enter'
      ) {
        e.preventDefault();
      }

      const wasDown = this.keysDown.has(code);
      this.keysDown.add(code);

      if (!wasDown) {
        if (JUMP_KEYS.has(code)) {
          this.jumpPressedFrame = true;
        }
        if (DASH_KEYS.has(code)) {
          this.dashPressedFrame = true;
        }
        if (code === 'KeyR') {
          this.restartPressed = true;
        }
        if (code === 'Escape' || code === 'KeyP') {
          this.pausePressed = true;
        }
        if (code === 'Enter' || code === 'Space') {
          this.confirmPressed = true;
        }
        if (code === 'KeyM') {
          this.mutePressed = true;
        }
      }
    }

    _onKeyUp(e) {
      const code = e.code;
      const wasDown = this.keysDown.has(code);
      this.keysDown.delete(code);

      if (wasDown && JUMP_KEYS.has(code) && !this._isAnyKeyDown(JUMP_KEYS) && !this.touchJumpHeld) {
        this.jumpReleasedFrame = true;
      }
    }

    _onBlur() {
      this.keysDown.clear();
      this.clearTouch();
      this.jumpPressedFrame = false;
      this.jumpReleasedFrame = false;
      this.dashPressedFrame = false;
    }

    setTouchMove(dir) {
      this.touchLeft = dir < 0;
      this.touchRight = dir > 0;
    }

    setTouchJump(down) {
      if (down && !this.touchJumpHeld) {
        this.touchJumpHeld = true;
        this.jumpPressedFrame = true;
      } else if (!down && this.touchJumpHeld) {
        this.touchJumpHeld = false;
        if (!this._isAnyKeyDown(JUMP_KEYS)) {
          this.jumpReleasedFrame = true;
        }
      }
    }

    triggerTouchDash() {
      this.dashPressedFrame = true;
    }

    clearTouch() {
      this.touchLeft = false;
      this.touchRight = false;
      this.touchJumpHeld = false;
    }

    _isAnyKeyDown(keySet) {
      for (const k of keySet) {
        if (this.keysDown.has(k)) return true;
      }
      return false;
    }

    clearEdges() {
      this.jumpPressedFrame = false;
      this.jumpReleasedFrame = false;
      this.dashPressedFrame = false;
      this.restartPressed = false;
      this.pausePressed = false;
      this.confirmPressed = false;
      this.mutePressed = false;
    }

    _pollGamepad() {
      let left = false;
      let right = false;
      let jumpHeld = false;
      if (typeof navigator === 'undefined' || !navigator.getGamepads) {
        return { left, right, jumpHeld };
      }
      const pads = navigator.getGamepads();
      const pad = pads ? Array.from(pads).find((p) => p && p.connected !== false) : null;
      if (!pad) {
        this._lastPadAxes = { left: false, right: false, jumpHeld: false };
        this._prevPadJump = false;
        this._prevPadDash = false;
        this._prevPadRestart = false;
        this._prevPadPause = false;
        return this._lastPadAxes;
      }

      const axisX = pad.axes[0] || 0;
      left = axisX < -0.35 || !!(pad.buttons[14] && pad.buttons[14].pressed);
      right = axisX > 0.35 || !!(pad.buttons[15] && pad.buttons[15].pressed);
      jumpHeld = !!(
        (pad.buttons[0] && pad.buttons[0].pressed) ||
        (pad.buttons[1] && pad.buttons[1].pressed)
      );
      const padDash = !!(
        (pad.buttons[2] && pad.buttons[2].pressed) ||
        (pad.buttons[5] && pad.buttons[5].pressed)
      );
      const padRestart = !!(pad.buttons[3] && pad.buttons[3].pressed);
      const padPause = !!(pad.buttons[9] && pad.buttons[9].pressed);

      if (jumpHeld && !this._prevPadJump) {
        this.jumpPressedFrame = true;
        this.confirmPressed = true;
      } else if (!jumpHeld && this._prevPadJump) {
        this.jumpReleasedFrame = true;
      }
      if (padDash && !this._prevPadDash) this.dashPressedFrame = true;
      if (padRestart && !this._prevPadRestart) this.restartPressed = true;
      if (padPause && !this._prevPadPause) this.pausePressed = true;

      this._prevPadJump = jumpHeld;
      this._prevPadDash = padDash;
      this._prevPadRestart = padRestart;
      this._prevPadPause = padPause;

      this._lastPadAxes = { left, right, jumpHeld };
      return this._lastPadAxes;
    }

    /**
     * Reads current input snapshot for a physics step.
     * Edge flags (jumpPressed/jumpReleased/dashPressed) are consumed so they only fire once per press.
     */
    consumeStepInput() {
      const pad = this._lastPadAxes || { left: false, right: false, jumpHeld: false };
      const left = this._isAnyKeyDown(MOVE_LEFT) || this.touchLeft || pad.left;
      const right = this._isAnyKeyDown(MOVE_RIGHT) || this.touchRight || pad.right;
      const moveX = (right ? 1 : 0) - (left ? 1 : 0);
      const jumpHeld = this._isAnyKeyDown(JUMP_KEYS) || this.touchJumpHeld || pad.jumpHeld;

      const snapshot = {
        moveX,
        jumpHeld,
        jumpPressed: this.jumpPressedFrame,
        jumpReleased: this.jumpReleasedFrame,
        dashPressed: this.dashPressedFrame,
      };

      this.jumpPressedFrame = false;
      this.jumpReleasedFrame = false;
      this.dashPressedFrame = false;
      return snapshot;
    }

    consumeMenuActions() {
      // Poll gamepad once per fixed step so buttons work across Menu/Pause/Victory/Playing
      this._pollGamepad();
      const actions = {
        restart: this.restartPressed,
        pause: this.pausePressed,
        confirm: this.confirmPressed,
        mute: this.mutePressed,
      };
      this.restartPressed = false;
      this.pausePressed = false;
      this.confirmPressed = false;
      this.mutePressed = false;
      return actions;
    }
  }

  G.InputManager = InputManager;
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

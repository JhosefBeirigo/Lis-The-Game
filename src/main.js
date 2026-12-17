(function (G) {
  'use strict';

  const STORAGE_KEY = 'lis_the_game_records_v1';

  function loadRecords() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            bestTimes: parsed.bestTimes && typeof parsed.bestTimes === 'object' ? parsed.bestTimes : {},
            bestHearts: parsed.bestHearts && typeof parsed.bestHearts === 'object' ? parsed.bestHearts : {},
          };
        }
      }
    } catch (_) {}
    return { bestTimes: {}, bestHearts: {} };
  }

  function saveRecords(records) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch (_) {}
  }

  function getMedalForTime(levelDef, timeSec) {
    if (timeSec <= levelDef.medals.gold) return { id: 'gold', label: '🥇 Ouro', next: null };
    if (timeSec <= levelDef.medals.silver) {
      return { id: 'silver', label: '🥈 Prata', next: `Ouro: ${G.formatTime(levelDef.medals.gold)}` };
    }
    if (timeSec <= levelDef.medals.bronze) {
      return { id: 'bronze', label: '🥉 Bronze', next: `Prata: ${G.formatTime(levelDef.medals.silver)}` };
    }
    return { id: 'none', label: '♥ Concluída', next: `Bronze: ${G.formatTime(levelDef.medals.bronze)}` };
  }

  class LisGameApp {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.input = new G.InputManager();
      this.audio = new G.SoundEngine();
      this.sprites = new G.SpriteManager();
      this.tileset = new G.TilesetRenderer();
      this.renderer = new G.GameRenderer(this.canvas, this.sprites, this.tileset);

      this.records = loadRecords();
      this.selectedChar = 'jho'; // 'jho' | 'lis'
      this.lisSkin = 'default'; // 'default' | 'purple' | 'gold'
      try {
        const savedSkin = localStorage.getItem('lis_game_skin');
        if (savedSkin === 'default' || savedSkin === 'purple' || savedSkin === 'gold') {
          this.lisSkin = savedSkin;
        }
      } catch (_) {}
      this.levelIndex = 0;
      this.state = G.CONSTANTS.STATE.MENU;

      this.world = null;
      this.player = null;
      this.timer = 0;
      this.deadTimer = 0;
      this.kissTimer = 0;
      this.kissHeartEmit = 0;
      this.stepDustTimer = 0;

      this._accumulator = 0;
      this._lastTs = 0;

      this._bindUI();
      this._bindTouchControls();
      this._setupAndroidUX();
      this._setupAudioUnlock();
      this._registerServiceWorker();
      this.input.attach(window);

      this.audio.onTrackChange = (track, styleTag) => this._updateTrackLabels(track, styleTag);
      this._updateTrackLabels(this.audio.getCurrentTrack(), '16bit');
      this._update8BitToggleLabels();
      this._applyLisSkinUI();

      this.loadLevel(0, true);
      this._renderLevelGrid();
      this._updateMuteLabel();

      this.sprites.loadAll().catch((err) => {
        console.warn(err);
      });

      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
    }

    get partnerChar() {
      return this.selectedChar === 'jho' ? 'lis' : 'jho';
    }

    _bindUI() {
      this.elMenu = document.getElementById('overlay-menu');
      this.elPause = document.getElementById('overlay-pause');
      this.elVictory = document.getElementById('overlay-victory');
      this.elCampaign = document.getElementById('overlay-campaign');
      this.elLevelGrid = document.getElementById('level-grid');
      this.elBtnPlay = document.getElementById('btn-play');
      this.elBtnMuteMenu = document.getElementById('btn-mute-menu');
      this.elTouch = document.getElementById('touch-controls');

      document.getElementById('btn-char-jho').addEventListener('click', () => {
        this._selectCharacter('jho');
      });
      document.getElementById('btn-char-lis').addEventListener('click', () => {
        this._selectCharacter('lis');
      });

      document.querySelectorAll('.skin-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          this._selectLisSkin(btn.dataset.skin || 'default');
        });
      });

      this.elBtnPlay.addEventListener('click', () => {
        this.audio.playSelect();
        this._tryLandscapeAndFullscreen();
        this.startLevel(this.levelIndex);
      });

      this.elBtnMuteMenu.addEventListener('click', () => {
        this.audio.toggleMute();
        this._updateMuteLabel();
      });

      const btnFs = document.getElementById('btn-fullscreen');
      if (btnFs && document.documentElement.requestFullscreen) {
        btnFs.classList.remove('hidden');
        btnFs.addEventListener('click', () => {
          this.audio.playSelect();
          this._toggleFullscreen();
        });
      }

      document.getElementById('btn-resume').addEventListener('click', () => {
        this.audio.playSelect();
        this.input.clearEdges();
        this._setState(G.CONSTANTS.STATE.PLAYING);
      });
      document.getElementById('btn-restart-pause').addEventListener('click', () => {
        this.audio.playSelect();
        this.startLevel(this.levelIndex);
      });
      document.getElementById('btn-menu-pause').addEventListener('click', () => {
        this.audio.playSelect();
        this.openMenu();
      });

      const btnPrevTrack = document.getElementById('btn-prev-track');
      const btnNextTrack = document.getElementById('btn-next-track');
      const btnNextTrackPause = document.getElementById('btn-next-track-pause');
      const btnToggle8Bit = document.getElementById('btn-toggle-8bit');
      const btnToggle8BitPause = document.getElementById('btn-toggle-8bit-pause');
      if (btnPrevTrack) {
        btnPrevTrack.addEventListener('click', () => {
          this.audio.playSelect();
          this.audio.prevTrack(true);
        });
      }
      if (btnNextTrack) {
        btnNextTrack.addEventListener('click', () => {
          this.audio.playSelect();
          this.audio.nextTrack(true);
        });
      }
      if (btnNextTrackPause) {
        btnNextTrackPause.addEventListener('click', () => {
          this.audio.playSelect();
          this.audio.nextTrack(true);
        });
      }
      const onToggle8Bit = () => {
        this.audio.playSelect();
        this.audio.toggle8BitPreference();
        this._update8BitToggleLabels();
      };
      if (btnToggle8Bit) btnToggle8Bit.addEventListener('click', onToggle8Bit);
      if (btnToggle8BitPause) btnToggle8BitPause.addEventListener('click', onToggle8Bit);

      document.getElementById('btn-next-level').addEventListener('click', () => {
        this.audio.playSelect();
        this._advanceOrFinishCampaign();
      });
      document.getElementById('btn-retry-level').addEventListener('click', () => {
        this.audio.playSelect();
        this.startLevel(this.levelIndex);
      });
      document.getElementById('btn-menu-victory').addEventListener('click', () => {
        this.audio.playSelect();
        this.openMenu();
      });

      document.getElementById('btn-campaign-replay').addEventListener('click', () => {
        this.audio.playSelect();
        this.startLevel(0);
      });
      document.getElementById('btn-campaign-menu').addEventListener('click', () => {
        this.audio.playSelect();
        this.openMenu();
      });
    }

    _vibrate(pattern) {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(pattern);
        } catch (_) {}
      }
    }

    _setupAndroidUX() {
      const isTouch =
        'ontouchstart' in window ||
        (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
        (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      if (isTouch) {
        document.body.classList.add('is-touch');
      }

      const rotateBanner = document.getElementById('rotate-banner');
      const dismissBtn = document.getElementById('btn-dismiss-rotate');
      this._rotateDismissed = false;

      const updateRotateHint = () => {
        if (!rotateBanner) return;
        const portraitNarrow = isTouch && window.innerHeight > window.innerWidth && window.innerWidth < 640;
        rotateBanner.classList.toggle('hidden', !portraitNarrow || this._rotateDismissed);
      };

      if (dismissBtn) {
        dismissBtn.addEventListener('click', () => {
          this._rotateDismissed = true;
          updateRotateHint();
        });
      }

      window.addEventListener('resize', updateRotateHint);
      window.addEventListener('orientationchange', updateRotateHint);
      updateRotateHint();
    }

    _tryLandscapeAndFullscreen() {
      if (!document.body.classList.contains('is-touch')) return;
      if (screen.orientation && typeof screen.orientation.lock === 'function') {
        screen.orientation.lock('landscape').catch(() => {});
      }
    }

    _toggleFullscreen() {
      if (!document.fullscreenElement) {
        const el = document.getElementById('stage-frame') || document.documentElement;
        if (el.requestFullscreen) {
          el.requestFullscreen()
            .then(() => this._tryLandscapeAndFullscreen())
            .catch(() => {});
        }
      } else if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }

    _setupAudioUnlock() {
      const unlockHandler = () => {
        this.audio.unlockMusic();
      };
      const removeUnlockListeners = () => {
        window.removeEventListener('pointerdown', unlockHandler);
        window.removeEventListener('touchend', unlockHandler);
        window.removeEventListener('click', unlockHandler);
        window.removeEventListener('keydown', unlockHandler);
      };
      this.audio.onMusicUnlocked = removeUnlockListeners;

      window.addEventListener('pointerdown', unlockHandler, { passive: true });
      window.addEventListener('touchend', unlockHandler, { passive: true });
      window.addEventListener('click', unlockHandler, { passive: true });
      window.addEventListener('keydown', unlockHandler, { passive: true });
      document.addEventListener('visibilitychange', () => {
        this.audio.setBackgroundHidden(document.hidden);
      });
    }

    _update8BitToggleLabels() {
      const isRetro = this.audio.prefer8bit;
      const menuBtn = document.getElementById('btn-toggle-8bit');
      const pauseBtn = document.getElementById('btn-toggle-8bit-pause');
      if (menuBtn) {
        menuBtn.textContent = isRetro ? '🎮 Jogo: 16-bit' : '🎮 Jogo: Original';
        menuBtn.classList.toggle('btn-active-8bit', isRetro);
      }
      if (pauseBtn) {
        pauseBtn.textContent = isRetro ? '🎵 Modo: 16-bit' : '🎵 Modo: Original';
        pauseBtn.classList.toggle('btn-active-8bit', isRetro);
      }
    }

    _updateTrackLabels(track, styleTag) {
      const menuEl = document.getElementById('menu-track-label');
      const pauseEl = document.getElementById('pause-track-label');
      if (!track) return;
      if (menuEl) {
        menuEl.textContent = `♪ 16-bit: ${track.title}`;
      }
      if (pauseEl) {
        const tag = styleTag === '16bit' ? '16-bit' : 'Original';
        pauseEl.textContent = `♪ ${tag}: ${track.title}`;
      }
    }

    _selectLisSkin(skinId) {
      if (skinId !== 'default' && skinId !== 'purple' && skinId !== 'gold') return;
      this.lisSkin = skinId;
      this.audio.playSelect();
      try {
        localStorage.setItem('lis_game_skin', skinId);
      } catch (_) {}
      this._applyLisSkinUI();
    }

    _applyLisSkinUI() {
      document.querySelectorAll('.skin-chip').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.skin === this.lisSkin);
      });
      for (const id of ['menu-lis-preview', 'campaign-lis-preview']) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.classList.toggle('skin-purple', this.lisSkin === 'purple');
        el.classList.toggle('skin-gold', this.lisSkin === 'gold');
      }
    }

    _registerServiceWorker() {
      const isCapacitorNative = !!(
        window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === 'function' &&
        window.Capacitor.isNativePlatform()
      );
      if (isCapacitorNative) return;
      if (
        typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
      ) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      }
    }

    _bindTouchControls() {
      const touchRoot = document.getElementById('touch-controls');
      const dpad = document.getElementById('touch-dpad');
      const leftBtn = document.getElementById('touch-left');
      const rightBtn = document.getElementById('touch-right');
      const jumpBtn = document.getElementById('touch-jump');
      const dashBtn = document.getElementById('touch-dash');
      const resetBtn = document.getElementById('touch-reset');
      const pauseBtn = document.getElementById('touch-pause');

      if (touchRoot) {
        touchRoot.addEventListener('contextmenu', (e) => e.preventDefault());
      }

      // Slideable multi-touch D-pad: tracks pointer ID so thumb can glide Left <-> Right seamlessly
      let dpadPointerId = null;
      const setDpadDir = (dir) => {
        this.input.setTouchMove(dir);
        if (leftBtn) leftBtn.classList.toggle('pressed', dir < 0);
        if (rightBtn) rightBtn.classList.toggle('pressed', dir > 0);
      };

      const resolveDpadDir = (clientX) => {
        if (!dpad) return 0;
        const rect = dpad.getBoundingClientRect();
        const midX = rect.left + rect.width * 0.5;
        return clientX < midX ? -1 : 1;
      };

      // Independent Jump pointer tracking (works simultaneously with D-pad)
      let jumpPointerId = null;
      const setJumpState = (pressed) => {
        if (jumpBtn) jumpBtn.classList.toggle('pressed', pressed);
        this.input.setTouchJump(pressed);
      };

      this._resetTouchControls = () => {
        dpadPointerId = null;
        jumpPointerId = null;
        setDpadDir(0);
        if (jumpBtn) jumpBtn.classList.remove('pressed');
        this.input.clearTouch();
      };

      window.addEventListener('blur', this._resetTouchControls);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this._resetTouchControls();
      });

      if (dpad) {
        dpad.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          document.body.classList.add('is-touch');
          if (dpadPointerId !== null && dpadPointerId !== e.pointerId) {
            return;
          }
          dpadPointerId = e.pointerId;
          if (dpad.setPointerCapture) {
            try { dpad.setPointerCapture(e.pointerId); } catch (_) {}
          }
          setDpadDir(resolveDpadDir(e.clientX));
        });
        dpad.addEventListener('pointermove', (e) => {
          if (e.pointerId !== dpadPointerId) return;
          e.preventDefault();
          setDpadDir(resolveDpadDir(e.clientX));
        });
        const releaseDpad = (e) => {
          if (e.pointerId !== dpadPointerId) return;
          dpadPointerId = null;
          setDpadDir(0);
        };
        dpad.addEventListener('pointerup', releaseDpad);
        dpad.addEventListener('pointercancel', releaseDpad);
        dpad.addEventListener('lostpointercapture', releaseDpad);
      }

      if (jumpBtn) {
        jumpBtn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          document.body.classList.add('is-touch');
          if (jumpPointerId !== null && jumpPointerId !== e.pointerId) {
            return;
          }
          jumpPointerId = e.pointerId;
          if (jumpBtn.setPointerCapture) {
            try { jumpBtn.setPointerCapture(e.pointerId); } catch (_) {}
          }
          setJumpState(true);
        });
        const releaseJump = (e) => {
          if (e.pointerId !== jumpPointerId) return;
          jumpPointerId = null;
          setJumpState(false);
        };
        jumpBtn.addEventListener('pointerup', releaseJump);
        jumpBtn.addEventListener('pointercancel', releaseJump);
        jumpBtn.addEventListener('lostpointercapture', releaseJump);
      }

      if (dashBtn) {
        dashBtn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          document.body.classList.add('is-touch');
          dashBtn.classList.add('pressed');
          this.input.triggerTouchDash();
          this._vibrate(10);
          setTimeout(() => dashBtn.classList.remove('pressed'), 120);
        });
      }

      if (resetBtn) {
        resetBtn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          resetBtn.classList.add('pressed');
          this.input.restartPressed = true;
          this._vibrate(12);
          setTimeout(() => resetBtn.classList.remove('pressed'), 120);
        });
      }

      if (pauseBtn) {
        pauseBtn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          pauseBtn.classList.add('pressed');
          this.input.pausePressed = true;
          setTimeout(() => pauseBtn.classList.remove('pressed'), 120);
        });
      }
    }

    _selectCharacter(charId) {
      this.selectedChar = charId;
      this.audio.playSelect();
      document.getElementById('btn-char-jho').classList.toggle('active', charId === 'jho');
      document.getElementById('btn-char-lis').classList.toggle('active', charId === 'lis');
    }

    _updateMuteLabel() {
      if (this.elBtnMuteMenu) {
        this.elBtnMuteMenu.textContent = this.audio.muted ? '🔇 Som: Mudo' : '🔊 Som: Ligado';
      }
    }

    _renderLevelGrid() {
      this.elLevelGrid.innerHTML = '';
      G.LEVELS.forEach((lv, idx) => {
        const pb = this.records.bestTimes[lv.id];
        const medal = pb != null ? getMedalForTime(lv, pb) : null;
        const icon =
          medal && medal.id === 'gold'
            ? '🥇'
            : medal && medal.id === 'silver'
            ? '🥈'
            : medal && medal.id === 'bronze'
            ? '🥉'
            : medal
            ? '♥'
            : '·';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `level-chip${idx === this.levelIndex ? ' selected' : ''}`;
        btn.innerHTML = `
          <span class="lv-num">F${lv.id}</span>
          <span class="lv-medal">${icon}</span>
          <span class="lv-time">${pb != null ? G.formatTime(pb) : '--.--'}</span>
        `;
        btn.title = `${lv.id}. ${lv.name}`;
        btn.addEventListener('click', () => {
          this.audio.playSelect();
          this.levelIndex = idx;
          this.loadLevel(idx, true);
          this._renderLevelGrid();
          this.elBtnPlay.textContent = `▶ JOGAR FASE ${lv.id}`;
        });
        this.elLevelGrid.appendChild(btn);
      });
      this.elBtnPlay.textContent = `▶ JOGAR FASE ${G.LEVELS[this.levelIndex].id}`;
    }

    _setState(nextState) {
      const S = G.CONSTANTS.STATE;
      this.state = nextState;
      this.elMenu.classList.toggle('hidden', nextState !== S.MENU);
      this.elPause.classList.toggle('hidden', nextState !== S.PAUSED);
      this.elVictory.classList.toggle('hidden', nextState !== S.LEVEL_COMPLETE);
      this.elCampaign.classList.toggle('hidden', nextState !== S.CAMPAIGN_COMPLETE);
      if (this.elTouch) {
        const showTouch = nextState === S.PLAYING || nextState === S.DEAD;
        this.elTouch.classList.toggle('active', showTouch);
        if (!showTouch && this._resetTouchControls) {
          this._resetTouchControls();
        }
      }
      if (nextState === S.PAUSED) {
        const lv = G.LEVELS[this.levelIndex];
        document.getElementById('pause-level-name').textContent = `Fase ${lv.id}: ${lv.name}`;
        this._updateTrackLabels(
          this.audio.getCurrentTrack(),
          this.audio.isPlayingRetro() ? '16bit' : 'full'
        );
        this._update8BitToggleLabels();
      }

      // Dual-mode soundtrack: 8-bit in menu/campaign summary, full song in gameplay
      if (nextState === S.MENU || nextState === S.CAMPAIGN_COMPLETE) {
        this.audio.setMusicMode('menu', true);
      } else if (nextState === S.PLAYING) {
        this.audio.setMusicMode('gameplay', true);
      }
    }

    openMenu() {
      this._renderLevelGrid();
      this._setState(G.CONSTANTS.STATE.MENU);
    }

    loadLevel(index, keepInMenu) {
      this.levelIndex = index;
      const levelDef = G.LEVELS[index];
      this.world = G.Entities.buildWorld(levelDef);
      this.player = G.Physics.createPlayer(this.world.spawn.x, this.world.spawn.y);
      this.timer = 0;
      this.deadTimer = 0;
      this.kissTimer = 0;
      this.kissHeartEmit = 0;
      this.input.clearEdges();
      this.renderer.snapCamera(this.player, this.world);
      if (!keepInMenu) {
        if (document.activeElement && typeof document.activeElement.blur === 'function') {
          document.activeElement.blur();
        }
        this._setState(G.CONSTANTS.STATE.PLAYING);
      }
    }

    startLevel(index) {
      this.loadLevel(index, false);
    }

    _respawnAtActiveSpawn() {
      const sp = this.world.activeSpawn;
      this.player = G.Physics.createPlayer(sp.x, sp.y);
      // If restarting from initial spawn (no checkpoint), reset full speedrun timer cleanly
      const atStart = sp.x === this.world.spawn.x && sp.y === this.world.spawn.y;
      if (atStart) {
        this.timer = 0;
        for (const h of this.world.hearts) h.collected = false;
      } else {
        this.player.hasMoved = true;
      }
      G.Entities.resetDynamicEntities(this.world);
      this.input.clearEdges();
      this.renderer.snapCamera(this.player, this.world);
      this._setState(G.CONSTANTS.STATE.PLAYING);
    }

    _triggerDeath() {
      this.audio.playDeath();
      this._vibrate(35);
      this.world.shakeTime = 0.2;
      this.world.shakeMag = 4;
      G.Entities.spawnParticles(
        this.world,
        this.player.x + this.player.w * 0.5,
        this.player.y + this.player.h * 0.5,
        18,
        {
          colors: ['#ff4d8d', '#ffd166', '#ffffff'],
          speedMin: 55,
          speedMax: 190,
          gravity: 320,
          size: 3,
        }
      );
      this.deadTimer = G.CONSTANTS.DEATH_FREEZE_TIME;
      this._setState(G.CONSTANTS.STATE.DEAD);
    }

    _triggerKissVictory() {
      this.audio.playKissVictory();
      this._vibrate([20, 45, 35]);
      this.kissTimer = 0;
      this.kissHeartEmit = 0;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.facing = 1;
      this.player.squashX = 1;
      this.player.squashY = 1;
      // Position player facing partner for the animated kiss sequence
      const T = G.CONSTANTS.TILE;
      this.player.x = this.world.goal.x - 14;
      this.player.y = this.world.goal.y + T - this.player.h;
      this.player.onGround = true;

      // Celebratory burst of purple/violet pixel hearts
      const midX = this.world.goal.x + 6;
      const midY = this.world.goal.y - 6;
      G.Entities.spawnParticles(this.world, midX, midY, 14, {
        kind: 'heart',
        colors: ['#a855f7', '#c084fc', '#f472b6', '#ffd166'],
        speedMin: 40,
        speedMax: 120,
        gravity: -40,
        lifeMin: 0.7,
        lifeMax: 1.35,
      });

      this._setState(G.CONSTANTS.STATE.KISS_CUTSCENE);
    }

    _showVictoryModal() {
      const lv = G.LEVELS[this.levelIndex];
      const prevBest = this.records.bestTimes[lv.id];
      const isNewPB = prevBest == null || this.timer < prevBest;
      if (isNewPB) {
        this.records.bestTimes[lv.id] = this.timer;
      }

      const heartsCollected = this.world.hearts.filter((h) => h.collected).length;
      const prevHearts = this.records.bestHearts[lv.id] || 0;
      if (heartsCollected > prevHearts) {
        this.records.bestHearts[lv.id] = heartsCollected;
      }
      saveRecords(this.records);

      const medal = getMedalForTime(lv, this.timer);
      document.getElementById('victory-title').textContent = `Fase ${lv.id}: ${lv.name}`;
      document.getElementById('victory-time').textContent = G.formatTime(this.timer);
      document.getElementById('victory-medal').textContent = medal.label;
      document.getElementById('victory-hearts').textContent = `${heartsCollected} / ${this.world.hearts.length}`;
      document.getElementById('victory-pb-badge').classList.toggle('hidden', !isNewPB);
      document.getElementById('victory-next-medal').textContent = medal.next
        ? `Próxima meta — ${medal.next}`
        : 'Tempo perfeito de Ouro! ★';

      const isLast = this.levelIndex === G.LEVELS.length - 1;
      document.getElementById('btn-next-level').textContent = isLast
        ? 'Ver Resumo Final [Espaço]'
        : 'Próxima Fase [Espaço]';

      this._setState(G.CONSTANTS.STATE.LEVEL_COMPLETE);
    }

    _advanceOrFinishCampaign() {
      if (this.levelIndex < G.LEVELS.length - 1) {
        this.startLevel(this.levelIndex + 1);
      } else {
        let totalTime = 0;
        let completed = 0;
        let golds = 0;
        for (const lv of G.LEVELS) {
          const t = this.records.bestTimes[lv.id];
          if (typeof t === 'number' && t > 0) {
            totalTime += t;
            completed++;
            if (t <= lv.medals.gold) golds++;
          }
        }
        const prefix =
          completed === G.LEVELS.length
            ? `Soma dos seus melhores tempos nas ${G.LEVELS.length} fases`
            : `Fases concluídas: ${completed}/${G.LEVELS.length} • Soma registrada`;
        document.getElementById('campaign-summary').textContent =
          `${prefix}: ${G.formatTime(totalTime)} • Medalhas de Ouro: ${golds}/${G.LEVELS.length}`;
        this._setState(G.CONSTANTS.STATE.CAMPAIGN_COMPLETE);
      }
    }

    _stepFixed(dt) {
      const S = G.CONSTANTS.STATE;
      const menuAct = this.input.consumeMenuActions();

      if (menuAct.mute) {
        this.audio.toggleMute();
        this._updateMuteLabel();
      }

      if (this.state === S.MENU) {
        G.Entities.stepWorldEntities(this.world, dt);
        if (menuAct.confirm) {
          this.audio.playSelect();
          this.startLevel(this.levelIndex);
        }
        return;
      }

      if (this.state === S.PAUSED) {
        if (menuAct.pause) {
          this.input.clearEdges();
          this._setState(S.PLAYING);
        }
        if (menuAct.restart) this.startLevel(this.levelIndex);
        return;
      }

      if (this.state === S.LEVEL_COMPLETE) {
        G.Entities.stepWorldEntities(this.world, dt);
        this.kissTimer += dt;
        if (menuAct.confirm) {
          this.audio.playSelect();
          this._advanceOrFinishCampaign();
        } else if (menuAct.restart) {
          this.audio.playSelect();
          this.startLevel(this.levelIndex);
        }
        return;
      }

      if (this.state === S.CAMPAIGN_COMPLETE) {
        G.Entities.stepWorldEntities(this.world, dt);
        if (menuAct.confirm) this.openMenu();
        return;
      }

      if (menuAct.pause && this.state === S.PLAYING) {
        this._setState(S.PAUSED);
        return;
      }

      if (menuAct.restart && (this.state === S.PLAYING || this.state === S.DEAD)) {
        // Full instant speedrun reset (back to start, timer = 0)
        this.startLevel(this.levelIndex);
        return;
      }

      if (this.state === S.DEAD) {
        G.Entities.stepWorldEntities(this.world, dt);
        this.player.animTime += dt;
        this.deadTimer -= dt;
        if (this.deadTimer <= 0) {
          this._respawnAtActiveSpawn();
        }
        return;
      }

      if (this.state === S.KISS_CUTSCENE) {
        G.Entities.stepWorldEntities(this.world, dt);
        this.kissTimer += dt;
        this.kissHeartEmit += dt;
        if (this.kissHeartEmit >= 0.18) {
          this.kissHeartEmit = 0;
          G.Entities.spawnParticles(
            this.world,
            this.world.goal.x + 8 + (Math.random() * 20 - 10),
            this.world.goal.y - 12,
            2,
            {
              kind: 'heart',
              colors: ['#a855f7', '#c084fc', '#e9d5ff', '#ffd166'],
              speedMin: 20,
              speedMax: 55,
              angleMin: -Math.PI * 0.85,
              angleMax: -Math.PI * 0.15,
              gravity: -15,
              lifeMin: 0.65,
              lifeMax: 1.15,
            }
          );
        }
        if (this.kissTimer >= 1.65) {
          this._showVictoryModal();
        }
        return;
      }

      // STATE: PLAYING
      const stepInput = this.input.consumeStepInput();
      G.Entities.stepWorldEntities(
        this.world,
        dt,
        () => {
          this.audio.playCrumble();
        },
        this.player
      );

      const events = G.Physics.stepPlayerPhysics(this.player, this.world, stepInput, dt);

      if (this.player.hasMoved) {
        this.timer += dt;
      }

      const trailColors =
        this.selectedChar === 'lis'
          ? ['#a855f7', '#c084fc', '#e9d5ff']
          : ['#0f0c14', '#262133', '#475569'];

      if (events.jumped) {
        this.audio.playJump();
        this._vibrate(8);
        G.Entities.spawnParticles(
          this.world,
          this.player.x + this.player.w * 0.5,
          this.player.y + this.player.h,
          5,
          {
            colors: trailColors,
            speedMin: 20,
            speedMax: 65,
            angleMin: -Math.PI,
            angleMax: 0,
            gravity: 160,
            lifeMin: 0.15,
            lifeMax: 0.3,
            size: 2,
          }
        );
      }

      if (events.doubleJumped) {
        this.audio.playDoubleJump();
        this._vibrate(10);
        G.Entities.spawnParticles(
          this.world,
          this.player.x + this.player.w * 0.5,
          this.player.y + this.player.h,
          9,
          {
            kind: this.selectedChar === 'lis' ? 'heart' : 'pixel',
            colors: trailColors,
            speedMin: 35,
            speedMax: 95,
            gravity: 120,
            lifeMin: 0.18,
            lifeMax: 0.36,
            size: 3,
          }
        );
      }

      if (events.wallJumped) {
        this.audio.playWallJump();
        this._vibrate(12);
        G.Entities.spawnParticles(
          this.world,
          this.player.x + this.player.w * 0.5,
          this.player.y + this.player.h * 0.6,
          8,
          {
            colors: trailColors,
            speedMin: 35,
            speedMax: 110,
            gravity: 180,
            lifeMin: 0.15,
            lifeMax: 0.32,
            size: 3,
          }
        );
      }

      if (events.dashed) {
        this.audio.playDash();
        this._vibrate(14);
        this.world.shakeTime = 0.06;
        this.world.shakeMag = 1.5;
        G.Entities.spawnParticles(
          this.world,
          this.player.x + this.player.w * 0.5,
          this.player.y + this.player.h * 0.5,
          12,
          {
            colors: trailColors,
            speedMin: 40,
            speedMax: 130,
            gravity: 60,
            lifeMin: 0.16,
            lifeMax: 0.34,
            size: 3,
          }
        );
      }

      if (events.wallSliding && Math.random() < 0.32) {
        const wx = this.player.wallDir > 0 ? this.player.x + this.player.w : this.player.x;
        G.Entities.spawnParticles(this.world, wx, this.player.y + 16, 1, {
          colors: trailColors,
          speedMin: 8,
          speedMax: 30,
          gravity: 90,
          lifeMin: 0.12,
          lifeMax: 0.22,
          size: 2,
        });
      }

      if (events.landed) {
        this.audio.playLand();
        G.Entities.spawnParticles(
          this.world,
          this.player.x + this.player.w * 0.5,
          this.player.y + this.player.h,
          4,
          {
            colors: ['#e2e8f0', '#cbd5e1'],
            speedMin: 15,
            speedMax: 55,
            angleMin: -Math.PI,
            angleMax: 0,
            gravity: 180,
            lifeMin: 0.12,
            lifeMax: 0.25,
            size: 2,
          }
        );
      }

      if (events.springBounced) {
        this.audio.playSpring();
        this._vibrate(16);
        this.world.shakeTime = 0.08;
        this.world.shakeMag = 2;
        G.Entities.spawnParticles(
          this.world,
          this.player.x + this.player.w * 0.5,
          this.player.y + this.player.h,
          9,
          {
            colors: ['#ffd166', '#ff4d8d', '#ffffff'],
            speedMin: 40,
            speedMax: 120,
            gravity: 220,
            size: 3,
          }
        );
      }

      if (events.collectedHeart) {
        this.audio.playHeart();
        G.Entities.spawnParticles(
          this.world,
          events.collectedHeart.x + 16,
          events.collectedHeart.y + 16,
          10,
          {
            kind: 'heart',
            colors: ['#a855f7', '#c084fc', '#f3e8ff'],
            speedMin: 35,
            speedMax: 100,
            gravity: -20,
            lifeMin: 0.35,
            lifeMax: 0.7,
          }
        );
      }

      if (events.hitCheckpoint) {
        this.audio.playCheckpoint();
        this.world.activeSpawn = {
          x: events.hitCheckpoint.spawnX,
          y: events.hitCheckpoint.spawnY,
        };
        G.Entities.spawnParticles(
          this.world,
          events.hitCheckpoint.x + 16,
          events.hitCheckpoint.y,
          10,
          {
            colors: ['#ff4d8d', '#ffd166', '#5eead4'],
            speedMin: 40,
            speedMax: 110,
            gravity: 140,
            size: 3,
          }
        );
      }

      // Subtle sprint foot dust
      if (this.player.onGround && Math.abs(this.player.vx) > 150) {
        this.stepDustTimer += dt;
        if (this.stepDustTimer >= 0.09) {
          this.stepDustTimer = 0;
          G.Entities.spawnParticles(
            this.world,
            this.player.x + this.player.w * 0.5 - this.player.facing * 6,
            this.player.y + this.player.h - 2,
            2,
            {
              colors: ['#ffffffaa', '#ffd1e3aa'],
              speedMin: 10,
              speedMax: 35,
              angleMin: -Math.PI,
              angleMax: -0.2,
              gravity: 40,
              lifeMin: 0.14,
              lifeMax: 0.24,
              size: 2,
            }
          );
        }
      }

      if (events.died) {
        this._triggerDeath();
        return;
      }

      if (events.reachedGoal) {
        this._triggerKissVictory();
        return;
      }

      this.renderer.updateCamera(this.player, this.world, dt);
    }

    _loop(timestamp) {
      if (!this._lastTs) this._lastTs = timestamp;
      const frameDt = Math.max(0, Math.min(G.CONSTANTS.MAX_FRAME_DT, (timestamp - this._lastTs) / 1000));
      this._lastTs = timestamp;

      this._accumulator += frameDt;
      const fixedDt = G.CONSTANTS.FIXED_DT;
      while (this._accumulator >= fixedDt) {
        this._stepFixed(fixedDt);
        this._accumulator -= fixedDt;
      }

      const lv = G.LEVELS[this.levelIndex];
      this.renderer.render({
        world: this.world,
        player: this.player,
        selectedChar: this.selectedChar,
        partnerChar: this.partnerChar,
        lisSkin: this.lisSkin,
        state: this.state,
        timer: this.timer,
        kissTimer: this.kissTimer,
        levelIndex: this.levelIndex,
        totalLevels: G.LEVELS.length,
        bestTime: this.records.bestTimes[lv.id],
        muted: this.audio.muted,
      });

      requestAnimationFrame(this._loop);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    G.app = new LisGameApp();
  });
})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));

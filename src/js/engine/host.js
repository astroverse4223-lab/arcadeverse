/**
 * GameHost — mounts a game module, owns its canvas, HUD, pause/ready/result
 * overlays, recording, and the hand-off to the run-scoring systems.
 *
 * Game module contract:
 *   export const config = { width, height, music, pixel, hud: [...] }
 *   export function create(api) -> { update(dt), draw(ctx), destroy?(), pointer?(x,y,type) }
 */

import { state, touch } from '../core/store.js';
import { bus, EV } from '../core/bus.js';
import { onTick } from '../core/ticker.js';
import { ParticleSystem, shake as shakeScreen, flash, floatText, toast } from '../core/fx.js';
import { sfx, playMusic, stopMusic, duckMusic, setMusicIntensity } from '../core/audio.js';
import * as Input from '../core/input.js';
import { el, clear, clamp, formatNumber, formatTime, mulberry32, hashString, dayKey } from '../core/util.js';
import { GAME_MAP, modeName } from '../data/games.js';
import { startRun, finishRun } from '../systems/runs.js';
import { markSeasonParticipation } from '../systems/rewards.js';
import { screenshot, toggleClip, updateIndicator, isRecording } from './recorder.js';
import { getBoard } from '../systems/leaderboard.js';
import { TouchControls } from './touch.js';

const DEFAULT_SIZE = { width: 960, height: 600 };

export class GameHost {
  constructor(root, gameId, { mode = null, onExit = () => {} } = {}) {
    this.root = root;
    this.gameId = gameId;
    this.meta = GAME_MAP[gameId];
    this.mode = mode || this.meta?.modes?.[0]?.id || 'classic';
    this.onExit = onExit;

    this.module = null;
    this.game = null;
    this.config = { ...DEFAULT_SIZE };
    this.running = false;
    this.paused = false;
    this.finished = false;
    this.phase = 'loading';       // loading | ready | playing | paused | over

    this.score = 0;
    this.stats = {};
    this.combo = 0;
    this.bestCombo = 0;
    this.flawless = true;
    this.elapsed = 0;
    this.startedAt = 0;

    this.particles = new ParticleSystem(1200);
    this.unsubTick = null;
    this.hudNodes = new Map();
    this.destroyed = false;
  }

  /* ---------------------------------------------------------------- *
   * Mount                                                             *
   * ---------------------------------------------------------------- */

  async mount() {
    this.buildDom();
    try {
      this.module = await this.meta.load();
    } catch (err) {
      console.error(`[host] failed to load ${this.gameId}`, err);
      this.showError(err);
      return;
    }
    this.config = { ...DEFAULT_SIZE, ...(this.module.config || {}) };
    this.resize();
    window.addEventListener('resize', this.boundResize = () => this.resize());
    // The screen is not in the document yet when mount() runs, so the first
    // measurement is meaningless. Watch the stage instead of guessing.
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.stage);
    // The loop has to run before the game starts so the ready overlay can
    // respond to Space/Escape and so the canvas is not left blank.
    this.unsubTick = onTick((dt) => this.tick(dt), 0);
    this.showReady();
  }

  buildDom() {
    clear(this.root);

    this.canvas = el('canvas#game-canvas');
    this.c2d = this.canvas.getContext('2d', { alpha: false, desynchronized: true });

    this.hudBar = el('div.gh-stats');
    this.titleNode = el('div.gh-title', { text: this.meta?.name ?? this.gameId });
    this.modeChip = el('span.chip.n1', { text: modeName(this.gameId, this.mode) });

    const bar = el('div.gh-bar', null, [
      el('button.btn.small.ghost', { onclick: () => this.exit(), 'aria-label': 'Back to library' }, ['←']),
      this.titleNode,
      this.modeChip,
      this.hudBar,
      el('button.btn.tiny.ghost', { onclick: () => this.doScreenshot(), 'data-tip': 'Screenshot' }, ['📸']),
      el('button.btn.tiny.ghost', { onclick: () => this.doRecord(), 'data-tip': 'Record clip' }, ['🎬']),
      el('button.btn.tiny.ghost', { onclick: () => this.togglePause(), 'data-tip': 'Pause (Esc)' }, ['⏸']),
    ]);

    this.stage = el('div.gh-stage', null, [
      el('div.cabinet', { class: state.settings.graphics === 'low' ? 'plain' : '' }, [this.canvas]),
    ]);

    this.overlayHost = el('div');
    this.root.append(bar, this.stage, this.overlayHost);
  }

  showError(err) {
    this.setOverlay(el('div.panel', null, [
      el('h2', { text: 'Failed to load' }),
      el('p.dim', { text: String(err?.message || err) }),
      el('div.modal-actions', null, [
        el('button.btn.primary', { onclick: () => this.exit() }, ['Back']),
      ]),
    ]));
  }

  /* ---------------------------------------------------------------- *
   * Canvas sizing                                                     *
   * ---------------------------------------------------------------- */

  pixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    if (state.settings.graphics === 'low') return 1;
    if (state.settings.graphics === 'medium') return Math.min(dpr, 1.5);
    return clamp(dpr, 1, 2);
  }

  resize() {
    if (!this.canvas) return;
    const { width: W, height: H } = this.config;
    const rect = this.stage.getBoundingClientRect();
    const pad = 34;
    const scale = Math.max(0.2, Math.min((rect.width - pad) / W, (rect.height - pad) / H));

    this.canvas.style.width = `${Math.floor(W * scale)}px`;
    this.canvas.style.height = `${Math.floor(H * scale)}px`;

    const pr = this.pixelRatio();
    const bw = Math.floor(W * pr);
    const bh = Math.floor(H * pr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    this.c2d.setTransform(pr, 0, 0, pr, 0, 0);
    this.c2d.imageSmoothingEnabled = !state.settings.pixelMode && !this.config.pixel;
    this.game?.resize?.(W, H);
  }

  /**
   * Mouse position in the game's logical coordinate space.
   * The canvas rect is cached per frame — games read this several times a
   * frame and getBoundingClientRect forces layout.
   */
  pointer() {
    const rect = this.cachedRect || (this.cachedRect = this.canvas.getBoundingClientRect());
    const { width: W, height: H } = this.config;
    return {
      x: ((Input.mouse.x - rect.left) / Math.max(1, rect.width)) * W,
      y: ((Input.mouse.y - rect.top) / Math.max(1, rect.height)) * H,
      down: Input.mouse.down,
      justDown: Input.mouse.justDown,
      justUp: Input.mouse.justUp,
      inside: Input.mouse.x >= rect.left && Input.mouse.x <= rect.right && Input.mouse.y >= rect.top && Input.mouse.y <= rect.bottom,
      wheel: Input.mouse.wheel,
    };
  }

  /* ---------------------------------------------------------------- *
   * Overlays                                                          *
   * ---------------------------------------------------------------- */

  /**
   * Mount the game's declared touch scheme over the stage. Games without a
   * `touch` config are pointer-driven already and need no overlay.
   */
  mountTouchControls() {
    this.touch?.destroy();
    this.touch = null;
    const scheme = this.module?.config?.touch;
    if (!scheme) return;
    if (!TouchControls.shouldShow(scheme)) {
      // Still enable flick gestures for mouse users who prefer dragging.
      this.touch = new TouchControls(this.stage, { swipe: scheme.swipe });
      return;
    }
    this.touch = new TouchControls(this.stage, scheme);

    // Wide games are unplayable in portrait on a phone; nudge, don't block.
    if (scheme.landscape !== false && this.config.width > this.config.height) {
      this.checkOrientation();
      window.addEventListener('orientationchange', this.boundOrient = () => setTimeout(() => this.checkOrientation(), 250));
      window.addEventListener('resize', this.boundOrient);
    }
  }

  checkOrientation() {
    if (!this.stage) return;
    const portrait = window.innerHeight > window.innerWidth;
    const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 560;
    const show = portrait && smallScreen && !this.dismissedRotate;
    if (show && !this.rotateHint) {
      // A banner, not a curtain: it must never sit between a thumb and the
      // on-screen controls.
      this.rotateHint = el('div.rotate-hint', null, [
        el('span.glyph', { text: '📱' }),
        el('span', { text: 'Rotate for a bigger view' }),
        el('button.rotate-dismiss', {
          'aria-label': 'Dismiss',
          onclick: () => { this.rotateHint?.remove(); this.rotateHint = null; this.dismissedRotate = true; },
        }, ['✕']),
      ]);
      this.stage.appendChild(this.rotateHint);
    } else if (!show && this.rotateHint) {
      this.rotateHint.remove();
      this.rotateHint = null;
    }
  }

  setOverlay(content) {
    clear(this.overlayHost);
    // Controls must not sit on top of a ready/pause/result overlay.
    if (this.touch?.root) this.touch.root.style.display = content ? 'none' : '';
    if (!content) return;
    this.overlayHost.appendChild(el('div.gh-overlay', null, [content]));
  }

  showReady() {
    this.phase = 'ready';
    const gs = state.stats.byGame[this.gameId];
    const best = gs?.bestByMode?.[this.mode] ?? gs?.best ?? 0;
    const modes = this.meta.modes || [];

    const modeGrid = el('div.modes', null, modes.map((m) =>
      el(`button.mode-btn${m.id === this.mode ? '.selected' : ''}`, {
        onclick: () => { sfx('click'); this.mode = m.id; this.modeChip.textContent = m.name; this.showReady(); },
      }, [el('b', { text: m.name }), el('small', { text: m.desc })])
    ));

    this.setOverlay(el('div.panel', null, [
      el('h2', { text: this.meta.name }),
      el('p.dim', { text: this.meta.desc }),
      best > 0 ? el('div.mt-sm', null, [
        el('span.chip.gold', { text: `Best ${this.meta.scoreLabel || 'Score'}: ${formatNumber(best)}` }),
      ]) : null,
      modes.length > 1 ? el('div.section-title', null, [el('h2', { text: 'Mode' }), el('div.rule')]) : null,
      modes.length > 1 ? modeGrid : null,
      el('p.dim.mt', { text: this.meta.controls }),
      el('div.modal-actions', null, [
        el('button.btn.ghost', { onclick: () => this.exit() }, ['Back']),
        el('button.btn.primary.huge', { onclick: () => this.begin() }, ['Start', el('span.kbd-hint', { text: 'Space' })]),
      ]),
    ]));

    this.awaitingStart = true;
  }

  showPause() {
    this.setOverlay(el('div.panel', null, [
      el('h2', { text: 'Paused' }),
      el('p.dim', { text: this.meta.controls }),
      el('div.result-rows', null, [
        row('Score', formatNumber(this.score)),
        row('Time', formatTime(this.elapsed)),
        row('Best combo', `${this.bestCombo}×`),
      ]),
      el('div.modal-actions', null, [
        el('button.btn.ghost', { onclick: () => this.exit() }, ['Quit']),
        el('button.btn.ghost', { onclick: () => this.restart() }, ['Restart']),
        el('button.btn.primary', { onclick: () => this.togglePause() }, ['Resume']),
      ]),
    ]));
  }

  showResults(summary) {
    const label = this.meta.scoreLabel || 'Score';
    const board = getBoard(this.gameId, { scope: 'local', limit: 3 });

    this.setOverlay(el('div.panel', null, [
      el('h2', { text: summary.won ? 'Victory' : 'Game Over' }),
      el('div.big-score', { text: this.meta.scoreLabel === 'Time' ? formatTime(summary.score) : formatNumber(summary.score) }),
      el('div.dim', { text: label }),
      summary.isRecord ? el('div.new-record', { text: 'New Personal Record' }) : null,
      el('div.result-rows', null, [
        row('Time survived', formatTime(summary.duration)),
        summary.bestCombo ? row('Best combo', `${summary.bestCombo}×`) : null,
        row('XP earned', `+${formatNumber(summary.xp)}`),
        row('Coins earned', `+${formatNumber(summary.coins)}`),
        summary.rank ? row('Local rank', `#${summary.rank}`) : null,
        summary.globalRank ? row('Global rank', `#${summary.globalRank}`) : null,
        summary.flawless ? row('Flawless', 'Yes ✨') : null,
        ...(summary.extra ? Object.entries(summary.extra).map(([k, v]) => row(k, String(v))) : []),
      ].filter(Boolean)),
      board.length ? el('div.dim', {
        style: { fontSize: '.8rem' },
        text: `Your top ${board.length}: ${board.map((b) => formatNumber(b.score)).join(' · ')}`,
      }) : null,
      el('div.modal-actions', null, [
        el('button.btn.ghost', { onclick: () => this.exit() }, ['Library']),
        el('button.btn.ghost', { onclick: () => this.showReady() }, ['Change mode']),
        el('button.btn.primary', { onclick: () => this.restart() }, ['Play again', el('span.kbd-hint', { text: 'R' })]),
      ]),
    ]));
  }

  /* ---------------------------------------------------------------- *
   * Lifecycle                                                         *
   * ---------------------------------------------------------------- */

  begin() {
    this.awaitingStart = false;
    this.setOverlay(null);
    this.score = 0;
    this.stats = {};
    this.combo = 0;
    this.bestCombo = 0;
    this.flawless = true;
    this.elapsed = 0;
    this.finished = false;
    this.paused = false;
    this.phase = 'playing';
    this.particles.clear();
    clear(this.hudBar);
    this.hudNodes.clear();

    this.runToken = startRun(this.gameId, this.mode);
    this.game?.destroy?.();

    const api = this.makeApi();
    this.game = this.module.create(api);
    this.resize();
    this.game.init?.();

    this.mountTouchControls();

    const track = this.config.music || state.equipped.music || 'neon-drive';
    playMusic(track, { intensity: 0.9 });

    document.body.classList.toggle('pixel-mode', !!(this.config.pixel || state.settings.pixelMode));

    if (!this.unsubTick) this.unsubTick = onTick((dt) => this.tick(dt), 0);
    bus.emit(EV.GAME_START, { gameId: this.gameId, mode: this.mode });
    // "Play during the <event>" — the seasonal achievements were unreachable
    // because nothing ever recorded participation.
    markSeasonParticipation();
    sfx('confirm');
  }

  restart() {
    sfx('click');
    this.begin();
  }

  togglePause(force) {
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    const next = force ?? !this.paused;
    if (next === this.paused) return;
    this.paused = next;
    this.phase = next ? 'paused' : 'playing';
    if (next) {
      sfx('back');
      this.showPause();
      setMusicIntensity(0.35);
    } else {
      sfx('click');
      this.setOverlay(null);
      setMusicIntensity(0.9);
    }
  }

  exit() {
    sfx('back');
    this.destroy();
    this.onExit();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.phase === 'playing' && this.elapsed > 3) this.finish({ won: false, aborted: true });
    this.unsubTick?.();
    this.unsubTick = null;
    this.game?.destroy?.();
    this.game = null;
    this.touch?.destroy();
    this.touch = null;
    this.rotateHint?.remove();
    this.rotateHint = null;
    this.observer?.disconnect();
    if (this.boundOrient) {
      window.removeEventListener('orientationchange', this.boundOrient);
      window.removeEventListener('resize', this.boundOrient);
    }
    window.removeEventListener('resize', this.boundResize);
    document.body.classList.remove('pixel-mode');
    stopMusic();
  }

  /* ---------------------------------------------------------------- *
   * Frame                                                             *
   * ---------------------------------------------------------------- */

  tick(dt) {
    if (this.destroyed) return;
    this.cachedRect = null;
    updateIndicator();

    if (this.awaitingStart) {
      if (Input.pressed('action') || Input.pressed('pause')) {
        if (Input.pressed('pause')) this.exit();
        else this.begin();
      }
      return;
    }
    if (this.phase === 'over') {
      if (Input.pressed('restart')) this.restart();
      if (Input.pressed('pause')) this.exit();
      return;
    }
    if (!this.game) return;

    // Games that read typed text must not lose letters to shortcuts — the
    // default pause binding includes "P", which made it impossible to type
    // that letter. In text mode only Escape pauses.
    // Screenshot and clip keys are owned by the global handler in app.js;
    // handling them here as well fired them twice per press.
    if (this.config.textInput ? Input.keyPressed('Escape') : Input.pressed('pause')) this.togglePause();

    if (!this.paused) {
      this.elapsed += dt;
      try {
        this.game.update(dt);
      } catch (err) {
        console.error(`[host] ${this.gameId} update threw`, err);
        this.finish({ won: false, error: true });
        return;
      }
      this.particles.update(dt);
    }

    const { width: W, height: H } = this.config;
    const ctx = this.c2d;
    ctx.save();
    ctx.fillStyle = '#05040c';
    ctx.fillRect(0, 0, W, H);
    try {
      this.game.draw(ctx);
    } catch (err) {
      console.error(`[host] ${this.gameId} draw threw`, err);
    }
    this.particles.draw(ctx);
    ctx.restore();

    this.syncHud();
  }

  syncHud() {
    const entries = [['Score', formatNumber(this.score)], ...Object.entries(this.stats)];
    for (const [key, value] of entries) {
      let node = this.hudNodes.get(key);
      if (!node) {
        const v = el('span.v', { text: String(value) });
        node = el('div.gh-stat', null, [el('span.k', { text: key }), v]);
        node.__value = v;
        this.hudNodes.set(key, node);
        this.hudBar.appendChild(node);
      }
      if (node.__value.textContent !== String(value)) {
        node.__value.textContent = String(value);
        node.classList.remove('flash');
        void node.offsetWidth;
        node.classList.add('flash');
      }
    }
  }

  /* ---------------------------------------------------------------- *
   * Finishing                                                         *
   * ---------------------------------------------------------------- */

  finish(opts = {}) {
    if (this.finished) return;
    this.finished = true;
    this.phase = 'over';
    this.paused = true;

    const summary = finishRun({
      gameId: this.gameId,
      mode: this.mode,
      score: opts.score ?? this.score,
      duration: this.elapsed,
      won: opts.won,
      flawless: this.flawless && this.elapsed > 5,
      bestCombo: this.bestCombo,
      lowerIsBetter: !!this.config.lowerIsBetter,
      accuracy: opts.accuracy,
      reaction: opts.reaction,
      extra: opts.extra,
      rewardMultiplier: opts.rewardMultiplier,
    });

    if (opts.aborted) return;

    duckMusic(0.6, 1400);
    setMusicIntensity(0.4);
    sfx(opts.won ? 'win' : 'gameover');
    this.showResults(summary);
  }

  /* ---------------------------------------------------------------- *
   * Capture                                                           *
   * ---------------------------------------------------------------- */

  async doScreenshot() {
    await screenshot(this.canvas, `${this.gameId}`);
  }

  async doRecord() {
    await toggleClip(this.canvas, {
      mode: state.settings.clipFormat === 'gif' ? 'gif' : 'video',
      name: this.gameId,
      maxSeconds: 30,
    });
    updateIndicator();
  }

  /* ---------------------------------------------------------------- *
   * API handed to game modules                                        *
   * ---------------------------------------------------------------- */

  makeApi() {
    const host = this;
    const { width: W, height: H } = this.config;
    const style = getComputedStyle(document.documentElement);
    const colors = {
      n1: style.getPropertyValue('--neon-1').trim() || '#00e5ff',
      n2: style.getPropertyValue('--neon-2').trim() || '#ff2fd0',
      n3: style.getPropertyValue('--neon-3').trim() || '#b4ff39',
      gold: style.getPropertyValue('--gold').trim() || '#ffc93c',
      danger: style.getPropertyValue('--danger').trim() || '#ff4d6d',
      ok: style.getPropertyValue('--ok').trim() || '#34e5a1',
      text: style.getPropertyValue('--text-0').trim() || '#ffffff',
      dim: style.getPropertyValue('--text-2').trim() || '#8983b5',
      bg: '#05040c',
    };

    // Daily / puzzle modes need a reproducible stream.
    const seeded = this.mode === 'daily' || this.mode === 'puzzle';
    const rng = seeded ? mulberry32(hashString(`${this.gameId}|${dayKey()}`)) : Math.random;

    return {
      W, H, width: W, height: H,
      canvas: this.canvas,
      mode: this.mode,
      colors,
      rng,
      equipped: state.equipped,
      settings: state.settings,
      assist: state.settings.difficultyAssist || 0,
      particles: this.particles,
      theme: document.documentElement.dataset.theme,
      /** True when on-screen controls are showing, so games can adapt hints. */
      get touch() { return !!host.touch?.root; },

      get elapsed() { return host.elapsed; },
      get score() { return host.score; },
      get combo() { return host.combo; },
      get paused() { return host.paused; },

      input: {
        down: Input.down,
        pressed: Input.pressed,
        released: Input.released,
        axis: Input.axis,
        keyDown: Input.keyDown,
        keyPressed: Input.keyPressed,
        anyPressed: Input.anyPressed,
        typed: Input.takeTyped,
        rumble: Input.rumble,
        get mouse() { return host.pointer(); },
      },

      setScore(v) { host.score = Math.max(0, Math.round(v)); },
      addScore(v) { host.score = Math.max(0, Math.round(host.score + v)); return host.score; },
      setStat(key, value) { host.stats[key] = value; },
      clearStats() { host.stats = {}; clear(host.hudBar); host.hudNodes.clear(); },

      comboHit(amount = 1) {
        host.combo += amount;
        host.bestCombo = Math.max(host.bestCombo, host.combo);
        return host.combo;
      },
      comboBreak() { host.combo = 0; },
      tookDamage() { host.flawless = false; },

      sfx,
      music: (track, opts) => playMusic(track, opts),
      musicIntensity: setMusicIntensity,
      duck: duckMusic,

      shake: (level = 1) => shakeScreen(level),
      flash: (color) => flash(color),
      float: (txt, x, y, color) => {
        const rect = host.canvas.getBoundingClientRect();
        floatText(txt, rect.left + (x / W) * rect.width, rect.top + (y / H) * rect.height, color);
      },
      toast,

      gameOver: (opts = {}) => host.finish({ won: false, ...opts }),
      win: (opts = {}) => host.finish({ won: true, ...opts }),
      pause: () => host.togglePause(true),

      /** Per-game persistent blob (upgrades, campaign progress, settings). */
      load: (fallback = {}) => {
        state.gameData ??= {};
        return { ...fallback, ...(state.gameData[host.gameId] || {}) };
      },
      save: (data) => {
        state.gameData ??= {};
        state.gameData[host.gameId] = { ...(state.gameData[host.gameId] || {}), ...data };
        touch('gamedata');
      },
    };
  }
}

function row(k, v) {
  return el('div.result-row', null, [el('span', { text: k }), el('b', { text: v })]);
}

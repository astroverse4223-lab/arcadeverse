/** Type Storm — words, sentences, code snippets and a falling-word survival mode. */

import { text, roundRect, bar, circle } from '../engine/draw.js';
import { bump, best } from '../systems/achievements.js';
import { state, touch } from '../core/store.js';
import { clamp, rand, randInt, pick, shuffle, TAU } from '../core/util.js';

export const config = { width: 940, height: 620, music: 'chill-zen', textInput: true,
  touch: { keyboard: true, hint: 'Tap the box to open your keyboard' },
};

const WORDS = ('the of and to in is you that it he was for on are as with his they at be this have from one had by hot word but what some we can out other were all there when up use your how said an each she which do their time if will way about many then them would write like so these her long make thing see him two has look more day could go come did my sound no most number who over know water than call first people may down side been now find any new work part take get place made live where after back little only round man year came show every good me give our under name very through just form much great think say help low line before turn cause same mean differ move right boy old too does tell sentence set three want air well also play small end put home read hand port large spell add even land here must big high such follow act why ask men change went light kind off need house picture try us again animal point mother world near build self earth father').split(' ');

const SENTENCES = [
  'The quick brown fox jumps over the lazy dog.',
  'Pack my box with five dozen liquor jugs.',
  'How vexingly quick daft zebras jump!',
  'Arcade cabinets glow softly in the dark corner of the room.',
  'A single quarter buys three minutes of pure adrenaline.',
  'The high score table remembers everything you have ever done.',
  'Neon signs flicker while the rain paints the pavement gold.',
  'Every pixel on this screen was placed there on purpose.',
  'Practice makes the difference between luck and skill.',
  'One more game, you tell yourself, knowing it never is.',
];

const CODE = [
  'const total = items.reduce((sum, x) => sum + x.value, 0);',
  'function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }',
  'for (let i = 0; i < arr.length; i++) { process(arr[i]); }',
  'if (!user?.permissions.includes("admin")) throw new Error("nope");',
  'export default class Renderer extends EventEmitter {}',
  'await Promise.all(urls.map((u) => fetch(u).then((r) => r.json())));',
  'const [state, setState] = useState({ loading: true, data: null });',
  'SELECT id, name FROM players WHERE score > 1000 ORDER BY score DESC;',
  'git rebase --interactive origin/main --autosquash',
  'ctx.drawImage(sprite, x | 0, y | 0, w, h);',
];

export function create(api) {
  const survival = api.mode === 'survival';
  const source = api.mode === 'code' ? CODE : api.mode === 'sentences' ? SENTENCES : null;

  let target, typed, startedAt, correctChars, totalChars, errors, timeLeft;
  let falling, spawnTimer, lives, activeWord, ended, wpmHistory;
  let layout = null;
  let errorFlash = 0;

  typed = '';
  startedAt = 0;
  correctChars = 0;
  totalChars = 0;
  errors = 0;
  timeLeft = 60;
  falling = [];
  spawnTimer = 0.6;
  lives = 5;
  activeWord = null;
  ended = false;
  wpmHistory = [];

  if (!survival) nextTarget();

  function nextTarget() {
    target = source ? pick(source) : shuffle(WORDS).slice(0, 12).join(' ');
    typed = '';
    layout = null;      // recomputed on the next draw
  }

  /**
   * Lay the passage out with word-aware wrapping.
   *
   * Wrapping per character split words across lines, which is exactly what a
   * typing test must not do — you read the next word, not the next glyph.
   * Cached because the metrics only change when the passage or width does.
   */
  function buildLayout(ctx, boxX, boxY, boxW) {
    const cells = [];
    const lineHeight = 30;
    let x = boxX;
    let y = boxY;

    // Keep the trailing space with its word so the break lands between words.
    const chunks = target.match(/\S+\s*/g) || [target];
    let index = 0;

    for (const chunk of chunks) {
      const word = chunk.replace(/\s+$/, '');
      const wordWidth = ctx.measureText(word).width;
      if (x > boxX && x + wordWidth > boxX + boxW) {
        x = boxX;
        y += lineHeight;
      }
      for (const ch of chunk) {
        const w = ctx.measureText(ch).width;
        cells.push({ ch, x, y, w, i: index++ });
        x += w;
      }
    }
    return { cells, width: boxW, lineHeight };
  }

  function wpm() {
    const minutes = Math.max(1 / 60, (performance.now() - startedAt) / 60000);
    return startedAt ? Math.round((correctChars / 5) / minutes) : 0;
  }

  function accuracy() {
    return totalChars ? Math.round((correctChars / totalChars) * 100) : 100;
  }

  function finish() {
    if (ended) return;
    ended = true;
    const finalWpm = wpm();
    const acc = accuracy();
    best('typingBestWpm', finalWpm);
    state.stats.typing.bestWpm = Math.max(state.stats.typing.bestWpm || 0, finalWpm);
    state.stats.typing.accuracy = acc;
    touch('typing');
    if (finalWpm >= 100) bump('typing100');
    api.win({
      score: finalWpm,
      extra: { WPM: finalWpm, Accuracy: `${acc}%`, Errors: errors },
    });
  }

  function typeChar(ch) {
    if (!startedAt) startedAt = performance.now();

    if (survival) {
      typeSurvival(ch);
      return;
    }

    if (ch === '\b') {
      if (typed.length) typed = typed.slice(0, -1);
      return;
    }
    if (ch === '\n') return;

    const expected = target[typed.length];
    totalChars++;
    if (ch === expected) {
      correctChars++;
      typed += ch;
      api.sfx('type');
      api.comboHit();
      api.addScore(10 + api.combo);
      if (typed.length >= target.length) {
        api.sfx('confirm');
        api.addScore(300);
        api.particles.burst(api.W / 2, api.H * 0.45, 24, { color: api.colors.n3, speedMax: 220, glow: true });
        nextTarget();
      }
    } else {
      errors++;
      errorFlash = 0.45;
      api.comboBreak();
      api.sfx('wrong');
      api.shake(0.6);
    }
  }

  function typeSurvival(ch) {
    if (ch === '\b' || ch === '\n') return;
    if (!activeWord) {
      activeWord = falling.find((w) => w.word[0] === ch && !w.dead) || null;
      if (!activeWord) { errors++; totalChars++; api.sfx('wrong'); api.comboBreak(); return; }
      activeWord.progress = 0;
    }
    totalChars++;
    if (activeWord.word[activeWord.progress] === ch) {
      activeWord.progress++;
      correctChars++;
      api.sfx('type');
      if (activeWord.progress >= activeWord.word.length) {
        api.addScore(activeWord.word.length * 25 * (1 + api.comboHit() * 0.05));
        api.particles.burst(activeWord.x, activeWord.y, 16, { color: api.colors.n3, speedMax: 200, glow: true });
        activeWord.dead = true;
        activeWord = null;
      }
    } else {
      errors++;
      api.comboBreak();
      api.sfx('wrong');
      activeWord.progress = 0;
      activeWord = null;
    }
  }

  return {
    update(dt) {
      if (ended) return;

      errorFlash = Math.max(0, errorFlash - dt * 2);

      for (const ch of api.input.typed()) typeChar(ch);

      if (!survival) {
        if (startedAt) {
          timeLeft -= dt;
          api.setStat('Time', Math.max(0, Math.ceil(timeLeft)));
          if (timeLeft <= 0) { finish(); return; }
        }
      } else {
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          spawnTimer = clamp(1.6 - api.elapsed * 0.012, 0.35, 1.6);
          const word = pick(WORDS.filter((w) => w.length >= 3));
          falling.push({ word, x: rand(80, api.W - 80), y: -20, speed: rand(26, 44) + api.elapsed * 0.8, progress: 0, dead: false });
        }
        for (const w of falling) {
          if (w.dead) continue;
          w.y += w.speed * dt;
          if (w.y > api.H - 60) {
            w.dead = true;
            if (w === activeWord) activeWord = null;
            lives--;
            api.tookDamage();
            api.comboBreak();
            api.sfx('hurt');
            api.shake(1.5);
            api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
            if (lives <= 0) {
              ended = true;
              const finalWpm = wpm();
              state.stats.typing.bestWpm = Math.max(state.stats.typing.bestWpm || 0, finalWpm);
              touch('typing');
              api.gameOver({ score: finalWpm, extra: { WPM: finalWpm, Accuracy: `${accuracy()}%` } });
              return;
            }
          }
        }
        falling = falling.filter((w) => !w.dead);
        api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
      }

      const w = wpm();
      api.setStat('WPM', w);
      api.setStat('Accuracy', `${accuracy()}%`);
      if (wpmHistory.length === 0 || api.elapsed - wpmHistory[wpmHistory.length - 1].t > 0.5) {
        wpmHistory.push({ t: api.elapsed, v: w });
        if (wpmHistory.length > 80) wpmHistory.shift();
      }
      if (!survival) api.setScore(w);
    },

    draw(ctx) {
      ctx.fillStyle = '#060c16';
      ctx.fillRect(0, 0, api.W, api.H);

      if (survival) {
        for (const w of falling) {
          const isActive = w === activeWord;
          const typedPart = w.word.slice(0, w.progress);
          const rest = w.word.slice(w.progress);
          ctx.font = '700 22px Cascadia Mono, Consolas, monospace';
          const fullW = ctx.measureText(w.word).width;
          const startX = w.x - fullW / 2;

          if (isActive) {
            roundRect(ctx, startX - 8, w.y - 18, fullW + 16, 32, 6);
            ctx.fillStyle = 'rgba(0,229,255,.14)';
            ctx.fill();
          }
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = api.colors.n3;
          ctx.fillText(typedPart, startX, w.y);
          ctx.fillStyle = isActive ? '#fff' : '#c9d4ee';
          ctx.fillText(rest, startX + ctx.measureText(typedPart).width, w.y);
        }
        ctx.fillStyle = 'rgba(255,80,90,.25)';
        ctx.fillRect(0, api.H - 60, api.W, 60);
        text(ctx, 'DANGER LINE', api.W / 2, api.H - 30, { size: 12, color: 'rgba(255,255,255,.45)' });
      } else {
        // Passage with per-character colouring.
        const boxX = 60;
        const boxY = api.H * 0.3;
        const boxW = api.W - 120;
        roundRect(ctx, boxX - 20, boxY - 50, boxW + 40, 200, 12);
        ctx.fillStyle = 'rgba(0,0,0,.4)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(130,180,255,.2)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.font = '600 21px Cascadia Mono, Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const spaceW = ctx.measureText(' ').width;

        if (!layout || layout.width !== boxW) layout = buildLayout(ctx, boxX, boxY - 26, boxW);

        for (const cell of layout.cells) {
          const { ch, x, y, w, i } = cell;
          if (i === typed.length && errorFlash > 0) {
            // Show which key was rejected instead of just refusing to advance.
            ctx.fillStyle = `rgba(255,77,109,${0.25 + errorFlash})`;
            ctx.fillRect(x - 1, y - 2, (w || spaceW) + 2, 28);
          }
          if (i < typed.length) {
            ctx.fillStyle = api.colors.n3;
          } else if (i === typed.length) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(x, y + 26, w || spaceW, 2);
          } else {
            ctx.fillStyle = 'rgba(200,212,238,.45)';
          }
          ctx.fillText(ch, x, y);
        }
      }

      // WPM graph
      if (wpmHistory.length > 2) {
        const gx = 40;
        const gy = api.H - 40;
        const gw = api.W - 80;
        const gh = 50;
        const maxV = Math.max(60, ...wpmHistory.map((p) => p.v));
        ctx.strokeStyle = 'rgba(130,180,255,.5)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        wpmHistory.forEach((p, i) => {
          const px = gx + (i / (wpmHistory.length - 1)) * gw;
          const py = gy - (p.v / maxV) * gh;
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        });
        ctx.stroke();
      }

      text(ctx, `${wpm()} WPM`, api.W / 2, 40, { size: 34, color: api.colors.n1, blur: 16 });
      text(ctx, `${accuracy()}% accuracy  ·  ${errors} errors`, api.W / 2, 70, { size: 12, color: api.colors.dim });
      if (!startedAt) text(ctx, 'Start typing to begin', api.W / 2, api.H - 80, { size: 14, color: api.colors.n3 });
    },
  };
}

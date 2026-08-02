/** Daily challenges, login rewards and the lucky spin wheel. */

import { el, clear, formatNumber, formatTime, TAU, clamp } from '../core/util.js';
import { state } from '../core/store.js';
import { screen, sectionTitle, progressBar, currencyChip, modal, closeModal } from '../ui/common.js';
import { dailySummary, timeUntilReset } from '../systems/challenges.js';
import { loginStatus, claimLogin, LOGIN_REWARDS, canSpin, rollWheel, applySpinResult, WHEEL, activeSeason, SEASON_INFO } from '../systems/rewards.js';
import { GAME_MAP } from '../data/games.js';
import { go } from '../ui/router.js';
import { sfx } from '../core/audio.js';
import { onTick } from '../core/ticker.js';

export function dailyScreen(params = {}) {
  const daily = dailySummary();
  const login = loginStatus();
  const season = activeSeason();

  const countdown = el('span.chip.n1', { text: `Resets in ${formatTime(timeUntilReset())}` });
  const stopTimer = onTick(() => {
    countdown.textContent = `Resets in ${formatTime(timeUntilReset())}`;
  });

  /* ---------- challenges ---------- */
  const challengeCards = daily.challenges.map((c) => {
    const game = c.game ? GAME_MAP[c.game] : null;
    return el(`div.card${c.done ? '' : '.interactive'}`, {
      onclick: () => { if (!c.done && game) go('game', { id: game.id }); },
    }, [
      el('div.row', null, [
        el('div', { text: c.done ? '✅' : (game?.emoji ?? '🎯'), style: { fontSize: '1.7rem' } }),
        el('div.grow', null, [
          el('b', { text: c.text }),
          el('div.dim', { style: { fontSize: '.8rem' }, text: `+${c.xp} XP · +${c.coins} coins` }),
        ]),
        el('span.chip', { text: `${formatNumber(Math.min(c.progress, c.target))}/${formatNumber(c.target)}` }),
      ]),
      el('div.mt-sm', null, [progressBar(clamp(c.progress / c.target, 0, 1))]),
    ]);
  });

  const bonusCard = el('div.card', null, [
    el('div.row', null, [
      el('div', { text: daily.bonus ? '🌟' : '🎁', style: { fontSize: '1.7rem' } }),
      el('div.grow', null, [
        el('b', { text: 'Complete every challenge' }),
        el('div.dim', { style: { fontSize: '.8rem' }, text: '+600 XP · +500 coins · +3 gems' }),
      ]),
      el(`span.chip.${daily.bonus ? 'n3' : 'gold'}`, { text: daily.bonus ? 'Claimed' : `${daily.done}/${daily.total}` }),
    ]),
    el('div.mt-sm', null, [progressBar(daily.done / daily.total, { gold: true })]),
  ]);

  /* ---------- login rewards ---------- */
  const loginGrid = el('div.shop-grid', null, LOGIN_REWARDS.map((r) => {
    const claimed = r.day < login.nextDay || (login.claimedToday && r.day <= login.nextDay);
    const isNext = r.day === login.nextDay && !login.claimedToday;
    return el(`div.card.shop-item${isNext ? '' : ''}`, {
      style: { borderTopColor: isNext ? 'var(--gold)' : 'var(--line)' },
    }, [
      el('div.preview', { text: r.icon }),
      el('div.nm', { text: `Day ${r.day}` }),
      el('div.dim', { style: { fontSize: '.76rem' }, text: [`${r.coins} coins`, `${r.xp} XP`, r.gems ? `${r.gems} gems` : null, r.item ? 'mystery item' : null].filter(Boolean).join(' · ') }),
      isNext
        ? el('button.btn.primary.small', { onclick: doClaim }, ['Claim'])
        : el('span.chip', { text: claimed ? 'Claimed' : 'Locked' }),
    ]);
  }));

  function doClaim() {
    const result = claimLogin();
    if (result) go('daily', {}, { replace: true });
  }

  /* ---------- body ---------- */
  const body = [
    season ? el('div.panel.panel-pad', null, [
      el('div.row', null, [
        el('div', { text: SEASON_INFO[season].icon, style: { fontSize: '2.2rem' } }),
        el('div.grow', null, [
          el('h2', { text: `${SEASON_INFO[season].name} event is live` }),
          el('p.dim', { text: SEASON_INFO[season].blurb }),
        ]),
        el('span.chip.n2', { text: season === 'halloween' ? '2× coins' : '1.25× coins' }),
      ]),
    ]) : null,

    sectionTitle(`Today's challenges — ${daily.done}/${daily.total}`, countdown),
    el('div.game-grid', null, [...challengeCards, bonusCard]),

    sectionTitle('Login streak'),
    el('div.panel.panel-pad', null, [
      el('div.row', null, [
        el('h2', { text: `${login.streak} day streak` }),
        el('div.grow'),
        login.claimedToday
          ? el('span.chip.n3', { text: 'Claimed today' })
          : el('button.btn.primary', { onclick: doClaim }, ['🎁 Claim day ' + login.nextDay]),
      ]),
      el('div.mt', null, [loginGrid]),
    ]),

    sectionTitle('Lucky spin'),
    spinSection(),
  ];

  const node = screen('Daily', 'Fresh challenges, streak rewards and one free spin every day', body, {
    actions: [currencyChip()],
  });
  node.onLeave = () => stopTimer();

  if (params.claim && !login.claimedToday) setTimeout(doClaim, 260);
  if (params.spin && canSpin()) setTimeout(() => openWheel(), 320);

  return node;
}

/* ------------------------------------------------------------------ *
 * Spin wheel                                                          *
 * ------------------------------------------------------------------ */

function spinSection() {
  const available = canSpin();
  return el('div.panel.panel-pad', null, [
    el('div.row', null, [
      el('div', { text: '🎡', style: { fontSize: '2.4rem' } }),
      el('div.grow', null, [
        el('b', { text: available ? 'Your free spin is ready' : 'Already spun today' }),
        el('div.dim', { style: { fontSize: '.85rem' }, text: `${state.spin.total || 0} total spins · prizes up to 2,500 coins` }),
      ]),
      available
        ? el('button.btn.primary', { onclick: () => openWheel() }, ['Spin the wheel'])
        : el('span.chip', { text: 'Back tomorrow' }),
    ]),
  ]);
}

export function openWheel() {
  if (!canSpin()) { sfx('error'); return; }

  const canvas = el('canvas#wheel-canvas', { width: '340', height: '340' });
  const resultNode = el('div.center.mt', { text: 'Give it a spin!' });
  const spinBtn = el('button.btn.primary.huge', { onclick: startSpin }, ['SPIN']);

  // Declared before the modal so the close handler can always reach it.
  let stopTick = null;

  const closeBtn = el('button.btn.ghost', {
    onclick: () => { if (!spinning) closeModal(true); },
  }, ['Close']);

  modal([
    el('h2.center', { text: 'Lucky Spin' }),
    el('div.wheel-wrap', null, [
      el('div.wheel-pointer', { text: '▼' }),
      canvas,
    ]),
    resultNode,
    el('div.modal-actions', null, [
      closeBtn,
      spinBtn,
    ]),
  ], {
    dismissable: false,
    // Without this the animation subscriber survives the modal and keeps
    // spinning — and re-firing — against a canvas that is no longer on screen.
    //
    // Settling the prize here too makes the spin atomic: the wheel is committed
    // the moment it starts turning, so no exit path — Escape, a route change,
    // a reload — can drop the payout and hand back a free spin.
    onClose: () => {
      stopTick?.();
      stopTick = null;
      if (spinning) { spinning = false; applySpinResult(winner); }
    },
  });

  const ctx = canvas.getContext('2d');
  const R = 170;
  const segments = WHEEL.length;
  let angle = 0;
  let spinning = false;
  let velocity = 0;
  let targetAngle = 0;
  let winner = -1;

  function draw() {
    ctx.clearRect(0, 0, 340, 340);
    ctx.save();
    ctx.translate(R, R);
    ctx.rotate(angle);

    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * TAU;
      const a1 = ((i + 1) / segments) * TAU;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R - 6, a0, a1);
      ctx.closePath();
      ctx.fillStyle = WHEEL[i].color;
      ctx.globalAlpha = winner === i && !spinning ? 1 : 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(0,0,0,.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.save();
      ctx.rotate(a0 + (a1 - a0) / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#100818';
      ctx.font = '700 13px Segoe UI, system-ui, sans-serif';
      ctx.fillText(WHEEL[i].label, R - 22, 0);
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, TAU);
    ctx.fillStyle = '#0d0820';
    ctx.fill();
    ctx.strokeStyle = '#ffc93c';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffc93c';
    ctx.font = '700 15px Segoe UI, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SPIN', 0, 0);
    ctx.restore();
  }

  function startSpin() {
    if (spinning) return;
    spinning = true;
    spinBtn.classList.add('disabled');
    closeBtn.classList.add('disabled');   // no closing mid-spin, or the prize is lost
    winner = rollWheel();
    sfx('spin');

    // Land the winning wedge under the pointer at the top (-90°).
    const segAngle = TAU / segments;
    const centre = winner * segAngle + segAngle / 2;
    targetAngle = TAU * 6 - centre - Math.PI / 2;
    const start = angle;
    const duration = 4200;
    const t0 = performance.now();

    stopTick = onTick(() => {
      const t = clamp((performance.now() - t0) / duration, 0, 1);
      // Ease-out quint gives that satisfying slow settle.
      const eased = 1 - (1 - t) ** 5;
      angle = start + (targetAngle - start) * eased;
      draw();
      if (t >= 1) {
        stopTick?.();
        stopTick = null;
        spinning = false;
        closeBtn.classList.remove('disabled');
        const { prize, item } = applySpinResult(winner);
        resultNode.textContent = item ? `${prize.label} — ${item.name}!` : `${prize.label}!`;
        resultNode.className = 'center mt';
        spinBtn.textContent = 'Done';
        spinBtn.classList.remove('disabled');
        spinBtn.onclick = () => { closeModal(true); go('daily', {}, { replace: true }); };
        draw();
      }
    });
  }

  draw();
}

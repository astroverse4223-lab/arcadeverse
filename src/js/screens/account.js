/** Sign in / create an account, and manage the cloud session. */

import { el, formatNumber, relTime } from '../core/util.js';
import { state } from '../core/store.js';
import { screen, sectionTitle, confirmDialog, emptyState } from '../ui/common.js';
import { cloud, isSignedIn, login, register, signOut, pushSave, pullSave, changePassword, deleteAccount } from '../core/cloud.js';
import { toast } from '../core/fx.js';
import { sfx } from '../core/audio.js';
import { go, refresh } from '../ui/router.js';

export function accountScreen() {
  return isSignedIn() ? signedInView() : signedOutView();
}

/* ------------------------------------------------------------------ *
 * Signed out — one form that does both jobs                           *
 * ------------------------------------------------------------------ */

function signedOutView() {
  let mode = 'login';          // 'login' | 'register'

  const username = el('input.input', {
    placeholder: 'username',
    autocomplete: 'username',
    maxlength: '20',
    spellcheck: 'false',
  });
  const password = el('input.input', {
    type: 'password',
    placeholder: 'password',
    autocomplete: 'current-password',
    maxlength: '200',
  });
  const message = el('div.dim.mt-sm', { style: { minHeight: '1.3em', fontSize: '.86rem' } });
  const submit = el('button.btn.primary.block.mt', { text: 'Sign in' });
  const switcher = el('button.btn.ghost.block.mt-sm', { text: 'Create an account instead' });
  const hint = el('div.dim.mt-sm', { style: { fontSize: '.8rem' }, text: '' });

  const setMode = (next) => {
    mode = next;
    const registering = mode === 'register';
    submit.textContent = registering ? 'Create account' : 'Sign in';
    switcher.textContent = registering ? 'I already have an account' : 'Create an account instead';
    password.setAttribute('autocomplete', registering ? 'new-password' : 'current-password');
    hint.textContent = registering
      ? '3–20 characters for the username; at least 8 for the password.'
      : '';
    message.textContent = '';
    message.className = 'dim mt-sm';
    sfx('click');
  };

  switcher.addEventListener('click', () => setMode(mode === 'login' ? 'register' : 'login'));

  async function go_() {
    const u = username.value.trim();
    const p = password.value;
    if (!u || !p) {
      message.textContent = 'Enter a username and password.';
      message.className = 'mt-sm';
      message.style.color = 'var(--danger)';
      return;
    }
    submit.classList.add('disabled');
    submit.textContent = mode === 'register' ? 'Creating…' : 'Signing in…';
    message.textContent = '';

    const result = mode === 'register' ? await register(u, p) : await login(u, p);

    submit.classList.remove('disabled');
    if (result.error) {
      submit.textContent = mode === 'register' ? 'Create account' : 'Sign in';
      message.textContent = result.error;
      message.className = 'mt-sm';
      message.style.color = 'var(--danger)';
      sfx('error');
      return;
    }

    sfx('unlock');
    toast({
      title: mode === 'register' ? `Welcome, ${result.player.username}` : `Signed in as ${result.player.username}`,
      body: mode === 'register' ? 'Your progress now syncs to the cloud.' : 'Progress synced.',
      icon: '☁️',
    });
    refresh();
  }

  submit.addEventListener('click', go_);
  for (const field of [username, password]) {
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') go_(); });
  }

  setMode('login');

  const offline = !cloud.available;

  const body = [
    el('div.panel.panel-pad', { style: { maxWidth: '460px', margin: '0 auto' } }, [
      el('div.center', null, [
        el('div', { text: '☁️', style: { fontSize: '2.6rem' } }),
        el('h2.mt-sm', { text: 'ArcadeVerse account' }),
        el('p.dim.mt-sm', {
          style: { fontSize: '.9rem' },
          text: 'Sign in to keep your progress, achievements and high scores across devices — and to appear on the global leaderboards.',
        }),
      ]),

      offline
        ? el('div.mt', null, [
          el('div.panel.panel-pad', { style: { borderColor: 'var(--danger)' } }, [
            el('b', { text: 'Cloud is unreachable' }),
            el('p.dim.mt-sm', { style: { fontSize: '.85rem' }, text: 'The app works fine offline — progress is saved on this device. Try again later.' }),
          ]),
        ])
        : null,

      el('div.field.mt', null, [el('label', { text: 'Username' }), username]),
      el('div.field.mt-sm', null, [el('label', { text: 'Password' }), password]),
      hint,
      message,
      submit,
      switcher,

      el('p.dim.mt-lg', {
        style: { fontSize: '.78rem' },
        text: 'Your password is hashed with scrypt and never stored in plain text. There is no email address and no password reset — keep it somewhere safe.',
      }),
    ]),
  ];

  const node = screen('Account', 'Sync your progress across devices', body);
  setTimeout(() => username.focus(), 120);
  return node;
}

/* ------------------------------------------------------------------ *
 * Signed in                                                           *
 * ------------------------------------------------------------------ */

function signedInView() {
  const p = cloud.player;
  const syncLabel = el('span.dim', {
    style: { fontSize: '.82rem' },
    text: cloud.lastSync ? `Last synced ${relTime(cloud.lastSync)}` : 'Not synced yet this session',
  });

  const body = [
    el('div.panel.panel-pad', null, [
      el('div.row', null, [
        el('div.avatar', { text: p.avatar || '👾' }),
        el('div.grow', null, [
          el('h2', { text: p.username }),
          el('div.dim', { style: { fontSize: '.85rem' }, text: `Level ${p.level} · joined ${relTime(new Date(p.createdAt).getTime())}` }),
        ]),
        el('span.chip.n3', { text: '☁️ Synced' }),
      ]),
      el('div.row.wrap.mt', null, [
        el('button.btn.small', {
          onclick: async (e) => {
            e.target.textContent = 'Uploading…';
            const ok = await pushSave();
            e.target.textContent = '⬆️ Upload now';
            toast({ title: ok ? 'Progress uploaded' : 'Upload failed', icon: ok ? '☁️' : '⚠️' });
            refresh();
          },
        }, ['⬆️ Upload now']),
        el('button.btn.small', {
          onclick: () => confirmDialog({
            title: 'Download cloud save?',
            body: 'This replaces the progress on this device with whatever is stored in the cloud.',
            confirmText: 'Download',
            onConfirm: async () => {
              const ok = await pullSave();
              toast({ title: ok ? 'Progress restored' : 'Nothing newer in the cloud', icon: '☁️' });
              refresh();
            },
          }),
        }, ['⬇️ Download']),
        el('button.btn.small', { onclick: () => go('leaderboards') }, ['🥇 Leaderboards']),
      ]),
      el('div.mt-sm', null, [syncLabel]),
    ]),

    sectionTitle('Security'),
    passwordPanel(),

    sectionTitle('Danger zone'),
    el('div.panel.panel-pad', null, [
      el('div.row.wrap', null, [
        el('button.btn', {
          onclick: async () => {
            await signOut();
            toast({ title: 'Signed out', body: 'Progress stays on this device.', icon: '👋' });
            refresh();
          },
        }, ['Sign out']),
        el('button.btn.danger', {
          onclick: () => confirmDialog({
            title: 'Delete your account?',
            body: 'Your cloud save and every leaderboard entry are permanently removed. Progress on this device is kept.',
            confirmText: 'Delete account',
            danger: true,
            onConfirm: async () => {
              await deleteAccount();
              toast({ title: 'Account deleted', icon: '🗑️' });
              refresh();
            },
          }),
        }, ['Delete account']),
      ]),
    ]),
  ];

  return screen('Account', `Signed in as ${p.username}`, body);
}

function passwordPanel() {
  const current = el('input.input', { type: 'password', placeholder: 'current password', autocomplete: 'current-password' });
  const next = el('input.input', { type: 'password', placeholder: 'new password (8+ characters)', autocomplete: 'new-password' });
  const msg = el('div.dim.mt-sm', { style: { fontSize: '.85rem', minHeight: '1.2em' } });

  return el('div.panel.panel-pad', null, [
    el('div.field', null, [el('label', { text: 'Current password' }), current]),
    el('div.field.mt-sm', null, [el('label', { text: 'New password' }), next]),
    msg,
    el('button.btn.mt-sm', {
      onclick: async () => {
        const result = await changePassword(current.value, next.value);
        if (result.error) {
          msg.textContent = result.error;
          msg.style.color = 'var(--danger)';
          sfx('error');
          return;
        }
        current.value = '';
        next.value = '';
        msg.textContent = 'Password changed. Other devices were signed out.';
        msg.style.color = 'var(--ok)';
        sfx('confirm');
      },
    }, ['Change password']),
  ]);
}

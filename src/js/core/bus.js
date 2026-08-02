/** Tiny global event bus. Systems talk through this instead of importing each other. */

const listeners = new Map();

export const bus = {
  on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => bus.off(event, fn);
  },

  once(event, fn) {
    const off = bus.on(event, (payload) => { off(); fn(payload); });
    return off;
  },

  off(event, fn) {
    listeners.get(event)?.delete(fn);
  },

  emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    // Copy first: handlers routinely unsubscribe themselves.
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[bus] handler for "${event}" threw`, err);
      }
    }
  },
};

/* Canonical event names, so typos surface as undefined rather than silence. */
export const EV = {
  STATE_CHANGED: 'state:changed',
  NAVIGATE: 'nav:go',
  SCREEN_CHANGED: 'nav:changed',
  GAME_START: 'game:start',
  GAME_OVER: 'game:over',
  GAME_EVENT: 'game:event',
  SCORE: 'game:score',
  XP_GAINED: 'xp:gained',
  LEVEL_UP: 'xp:levelup',
  ACHIEVEMENT: 'achievement:unlocked',
  CHALLENGE_DONE: 'challenge:done',
  CURRENCY: 'currency:changed',
  TOAST: 'ui:toast',
  THEME: 'ui:theme',
  SETTINGS: 'settings:changed',
  SHAKE: 'fx:shake',
  FLASH: 'fx:flash',
  CONFETTI: 'fx:confetti',
  FLOAT: 'fx:float',
};

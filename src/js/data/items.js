/**
 * Shop / customisation catalogue.
 *
 * Items are either bought with coins, unlocked by level, or granted by an
 * achievement. `type` decides which customisation slot they fill.
 */

const items = [];

function add(item) {
  items.push({ rarity: 'common', price: 0, level: 1, ...item });
  return item.id;
}

export const ITEM_TYPES = [
  { id: 'theme', label: 'Themes', icon: '🎨', slot: 'theme' },
  { id: 'avatar', label: 'Avatars', icon: '😀', slot: 'avatar' },
  { id: 'frame', label: 'Frames', icon: '🖼️', slot: 'frame' },
  { id: 'title', label: 'Titles', icon: '🎖️', slot: 'title' },
  { id: 'banner', label: 'Banners', icon: '🚩', slot: 'banner' },
  { id: 'trail', label: 'Trails', icon: '✨', slot: 'trail' },
  { id: 'pet', label: 'Pets', icon: '🐾', slot: 'pet' },
  { id: 'music', label: 'Music', icon: '🎵', slot: 'music' },
  { id: 'snakeSkin', label: 'Serpent Skins', icon: '🐍', slot: 'snakeSkin' },
  { id: 'bird', label: 'Birds', icon: '🐤', slot: 'bird' },
  { id: 'ship', label: 'Ships', icon: '🚀', slot: 'ship' },
  { id: 'paddle', label: 'Paddles', icon: '🏓', slot: 'paddle' },
];

/* ---------- Themes ---------- */

const THEME_DEFS = [
  ['cyberpunk', 'Cyberpunk', 0, 1, 'common', '#00e5ff', '#ff2fd0'],
  ['midnight', 'Midnight', 400, 2, 'common', '#8fd6ff', '#b9a3ff'],
  ['synthwave', 'Synthwave', 900, 5, 'rare', '#ff56c8', '#7b5cff'],
  ['retro', 'Retro Cabinet', 900, 6, 'rare', '#ffb03a', '#ff5f3a'],
  ['pixel', 'Pixel Perfect', 1200, 8, 'rare', '#55e6ff', '#ff5f9e'],
  ['crt', 'Green Phosphor', 1500, 10, 'epic', '#4dff88', '#a8ff5c'],
  ['space', 'Deep Space', 1800, 14, 'epic', '#7aa6ff', '#c77dff'],
  ['halloween', 'All Hallows', 2200, 18, 'epic', '#ff8a1e', '#8f4bff'],
  ['christmas', 'Winter Festival', 2200, 18, 'epic', '#6fe8ff', '#ff5b6e'],
  ['contrast', 'High Contrast', 0, 1, 'common', '#ffffff', '#ffe600'],
];

for (const [id, name, price, level, rarity, c1, c2] of THEME_DEFS) {
  add({ id: `theme-${id}`, type: 'theme', name, price, level, rarity, value: id, c1, c2, icon: '🎨' });
}

/* ---------- Avatars ---------- */

const AVATARS = [
  ['👾', 'Invader', 0, 1, 'common'], ['🕹️', 'Joystick', 0, 1, 'common'], ['🎮', 'Gamepad', 120, 1, 'common'],
  ['🤖', 'Bot', 200, 2, 'common'], ['👻', 'Spectre', 250, 3, 'common'], ['🐍', 'Serpent', 250, 3, 'common'],
  ['🚀', 'Rocket', 300, 4, 'common'], ['🧊', 'Cube', 300, 4, 'common'], ['🐤', 'Chick', 300, 4, 'common'],
  ['🦊', 'Fox', 450, 6, 'rare'], ['🐲', 'Dragon', 700, 9, 'rare'], ['🦑', 'Squid', 700, 9, 'rare'],
  ['🧙', 'Wizard', 900, 12, 'rare'], ['🥷', 'Ninja', 900, 12, 'rare'], ['👽', 'Visitor', 1100, 15, 'epic'],
  ['🦾', 'Augment', 1300, 18, 'epic'], ['🎃', 'Jack', 1500, 20, 'epic'], ['🎅', 'Saint Nick', 1500, 20, 'epic'],
  ['🦖', 'Rex', 1800, 24, 'epic'], ['🐙', 'Kraken', 2000, 28, 'epic'], ['👑', 'Monarch', 3000, 35, 'legendary'],
  ['💀', 'Reaper', 3500, 40, 'legendary'], ['🌟', 'Supernova', 5000, 50, 'legendary'],
];

for (const [glyph, name, price, level, rarity] of AVATARS) {
  add({ id: `avatar-${name.toLowerCase().replace(/\s+/g, '-')}`, type: 'avatar', name, price, level, rarity, value: glyph, icon: glyph });
}

/* ---------- Frames ---------- */

const FRAMES = [
  ['frame-basic', 'Basic Ring', 0, 1, 'common', 'var(--neon-1)', false],
  ['frame-none', 'No Frame', 0, 1, 'common', 'transparent', false],
  ['frame-gold', 'Gold Ring', 600, 5, 'rare', '#ffc93c', false],
  ['frame-magenta', 'Magenta Pulse', 600, 5, 'rare', '#ff2fd0', false],
  ['frame-lime', 'Toxic Ring', 800, 8, 'rare', '#b4ff39', false],
  ['frame-spin', 'Orbiting Dash', 1400, 14, 'epic', 'var(--neon-1)', true],
  ['frame-spin-gold', 'Golden Orbit', 2600, 24, 'epic', '#ffc93c', true],
  ['frame-spin-rainbow', 'Prism Orbit', 4200, 38, 'legendary', '#ff5fd2', true],
];

for (const [id, name, price, level, rarity, color, spin] of FRAMES) {
  add({ id, type: 'frame', name, price, level, rarity, value: id, color, spin, icon: '🖼️' });
}

/* ---------- Titles ---------- */

const TITLES = [
  ['newcomer', 'Newcomer', 0, 1, 'common'], ['coin-op', 'Coin-Op Kid', 200, 2, 'common'],
  ['pixel-pusher', 'Pixel Pusher', 300, 4, 'common'], ['high-scorer', 'High Scorer', 500, 6, 'common'],
  ['combo-king', 'Combo King', 700, 8, 'rare'], ['maze-runner', 'Maze Runner', 700, 8, 'rare'],
  ['ghost-eater', 'Ghost Eater', 900, 10, 'rare'], ['block-master', 'Block Master', 900, 10, 'rare'],
  ['sharpshooter', 'Sharpshooter', 1100, 13, 'rare'], ['speed-demon', 'Speed Demon', 1300, 16, 'epic'],
  ['night-owl', 'Night Owl', 1300, 16, 'epic'], ['untouchable', 'Untouchable', 1800, 22, 'epic'],
  ['cabinet-lord', 'Cabinet Lord', 2600, 30, 'epic'], ['arcade-legend', 'Arcade Legend', 4000, 42, 'legendary'],
  ['the-machine', 'The Machine', 6000, 55, 'legendary'], ['one-more-game', 'Just One More', 1000, 12, 'rare'],
];

for (const [id, name, price, level, rarity] of TITLES) {
  add({ id, type: 'title', name, price, level, rarity, value: id, label: name, icon: '🎖️' });
}

/* ---------- Banners ---------- */

const BANNERS = [
  ['banner-grid', 'Neon Grid', 0, 1, 'common', 'linear-gradient(135deg,#00e5ff33,#ff2fd033)'],
  ['banner-sunset', 'Synth Sunset', 500, 4, 'common', 'linear-gradient(180deg,#ff6ec7,#ffb26b)'],
  ['banner-deep', 'Deep Space', 800, 7, 'rare', 'linear-gradient(160deg,#0b1a4a,#4a1b6e)'],
  ['banner-matrix', 'Data Rain', 1200, 11, 'rare', 'linear-gradient(180deg,#00351c,#00ff88)'],
  ['banner-fire', 'Overheat', 1600, 16, 'epic', 'linear-gradient(140deg,#ff3d00,#ffd166)'],
  ['banner-ice', 'Cryo', 1600, 16, 'epic', 'linear-gradient(140deg,#6fe8ff,#ffffff)'],
  ['banner-void', 'Event Horizon', 3200, 34, 'legendary', 'radial-gradient(circle at 30% 40%,#b56bff,#05030f)'],
];

for (const [id, name, price, level, rarity, css] of BANNERS) {
  add({ id, type: 'banner', name, price, level, rarity, value: id, css, icon: '🚩' });
}

/* ---------- Trails ---------- */

const TRAILS = [
  ['trail-none', 'None', 0, 1, 'common', null],
  ['trail-spark', 'Sparks', 400, 3, 'common', ['#ffd166', '#ffffff']],
  ['trail-cyan', 'Cyan Stream', 500, 5, 'common', ['#00e5ff', '#7dfce0']],
  ['trail-magenta', 'Magenta Wisp', 500, 5, 'common', ['#ff2fd0', '#ff8ae0']],
  ['trail-toxic', 'Toxic', 800, 9, 'rare', ['#b4ff39', '#4dff88']],
  ['trail-fire', 'Flame', 1200, 13, 'rare', ['#ff3d00', '#ffb03a', '#ffe066']],
  ['trail-frost', 'Frostbite', 1200, 13, 'rare', ['#a8e8ff', '#ffffff', '#6fe8ff']],
  ['trail-void', 'Void Rift', 2400, 26, 'epic', ['#b56bff', '#5a2bff', '#ffffff']],
  ['trail-rainbow', 'Prism', 3600, 36, 'legendary', ['#ff5f5f', '#ffd166', '#7dff9e', '#6fe8ff', '#b56bff']],
];

for (const [id, name, price, level, rarity, colors] of TRAILS) {
  add({ id, type: 'trail', name, price, level, rarity, value: id, colors, icon: '✨' });
}

/* ---------- Pets ---------- */

const PETS = [
  ['pet-none', 'None', 0, 1, 'common', ''], ['pet-cube', 'Data Cube', 700, 6, 'common', '🧊'],
  ['pet-bat', 'Pixel Bat', 900, 9, 'rare', '🦇'], ['pet-cat', 'Arcade Cat', 1100, 12, 'rare', '🐈'],
  ['pet-drone', 'Drone', 1400, 15, 'rare', '🛸'], ['pet-slime', 'Slime', 1600, 18, 'epic', '🟢'],
  ['pet-ghost', 'Lost Ghost', 2000, 22, 'epic', '👻'], ['pet-dragon', 'Baby Dragon', 3400, 33, 'legendary', '🐉'],
  ['pet-star', 'Living Star', 5000, 48, 'legendary', '⭐'],
];

for (const [id, name, price, level, rarity, glyph] of PETS) {
  add({ id, type: 'pet', name, price, level, rarity, value: id, glyph, icon: glyph || '🐾' });
}

/* ---------- Music ---------- */

const MUSIC = [
  ['neon-drive', 'Neon Drive', 0, 1, 'common'], ['retro-quest', 'Retro Quest', 300, 3, 'common'],
  ['arcade-fever', 'Arcade Fever', 500, 5, 'common'], ['midnight-run', 'Midnight Run', 700, 8, 'rare'],
  ['space-drift', 'Space Drift', 900, 11, 'rare'], ['chill-zen', 'Chill Zen', 900, 11, 'rare'],
  ['boss-battle', 'Boss Battle', 1400, 16, 'epic'], ['pumpkin-waltz', 'Pumpkin Waltz', 1600, 20, 'epic'],
  ['frost-bells', 'Frost Bells', 1600, 20, 'epic'],
];

for (const [id, name, price, level, rarity] of MUSIC) {
  add({ id: `music-${id}`, type: 'music', name, price, level, rarity, value: id, icon: '🎵' });
}

/* ---------- Game-specific skins ---------- */

const SNAKE_SKINS = [
  ['classic', 'Classic Green', 0, 1, 'common', ['#34e5a1', '#1f9d6f']],
  ['neon', 'Neon Pulse', 250, 2, 'common', ['#00e5ff', '#0077aa']],
  ['magma', 'Magma', 400, 4, 'common', ['#ff6b35', '#c02a00']],
  ['violet', 'Violet', 400, 4, 'common', ['#b56bff', '#6a2fc0']],
  ['gold', 'Gilded', 700, 7, 'rare', ['#ffc93c', '#b07d00']],
  ['ice', 'Glacier', 700, 7, 'rare', ['#a8e8ff', '#3d94c7']],
  ['toxic', 'Toxic Waste', 900, 10, 'rare', ['#b4ff39', '#5aa000']],
  ['shadow', 'Shadow', 1100, 13, 'rare', ['#5a5a7a', '#1a1a2a']],
  ['candy', 'Candy Cane', 1300, 15, 'epic', ['#ff5b6e', '#ffffff']],
  ['circuit', 'Circuit', 1500, 18, 'epic', ['#39ffa1', '#0a3a24']],
  ['galaxy', 'Galaxy', 1800, 22, 'epic', ['#c77dff', '#2a0a52']],
  ['pumpkin', 'Pumpkin', 2000, 25, 'epic', ['#ff8a1e', '#6a2a00']],
  ['frost', 'Frostbite', 2000, 25, 'epic', ['#6fe8ff', '#ffffff']],
  ['rainbow', 'Prismatic', 3600, 38, 'legendary', ['#ff5f5f', '#ffd166', '#7dff9e', '#6fe8ff', '#b56bff']],
  ['void', 'Void Serpent', 5000, 48, 'legendary', ['#ffffff', '#05030f']],
];

for (const [key, name, price, level, rarity, colors] of SNAKE_SKINS) {
  add({ id: `snake-${key}`, type: 'snakeSkin', name, price, level, rarity, value: `snake-${key}`, colors, icon: '🐍' });
}

const BIRDS = [
  ['classic', 'Yellow Classic', 0, 1, 'common', '#ffd93d'], ['blue', 'Bluebird', 250, 3, 'common', '#6fb8ff'],
  ['red', 'Cardinal', 250, 3, 'common', '#ff5b5b'], ['ghost', 'Ghost Bird', 800, 9, 'rare', '#d0d8ff'],
  ['phoenix', 'Phoenix', 1600, 18, 'epic', '#ff6b35'], ['robo', 'Mecha Bird', 1800, 22, 'epic', '#9aa3b8'],
  ['cosmic', 'Cosmic Bird', 3200, 34, 'legendary', '#c77dff'],
];
for (const [key, name, price, level, rarity, color] of BIRDS) {
  add({ id: `bird-${key}`, type: 'bird', name, price, level, rarity, value: `bird-${key}`, color, icon: '🐤' });
}

const WINGS = [
  ['wing-basic', 'Standard Wings', 0, 1, 'common'], ['wing-jet', 'Jet Wings', 900, 10, 'rare'],
  ['wing-angel', 'Angel Wings', 1600, 18, 'epic'], ['wing-void', 'Void Wings', 3000, 32, 'legendary'],
];
for (const [id, name, price, level, rarity] of WINGS) {
  add({ id, type: 'bird', name, price, level, rarity, value: id, wing: true, icon: '🪽' });
}

const SHIPS = [
  ['scout', 'Scout', 0, 1, 'common', '#7aa6ff'], ['lancer', 'Lancer', 600, 6, 'common', '#00e5ff'],
  ['warden', 'Warden', 1000, 11, 'rare', '#b4ff39'], ['reaper', 'Reaper', 1600, 18, 'epic', '#ff2fd0'],
  ['nova', 'Nova', 2400, 26, 'epic', '#ffc93c'], ['singularity', 'Singularity', 4200, 44, 'legendary', '#ffffff'],
];
for (const [key, name, price, level, rarity, color] of SHIPS) {
  add({ id: `ship-${key}`, type: 'ship', name, price, level, rarity, value: `ship-${key}`, color, icon: '🚀' });
}

const PADDLES = [
  ['classic', 'Classic', 0, 1, 'common', '#ffffff'], ['neon', 'Neon', 400, 4, 'common', '#00e5ff'],
  ['plasma', 'Plasma', 800, 9, 'rare', '#ff2fd0'], ['curved', 'Curved Pro', 1400, 16, 'epic', '#b4ff39'],
  ['golden', 'Golden Bat', 2600, 28, 'legendary', '#ffc93c'],
];
for (const [key, name, price, level, rarity, color] of PADDLES) {
  add({ id: `paddle-${key}`, type: 'paddle', name, price, level, rarity, value: `paddle-${key}`, color, icon: '🏓' });
}

export const ITEMS = items;
export const ITEM_MAP = Object.fromEntries(items.map((i) => [i.id, i]));
export const itemsOfType = (type) => items.filter((i) => i.type === type);
export const getItem = (id) => ITEM_MAP[id] || null;

export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];
export const RARITY_CLASS = {
  common: 'tier-common', rare: 'tier-rare', epic: 'tier-epic', legendary: 'tier-legendary',
};

/** Items granted for free at level 1 so a new profile is never empty. */
export const STARTER_ITEMS = items.filter((i) => i.price === 0).map((i) => i.id);

import { h } from './dom.js';

// ---------------------------------------------------------------- helpers

const imgCache = new Map();
export function loadImg(src) {
  if (!src) return Promise.resolve(null);
  if (!imgCache.has(src)) {
    imgCache.set(src, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    }));
  }
  return imgCache.get(src);
}

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function shade(hex, f) {
  const [r, g, b] = hexToRgb(hex);
  const mix = (c) => Math.round(f >= 0 ? c + (255 - c) * f : c * (1 + f));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

const OUTLINE = [20, 12, 28];

/** Adds a 1px dark outline around all opaque pixels. */
export function outline(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const a = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[(y * w + x) * 4 + 3]);
  const marks = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (a(x, y) > 40) continue;
      if (a(x - 1, y) > 40 || a(x + 1, y) > 40 || a(x, y - 1) > 40 || a(x, y + 1) > 40) marks.push((y * w + x) * 4);
    }
  }
  for (const i of marks) {
    d[i] = OUTLINE[0];
    d[i + 1] = OUTLINE[1];
    d[i + 2] = OUTLINE[2];
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// ----------------------------------------------------------------- avatar

const W = 28;
const H = 44;
const PAD = 1;
export const AVATAR_W = W + PAD * 2;
export const AVATAR_H = H + PAD * 2;

const mirror = (x, w) => W - x - w;
const both = (r, x, y, w, hh, c) => {
  r(x, y, w, hh, c);
  r(mirror(x, w), y, w, hh, c);
};

/**
 * Poses for the featureless pixel body. Head is 20x20, torso 12x14, legs 4x10.
 * Each pose defines head offset, torso offset and how arms & legs are drawn.
 */
const POSES = {
  idle: {
    head: [4, 0],
    torso: [8, 20],
    arms: (r, c) => both(r, 4, 21, 3, 11, c),
    legs: (r, c) => both(r, 9, 34, 4, 10, c),
  },
  happy: {
    head: [4, 0],
    torso: [8, 20],
    arms: (r, c) => {
      both(r, 4, 20, 3, 3, c);
      both(r, 2, 16, 3, 5, c);
      both(r, 0, 10, 3, 7, c);
    },
    legs: (r, c) => {
      both(r, 8, 34, 4, 7, c);
      both(r, 6, 40, 5, 3, c);
    },
  },
  proud: {
    head: [4, 0],
    torso: [8, 20],
    arms: (r, c) => {
      both(r, 4, 21, 3, 3, c);
      both(r, 2, 23, 3, 5, c);
      both(r, 3, 28, 3, 2, c);
      both(r, 5, 29, 3, 2, c);
    },
    legs: (r, c) => both(r, 8, 34, 4, 10, c),
  },
  disappointed: {
    head: [5, 2],
    torso: [8, 21],
    arms: (r, c) => both(r, 4, 23, 3, 11, c),
    legs: (r, c) => both(r, 9, 35, 4, 9, c),
  },
  sad: {
    head: [4, 4],
    torso: [8, 23],
    arms: (r, c) => both(r, 4, 25, 3, 10, c),
    legs: (r, c) => both(r, 9, 36, 3, 8, c),
  },
};

// 8x11 question mark for the mystery head (logical pixels)
const QMARK = [
  '..XXXX..',
  '.XXXXXX.',
  'XX....XX',
  'XX....XX',
  '.....XX.',
  '....XX..',
  '...XX...',
  '...XX...',
  '........',
  '...XX...',
  '...XX...',
];

/**
 * Draws a 20x20 rounded head onto a new canvas (k = resolution multiplier, so a face image can
 * be shown with more detail). head: 'face' (image or simple eyes) | 'mystery' (question mark).
 */
function drawHead(color, faceImg, k = 1, head = 'face') {
  const c = document.createElement('canvas');
  c.width = 20 * k;
  c.height = 20 * k;
  const ctx = c.getContext('2d');
  const px = (x, y, w, hh) => ctx.fillRect(x * k, y * k, w * k, hh * k);
  // a custom face image is shown as-is (its own shape/transparency), without the square head
  const custom = faceImg && head !== 'mystery';
  if (!custom) {
    ctx.fillStyle = shade(color, 0.55);
    px(0, 0, 20, 20);
  }
  if (head === 'mystery') {
    ctx.fillStyle = shade(color, -0.2);
    px(0, 0, 20, 20);
    ctx.fillStyle = '#ffd23f';
    QMARK.forEach((row, y) => [...row].forEach((ch, x) => ch === 'X' && px(6 + x, 4 + y, 1, 1)));
  } else if (faceImg && k > 1) {
    // high-res head (mystery figure reveal): pixelate the photo to 10*k px, then scale up 2x
    // without smoothing, so it stays recognisable but matches the pixel look
    const t = document.createElement('canvas');
    t.width = 10 * k;
    t.height = 10 * k;
    const tc = t.getContext('2d');
    tc.imageSmoothingEnabled = true;
    tc.imageSmoothingQuality = 'high';
    tc.drawImage(faceImg, 0, 0, t.width, t.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(t, 0, 0, 20 * k, 20 * k);
  } else if (faceImg) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(faceImg, 0, 0, 20 * k, 20 * k);
  } else {
    ctx.fillStyle = shade(color, -0.75);
    px(6, 8, 2, 3);
    px(12, 8, 2, 3);
    ctx.fillStyle = shade(color, 0.2);
    px(3, 12, 2, 1);
    px(15, 12, 2, 1);
  }
  if (custom) return c;
  // rounded corners
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [19, 0], [18, 0], [19, 1], [0, 19], [1, 19], [0, 18], [19, 19], [18, 19], [19, 18]]) ctx.clearRect(x * k, y * k, k, k);
  return c;
}

function paintAvatar(canvas, { color = '#ff4f9a', pose = 'idle', k = 1, head = 'face' }, faceImg) {
  canvas.width = AVATAR_W * k;
  canvas.height = AVATAR_H * k;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const P = POSES[pose] || POSES.idle;
  const r = (x, y, w, hh, c) => {
    ctx.fillStyle = c;
    ctx.fillRect((x + PAD) * k, (y + PAD) * k, w * k, hh * k);
  };
  const body = color;
  const dark = shade(color, -0.35);
  P.legs(r, dark);
  r(P.torso[0], P.torso[1], 12, 14, body);
  // little belly highlight
  r(P.torso[0] + 2, P.torso[1] + 2, 2, 8, shade(color, 0.25));
  P.arms(r, shade(color, -0.12));
  ctx.drawImage(drawHead(color, faceImg, k, head), (P.head[0] + PAD) * k, (P.head[1] + PAD) * k);
  for (let i = 0; i < k; i++) outline(ctx, canvas.width, canvas.height);
}

/**
 * Returns an element with the full-body pixel avatar.
 * @param {{name?:string,color:string,avatar?:string}} player
 */
export function avatarEl(player, { pose = 'idle', scale = 4, name = false, cls = '', hd = 1, head = 'face' } = {}) {
  const canvas = h('canvas.px');
  canvas.style.width = `${AVATAR_W * scale}px`;
  canvas.style.height = `${AVATAR_H * scale}px`;
  const opts = { color: player?.color || '#ff4f9a', pose, k: hd, head };
  paintAvatar(canvas, opts, null);
  if (player?.avatar) loadImg(player.avatar).then((img) => img && paintAvatar(canvas, opts, img));
  const el = h(`div.avatar.pose-${pose}${cls ? `.${cls}` : ''}`, { style: { '--s': `${scale}px` } }, h('div.avatar-body', canvas));
  if (pose === 'sad') {
    const P = POSES.sad;
    for (const [dx, delay] of [[5, 0], [14, 0.5]]) {
      el.append(h('div.tear', { style: { left: `${(P.head[0] + PAD + dx) * scale}px`, top: `${(P.head[1] + PAD + 12) * scale}px`, animationDelay: `${delay}s` } }));
    }
  }
  if (name) el.append(h('div.avatar-name', player?.name || '?'));
  return el;
}

/** Just the pixelated head (for profile icons, lists). */
export function faceEl(player, size = 40, cls = '') {
  const canvas = h(`canvas.px.face${cls ? `.${cls}` : ''}`);
  canvas.width = 22;
  canvas.height = 22;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  const paint = (img) => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 22, 22);
    ctx.drawImage(drawHead(player?.color || '#ff4f9a', img), 1, 1);
    outline(ctx, 22, 22);
  };
  paint(null);
  if (player?.avatar) loadImg(player.avatar).then((img) => img && paint(img));
  return canvas;
}

// ------------------------------------------------------------------ crown

const CROWN = [
  'o.....o.....o',
  'y.....y.....y',
  'yy...yyy...yy',
  'yyy.yyyyy.yyy',
  'yyyyyyyyyyyyy',
  'ydrdydbdydgdy',
  'yyyyyyyyyyyyy',
  'ddddddddddddd',
];
const CROWN_COLORS = { o: '#fff6b0', y: '#ffd23f', d: '#c8861a', r: '#ff3355', b: '#3ea0ff', g: '#45d06a' };

export function crownEl(scale = 6) {
  const c = h('canvas.px.crown');
  const w = CROWN[0].length + 2;
  const hh = CROWN.length + 2;
  c.width = w;
  c.height = hh;
  const ctx = c.getContext('2d');
  CROWN.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    ctx.fillStyle = CROWN_COLORS[ch];
    ctx.fillRect(x + 1, y + 1, 1, 1);
  }));
  outline(ctx, w, hh);
  c.style.width = `${w * scale}px`;
  c.style.height = `${hh * scale}px`;
  return c;
}

// ------------------------------------------------------------------ emoji

const emojiCache = new Map();
/** Renders an emoji into a tiny canvas so it looks like pixel art; returns a data URL. */
export function pixelEmoji(emoji, px = 18) {
  const key = `${emoji}|${px}`;
  if (emojiCache.has(key)) return emojiCache.get(key);
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${px - 2}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif`;
  ctx.fillText(emoji, px / 2, px / 2 + 1);
  // harden alpha so it looks crisp
  const img = ctx.getImageData(0, 0, px, px);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] > 100 ? 255 : 0;
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL();
  emojiCache.set(key, url);
  return url;
}

export function emojiImg(emoji, size = 32, cls = '') {
  return h(`img.px.emoji${cls ? `.${cls}` : ''}`, { src: pixelEmoji(emoji), alt: emoji, width: size, height: size, draggable: 'false' });
}

/** Emote: {type:'emoji', value} or {type:'img', url} */
export function emoteImg(emote, size = 32, cls = '') {
  if (!emote) return h('span');
  if (emote.type === 'img') return h(`img.px.emoji${cls ? `.${cls}` : ''}`, { src: emote.url, alt: emote.name || '', width: size, height: size, draggable: 'false' });
  return emojiImg(emote.value, size, cls);
}

// ------------------------------------------------------------------ chips

const CHIP_COLORS = [
  ['#e8323c', '#ffd0d0'], ['#2f6fe0', '#cfe0ff'], ['#2aa84a', '#d4f5dc'], ['#26222e', '#e8e8e8'], ['#9b3fd6', '#f0d8ff'],
];

/** A pixel stack of poker chips; the stack grows with the amount (log scale). */
export function chipStack(amount, scale = 3, unit = 50) {
  const n = amount <= 0 ? 0 : Math.max(1, Math.min(9, Math.round(Math.log2(amount / unit + 1) * 1.6)));
  const c = document.createElement('canvas');
  c.className = 'px chips';
  const w = 12;
  const hh = 4 + n * 2;
  c.width = w;
  c.height = hh;
  const ctx = c.getContext('2d');
  for (let i = 0; i < n; i++) {
    const [main, stripe] = CHIP_COLORS[i % CHIP_COLORS.length];
    const y = hh - 4 - i * 2;
    ctx.fillStyle = main;
    ctx.fillRect(2, y, 8, 3);
    ctx.fillRect(1, y + 1, 10, 1);
    ctx.fillStyle = stripe;
    ctx.fillRect(3, y + 1, 1, 1);
    ctx.fillRect(6, y + 1, 1, 1);
    ctx.fillRect(9, y + 1, 1, 1);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(2, y + 2, 8, 1);
  }
  outline(ctx, w, hh);
  c.style.width = `${w * scale}px`;
  c.style.height = `${hh * scale}px`;
  return c;
}

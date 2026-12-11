/** Pixel icons of the pickups (12×12, drawn from character grids). */
import type { PickupKind } from '/shared/games/snapshot.js';

const PAL: Record<string, string> = {
  k: '#1a1410',
  y: '#ffd23f',
  o: '#ff9f1c',
  w: '#ffffff',
  r: '#e0262f',
  b: '#f2d7a6',
  p: '#8a4fff',
  P: '#c49bff',
  g: '#3a5a2a',
  G: '#6b8f3a',
  s: '#9aa0a6',
  d: '#4a4f55',
  n: '#7a5232',
  B: '#ffe680',
  c: '#3ef2ff',
};

const ART: Record<PickupKind, string[]> = {
  speed: [
    '......kkk...',
    '.....kyyk...',
    '....kyyk....',
    '...kyyk.....',
    '..kyyyykkk..',
    '..kkkyyyyk..',
    '.....kyyk...',
    '....kyyk....',
    '...kyyk.....',
    '...kyk......',
    '...kk.......',
    '............',
  ],
  cloak: [
    '....kkkk....',
    '...kPPPPk...',
    '..kPpppppk..',
    '..kpkpkppk..',
    '..kppppppk..',
    '.kppppppppk.',
    '.kpPppppPpk.',
    'kppPppppPppk',
    'kppPppppPppk',
    'kpppppppppk.',
    '.kpkpkpkpk..',
    '..k.k.k.k...',
  ],
  tiny: [
    '...kkkkkk...',
    '..krrwwrrk..',
    '.krrwwwwrrk.',
    'krwwrrrrwwrk',
    'krrrrwwrrrrk',
    'kkkkkkkkkkkk',
    '...kbbbbk...',
    '...kbkbkk...',
    '...kbbbbk...',
    '...kbbbbk...',
    '....kkkk....',
    '............',
  ],
  grenade: [
    '.....kkk....',
    '....kssk.kk.',
    '...kkddkkk..',
    '..kgGGggk...',
    '.kgGgggggk..',
    '.kGgkgkggk..',
    '.kgggggggk..',
    '.kgkgkgkgk..',
    '.kgggggggk..',
    '..kgggggk...',
    '...kkkkk....',
    '............',
  ],
  banana: [
    '..........k.',
    '.........kn.',
    '........kyk.',
    '.......kyyk.',
    '......kyyBk.',
    '.....kyyBk..',
    '...kkyyBk...',
    '.kkyyyBk....',
    'kyyyyBk.....',
    '.kkkkk......',
    '............',
    '............',
  ],
  claymore: [
    '............',
    '............',
    '.kkkkkkkkkk.',
    'kGGGGGGGGGGk',
    'kGkkkkkkkkGk',
    'kGkcckkcckGk',
    'kGkkkkkkkkGk',
    'kggggggggggk',
    '.kkkkkkkkkk.',
    '..k......k..',
    '.k........k.',
    '............',
  ],
};

/** A pickup icon on a canvas (`k` pixels per art pixel). */
export function iconCanvas(kind: PickupKind, k = 1): HTMLCanvasElement {
  const art = ART[kind];
  const c = document.createElement('canvas');
  c.width = 12 * k;
  c.height = 12 * k;
  const g = c.getContext('2d')!;
  art.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      g.fillStyle = PAL[ch];
      g.fillRect(x * k, y * k, k, k);
    }),
  );
  return c;
}

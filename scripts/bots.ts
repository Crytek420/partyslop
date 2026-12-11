// Dev helper: simulated players for testing without a pile of phones.
//   node scripts/bots.ts <ROOMCODE> [count=3] [playerUrl=http://localhost:8080]
// Bots join, create a profile, play every game (badly, see server/botbrain.ts) and spam a few
// emotes now and then.
import WebSocket from 'ws';
import { createBotBrain } from '../server/botbrain.ts';
import type { Emote } from '../shared/protocol.ts';

const [code, countArg = '3', base = 'http://localhost:8080'] = process.argv.slice(2);
if (!code) {
  console.error('Usage: node scripts/bots.ts <ROOMCODE> [count] [playerUrl]');
  process.exit(1);
}
const NAMES = [
  'Bärbel',
  'Kalle',
  'Uschi',
  'Detlef',
  'Gertrud',
  'Horst',
  'Moni',
  'Jürgen',
  'Heike',
  'Ralf',
];
const COLORS = ['#ff4f9a', '#ffd23f', '#3ee0d0', '#6fdc4a', '#4a8cff', '#ff9a3c', '#b36bff'];

async function bot(i: number) {
  const auth = await fetch(`${base}/api/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!auth.ok) throw new Error(`auth failed: ${auth.status}`);
  const cookie = (auth.headers.get('set-cookie') || '').split(';')[0];
  const me = (await (await fetch(`${base}/api/me`, { headers: { Cookie: cookie } })).json()) as {
    emotes?: Emote[];
  };
  const name = `${NAMES[i % NAMES.length]}${i >= NAMES.length ? i : ''}-${Math.floor(Math.random() * 90 + 10)}`;
  const create = (guest: boolean) =>
    fetch(`${base}/api/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name, color: COLORS[i % COLORS.length], guest }),
    });
  // new profiles are off unless the VIP allows them (NEW_PROFILES): play as a guest then
  let res = await create(false);
  if (res.status === 403) res = await create(true);
  if (!res.ok) throw new Error(`profile failed: ${res.status}`);
  const emotes = me.emotes || [];
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws`, { headers: { Cookie: cookie } });
  const brain = createBotBrain({ send: (o) => ws.send(JSON.stringify({ t: 'game', ...o })) });
  ws.on('message', (raw) => brain.onMessage(JSON.parse(String(raw))));
  // heartbeats keep the bot in the lobby (see the idle detection in server/rooms.ts)
  setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'hb', v: true })), 10_000);
  setInterval(() => {
    if (Math.random() < 0.3 && emotes.length) {
      const e = emotes[Math.floor(Math.random() * emotes.length)];
      for (let k = 0; k < 1 + Math.random() * 4; k++)
        setTimeout(() => ws.send(JSON.stringify({ t: 'emote', id: e.id })), k * 150);
    }
  }, 2500);
  ws.on('open', () => console.log(`[bot] ${name} ist beigetreten`));
  ws.on('close', (c) => {
    brain.stop();
    console.log(`[bot] ${name} getrennt (${c})`);
  });
}

const n = Number(countArg);
for (let i = 0; i < n; i++) bot(i).catch((e) => console.error(`[bot ${i}]`, e.message));

// Fast visual check of a 3D game scene: no lobby, no round – the game's dev module is imported
// straight into a page of the test server and photographed from named camera poses.
//
//   node scripts/scene3d.ts <game> [pose …]      → shots/<game>-<pose>.png
//
// The game provides client/games/<game>/dev3d.ts:
//   export async function setup(parent: HTMLElement): Promise<{ stage: Stage3D; poses: string[]; pose(name: string): unknown }>
//
// Needs a browser with WebGL (software rendering is fine) – in Docker:
//   docker run --rm -v "$PWD":/app -w /app -e NODE_OPTIONS=--experimental-strip-types mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c "npm i --no-save playwright-core@1.49.1 && npx tsc -p client && node scripts/scene3d.ts snapshot"
import { mkdirSync } from 'node:fs';
import { startServer } from '../test/helpers.ts';

const [game, ...want] = process.argv.slice(2);
if (!game) {
  console.error('usage: node scripts/scene3d.ts <game> [pose …]');
  process.exit(2);
}
const OUT = process.env.SHOTS || 'shots';
const W = Number(process.env.W || 844),
  H = Number(process.env.H || 390);
mkdirSync(OUT, { recursive: true });

// playwright-core is not a dependency of the app (see the Docker line above)
const { chromium } = (await import('playwright-core' as string)) as { chromium: any };
const errors: string[] = [];
const srv = await startServer();
const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e: Error) => errors.push(e.message));
  page.on('console', (m: { type(): string; text(): string }) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  // an empty page of the server's origin with the import map of the real pages
  await page.route(`${srv.P}/__scene3d`, (r: any) =>
    r.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><html><head><script type="importmap">{ "imports": { "pixi.js": "/vendor/pixi.mjs" } }</script>' +
        '<link rel="stylesheet" href="/css/pixel.css"></head><body style="margin:0"><div id="s" style="position:fixed;inset:0"></div></body></html>',
    }),
  );
  await page.goto(`${srv.P}/__scene3d`);
  const t0 = Date.now();
  // the browser side as source text (this file is type-checked without the DOM)
  const poses: string[] = await page.evaluate(`(async () => {
    const m = await import('/games/${game}/dev3d.js');
    window.__s = await m.setup(document.getElementById('s'));
    return window.__s.poses;
  })()`);
  console.log(`setup ${Date.now() - t0} ms`);
  for (const name of want.length ? want : poses) {
    if (!poses.includes(name)) {
      errors.push(`no pose ${name} (${poses.join(', ')})`);
      continue;
    }
    const info = await page.evaluate(`(() => {
      const r = window.__s.pose(${JSON.stringify(name)});
      window.__s.stage.app.render();
      return r;
    })()`);
    await page.screenshot({ path: `${OUT}/${game}-${name}.png` });
    console.log(name, JSON.stringify(info ?? {}));
  }
  // the real frame interval over 2 s (requestAnimationFrame, software GL – a phone GPU is faster)
  const fps: { ms: number; scale: number } = await page.evaluate(`new Promise((res) => {
    let n = 0;
    const t = performance.now();
    const f = () => {
      if (++n < 120 && performance.now() - t < 2000) requestAnimationFrame(f);
      else res({ ms: Math.round(((performance.now() - t) / n) * 10) / 10, scale: window.__s.stage.scale });
    };
    requestAnimationFrame(f);
  })`);
  console.log(`frame ${fps.ms} ms at ${W}×${H}, scale ${fps.scale} (software GL)`);
} finally {
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
  await srv.stop();
}

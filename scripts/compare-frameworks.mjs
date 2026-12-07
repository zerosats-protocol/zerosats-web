import { gzipSync } from 'node:zlib';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import preact from '@preact/preset-vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const scratch = await mkdtemp(join(process.cwd(), '.framework-bench-'));
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  for (const framework of ['preact', 'svelte']) {
    const root = join(scratch, framework);
    const outDir = join(root, 'dist');
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shell</title></head><body><main id="app"></main><script type="module" src="/src/main.' + (framework === 'preact' ? 'jsx' : 'js') + '"></script></body></html>');
    const plugins = framework === 'preact' ? [preact()] : [svelte()];
    if (framework === 'preact') {
      await writeFile(join(root, 'src', 'main.jsx'), `import { h, render } from 'preact';\nfunction App() { return <section><p>ZEROSATS · ZSAT</p><h1>Private value. Public rails.</h1><p>Bitcoin-native privacy, built to be verified.</p><button>Explore the protocol</button></section>; }\nrender(<App />, document.getElementById('app'));`);
    } else {
      await writeFile(join(root, 'src', 'main.js'), `import { mount } from 'svelte';\nimport App from './Shell.svelte';\nmount(App, { target: document.getElementById('app') });`);
      await writeFile(join(root, 'src', 'Shell.svelte'), `<section><p>ZEROSATS · ZSAT</p><h1>Private value. Public rails.</h1><p>Bitcoin-native privacy, built to be verified.</p><button>Explore the protocol</button></section>`);
    }
    await build({ root, configFile: false, plugins, build: { outDir, emptyOutDir: true, minify: 'esbuild', target: 'es2022', cssCodeSplit: false } });
    const assets = await (await import('node:fs/promises')).readdir(join(outDir, 'assets'));
    const js = (await Promise.all(assets.filter((file) => file.endsWith('.js')).map((file) => readFile(join(outDir, 'assets', file)))));
    const gzipBytes = js.reduce((sum, file) => sum + gzipSync(file, { level: 9 }).byteLength, 0);
    const server = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port: 0, strictPort: false }, plugins, build: { outDir } });
    const address = server.httpServer.address();
    const url = `http://127.0.0.1:${address.port}`;
    const samples = [];
    for (let run = 0; run < 7; run += 1) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.addInitScript(() => {
        (window).__screenReady = new Promise((resolve) => {
          const check = () => {
            if (document.querySelector('#app')?.textContent?.trim()) {
              requestAnimationFrame(() => resolve(performance.now()));
              observer.disconnect();
            }
          };
          const observer = new MutationObserver(check);
          observer.observe(document, { subtree: true, childList: true, characterData: true });
          check();
        });
      });
      await page.goto(url, { waitUntil: 'load' });
      samples.push(await page.evaluate(() => (window).__screenReady));
      await context.close();
    }
    await server.close();
    samples.sort((a, b) => a - b);
    results.push({ framework, gzipBytes, mobileFirstRenderMs: Math.round(samples[Math.floor(samples.length / 2)]), samples });
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
  await rm(scratch, { recursive: true, force: true });
}

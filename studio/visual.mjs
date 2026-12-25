// Captura la versión anterior y la actual (sin tema cargado) en tres tamaños, dos veces cada una,
// para separar diferencias reales del ruido de render. Uso: node pruebas/visual.mjs [anterior/index.v2.2.1.html]
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const BASE = process.argv[2] || 'anterior/index.v2.2.1.html';
const b = await chromium.launch();
for (const [w, h, n] of [[390, 844, 'iphone-vertical'], [844, 390, 'iphone-horizontal'], [1280, 800, 'pc']])
  for (const [v, tag] of [[BASE, 'base'], ['index.html', 'actual']]) for (const k of [1, 2]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 }); const p = await ctx.newPage();
    await p.goto('http://localhost:8765/' + v); await p.waitForTimeout(2500);
    await p.screenshot({ path: `/tmp/vis-${n}-${tag}-${k}.png`, fullPage: true }); await ctx.close();
  }
await b.close();

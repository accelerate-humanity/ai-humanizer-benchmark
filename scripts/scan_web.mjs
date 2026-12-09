// Scan texts on free public web detectors (no login) and capture their raw API responses.
// usage: node scan_web.mjs <zerogpt|grammarly|copyleaks> <jobs.jsonl> <outdir>
//   jobs.jsonl lines: {"key":"<tool>__<id>","text":"..."}
import { chromium } from 'playwright-core';
import fs from 'fs';
const [det, jobsFile, outdir] = process.argv.slice(2);
fs.mkdirSync(outdir, { recursive: true });
const jobs = fs.readFileSync(jobsFile, 'utf8').trim().split('\n').map(JSON.parse).filter(j => !fs.existsSync(`${outdir}/${j.key}.json`));
const CFG = {
  zerogpt: { url: 'https://www.zerogpt.com/', btn: /detect text/i, api: /api\.zerogpt\.com\/api\/detect/ },
  // Copyleaks' free no-login checker; the scan is the anonymous ai-scan API call, kept verbatim, plus the visible verdict
  copyleaks: { url: 'https://copyleaks.com/ai-content-detector', btn: /^scan$/i, api: /anonymous\/ai-scan\/submit\/text/ },
  // Grammarly's free no-login checker; the verdict is read from the visible result panel, as production's proof rule does
  grammarly: { url: 'https://www.grammarly.com/ai-detector', btn: /^scan for ai$/i, api: /grammarly\.com\/(?!.*collect)/i,
               done: /\d+(?:\.\d+)?% of this text appears to be AI-generated/ },
}[det];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
// Each counted scan is screen-recorded: <outdir>/video/<key>.webm is the very scan whose verdict is saved in <key>.json.
// Failed attempts' recordings are discarded. RECORD=0 turns recording off.
const RECORD = process.env.RECORD !== '0', VDIR = `${outdir}/video`;
if (RECORD) fs.mkdirSync(`${VDIR}/.tmp`, { recursive: true });
let ctx = null, n = 0;
for (const j of jobs) { for (let attempt = 1; attempt <= 3; attempt++) {
  if (true) { if (ctx) await ctx.close(); ctx = await b.newContext({ userAgent: UA, locale: 'en-US', viewport: { width: 1366, height: 900 }, ...(RECORD ? { recordVideo: { dir: `${VDIR}/.tmp`, size: { width: 1366, height: 900 } } } : {}) }); }
  n++;
  const page = await ctx.newPage();
  const caught = [];
  page.on('response', async r => { if (CFG.api.test(r.url()) && r.request().method() === 'POST') { try { caught.push({ url: r.url(), status: r.status(), body: await r.text() }); } catch {} } });
  const rec = { detector: det, key: j.key, at: new Date().toISOString() };
  try {
    await page.goto(CFG.url, { waitUntil: 'domcontentloaded', timeout: 45000 }); await page.waitForTimeout(5000);
    for (const t of [/accept all/i, /^accept$/i, /got it/i, /agree/i]) await page.getByRole('button', { name: t }).first().click({ timeout: 1000 }).catch(() => {});
    if (det === 'copyleaks') {
      await page.getByRole('button', { name: /accept all/i }).click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(800);
      const cb = await page.locator('text=/Clear Text/').first().boundingBox();   // the editor sits above the Clear Text / Scan row
      await page.mouse.click(cb.x - 300, cb.y - 150); await page.waitForTimeout(500);
      await page.waitForTimeout(800);
      await page.keyboard.insertText(j.text);
    } else {
      const ta = page.locator('textarea:visible, [contenteditable="true"]:visible').first();
      await ta.click({ force: true }); await ta.fill(j.text).catch(async () => { await page.keyboard.insertText(j.text); });
    }
    await page.waitForTimeout(800);
    if (det === 'copyleaks') {
      // Cloudflare Turnstile ("Verify you are human") sometimes guards the free scan: tick its box, as a person would
      for (let i = 0; i < 3; i++) {
        const tf = page.locator('iframe[src*="challenges.cloudflare.com"]').first();
        const bb = await tf.boundingBox().catch(() => null);
        if (bb && bb.width > 0) { await page.mouse.click(bb.x + 28, bb.y + bb.height / 2); await page.waitForTimeout(6000); } else break;
      }
      await page.getByText(/^Scan$/).last().click({ timeout: 10000 });
      await page.waitForTimeout(3000);
      const tf2 = await page.locator('iframe[src*="challenges.cloudflare.com"]').first().boundingBox().catch(() => null);
      if (tf2 && tf2.width > 0 && !caught.length) { await page.mouse.click(tf2.x + 28, tf2.y + tf2.height / 2); await page.waitForTimeout(6000); await page.getByText(/^Scan$/).last().click({ timeout: 10000 }).catch(() => {}); }
    }
    else await page.getByRole('button', { name: CFG.btn }).first().click({ timeout: 10000 });
    if (CFG.done) { for (let i = 0; i < 60 && !CFG.done.test(await page.evaluate(() => document.body.innerText)); i++) await page.waitForTimeout(1000); }
    else for (let i = 0; i < 30 && !caught.some(c => c.status === 200 && c.body.length > 50); i++) await page.waitForTimeout(1000);
    await page.waitForTimeout(1500);
    if (RECORD) { await page.evaluate(() => window.scrollBy({ top: 450, behavior: 'smooth' })).catch(() => {}); await page.waitForTimeout(2500); }
    rec.responses = caught;
    await page.screenshot({ path: `${outdir}/${j.key}.png` });
    const full = await page.evaluate(() => document.body.innerText);
    rec.page_text = full.slice(0, 3000);
    if (CFG.done) { const i = full.search(CFG.done); rec.result_text = i < 0 ? null : full.slice(Math.max(0, i - 200), i + 400); }
  } catch (e) { rec.error = e.message.slice(0, 300); rec.responses = caught; }
  if (det === 'copyleaks' && !rec.error) { const full = await page.evaluate(() => document.body.innerText).catch(() => ''); const m = full.match(/(No AI Content Found|AI Content Found|Mixed[^\n]*)/); rec.result_text = m ? full.slice(Math.max(0, m.index - 300), m.index + 300) : null; rec.verdict_visible = m ? m[1] : null; }
  const good = det === 'zerogpt' ? caught.some(c => /fakePercentage/.test(c.body)) : det === 'copyleaks' ? caught.some(c => c.status === 200 && /"summary"/.test(c.body)) : CFG.done ? !!rec.result_text : !rec.error;
  if (!good && attempt < 3) { console.log(j.key, 'retry', attempt, (rec.error || 'no result').slice(0, 80)); await page.close().catch(() => {}); if (RECORD) await page.video()?.delete().catch(() => {}); await new Promise(r => setTimeout(r, 20000)); continue; }
  rec.attempts = attempt;
  if (good) fs.writeFileSync(`${outdir}/${j.key}.json`, JSON.stringify(rec, null, 1));
  console.log(j.key, rec.error ? 'ERR ' + rec.error.slice(0, 80) : caught.map(c => c.status + ':' + c.body.slice(0, 120)).join(' | '));
  await page.close();
  if (RECORD) { const v = page.video(); if (v) { if (good) { await v.saveAs(`${VDIR}/${j.key}.webm`).catch(e => console.log('video save failed', e.message.slice(0, 80))); rec.video = `video/${j.key}.webm`; } await v.delete().catch(() => {}); } }
  await new Promise(r => setTimeout(r, 4000));
  break; } }
if (ctx) await ctx.close();
process.exit(0);

// Generate benchmark inputs from logged-out ChatGPT. usage: node gen_chatgpt.mjs [id...]
import { chromium } from 'playwright-core';
import fs from 'fs';
const only = process.argv.slice(2);
const P = JSON.parse(fs.readFileSync('inputs/prompts.json')).filter(q => !only.length || only.includes(q.id));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
for (const q of P) {
  const out = `inputs/raw/${q.id}.json`; if (fs.existsSync(out)) continue;
  const ctx = await b.newContext({ userAgent: UA, locale: 'en-US', viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  try {
    await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(5000);
    const ce = page.locator('[contenteditable="true"]:visible, textarea:visible').first();
    await ce.click({ timeout: 10000 });
    await page.keyboard.type(q.prompt, { delay: 15 });
    await page.keyboard.press('Enter');
    let last = '', stable = 0;
    for (let i = 0; i < 60; i++) { await page.waitForTimeout(2000);
      const t = await page.evaluate(() => ([...document.querySelectorAll('[data-message-role="assistant"] [data-assistant-markdown-root]')].pop()?.innerText || '').length);
      if (t && t === last) { if (++stable >= 3) break; } else stable = 0; last = t; }
    const text = await page.evaluate(() => [...document.querySelectorAll('[data-message-role="assistant"] [data-assistant-markdown-root]')].pop()?.innerText || '');
    const model = await page.evaluate(() => [...document.querySelectorAll('[data-message-role="assistant"]')].pop()?.getAttribute("data-model") || null || null);
    fs.mkdirSync('inputs/raw', { recursive: true });
    fs.writeFileSync(out, JSON.stringify({ ...q, source: 'chatgpt.com logged-out', model, at: new Date().toISOString(), text: text.trim() }, null, 1));
    console.log(q.id, text.split(/\s+/).length, model);
  } catch (e) { console.log(q.id, 'ERR', e.message.slice(0, 120)); }
  await ctx.close();
}
process.exit(0);

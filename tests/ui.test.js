/* Opens the originals and the merged app side by side and compares every screen pixel by pixel.
   Chrome sometimes smooths text and the logo slightly differently between two runs of the SAME page, so a screen
   that differs by about 1,000 pixels should be judged over a few runs: it must be identical in at least one.
   node tests/ui.test.js <original vocab folder> <original pronunciation folder> <output folder> [desktop|phone|switching] */
const assert = require('assert'), path = require('path'), fs = require('fs');
const {chromium} = require('playwright');
const {load} = require('./gas');
const [vd, pd, out, part] = process.argv.slice(2);
const root = path.join(__dirname, '..');
fs.mkdirSync(out, {recursive: true});
const {V, P, teacher} = require('./fixture').originals(vd + '/apps-script/Code.gs', pd + '/apps-script/Code.gs');
const M = load(root + '/apps-script/Code.gs', 'merged', {ADMIN_USERNAME: 'coach', ADMIN_PASSWORD: 'pw', VOCAB_SHEET_ID: 'vocab', PRON_SHEET_ID: 'pron', PRON_PEPPER: P.props.PEPPER});
M.run('importLiveData');
const dirs = {'vocab.test': [vd, V], 'pron.test': [pd, P], 'smp.test': [root, M]};
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/png', '.woff2': 'font/woff2'};
let bad = 0, count = 0, requests = [];
const say = (ok, name, extra = '') => { count++; if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + name + ' ' + extra); };

(async () => {
  const browser = await chromium.launch();
  async function open(host, viewport) {
    const ctx = await browser.newContext({viewport, reducedMotion: 'reduce'});
    const page = await ctx.newPage(); page.errors = []; page.offline = false;
    page.on('pageerror', e => page.errors.push(e.message));
    page.on('dialog', d => d.accept());
    await ctx.route('http://*.test/**', r => {
      const u = new URL(r.request().url()), f = path.join(dirs[u.host][0], u.pathname === '/' ? 'index.html' : u.pathname);
      if (!fs.existsSync(f)) { page.errors.push('404 ' + u.pathname); return r.fulfill({status: 404}); }
      return r.fulfill({body: fs.readFileSync(f), contentType: mime[path.extname(f)]});
    });
    await ctx.route('https://script.google.com/**', async r => {
      if (page.offline) return r.abort();
      const b = JSON.parse(r.request().postData()); requests.push(b.action);
      if (page.delay) await new Promise(x => setTimeout(x, page.delay));
      return r.fulfill({json: dirs[host][1].post(b), headers: {'access-control-allow-origin': '*'}});
    });
    await page.addInitScript(() => { ['Maria Lopez', 'Luis Vega'].forEach(n => { localStorage.setItem('vet.tour.' + n, '1'); if (!localStorage.getItem('showtour')) localStorage.setItem('smp.tour.' + n, '1'); }); });
    await page.goto('http://' + host + '/');
    return page;
  }
  const cmp = await (await browser.newContext()).newPage();
  const diff = (a, b) => cmp.evaluate(async ([a, b]) => {
    const px = async s => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return [i.width, i.height, c.getImageData(0, 0, i.width, i.height).data]; };
    const [w, h, x] = await px(a), [w2, h2, y] = await px(b);
    if (w !== w2 || h !== h2) return `size ${w}x${h} vs ${w2}x${h2}`;
    let n = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 6) n++;
    return n;
  }, [a.toString('base64'), b.toString('base64')]);
  const settle = async p => { await p.waitForTimeout(250); await p.evaluate(() => document.fonts.ready); await p.mouse.move(0, 0); await p.waitForTimeout(120); };
  async function same(name, a, b) {
    await settle(a); await settle(b);
    const [x, y] = [await a.screenshot({animations: 'disabled'}), await b.screenshot({animations: 'disabled'})];
    const d = await diff(x, y), good = d >= 0 && d <= 5; /* a few pixels of edge smoothing on the round button */
    if (!good) { fs.writeFileSync(`${out}/${name}-original.png`.replace(/ /g, '_'), x); fs.writeFileSync(`${out}/${name}-merged.png`.replace(/ /g, '_'), y); }
    say(good, name, good ? 'identical' : String(d));
  }
  const both = async (ps, fn) => { for (const p of ps) await fn(p); };
  const vlogin = async (p, u, pw, admin) => { if (admin) await p.click('#tabAdmin'); await p.fill('#lu', u); await p.fill('#lp', pw); await p.click('#loginForm button[type=submit]'); await p.waitForSelector('#smpBar, #main *', {state: 'attached'}); await p.waitForTimeout(400); };
  const setApps = (name, apps) => { const u = M.ctx.rows('Users').find(x => x.Username === name); u.Apps = apps; M.ctx.updateRow('Users', u); };
  const hideBar = p => p.addStyleTag({content: '#smpBar{display:none!important}body.smp-bar{--smp-bar:0px!important}'});

  for (const [size, vp] of [['desktop', {width: 1200, height: 850}], ['phone', {width: 390, height: 800}]]) {
    if (part && part !== size) continue;
    // Learner, Vocab only
    setApps('maria', 'vocab');
    let a = await open('vocab.test', vp), b = await open('smp.test', vp), ps = [a, b];
    await both(ps, p => vlogin(p, 'maria', '11111'));
    for (const v of ['practice', 'rules', 'decks', 'activity', 'progress']) { await both(ps, p => p.click(`[data-view=${v}]`)); await same(`${size} vocab learner ${v}`, a, b); }
    await both(ps, async p => { await p.click('[data-view=decks]'); await p.click('[data-deck] >> text=Income'); }); await same(`${size} vocab learner deck`, a, b);
    await both(ps, p => p.click('[data-act=newCard]')); await same(`${size} vocab learner new card`, a, b);
    await both(ps, async p => { await p.click('[data-act=closeModal]'); await p.click('[data-view=practice]'); await p.click('[data-act=showPick]'); }); await same(`${size} vocab learner pick deck`, a, b);
    say(!(await b.isVisible('#smpBar')), `${size} no switch for a one-app learner`);

    // Learner, Pronunciation only
    setApps('maria', 'pron');
    const c = await open('pron.test', vp), d = await open('smp.test', vp); ps = [c, d];
    await c.fill('#login-username', 'Maria'); await c.fill('#login-code', '22222'); await c.click('#login-form button');
    await vlogin(d, 'maria', '11111');
    // Chrome resamples an image it has already drawn at another size (the sign-in logo), so compare freshly opened pages
    await both(ps, async p => { await p.reload(); await p.waitForSelector('[data-practice]'); });
    await same(`${size} pron learner practice`, c, d);
    for (const v of ['activity', 'library']) { await both(ps, p => p.click(`[data-go=${v}]`)); await same(`${size} pron learner ${v}`, c, d); }
    await both(ps, p => p.click('[data-add]')); await same(`${size} pron learner add item`, c, d);
    await both(ps, async p => { await p.click('[data-close]'); await p.click('[data-sw=completed]'); await p.click('[data-wid]'); }); await same(`${size} pron learner word`, c, d);
    await both(ps, async p => { await p.click('[data-go=practice]'); await p.click('[data-practice]'); await p.click('[data-wid] >> text=Front Desk'); }); await same(`${size} pron learner pick`, c, d);
    await both(ps, async p => { await p.click('[data-go-session]'); for (let i = 0; i < 5; i++) await p.click('#tap-btn'); await p.locator('#session-timer').evaluate(e => e.style.visibility = 'hidden'); }); await same(`${size} pron session`, c, d);
    await both(ps, p => p.click('#stop-btn')); await same(`${size} pron session stop`, c, d);
    await both(ps, async p => { await p.click('[data-yes]'); await p.waitForTimeout(3200); }); await same(`${size} pron after session`, c, d);

    // Admin
    setApps('maria', 'vocab,pron');
    const e = await open('vocab.test', vp), f = await open('smp.test', vp); ps = [e, f];
    await both(ps, p => vlogin(p, 'coach', 'pw', true)); await hideBar(f);
    await both(ps, p => p.waitForTimeout(3600));
    for (const v of ['new', 'assignments', 'suggestions']) { await both(ps, p => p.click(`[data-view=${v}]`)); await same(`${size} vocab admin ${v}`, e, f); }
    await both(ps, async p => { await p.click('[data-view=learners]'); await p.click('[data-adm=openLearner] >> text=Maria'); });
    for (const v of ['activity', 'decks', 'progress', 'assigned']) { await both(ps, p => p.click(`[data-adm=ltab][data-id=${v}]`)); await same(`${size} vocab admin learner ${v}`, e, f); }
    const g = await open('pron.test', vp), h = f; ps = [g, h];
    await g.fill('#login-username', teacher.u); await g.fill('#login-code', teacher.c); await g.click('#login-form button'); await g.waitForSelector('#nl-form');
    await h.click('[data-view=learners]'); await h.evaluate(() => document.querySelector('[data-smp=pron]').click()); await h.waitForSelector('#nl-form');
    await both(ps, async p => { await p.reload(); await p.waitForSelector('#nl-form'); }); await hideBar(h);
    await same(`${size} pron admin new learner`, g, h);
    await both(ps, async p => { await p.click('[data-admin=learners]'); await p.click('[data-lid] >> text=Maria'); await p.waitForSelector('[data-menu=activity]'); });
    await same(`${size} pron admin learner`, g, h);
    await both(ps, p => p.click('[data-menu=activity]')); await same(`${size} pron admin learner activity`, g, h);
    await both(ps, async p => { await p.click('[data-crumb="1"]'); await p.click('[data-menu=library]'); }); await same(`${size} pron admin learner library`, g, h);
    for (const [n, p] of Object.entries({a, b, c, d, e, f, g})) say(!p.errors.length, `${size} no page errors (${n})`, p.errors.join(' | '));
    for (const p of [a, b, c, d, e, f, g]) await p.context().close();
  }

  // ---------- Switching ----------
  if (!part || part === 'switching') {
  const vp = {width: 1200, height: 850};
  setApps('maria', 'vocab,pron');
  let p = await open('smp.test', vp);
  await p.screenshot({path: out + '/signin.png'});
  await vlogin(p, 'maria', '11111');
  await p.click('[data-view=decks]'); await settle(p); await p.screenshot({path: out + '/learner-vocab.png'});
  await p.click('[data-smp=pron]'); await p.waitForSelector('[data-practice]'); await p.click('[data-go=library]'); await settle(p); await p.screenshot({path: out + '/learner-pron.png'});
  await p.click('[data-smp=vocab]'); await settle(p); say(await p.isVisible('text=Money words') && !(await p.isVisible('[data-go=library]')), 'learner switch keeps the place');
  await p.reload(); await p.waitForTimeout(500); say(await p.isVisible('#nav'), 'reload opens the last app');
  await p.click('[data-smp=pron]'); await p.reload(); await p.waitForSelector('[data-practice]'); say(true, 'reload opens the last app (pronunciation)');
  setApps('maria', 'vocab'); await p.reload(); await p.waitForSelector('#nav button'); await p.waitForTimeout(400);
  say(!(await p.isVisible('#smpBar')) && !(await p.isVisible('[data-practice]')), 'removed access moves the learner to the app they have');
  setApps('maria', 'vocab,pron'); await p.reload(); await p.waitForSelector('[data-smp=pron]'); await p.click('[data-smp=pron]'); await p.waitForSelector('[data-practice]');
  await p.click('[data-go=practice]'); await p.click('[data-practice]'); await p.click('[data-wid] >> text=Front Desk'); await p.click('[data-go-session]'); await p.click('#tap-btn');
  p.offline = true; await p.click('#stop-btn'); await p.click('[data-yes]'); await p.waitForTimeout(300);
  say(await p.isVisible('#tap-btn') && await p.isVisible('.toast >> text=Could not save'), 'offline: the pronunciation session stays open');
  p.offline = false; await p.click('#stop-btn'); await p.click('[data-yes]'); await p.waitForSelector('.cal');
  await p.click('#app-view [data-logout]'); await p.waitForSelector('#login:not(.hidden)'); say(!(await p.isVisible('#smpBar')), 'log out from pronunciation');
  await vlogin(p, 'kenji', '33333'); await p.waitForSelector('[data-practice]'); await p.click('[data-go=library]'); say(!(await p.isVisible('text=exclamation')) && !(await p.isVisible('#smpBar')), 'next learner on the same device sees only their own data');
  say(!p.errors.length, 'no page errors', p.errors.join(' | ')); await p.context().close();

  p = await open('smp.test', vp);
  await vlogin(p, 'coach', 'pw', true); await p.click('[data-adm=openLearner] >> text=Maria'); await p.click('[data-id=progress][data-adm=ltab]'); await settle(p); await p.screenshot({path: out + '/admin-vocab.png'});
  await p.click('[data-smp=pron]'); await p.waitForSelector('[data-menu=activity]'); say(await p.isVisible('.crumb.current >> text=Maria Lopez'), 'admin switch opens the same student');
  await p.waitForTimeout(3600); await p.click('[data-menu=activity]'); await settle(p); await p.screenshot({path: out + '/admin-pron.png'});
  await p.click('[data-crumb="0"]'); await p.click('[data-lid] >> text=Luis'); await p.waitForSelector('[data-give]'); await settle(p); await p.screenshot({path: out + '/admin-noaccess.png'});
  await p.click('[data-give]'); await p.waitForSelector('[data-give]', {state: 'detached'});
  await p.click('[data-smp=vocab]'); await p.waitForTimeout(500); say(await p.isVisible('h1 >> text=Luis Vega'), 'and back, with the student opened in pronunciation');
  await p.click('[data-id=settings]'); await p.click('[data-adm=setting][data-id=access]'); await settle(p); await p.screenshot({path: out + '/admin-access.png'});
  say(await p.locator('.smp-access input:checked').count() === 2, 'access given in one console shows in the other');
  await p.uncheck('.smp-access input[value=pron]'); await p.click('[data-smp-save]'); await p.waitForTimeout(300);
  await p.click('[data-smp=pron]'); await p.waitForTimeout(500); say(await p.isVisible('[data-give]') === true, 'access removed shows in pronunciation', '');
  await p.click('[data-crumb="0"]'); await p.click('[data-lid] >> text=Kenji'); await p.click('[data-menu=settings]'); await p.click('[data-menu=delete]'); await p.click('[data-yes]'); await p.waitForTimeout(400);
  await p.click('[data-smp=vocab]'); await p.waitForTimeout(500); say(!(await p.isVisible('.tile >> text=Kenji')) && await p.isVisible('.tile >> text=Luis'), 'deleted in one console, gone in the other');
  await p.click('[data-view=new]'); await p.fill('#wizIn', 'half-typed'); await p.click('[data-smp=pron]'); await p.waitForTimeout(400); await p.click('[data-smp=vocab]'); await p.waitForTimeout(400);
  say(await p.inputValue('#wizIn') === 'half-typed', 'a half-filled form survives switching');
  p.delay = 300; await p.click('[data-smp=pron]'); await p.click('[data-smp=vocab]', {force: true}).catch(() => {}); await p.waitForTimeout(1500);
  say(await p.locator('#smpBar .on').count() === 1, 'fast double switching is safe');
  M.ctx.revokeAll('ADMIN'); p.delay = 0; await p.evaluate(() => document.querySelector('[data-smp]:not(.on)').click()); await p.waitForTimeout(500);
  say(await p.isVisible('#login') && await p.isVisible('text=expired'), 'expired sign-in returns to the sign-in page');
  say(!p.errors.length, 'no page errors', p.errors.join(' | '));

  p = await open('smp.test', {width: 390, height: 800}); await vlogin(p, 'maria', '11111'); await settle(p); await p.screenshot({path: out + '/phone-vocab.png'});
  await p.click('[data-smp=pron]'); await p.waitForSelector('[data-practice]'); await settle(p); await p.screenshot({path: out + '/phone-pron.png'});
  p = await open('smp.test', vp); await p.evaluate(() => { localStorage.setItem('showtour', '1'); localStorage.removeItem('smp.tour.Maria Lopez'); }); await p.reload(); await vlogin(p, 'maria', '11111'); await p.click('[data-smp=pron]'); await p.waitForTimeout(1200);
  say(!(await p.isVisible('#tourCard')), 'the vocab tour never covers pronunciation');
  }
  await browser.close();
  console.log(`${count - bad} of ${count} checks passed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

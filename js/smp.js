/* SMP shell: one sign-in, app access, and the switch between apps.
   To add an app later: add it to `apps` here and to SMP_APPS in apps-script/Code.gs, then handle it in open(). */
const SMP = (() => {
  const apps = [
    {key: 'vocab', name: 'Vocab Expansion', title: 'Vocab Expansion Training'},
    {key: 'pron', name: 'Pronunciation', title: 'Pronunciation Training'}
  ];
  const nameOf = key => apps.find(a => a.key === key).name;
  let current = '', entered = {}, switching = false;

  const role = () => localStorage.getItem(LS.role);
  const access = () => {
    try { return JSON.parse(localStorage.getItem(LS.apps)) || ['vocab']; } catch (e) { return ['vocab']; }
  };

  /* Same server and token as Vocab Expansion, with the plain error messages Pronunciation had */
  async function request(action, params = {}) {
    try { return await apiCall(action, params); }
    catch (err) {
      if (err.offline) throw new Error('You are offline. Check your connection and try again.');
      if (/expired/i.test(err.message)) throw new Error('Please log in again.');
      throw err;
    }
  }

  function drawBar() {
    const mine = apps.filter(a => access().includes(a.key));
    const show = mine.length > 1;
    $('#smpBar').classList.toggle('hidden', !show);
    document.body.classList.toggle('smp-bar', show);
    $('#smpBar').innerHTML = mine.map(a =>
      `<button type="button" data-smp="${a.key}" class="${a.key === current ? 'on' : ''}" aria-pressed="${a.key === current}">${a.name}</button>`).join('');
  }

  function setCurrent(key) {
    current = key;
    localStorage.setItem(LS.app, key);
    document.body.classList.toggle('smp-pron', key === 'pron');
    $('#pron').classList.toggle('hidden', key !== 'pron');
    document.title = apps.find(a => a.key === key).title;
    drawBar();
  }

  /* Opens an app. The first time it loads as it does on its own; after that it stays where it was left.
     For the admin, the learner that is open in one app opens in the other. */
  async function open(key) {
    if (switching || key === current) return;
    switching = true;
    const from = current, first = !entered[key], admin = role() === 'admin';
    const learnerId = !admin || !from ? null : from === 'vocab' ? (S.adminTarget && S.adminTarget.id) : PRON.learnerId();
    setCurrent(key);
    scrollTo(0, 0);
    try {
      entered[key] = true;
      if (key === 'vocab') {
        if (first) await enter();
        if (admin && from) await syncVocab(learnerId, first);
      } else {
        if (first) await PRON.enter({role: admin ? 'teacher' : 'student', display_name: localStorage.getItem(LS.name) || ''});
        if (admin && from && (!first || learnerId)) await PRON.syncAdmin(learnerId);
      }
    } catch (err) {
      if (localStorage.getItem(LS.token)) {
        entered[key] = false; /* load again next time */
        if (key === 'pron') PRON.fail(err.message); else toast(err.message);
      }
    } finally { switching = false; }
  }

  async function syncVocab(learnerId, fresh) {
    if (!fresh) await refreshAdmin();
    const u = (S.adminList || []).find(x => x.UserID === learnerId);
    if (u && S.adminTarget && S.adminTarget.id === u.UserID) S.adminTarget.name = u.DisplayName;
    else if (u) {
      S.adminTarget = {id: u.UserID, name: u.DisplayName}; S.data = null; admSubReset();
      await load();
      return show('learners');
    } else if (S.adminTarget) { S.adminTarget = null; S.data = null; admSubReset(); }
    if (S.view === 'learners') renderView();
  }

  /* After sign-in, or when the page opens with a saved sign-in */
  async function start(justSignedIn) {
    entered = {}; current = '';
    $('#login').classList.add('hidden');
    const last = localStorage.getItem(LS.app);
    const go = () => open(access().includes(last) ? last : access()[0]);
    if (justSignedIn) return go();
    const opening = go();
    /* Access may have changed since the last visit */
    try {
      const m = await request('me');
      localStorage.setItem(LS.apps, JSON.stringify(m.apps));
      await opening;
      if (!localStorage.getItem(LS.token)) return;
      drawBar();
      if (!m.apps.includes(current)) await open(m.apps[0]);
    } catch (err) { /* offline or signed out: the app itself has already said so */ }
  }

  function reset() {
    PRON.reset();
    entered = {}; current = ''; switching = false;
    document.body.classList.remove('smp-pron', 'smp-bar');
    $('#smpBar').classList.add('hidden');
    $('#pron').classList.add('hidden');
    document.title = 'Speaking Mastery Protocol';
  }

  /* ---------- App access (admin) ---------- */
  const accessText = list => apps.filter(a => (list || []).includes(a.key)).map(a => a.name).join(' and ');
  const setApps = (userId, list) => request('adminSetApps', {userId, apps: list});

  function accessDialog(u) {
    admShowDialog(`<div class="rowb"><h2>App access</h2><button class="ghost" data-adm="closeDialog" aria-label="Close">✕</button></div>
      <div class="smp-access">${apps.map(a => `<label><input type="checkbox" value="${a.key}" ${u.Apps.includes(a.key) ? 'checked' : ''}>${a.name}</label>`).join('')}</div>
      <div class="rowb end" style="margin-top:20px"><button class="ghost" data-adm="closeDialog">Cancel</button>
        <button class="primary" data-smp-save="${esc(u.UserID)}">Save</button></div>`);
  }
  function noAccessNotice(id) {
    const u = (S.adminList || []).find(x => x.UserID === id);
    if (!u || u.Apps.includes('vocab')) return '';
    return `<div class="notice" style="margin:14px 0 0"><span>${esc(u.DisplayName)} cannot open ${nameOf('vocab')} yet.</span>
      <button class="primary" data-smp-give="${esc(id)}">Give access</button></div>`;
  }

  document.addEventListener('click', async e => {
    const sw = e.target.closest('[data-smp]');
    if (sw) return open(sw.dataset.smp);
    const save = e.target.closest('[data-smp-save]');
    if (save) {
      const list = [...document.querySelectorAll('.smp-access input:checked')].map(i => i.value);
      if (!list.length) return toast('Choose at least one app.');
      if (await admCall('adminSetApps', {userId: save.dataset.smpSave, apps: list}, 'Access updated')) { closeModal(); renderView(); }
      return;
    }
    const give = e.target.closest('[data-smp-give]');
    if (give) {
      const u = S.adminList.find(x => x.UserID === give.dataset.smpGive);
      if (await admCall('adminSetApps', {userId: u.UserID, apps: [...u.Apps, 'vocab']}, 'Access given')) renderView();
    }
  });

  return {apps, request, start, reset, current: () => current, accessText, accessDialog, noAccessNotice, setApps};
})();

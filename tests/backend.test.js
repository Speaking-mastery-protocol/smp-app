/* Runs the merged backend against data made by the two original backends.
   node tests/backend.test.js <original vocab Code.gs> <original pronunciation Code.gs> */
const assert = require('assert'), path = require('path');
const {load} = require('./gas');
const fixture = require('./fixture');
const [vf, pf] = process.argv.slice(2);
const dump = b => JSON.stringify(Object.values(b.s).map(x => [x.name, x.d]));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

const {V, P} = fixture.originals(vf, pf);
const before = dump(V.book) + dump(P.book);
const M = load(path.join(__dirname, '../apps-script/Code.gs'), 'merged',
  {ADMIN_USERNAME: 'coach', ADMIN_PASSWORD: 'pw', VOCAB_SHEET_ID: 'vocab', PRON_SHEET_ID: 'pron', PRON_PEPPER: P.props.PEPPER});
const fails = (b, re) => { const r = M.post(b); assert(!r.ok && re.test(r.error), JSON.stringify(r)); };
const login = (u, p) => M.ok({action: 'login', role: 'learner', username: u, password: p});

t('preview writes nothing', () => { M.run('previewImport'); assert.equal(Object.keys(M.book.s).length, 0); console.log(M.logs[0].replace(/^/gm, '      ')); });
t('import refuses a live sheet', () => {
  const X = load(path.join(__dirname, '../apps-script/Code.gs'), 'tmp', {...M.props, SHEET_ID: 'vocab'});
  assert.throws(() => X.run('previewImport'), /new Sheet/);
});
t('import refuses the wrong Sheet and accepts a full address', () => {
  const X = load(path.join(__dirname, '../apps-script/Code.gs'), 'tmp2', {...M.props, PRON_SHEET_ID: 'vocab'});
  assert.throws(() => X.run('previewImport'), /PRON_SHEET_ID points to "vocab", which is not the Pronunciation Sheet/);
  X.props.PRON_SHEET_ID = 'https://docs.google.com/spreadsheets/d/pron/edit?gid=0'; X.run('previewImport');
});
t('import runs once only', () => { M.run('importLiveData'); assert.throws(() => M.run('importLiveData'), /already has learners/); });
t('the live sheets are unchanged', () => assert.equal(dump(V.book) + dump(P.book), before));

let maria = login('maria', '11111');
t('learner in both apps: one account, vocab password', () => { assert.deepEqual(maria.apps, ['vocab', 'pron']); fails({action: 'login', role: 'learner', username: 'maria', password: '22222'}, /Wrong/); });
t('vocab data is identical to the original', () => {
  const vt = V.ok({action: 'login', role: 'learner', username: 'maria', password: '11111'}).token;
  const q = {action: 'getData', localDate: '2026-12-29'};
  assert.deepEqual(M.ok({...q, token: maria.token}), V.ok({...q, token: vt}));
});
t('pronunciation data is identical to the original', () => {
  const pt = P.ok({action: 'login', username: 'Maria', code: '22222'}).token;
  assert.deepEqual(M.ok({action: 'pron.getWords', token: maria.token}).words, P.ok({action: 'getWords', token: pt}).words);
  assert.deepEqual(M.ok({action: 'pron.getSessions', token: maria.token}).sessions, P.ok({action: 'getSessions', token: pt}).sessions);
});
t('pronunciation-only learner keeps the code, twice (old hash, then new hash)', () => {
  assert.deepEqual(login('kenji', '33333').apps, ['pron']);
  assert(M.ctx.rows('Users').find(u => u.Username === 'kenji').PasswordHash.startsWith('h:'));
  login('kenji', '33333'); fails({action: 'login', role: 'learner', username: 'kenji', password: '99999'}, /Wrong/);
});
t('access is enforced by the server', () => {
  const k = login('kenji', '33333').token, l = login('luis', '44444').token;
  fails({action: 'getData', token: k}, /does not have access to Vocab/);
  fails({action: 'saveTopic', name: 'x', token: k}, /does not have access to Vocab/);
  fails({action: 'pron.getWords', token: l}, /does not have access to Pron/);
  fails({action: 'pron.listStudents', token: l}, /Not allowed/);
  fails({action: 'adminSetApps', token: l}, /Admins only/);
  fails({action: 'pron.getWords', token: 'nope'}, /expired/);
});
t('a session stopped early is saved as Incomplete', () => {
  const l = login('maria', '11111').token, get = () => M.ok({action: 'getData', token: l, localDate: '2026-12-29'});
  const deckId = get().decks.find(d => d.Name === 'Income').DeckID;
  const s = M.ok({action: 'startSession', deckId, localDate: '2026-12-29', token: l});
  M.ok({action: 'finishSession', sessionId: s.sessionId, partial: true, token: l});
  assert.equal(get().sessions.find(x => x.SessionID === s.sessionId).Status, 'Incomplete');
});
const coach = M.ok({action: 'login', role: 'admin', username: 'coach', password: 'pw'}).token;
const uidOf = name => M.ctx.rows('Users').find(u => u.Username === name).UserID;
t('admin gives and removes access', () => {
  const l = login('luis', '44444').token;
  M.ok({action: 'adminSetApps', userId: uidOf('luis'), apps: ['vocab', 'pron'], token: coach});
  assert.deepEqual(M.ok({action: 'me', token: l}).apps, ['vocab', 'pron']);
  const w = M.ok({action: 'pron.addWord', text: 'Front Desk', type: 'Word Transition', token: l}).word;
  M.ok({action: 'pron.saveSession', word_id: w.word_id, started_at: '2026-12-29T01:00:00.000Z', duration_seconds: 9.7, repetitions: 5, status: 'Completed', token: l});
  assert.equal(M.ok({action: 'pron.getWords', token: l}).words[0].status, 'Completed');
  M.ok({action: 'adminSetApps', userId: uidOf('luis'), apps: ['vocab'], token: coach});
  fails({action: 'pron.getWords', token: l}, /does not have access/);
  fails({action: 'adminSetApps', userId: uidOf('luis'), apps: [], token: coach}, /at least one/);
});
t('both consoles list every learner', () => {
  assert.equal(M.ok({action: 'adminListLearners', token: coach}).length, 3);
  assert.equal(M.ok({action: 'pron.listStudents', token: coach}).students.length, 3);
});
t('create, edit, new code and delete from the pronunciation console', () => {
  const s = M.ok({action: 'pron.createStudent', username: 'ana', display_name: '', code: '55555', token: coach}).student;
  assert.deepEqual(s.apps, ['pron']);
  fails({action: 'pron.createStudent', username: 'ANA', code: '55555', token: coach}, /taken/);
  fails({action: 'pron.createStudent', username: 'a b', code: '55555', token: coach}, /3-30/);
  M.ok({action: 'pron.updateStudent', student_id: s.user_id, username: 'ana2', token: coach});
  M.ok({action: 'pron.setStudentCode', student_id: s.user_id, code: '66666', token: coach});
  login('ana2', '66666');
  M.ok({action: 'pron.deleteStudent', student_id: s.user_id, token: coach});
});
t('deleting a learner removes both apps\' data', () => {
  const id = uidOf('maria'); M.ok({action: 'adminDeleteLearner', userId: id, token: coach});
  ['Users', 'Decks', 'Cards', 'Sessions', 'Attempts', 'PronWords', 'PronSessions'].forEach(s => assert(!M.ctx.rows(s).some(r => r.UserID === id), s));
});
t('sheets grow past 1000 rows', () => {
  const l = login('kenji', '33333').token;
  M.ctx.appendRows('PronWords', Array.from({length: 1200}, (_, i) => ({PronWordID: 'w' + i, UserID: 'x'})));
  M.ok({action: 'pron.addWord', text: 'after', type: 'Word', token: l});
});
console.log(n + ' passed');

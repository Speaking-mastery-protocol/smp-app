/* Two original backends with test learners: maria (both), luis (vocab only), kenji (pronunciation only) */
const {load} = require('./gas');
exports.originals = (vf, pf) => {
  const V = load(vf, 'vocab', {ADMIN_USERNAME: 'coach', ADMIN_PASSWORD: 'pw'});
  V.run('setupSheets');
  const a = V.ok({action: 'login', role: 'admin', username: 'coach', password: 'pw'}).token;
  V.ok({action: 'adminCreateLearner', username: 'maria', displayName: 'Maria Lopez', password: '11111', token: a});
  V.ok({action: 'adminCreateLearner', username: 'luis', displayName: 'Luis Vega', password: '44444', token: a});
  ['Work', 'Travel'].forEach(name => V.ok({action: 'libSaveTopic', name, token: a}));
  const m = V.ok({action: 'login', role: 'learner', username: 'maria', password: '11111'}).token;
  const get = () => V.ok({action: 'getData', token: m, localDate: '2026-12-29'});
  V.ok({action: 'saveTopic', name: 'Money words', token: m});
  const topicId = get().topics[0].TopicID;
  ['Income', 'Savings'].forEach(name => V.ok({action: 'saveDeck', name, topicId, token: m}));
  const income = get().decks.find(d => d.Name === 'Income').DeckID;
  [['Earn', 'earnings\nto earn a living\nearner'], ['Wage', 'wages\nminimum wage']].forEach(([front, back]) =>
    V.ok({action: 'saveCard', deckId: income, front, back, token: m}));
  V.ok({action: 'openDeck', deckId: income, token: m});
  const s = V.ok({action: 'startSession', deckId: income, localDate: '2026-12-28', token: m});
  s.items.forEach((it, i) => V.ok({action: 'saveAttempt', sessionId: s.sessionId, cardId: it.cardId, clientId: 'c' + i,
    startedAt: Date.parse('2026-12-28T10:00:00Z'), timeSeconds: 12.4, retrieved: it.words.map((_, j) => i === 0 || j > 0), token: m}));
  V.ok({action: 'finishSession', sessionId: s.sessionId, token: m});

  const P = load(pf, 'pron');
  P.run('setupTeacher');
  const teacher = require('vm').runInContext('({u: TEACHER_USERNAME, c: TEACHER_CODE})', P.ctx);
  const t = P.ok({action: 'login', username: teacher.u, code: teacher.c}).token;
  P.ok({action: 'createStudent', username: 'Maria', display_name: 'Maria Lopez', code: '22222', token: t});
  P.ok({action: 'createStudent', username: 'kenji', display_name: 'Kenji Sato', code: '33333', token: t});
  const pm = P.ok({action: 'login', username: 'Maria', code: '22222'}).token;
  const words = [['exclamation', 'Word'], ['Front Desk', 'Word Transition'], ['I would like to book a table for two.', 'Sentence']]
    .map(([text, type]) => P.ok({action: 'addWord', text, type, token: pm}).word);
  P.ok({action: 'saveSession', word_id: words[0].word_id, started_at: '2026-12-27T09:30:00.000Z', duration_seconds: 1200, repetitions: 512, extra_minutes: 5, extra_reps: 100, status: 'Completed', token: pm});
  P.ok({action: 'saveSession', word_id: words[1].word_id, started_at: '2026-12-28T09:30:00.000Z', duration_seconds: 300, repetitions: 90, status: 'Incomplete', token: pm});
  return {V, P, teacher};
};

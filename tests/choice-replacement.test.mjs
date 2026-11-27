import test from 'node:test';
import assert from 'node:assert/strict';
import { choiceBankVersion, choiceQuestions } from '../choice-questions.js';
import { choiceSettings, makeChoiceRound, rateChoiceBatch } from '../choice-engine.js';
import { configureSession, createSession, startGame, restoreSession, selectChoice, beginChoiceRating, nextChoicePrompt } from '../engine.js';
import { roundView, setupView } from '../views.js';

function game(count = 10, turns = 3) {
  const session = createSession();
  configureSession(session, Array.from({ length: count }, (_, i) => `لاعب ${i + 1}`), 'remote');
  assert.ok(startGame(session, 'choice', () => .3, { turns }));
  return session;
}

test('every one of the 100 replacement questions can be drawn with saved old filter settings', () => {
  assert.equal(choiceQuestions.length, 100);
  assert.equal(new Set(choiceQuestions.map(q => q.id)).size, 100);
  const settings = choiceSettings({ category: 'personal', boldness: 1 });
  assert.equal(settings.category, 'rooms');
  const drawn = new Set();
  for (let i = 0; i < 100; i++) {
    const round = makeChoiceRound([1, 2], settings, () => (i + .5) / 100);
    assert.equal(round.bankVersion, choiceBankVersion);
    drawn.add(round.question.id);
    assert.equal(round.question.source, 'لو خيروك ' + round.question.options.join('، أو ') + '؟');
  }
  assert.equal(drawn.size, 100);
});

test('full maximum match uses only the replacement deck with no repeats and survives reloads', () => {
  let session = game();
  const used = new Set();
  for (let i = 0; i < 30; i++) {
    assert.equal(session.round.turn, i);
    assert.ok(!used.has(session.round.question.id));
    assert.ok(choiceQuestions.includes(session.round.question));
    used.add(session.round.question.id);
    assert.ok(selectChoice(session, i % 2));
    assert.ok(beginChoiceRating(session));
    assert.ok(rateChoiceBatch(session, Array(9).fill(1)));
    session = restoreSession(JSON.parse(JSON.stringify(session)));
    assert.equal(session.round.phase, 'choice-review');
    assert.ok(nextChoicePrompt(session, () => .3));
  }
  assert.equal(session.round.phase, 'result');
  assert.ok(restoreSession(session).round);
  assert.match(roundView(session), /المركز الأول/);
});

test('old and legacy choice saves cannot restore deleted questions, while keeping player names', () => {
  for (const change of [r => delete r.bankVersion,
    r => r.bankVersion = 'old',
    r => r.question.id = 1,
    r => { r.question.id = 0; r.used = [0]; },
    r => { delete r.bankVersion; delete r.question; r.prompt = ['قديم أ', 'قديم ب']; }]) {
    const session = structuredClone(game(2, 1));
    change(session.round);
    const restored = restoreSession(session);
    assert.equal(restored.round, null);
    assert.equal(restored.players.length, 2);
  }
});

test('resume reads canonical replacement text and keeps the original timers and scoring controls', () => {
  let session = game(2, 1);
  session.round.question = { ...session.round.question, options: ['نص قديم', 'سؤال قديم'] };
  session = restoreSession(session);
  assert.ok(choiceQuestions.includes(session.round.question));
  assert.doesNotMatch(roundView(session), /نص قديم|سؤال قديم/);
  const markup = setupView({ kind: 'choice', names: [], count: 2 });
  assert.match(markup, /١٠٠ سؤال للرومات/);
  assert.match(markup, /name="duration"/);
  assert.match(markup, /name="turns"/);
  assert.doesNotMatch(markup, /name="category"|name="boldness"/);
});

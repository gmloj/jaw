import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSession, configureSession, startGame, restoreSession, advanceConfession, leaveRound } from '../engine.js';
import { confessionQuestions } from '../confession-questions.js';
import { roundView, setupView } from '../views.js';
import { tutorialSteps } from '../tutorial.js';
import { discoveryResults } from '../home-discovery.js';

function game(count = 3, turns = 3) {
  const session = createSession();
  configureSession(session, Array.from({ length: count }, (_, i) => `لاعب ${i + 1}`), 'remote');
  assert.ok(startGame(session, 'confession', () => .3, { turns }));
  return session;
}

test('a complete match rotates every player once per round and restores its result', () => {
  const session = game(10, 10);
  const prompts = new Set();
  for (let i = 0; i < 100; i++) {
    assert.equal(session.round.index, i);
    assert.match(roundView(session), new RegExp(`على الكرسي: <bdi>لاعب ${i % 10 + 1}</bdi>`));
    prompts.add(session.round.prompt);
    assert.ok(advanceConfession(session, i % 3 ? 'answered' : 'skipped'));
  }
  assert.equal(prompts.size, 100);
  assert.equal(session.round.phase, 'result');
  assert.equal(advanceConfession(session, 'answered'), false);
  assert.equal(restoreSession(structuredClone(session)).round.phase, 'result');
  assert.match(roundView(session), /خلصت جلسة الاعتراف/);
});

test('replacing keeps the chair on the same player and exhausts all 126 questions before repeating', () => {
  let session = game();
  const prompts = new Set([session.round.prompt]);
  for (let i = 1; i < 126; i++) {
    assert.ok(advanceConfession(session, 'replace', () => .1));
    assert.ok(!prompts.has(session.round.prompt));
    prompts.add(session.round.prompt);
    session = restoreSession(structuredClone(session));
    assert.equal(session.round.index, 0);
    assert.deepEqual(session.round.outcomes, []);
  }
  const last = session.round.prompt;
  assert.ok(advanceConfession(session, 'replace', () => .1));
  assert.notEqual(session.round.prompt, last);
  assert.ok(prompts.has(session.round.prompt));
});

test('resume and new sessions preserve used questions and only store turn outcomes', () => {
  let session = game(2, 1);
  const first = session.round.prompt;
  advanceConfession(session, 'skipped', () => .1);
  session = restoreSession(JSON.parse(JSON.stringify(session)));
  assert.equal(session.round.index, 1);
  assert.deepEqual(session.round.outcomes, ['skipped']);
  const second = session.round.prompt;
  leaveRound(session);
  startGame(session, 'confession', () => .1);
  assert.ok(![first, second].includes(session.round.prompt));
  assert.equal(session.round.settings.turns, 1);
  const before = structuredClone(session);
  assert.equal(advanceConfession(session, 'other'), false);
  assert.deepEqual(session, before);
});

test('damaged saved rounds are rejected without losing the roster', () => {
  for (const mutate of [r => r.index = -1, r => r.index = 900, r => r.settings.turns = 2,
    r => r.outcomes = ['answered'], r => r.prompt = 'not a source question', r => r.phase = 'result',
    r => r.order[0] = 999]) {
    const session = game();
    mutate(session.round);
    const restored = restoreSession(session);
    assert.equal(restored.round, null);
    assert.equal(restored.players.length, 3);
  }
});

test('game is discoverable and all walkthrough targets exist in their rendered steps', () => {
  assert.match(discoveryResults('', 'كرسي الاعتراف'), /data-kind="confession"/);
  for (const filter of ['voice', 'pair', 'quick']) assert.match(discoveryResults(filter), /data-kind="confession"/);
  const steps = tutorialSteps('confession');
  assert.equal(steps.length, 6);
  assert.match(steps[1].markup, /confession-question/);
  assert.match(steps[2].markup, /data-action="confession-replace"/);
  assert.match(setupView({ kind: 'confession', count: 2, names: [], turns: 3 }), /name="turns"/);
  assert.match(roundView(game()), /لاعب 1/);
});

test('all questions are unique and all offline precache files exist', () => {
  assert.equal(confessionQuestions.length, 126);
  assert.equal(new Set(confessionQuestions).size, 126);
  const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(worker, /confession-questions.js/);
  assert.match(worker, /jaw-confession.svg/);
  const files = [...worker.match(/const files = \[([\s\S]*?)\];/)[1].matchAll(/'([^']*)'/g)].map(m => m[1]);
  for (const file of files.filter(Boolean)) assert.doesNotThrow(() => readFileSync(new URL('../' + file, import.meta.url)), file);
});

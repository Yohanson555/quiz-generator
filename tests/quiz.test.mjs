import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import Ajv from 'ajv';
import { createServer } from 'vite';
import { collectAssetPaths } from '../scripts/lib/quizzes.mjs';
import { checkQuizDir } from '../.agents/skills/create-quiz/scripts/check-quiz.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const schema = JSON.parse(fs.readFileSync(path.join(root, 'schema/quiz.schema.json'), 'utf8'));
const validate = new Ajv({ strict: false }).compile(schema);
const baseUrl = 'https://quiz.example/quiz/quiz.json';
let server;
let normalizeQuiz, preloadImages, buildSteps, findStepIndex, initialGameState, createGameSlice, outlineOf, createGameStore;

// Vite загружает исходные TS-модули так же, как при работе приложения.
before(async () => {
  server = await createServer({
    root,
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  const previous = globalThis.document;
  globalThis.document = { baseURI: baseUrl };
  try {
    ({ normalizeQuiz, preloadImages } = await server.ssrLoadModule('/src/quiz/loadQuiz.ts'));
    ({ buildSteps, findStepIndex } = await server.ssrLoadModule('/src/quiz/sequence.ts'));
    ({ initialGameState, createGameSlice } = await server.ssrLoadModule('/src/store/gameSlice.ts'));
    ({ outlineOf, createGameStore } = await server.ssrLoadModule('/src/store/store.ts'));
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

after(async () => { await server?.close(); });

function quizFile(hasIntro = false, hasOutro = false) {
  return {
    schemaVersion: 2,
    id: 'test-quiz',
    title: 'Проверочный квиз',
    settings: { timerSeconds: 60, breakEvery: 2, autoStartTimer: true, sound: true },
    intro: hasIntro ? { title: 'Начало', image: { src: 'assets/ui/intro.png' } } : null,
    outro: hasOutro ? { title: 'Финал', image: { src: 'assets/ui/outro.png' } } : null,
    questions: ['q01', 'q02', 'q03'].map((id, i) => ({
      id,
      ...(i === 0 ? { timerSeconds: 90 } : {}),
      question: { text: `Условие ${i + 1}`, image: i === 1 ? { src: 'assets/questions/02.png' } : null },
      answer: { text: `Ответ ${i + 1}`, image: { src: `assets/answers/0${i + 1}.png` } },
    })),
  };
}

for (const hasIntro of [false, true]) {
  for (const hasOutro of [false, true]) {
    test(`Загрузка и навигация: intro=${hasIntro}, outro=${hasOutro}`, () => {
      const raw = quizFile(hasIntro, hasOutro);
      assert.equal(validate(raw), true, JSON.stringify(validate.errors));
      const quiz = normalizeQuiz(raw, baseUrl);
      assert.equal(quiz.intro?.image?.src ?? null, hasIntro ? 'https://quiz.example/quiz/assets/ui/intro.png' : null);
      assert.equal(quiz.outro?.image?.src ?? null, hasOutro ? 'https://quiz.example/quiz/assets/ui/outro.png' : null);
      assert.equal(quiz.questions[1].question.image.src, 'https://quiz.example/quiz/assets/questions/02.png');

      const loaded = [];
      const previous = globalThis.Image;
      globalThis.Image = class { set src(value) { loaded.push(value); } };
      try { preloadImages(quiz); } finally {
        if (previous === undefined) delete globalThis.Image;
        else globalThis.Image = previous;
      }
      assert.deepEqual(new Set(loaded), new Set(collectAssetPaths(raw).map((src) => new URL(src, baseUrl).href)));

      const outline = outlineOf(quiz);
      const steps = buildSteps(outline, 2);
      assert.deepEqual(steps.map((s) => s.id), [
        ...(hasIntro ? ['welcome'] : []), 'q:q01', 'q:q02', 'break:1', 'q:q03', ...(hasOutro ? ['closing'] : []),
      ]);
      const initial = initialGameState(quiz.settings, outline);
      assert.equal(initial.stepId, hasIntro ? 'welcome' : 'q:q01');
      assert.equal(initial.timer.durationMs, hasIntro ? 60000 : 90000);
      assert.equal(initial.timer.status, 'idle');
      const remote = createGameStore(quiz, { mode: 'remote' });
      assert.equal(remote.store.getState().game.stepId, initial.stepId);

      const slice = createGameSlice(outline);
      let state = slice.reducer(initial, slice.actions.next());
      assert.equal(state.stepId, hasIntro ? 'q:q01' : 'q:q02');
      assert.equal(state.timer.status, 'running');
      state = slice.reducer(state, slice.actions.prev());
      assert.equal(state.stepId, initial.stepId);
      state = slice.reducer(state, slice.actions.goTo('q:q03'));
      state = slice.reducer(state, slice.actions.showAnswer());
      state = slice.reducer(state, slice.actions.next());
      assert.equal(state.stepId, hasOutro ? 'closing' : 'q:q03');
      if (!hasOutro) assert.equal(state.reveal, 'answer');

      state = slice.reducer(state, slice.actions.setMark({ questionId: 'q01', teamId: 'team', correct: true }));
      state = slice.reducer(state, slice.actions.resetGame());
      assert.equal(state.stepId, initial.stepId);
      assert.equal(state.timer.durationMs, initial.timer.durationMs);
      assert.equal(state.timer.status, 'idle');
      assert.equal(state.reveal, 'question');
      assert.deepEqual(state.marks, {});
    });
  }
}

test('Отключённые экраны и изменение перерывов сохраняют положение в игре', () => {
  const quiz = normalizeQuiz(quizFile(), baseUrl);
  const outline = outlineOf(quiz);
  const steps = buildSteps(outline, 2);
  assert.equal(steps[findStepIndex(steps, 'welcome')].id, 'q:q01');
  assert.equal(steps[findStepIndex(steps, 'closing')].id, 'q:q03');
  const slice = createGameSlice(outline);
  let state = slice.reducer(initialGameState(quiz.settings, outline), slice.actions.goTo('break:1'));
  state = slice.reducer(state, slice.actions.updateSettings({ breakEvery: 0 }));
  assert.equal(state.stepId, 'q:q03');
  assert.deepEqual(buildSteps(outline, 0).map((s) => s.kind), ['question', 'question', 'question']);
});

test('Схема требует явный выбор intro/outro и заголовки включённых экранов', () => {
  for (const key of ['intro', 'outro']) {
    for (const value of [{}, 'null']) {
      assert.equal(validate({ ...quizFile(), [key]: value }), false);
    }
    const raw = quizFile();
    delete raw[key];
    assert.equal(validate(raw), false);
  }
});

test('Проверка скилла принимает готовый квиз и отклоняет незаполненные данные', (t) => {
  const temporaryParent = fs.realpathSync(os.tmpdir());
  const temporary = fs.mkdtempSync(path.join(temporaryParent, 'quiz-generator-test-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(temporary)), temporaryParent);
    fs.rmSync(temporary, { recursive: true, force: true });
  });
  const dir = path.join(temporary, 'test-quiz');
  const raw = quizFile();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+1EAAAAASUVORK5CYII=', 'base64');
  for (const rel of collectAssetPaths(raw)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, png);
  }
  const write = (value) => fs.writeFileSync(path.join(dir, 'quiz.json'), JSON.stringify(value));
  write(raw);
  assert.equal(checkQuizDir(dir).ok, true);

  for (const modify of [
    (q) => { q.questions[0].answer.text = '  '; },
    (q) => { q.questions[0].answer.image = null; },
    (q) => { q.questions[0].question.text = ''; },
    (q) => { q.intro = { title: ' ' }; },
    (q) => { q.questions[0].answer.image.src = 'assets/missing.png'; },
  ]) {
    const incomplete = structuredClone(raw);
    modify(incomplete);
    write(incomplete);
    assert.equal(checkQuizDir(dir).ok, false);
  }
  write(raw);
  fs.writeFileSync(path.join(dir, raw.questions[0].answer.image.src), '');
  assert.equal(checkQuizDir(dir).ok, false);
});

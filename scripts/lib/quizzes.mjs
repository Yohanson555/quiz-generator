// Общие утилиты для скриптов: поиск квизов, валидация, интерактивный выбор.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const QUIZZES_DIR = path.join(ROOT, 'quizzes');
export const BUILD_DIR = path.join(ROOT, 'build');
const SCHEMA_PATH = path.join(ROOT, 'schema', 'quiz.schema.json');

/** Все папки quizzes/<name>/quiz.json. Папки, начинающиеся с "_" (шаблоны), пропускаются. */
export function listQuizzes() {
  if (!fs.existsSync(QUIZZES_DIR)) return [];
  return fs
    .readdirSync(QUIZZES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => {
      const dir = path.join(QUIZZES_DIR, d.name);
      const file = path.join(dir, 'quiz.json');
      if (!fs.existsSync(file)) return null;
      let title = '(не удалось прочитать quiz.json)';
      let questions = 0;
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        title = data.title ?? title;
        questions = Array.isArray(data.questions) ? data.questions.length : 0;
      } catch {
        /* ошибка будет показана при валидации */
      }
      return { name: d.name, dir, file, title, questions };
    })
    .filter(Boolean);
}

/** Все относительные пути к файлам, на которые ссылается квиз. */
export function collectAssetPaths(quiz) {
  const paths = new Set();
  const img = (i) => i && typeof i.src === 'string' && paths.add(i.src);
  img(quiz.intro?.image);
  img(quiz.break?.image);
  img(quiz.outro?.image);
  if (quiz.theme?.logo?.src) paths.add(quiz.theme.logo.src);
  if (quiz.theme?.fonts?.regular) paths.add(quiz.theme.fonts.regular);
  if (quiz.theme?.fonts?.bold) paths.add(quiz.theme.fonts.bold);
  for (const q of quiz.questions ?? []) {
    img(q.question?.image);
    img(q.answer?.image);
  }
  return [...paths];
}

let validator;
function getValidator() {
  if (!validator) {
    const ajv = new Ajv({ allErrors: true, strict: false, useDefaults: false });
    validator = ajv.compile(JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8')));
  }
  return validator;
}

/**
 * Проверяет квиз: JSON Schema + уникальность id + наличие файлов.
 * @returns {{ok: boolean, errors: string[], warnings: string[], quiz?: object}}
 */
export function validateQuizDir(dir) {
  const errors = [];
  const warnings = [];
  const file = path.join(dir, 'quiz.json');
  let quiz;
  try {
    quiz = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { ok: false, errors: [`Не удалось прочитать ${file}: ${e.message}`], warnings };
  }

  const validate = getValidator();
  if (!validate(quiz)) {
    for (const err of validate.errors) {
      const where = err.instancePath || '(корень)';
      const extra = err.params?.additionalProperty ? ` «${err.params.additionalProperty}»` : '';
      errors.push(`${where}: ${err.message}${extra}`);
    }
  }

  const seen = new Set();
  (quiz.questions ?? []).forEach((q, i) => {
    if (!q?.id) return;
    if (seen.has(q.id)) errors.push(`/questions/${i}/id: повторяющийся id «${q.id}»`);
    seen.add(q.id);
  });

  for (const rel of collectAssetPaths(quiz)) {
    const abs = path.resolve(dir, rel);
    if (!abs.startsWith(path.resolve(dir) + path.sep)) {
      errors.push(`Путь «${rel}» выходит за пределы папки квиза`);
    } else if (!fs.existsSync(abs)) {
      errors.push(`Файл не найден: ${rel}`);
    }
  }

  if (quiz.id && path.basename(dir) !== quiz.id) {
    warnings.push(`Имя папки «${path.basename(dir)}» не совпадает с id квиза «${quiz.id}» (это допустимо).`);
  }

  return { ok: errors.length === 0, errors, warnings, quiz };
}

export function printValidation(name, result) {
  if (result.ok) console.log(`✔ ${name}: квиз корректен (${result.quiz.questions.length} вопросов)`);
  else {
    console.error(`✖ ${name}: найдено ошибок — ${result.errors.length}`);
    for (const e of result.errors) console.error(`   • ${e}`);
  }
  for (const w of result.warnings) console.warn(`   ⚠ ${w}`);
}

function argValue(name) {
  const argv = process.argv.slice(2);
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i === -1) return undefined;
  const a = argv[i];
  return a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv[i + 1];
}

/**
 * Определяет квиз: --quiz <имя>, первый позиционный аргумент или интерактивный выбор.
 */
export async function chooseQuiz(actionLabel) {
  const quizzes = listQuizzes();
  if (quizzes.length === 0) {
    console.error(`В папке ${path.relative(ROOT, QUIZZES_DIR) || 'quizzes'}/ нет ни одного квиза (ожидается quizzes/<имя>/quiz.json).`);
    process.exit(1);
  }

  const positional = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const requested = argValue('quiz') ?? positional;
  if (requested) {
    const found = quizzes.find((q) => q.name === requested);
    if (!found) {
      console.error(`Квиз «${requested}» не найден. Доступны: ${quizzes.map((q) => q.name).join(', ')}`);
      process.exit(1);
    }
    return found;
  }

  if (!process.stdin.isTTY) {
    if (quizzes.length === 1) return quizzes[0];
    console.error(`Укажите квиз: --quiz <имя>. Доступны: ${quizzes.map((q) => q.name).join(', ')}`);
    process.exit(1);
  }

  console.log(`\nДля какого набора вопросов ${actionLabel}?\n`);
  quizzes.forEach((q, i) => console.log(`  ${i + 1}) ${q.name.padEnd(24)} ${q.title} — ${q.questions} вопр.`));
  console.log('');
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const ask = () => process.stdout.write(`Номер или имя [1-${quizzes.length}]: `);
  try {
    for (ask(); ; ask()) {
      const { value, done } = await lines.next();
      if (done) {
        console.error('\nВыбор отменён.');
        process.exit(1);
      }
      const answer = value.trim();
      const choice = /^\d+$/.test(answer) ? quizzes[Number(answer) - 1] : quizzes.find((q) => q.name === answer);
      if (choice) {
        console.log(`→ ${choice.name}\n`);
        return choice;
      }
      console.log('Не понял выбор, попробуйте ещё раз.');
    }
  } finally {
    rl.close();
  }
}

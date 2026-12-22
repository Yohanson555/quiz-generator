import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectAssetPaths, printValidation, ROOT, validateQuizDir } from '../../../../scripts/lib/quizzes.mjs';

/** Проверка готовности квиза по требованиям скилла, сверх общей JSON Schema. */
export function checkQuizDir(dir) {
  const result = validateQuizDir(dir);
  if (!result.ok) return result;

  const errors = [...result.errors];
  for (const [index, q] of result.quiz.questions.entries()) {
    const where = `/questions/${index} (${q.id})`;
    if (!q.question.text.trim()) errors.push(`${where}/question/text: условие не заполнено`);
    if (!q.answer.text.trim()) errors.push(`${where}/answer/text: ответ не заполнен`);
    if (!q.answer.image?.src) errors.push(`${where}/answer/image: требуется изображение ответа`);
  }
  if (!result.quiz.title.trim()) errors.push('/title: название не заполнено');
  for (const key of ['intro', 'outro']) {
    const block = result.quiz[key];
    if (block && !block.title.trim()) errors.push(`/${key}/title: заголовок не заполнен`);
  }
  for (const rel of collectAssetPaths(result.quiz)) {
    const stat = fs.statSync(path.resolve(dir, rel));
    if (!stat.isFile() || stat.size === 0) errors.push(`Ресурс должен быть непустым файлом: ${rel}`);
  }
  return { ...result, ok: errors.length === 0, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const input = process.argv[2];
  if (!input || process.argv.length !== 3) {
    console.error('Использование: node .agents/skills/create-quiz/scripts/check-quiz.mjs quizzes/<имя>');
    process.exitCode = 1;
  } else {
    const dir = path.resolve(ROOT, input);
    const result = checkQuizDir(dir);
    printValidation(path.basename(dir), result);
    process.exitCode = result.ok ? 0 : 1;
  }
}

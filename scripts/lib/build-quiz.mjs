// Общая сборка квиза в указанную папку (используется build.mjs и pages.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { printValidation, ROOT, validateQuizDir } from './quizzes.mjs';

export async function buildQuiz(quiz, outDir) {
  const result = validateQuizDir(quiz.dir);
  printValidation(quiz.name, result);
  if (!result.ok) {
    console.error('\nСборка остановлена: исправьте ошибки в quiz.json.');
    process.exit(1);
  }
  process.env.QUIZ_DIR = quiz.dir;
  await build({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.mjs'),
    logLevel: 'warn',
    build: { outDir, emptyOutDir: true },
  });
  return result.quiz;
}

export function dirSize(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, d) => {
    const p = path.join(dir, d.name);
    return sum + (d.isDirectory() ? dirSize(p) : fs.statSync(p).size);
  }, 0);
}

export const formatMb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} МБ`;

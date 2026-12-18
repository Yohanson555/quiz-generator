// Сборка SPA для выбранного квиза в build/<имя>/:  npm run build [-- --quiz <имя>]
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { BUILD_DIR, chooseQuiz, printValidation, ROOT, validateQuizDir } from './lib/quizzes.mjs';

const quiz = await chooseQuiz('собрать приложение');
const result = validateQuizDir(quiz.dir);
printValidation(quiz.name, result);
if (!result.ok) {
  console.error('\nСборка остановлена: исправьте ошибки в quiz.json.');
  process.exit(1);
}

const outDir = path.join(BUILD_DIR, quiz.name);
process.env.QUIZ_DIR = quiz.dir;
await build({
  root: ROOT,
  configFile: path.join(ROOT, 'vite.config.mjs'),
  logLevel: 'warn',
  build: { outDir, emptyOutDir: true },
});

const size = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, d) => {
    const p = path.join(dir, d.name);
    return sum + (d.isDirectory() ? size(p) : fs.statSync(p).size);
  }, 0);

console.log(`\n✔ Готово: ${path.relative(ROOT, outDir)}${path.sep}  (${(size(outDir) / 1024 / 1024).toFixed(1)} МБ)`);
console.log('  Загрузите содержимое этой папки на любой статический хостинг');
console.log('  (GitHub Pages, Netlify, Vercel, S3, nginx…). Работает и из подпапки сайта.');
console.log(`  Проверить локально: npm run preview -- --quiz ${quiz.name}\n`);

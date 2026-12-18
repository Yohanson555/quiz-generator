// Локальный просмотр собранного приложения: npm run preview [-- --quiz <имя>]
import fs from 'node:fs';
import path from 'node:path';
import { preview } from 'vite';
import { BUILD_DIR, chooseQuiz, ROOT } from './lib/quizzes.mjs';

const quiz = await chooseQuiz('запустить просмотр сборки');
const outDir = path.join(BUILD_DIR, quiz.name);
if (!fs.existsSync(path.join(outDir, 'index.html'))) {
  console.error(`Сборка не найдена: ${path.relative(ROOT, outDir)}. Сначала выполните npm run build -- --quiz ${quiz.name}`);
  process.exit(1);
}
process.env.QUIZ_DIR = quiz.dir;
const server = await preview({ root: ROOT, configFile: path.join(ROOT, 'vite.config.mjs'), build: { outDir } });
server.printUrls();

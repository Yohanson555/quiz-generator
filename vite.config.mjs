import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { listQuizzes } from './scripts/lib/quizzes.mjs';
import { quizPlugin } from './scripts/lib/vite-plugin-quiz.mjs';

// Папку квиза передают скрипты scripts/dev.mjs и scripts/build.mjs через QUIZ_DIR.
function resolveQuizDir() {
  if (process.env.QUIZ_DIR) return path.resolve(process.env.QUIZ_DIR);
  const quizzes = listQuizzes();
  if (quizzes.length === 1) return quizzes[0].dir;
  throw new Error('Не выбран квиз. Запускайте через "npm run dev" или "npm run build".');
}

export default defineConfig({
  base: './',
  plugins: [react(), quizPlugin(resolveQuizDir())],
  build: {
    // "assets" оставляем квизу (quiz/assets), код приложения кладём в _app
    assetsDir: '_app',
    chunkSizeWarningLimit: 1000,
  },
  server: { host: true },
  preview: { host: true },
});

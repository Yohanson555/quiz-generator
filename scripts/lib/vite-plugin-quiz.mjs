// Vite-плагин: подключает выбранную папку квиза к приложению.
//  • dev: раздаёт quizzes/<имя>/* по адресу /quiz/* и перезагружает страницу при изменениях;
//  • build: проверяет квиз и копирует quiz.json + только используемые файлы в <outDir>/quiz/.
import fs from 'node:fs';
import path from 'node:path';
import { collectAssetPaths, validateQuizDir } from './quizzes.mjs';

const MIME = {
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
};

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function quizPlugin(quizDir) {
  const root = path.resolve(quizDir);
  let outDir = 'dist';
  let isBuild = false;

  const readQuiz = () => JSON.parse(fs.readFileSync(path.join(root, 'quiz.json'), 'utf8'));

  return {
    name: 'quiz-data',

    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      isBuild = config.command === 'build';
    },

    buildStart() {
      if (!isBuild) return;
      const result = validateQuizDir(root);
      if (!result.ok) {
        this.error(`Квиз ${root} содержит ошибки:\n  • ${result.errors.join('\n  • ')}`);
      }
    },

    transformIndexHtml(html) {
      let quiz = {};
      try {
        quiz = readQuiz();
      } catch {
        /* в dev покажем ошибку в приложении */
      }
      return html
        .replace(/%QUIZ_TITLE%/g, escapeHtml(quiz.title ?? 'Квиз'))
        .replace(/%QUIZ_LANG%/g, escapeHtml((quiz.locale ?? 'ru').split('-')[0]));
    },

    configureServer(server) {
      server.watcher.add(root);
      server.watcher.on('change', (file) => {
        if (path.resolve(file).startsWith(root)) server.ws.send({ type: 'full-reload' });
      });
      server.middlewares.use('/quiz', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/+/, '');
        const file = path.resolve(root, rel);
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(file).pipe(res);
      });
    },

    writeBundle() {
      const quiz = readQuiz();
      const target = path.join(outDir, 'quiz');
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(path.join(target, 'quiz.json'), JSON.stringify(quiz));
      for (const rel of collectAssetPaths(quiz)) {
        const dest = path.join(target, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(root, rel), dest);
      }
    },
  };
}

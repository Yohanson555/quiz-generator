// Сборка SPA для выбранного квиза в build/<имя>/ (папка не попадает в git):
//   npm run build [-- --quiz <имя>]
import path from 'node:path';
import { buildQuiz, dirSize, formatMb } from './lib/build-quiz.mjs';
import { BUILD_DIR, chooseQuiz, ROOT } from './lib/quizzes.mjs';

const quiz = await chooseQuiz('собрать приложение');
const outDir = path.join(BUILD_DIR, quiz.name);
await buildQuiz(quiz, outDir);

console.log(`\n✔ Готово: ${path.relative(ROOT, outDir)}${path.sep}  (${formatMb(dirSize(outDir))})`);
console.log('  Загрузите содержимое этой папки на любой статический хостинг');
console.log('  (Netlify, Vercel, S3, nginx…). Работает и из подпапки сайта.');
console.log('  Для GitHub Pages используйте: npm run build:pages');
console.log(`  Проверить локально: npm run preview -- --quiz ${quiz.name}\n`);

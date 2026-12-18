// Запуск dev-сервера для выбранного квиза: npm run dev [-- --quiz <имя>]
import { createServer } from 'vite';
import { chooseQuiz, printValidation, ROOT, validateQuizDir } from './lib/quizzes.mjs';

const quiz = await chooseQuiz('запустить dev-сервер');
const result = validateQuizDir(quiz.dir);
printValidation(quiz.name, result);
if (!result.ok) console.warn('\nПродолжаю запуск — исправьте ошибки, страница перезагрузится автоматически.\n');

process.env.QUIZ_DIR = quiz.dir;
const server = await createServer({ root: ROOT, configFile: `${ROOT}/vite.config.mjs` });
await server.listen();
server.printUrls();
console.log('\n  Сетевой адрес (Network) можно открыть на планшете в той же Wi‑Fi сети.\n');

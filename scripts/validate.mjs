// Проверка всех квизов или одного: npm run validate [-- --quiz <имя>]
import { listQuizzes, printValidation, validateQuizDir } from './lib/quizzes.mjs';

const args = process.argv.slice(2);
const qi = args.indexOf('--quiz');
const only = qi !== -1 ? args[qi + 1] : args.find((a) => !a.startsWith('--'));
const quizzes = listQuizzes().filter((q) => !only || q.name === only);

let failed = 0;
for (const q of quizzes) {
  const r = validateQuizDir(q.dir);
  printValidation(q.name, r);
  if (!r.ok) failed++;
}
if (quizzes.length === 0) console.log(only ? `Квиз «${only}» не найден.` : 'Квизы не найдены.');
process.exit(failed || quizzes.length === 0 ? 1 : 0);

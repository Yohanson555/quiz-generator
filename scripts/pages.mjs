// Сборка квиза для GitHub Pages в docs/<имя>/ — эта папка коммитится в git.
//   npm run build:pages [-- --quiz <имя>]
// GitHub Pages умеет публиковать только корень репозитория или папку /docs,
// поэтому имя папки фиксировано. Квизы публикуются рядом, docs/index.html — оглавление.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { buildQuiz, dirSize, formatMb } from './lib/build-quiz.mjs';
import { chooseQuiz, ROOT } from './lib/quizzes.mjs';

const PAGES_DIR = path.join(ROOT, 'docs');

const quiz = await chooseQuiz('собрать версию для GitHub Pages');
const outDir = path.join(PAGES_DIR, quiz.name);
await buildQuiz(quiz, outDir);

// Без .nojekyll GitHub Pages прогонит сайт через Jekyll и выбросит папку _app/
fs.writeFileSync(path.join(PAGES_DIR, '.nojekyll'), '');
writeIndex();

const pagesUrl = guessPagesUrl();
console.log(`\n✔ Готово: ${path.relative(ROOT, outDir)}${path.sep}  (${formatMb(dirSize(outDir))})`);
console.log('\n  Дальше:');
console.log(`    git add docs && git commit -m "Публикация квиза ${quiz.name}" && git push`);
console.log('  Один раз в настройках репозитория: Settings → Pages →');
console.log('    Source: Deploy from a branch, Branch: main, папка /docs');
if (pagesUrl) console.log(`\n  Адрес квиза: ${pagesUrl}${quiz.name}/`);
console.log('');

/** Оглавление всех опубликованных квизов (по содержимому docs/). */
function writeIndex() {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const items = fs
    .readdirSync(PAGES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PAGES_DIR, d.name, 'quiz', 'quiz.json')))
    .map((d) => {
      const data = JSON.parse(fs.readFileSync(path.join(PAGES_DIR, d.name, 'quiz', 'quiz.json'), 'utf8'));
      return { name: d.name, title: data.title ?? d.name, count: data.questions?.length ?? 0 };
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'ru'));

  const list = items
    .map((q) => `      <li><a href="./${encodeURIComponent(q.name)}/"><b>${esc(q.title)}</b><span>${q.count} вопросов</span></a></li>`)
    .join('\n');

  fs.writeFileSync(
    path.join(PAGES_DIR, 'index.html'),
    `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Квизы</title>
  <style>
    body { margin: 0; min-height: 100vh; background: #0d1b24; color: #e8eef2; font: 16px/1.5 system-ui, 'Segoe UI', Roboto, Arial, sans-serif; }
    main { max-width: 720px; margin: 0 auto; padding: 56px 20px; }
    h1 { margin: 0 0 24px; font-size: 30px; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
    a { display: flex; justify-content: space-between; gap: 16px; padding: 20px 22px; border: 1px solid #2a4558; border-radius: 14px; background: #15293a; color: inherit; text-decoration: none; }
    a:hover { border-color: #edc275; }
    a span { color: #8fa7b5; white-space: nowrap; }
  </style>
</head>
<body>
  <main>
    <h1>Квизы</h1>
    <ul>
${list}
    </ul>
  </main>
</body>
</html>
`,
  );
}

/** https://<user>.github.io/<repo>/ по адресу origin, если это GitHub. */
function guessPagesUrl() {
  try {
    const url = execSync('git remote get-url origin', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const m = /github\.com[:/]([^/]+)\/(.+?)(\.git)?$/.exec(url);
    if (!m) return undefined;
    const [, user, repo] = m;
    return repo.toLowerCase() === `${user.toLowerCase()}.github.io` ? `https://${repo}/` : `https://${user.toLowerCase()}.github.io/${repo}/`;
  } catch {
    return undefined;
  }
}

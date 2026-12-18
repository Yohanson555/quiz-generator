// Импорт квиза из формата schemaVersion 1 (архив Quiz-2026-SPA) в формат schemaVersion 2.
//   npm run import:v1 -- <распакованная-папка-v1> <имя-нового-квиза>
// Копирует quiz.json (в новом формате) и все используемые файлы в quizzes/<имя>/.
import fs from 'node:fs';
import path from 'node:path';
import { collectAssetPaths, printValidation, QUIZZES_DIR, validateQuizDir } from './lib/quizzes.mjs';

const [srcArg, nameArg] = process.argv.slice(2);
if (!srcArg) {
  console.error('Использование: npm run import:v1 -- <папка-v1> [имя-квиза]');
  process.exit(1);
}
const src = path.resolve(srcArg);
const v1 = JSON.parse(fs.readFileSync(path.join(src, 'quiz.json'), 'utf8'));
if (v1.schemaVersion !== 1) {
  console.error(`Ожидался schemaVersion 1, получено: ${v1.schemaVersion}`);
  process.exit(1);
}

const image = (img) => {
  if (!img) return null;
  const out = { src: img.src };
  if (img.alt) out.alt = img.alt;
  if (img.fit) out.fit = img.fit;
  const credit = [img.source?.credit, img.source?.url].filter(Boolean).join(' — ');
  if (credit) out.credit = credit;
  return out;
};
const clean = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== ''));

// Перерыв: шаблон из первого перерыва, номер раунда — через {round}
const firstBreak = v1.breaks?.[0];
const roundSize = v1.rounds?.[0]?.questionIds?.length ?? 0;
const sameSizeRounds = (v1.rounds ?? []).slice(0, -1).every((r) => r.questionIds.length === roundSize);

const v2 = {
  $schema: '../../schema/quiz.schema.json',
  schemaVersion: 2,
  id: nameArg ?? v1.id,
  title: v1.title,
  locale: v1.locale,
  settings: {
    timerSeconds: 60,
    breakEvery: v1.breaks?.length && sameSizeRounds ? roundSize : 0,
    autoStartTimer: true,
    sound: true,
  },
  theme: {
    fontFamily: v1.theme?.fontFamily,
    fonts: v1.theme?.fonts,
    colors: v1.theme?.colors,
    logo: clean({ text: v1.theme?.logo?.text }),
  },
  intro: clean({
    eyebrow: v1.intro.eyebrow,
    title: v1.intro.title,
    greeting: v1.intro.greeting,
    subtitle: v1.intro.subtitle,
    description: v1.intro.description,
    image: image(v1.intro.image),
  }),
  break: clean({
    eyebrow: firstBreak ? firstBreak.eyebrow.replace(String(firstBreak.completedRound), '{round}') : undefined,
    title: firstBreak?.title,
    subtitle: firstBreak?.subtitle,
    image: firstBreak ? image(firstBreak.image) : undefined,
  }),
  outro: clean({
    title: v1.outro.title,
    greeting: v1.outro.greeting,
    description: v1.outro.description,
    farewell: v1.outro.farewell,
    image: image(v1.outro.image),
  }),
  questions: [...v1.questions]
    .sort((a, b) => a.number - b.number)
    .map((q) =>
      clean({
        id: q.id,
        question: clean({ text: q.question.text, prompt: q.question.prompt, image: image(q.question.image) ?? undefined }),
        answer: clean({
          text: q.answer.text,
          explanation: q.answer.explanation,
          image: image(q.answer.image) ?? undefined,
          acceptedAlternatives: q.answer.acceptedAlternatives?.length ? q.answer.acceptedAlternatives : undefined,
          acceptanceRule: q.answer.acceptanceRule,
        }),
        presenterNotes: q.presenterNotes,
      }),
    ),
};

const dest = path.join(QUIZZES_DIR, v2.id);
fs.mkdirSync(dest, { recursive: true });
fs.writeFileSync(path.join(dest, 'quiz.json'), JSON.stringify(v2, null, 2) + '\n');
for (const rel of collectAssetPaths(v2)) {
  fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true });
  fs.copyFileSync(path.join(src, rel), path.join(dest, rel));
}
for (const extra of ['IMAGE-CREDITS.md', 'assets/fonts/OFL.txt']) {
  if (fs.existsSync(path.join(src, extra))) {
    fs.mkdirSync(path.dirname(path.join(dest, extra)), { recursive: true });
    fs.copyFileSync(path.join(src, extra), path.join(dest, extra));
  }
}
console.log(`Импортировано в ${path.relative(process.cwd(), dest)}`);
printValidation(v2.id, validateQuizDir(dest));

import 'reflect-metadata';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { env } from './env.js';
import { PrismaClient } from './generated/prisma/client.js';

// Демо-исследование с готовым отчётом: по ссылке сразу есть результат, без вызова LLM.
//   node dist/seed.js export <runId>  — сохранить прогон в seed/demo.json
//   node dist/seed.js                 — загрузить, если демо ещё нет (запускается при старте контейнера)
const FILE = join(import.meta.dirname, '../seed/demo.json');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });

async function exportRun(runId: string) {
  const run = await db.run.findUniqueOrThrow({ where: { id: runId } });
  const study = await db.study.findUniqueOrThrow({ where: { id: run.studyId } });
  const themes = await db.theme.findMany({ where: { runId } });
  const data = {
    study: { ...study, isDemo: true },
    hypotheses: await db.hypothesis.findMany({ where: { studyId: study.id } }),
    interviews: await db.interview.findMany({ where: { studyId: study.id }, orderBy: { createdAt: 'asc' } }),
    run,
    steps: await db.runStep.findMany({ where: { runId } }),
    observations: await db.observation.findMany({ where: { runId } }),
    themes,
    themeObservations: await db.themeObservation.findMany({ where: { themeId: { in: themes.map((t) => t.id) } } }),
    hypothesisResults: await db.hypothesisResult.findMany({ where: { runId } }),
    // Ответы модели не берём: это кеш, а не данные отчёта. Учёт нужен для цифр стоимости.
    llmCalls: (await db.llmCall.findMany({ where: { runId } })).map(({ response: _, ...c }) => c),
  };
  writeFileSync(FILE, JSON.stringify(data, null, 1));
  console.log(`seed: сохранён прогон ${runId} (${data.observations.length} наблюдений, ${themes.length} тем) → seed/demo.json`);
}

async function importDemo() {
  if (!existsSync(FILE)) return console.log('seed: нет seed/demo.json, пропускаю');
  // Prisma 7 ждёт Date, а не ISO-строку
  const d = JSON.parse(readFileSync(FILE, 'utf8'), (k, v) => (k.endsWith('At') && typeof v === 'string' ? new Date(v) : v));
  // Публичный стенд только показывает пример, своих данных на нём нет:
  // пример из прошлой версии demo.json убираем, иначе после выкладки их станет два.
  if (env.DEMO_ONLY) {
    const stale = await db.study.deleteMany({ where: { isDemo: true, id: { not: d.study.id } } });
    if (stale.count) console.log(`seed: убран устаревший пример (${stale.count})`);
  }
  const existing = await db.study.findUnique({ where: { id: d.study.id } });
  if (existing) {
    // Обновляем только разметку и имена файлов готового примера, не затрагивая личные исследования.
    if (existing.isDemo) await db.$transaction([
      ...d.interviews.map((i: { id: string; filename: string }) =>
        db.interview.updateMany({ where: { studyId: existing.id, id: i.id, filename: { not: i.filename } }, data: { filename: i.filename } }),
      ),
      db.observation.updateMany({
        where: {
          runId: d.run.id, run: { studyId: existing.id }, excluded: false,
          id: { in: d.observations.filter((o: { excluded?: boolean }) => o.excluded).map((o: { id: string }) => o.id) },
        },
        data: { excluded: true },
      }),
    ]);
    return console.log('seed: демо уже загружено');
  }
  await db.$transaction([
    db.study.create({ data: d.study }),
    db.hypothesis.createMany({ data: d.hypotheses }),
    db.interview.createMany({ data: d.interviews }),
    db.run.create({ data: d.run }),
    db.runStep.createMany({ data: d.steps }),
    db.observation.createMany({ data: d.observations }),
    db.theme.createMany({ data: d.themes }),
    db.themeObservation.createMany({ data: d.themeObservations }),
    db.hypothesisResult.createMany({ data: d.hypothesisResults }),
    db.llmCall.createMany({ data: d.llmCalls }),
  ]);
  console.log(`seed: загружено демо «${d.study.title}»`);
}

const [cmd, arg] = process.argv.slice(2);
try {
  if (cmd === 'export') {
    if (!arg) throw new Error('Укажите id прогона: node dist/seed.js export <runId>');
    await exportRun(arg);
  } else await importDemo();
} finally {
  await db.$disconnect();
}

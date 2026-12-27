import joplin from 'api';

type Card = {
  heading: string;
  sectionStart: number;
  sectionEnd: number;
  examples: string[];
  translation: string;
  step: number | null;
  lastDate: string | null;
};

const META_RE = /<!--\s*vocab:\s*(\d+)\s*,\s*(\d{4}-\d{2}-\d{2})\s*-->/;

let sessionDialog: any = null;
let sessionRunning = false;

function todayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const value = new Date(y, m - 1, d);
  value.setDate(value.getDate() + days);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function parseIntervals(raw: string): number[] {
  const values = raw.split(/[;,\s]+/).map(v => Number(v.trim())).filter(v => Number.isInteger(v) && v > 0);
  return values.length ? values : [1, 1, 2, 3, 5, 8];
}


function parseCards(body: string): Card[] {
  const lines = body.split(/\r?\n/);
  const headings: number[] = [];

  let fence: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);

    if (fenceMatch) {
      if (!fence) {
        fence = fenceMatch[1].slice(0, 3);
      } else if (fenceMatch[1].startsWith(fence)) {
        fence = null;
      }
      continue;
    }

    // Заголовки первого, второго и третьего уровней.
    if (!fence && /^ {0,3}#{1,3}[ \t]+\S/.test(line)) {
      headings.push(i);
    }
  }

  const cards: Card[] = [];

  for (let h = 0; h < headings.length; h++) {
    const start = headings[h];
    const end = h + 1 < headings.length
      ? headings[h + 1]
      : lines.length;

    const heading = lines[start]
      .replace(/^ {0,3}#{1,3}[ \t]+/, '')
      .trim();

    if (!heading) continue;

    const section = lines.slice(start + 1, end).join('\n');

    // Метаданные считываем до удаления комментариев.
    const meta = section.match(META_RE);

    // HTML-комментарии не участвуют в отображении карточки.
    const cleanSection = section
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim();

    const examples: string[] = [];
    let translation = '';

    for (const rawLine of cleanSection.split(/\r?\n/)) {
      const line = rawLine.trim();

      if (!line) continue;

      // Пример — строка Markdown-списка с маркером "-".
      const exampleMatch = line.match(/^-\s+(.+)$/);

      if (exampleMatch) {
        examples.push(exampleMatch[1].trim());
        continue;
      }

      // Первая обычная строка — перевод.
      if (!translation) {
        translation = line;
      }
    }

    // Без перевода карточка не имеет обратной стороны.
    if (!translation) continue;

    cards.push({
      heading,
      sectionStart: start,
      sectionEnd: end,
      examples,
      translation,
      step: meta ? Number(meta[1]) : null,
      lastDate: meta ? meta[2] : null,
    });
  }

  return cards;
}

function applyMetadataUpdates(
  body: string,
  updates: Map<Card, { step: number; date: string }>
): string {
  const lines = body.split(/\r?\n/);
  const sorted = [...updates.entries()]
    .sort((a, b) => a[0].sectionStart - b[0].sectionStart);

  const result: string[] = [];
  let cursor = 0;

  for (const [card, update] of sorted) {
    result.push(...lines.slice(cursor, card.sectionStart));

    const section = lines.slice(card.sectionStart, card.sectionEnd);

    for (let i = section.length - 1; i >= 0; i--) {
      if (META_RE.test(section[i])) {
        section.splice(i, 1);
      }
    }

    while (section.length && !section[section.length - 1].trim()) {
      section.pop();
    }

    section.push(`<!-- vocab: ${update.step},${update.date} -->`);

    result.push(...section);
    cursor = card.sectionEnd;
  }

  result.push(...lines.slice(cursor));
  return result.join('\n');
}



function buildSessionHtml(cards: Card[], intervalsLength: number): string {
  const clientCards = cards.map(card => ({
    heading: card.heading,
    examples: card.examples,
    translation: card.translation,
    step: card.step,
  }));

  const sessionData = JSON.stringify({
    cards: clientCards,
    intervalsLength,
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
* {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  padding: 0;
}

#joplin-plugin-content {
  display: block;
  width: 700px;
  min-width: 700px;
  min-height: 480px;
  box-sizing: border-box;
  padding: 0;
}

body {
  width: 700px;
  box-sizing: border-box;
  font-family: sans-serif;
  color: var(--joplin-color);
}

#session {
  width: 100%;
  box-sizing: border-box;
  padding: 24px 30px 20px;
  margin: 0;
}

@media (max-width: 700px) {
  html,
  body {
    width: calc(100vw - 40px);
  }
}

#progress {
  opacity: .65;
  font-size: 12px;
  margin-bottom: 10px;
  text-align: center;
}

#progressBar {
  height: 4px;
  background: var(--joplin-background-color3);
  border-radius: 4px;
  overflow: hidden;
  margin-bottom: 32px;
}

#progressFill {
  height: 100%;
  width: 0;
  background: var(--joplin-color);
  transition: width .15s ease;
}

h1 {
  font-size: 28px;
  line-height: 1.25;
  margin: 0 0 22px;
  overflow-wrap: anywhere;
  text-align: center;
}

.examples {
  font-size: 17px;
  line-height: 1.6;
  text-align: left;
  overflow-wrap: anywhere;
}

.examples ul {
  margin: 0;
  padding-left: 28px;
}

.examples li {
  margin-bottom: 10px;
}

#translation {
  font-size: 18px;
  line-height: 1.5;
  text-align: center;
  overflow-wrap: anywhere;
  margin-top: 26px;
}

#hint {
  opacity: .6;
  font-size: 13px;
  text-align: center;
  margin: 30px 0 18px;
}

.controls {
  display: flex;
  justify-content: center;
  gap: 14px;
  margin-top: 24px;
}

button {
  min-height: 40px;
  padding: 8px 24px;
  font-size: 14px;
  border-radius: 6px;
  cursor: pointer;
}

#flipRow {
  display: flex;
  justify-content: center;
}

#flip {
  min-width: 160px;
}

#know {
  color: #16834a;
  min-width: 120px;
}

#forgot {
  color: #c44747;
  min-width: 120px;
}

[hidden] {
  display: none !important;
}
</style>
</head>
<body>

<pre id="sessionData" hidden>${sessionData}</pre>

<form name="sessionForm">
  <input type="hidden" name="results" id="results" value="[]">
</form>

<div id="session">
  <div id="progress"></div>

  <div id="progressBar">
    <div id="progressFill"></div>
  </div>

  <h1 id="heading"></h1>

  <div id="examplesFront" class="examples"></div>

  <div id="backContent" hidden>
    <div id="examplesBack" class="examples"></div>
    <div id="translation"></div>
  </div>

  <p id="hint">Вспомни перевод и нажми «Перевернуть».</p>

  <div id="flipRow">
    <button type="button" id="flip">Перевернуть</button>
  </div>

  <div id="answerRow" class="controls" hidden>
    <button type="button" id="know">Знал</button>
    <button type="button" id="forgot">Забыл</button>
  </div>
</div>

</body>
</html>`;
}



function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function isDue(card: Card, intervals: number[], learnedDays: number, today: string): boolean {
  if (card.step === null) return true;
  if (!card.lastDate) return true;
  const days = card.step === 0 ? learnedDays : intervals[Math.min(Math.max(card.step - 1, 0), intervals.length - 1)];
  return addDays(card.lastDate, days) <= today;
}


async function runSession(): Promise<void> {
  const note = await joplin.workspace.selectedNote();

  if (!note) {
    await joplin.views.dialogs.showMessageBox(
      'Сначала открой заметку с карточками.'
    );
    return;
  }

  const settings = await joplin.settings.values([
    'intervals',
    'learnedInterval',
  ]);

  const intervals = parseIntervals(
    String(settings.intervals || '1, 1, 2, 3, 5, 8')
  );

  const learnedDays = Math.max(
    1,
    Number(settings.learnedInterval) || 30
  );

  const originalBody = note.body;
  
  const allCards = parseCards(originalBody);

  const eligible = shuffle(
    allCards.filter(card =>
      isDue(card, intervals, learnedDays, todayLocal())
    )
  );

  if (!allCards.length) {
    await joplin.views.dialogs.showMessageBox(
      'В заметке не найдено карточек. Нужны разделы с заголовками H1 и переводом. Примеры необязательны.'
    );
    return;
  }

  if (!eligible.length) {
    await joplin.views.dialogs.showMessageBox(
      'На сегодня карточек нет. Все изученные слова пока на интервале.'
    );
    return;
  }

  if (!sessionDialog) {
    throw new Error('Диалог занятия не был создан при запуске плагина.');
  }

  const dialogs = joplin.views.dialogs;

	await dialogs.setHtml(
	  sessionDialog,
	  buildSessionHtml(eligible, intervals.length)
	);

	await dialogs.addScript(sessionDialog, './session.js');

	// Диалог открывается ровно один раз за занятие.
	const result = await dialogs.open(sessionDialog);

  const rawResults = result?.formData?.sessionForm?.results;

  if (typeof rawResults !== 'string') {
    throw new Error(
      'Не удалось получить результаты занятия из HTML-формы.'
    );
  }

  let parsedResults: Array<{
    index: number;
    step: number;
    date: string;
  }>;

  try {
    parsedResults = JSON.parse(rawResults);
  } catch {
    throw new Error('Не удалось разобрать результаты занятия.');
  }

  if (!Array.isArray(parsedResults)) {
    throw new Error('Некорректный формат результатов занятия.');
  }

  const updates = new Map<
    Card,
    { step: number; date: string }
  >();

  for (const item of parsedResults) {
	if (
	  !item ||
	  typeof item !== 'object' ||
	  !Number.isInteger(item.index) ||
      item.index < 0 ||
      item.index >= eligible.length ||
      !Number.isInteger(item.step) ||
      item.step < 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.date)
    ) {
      throw new Error('Обнаружена некорректная запись результата.');
    }

    if (updates.has(eligible[item.index])) {
      throw new Error('Обнаружен повторный результат одной карточки.');
    }

    updates.set(eligible[item.index], {
      step: item.step,
      date: item.date,
    });
  }

  // Единственная запись в заметку за всё занятие.
  if (updates.size > 0) {
    const updatedBody = applyMetadataUpdates(
      originalBody,
      updates
    );

    await joplin.data.put(
      ['notes', note.id],
      null,
      { body: updatedBody }
    );
  }

  console.info(
    `[Simple Flashcards] Занятие завершено. Обработано карточек: ${updates.size}.`
  );
}


joplin.plugins.register({
  onStart: async () => {
    await joplin.settings.registerSection('simpleFlashcards', {
      label: 'Simple Flashcards',
      iconName: 'fas fa-clone',
    });
    await joplin.settings.registerSettings({
      intervals: {
        value: '1, 1, 2, 3, 5, 8',
        type: 2,
        section: 'simpleFlashcards',
        public: true,
        label: 'Интервалы обучения (дни)',
        description: 'Положительные числа через запятую. Например: 1, 1, 2, 3, 5, 8.',
      },
      learnedInterval: {
        value: 30,
        type: 1,
        section: 'simpleFlashcards',
        public: true,
        label: 'Интервал для выученных слов (дни)',
        description: 'Как часто повторять карточки, достигшие последнего шага.',
      },
    });

	await joplin.commands.register({
	  name: 'simpleFlashcards.start',
	  label: 'Начать занятие',
	  iconName: 'fas fa-clone',
	execute: async () => {
	  if (sessionRunning) return;

	  sessionRunning = true;

	  try {
		await runSession();
	  } catch (error) {
		const message = error instanceof Error
		  ? `${error.message}\n\n${error.stack || ''}`
		  : String(error);

		console.error('[Simple Flashcards] Ошибка занятия:', error);

		await joplin.views.dialogs.showMessageBox(
		  `Не удалось запустить занятие Simple Flashcards.\n\n${message}`
		);
	  } finally {
		sessionRunning = false;
	  }
	},
	});

    sessionDialog = await joplin.views.dialogs.create(
      'simpleFlashcardsSession'
    );

    await joplin.views.dialogs.setButtons(sessionDialog, [
      { id: 'cancel', title: 'Хватит' },
    ]);

    // Фиксированный размер вместо подгонки под содержимое.
    await joplin.views.dialogs.setFitToContent(sessionDialog, true);

    await joplin.views.toolbarButtons.create(
      'simpleFlashcards.startButton',
      'simpleFlashcards.start',
      'noteToolbar',
    );

  },
});

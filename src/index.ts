import joplin from 'api';
import { ToolbarButtonLocation } from 'api/types';

type Card = {
  heading: string;
  sectionStart: number;
  sectionEnd: number;
  front: string;
  back: string;
  step: number | null; // null = new, 0 = fully learned
  lastDate: string | null;
};

const META_RE = /<!--\s*vocab:\s*(\d+)\s*,\s*(\d{4}-\d{2}-\d{2})\s*-->/;
const META_GLOBAL_RE = /\s*<!--\s*vocab:\s*\d+\s*,\s*\d{4}-\d{2}-\d{2}\s*-->\s*/g;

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

function splitBlocks(text: string): [string, string] {
  const normalized = text.trim();
  const match = normalized.match(/\n\s*\n/);
  if (!match || match.index === undefined) return [normalized, ''];
  return [normalized.slice(0, match.index).trim(), normalized.slice(match.index + match[0].length).trim()];
}

function parseCards(body: string): Card[] {
  const lines = body.split(/\r?\n/);
  const headings: number[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1].slice(0, 3);
      else if (fenceMatch[1].startsWith(fence)) fence = null;
      continue;
    }
    if (!fence && /^#\s+\S/.test(line)) headings.push(i);
  }

  const cards: Card[] = [];
  for (let h = 0; h < headings.length; h++) {
    const start = headings[h];
    const end = h + 1 < headings.length ? headings[h + 1] : lines.length;
    const heading = lines[start].replace(/^#\s+/, '').trim();
    if (!heading) continue;
    const section = lines.slice(start + 1, end).join('\n');
    const meta = section.match(META_RE);
    const cleanSection = section.replace(META_GLOBAL_RE, '\n').trim();
    const [front, back] = splitBlocks(cleanSection);
    if (!front || !back) continue;
    cards.push({
      heading,
      sectionStart: start,
      sectionEnd: end,
      front,
      back,
      step: meta ? Number(meta[1]) : null,
      lastDate: meta ? meta[2] : null,
    });
  }
  return cards;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function renderText(value: string): string {
  return value.split(/\r?\n/).map(line => line.trim() ? `<p>${escapeHtml(line)}</p>` : '').join('\n');
}

function writeCardMetadata(body: string, card: Card, step: number, date: string): string {
  const lines = body.split(/\r?\n/);
  const section = lines.slice(card.sectionStart, card.sectionEnd);
  for (let i = section.length - 1; i >= 0; i--) {
    if (META_RE.test(section[i])) section.splice(i, 1);
  }
  while (section.length && !section[section.length - 1].trim()) section.pop();
  section.push(`<!-- vocab: ${step},${date} -->`);
  const updated = [...lines.slice(0, card.sectionStart), ...section, ...lines.slice(card.sectionEnd)];
  return updated.join('\n');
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
    await joplin.views.dialogs.showMessageBox('Сначала открой заметку с карточками.');
    return;
  }

  const [intervalRaw, learnedDaysRaw] = await joplin.settings.values(['intervals', 'learnedInterval']);
  const intervals = parseIntervals(String(intervalRaw || '1, 1, 2, 3, 5, 8'));
  const learnedDays = Math.max(1, Number(learnedDaysRaw) || 30);
  let body = note.body;
  const today = todayLocal();
  const allCards = parseCards(body);
  const eligible = shuffle(allCards.filter(card => isDue(card, intervals, learnedDays, today)));

  if (!allCards.length) {
    await joplin.views.dialogs.showMessageBox('В заметке не найдено карточек. Нужны разделы с заголовками H1 и отдельными блоками примеров и перевода.');
    return;
  }
  if (!eligible.length) {
    await joplin.views.dialogs.showMessageBox('На сегодня карточек нет. Все изученные слова пока на интервале.');
    return;
  }

  const dialogs = joplin.views.dialogs;
  const dialog = await dialogs.create('simpleFlashcardsSession');
  let completed = 0;
  let stopped = false;

  for (const queuedCard of eligible) {
    // Re-parse after each write so section offsets remain correct if metadata changes line counts.
    let cards = parseCards(body);
    let card = cards.find(c => c.heading === queuedCard.heading && c.front === queuedCard.front && c.back === queuedCard.back);
    if (!card) continue;

    await dialogs.setHtml(dialog, `
      <div style="font-family: sans-serif; padding: 18px;">
        <div style="color: var(--joplin-color); opacity: .65; font-size: 12px; margin-bottom: 14px;">${completed + 1} / ${eligible.length}</div>
        <h1 style="font-size: 28px; margin: 0 0 18px;">${escapeHtml(card.heading)}</h1>
        <div style="font-size: 17px; line-height: 1.6;">${renderText(card.front)}</div>
        <p style="opacity:.65; margin-top:24px;">Вспомни перевод и нажми «Перевернуть».</p>
      </div>`);
    await dialogs.setButtons(dialog, [
      { id: 'flip', title: 'Перевернуть' },
      { id: 'stop', title: 'Хватит' },
    ]);
    const frontResult = await dialogs.open(dialog);
    if (frontResult.id !== 'flip') { stopped = true; break; }

    await dialogs.setHtml(dialog, `
      <div style="font-family: sans-serif; padding: 18px;">
        <div style="color: var(--joplin-color); opacity: .65; font-size: 12px; margin-bottom: 14px;">${completed + 1} / ${eligible.length}</div>
        <h1 style="font-size: 28px; margin: 0 0 18px;">${escapeHtml(card.heading)}</h1>
        <div style="font-size: 17px; line-height: 1.6;">${renderText(card.back)}</div>
      </div>`);
    await dialogs.setButtons(dialog, [
      { id: 'know', title: 'Знал' },
      { id: 'forgot', title: 'Забыл' },
      { id: 'stop', title: 'Хватит' },
    ]);
    const answer = await dialogs.open(dialog);
    if (answer.id === 'stop') { stopped = true; break; }

    const date = todayLocal();
    let nextStep: number;
    if (answer.id === 'forgot') {
      nextStep = 1;
    } else if (card.step === 0) {
      nextStep = 0;
    } else if (card.step === null) {
      nextStep = 1;
    } else if (card.step >= intervals.length) {
      nextStep = 0;
    } else {
      nextStep = card.step + 1;
    }

    body = writeCardMetadata(body, card, nextStep, date);
    await joplin.data.put(['notes', note.id], null, { body });
    completed++;
  }

  await dialogs.setHtml(dialog, `<div style="font-family:sans-serif; padding:22px;"><h2>Занятие завершено</h2><p>Карточек обработано: ${completed}.</p>${stopped ? '<p>Оставшиеся карточки не изменены — они попадут в очередь при следующем запуске, если будут доступны по сроку.</p>' : '<p>Очередь закончилась.</p>'}</div>`);
  await dialogs.setButtons(dialog, [{ id: 'close', title: 'Закрыть' }]);
  await dialogs.open(dialog);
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
        type:  'string',
        section: 'simpleFlashcards',
        public: true,
        label: 'Интервалы обучения (дни)',
        description: 'Положительные числа через запятую. Например: 1, 1, 2, 3, 5, 8.',
      },
      learnedInterval: {
        value: 30,
        type: 'int',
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
      execute: runSession,
    });
    await joplin.views.toolbarButtons.create(
      'simpleFlashcards.startButton',
      'simpleFlashcards.start',
      ToolbarButtonLocation.NoteToolbar,
    );
  },
});

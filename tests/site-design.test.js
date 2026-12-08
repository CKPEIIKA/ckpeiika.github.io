import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import test from 'node:test';
import { parseCsv } from '../scripts/grading.mjs';

const ROOT = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, ROOT), 'utf8');

test('problem 6 roster links use the redesigned title for each existing variant number', async () => {
  const page = await read('pages/ml-assignments.html');
  const cards = new Map(JSON.parse(await read('_data/ml_task6.json')).map(variant => [String(variant.id), variant.title]));
  assert.equal(cards.size, 25);
  assert.match(page, /site\.data\.ml_task6 \| where: "id", task6_id \| first/);
  assert.match(page, /\{\{ task6_card\.title \| default: student\.task6_title \| escape \}\}/);
  const roster = parseCsv(await read('_data/ml_students.csv'));
  for (const student of roster.filter(row => row.task6_variant)) {
    assert.ok(cards.get(student.task6_variant), student.student_id);
  }
});

test('problem 6 assigns unique briefs with examples across all three directions', async () => {
  const [page, cards] = await Promise.all([
    read('_includes/ml-task6.html'), read('_data/ml_task6.json').then(JSON.parse),
  ]);
  assert.deepEqual(cards.map(card => card.id), Array.from({ length: 25 }, (_, index) => index + 1));
  assert.equal(new Set(cards.map(card => card.title)).size, cards.length);
  assert.equal(new Set(cards.map(card => card.scope)).size, cards.length);
  assert.deepEqual([...new Set(cards.map(card => card.track))], ['arithmetic', 'oge', 'ege']);
  for (const card of cards) {
    assert.match(card.scope, card.track === 'ege' ? /^Дообучите трансформер / : /^Обучите трансформер /);
    if (card.track === 'ege') assert.match(card.scope, /В качестве основы возьмите Bonsai 2 2B\./);
    assert.ok(card.example.prompt.trim());
    assert.ok(card.example.answer.trim());
  }
  assert.equal(new Set(cards.map(card => card.example.prompt)).size, cards.length);
  assert.match(page, /\{\{ variant\.example\.prompt \| escape \}\}/);
  assert.match(page, /\{\{ variant\.example\.answer \| escape \}\}/);
  const trainingBrief = page.split('id="task-6-training">')[1]?.split('</div>')[0] ?? '';
  assert.match(trainingBrief, /Обучение трансформера с нуля/);
  assert.match(trainingBrief, /В символьных вычислениях и ОГЭ начните с авторегрессионного трансформера со случайными весами/);
  assert.match(trainingBrief, /Предобучение\.[\s\S]+предсказывать следующий токен/);
  assert.match(trainingBrief, /Постобучение с учителем \(SFT\)/);
  assert.match(trainingBrief, /неправильно решённых примерах из обучающей выборки/);
  const headings = [...page.matchAll(/<(?:summary|h3)>([^<]*)/g)].map(match => match[1]);
  assert.ok(headings.every(heading => !/(?:^|\s)(?:три|один)(?:\s|$)/iu.test(heading)));
  const oge = cards.filter(card => card.track === 'oge');
  assert.equal(new Set(oge.map(card => `${card.subject}-${card.number}`)).size, oge.length);
  assert.deepEqual([...new Set(oge.map(card => card.subject))], ['Физика', 'Математика', 'Информатика', 'Химия']);
  const ogeBrief = page.split('id="task-6-oge">')[1]?.split('</div>')[0] ?? '';
  assert.match(ogeBrief, /Обучите с нуля трансформер решать все текстовые задачи типа, указанного в карточке/);
  assert.match(ogeBrief, /на 100 отложенных задачах своего типа/);
  assert.match(ogeBrief, /100% точных ответов/);
  const arithmeticBrief = page.split('id="task-6-arithmetic">')[1]?.split('</div>')[0] ?? '';
  assert.match(arithmeticBrief, /Обучите трансформер с нуля по <a href="#task-6-training">/);
  assert.match(page, /Начните со случайных весов\. Выполните <a href="#task-6-training">предобучение и постобучение/);
  const ege = cards.filter(card => card.track === 'ege');
  assert.deepEqual([...new Set(ege.map(card => card.subject))], ['Физика', 'Химия', 'Математика', 'Информатика']);
  const examBrief = page.split('id="task-6-ege">')[1]?.split('</div>')[0] ?? '';
  assert.match(examBrief, /ЕГЭ и Bonsai 2 2B/);
  assert.match(examBrief, /https:\/\/huggingface\.co\/prism-ml\/Ternary-Bonsai-2-2B-gguf/);
  assert.match(examBrief, /Программа принимает исходный PDF пробника/);
  assert.match(examBrief, /сама извлекает задания с номерами, формулами и таблицами/);
  assert.match(examBrief, /Если PDF содержит ключи или разборы, автоматически отделяйте их от условий/);
  assert.match(examBrief, /программа также принимает файлы к заданиям/);
  assert.match(examBrief, /как минимум два полных пробника своего предмета в PDF/);
  assert.match(examBrief, /все текстовые задания с автоматически проверяемым ответом/);
  assert.match(examBrief, /Исключите задания части 2 с развёрнутым решением и задания, для которых нужны данные с изображения/);
  assert.match(examBrief, /Включите задания, где рисунок лишь иллюстрирует текст условия/);
  assert.match(examBrief, /Если программа пропустила подходящее задание при извлечении или решении, поставьте за него ноль баллов/);
  assert.match(examBrief, /Измерьте баллы исходной модели на валидации/);
  assert.match(examBrief, /Дообучите модель на задачах с проверенными ответами/);
  assert.match(examBrief, /запустите исходную и дообученную модели на одних и тех же PDF и файлах к заданиям/);
  assert.match(examBrief, /один способ извлечения текста и одинаковые запросы, лимит токенов и настройки генерации/);
  assert.match(page, /На входе исходный PDF полного пробника\. На выходе ответы по номерам заданий\./);
  assert.match(page, /команду, которая принимает путь к исходному PDF пробника/);
  assert.doesNotMatch(examBrief, /50 тестовых баллов/);
  assert.doesNotMatch(page + ege.map(card => card.scope).join('\n'), /Bonsai 8B/);
  assert.ok(cards.every(card => !/(?:график|рисунок|число путей)/iu.test(card.title)));
  assert.match(arithmeticBrief, /точный ответ в каждом задании/);
  assert.match(arithmeticBrief, /проверяйте новые задачи внутри диапазона карточки/);
  assert.match(arithmeticBrief, /Отдельно измеряйте точность при выходе за обучающий диапазон/);
  assert.match(arithmeticBrief, /эквивалентные записи выражений, точные значения и полноту ответа/);
});

test('problem 6 shows examples without a published chat or its model files', async () => {
  const [page, listing, config] = await Promise.all([
    read('_includes/ml-task6.html'), read('pages/ml-assignments.html'), read('_config.yml'),
  ]);
  assert.match(page, /id="task-6-examples"/);
  assert.doesNotMatch(page + listing, /cfd-chat|в браузере курса/u);
  assert.match(config, /^  - \.cfd-training$/m);
  await Promise.all(['pages/cfd-chat.html', 'assets/cfd-chat'].map(path =>
    assert.rejects(stat(new URL(path, ROOT)), { code: 'ENOENT' })));
});

test('site pages remember the theme shared with the demos', async () => {
  const [head, defaultLayout, standalone, nav, script] = await Promise.all([
    read('_includes/head.html'), read('_layouts/default.html'), read('_layouts/standalone.html'),
    read('_includes/nav.html'), read('site-theme.js'),
  ]);
  assert.match(head, /demos\/theme-init\.js/);
  assert.match(head, /site-theme\.js' \| relative_url \}\}\?v=\{\{ v \}\}" defer/);
  // Versioned CSS/JS links, so a browser never pairs new HTML with an old cached stylesheet.
  for (const link of head.match(/(?:href|src)="\{\{ [^}]*\.(?:css|js)'? \| relative_url \}\}[^"]*"/g)) {
    if (/open-sans\.css|theme-init\.js|mathjax/.test(link)) continue;
    assert.match(link, /\?v=\{\{ v \}\}"$/, link);
  }
  for (const layout of [defaultLayout, standalone]) {
    assert.match(layout, /\{% include head\.html %\}/);
    assert.match(layout, /\{% include site-header\.html %\}/);
    assert.match(layout, /\{% include site-footer\.html %\}/);
  }
  assert.match(nav, /id="site-theme-toggle"/, 'the checkbox still works without JavaScript');
  assert.match(script, /localStorage\.setItem\('site-theme'/, 'same key as demos/theme.js');
  assert.match(nav, /aria-current="page"/, 'the navigation marks the current page');
});

test('standalone pages keep their code in files listed in front matter', async () => {
  const pages = (await readdir(new URL('pages/', ROOT))).filter((name) => /\.(md|html)$/.test(name));
  let count = 0;
  for (const name of pages) {
    const source = await read(`pages/${name}`);
    if (!/^layout: standalone$/m.test(source)) continue;
    count += 1;
    const body = source.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
    assert.doesNotMatch(body, /<script|<style/, `${name}: no inline script or style`);
    for (const [, file] of source.matchAll(/^\s+- (\/[\w/.-]+\.(?:css|js))$/gm)) {
      await read(file.slice(1)); // throws if the listed file is missing
    }
  }
  assert.ok(count >= 1);
  const roster = await read('pages/ml-assignments.html');
  const cells = roster.match(/<td\b[^>]*>/g);
  assert.ok(cells.every((cell) => /data-label="/.test(cell)), 'every roster cell labels itself on phones');
});

test('decorative motion stops for visitors who ask for less motion', async () => {
  const css = await read('style.css');
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /\.blink,\s*\.marquee span\s*\{\s*animation:\s*none/);
});

test('markdown pages use kramdown maths and no root-relative links', async () => {
  const pages = (await readdir(new URL('pages/', ROOT))).filter((name) => name.endsWith('.md'));
  for (const name of ['../index.html', ...pages]) {
    const source = await read(`pages/${name}`);
    // Markdown turns \( into a plain "(", so MathJax would never see the formula.
    assert.doesNotMatch(source, /\\\(/, `${name}: write inline maths as $$…$$`);
    assert.doesNotMatch(source, /\]\(\/(?!\/)|href="\/(?!\/)/, `${name}: use relative_url for site links`);
  }
});

test('the assignments page lists problem 2 with its common requirements and 24 variants', async () => {
  const page = await read('pages/ml-assignments.html');
  assert.match(page, /<details id="task-2" class="assignment-detail">/, 'the roster link #task-2 has a target');
  const ids = [...page.matchAll(/<details id="(problem2-variant-\d+)"/g)].map((match) => match[1]);
  assert.deepEqual(ids, Array.from({ length: 24 }, (_, i) => `problem2-variant-${i + 1}`));
  assert.equal((page.match(/<details\b/g) ?? []).length, (page.match(/<\/details>/g) ?? []).length, 'every details element is closed');
});

test('the assignments page lists problem 4 with its common requirements and 25 variants, with every assigned roster variant present', async () => {
  const page = await read('pages/ml-assignments.html');
  assert.match(page, /<details id="task-4" class="assignment-detail">/);
  const ids = [...page.matchAll(/<details id="(problem4-variant-\d+)"/g)].map((match) => match[1]);
  assert.deepEqual(ids, Array.from({ length: 25 }, (_, i) => `problem4-variant-${i + 1}`));
  const roster = await read('_data/ml_students.csv');
  const [header, ...lines] = roster.trim().split('\n');
  const column = header.split(',').indexOf('task4_variant');
  for (const line of lines) {
    const variant = line.split(',')[column] ?? '';
    if (variant !== '') assert.ok(ids.includes(`problem4-variant-${variant}`), `roster variant ${variant} has a problem 4 section`);
  }
  assert.equal((page.match(/<details\b/g) ?? []).length, (page.match(/<\/details>/g) ?? []).length, 'every details element is closed');
});

test('the assignments page lists problem 5 (due 18.11.2026) with its common requirements and 25 variants, with every assigned roster variant present', async () => {
  const page = await read('pages/ml-assignments.html');
  assert.match(page, /<th>Задача 5<br><time datetime="2026-11-18">18\.11\.2026<\/time><\/th>/);
  assert.match(page, /<details id="task-5" class="assignment-detail">/);
  const ids = [...page.matchAll(/<details id="(problem5-variant-\d+)"/g)].map((match) => match[1]);
  assert.deepEqual(ids, Array.from({ length: 25 }, (_, i) => `problem5-variant-${i + 1}`));
  const roster = await read('_data/ml_students.csv');
  const [header, ...lines] = roster.trim().split('\n');
  const column = header.split(',').indexOf('task5_variant');
  assert.ok(column > 0, 'the roster has a task5_variant column');
  for (const line of lines) {
    const variant = line.split(',')[column] ?? '';
    if (variant !== '') assert.ok(ids.includes(`problem5-variant-${variant}`), `roster variant ${variant} has a problem 5 section`);
  }
  const section = page.slice(page.indexOf('id="task-5-conditions"'));
  assert.doesNotMatch(section, /href="\/(?!\/)/, 'problem 5 links are absolute https or relative');
  assert.equal((page.match(/<details\b/g) ?? []).length, (page.match(/<\/details>/g) ?? []).length, 'every details element is closed');
});

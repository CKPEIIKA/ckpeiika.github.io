import test from 'node:test';
import assert from 'node:assert/strict';
import { poems } from '../poetry/poems.js';
import { cleanRatings, selectPoems, rankAuthors } from '../poetry/recommend.js';
import { archivePoems } from '../poetry/archive-poems.js';
import { swipeDirection } from '../poetry/gestures.js';
import { authorStyles } from '../poetry/authors.js';
import { tagAdditions } from '../poetry/tag-additions.js';

test('anthology has stable unique ids, four lines and sources', () => {
  assert.equal(poems.length, 704);
  assert.equal(new Set(poems.map(p => p.id)).size, poems.length);
  assert.equal(new Set(poems.map(p => p.text)).size, poems.length);
  for (const id of ['archive-f001', 'archive-f005', 'archive-f061', 'archive-f064']) {
    assert.ok(!poems.some(poem => poem.id === id), `overfamiliar excerpt: ${id}`);
  }
  const authorCounts = new Map();
  for (const poem of poems) {
    authorCounts.set(poem.author, (authorCounts.get(poem.author) ?? 0) + 1);
    assert.equal(poem.text.split('\n').length, 4);
    assert.match(poem.source, /^https:\/\//);
    assert.ok(poem.tags.length);
  }
  assert.equal(authorCounts.size, 92);
  assert.ok([...authorCounts.values()].every(count => count >= 5));
  assert.ok(authorCounts.get('Александр Введенский') >= 10);
  assert.ok(authorCounts.get('Максимилиан Волошин') >= 10);
  assert.ok(authorCounts.get('Борис Пастернак') >= 10);
  for (const author of ['Константин Фофанов', 'Алексей Плещеев', 'Каролина Павлова', 'Александр Одоевский', 'Дмитрий Веневитинов', 'Дмитрий Мережковский', 'Владимир Соловьёв', 'Михаил Ломоносов']) {
    assert.ok(authorCounts.get(author) >= 3, author);
  }
  for (const author of ['Иван Никитин', 'Алексей Кольцов', 'Лев Мей', 'Семён Надсон', 'Игорь Северянин', 'Константин Фофанов', 'Алексей Плещеев', 'Каролина Павлова', 'Александр Одоевский', 'Дмитрий Веневитинов', 'Дмитрий Мережковский', 'Владимир Соловьёв', 'Михаил Ломоносов', 'Николай Языков', 'Николай Огарёв', 'Николай Гнедич', 'Арсений Голенищев-Кутузов', 'Алексей Кручёных', 'Константин Батюшков', 'Яков Полонский', 'Алексей Константинович Толстой', 'Пётр Вяземский', 'Денис Давыдов', 'Аполлон Григорьев', 'Николай Минский', 'Фёдор Сологуб', 'Иван Коневской', 'Козьма Прутков', 'Иннокентий Анненский', 'Аполлон Майков', 'Антон Дельвиг', 'Владислав Ходасевич', 'Николай Клюев', 'Мирра Лохвицкая', 'Зинаида Гиппиус', 'София Парнок', 'Бенедикт Лившиц', 'Георгий Иванов']) {
    const items = poems.filter(poem => poem.author === author);
    assert.ok(items.length >= 5, author);
    assert.ok(new Set(items.flatMap(poem => poem.tags)).size >= 6, author);
  }
  for (const author of ['Константин Вагинов', 'Владимир Бенедиктов', 'Саша Чёрный', 'Вадим Шершеневич', 'Елена Гуро', 'Вильгельм Кюхельбекер']) {
    assert.ok(authorCounts.get(author) >= 5, author);
  }
  for (const author of [
    'Евгений Баратынский', 'Иннокентий Анненский', 'Константин Случевский',
    'Фёдор Сологуб', 'Аполлон Майков', 'Константин Фофанов',
    'Николай Гнедич', 'Арсений Голенищев-Кутузов', 'Алексей Кручёных',
  ]) assert.ok(authorCounts.get(author) > 0, author);
  for (const author of [
    'Андрей Вознесенский', 'Евгений Евтушенко', 'Иосиф Бродский',
    'Анна Ахматова', 'Велимир Хлебников', 'Николай Заболоцкий',
    'Александр Твардовский', 'Белла Ахмадулина', 'Булат Окуджава',
    'Борис Слуцкий', 'Вячеслав Иванов', 'Борис Рыжий',
    'Геннадий Айги', 'Эдуард Асадов', 'Роберт Рождественский',
  ]) {
    assert.ok(authorCounts.get(author) >= 10, author);
  }
});
test('every poem has a literary style and base metadata has no orphans', () => {
  const authors = new Set(poems.map(poem => poem.author));
  for (const poem of poems) assert.ok(poem.style, poem.id);
  for (const author of authors) {
    const tags = new Set(poems.filter(poem => poem.author === author).flatMap(poem => poem.tags));
    assert.ok(tags.size >= 6, author);
  }
  assert.equal(poems.find(poem => poem.id === 'archive-f080').title, '«О, говори хоть ты со мной…»');
  for (const author of Object.keys(authorStyles)) assert.ok(authors.has(author), author);
  for (const id of Object.keys(tagAdditions)) assert.ok(poems.some(poem => poem.id === id), id);
  for (const author of ['Иннокентий Анненский', 'Владислав Ходасевич', 'София Парнок', 'Борис Поплавский']) {
    assert.ok(authors.has(author), author);
  }
});
test('archive import is complete and deduplicated in the anthology', () => {
  assert.equal(archivePoems.length, 210);
  assert.equal(poems.length, 704);
  assert.ok(poems.filter(poem => poem.id.startsWith('archive-f')).length < archivePoems.length);
});
test('invalid stored data is ignored', () => {
  assert.deepEqual(cleanRatings(null, poems), {});
  assert.deepEqual(cleanRatings({ version: 1, ratings: { [poems[0].id]: 5, [poems[1].id]: 6, unknown: 3 } }, poems), { [poems[0].id]: 5 });
  assert.deepEqual(cleanRatings({ version: 2, ratings: {} }, poems), {});
});
test('zero is retained, excluded from candidates and included in author scores', () => {
  const entries = [
    { id: 'zero', author: 'A', tags: ['x'] },
    { id: 'remaining', author: 'A', tags: ['x'] },
    { id: 'positive', author: 'B', tags: ['y'] },
    { id: 'invalid', author: 'C', tags: [] },
  ];
  const ratings = cleanRatings({ version: 1, ratings: { zero: 0, positive: 5, invalid: -1 } }, entries);
  assert.deepEqual(ratings, { zero: 0, positive: 5 });
  assert.deepEqual(selectPoems(entries, ratings, 3, () => 0.5).map(item => item.id).sort(), ['invalid', 'remaining']);
  const ranked = rankAuthors(entries, ratings);
  assert.equal(ranked[0].author, 'B');
  assert.equal(ranked[1].average, 0);
  assert.deepEqual(ranked[1].history, [0]);
});
test('selection avoids rated verses and diversifies authors', () => {
  const ratings = { [poems[0].id]: 5 };
  const batch = selectPoems(poems, ratings, 4, () => 0.5);
  assert.equal(batch.length, 4);
  assert.equal(new Set(batch.map(p => p.author)).size, 4);
  assert.ok(!batch.some(p => p.id === poems[0].id));
  assert.equal(new Set(batch.map(p => p.id)).size, 4);
  assert.deepEqual(selectPoems(poems, Object.fromEntries(poems.map(p => [p.id, 3]))), []);
});
test('positive author preference affects selection while exploration remains available', () => {
  const entries = [
    { id: 'a1', author: 'A', tags: ['x'] }, { id: 'a2', author: 'A', tags: ['x'] },
    { id: 'b1', author: 'B', tags: ['y'] }, { id: 'b2', author: 'B', tags: ['y'] },
  ];
  assert.equal(selectPoems(entries, { a1: 5, b1: 1 }, 1, () => 0.5)[0].id, 'a2');
});

test('selection preserves its results across different amounts of reading history', () => {
  const original = poems.filter(poem => !/^(?:coverage2?|ryzhiy|aygi|asadov|rozhdestvenskiy|fill)-/.test(poem.id)).map(poem => ({
    ...poem, tags: poem.tags.filter(tag => !tagAdditions[poem.id]?.includes(tag)),
    ...(poem.id === 'archive-f080' ? archivePoems.find(item => item.id === poem.id) : {}),
  }));
  const cases = [
    [0, ['archive-f092', 'archive-f190', 'archive-f138', 'archive-f199']],
    [40, ['kruchenykh-old-1', 'archive-f031', 'archive-f196', 'archive-f167']],
    [160, ['kruchenykh-old-1', 'archive-f134', 'tvardovskiy-na-dne-moej-zhizni-5', 'archive-f182']],
    [300, ['archive-f080', 'archive-f095', 'archive-f202', 'golenishchev-lake-1']],
  ];
  for (const [count, expected] of cases) {
    let seed = 12345;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const ratings = Object.fromEntries(original.slice(0, count).map((poem, index) => [poem.id, index % 6]));
    const recent = original.slice(0, 4).map(poem => poem.id);
    assert.deepEqual(selectPoems(original, ratings, 4, random, recent).map(poem => poem.id), expected);
  }
});

test('fourth choice explores an author with fewer ratings', () => {
  const entries = ['A', 'B', 'C', 'D', 'E'].flatMap(author => [
    { id: `${author}1`, author, tags: [] },
    { id: `${author}2`, author, tags: [] },
  ]);
  const chosen = selectPoems(entries, { A1: 5, B1: 5, C1: 5, D1: 1 }, 4, () => 0.5);
  assert.equal(chosen[3].author, 'E');
});

test('recently read work is less likely when alternatives are equal', () => {
  const entries = [
    { id: 'rated', author: 'A', title: 'Work', tags: ['x'] },
    { id: 'same', author: 'A', title: 'Work', tags: ['x'] },
    { id: 'other', author: 'A', title: 'Other', tags: ['x'] },
  ];
  assert.equal(selectPoems(entries, { rated: 4 }, 1, () => 0.5, ['rated'])[0].id, 'other');
  assert.deepEqual(selectPoems(entries, { rated: 4 }, 2, () => 0.5).map(poem => poem.id), ['same', 'other']);
});

test('selection does not favour prolific authors before any ratings', () => {
  const entries = Array.from({ length: 20 }, (_, index) => ({ id: `a${index}`, author: 'A', tags: [] }));
  entries.push({ id: 'b1', author: 'B', tags: [] });
  assert.equal(selectPoems(entries, {}, 1, () => 0.5)[0].author, 'B');
});

test('hidden literary style contributes to relevance', () => {
  const entries = [
    { id: 'rated', author: 'X', tags: [], style: 'Акмеизм' },
    { id: 'same-style', author: 'A', tags: [], style: 'Акмеизм' },
    { id: 'other-style', author: 'B', tags: [], style: 'Символизм' },
  ];
  assert.equal(selectPoems(entries, { rated: 5 }, 1, () => 0.5)[0].id, 'same-style');
});

test('author ranking uses confidence and explains shared themes', () => {
  const entries = [
    { id: 'a1', author: 'A', tags: ['любовь'], style: 'Акмеизм' },
    { id: 'a2', author: 'A', tags: ['любовь'], style: 'Акмеизм' },
    { id: 'b1', author: 'B', tags: ['природа'], style: 'Символизм' },
  ];
  const ranked = rankAuthors(entries, { a1: 5, a2: 5, b1: 5 });
  assert.equal(ranked[0].author, 'A');
  assert.deepEqual(ranked[0].tags, ['любовь']);
  assert.equal(ranked[0].average, 5);
});

test('swipes are horizontal, deliberate and directional', () => {
  assert.equal(swipeDirection({ x: 200, y: 20 }, { x: 100, y: 25 }), 'forward');
  assert.equal(swipeDirection({ x: 100, y: 20 }, { x: 200, y: 25 }), 'backward');
  assert.equal(swipeDirection({ x: 200, y: 20 }, { x: 100, y: 150 }), null);
  assert.equal(swipeDirection({ x: 200, y: 20 }, { x: 180, y: 25 }), null);
  assert.equal(swipeDirection(null, { x: 0, y: 0 }), null);
});

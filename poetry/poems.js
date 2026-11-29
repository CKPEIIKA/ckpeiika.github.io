import { morePoems } from './more-poems.js';
import { classicPoems } from './classic-poems.js';
import { additionalPoems } from './additional-poems.js';
import { expandedPoems } from './expanded-poems.js';
import { importantPoems } from './important-poems.js';
import { archivePoems } from './archive-poems.js';
import { contemporaryPoems } from './contemporary-poems.js';
import { smallCollectionPoems } from './small-collections.js';
import { requestedPoems } from './requested-poems.js';
import { coveragePoems } from './coverage-poems.js';
import { coverageMorePoems } from './coverage-more-poems.js';
import { tagAdditions } from './tag-additions.js';
import { authorStyles } from './authors.js';

// Четверостишия из более длинных произведений; источник ведёт к полному тексту.
const flower = 'https://ru.wikisource.org/wiki/Цветок_(Пушкин)';
const leaf = 'https://ru.wikisource.org/wiki/Листок_(Лермонтов)';
const storm = 'https://ru.wikisource.org/wiki/Весенняя_гроза_(Тютчев)/ПСС_2002_(СО)';
const birch = 'https://ru.wikisource.org/wiki/Учись_у_них_—_у_дуба,_у_берёзы_(Фет)';
const collection = [
  { id: 'pushkin-flower-1', author: 'Александр Пушкин', title: 'Цветок', source: flower, tags: ['память', 'мечта'], text: 'Цветок засохший, безуханный,\nЗабытый в книге вижу я;\nИ вот уже мечтою странной\nДуша наполнилась моя:' },
  { id: 'pushkin-flower-2', author: 'Александр Пушкин', title: 'Цветок', source: flower, tags: ['память', 'любовь'], text: 'На память нежного ль свиданья,\nИли разлуки роковой,\nИль одинокого гулянья\nВ тиши полей, в тени лесной?' },
  { id: 'pushkin-flower-3', author: 'Александр Пушкин', title: 'Цветок', source: flower, tags: ['время', 'память'], text: 'И жив ли тот, и та жива ли?\nИ нынче где их уголок?\nИли уже они увяли,\nКак сей неведомый цветок?' },
  { id: 'lermontov-leaf-1', author: 'Михаил Лермонтов', title: 'Листок', source: leaf, tags: ['природа', 'странствие'], text: 'Дубовый листок оторвался от ветки родимой\nИ в степь укатился, жестокою бурей гонимый;\nЗасох и увял он от холода, зноя и горя\nИ вот наконец докатился до Чёрного моря.' },
  { id: 'lermontov-leaf-2', author: 'Михаил Лермонтов', title: 'Листок', source: leaf, tags: ['природа', 'мечта'], text: 'У Чёрного моря чинара стоит молодая,\nС ней шепчется ветер, зелёные ветви лаская,\nНа ветвях зелёных качаются райские птицы;\nПоют они песни про славу морской царь-девицы.' },
  { id: 'lermontov-leaf-3', author: 'Михаил Лермонтов', title: 'Листок', source: leaf, tags: ['странствие', 'одиночество'], text: 'Один и без цели по свету ношуся давно я,\nЗасох я без тени, увял я без сна и покоя.\nПрими же пришельца меж листьев своих изумрудных,\nНемало я знаю рассказов мудреных и чудных».' },
  { id: 'tyutchev-storm-1', author: 'Фёдор Тютчев', title: 'Весенняя гроза', source: storm, tags: ['природа', 'радость'], text: 'Люблю грозу в начале мая,\nКогда весенний, первый гром,\nКак бы резвяся и играя,\nГрохочет в небе голубом.' },
  { id: 'tyutchev-storm-2', author: 'Фёдор Тютчев', title: 'Весенняя гроза', source: storm, tags: ['природа', 'радость'], text: 'Гремят раскаты молодые!\nВот дождик брызнул, пыль летит…\nПовисли перлы дождевые,\nИ солнце нити золотит…' },
  { id: 'tyutchev-storm-3', author: 'Фёдор Тютчев', title: 'Весенняя гроза', source: storm, tags: ['природа', 'мечта'], text: 'Ты скажешь: ветреная Геба,\nКормя Зевесова орла,\nГромокипящий кубок с неба,\nСмеясь, на землю пролила!' },
  { id: 'fet-birch-1', author: 'Афанасий Фет', title: '«Учись у них — у дуба, у берёзы…»', source: birch, tags: ['природа', 'тоска'], text: 'Учись у них — у дуба, у березы.\nКругом зима. Жестокая пора!\nНапрасные на них застыли слёзы,\nИ треснула, сжимаяся, кора.' },
  { id: 'fet-birch-2', author: 'Афанасий Фет', title: '«Учись у них — у дуба, у берёзы…»', source: birch, tags: ['природа', 'тоска'], text: 'Всё злей метель и с каждою минутой\nСердито рвет последние листы,\nИ за сердце хватает холод лютый;\nОни стоят, молчат; молчи и ты!' },
  { id: 'fet-birch-3', author: 'Афанасий Фет', title: '«Учись у них — у дуба, у берёзы…»', source: birch, tags: ['надежда', 'время'], text: 'Но верь весне. Ее промчится гений,\nОпять теплом и жизнию дыша.\nДля ясных дней, для новых откровений\nПереболит скорбящая душа.' },
  ...morePoems,
  ...classicPoems,
  ...additionalPoems,
  ...expandedPoems,
  ...importantPoems,
  ...archivePoems,
  ...contemporaryPoems,
  ...smallCollectionPoems,
  ...requestedPoems,
  ...coveragePoems,
  ...coverageMorePoems,
];

// Новые отрывки наследуют проверенную характеристику уже представленного автора.
const knownStyles = new Map(collection.filter(poem => poem.style).map(poem => [poem.author, poem.style]));
// Эти канонические тексты заменены в читательской выдаче менее известными
// произведениями тех же авторов, уже представленными выше в коллекции.
const tooFamiliar = new Set([
  'archive-f001', 'archive-f004', 'archive-f005', 'archive-f006',
  'archive-f008', 'archive-f009', 'archive-f011', 'archive-f012',
  'archive-f013', 'archive-f015', 'archive-f020', 'archive-f024',
  'archive-f026', 'archive-f030', 'archive-f034', 'archive-f056',
  'archive-f061', 'archive-f064',
]);
const seen = new Set();
export const poems = collection.filter(poem => {
  if (tooFamiliar.has(poem.id)) return false;
  const key = `${poem.author}|${poem.text}`.toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]+/gu, '');
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}).map(poem => ({
  ...poem,
  // В архиве эта строфа ошибочно названа «Цыганская венгерка».
  ...(poem.id === 'archive-f080' ? {
    title: '«О, говори хоть ты со мной…»',
    source: 'https://m.rupoem.ru/poets/grigorev/o-govori-xot',
  } : {}),
  tags: [...new Set([...poem.tags, ...(tagAdditions[poem.id] ?? [])])],
  style: poem.style ?? authorStyles[poem.author] ?? knownStyles.get(poem.author),
}));

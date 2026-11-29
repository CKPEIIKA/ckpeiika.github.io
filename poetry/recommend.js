export function cleanRatings(value, poems) {
  if (!value || value.version !== 1 || !value.ratings || typeof value.ratings !== 'object' || Array.isArray(value.ratings)) return {};
  const result = {};
  for (const { id } of poems) {
    const rating = value.ratings[id];
    if (Number.isInteger(rating) && rating >= 0 && rating <= 5) result[id] = rating;
  }
  return result;
}

function validRatings(poems, ratings) {
  return poems.filter(poem => Number.isInteger(ratings[poem.id]) && ratings[poem.id] >= 0 && ratings[poem.id] <= 5);
}

const collections = ['Собрание_стихотворений', 'Избранные_стихотворения', 'Стихотворения._Книга_первая', 'Стихотворения_1823-1836', 'Стихотворения_(1912-1917)', 'Камень_(Мандельштам', 'vvedenskiy-ss02-01'];

// Collection pages contain many poems; only an individual page or a shared title
// is evidence that two excerpts belong to the same work.
function sameWork(a, b) {
  if (a.author !== b.author) return false;
  if (a.title && a.title === b.title) return true;
  return Boolean(a.source && a.source === b.source && !collections.some(name => a.source.includes(name)));
}

function overlap(left, right) {
  let common = 0;
  for (const tag of left) if (right.has(tag)) common++;
  const union = left.size + right.size - common;
  return union ? common / union : 0;
}

// These features remain behind the interface: the reader sees clear language,
// while selection can distinguish periods and poetics within one author's work.
function traditions(poem) {
  const style = (poem.style ?? '').toLowerCase();
  return ['символизм', 'акмеизм', 'футуризм', 'обэриу', 'имажинизм', 'романтизм', 'классицизм', 'реализм', 'модернизм', 'авангард', 'шестидесятники', 'чистое искусство', 'новокрестьянская', 'авторская песня']
    .filter(tradition => style.includes(tradition));
}

function period(poem) {
  const style = (poem.style ?? '').toLowerCase();
  if (style.includes('xviii')) return 'xviii';
  if (/советск|шестидесят|послевоен|авторская песня|неофутур/.test(style)) return 'soviet';
  if (/серебрян|символ|акме|футур|обэри|имажин|авангард|зарубеж|эмигр|модерн|постсимвол|новокрестьян/.test(style)) return 'modern';
  if (/xix|золотой|романт|чистое искусство|гражданская|предсимвол/.test(style)) return 'xix';
  return 'other';
}

const moodTags = {
  light: ['радость', 'надежда', 'любовь', 'весна', 'возрождение', 'гармония', 'счастье', 'нежность', 'восторг'],
  reflective: ['раздумье', 'философия', 'бытие', 'время', 'память', 'метафизика', 'самосознание', 'бесконечность'],
  melancholy: ['тоска', 'одиночество', 'смерть', 'осень', 'печаль', 'разлука', 'забвение', 'утрата', 'ночь'],
  intense: ['война', 'буря', 'гроза', 'драматизм', 'вызов', 'эпатаж', 'власть', 'страх', 'борьба'],
  playful: ['абсурд', 'гротеск', 'сатира', 'юмор', 'пародия', 'игра', 'смех'],
};

function moods(tags) {
  return Object.entries(moodTags).filter(([, words]) => words.some(word => tags.has(word))).map(([mood]) => mood);
}

function shared(left, right) {
  return left.some(value => right.includes(value));
}

// Anthology metadata is static between page turns. Ratings remain per call.
const features = new WeakMap();
function traits(poem) {
  let info = features.get(poem);
  if (!info) {
    const tags = new Set(poem.tags ?? []);
    const movements = traditions(poem);
    info = { tags, traditions: movements, styleKey: movements.join('\0'), period: period(poem), moods: moods(tags) };
    features.set(poem, info);
  }
  return info;
}

function addRating(stats, key, delta) {
  const entry = stats.get(key);
  if (entry) {
    entry.total += delta;
    entry.count++;
  } else stats.set(key, { total: delta, count: 1 });
}

function preference(stats, key, prior) {
  const entry = stats.get(key);
  return entry ? entry.total / (entry.count + prior) : 0;
}

function tasteProfile(rated, ratings) {
  const authors = new Map(), tags = new Map(), periods = new Map(), moods = new Map();
  const styles = new Map(), styleTraits = new Map();
  for (const poem of rated) {
    const info = traits(poem);
    const delta = ratings[poem.id] - 3;
    addRating(authors, poem.author, delta);
    for (const tag of info.tags) addRating(tags, tag, delta);
    addRating(periods, info.period, delta);
    for (const mood of info.moods) addRating(moods, mood, delta);
    addRating(styles, info.styleKey, delta);
    styleTraits.set(info.styleKey, info.traditions);
  }
  const styleScores = new Map();
  function relevance(poem, info) {
    if (!styleScores.has(info.styleKey)) {
      let total = 0;
      let count = 0;
      for (const [key, entry] of styles) {
        if (!shared(info.traditions, styleTraits.get(key))) continue;
        total += entry.total;
        count += entry.count;
      }
      styleScores.set(info.styleKey, total / (count + 8));
    }
    const poemTags = poem.tags ?? [];
    const author = preference(authors, poem.author, 3);
    const themes = poemTags.reduce((sum, tag) => sum + preference(tags, tag, 5), 0) / (poemTags.length || 1);
    const era = preference(periods, info.period, 12);
    const atmosphere = info.moods.reduce((sum, mood) => sum + preference(moods, mood, 8), 0) / (info.moods.length || 1);
    return author + themes * 0.55 + styleScores.get(info.styleKey) * 0.2 + era * 0.1 + atmosphere * 0.25;
  }
  return { authors, relevance };
}

function explore(pool, authorCount, random, recent) {
  let fewest = Infinity;
  const eligible = new Map();
  for (const poem of pool) {
    const count = authorCount(poem.author);
    if (count > fewest) continue;
    if (count < fewest) {
      eligible.clear();
      fewest = count;
    }
    if (!eligible.has(poem.author)) eligible.set(poem.author, []);
    eligible.get(poem.author).push(poem);
  }
  const group = [...eligible.values()][Math.floor(random() * eligible.size)];
  const differentWork = recent.length ? group.filter(poem => !recent.some(item => sameWork(poem, item))) : group;
  const choices = differentWork.length ? differentWork : group;
  return choices[Math.floor(random() * choices.length)];
}

// With little evidence, sample authors uniformly. Use personal relevance and
// diversity for the first three slots once the reader has provided ratings.
export function selectPoems(poems, ratings, count = 4, random = Math.random, recent = []) {
  const rated = validRatings(poems, ratings);
  const ratedIds = new Set(rated.map(poem => poem.id));
  const candidates = poems.filter(poem => !ratedIds.has(poem.id));
  if (!candidates.length || count <= 0) return [];

  const recentIds = new Set(recent);
  const recentPoems = poems.filter(poem => recentIds.has(poem.id));
  const profile = rated.length ? tasteProfile(rated, ratings) : null;
  const authorCount = author => profile?.authors.get(author)?.count ?? 0;
  const scores = new Map();
  if (profile) {
    const corpusCounts = new Map();
    for (const poem of poems) corpusCounts.set(poem.author, (corpusCounts.get(poem.author) ?? 0) + 1);
    const recentAuthors = new Set(recentPoems.map(poem => poem.author));
    for (const poem of candidates) {
      const info = traits(poem);
      scores.set(poem, {
        info,
        value: profile.relevance(poem, info) - Math.log1p(authorCount(poem.author)) * 0.22
          - Math.log(corpusCounts.get(poem.author)) * 0.06,
        recentWork: recentPoems.some(item => sameWork(poem, item)),
        recentAuthor: recentAuthors.has(poem.author),
      });
    }
  }

  const selected = [];
  const selectedAuthors = new Set();
  while (candidates.length && selected.length < count) {
    const fresh = candidates.filter(poem => !selectedAuthors.has(poem.author));
    const pool = fresh.length ? fresh : candidates;
    const best = !profile || selected.length === 3
      ? explore(pool, authorCount, random, recentPoems)
      : relevantChoice(pool, selected, scores, random);
    selected.push(best);
    selectedAuthors.add(best.author);
    candidates.splice(candidates.indexOf(best), 1);
  }
  return selected;
}

function relevantChoice(pool, selected, scores, random) {
  // Give every author one random draw per slot, independent of excerpt count.
  const tickets = new Map();
  const chosen = selected.map(poem => ({ poem, info: scores.get(poem).info }));
  let best = pool[0];
  let bestScore = -Infinity;
  for (const poem of pool) {
    const { info, value, recentWork, recentAuthor } = scores.get(poem);
    let repeat = 0, styleRepeat = 0, periodRepeat = 0, moodRepeat = 0;
    let sameSelectedWork = false;
    for (const item of chosen) {
      repeat = Math.max(repeat, overlap(info.tags, item.info.tags));
      sameSelectedWork ||= sameWork(poem, item.poem);
      styleRepeat += Number(shared(info.traditions, item.info.traditions));
      periodRepeat += Number(info.period === item.info.period);
      moodRepeat += Number(shared(info.moods, item.info.moods));
    }
    if (!tickets.has(poem.author)) tickets.set(poem.author, random());
    const score = value - 2 * Number(sameSelectedWork) - 0.5 * Number(recentWork) - 0.2 * Number(recentAuthor)
      - 0.2 * repeat - 0.12 * styleRepeat - 0.05 * periodRepeat - 0.08 * moodRepeat
      + tickets.get(poem.author) * 0.2;
    if (score > bestScore) { best = poem; bestScore = score; }
  }
  return best;
}

// Bayesian shrinkage avoids putting a poet with one lucky five above a poet who
// has earned the same response over several independent fragments.
export function rankAuthors(poems, ratings) {
  const authorGroups = new Map();
  for (const poem of validRatings(poems, ratings)) {
    if (!authorGroups.has(poem.author)) authorGroups.set(poem.author, []);
    authorGroups.get(poem.author).push(poem);
  }
  const ratingOrder = new Map(Object.keys(ratings).map((id, index) => [id, index]));
  return [...authorGroups].map(([author, items]) => {
    items.sort((a, b) => ratingOrder.get(a.id) - ratingOrder.get(b.id));
    const total = items.reduce((sum, poem) => sum + ratings[poem.id], 0);
    const tagWeights = new Map();
    const styleWeights = new Map();
    for (const poem of items) {
      for (const tag of poem.tags ?? []) tagWeights.set(tag, (tagWeights.get(tag) ?? 0) + ratings[poem.id] - 3);
      styleWeights.set(poem.style, (styleWeights.get(poem.style) ?? 0) + ratings[poem.id]);
    }
    const tags = [...tagWeights].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([tag]) => tag);
    const style = [...styleWeights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    return { author, items, average: total / items.length, score: (total + 9) / (items.length + 3), tags, style, history: items.map(poem => ratings[poem.id]) };
  }).sort((a, b) => b.score - a.score || b.average - a.average || a.author.localeCompare(b.author, 'ru'));
}

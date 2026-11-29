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

// Collection pages contain many poems; only an individual page or a shared title
// is evidence that two excerpts belong to the same work.
function sameWork(a, b) {
  if (a.author !== b.author) return false;
  if (a.title && a.title === b.title) return true;
  const collections = ['Собрание_стихотворений', 'Избранные_стихотворения', 'Стихотворения._Книга_первая', 'Стихотворения_1823-1836', 'Стихотворения_(1912-1917)', 'Камень_(Мандельштам', 'vvedenskiy-ss02-01'];
  return Boolean(a.source && a.source === b.source && !collections.some(name => a.source.includes(name)));
}

function overlap(a, b) {
  const left = new Set(a.tags ?? []);
  const right = new Set(b.tags ?? []);
  const union = new Set([...left, ...right]);
  if (!union.size) return 0;
  return [...left].filter(tag => right.has(tag)).length / union.size;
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

function moods(poem) {
  const tags = new Set(poem.tags ?? []);
  return Object.entries(moodTags).filter(([, words]) => words.some(word => tags.has(word))).map(([mood]) => mood);
}

function shared(left, right) {
  return left.some(value => right.includes(value));
}

// A content-based score with shrinkage, per-author fair exposure, an exploration
// slot, and diversity penalties for work, style, period, mood and recent pages.
export function selectPoems(poems, ratings, count = 4, random = Math.random, recent = []) {
  const rated = validRatings(poems, ratings);
  const ratedIds = new Set(rated.map(poem => poem.id));
  const candidates = poems.filter(poem => !ratedIds.has(poem.id));
  const selected = [];
  const recentPoems = poems.filter(poem => recent.includes(poem.id));
  const ratedCounts = new Map();
  const corpusCounts = new Map();
  for (const poem of poems) corpusCounts.set(poem.author, (corpusCounts.get(poem.author) ?? 0) + 1);
  for (const poem of rated) ratedCounts.set(poem.author, (ratedCounts.get(poem.author) ?? 0) + 1);
  const authorCount = author => ratedCounts.get(author) ?? 0;
  const corpusAuthorCount = author => corpusCounts.get(author);
  const features = new Map();
  function traits(poem) {
    if (!features.has(poem)) features.set(poem, {
      traditions: traditions(poem), period: period(poem), moods: moods(poem),
    });
    return features.get(poem);
  }
  const preferences = {
    author: new Map(), tag: new Map(), style: new Map(), period: new Map(), mood: new Map(),
  };
  function preference(matches, prior) {
    const related = rated.filter(matches);
    return related.reduce((sum, poem) => sum + ratings[poem.id] - 3, 0) / (related.length + prior);
  }
  function cachedPreference(cache, key, matches, prior) {
    if (!cache.has(key)) cache.set(key, preference(matches, prior));
    return cache.get(key);
  }
  const relevanceCache = new Map();
  function relevance(poem) {
    if (relevanceCache.has(poem)) return relevanceCache.get(poem);
    const { traditions: poemTraditions, period: poemPeriod, moods: poemMoods } = traits(poem);
    const author = cachedPreference(preferences.author, poem.author, item => item.author === poem.author, 3);
    const tags = poem.tags ?? [];
    const themes = tags.reduce((sum, tag) => sum + cachedPreference(preferences.tag, tag, item => (item.tags ?? []).includes(tag), 5), 0) / (tags.length || 1);
    const style = cachedPreference(preferences.style, poemTraditions.join('\0'), item => shared(poemTraditions, traits(item).traditions), 8);
    const era = cachedPreference(preferences.period, poemPeriod, item => traits(item).period === poemPeriod, 12);
    const atmosphere = poemMoods.reduce((sum, mood) => sum + cachedPreference(preferences.mood, mood, item => traits(item).moods.includes(mood), 8), 0) / (poemMoods.length || 1);
    const score = author + themes * 0.55 + style * 0.2 + era * 0.1 + atmosphere * 0.25;
    relevanceCache.set(poem, score);
    return score;
  }
  while (candidates.length && selected.length < count) {
    const exploring = selected.length === 3 && rated.length > 0;
    const fresh = candidates.filter(poem => !selected.some(item => item.author === poem.author));
    let pool = fresh.length ? fresh : candidates;
    if (exploring) {
      const fewest = Math.min(...pool.map(poem => authorCount(poem.author)));
      pool = pool.filter(poem => authorCount(poem.author) === fewest);
    }
    // One random ticket per author prevents prolific poets from dominating simply
    // because they have more fragments in the anthology.
    const tickets = new Map();
    const jitter = author => {
      if (!tickets.has(author)) tickets.set(author, random());
      return tickets.get(author);
    };
    let best = pool[0];
    let bestScore = -Infinity;
    for (const poem of pool) {
      const repeat = selected.reduce((max, item) => Math.max(max, overlap(poem, item)), 0);
      const sameSelectedWork = selected.some(item => sameWork(poem, item));
      const sameRecentWork = recentPoems.some(item => sameWork(poem, item));
      const sameRecentAuthor = recentPoems.some(item => item.author === poem.author);
      const poemTraits = traits(poem);
      const styleRepeat = selected.filter(item => shared(poemTraits.traditions, traits(item).traditions)).length;
      const periodRepeat = selected.filter(item => traits(item).period === poemTraits.period).length;
      const moodRepeat = selected.filter(item => shared(poemTraits.moods, traits(item).moods)).length;
      const fairExposure = Math.log1p(authorCount(poem.author)) * 0.22;
      const corpusSize = Math.log(corpusAuthorCount(poem.author)) * 0.06;
      const score = (exploring ? 0 : relevance(poem)) - fairExposure - corpusSize
        - 2 * Number(sameSelectedWork) - 0.5 * Number(sameRecentWork) - 0.2 * Number(sameRecentAuthor)
        - 0.2 * repeat - 0.12 * styleRepeat - 0.05 * periodRepeat - 0.08 * moodRepeat
        + jitter(poem.author) * 0.2;
      if (score > bestScore) { best = poem; bestScore = score; }
    }
    selected.push(best);
    candidates.splice(candidates.indexOf(best), 1);
  }
  return selected;
}

// Bayesian shrinkage avoids putting a poet with one lucky five above a poet who
// has earned the same response over several independent fragments.
export function rankAuthors(poems, ratings) {
  const rated = validRatings(poems, ratings);
  const ratingOrder = new Map(Object.keys(ratings).map((id, index) => [id, index]));
  return [...new Set(rated.map(poem => poem.author))].map(author => {
    const items = rated.filter(poem => poem.author === author).sort((a, b) => ratingOrder.get(a.id) - ratingOrder.get(b.id));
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

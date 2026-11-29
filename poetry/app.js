import { poems } from './poems.js';
import { cleanRatings, selectPoems, rankAuthors } from './recommend.js';
import { swipeDirection } from './gestures.js';

const key = 'four-lines-ratings-v1';
const list = document.querySelector('#poems');
const results = document.querySelector('#results');
const status = document.querySelector('#status');
const coverStatus = document.querySelector('#cover-status');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const nextHelp = document.querySelector('#next-help');
const reset = document.querySelector('#reset');
const coverReset = document.querySelector('#cover-reset');
const setup = document.querySelector('#setup');
const count = document.querySelector('#count');
const cover = document.querySelector('#cover');
const reading = document.querySelector('#reading');
const pageNumber = document.querySelector('#page-number');
const ratingProgress = document.querySelector('#rating-progress');
const readingProgressFill = document.querySelector('#reading-progress-fill');
const pageLeaf = document.querySelector('#page-leaf');
count.max = String(poems.length);
let storageAvailable = true;
let ratings = {};
try {
  ratings = cleanRatings(JSON.parse(localStorage.getItem(key)), poems);
} catch (error) {
  storageAvailable = false;
  console.error('Не удалось прочитать оценки:', error);
}
let pages = [];
let page = 0;
let remaining = 0;
let sessionSize = 0;
let sessionAuthor = null;
let cycleStart = 0;
let active = null;
const revealed = new Set();

function currentBatch() { return pages[page] ?? []; }
function selectionPool() { return sessionAuthor ? poems.filter(poem => poem.author === sessionAuthor) : poems; }
function availablePoems() { return selectionPool().filter(poem => ratings[poem.id] === undefined).length; }
function updateStatus() {
  const batch = currentBatch();
  const onResults = page === pages.length;
  previous.disabled = page === 0;
  next.disabled = onResults ? availablePoems() === 0 : batch.some(poem => ratings[poem.id] === undefined);
  next.classList.toggle('is-continue', onResults);
  next.querySelector('.turn-label').textContent = onResults ? 'Продолжить чтение' : 'Далее';
  next.setAttribute('aria-label', onResults ? 'Продолжить чтение' : remaining === 0 && page === pages.length - 1 ? 'Посмотреть результаты' : 'Следующая страница');
  pageNumber.textContent = onResults ? 'Итоги' : `${page + 1} / ${pages.length + Math.ceil(remaining / 4)}`;
  const cycleRead = pages.slice(cycleStart).flat().filter(poem => ratings[poem.id] !== undefined).length;
  ratingProgress.textContent = `${cycleRead} / ${sessionSize}`;
  readingProgressFill.style.width = `${sessionSize ? cycleRead / sessionSize * 100 : 0}%`;
  const nextExplanation = next.disabled && !onResults ? 'Сначала оцените все стихи на этой странице' : '';
  nextHelp.title = nextExplanation;
  nextHelp.dataset.tooltip = nextExplanation;
  status.textContent = !storageAvailable ? 'Не удалось сохранить оценки в браузере.' : '';
  for (const card of list.children) card.classList.toggle('active', card.dataset.id === active);
}
function rate(id, value) {
  ratings[id] = value;
  try { localStorage.setItem(key, JSON.stringify({ version: 1, ratings })); }
  catch (error) { storageAvailable = false; console.error('Не удалось сохранить оценки:', error); }
  const batch = currentBatch();
  const index = batch.findIndex(poem => poem.id === id);
  const ordered = [...batch.slice(index + 1), ...batch.slice(0, index)];
  active = ordered.find(poem => ratings[poem.id] === undefined)?.id ?? id;
  updateStatus();
}
function showResults() {
  const rated = pages.slice(cycleStart).flat().filter(poem => ratings[poem.id] !== undefined);
  const favourite = rated.reduce((best, poem) => ratings[poem.id] > ratings[best.id] ? poem : best);
  const opening = document.createElement('div');
  opening.className = 'results-opening';
  const heading = document.createElement('h2');
  heading.textContent = 'На память';
  const quote = document.createElement('blockquote');
  quote.textContent = favourite.text;
  const attribution = document.createElement('p');
  attribution.className = 'results-attribution';
  attribution.textContent = `${favourite.author} · ${ratings[favourite.id]} / 5`;
  const sourceLink = document.createElement('a');
  sourceLink.className = 'results-return';
  sourceLink.href = favourite.source;
  sourceLink.target = '_blank';
  sourceLink.rel = 'noopener noreferrer';
  sourceLink.textContent = 'Полное стихотворение ↗';
  opening.append(heading, quote, attribution, sourceLink);
  const summary = document.createElement('div');
  summary.className = 'results-summary';
  const summaryHeading = document.createElement('h3');
  summaryHeading.textContent = 'Вам близки';
  const intro = document.createElement('p');
  intro.className = 'results-intro';
  const ranked = rankAuthors(poems, ratings);
  const reasons = ranked[0].tags.length ? ranked[0].tags.join(' · ') : 'по вашим оценкам';
  intro.textContent = `${reasons} · прочитано в этом цикле: ${rated.length}`;
  const totalAuthors = new Set(poems.map(poem => poem.author)).size;
  const coverage = document.createElement('div');
  coverage.className = 'coverage';
  const coverageLabel = document.createElement('span');
  coverageLabel.textContent = `Охват поэтов: ${ranked.length} / ${totalAuthors}`;
  const coverageTrack = document.createElement('div');
  coverageTrack.className = 'coverage-track';
  coverageTrack.setAttribute('role', 'progressbar');
  coverageTrack.setAttribute('aria-label', 'Охват поэтов');
  coverageTrack.setAttribute('aria-valuemin', '0');
  coverageTrack.setAttribute('aria-valuemax', String(totalAuthors));
  coverageTrack.setAttribute('aria-valuenow', String(ranked.length));
  const coverageFill = document.createElement('span');
  coverageFill.style.width = `${ranked.length / totalAuthors * 100}%`;
  coverageTrack.append(coverageFill);
  coverage.append(coverageLabel, coverageTrack);
  const table = document.createElement('div');
  table.className = 'result-list';
  function resultRow(recommendation, index) {
    const { author, average, tags, style, history } = recommendation;
    const row = document.createElement('div');
    row.className = 'result-row';
    const info = document.createElement('div');
    info.className = 'poet-info';
    const name = document.createElement('span');
    name.className = 'poet-name';
    name.textContent = author;
    const meta = document.createElement('span');
    meta.className = 'poet-meta';
    meta.textContent = `${style.split(';')[0]} · ${tags.join(' · ')}`;
    const historyNode = document.createElement('span');
    historyNode.className = 'rating-history';
    historyNode.setAttribute('aria-label', `История оценок: ${history.join(', ')}`);
    if (history.length > 5) {
      const ellipsis = document.createElement('span');
      ellipsis.textContent = '…';
      historyNode.append(ellipsis);
    }
    for (const value of history.slice(-5)) {
      const mark = document.createElement('span');
      mark.className = `history-mark rating-${value}`;
      mark.textContent = String(value);
      historyNode.append(mark);
    }
    meta.append(historyNode);
    info.append(name, meta);
    if (index < 3 && poems.some(poem => poem.author === author && ratings[poem.id] === undefined)) {
      const readAuthor = document.createElement('button');
      readAuthor.type = 'button';
      readAuthor.className = 'read-author';
      readAuthor.textContent = 'Читать поэта →';
      readAuthor.addEventListener('click', () => startAuthorSession(author));
      info.append(readAuthor);
    }
    const score = document.createElement('span');
    score.className = 'poet-score';
    score.setAttribute('aria-label', `Средняя оценка: ${average.toFixed(1)} из 5`);
    const stars = document.createElement('span');
    stars.className = 'stars';
    stars.setAttribute('aria-hidden', 'true');
    stars.style.setProperty('--score', `${average * 20}%`);
    const emptyStars = document.createElement('span');
    emptyStars.textContent = '★★★★★';
    const filledStars = document.createElement('span');
    filledStars.className = 'stars-filled';
    filledStars.textContent = '★★★★★';
    stars.append(emptyStars, filledStars);
    const number = document.createElement('span');
    number.className = 'score-number';
    number.textContent = average.toFixed(1);
    score.append(stars, number);
    row.append(info, score);
    return row;
  }
  table.append(...ranked.slice(0, 5).map(resultRow));
  summary.append(summaryHeading, intro, coverage, table);
  if (ranked.length > 5) {
    let additionalRows;
    const showAll = document.createElement('button');
    showAll.type = 'button';
    showAll.className = 'show-all-authors';
    showAll.textContent = `Показать всех (${ranked.length})`;
    showAll.setAttribute('aria-expanded', 'false');
    showAll.addEventListener('click', () => {
      const expanded = showAll.getAttribute('aria-expanded') !== 'true';
      showAll.setAttribute('aria-expanded', String(expanded));
      showAll.textContent = expanded ? 'Показать пять основных' : `Показать всех (${ranked.length})`;
      if (!additionalRows) {
        additionalRows = ranked.slice(5).map((recommendation, index) => resultRow(recommendation, index + 5));
        table.append(...additionalRows);
      }
      for (const row of additionalRows) row.hidden = !expanded;
    });
    summary.append(showAll);
  }
  if (availablePoems() === 0) {
    const end = document.createElement('p');
    end.className = 'results-intro';
    end.textContent = 'Вы прочитали все четверостишия в этом сборнике.';
    summary.append(end);
  }
  results.replaceChildren(opening, summary);
}
function startAuthorSession(author) {
  sessionAuthor = author;
  const available = selectionPool().filter(poem => ratings[poem.id] === undefined).length;
  remaining = Math.min(sessionSize, available);
  sessionSize = remaining;
  const batch = selectPoems(selectionPool(), ratings, Math.min(4, remaining), Math.random);
  remaining -= batch.length;
  pages = [batch];
  page = 0;
  cycleStart = 0;
  showPage();
  scrollToPage();
  animatePage('forward');
}
function showPage() {
  const batch = currentBatch();
  const onResults = page === pages.length;
  reading.classList.toggle('showing-results', onResults);
  list.hidden = onResults; results.hidden = !onResults;
  if (onResults) { active = null; showResults(); updateStatus(); return; }
  active = batch.find(poem => ratings[poem.id] === undefined)?.id ?? batch[0]?.id;
  const fragment = document.createDocumentFragment();
  for (const [index, poem] of batch.entries()) {
    const article = document.createElement('article');
    article.className = 'card'; article.dataset.id = poem.id;
    article.dataset.number = String(index + 1).padStart(2, '0');
    article.addEventListener('click', () => { active = poem.id; updateStatus(); });
    article.addEventListener('focusin', () => { active = poem.id; updateStatus(); });
    const verse = document.createElement('p'); verse.className = 'verse'; verse.textContent = poem.text;
    const credit = document.createElement('div'); credit.className = 'credit';
    function showCredit() {
      const author = document.createElement('strong'); author.textContent = poem.author;
      const link = document.createElement('a'); link.href = poem.source; link.textContent = poem.title + ' ↗';
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      const meta = document.createElement('span');
      meta.className = 'poem-meta';
      const style = document.createElement('span');
      style.className = 'meta-chip meta-style';
      style.textContent = poem.style.split(';')[0];
      meta.append(style);
      for (const tag of poem.tags) {
        const chip = document.createElement('span');
        chip.className = 'meta-chip';
        chip.textContent = tag;
        meta.append(chip);
      }
      credit.replaceChildren(author, document.createElement('br'), link, meta);
    }
    if (revealed.has(poem.id)) showCredit();
    else {
      const reveal = document.createElement('button'); reveal.type = 'button'; reveal.className = 'reveal'; reveal.textContent = 'Показать автора и название';
      reveal.addEventListener('click', () => { revealed.add(poem.id); showCredit(); });
      credit.append(reveal);
    }
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend'); legend.className = 'visually-hidden'; legend.textContent = 'Ваша оценка'; fieldset.append(legend);
    for (let n = 0; n <= 5; n++) {
      const label = document.createElement('label');
      const input = document.createElement('input'); input.type = 'radio'; input.name = poem.id; input.value = String(n); input.checked = ratings[poem.id] === n;
      input.addEventListener('change', () => rate(poem.id, n));
      const number = document.createElement('span'); number.textContent = String(n);
      label.append(input, number); fieldset.append(label);
    }
    article.append(verse, credit, fieldset); fragment.append(article);
  }
  list.replaceChildren(fragment); updateStatus();
}
function scrollToPage() {
  reading.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
let turnAnimation;
function animatePage(direction) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  turnAnimation?.cancel();
  const forward = direction === 'forward';
  pageLeaf.className = `page-leaf ${forward ? 'leaf-forward' : 'leaf-backward'}`;
  turnAnimation = pageLeaf.animate([
    { transform: 'rotateY(0deg)', opacity: 1, boxShadow: '0 0 0 #51463300' },
    { transform: `rotateY(${forward ? -165 : 165}deg)`, opacity: 0.25, boxShadow: `${forward ? -18 : 18}px 0 24px #51463338` },
  ], { duration: 220, easing: 'cubic-bezier(.35, 0, .2, 1)', fill: 'forwards' });
  turnAnimation.onfinish = () => {
    pageLeaf.className = 'page-leaf';
    turnAnimation.cancel();
    turnAnimation = null;
  };
}
function turnBackward() {
  if (page === 0) return;
  page--;
  showPage();
  scrollToPage();
  animatePage('backward');
}
function turnForward() {
  if (next.disabled) return;
  if (page === pages.length) {
    remaining = Math.min(sessionSize, availablePoems());
    const batch = selectPoems(selectionPool(), ratings, Math.min(4, remaining), Math.random, pages.at(-1)?.map(poem => poem.id));
    remaining -= batch.length;
    cycleStart = pages.length;
    pages.push(batch);
    page = pages.length - 1;
  } else if (page < pages.length - 1) page++;
  else if (remaining > 0) {
    const batch = selectPoems(selectionPool(), ratings, Math.min(4, remaining), Math.random, pages.at(-1)?.map(poem => poem.id));
    remaining -= batch.length; pages.push(batch); page++;
  } else page = pages.length;
  showPage();
  scrollToPage();
  animatePage('forward');
}
setup.addEventListener('submit', event => {
  event.preventDefault();
  sessionAuthor = null;
  const available = selectionPool().filter(poem => ratings[poem.id] === undefined).length;
  if (!available) { coverStatus.textContent = 'Все стихи уже оценены. Откройте сборник заново, чтобы сбросить оценки.'; coverReset.hidden = false; return; }
  remaining = Math.min(Number(count.value), available);
  sessionSize = remaining;
  sessionAuthor = null;
  const batch = selectPoems(poems, ratings, Math.min(4, remaining));
  remaining -= batch.length; pages = [batch]; page = 0; cycleStart = 0;
  cover.hidden = true; reading.hidden = false; showPage();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    reading.animate([
      { opacity: 0, transform: 'perspective(1400px) rotateY(-9deg) scale(.97)' },
      { opacity: 1, transform: 'perspective(1400px) rotateY(0) scale(1)' },
    ], { duration: 260, easing: 'cubic-bezier(.2, .7, .2, 1)' });
  }
});
document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.target.isContentEditable) return;
  if (!cover.hidden) {
    if (event.key === 'Enter' && !event.target.closest('button, a')) {
      event.preventDefault();
      setup.requestSubmit();
    }
    return;
  }
  if (reading.hidden) return;
  if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && event.target.matches('input')) return;
  if (event.key === 'Backspace') { event.preventDefault(); turnBackward(); return; }
  if (event.key === 'Enter' && !event.target.closest('button, a') && !next.disabled) { event.preventDefault(); turnForward(); return; }
  if (event.key === 'ArrowLeft' && !previous.disabled) { event.preventDefault(); turnBackward(); return; }
  if (event.key === 'ArrowRight' && !next.disabled) { event.preventDefault(); turnForward(); return; }
  if (!active || !/^[0-5]$/.test(event.key)) return;
  const card = [...list.children].find(item => item.dataset.id === active);
  const input = card?.querySelector(`input[value="${event.key}"]`);
  if (!input) return;
  event.preventDefault(); input.checked = true; rate(active, Number(event.key));
});
previous.addEventListener('click', turnBackward);
next.addEventListener('click', turnForward);
let swipeStart = null;
reading.addEventListener('pointerdown', event => {
  if (!event.isPrimary || !['touch', 'pen'].includes(event.pointerType) || event.target.closest('button, a, input, label, fieldset')) return;
  swipeStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
});
reading.addEventListener('pointerup', event => {
  if (!swipeStart || swipeStart.id !== event.pointerId) return;
  const direction = swipeDirection(swipeStart, { x: event.clientX, y: event.clientY });
  swipeStart = null;
  if (direction === 'forward') turnForward();
  if (direction === 'backward') turnBackward();
});
reading.addEventListener('pointercancel', () => { swipeStart = null; });
function resetRatings() {
  if (!confirm('Удалить все оценки и начать заново?')) return;
  ratings = {};
  try { localStorage.removeItem(key); } catch (error) { storageAvailable = false; console.error('Не удалось удалить оценки:', error); }
  pages = []; page = 0; remaining = 0; sessionSize = 0; sessionAuthor = null; cycleStart = 0; active = null; revealed.clear();
  list.replaceChildren(); cover.hidden = false; reading.hidden = true; coverStatus.textContent = ''; coverReset.hidden = true;
}
reset.addEventListener('click', resetRatings);
coverReset.addEventListener('click', resetRatings);

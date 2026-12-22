const root = document.documentElement;
root.classList.add('js');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Phone menu
const menuButton = document.querySelector('.menu-button');
const nav = document.querySelector('#nav');
const setMenu = (open) => {
  nav.classList.toggle('open', open);
  menuButton.setAttribute('aria-expanded', String(open));
};
menuButton.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
nav.addEventListener('click', () => setMenu(false));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    setMenu(false);
    menuButton.focus();
  }
});

// Full menu. Every dish is in the page, so search engines and "find in page" can
// reach all of it; the tabs show one chapter at a time.
const menu = document.querySelector('.menu');
const tabs = [...menu.querySelectorAll('[role="tab"]')];
const chapters = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
const showChapter = (index, { scroll = false } = {}) => {
  tabs.forEach((tab, i) => {
    const active = i === index;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    if (active) chapters[i].removeAttribute('hidden');
    else chapters[i].setAttribute('hidden', 'until-found');
  });
  const strip = tabs[index].parentElement;
  strip.scrollTo({ left: tabs[index].offsetLeft - strip.offsetLeft - 20, behavior: reducedMotion ? 'auto' : 'smooth' });
  if (scroll) menu.scrollIntoView({ behavior: 'instant' });
};
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => {
    showChapter(i, { scroll: menu.getBoundingClientRect().top < 0 });
    history.replaceState(null, '', `#${chapters[i].id}`);
  });
  tab.addEventListener('keydown', (event) => {
    const last = tabs.length - 1;
    const next = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[next].click();
    tabs[next].focus({ preventScroll: true });
  });
});
chapters.forEach((chapter, i) => chapter.addEventListener('beforematch', () => showChapter(i)));
// Links such as #greek or #seafood open that chapter
const openFromHash = () => {
  const index = chapters.findIndex((chapter) => `#${chapter.id}` === location.hash);
  if (index >= 0) showChapter(index, { scroll: true });
  return index >= 0;
};
if (!openFromHash()) showChapter(0);
addEventListener('hashchange', openFromHash);

// Reveals
const seen = new IntersectionObserver((entries) => {
  entries.filter((entry) => entry.isIntersecting).forEach((entry) => {
    entry.target.classList.add('in');
    seen.unobserve(entry.target);
  });
}, { rootMargin: '0px 0px -10% 0px' });
document.querySelectorAll('[data-reveal]').forEach((element) => seen.observe(element));

// The hero plates lean gently toward a mouse. Touch screens skip this.
if (!reducedMotion && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const hero = document.querySelector('.hero');
  const heroPlates = [...hero.querySelectorAll('.plate')];
  let frame = 0;
  hero.addEventListener('pointermove', ({ clientX, clientY }) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const x = clientX / innerWidth - 0.5;
      const y = clientY / innerHeight - 0.5;
      heroPlates.forEach((plate) => {
        const depth = Number(plate.dataset.depth);
        plate.style.transform = `translate(${-x * depth}px, ${-y * depth}px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg)`;
      });
    });
  });
  hero.addEventListener('pointerleave', () => heroPlates.forEach((plate) => { plate.style.transform = ''; }));
}

// Highlights today using the restaurant's time zone. These are regular hours,
// so nothing here claims the restaurant is open right now.
const today = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'America/New_York' }).format(new Date());
document.querySelector(`.days [data-day="${today}"]`)?.classList.add('is-today');
const row = document.querySelector(`.hours [data-day="${today}"]`);
if (row) {
  row.classList.add('is-today');
  const hours = row.querySelector('td').textContent;
  document.querySelector('[data-today]').textContent = `Regular ${today} hours, ${hours}${today === 'Sunday' ? ', breakfast only' : ''}`;
}

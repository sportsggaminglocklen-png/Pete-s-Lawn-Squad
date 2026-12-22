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

// Menu picker: each tab rolls its own plate onto the stage
const tabs = [...document.querySelectorAll('[role="tab"]')];
const panels = [...document.querySelectorAll('[role="tabpanel"]')];
const plates = [...document.querySelectorAll('.stage figure')];
const show = (index) => {
  tabs.forEach((tab, i) => {
    tab.setAttribute('aria-selected', String(i === index));
    tab.tabIndex = i === index ? 0 : -1;
    panels[i].hidden = i !== index;
    plates[i].classList.toggle('on', i === index);
    plates[i].classList.toggle('was', i < index);
  });
};
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => show(i));
  tab.addEventListener('keydown', (event) => {
    const last = tabs.length - 1;
    const next = { ArrowDown: i === last ? 0 : i + 1, ArrowUp: i === 0 ? last : i - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    show(next);
    tabs[next].focus();
  });
});
show(0);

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
const row = document.querySelector(`.hours [data-day="${today}"]`);
if (row) {
  row.classList.add('is-today');
  const hours = row.querySelector('td').textContent;
  document.querySelector('[data-today]').textContent = `Regular ${today} hours, ${hours}${today === 'Sunday' ? ', breakfast only' : ''}`;
}

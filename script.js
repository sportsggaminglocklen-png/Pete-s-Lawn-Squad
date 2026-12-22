document.documentElement.classList.add('js');

const button = document.querySelector('.menu-button');
const nav = document.querySelector('#nav');
const setOpen = (open) => {
  nav.classList.toggle('is-open', open);
  button.setAttribute('aria-expanded', String(open));
};
button.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')));
nav.addEventListener('click', () => setOpen(false));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && nav.classList.contains('is-open')) {
    setOpen(false);
    button.focus();
  }
});

// Marks today's row using the restaurant's own time zone. These are the regular
// hours, so nothing here claims the restaurant is open right now.
const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'America/New_York' }).format(new Date());
const row = document.querySelector(`.hours [data-day="${day}"]`);
if (row) {
  row.classList.add('is-today');
  const hours = row.querySelector('td').textContent;
  document.querySelector('[data-today]').textContent = `Regular ${day} hours, ${hours}${day === 'Sunday' ? ', breakfast only' : ''}`;
}

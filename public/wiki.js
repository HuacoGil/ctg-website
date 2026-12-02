const search = document.querySelector('#wiki-search');
const sections = [...document.querySelectorAll('.wiki-section')];
const links = [...document.querySelectorAll('#wiki-nav a')];
search.addEventListener('input', () => {
  const query = search.value.trim().toLocaleLowerCase('es');
  for (const section of sections) {
    const content = `${section.textContent} ${section.dataset.search || ''}`.toLocaleLowerCase('es');
    section.hidden = Boolean(query && !content.includes(query));
  }
});
const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) if (entry.isIntersecting) {
    for (const link of links) link.classList.toggle('active', link.hash === `#${entry.target.id}`);
  }
}, { rootMargin: '-15% 0px -70% 0px' });
sections.forEach((section) => observer.observe(section));

fetch('/api/me', { cache: 'no-store' }).then((response) => response.json()).then(({ user }) => {
  const adminLink = document.querySelector('#wiki-news-admin');
  if (adminLink && user?.role === 'admin') adminLink.hidden = false;
}).catch(() => {});

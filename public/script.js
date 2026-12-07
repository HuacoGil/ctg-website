const toggle = document.querySelector('.menu-toggle');
const nav = document.querySelector('.main-nav');
toggle.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
});
nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
  nav.classList.remove('open');
  toggle.setAttribute('aria-expanded', 'false');
}));

const accountDialog = document.querySelector('#account-dialog');
const accountNote = document.querySelector('#account-note');
const accountIntro = document.querySelector('#account-intro');
const providerList = document.querySelector('.provider-list');
const registrationFields = document.querySelector('#registration-fields');
const accountSwitch = document.querySelector('#account-switch');
const avatarEditor = document.querySelector('#avatar-editor');
let accountMode = 'register';
const accountButton = document.querySelector('#open-account');
const accountDropdown = document.querySelector('#account-dropdown');
function closeAccountMenu(){ accountDropdown.hidden = true; accountButton.setAttribute('aria-expanded','false'); }
accountButton.addEventListener('click', () => {
  if (!signedInUser) { setAccountMode('register'); accountDialog.showModal(); return; }
  accountDropdown.hidden = !accountDropdown.hidden;
  accountButton.setAttribute('aria-expanded', String(!accountDropdown.hidden));
});
document.querySelector('#open-profile').addEventListener('click', () => { closeAccountMenu(); openProfile(); });


function setAccountMode(mode) {
  accountMode = mode;
  const title = document.querySelector('#account-title');
  const switchButton = document.querySelector('#switch-login');
  if (mode === 'complete-registration') {
    title.textContent = 'Termina tu registro';
    accountIntro.textContent = 'Google listo. Elige tu nombre de Minecraft.';
    providerList.hidden = true;
    registrationFields.hidden = false;
    accountSwitch.hidden = true;
    document.querySelector('#save-minecraft').textContent = 'Crear cuenta';
    accountNote.textContent = '';
    return;
  }
  if (mode === 'account') return;
  const loggingIn = mode === 'login';
  title.textContent = loggingIn ? 'Inicia sesión' : 'Crea tu cuenta';
  accountIntro.textContent = loggingIn
    ? 'Entra con el Google vinculado a tu cuenta.'
    : 'Conecta Google y elige tu nombre de Minecraft.';
  providerList.hidden = false;
  registrationFields.hidden = true;
  accountSwitch.hidden = false;
  accountSwitch.firstChild.textContent = loggingIn ? '¿Aún no tienes cuenta? ' : '¿Ya tienes una cuenta? ';
  switchButton.textContent = loggingIn ? 'Crear cuenta' : 'Iniciar sesión';
  accountNote.textContent = '';
}

const avatarImage = document.querySelector('#avatar-image');
const avatarNote = document.querySelector('#avatar-note');
const avatarFile = document.querySelector('#avatar-file');
const chooseAvatar = document.querySelector('#choose-avatar');
const removeAvatar = document.querySelector('#remove-avatar');
document.querySelector('#close-account').addEventListener('click', () => accountDialog.close());
accountDialog.addEventListener('click', (event) => { if (event.target === accountDialog) accountDialog.close(); });
document.querySelectorAll('[data-provider]').forEach((button) => button.addEventListener('click', () => location.assign(`/auth/${button.dataset.provider.toLowerCase()}`)));
document.querySelector('#switch-login').addEventListener('click', () => {
  setAccountMode(accountMode === 'login' ? 'register' : 'login');
});

function showAvatar(data) {
  avatarImage.src = data || '';
  avatarImage.hidden = !data;
  removeAvatar.hidden = !data;
}

async function loadAvatar() {
  const response = await fetch('/api/profile/avatar');
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'No se pudo cargar la foto.');
  showAvatar(payload.avatarData);
}

let signedInUser = null;
function openProfile(){ setAccountMode('account'); accountDialog.showModal(); }
async function refreshAccount() {
  const result = await fetch('/api/me').catch(() => null);
  if (!result?.ok) {
    accountNote.textContent = 'No pudimos cargar tu cuenta. Recarga la página.';
    return;
  }
  const { user } = await result.json();
  signedInUser = user;
  if (!user) return;
  accountMode = 'account';
  accountButton.textContent = `Hola, ${user.minecraftUsername || user.name} ⌄`;
  document.querySelector('#account-title').textContent = 'Mi perfil';
  accountIntro.textContent = 'Actualiza tu nombre de Minecraft y tu foto de perfil.';
  providerList.hidden = true;
  registrationFields.hidden = false;
  document.querySelector('#save-minecraft').hidden = false;
  document.querySelector('#save-minecraft').textContent = 'Guardar perfil';
  document.querySelector('#minecraft-name').value = user.minecraftUsername || '';
  accountSwitch.hidden = true;
  providerList.hidden = true;
  avatarEditor.hidden = false;
  const status = user.minecraftVerified ? 'Minecraft verificado' : 'Minecraft aún sin verificar';
  accountNote.textContent = `${status}${user.role === 'admin' ? ' · Administrador' : ''}`;
  loadAvatar().catch((error) => { avatarNote.textContent = error.message; });
}

async function compressAvatar(file) {
  if (!file.type.startsWith('image/')) throw new Error('Elige una imagen JPG, PNG o WebP.');
  if (file.size > 12 * 1024 * 1024) throw new Error('La imagen original debe pesar menos de 12 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    for (const maxSide of [512, 448, 384, 320]) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.76, 0.68, 0.6, 0.52]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
        if (blob && blob.size <= 145 * 1024) return await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('No se pudo preparar la imagen.'));
          reader.readAsDataURL(blob);
        });
      }
    }
    throw new Error('La imagen todavía pesa mucho. Prueba con otra foto.');
  } finally { bitmap.close(); }
}

chooseAvatar.addEventListener('click', () => avatarFile.click());
avatarFile.addEventListener('change', async () => {
  const file = avatarFile.files?.[0];
  if (!file) return;
  chooseAvatar.disabled = true;
  avatarNote.textContent = 'Guardando foto…';
  try {
    const imageData = await compressAvatar(file);
    const response = await fetch('/api/profile/avatar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageData }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo guardar la foto.');
    showAvatar(imageData);
    avatarNote.textContent = 'Foto guardada.';
  } catch (error) { avatarNote.textContent = error.message; }
  finally { chooseAvatar.disabled = false; avatarFile.value = ''; }
});

removeAvatar.addEventListener('click', async () => {
  removeAvatar.disabled = true;
  try {
    const response = await fetch('/api/profile/avatar', { method: 'DELETE' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo quitar la foto.');
    showAvatar(null);
    avatarNote.textContent = 'Foto quitada.';
  } catch (error) { avatarNote.textContent = error.message; }
  finally { removeAvatar.disabled = false; }
});

const minecraftNameInput = document.querySelector('#minecraft-name');
const saveProfileButton = document.querySelector('#save-minecraft');
let usernameCheckTimer;
let usernameCheckSequence = 0;
minecraftNameInput.addEventListener('input', () => {
  if (!signedInUser || accountMode !== 'account') return;
  clearTimeout(usernameCheckTimer);
  saveProfileButton.disabled = true;
  accountNote.textContent = 'Revisando nombre…';
  const value = minecraftNameInput.value.trim();
  usernameCheckTimer = setTimeout(async () => {
    const seq = ++usernameCheckSequence;
    try {
      const response = await fetch('/api/profile/username-availability?username=' + encodeURIComponent(value), {cache:'no-store'});
      const data = await response.json();
      if (seq !== usernameCheckSequence) return;
      accountNote.textContent = data.message || 'No se pudo comprobar el nombre.';
      saveProfileButton.disabled = !response.ok || !data.valid || !data.available;
    } catch {
      if (seq === usernameCheckSequence) { accountNote.textContent='No pudimos revisar ese nombre. Inténtalo de nuevo.'; saveProfileButton.disabled=true; }
    }
  }, 350);
});
document.querySelector('#save-minecraft').addEventListener('click', async () => {
  const button = document.querySelector('#save-minecraft');
  const minecraftUsername = document.querySelector('#minecraft-name').value.trim();
  const creating = accountMode === 'complete-registration';
  button.disabled = true;
  accountNote.textContent = creating ? 'Creando cuenta…' : 'Guardando…';
  try {
    const response = await fetch(creating ? '/api/register' : '/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minecraftUsername }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo guardar el perfil.');
    signedInUser = payload.user || signedInUser;
    if (signedInUser) accountButton.textContent = `Hola, ${signedInUser.minecraftUsername || signedInUser.name} ⌄`;
    accountNote.textContent = payload.message || (creating ? 'Cuenta creada.' : 'Perfil guardado.');
    if (creating) {
      history.replaceState({}, '', location.pathname);
      await refreshAccount();
    }
  } catch (error) { accountNote.textContent = error.message; }
  finally { button.disabled = false; }
});
async function logoutAccount(){ await fetch('/auth/logout', { method: 'POST' }); location.assign('/'); }
document.querySelector('#menu-logout').addEventListener('click', logoutAccount);
const authResult = new URLSearchParams(location.search).get('auth');
if (authResult && authResult !== 'success') {
  accountDialog.showModal();
  if (authResult === 'register') {
    setAccountMode('complete-registration');
  } else {
    setAccountMode('login');
    accountNote.textContent = authResult === 'not-configured' ? 'No se pudo conectar con Google. Inténtalo de nuevo.' : 'No se pudo completar el acceso con Google. Inténtalo de nuevo.';
  }
  history.replaceState({}, '', location.pathname);
}
refreshAccount();

async function checkGoogleAvailability() {
  try {
    const response = await fetch('/api/providers', { cache: 'no-store' });
    const providers = await response.json();
    if (!response.ok || providers.google) return;
    document.querySelector('[data-provider="Google"]').disabled = true;
    if (!authResult) accountNote.textContent = 'Google no está disponible por ahora.';
  } catch { /* The site can still show the sign-in form if provider status is unavailable. */ }
}
checkGoogleAvailability();

if (new URLSearchParams(location.search).get('account') === '1') {
  accountDialog.showModal();
  history.replaceState({}, '', location.pathname);
}

const newsFeed = document.querySelector('#news-feed');
const adminNewsEditor = document.querySelector('#admin-news-editor');
const newsForm = document.querySelector('#news-form');
const newsNote = document.querySelector('#news-note');
const newsImageFile = document.querySelector('#news-image-file');
const newsImagePreview = document.querySelector('#news-image-preview');
const newsImageNote = document.querySelector('#news-image-note');
const clearNewsImageButton = document.querySelector('#clear-news-image');
const adminNewsList = document.querySelector('#admin-news-list');
const newsArt = { Aviso: 'art-war', Eventos: 'art-kingdom', Modalidades: 'art-forest', Comunidad: 'art-kingdom' };
let newsEditingId = null;
let newsEditingStatus = 'published';
let savedNewsImageData = null;
let selectedNewsImageData = null;
let removeNewsImage = false;

function newsDate(value) {
  const date = new Date(`${String(value || '').replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium' }).format(date);
}

function renderNews(item, index) {
  const article = document.createElement('article');
  article.className = `news-card${index === 0 ? ' news-feature' : ''}`;
  const art = document.createElement('div');
  art.className = `news-art ${newsArt[item.category] || 'art-war'}`;
  if (item.imageData) {
    const image = document.createElement('img');
    image.className = 'news-photo';
    image.src = item.imageData;
    image.alt = item.title;
    image.loading = 'lazy';
    image.decoding = 'async';
    art.append(image);
  }
  const tag = document.createElement('span'); tag.className = 'art-tag'; tag.textContent = item.category;
  const symbol = document.createElement('span'); symbol.className = 'art-symbol'; symbol.textContent = index === 0 ? '⚔' : '✦';
  const caption = document.createElement('span'); caption.className = 'art-caption'; caption.textContent = 'NOTICIAS CTG NETWORK';
  art.append(tag, symbol, caption);
  const content = document.createElement('div'); content.className = 'news-body';
  const meta = document.createElement('p'); meta.className = 'card-meta'; meta.textContent = `${item.category.toUpperCase()} · ${newsDate(item.publishedAt)}`;
  const title = document.createElement('h3'); title.textContent = item.title;
  const excerpt = document.createElement('p'); excerpt.textContent = item.excerpt;
  const details = document.createElement('details'); details.className = 'news-full';
  const summary = document.createElement('summary'); summary.className = 'read-link'; summary.textContent = 'Leer noticia →';
  const body = document.createElement('p'); body.className = 'news-full-body'; body.textContent = item.body;
  details.append(summary, body);
  content.append(meta, title, excerpt, details);
  article.append(art, content);
  return article;
}

async function loadNews() {
  if (!newsFeed) return;
  try {
    const response = await fetch('/api/news', { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudieron cargar las noticias.');
    if (!payload.news.length) {
      const empty = document.createElement('p'); empty.className = 'news-empty'; empty.textContent = 'Aún no hay noticias.';
      newsFeed.replaceChildren(empty);
      return;
    }
    newsFeed.replaceChildren(...payload.news.map(renderNews));
  } catch {
    const unavailable = document.createElement('p'); unavailable.className = 'news-empty'; unavailable.textContent = 'No se pudieron cargar las noticias.';
    newsFeed.replaceChildren(unavailable);
  }
}

function renderAdminNews(items) {
  if (!adminNewsList) return;
  if (!items.length) {
    const empty = document.createElement('p'); empty.className = 'news-management-empty'; empty.textContent = 'Aún no hay publicaciones.';
    adminNewsList.replaceChildren(empty);
    return;
  }
  adminNewsList.replaceChildren(...items.map((item) => {
    const row = document.createElement('article');
    row.className = 'news-management-item';
    const info = document.createElement('div');
    const title = document.createElement('strong'); title.textContent = item.title;
    const meta = document.createElement('p'); meta.textContent = `${item.category} · ${item.status === 'archived' ? 'Archivada' : 'Publicada'} · ${newsDate(item.publishedAt)}`;
    info.append(title, meta);
    const actions = document.createElement('div'); actions.className = 'news-management-actions';
    const edit = document.createElement('button'); edit.type = 'button'; edit.textContent = 'Editar';
    edit.addEventListener('click', () => editNews(item.id));
    const archive = document.createElement('button'); archive.type = 'button'; archive.textContent = item.status === 'archived' ? 'Restaurar' : 'Archivar';
    archive.addEventListener('click', () => changeNewsStatus(item, item.status === 'archived' ? 'published' : 'archived'));
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'news-delete-button'; remove.textContent = 'Eliminar';
    remove.addEventListener('click', () => deleteNews(item));
    actions.append(edit, archive, remove);
    row.append(info, actions);
    return row;
  }));
}

async function loadAdminNews() {
  if (!adminNewsList) return;
  try {
    const response = await fetch('/api/admin/news', { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo cargar la gestión de noticias.');
    renderAdminNews(payload.news || []);
  } catch (error) {
    const note = document.createElement('p'); note.className = 'news-management-empty'; note.textContent = error.message;
    adminNewsList.replaceChildren(note);
  }
}

async function prepareNewsEditor() {
  if (!adminNewsEditor) return;
  try {
    const response = await fetch('/api/me', { cache: 'no-store' });
    const { user } = await response.json();
    adminNewsEditor.hidden = user?.role !== 'admin';
    if (user?.role === 'admin') await loadAdminNews();
  } catch { adminNewsEditor.hidden = true; }
}

async function compressNewsImage(file) {
  if (!file.type.startsWith('image/')) throw new Error('Elige una imagen JPG, PNG o WebP.');
  if (file.size > 12 * 1024 * 1024) throw new Error('La imagen original debe pesar menos de 12 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    for (const maxSide of [1600, 1400, 1200, 1000]) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.78, 0.72, 0.66, 0.6, 0.54, 0.48]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
        if (blob && blob.size <= 250 * 1024) return await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('No se pudo preparar la imagen.'));
          reader.readAsDataURL(blob);
        });
      }
    }
    throw new Error('La imagen pesa demasiado. Prueba con otra foto.');
  } finally { bitmap.close(); }
}

function showNewsImage(data) {
  newsImagePreview.src = data || '';
  newsImagePreview.hidden = !data;
  clearNewsImageButton.hidden = !data;
  newsImageFile.required = !newsEditingId && !data;
}

newsImageFile?.addEventListener('change', async () => {
  const file = newsImageFile.files?.[0];
  if (!file) return;
  newsImageNote.textContent = 'Optimizando imagen…';
  newsImageFile.disabled = true;
  try {
    selectedNewsImageData = await compressNewsImage(file);
    removeNewsImage = false;
    showNewsImage(selectedNewsImageData);
    newsImageNote.textContent = 'Imagen optimizada. Se guardará con la noticia.';
  } catch (error) { newsImageNote.textContent = error.message; }
  finally { newsImageFile.disabled = false; }
});

clearNewsImageButton?.addEventListener('click', () => {
  selectedNewsImageData = null;
  savedNewsImageData = null;
  removeNewsImage = true;
  newsImageFile.value = '';
  showNewsImage(null);
  newsImageNote.textContent = 'Sube una imagen de reemplazo antes de guardar.';
});

async function editNews(id) {
  try {
    const response = await fetch(`/api/admin/news/${id}`, { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo abrir esa noticia.');
    const item = payload.news;
    newsEditingId = item.id;
    newsEditingStatus = item.status || 'published';
    savedNewsImageData = item.imageData || null;
    selectedNewsImageData = null;
    removeNewsImage = false;
    document.querySelector('#news-title').value = item.title;
    document.querySelector('#news-category').value = item.category;
    document.querySelector('#news-excerpt').value = item.excerpt;
    document.querySelector('#news-body').value = item.body;
    document.querySelector('#news-editor-title').textContent = 'Editar noticia';
    document.querySelector('#news-submit').innerHTML = 'Guardar cambios <span>→</span>';
    document.querySelector('#cancel-news-edit').hidden = false;
    newsImageFile.value = '';
    newsImageFile.required = false;
    showNewsImage(savedNewsImageData);
    newsImageNote.textContent = savedNewsImageData ? 'Puedes conservar la imagen o subir otra.' : 'Esta publicación no tiene imagen; agrega una para guardarla.';
    newsForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (error) { newsNote.textContent = error.message; }
}

function cancelNewsEdit() {
  newsEditingId = null;
  newsEditingStatus = 'published';
  savedNewsImageData = null;
  selectedNewsImageData = null;
  removeNewsImage = false;
  newsForm.reset();
  document.querySelector('#news-editor-title').textContent = 'Publicar noticia';
  document.querySelector('#news-submit').innerHTML = 'Publicar noticia <span>→</span>';
  document.querySelector('#cancel-news-edit').hidden = true;
  showNewsImage(null);
  newsImageNote.textContent = 'La imagen se optimiza automáticamente. Máximo 1600 px y 360 KB.';
  newsNote.textContent = '';
}

document.querySelector('#cancel-news-edit')?.addEventListener('click', cancelNewsEdit);

async function changeNewsStatus(item, status) {
  try {
    const response = await fetch(`/api/admin/news/${item.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo actualizar la noticia.');
    await Promise.all([loadAdminNews(), loadNews()]);
  } catch (error) { newsNote.textContent = error.message; }
}

async function deleteNews(item) {
  if (!confirm(`¿Eliminar definitivamente “${item.title}”? Esta acción no se puede deshacer.`)) return;
  try {
    const response = await fetch(`/api/admin/news/${item.id}`, { method: 'DELETE' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo eliminar la noticia.');
    if (newsEditingId === item.id) cancelNewsEdit();
    newsNote.textContent = 'Noticia eliminada.';
    await Promise.all([loadAdminNews(), loadNews()]);
  } catch (error) { newsNote.textContent = error.message; }
}

newsForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = newsForm.querySelector('button[type="submit"]');
  const imageData = selectedNewsImageData || (removeNewsImage ? null : savedNewsImageData);
  if (!imageData) {
    newsImageNote.textContent = 'Selecciona una imagen para la noticia.';
    newsImageFile.focus();
    return;
  }
  button.disabled = true;
  newsNote.textContent = newsEditingId ? 'Guardando cambios…' : 'Publicando…';
  try {
    const payloadToSave = {
      title: document.querySelector('#news-title').value,
      category: document.querySelector('#news-category').value,
      excerpt: document.querySelector('#news-excerpt').value,
      body: document.querySelector('#news-body').value,
      imageData,
      status: newsEditingStatus,
    };
    const response = await fetch(newsEditingId ? `/api/admin/news/${newsEditingId}` : '/api/admin/news', {
      method: newsEditingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadToSave),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo guardar la noticia.');
    const successMessage = newsEditingId ? 'Cambios guardados.' : 'Noticia publicada.';
    cancelNewsEdit();
    newsNote.textContent = successMessage;
    await Promise.all([loadNews(), loadAdminNews()]);
  } catch (error) { newsNote.textContent = error.message; }
  finally { button.disabled = false; }
});

loadNews();
prepareNewsEditor();


// Portada: carrusel principal y navegación de modalidades.
(() => {
  const root = document.getElementById("hero-carousel");
  if (root) {
    const slides = [...root.querySelectorAll(".hero-slide")];
    const dots = [...document.querySelectorAll(".carousel-dots button")];
    const current = document.getElementById("hero-current");
    const prev = document.getElementById("hero-prev");
    const next = document.getElementById("hero-next");
    let index = 0;
    let timer;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const show = (nextIndex) => {
      index = (nextIndex + slides.length) % slides.length;
      slides.forEach((slide, i) => {
        const active = i === index;
        slide.classList.toggle("is-active", active);
        slide.setAttribute("aria-hidden", String(!active));
        slide.inert = !active;
      });
      dots.forEach((dot, i) => dot.setAttribute("aria-current", String(i === index)));
      if (current) current.textContent = String(index + 1).padStart(2, "0");
    };
    const stop = () => window.clearInterval(timer);
    const start = () => {
      stop();
      if (!reduced) timer = window.setInterval(() => show(index + 1), 6500);
    };
    prev?.addEventListener("click", () => { show(index - 1); start(); });
    next?.addEventListener("click", () => { show(index + 1); start(); });
    dots.forEach((dot, i) => dot.addEventListener("click", () => { show(i); start(); }));
    root.addEventListener("mouseenter", stop);
    root.addEventListener("mouseleave", start);
    root.addEventListener("focusin", stop);
    root.addEventListener("focusout", start);
    document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
    show(0);
    start();
  }

  const track = document.getElementById("mode-track");
  if (track) {
    const shift = (direction) => {
      const card = track.querySelector(".world-card");
      track.scrollBy({ left: direction * (card ? card.getBoundingClientRect().width + 16 : 300), behavior: "smooth" });
    };
    document.getElementById("mode-prev")?.addEventListener("click", () => shift(-1));
    document.getElementById("mode-next")?.addEventListener("click", () => shift(1));
    track.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") { event.preventDefault(); shift(1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); shift(-1); }
    });
  }

  const copyButton = document.getElementById("copy-server-ip");
  const feedback = document.getElementById("copy-feedback");
  copyButton?.addEventListener("click", async () => {
    const address = "ctgnetwork.gms.zentexnode.com:25576";
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      const input = document.createElement("textarea");
      input.value = address;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.append(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    if (feedback) feedback.textContent = "¡Copiada!";
    window.setTimeout(() => { if (feedback) feedback.textContent = ""; }, 1800);
  });
})();

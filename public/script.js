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

function setAccountMode(mode) {
  accountMode = mode;
  const title = document.querySelector('#account-title');
  const switchButton = document.querySelector('#switch-login');
  if (mode === 'complete-registration') {
    title.textContent = 'Termina tu registro';
    accountIntro.textContent = 'Google quedó vinculado. Escribe tu nombre de Minecraft para crear la cuenta.';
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
    ? 'Continúa con el Google que usaste al registrarte. Tu nombre de Minecraft ya está guardado.'
    : 'Vincula Google. Si es tu primera vez, después te pediremos tu nombre de Minecraft.';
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
document.querySelector('#open-account').addEventListener('click', () => {
  setAccountMode(signedInUser ? 'account' : 'register');
  accountDialog.showModal();
});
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
async function refreshAccount() {
  const result = await fetch('/api/me').catch(() => null);
  if (!result?.ok) {
    accountNote.textContent = 'Para usar las cuentas, abre el portal con el servidor web de CTG.';
    return;
  }
  const { user } = await result.json();
  signedInUser = user;
  if (!user) return;
  accountMode = 'account';
  document.querySelector('#account-title').textContent = `Hola, ${user.name}`;
  accountIntro.textContent = 'Tu cuenta está vinculada con Google y este nombre de Minecraft.';
  providerList.hidden = true;
  registrationFields.hidden = false;
  document.querySelector('#save-minecraft').hidden = false;
  document.querySelector('#save-minecraft').textContent = 'Guardar perfil';
  document.querySelector('#logout-account').hidden = false;
  document.querySelector('#minecraft-name').value = user.minecraftUsername || '';
  accountSwitch.hidden = true;
  providerList.hidden = true;
  avatarEditor.hidden = false;
  const status = user.minecraftVerified ? 'Minecraft verificado' : 'Minecraft aún sin verificar';
  accountNote.textContent = `${user.email || user.provider} · ${status}${user.role === 'admin' ? ' · Administrador' : ''}`;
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
  avatarNote.textContent = 'Optimizando y guardando…';
  try {
    const imageData = await compressAvatar(file);
    const response = await fetch('/api/profile/avatar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageData }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo guardar la foto.');
    showAvatar(imageData);
    avatarNote.textContent = 'Foto guardada y optimizada.';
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
    accountNote.textContent = payload.message || (creating ? 'Cuenta creada.' : 'Perfil guardado.');
    if (creating) {
      history.replaceState({}, '', location.pathname);
      await refreshAccount();
    }
  } catch (error) { accountNote.textContent = error.message; }
  finally { button.disabled = false; }
});
document.querySelector('#logout-account').addEventListener('click', async () => { await fetch('/auth/logout', { method: 'POST' }); location.reload(); });
const authResult = new URLSearchParams(location.search).get('auth');
if (authResult) {
  accountDialog.showModal();
  if (authResult === 'register') {
    setAccountMode('complete-registration');
  } else {
    setAccountMode('login');
    accountNote.textContent = authResult === 'success' ? 'Inicio de sesión completado.' : authResult === 'not-configured' ? 'Google no está configurado en el servidor. Revisa GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y SESSION_SECRET.' : 'Google no pudo completar el acceso. Revisa la URL de retorno autorizada en Google Cloud.';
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
    if (!authResult) accountNote.textContent = 'El acceso de Google aún no está configurado en el servidor.';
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
const newsArt = { Aviso: 'art-war', Eventos: 'art-kingdom', Modalidades: 'art-forest', Comunidad: 'art-kingdom' };

function newsDate(value) {
  const date = new Date(`${String(value || '').replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium' }).format(date);
}

function renderNews(item, index) {
  const article = document.createElement('article');
  article.className = `news-card${index === 0 ? ' news-feature' : ''}`;
  const art = document.createElement('div');
  art.className = `news-art ${newsArt[item.category] || 'art-war'}`;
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
      const empty = document.createElement('p'); empty.className = 'news-empty'; empty.textContent = 'Aún no hay noticias publicadas.';
      newsFeed.replaceChildren(empty);
      return;
    }
    newsFeed.replaceChildren(...payload.news.slice(0, 3).map(renderNews));
  } catch {
    const unavailable = document.createElement('p'); unavailable.className = 'news-empty'; unavailable.textContent = 'Las noticias no están disponibles por el momento.';
    newsFeed.replaceChildren(unavailable);
  }
}

async function prepareNewsEditor() {
  if (!adminNewsEditor) return;
  try {
    const response = await fetch('/api/me', { cache: 'no-store' });
    const { user } = await response.json();
    adminNewsEditor.hidden = user?.role !== 'admin';
  } catch { adminNewsEditor.hidden = true; }
}

newsForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = newsForm.querySelector('button[type="submit"]');
  button.disabled = true;
  newsNote.textContent = 'Publicando…';
  try {
    const response = await fetch('/api/admin/news', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: document.querySelector('#news-title').value, category: document.querySelector('#news-category').value, excerpt: document.querySelector('#news-excerpt').value, body: document.querySelector('#news-body').value }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo publicar la noticia.');
    newsForm.reset();
    newsNote.textContent = 'Noticia publicada.';
    await loadNews();
  } catch (error) { newsNote.textContent = error.message; }
  finally { button.disabled = false; }
});

loadNews();
prepareNewsEditor();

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
      const empty = document.createElement('p'); empty.className = 'news-empty'; empty.textContent = 'Aún no hay noticias publicadas.';
      newsFeed.replaceChildren(empty);
      return;
    }
    newsFeed.replaceChildren(...payload.news.map(renderNews));
  } catch {
    const unavailable = document.createElement('p'); unavailable.className = 'news-empty'; unavailable.textContent = 'Las noticias no están disponibles por el momento.';
    newsFeed.replaceChildren(unavailable);
  }
}

function renderAdminNews(items) {
  if (!adminNewsList) return;
  if (!items.length) {
    const empty = document.createElement('p'); empty.className = 'news-management-empty'; empty.textContent = 'Todavía no hay publicaciones.';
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

const $ = (selector) => document.querySelector(selector);
const threadList = $('#thread-list');
const threadListPanel = $('#thread-list-panel');
const topicPanel = $('#topic-panel');
const composerPanel = $('#composer-panel');
const forumMessage = $('#forum-message');
let currentUser = null;
let activeThreadId = null;
let canCreateThread = false;

function dateLabel(value) {
  const date = new Date(`${String(value || '').replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function setMessage(element, message, type = '') {
  element.textContent = message;
  element.className = `form-note${type ? ` ${type}` : ''}`;
}

function updateForumIdentity() {
  const link = $('#forum-account-link');
  if (!currentUser) {
    $('#forum-session').textContent = 'Inicia sesión con Google para crear temas y responder.';
    link.textContent = 'Iniciar sesión para publicar';
    return;
  }
  if (!currentUser.minecraftUsername) {
    $('#forum-session').textContent = 'Completa tu perfil con tu nombre de Minecraft para participar.';
    link.textContent = 'Completar mi cuenta';
    return;
  }
  if (!canCreateThread) {
    $('#forum-session').textContent = `Ya publicaste un tema hoy, ${currentUser.minecraftUsername}. Podrás crear otro después de medianoche (hora de Lima).`;
    link.textContent = `Mi cuenta · ${currentUser.minecraftUsername}`;
    return;
  }
  $('#forum-session').textContent = `Sesión iniciada como ${currentUser.minecraftUsername}. Puedes crear un tema al día.`;
  link.textContent = `Mi cuenta · ${currentUser.minecraftUsername}`;
}

function makeThreadCard(thread) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'thread-card';
  const title = document.createElement('h3');
  title.textContent = thread.title;
  const excerpt = document.createElement('p');
  excerpt.textContent = String(thread.body || '').slice(0, 220);
  const meta = document.createElement('div');
  meta.className = 'thread-meta';
  const author = document.createElement('span');
  author.textContent = thread.authorName || 'Jugador';
  const date = document.createElement('span');
  date.textContent = dateLabel(thread.createdAt);
  const replies = document.createElement('span');
  replies.textContent = `${thread.replyCount || 0} respuestas`;
  meta.append(author, date, replies);
  button.append(title, excerpt, meta);
  button.addEventListener('click', () => openThread(thread.id));
  return button;
}

async function loadThreads() {
  forumMessage.textContent = 'Cargando temas…';
  threadList.replaceChildren();
  try {
    const response = await fetch('/api/forum/threads', { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudieron cargar los temas.');
    canCreateThread = Boolean(payload.canCreateThread);
    updateForumIdentity();
    $('#open-composer').disabled = Boolean(currentUser?.minecraftUsername) && !canCreateThread;
    $('#open-composer').textContent = canCreateThread || !currentUser?.minecraftUsername ? 'Crear tema ＋' : 'Ya publicaste hoy';
    if (!payload.threads.length) {
      forumMessage.textContent = 'Aún no hay temas publicados.';
      return;
    }
    forumMessage.textContent = '';
    threadList.append(...payload.threads.map(makeThreadCard));
  } catch (error) { forumMessage.textContent = error.message; }
}

function addReply(post) {
  const card = document.createElement('article');
  card.className = 'reply-card';
  const meta = document.createElement('div');
  meta.className = 'reply-meta';
  meta.textContent = `${post.authorName || 'Jugador'} · ${dateLabel(post.createdAt)}`;
  const body = document.createElement('p');
  body.className = 'reply-body';
  body.textContent = post.body;
  card.append(meta, body);
  return card;
}

async function openThread(id) {
  activeThreadId = id;
  threadListPanel.hidden = true;
  composerPanel.hidden = true;
  topicPanel.hidden = false;
  $('#topic-content').textContent = 'Cargando tema…';
  $('#reply-list').replaceChildren();
  try {
    const response = await fetch(`/api/forum/threads/${encodeURIComponent(id)}`, { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo abrir ese tema.');
    const article = document.createElement('article');
    const title = document.createElement('h2');
    title.textContent = payload.thread.title;
    const meta = document.createElement('div');
    meta.className = 'topic-meta';
    meta.textContent = `${payload.thread.authorName || 'Jugador'} · ${dateLabel(payload.thread.createdAt)}`;
    const body = document.createElement('p');
    body.className = 'topic-body';
    body.textContent = payload.thread.body;
    article.append(title, meta, body);
    $('#topic-content').replaceChildren(article);
    $('#reply-list').append(...payload.posts.map(addReply));
    const canReply = Boolean(currentUser?.minecraftUsername);
    $('#reply-form').hidden = !canReply;
    $('#reply-gate').hidden = canReply;
    $('#reply-gate').textContent = canReply ? '' : `${gateMessage()} Usa el enlace de Mi cuenta para entrar o completar tu perfil.`;
  } catch (error) {
    $('#topic-content').textContent = error.message;
  }
}

$('#open-composer').addEventListener('click', () => {
  if (!currentUser?.minecraftUsername) {
    location.href = '/?account=1';
    return;
  }
  if (!canCreateThread) {
    updateForumIdentity();
    return;
  }
  threadListPanel.hidden = true;
  topicPanel.hidden = true;
  composerPanel.hidden = false;
  $('#thread-title').focus();
});
$('#cancel-composer').addEventListener('click', () => { composerPanel.hidden = true; threadListPanel.hidden = false; });
$('#back-to-threads').addEventListener('click', () => { topicPanel.hidden = true; threadListPanel.hidden = false; activeThreadId = null; loadThreads(); });
$('#refresh-threads').addEventListener('click', loadThreads);

$('#thread-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  setMessage($('#thread-note'), 'Publicando…');
  try {
    const response = await fetch('/api/forum/threads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: $('#thread-title').value, body: $('#thread-body').value }) });
    const payload = await response.json();
    if (!response.ok) {
      if (response.status === 429) {
        canCreateThread = false;
        updateForumIdentity();
        $('#open-composer').disabled = true;
        $('#open-composer').textContent = 'Ya publicaste hoy';
      }
      throw new Error(payload.error || 'No se pudo publicar el tema.');
    }
    canCreateThread = false;
    updateForumIdentity();
    event.currentTarget.reset();
    setMessage($('#thread-note'), 'Tema publicado.', 'success');
    await loadThreads();
    await openThread(payload.id);
  } catch (error) { setMessage($('#thread-note'), error.message, 'error'); }
  finally { button.disabled = false; }
});

$('#reply-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!activeThreadId) return;
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  setMessage($('#reply-note'), 'Enviando respuesta…');
  try {
    const response = await fetch(`/api/forum/threads/${encodeURIComponent(activeThreadId)}/posts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: $('#reply-body').value }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo enviar la respuesta.');
    event.currentTarget.reset();
    setMessage($('#reply-note'), 'Respuesta publicada.', 'success');
    await openThread(activeThreadId);
  } catch (error) { setMessage($('#reply-note'), error.message, 'error'); }
  finally { button.disabled = false; }
});

fetch('/api/me', { cache: 'no-store' }).then((response) => response.json()).then(({ user }) => {
  currentUser = user;
  loadThreads();
}).catch(() => { currentUser = null; updateForumIdentity(); loadThreads(); });

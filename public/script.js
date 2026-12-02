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
const avatarEditor = document.querySelector('#avatar-editor');
const avatarImage = document.querySelector('#avatar-image');
const avatarNote = document.querySelector('#avatar-note');
const avatarFile = document.querySelector('#avatar-file');
const chooseAvatar = document.querySelector('#choose-avatar');
const removeAvatar = document.querySelector('#remove-avatar');
document.querySelector('#open-account').addEventListener('click', () => accountDialog.showModal());
document.querySelector('#close-account').addEventListener('click', () => accountDialog.close());
accountDialog.addEventListener('click', (event) => { if (event.target === accountDialog) accountDialog.close(); });
document.querySelectorAll('[data-provider]').forEach((button) => button.addEventListener('click', () => location.assign(`/auth/${button.dataset.provider.toLowerCase()}`)));
document.querySelector('#switch-login').addEventListener('click', () => {
  document.querySelector('#account-title').textContent = 'Inicia sesión';
  accountNote.textContent = 'Usa Google con el que creaste tu cuenta.';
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
  document.querySelector('#account-title').textContent = `Hola, ${user.name}`;
  document.querySelector('#save-minecraft').hidden = false;
  document.querySelector('#logout-account').hidden = false;
  document.querySelector('#minecraft-name').value = user.minecraftUsername || '';
  document.querySelector('#switch-login').hidden = true;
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
  const minecraftUsername = document.querySelector('#minecraft-name').value.trim();
  const response = await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minecraftUsername }) });
  const payload = await response.json();
  accountNote.textContent = payload.message || payload.error || 'No se pudo guardar el perfil.';
  if (response.ok) signedInUser = payload.user;
});
document.querySelector('#logout-account').addEventListener('click', async () => { await fetch('/auth/logout', { method: 'POST' }); location.reload(); });
const authResult = new URLSearchParams(location.search).get('auth');
if (authResult) {
  accountDialog.showModal();
  accountNote.textContent = authResult === 'success' ? 'Inicio de sesión completado.' : authResult === 'not-configured' ? 'Google aún necesita sus credenciales OAuth.' : 'No se pudo completar el inicio de sesión. Inténtalo de nuevo.';
  history.replaceState({}, '', location.pathname);
}
refreshAccount();

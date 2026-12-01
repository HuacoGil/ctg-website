const toggle = document.querySelector('.menu-toggle');
const nav = document.querySelector('.main-nav');

toggle.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
});

nav.querySelectorAll('a').forEach((link) => {
  link.addEventListener('click', () => {
    nav.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  });
});

const accountDialog = document.querySelector('#account-dialog');
const accountNote = document.querySelector('#account-note');
document.querySelector('#open-account').addEventListener('click', () => accountDialog.showModal());
document.querySelector('#close-account').addEventListener('click', () => accountDialog.close());
accountDialog.addEventListener('click', (event) => {
  if (event.target === accountDialog) accountDialog.close();
});

document.querySelectorAll('[data-provider]').forEach((button) => {
  button.addEventListener('click', () => {
    const provider = button.dataset.provider.toLowerCase();
    window.location.assign(`/auth/${provider}`);
  });
});

document.querySelector('#switch-login').addEventListener('click', () => {
  document.querySelector('#account-title').textContent = 'Inicia sesión';
  accountNote.textContent = 'Usa el mismo proveedor con el que creaste tu cuenta.';
});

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
  const status = user.minecraftVerified ? 'Minecraft verificado' : 'Minecraft aún sin verificar';
  accountNote.textContent = `${user.email || user.provider} · ${status}${user.role === 'admin' ? ' · Administrador' : ''}`;
}

document.querySelector('#save-minecraft').addEventListener('click', async () => {
  const minecraftUsername = document.querySelector('#minecraft-name').value.trim();
  const response = await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minecraftUsername }) });
  const payload = await response.json();
  accountNote.textContent = payload.message || payload.error || 'No se pudo guardar el perfil.';
  if (response.ok) signedInUser = payload.user;
});

document.querySelector('#logout-account').addEventListener('click', async () => {
  await fetch('/auth/logout', { method: 'POST' });
  location.reload();
});

const authResult = new URLSearchParams(location.search).get('auth');
if (authResult) {
  accountDialog.showModal();
  accountNote.textContent = authResult === 'success' ? 'Inicio de sesión completado.' : authResult === 'not-configured' ? 'Este proveedor aún necesita sus credenciales OAuth.' : 'No se pudo completar el inicio de sesión. Inténtalo de nuevo.';
  history.replaceState({}, '', location.pathname);
}
refreshAccount();

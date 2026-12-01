import { createServer } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, 'data');
const accountsFile = path.join(dataDir, 'accounts.json');
try {
  const envFile = await readFile(path.join(root, '.env'), 'utf8');
  for (const line of envFile.split(/\r?\n/)) {
    const entry = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (entry && process.env[entry[1]] === undefined) process.env[entry[1]] = entry[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const port = Number(process.env.PORT || 4173);
const production = process.env.NODE_ENV === 'production';
const baseUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/$/, '');
const configuredSessionSecret = process.env.SESSION_SECRET || '';
const sessionSecret = configuredSessionSecret.length >= 32 && !configuredSessionSecret.startsWith('replace-with-') ? configuredSessionSecret : '';
if (production && !baseUrl.startsWith('https://')) throw new Error('PUBLIC_BASE_URL must use HTTPS in production.');
const providers = {
  google: { id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET, authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' },
  microsoft: { id: process.env.MICROSOFT_CLIENT_ID, secret: process.env.MICROSOFT_CLIENT_SECRET, authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token' },
  discord: { id: process.env.DISCORD_CLIENT_ID, secret: process.env.DISCORD_CLIENT_SECRET, authorize: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token' }
};

const send = (res, status, value, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(JSON.stringify(value));
};
const cookie = (res, name, value, maxAge) => res.setHeader('Set-Cookie', `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${production ? '; Secure' : ''}`);
const sign = (value) => createHmac('sha256', sessionSecret).update(value).digest('base64url');
const safeEqual = (a, b) => { const aa = Buffer.from(a); const bb = Buffer.from(b); return aa.length === bb.length && timingSafeEqual(aa, bb); };
const parseCookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((part) => part.trim().split('=').map(decodeURIComponent)).filter((parts) => parts.length === 2));

async function loadAccounts() {
  try { return JSON.parse(await readFile(accountsFile, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
async function saveAccounts(accounts) {
  await mkdir(dataDir, { recursive: true });
  const temp = `${accountsFile}.tmp`;
  await writeFile(temp, JSON.stringify(accounts, null, 2), { mode: 0o600 });
  await rename(temp, accountsFile);
}
function sessionUser(req) {
  if (!sessionSecret) return null;
  const raw = parseCookies(req).ctg_session || '';
  const split = raw.lastIndexOf('.');
  if (split < 1) return null;
  const body = raw.slice(0, split);
  if (!safeEqual(sign(body), raw.slice(split + 1))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsed.exp < Date.now()) return null;
    return parsed;
  } catch { return null; }
}
async function readBody(req, max = 4096) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > max) throw new Error('Solicitud demasiado grande.');
  }
  return raw ? JSON.parse(raw) : {};
}
function publicUser(account) {
  return { id: account.id, name: account.name, email: account.email, provider: account.provider, minecraftUsername: account.minecraftUsername || null, minecraftVerified: Boolean(account.minecraftVerified), role: account.role || 'player' };
}
function roleFor(email) {
  const admins = (process.env.ADMIN_EMAILS || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
  return email && admins.includes(email.toLowerCase()) ? 'admin' : 'player';
}
function redirect(res, location, extraCookies = []) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', 'Set-Cookie': extraCookies });
  res.end();
}

async function providerIdentity(provider, code, redirectUri) {
  const config = providers[provider];
  const form = new URLSearchParams({ client_id: config.id, client_secret: config.secret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  const tokenResponse = await fetch(config.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
  const token = await tokenResponse.json();
  if (!tokenResponse.ok || !token.access_token) throw new Error('El proveedor no autorizó el acceso.');
  let identity;
  if (provider === 'google') {
    const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` } });
    identity = await response.json();
    if (!response.ok || !identity.sub || !identity.email_verified) throw new Error('Google no devolvió un correo verificado.');
  } else if (provider === 'microsoft') {
    const response = await fetch('https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName', { headers: { Authorization: `Bearer ${token.access_token}` } });
    identity = await response.json();
    if (!response.ok || !identity.id) throw new Error('Microsoft no devolvió un perfil válido.');
    identity.sub = identity.id;
    identity.email = identity.mail || identity.userPrincipalName || null;
  } else {
    const response = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${token.access_token}` } });
    identity = await response.json();
    if (!response.ok || !identity.id) throw new Error('Discord no devolvió un perfil válido.');
    identity.sub = identity.id;
    identity.name = identity.global_name || identity.username;
    if (identity.email && !identity.verified) identity.email = null;
  }
  return { subject: String(identity.sub), email: identity.email || null, name: identity.name || identity.displayName || identity.username || 'Viajero' };
}

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const publicFiles = new Set(['index.html', 'styles.css', 'account.css', 'modes.css', 'branding.css', 'logout.css', 'script.js']);
const server = createServer(async (req, res) => {
  const url = new URL(req.url, baseUrl);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    if (url.pathname === '/api/providers' && req.method === 'GET') {
      return send(res, 200, Object.fromEntries(Object.entries(providers).map(([key, value]) => [key, Boolean(value.id && value.secret && sessionSecret)])));
    }
    if (url.pathname === '/api/me' && req.method === 'GET') {
      const session = sessionUser(req);
      if (!session) return send(res, 200, { user: null });
      const account = (await loadAccounts()).find((item) => item.id === session.sub);
      return send(res, 200, { user: account ? publicUser(account) : null });
    }
    if (url.pathname === '/api/profile' && req.method === 'POST') {
      const session = sessionUser(req);
      if (!session) return send(res, 401, { error: 'Inicia sesión primero.' });
      const body = await readBody(req);
      const username = String(body.minecraftUsername || '').trim();
      if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) return send(res, 400, { error: 'El nombre de Minecraft debe tener de 3 a 16 caracteres: letras, números o guion bajo.' });
      const accounts = await loadAccounts();
      const account = accounts.find((item) => item.id === session.sub);
      if (!account) return send(res, 401, { error: 'La sesión ya no es válida.' });
      const nameTaken = accounts.some((item) => item.id !== account.id && item.minecraftUsername?.toLowerCase() === username.toLowerCase());
      if (nameTaken) return send(res, 409, { error: 'Ese nombre de Minecraft ya está asociado a otra cuenta.' });
      account.minecraftUsername = username;
      account.minecraftVerified = false;
      account.role = roleFor(account.email);
      await saveAccounts(accounts);
      return send(res, 200, { user: publicUser(account), message: 'Nombre guardado. La titularidad de Minecraft aún requiere verificación dentro del servidor.' });
    }
    if (url.pathname === '/auth/logout' && req.method === 'POST') {
      return send(res, 200, { ok: true }, { 'Set-Cookie': `ctg_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${production ? '; Secure' : ''}` });
    }
    const authMatch = url.pathname.match(/^\/auth\/(google|microsoft|discord)$/);
    const callbackMatch = url.pathname.match(/^\/auth\/(google|microsoft|discord)\/callback$/);
    if (authMatch && req.method === 'GET') {
      const provider = authMatch[1];
      const config = providers[provider];
      if (!config.id || !config.secret || !sessionSecret) return redirect(res, '/?auth=not-configured');
      const state = randomBytes(24).toString('base64url');
      const stateCookie = `${state}.${sign(`${provider}:${state}`)}`;
      const callback = `${baseUrl}/auth/${provider}/callback`;
      const authorize = new URL(config.authorize);
      authorize.search = new URLSearchParams({ client_id: config.id, redirect_uri: callback, response_type: 'code', scope: provider === 'google' ? 'openid email profile' : provider === 'microsoft' ? 'openid profile email User.Read' : 'identify email', state, ...(provider === 'discord' ? { prompt: 'consent' } : {}) }).toString();
      return redirect(res, authorize.toString(), [`ctg_oauth_${provider}=${encodeURIComponent(stateCookie)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${production ? '; Secure' : ''}`]);
    }
    if (callbackMatch && req.method === 'GET') {
      const provider = callbackMatch[1];
      const state = url.searchParams.get('state') || '';
      const supplied = parseCookies(req)[`ctg_oauth_${provider}`] || '';
      const expected = `${state}.${sign(`${provider}:${state}`)}`;
      if (!state || !safeEqual(supplied, expected) || url.searchParams.has('error')) return redirect(res, '/?auth=failed');
      const identity = await providerIdentity(provider, url.searchParams.get('code') || '', `${baseUrl}/auth/${provider}/callback`);
      const accounts = await loadAccounts();
      let account = accounts.find((item) => item.provider === provider && item.subject === identity.subject);
      if (!account) {
        account = { id: randomBytes(18).toString('base64url'), provider, subject: identity.subject, email: identity.email, name: identity.name, createdAt: new Date().toISOString(), minecraftUsername: null, minecraftVerified: false };
        accounts.push(account);
      } else {
        account.email = identity.email;
        account.name = identity.name;
      }
      account.role = roleFor(account.email);
      await saveAccounts(accounts);
      const sessionBody = Buffer.from(JSON.stringify({ sub: account.id, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })).toString('base64url');
      const session = `${sessionBody}.${sign(sessionBody)}`;
      return redirect(res, '/?auth=success', [`ctg_session=${session}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${production ? '; Secure' : ''}`, `ctg_oauth_${provider}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${production ? '; Secure' : ''}`]);
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return send(res, 404, { error: 'No encontrado.' });
    const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const pathParts = relative.split(/[\\/]/);
    const isPublicAsset = /^assets\/[a-zA-Z0-9._-]+\.(png|svg|webp|jpe?g)$/i.test(relative);
    if (pathParts.some((part) => part === '..' || part.startsWith('.')) || (!publicFiles.has(relative) && !isPublicAsset)) return send(res, 404, { error: 'No encontrado.' });
    const file = path.resolve(root, relative);
    if (!file.startsWith(`${root}${path.sep}`) && file !== path.join(root, 'index.html')) return send(res, 403, { error: 'Prohibido.' });
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  } catch (error) {
    console.error('Request error:', error.message);
    if (res.headersSent) return res.end();
    if (url.pathname.startsWith('/auth/')) return redirect(res, '/?auth=failed');
    return send(res, 500, { error: 'Ocurrió un error al procesar la solicitud.' });
  }
});

server.listen(port, () => console.log(`CTG web listening at ${baseUrl}`));

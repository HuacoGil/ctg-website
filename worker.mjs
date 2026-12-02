const textEncoder = new TextEncoder();
const cookieNames = { session: 'ctg_session', google: 'ctg_oauth_google', microsoft: 'ctg_oauth_microsoft', discord: 'ctg_oauth_discord' };
const providers = {
  google: {
    idKey: 'GOOGLE_CLIENT_ID', secretKey: 'GOOGLE_CLIENT_SECRET',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
  },
  microsoft: {
    idKey: 'MICROSOFT_CLIENT_ID', secretKey: 'MICROSOFT_CLIENT_SECRET',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'openid profile email User.Read',
  },
  discord: {
    idKey: 'DISCORD_CLIENT_ID', secretKey: 'DISCORD_CLIENT_SECRET',
    authorize: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token',
    scope: 'identify email',
  },
};

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(value) {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function randomToken(bytes = 32) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return toBase64Url(values);
}

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey('raw', textEncoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, textEncoder.encode(value))));
}

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

function cookies(request) {
  const result = {};
  for (const piece of (request.headers.get('Cookie') || '').split(';')) {
    const separator = piece.indexOf('=');
    if (separator < 1) continue;
    const key = piece.slice(0, separator).trim();
    try { result[key] = decodeURIComponent(piece.slice(separator + 1).trim()); } catch { /* Ignore malformed cookies. */ }
  }
  return result;
}

function setCookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders } });
}

function redirect(url, cookiesToSet = []) {
  const headers = new Headers({ Location: url, 'Cache-Control': 'no-store' });
  for (const value of cookiesToSet) headers.append('Set-Cookie', value);
  return new Response(null, { status: 302, headers });
}

function adminRole(email, env) {
  const admins = (env.ADMIN_EMAILS || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
  return email && admins.includes(email.toLowerCase()) ? 'admin' : 'player';
}

async function makeSession(userId, env) {
  const body = toBase64Url(textEncoder.encode(JSON.stringify({ sub: userId, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })));
  return `${body}.${await hmac(body, env.SESSION_SECRET)}`;
}

async function readSession(request, env) {
  const raw = cookies(request)[cookieNames.session] || '';
  const split = raw.lastIndexOf('.');
  if (split < 1 || !env.SESSION_SECRET) return null;
  const body = raw.slice(0, split);
  if (!constantTimeEqual(await hmac(body, env.SESSION_SECRET), raw.slice(split + 1))) return null;
  try {
    const session = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    return session.exp > Date.now() ? session : null;
  } catch { return null; }
}

async function startOAuth(provider, request, env) {
  const config = providers[provider];
  if (!config || !env[config.idKey] || !env[config.secretKey] || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || env.SESSION_SECRET.startsWith('replace-with-')) {
    return redirect('/?auth=not-configured');
  }
  const state = randomToken(24);
  const verifier = randomToken(48);
  const challengeBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(verifier)));
  const challenge = toBase64Url(challengeBytes);
  const signature = await hmac(`${provider}:${state}:${verifier}`, env.SESSION_SECRET);
  const callback = `${new URL(request.url).origin}/auth/${provider}/callback`;
  const target = new URL(config.authorize);
  target.search = new URLSearchParams({ client_id: env[config.idKey], redirect_uri: callback, response_type: 'code', scope: config.scope, state, code_challenge: challenge, code_challenge_method: 'S256', ...(provider === 'discord' ? { prompt: 'consent' } : {}) }).toString();
  return redirect(target.toString(), [setCookie(cookieNames[provider], `${state}.${verifier}.${signature}`, 600)]);
}

async function providerIdentity(provider, code, request, env, verifier) {
  const config = providers[provider];
  const form = new URLSearchParams({ client_id: env[config.idKey], client_secret: env[config.secretKey], code, redirect_uri: `${new URL(request.url).origin}/auth/${provider}/callback`, grant_type: 'authorization_code', code_verifier: verifier });
  const tokenResponse = await fetch(config.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
  const token = await tokenResponse.json();
  if (!tokenResponse.ok || !token.access_token) throw new Error('Token exchange failed');

  let profile;
  if (provider === 'google') {
    const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` } });
    profile = await response.json();
    if (!response.ok || !profile.sub || profile.email_verified !== true) throw new Error('Google profile is not verified');
  } else if (provider === 'microsoft') {
    const response = await fetch('https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName', { headers: { Authorization: `Bearer ${token.access_token}` } });
    profile = await response.json();
    if (!response.ok || !profile.id) throw new Error('Microsoft profile missing');
    profile.sub = profile.id;
    profile.email = profile.mail || profile.userPrincipalName || null;
    profile.name = profile.displayName || 'Viajero';
  } else {
    const response = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${token.access_token}` } });
    profile = await response.json();
    if (!response.ok || !profile.id) throw new Error('Discord profile missing');
    profile.sub = profile.id;
    profile.name = profile.global_name || profile.username || 'Viajero';
    if (profile.email && profile.verified !== true) profile.email = null;
  }
  return { subject: String(profile.sub), email: profile.email || null, name: profile.name || profile.displayName || profile.username || 'Viajero' };
}

async function handleCallback(provider, request, env) {
  const config = providers[provider];
  const url = new URL(request.url);
  const supplied = cookies(request)[cookieNames[provider]] || '';
  const parts = supplied.split('.');
  const state = url.searchParams.get('state') || '';
  const verifier = parts[1] || '';
  const signature = parts[2] || '';
  const expected = await hmac(`${provider}:${state}:${verifier}`, env.SESSION_SECRET || '');
  if (url.searchParams.has('error') || parts.length !== 3 || !state || !verifier || !constantTimeEqual(parts[0], state) || !constantTimeEqual(signature, expected)) return redirect('/?auth=failed', [setCookie(cookieNames[provider], '', 0)]);

  const identity = await providerIdentity(provider, url.searchParams.get('code') || '', request, env, verifier);
  const email = identity.email;
  const role = adminRole(email, env);
  const id = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO accounts (id, provider, subject, email, name, role)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider, subject) DO UPDATE SET email = excluded.email, name = excluded.name, role = excluded.role`)
    .bind(id, provider, identity.subject, email, identity.name, role).run();
  const account = await env.DB.prepare('SELECT id FROM accounts WHERE provider = ? AND subject = ?').bind(provider, identity.subject).first();
  if (!account?.id) throw new Error('Could not save account');
  const session = await makeSession(account.id, env);
  return redirect('/?auth=success', [setCookie(cookieNames.session, session, 604800), setCookie(cookieNames[provider], '', 0)]);
}

async function getPublicUser(db, userId) {
  return db.prepare('SELECT id, name, email, provider, minecraft_username AS minecraftUsername, minecraft_verified AS minecraftVerified, role FROM accounts WHERE id = ?').bind(userId).first();
}

async function handleApi(request, env, url) {
  if (url.pathname === '/api/providers' && request.method === 'GET') {
    return json(Object.fromEntries(Object.entries(providers).map(([name, config]) => [name, Boolean(env[config.idKey] && env[config.secretKey] && env.SESSION_SECRET)])));
  }
  if (url.pathname === '/api/me' && request.method === 'GET') {
    const session = await readSession(request, env);
    return json({ user: session ? await getPublicUser(env.DB, session.sub) : null });
  }
  if (url.pathname === '/api/profile' && request.method === 'POST') {
    const session = await readSession(request, env);
    if (!session) return json({ error: 'Inicia sesión primero.' }, 401);
    let payload;
    try { payload = await request.json(); } catch { return json({ error: 'La solicitud no contiene JSON válido.' }, 400); }
    const username = String(payload.minecraftUsername || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) return json({ error: 'El nombre debe tener de 3 a 16 caracteres: letras, números o guion bajo.' }, 400);
    try {
      await env.DB.prepare('UPDATE accounts SET minecraft_username = ?, minecraft_verified = 0 WHERE id = ?').bind(username, session.sub).run();
    } catch { return json({ error: 'Ese nombre de Minecraft ya está asociado a otra cuenta.' }, 409); }
    const user = await getPublicUser(env.DB, session.sub);
    return json({ user, message: 'Nombre guardado. Falta verificar dentro del servidor que la cuenta de Minecraft te pertenece.' });
  }
  if (url.pathname === '/auth/logout' && request.method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': setCookie(cookieNames.session, '', 0) });

  const auth = url.pathname.match(/^\/auth\/(google|microsoft|discord)$/);
  if (auth && request.method === 'GET') return startOAuth(auth[1], request, env);
  const callback = url.pathname.match(/^\/auth\/(google|microsoft|discord)\/callback$/);
  if (callback && request.method === 'GET') return handleCallback(callback[1], request, env);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return json({ error: 'No encontrado.' }, 404);
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      const response = await handleApi(request, env, url);
      const headers = new Headers(response.headers);
      headers.set('X-Frame-Options', 'DENY');
      headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch {
      if (url.pathname.startsWith('/auth/')) return redirect('/?auth=failed');
      return json({ error: 'Ocurrió un error al procesar la solicitud.' }, 500);
    }
  },
};

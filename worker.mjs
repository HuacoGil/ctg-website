const textEncoder = new TextEncoder();
const cookieNames = { session: 'ctg_session', google: 'ctg_oauth_google', registration: 'ctg_oauth_registration' };
const providers = {
  google: {
    idKey: 'GOOGLE_CLIENT_ID', secretKey: 'GOOGLE_CLIENT_SECRET',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
  },
};
const avatarMaxLength = 210_000;
const newsImageMaxLength = 360_000;
const avatarPattern = /^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const newsImagePattern = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/;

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
  target.search = new URLSearchParams({ client_id: env[config.idKey], redirect_uri: callback, response_type: 'code', scope: config.scope, state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
  return redirect(target.toString(), [setCookie(cookieNames[provider], `${state}.${verifier}.${signature}`, 600)]);
}

async function providerIdentity(provider, code, request, env, verifier) {
  const config = providers[provider];
  const form = new URLSearchParams({ client_id: env[config.idKey], client_secret: env[config.secretKey], code, redirect_uri: `${new URL(request.url).origin}/auth/${provider}/callback`, grant_type: 'authorization_code', code_verifier: verifier });
  const tokenResponse = await fetch(config.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
  const token = await tokenResponse.json();
  if (!tokenResponse.ok || !token.access_token) throw new Error('Token exchange failed');

  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` } });
  const profile = await response.json();
  if (!response.ok || !profile.sub || profile.email_verified !== true) throw new Error('Google profile is not verified');
  return { subject: String(profile.sub), email: profile.email || null, name: profile.name || 'Viajero' };
}

async function makeRegistrationTicket(provider, identity, env) {
  const payload = toBase64Url(textEncoder.encode(JSON.stringify({ provider, ...identity, exp: Date.now() + 10 * 60 * 1000 })));
  return `${payload}.${await hmac(`registration:${payload}`, env.SESSION_SECRET)}`;
}

async function readRegistrationTicket(request, env) {
  const raw = cookies(request)[cookieNames.registration] || '';
  const split = raw.lastIndexOf('.');
  if (split < 1 || !env.SESSION_SECRET) return null;
  const payload = raw.slice(0, split);
  if (!constantTimeEqual(await hmac(`registration:${payload}`, env.SESSION_SECRET), raw.slice(split + 1))) return null;
  try {
    const ticket = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
    return ticket.exp > Date.now() && providers[ticket.provider] && ticket.subject ? ticket : null;
  } catch { return null; }
}

async function handleCallback(provider, request, env) {
  const url = new URL(request.url);
  const supplied = cookies(request)[cookieNames[provider]] || '';
  const parts = supplied.split('.');
  const state = url.searchParams.get('state') || '';
  const verifier = parts[1] || '';
  const signature = parts[2] || '';
  const expected = await hmac(`${provider}:${state}:${verifier}`, env.SESSION_SECRET || '');
  if (url.searchParams.has('error') || parts.length !== 3 || !state || !verifier || !constantTimeEqual(parts[0], state) || !constantTimeEqual(signature, expected)) return redirect('/?auth=failed', [setCookie(cookieNames[provider], '', 0)]);

  const identity = await providerIdentity(provider, url.searchParams.get('code') || '', request, env, verifier);
  const account = await env.DB.prepare('SELECT id, minecraft_username AS minecraftUsername FROM accounts WHERE provider = ? AND subject = ?').bind(provider, identity.subject).first();
  if (!account?.id || !account.minecraftUsername) {
    const ticket = await makeRegistrationTicket(provider, identity, env);
    return redirect('/?auth=register', [setCookie(cookieNames.registration, ticket, 600), setCookie(cookieNames[provider], '', 0)]);
  }

  await env.DB.prepare('UPDATE accounts SET email = ?, name = ?, role = ? WHERE id = ?')
    .bind(identity.email, identity.name, adminRole(identity.email, env), account.id).run();
  const session = await makeSession(account.id, env);
  return redirect('/?auth=success', [setCookie(cookieNames.session, session, 604800), setCookie(cookieNames[provider], '', 0)]);
}
async function getPublicUser(db, userId) {
  return db.prepare('SELECT id, name, email, provider, minecraft_username AS minecraftUsername, minecraft_verified AS minecraftVerified, role FROM accounts WHERE id = ?').bind(userId).first();
}

const newsCategories = new Set(['Aviso', 'Eventos', 'Modalidades', 'Comunidad', 'Survival']);

function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  return !origin || origin === new URL(request.url).origin;
}

async function readJson(request, maxBytes = 8_000) {
  const declaredLength = Number(request.headers.get('Content-Length') || 0);
  if (declaredLength > maxBytes) return { error: 'El archivo es demasiado grande.' };
  const raw = await request.text();
  if (textEncoder.encode(raw).length > maxBytes) return { error: 'El archivo es demasiado grande.' };
  try { return JSON.parse(raw); } catch { return { error: 'No se pudo enviar. Inténtalo de nuevo.' }; }
}

async function currentUser(request, env) {
  const session = await readSession(request, env);
  return session ? getPublicUser(env.DB, session.sub) : null;
}

function forumName(user) {
  return String(user.minecraftUsername || user.name || 'Jugador').slice(0, 32);
}

function limaDateKey(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

async function handleApi(request, env, url) {
  if (url.pathname === '/api/server-status' && request.method === 'GET') {
    const endpoint = 'https://api.mcstatus.io/v2/status/java/ctgnetwork.gms.zentexnode.com:25576?query=false&timeout=5';
    const upstream = await fetch(endpoint, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!upstream.ok) return json({ online: false, players: { online: 0, max: 0 } });
    const status = await upstream.json();
    return json({ online: status.online === true, players: { online: Number(status.players?.online || 0), max: Number(status.players?.max || 0) }, version: status.version?.name_clean || status.version?.name || null }, 200, { 'Cache-Control': 'public, max-age=30' });
  }
  if (url.pathname === '/api/news' && request.method === 'GET') {
    const category = url.searchParams.get('category');
    if (category && !newsCategories.has(category)) return json({ error: 'Categoría no válida.' }, 400);
    const query = category
      ? env.DB.prepare(`SELECT id, title, category, excerpt, body, image_data AS imageData, author_name AS authorName, published_at AS publishedAt FROM news_posts WHERE status = 'published' AND category = ? ORDER BY published_at DESC LIMIT 12`).bind(category)
      : env.DB.prepare(`SELECT id, title, category, excerpt, body, image_data AS imageData, author_name AS authorName, published_at AS publishedAt FROM news_posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 3`);
    const { results = [] } = await query.all();
    return json({ news: results });
  }
  if (url.pathname === '/api/admin/news' && (request.method === 'GET' || request.method === 'POST')) {
    if (request.method === 'GET') {
      const user = await currentUser(request, env);
      if (!user) return json({ error: 'Inicia sesión primero.' }, 401);
      if (user.role !== 'admin') return json({ error: 'Solo los administradores pueden gestionar noticias.' }, 403);
      const { results = [] } = await env.DB.prepare(`SELECT id, title, category, excerpt, author_name AS authorName, published_at AS publishedAt,
        updated_at AS updatedAt, status FROM news_posts ORDER BY published_at DESC LIMIT 100`).all();
      return json({ news: results });
    }
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    const user = await currentUser(request, env);
    if (!user) return json({ error: 'Inicia sesión primero.' }, 401);
    if (user.role !== 'admin') return json({ error: 'Solo los administradores pueden publicar noticias.' }, 403);
    const payload = await readJson(request, 380_000);
    if (payload.error) return json({ error: payload.error }, 400);
    const title = String(payload.title || '').trim();
    const category = String(payload.category || '').trim();
    const excerpt = String(payload.excerpt || '').trim();
    const body = String(payload.body || '').trim();
    const imageData = payload.imageData;
    if (title.length < 5 || title.length > 100) return json({ error: 'El título debe tener entre 5 y 100 caracteres.' }, 400);
    if (!newsCategories.has(category)) return json({ error: 'Elige una categoría válida.' }, 400);
    if (excerpt.length < 10 || excerpt.length > 240) return json({ error: 'El resumen debe tener entre 10 y 240 caracteres.' }, 400);
    if (body.length < 20 || body.length > 5_000) return json({ error: 'La noticia debe tener entre 20 y 5.000 caracteres.' }, 400);
    if (typeof imageData !== 'string' || imageData.length > newsImageMaxLength || !newsImagePattern.test(imageData)) return json({ error: 'Agrega una imagen WebP válida de hasta 360 KB.' }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare(`INSERT INTO news_posts (id, title, category, excerpt, body, image_data, author_id, author_name, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published')`).bind(id, title, category, excerpt, body, imageData, user.id, forumName(user)).run();
    return json({ ok: true, id }, 201);
  }
  const adminNewsMatch = url.pathname.match(/^\/api\/admin\/news\/([0-9a-f-]{36})$/i);
  if (adminNewsMatch && request.method === 'GET') {
    const user = await currentUser(request, env);
    if (!user) return json({ error: 'Inicia sesión primero.' }, 401);
    if (user.role !== 'admin') return json({ error: 'Solo los administradores pueden gestionar noticias.' }, 403);
    const article = await env.DB.prepare(`SELECT id, title, category, excerpt, body, image_data AS imageData, author_name AS authorName,
      published_at AS publishedAt, updated_at AS updatedAt, status FROM news_posts WHERE id = ?`).bind(adminNewsMatch[1]).first();
    return article ? json({ news: article }) : json({ error: 'No se encontró esa noticia.' }, 404);
  }
  if (adminNewsMatch && request.method === 'PUT') {
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    const user = await currentUser(request, env);
    if (!user) return json({ error: 'Inicia sesión primero.' }, 401);
    if (user.role !== 'admin') return json({ error: 'Solo los administradores pueden gestionar noticias.' }, 403);
    const payload = await readJson(request, 380_000);
    if (payload.error) return json({ error: payload.error }, 400);
    const title = String(payload.title || '').trim();
    const category = String(payload.category || '').trim();
    const excerpt = String(payload.excerpt || '').trim();
    const body = String(payload.body || '').trim();
    const imageData = payload.imageData;
    const status = String(payload.status || 'published');
    if (title.length < 5 || title.length > 100) return json({ error: 'El título debe tener entre 5 y 100 caracteres.' }, 400);
    if (!newsCategories.has(category)) return json({ error: 'Elige una categoría válida.' }, 400);
    if (excerpt.length < 10 || excerpt.length > 240) return json({ error: 'El resumen debe tener entre 10 y 240 caracteres.' }, 400);
    if (body.length < 20 || body.length > 5_000) return json({ error: 'La noticia debe tener entre 20 y 5.000 caracteres.' }, 400);
    if (imageData !== null && (typeof imageData !== 'string' || imageData.length > newsImageMaxLength || !newsImagePattern.test(imageData))) return json({ error: 'La imagen no es válida o supera los 360 KB.' }, 400);
    if (!['published', 'archived'].includes(status)) return json({ error: 'El estado de la noticia no es válido.' }, 400);
    const result = await env.DB.prepare(`UPDATE news_posts SET title = ?, category = ?, excerpt = ?, body = ?, image_data = ?, status = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(title, category, excerpt, body, imageData, status, adminNewsMatch[1]).run();
    if (!result.meta?.changes) return json({ error: 'No se encontró esa noticia.' }, 404);
    return json({ ok: true });
  }
  if (adminNewsMatch && request.method === 'PATCH') {
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    const user = await currentUser(request, env);
    if (!user) return json({ error: 'Inicia sesión primero.' }, 401);
    if (user.role !== 'admin') return json({ error: 'Solo los administradores pueden gestionar noticias.' }, 403);
    const payload = await readJson(request, 1_000);
    if (payload.error) return json({ error: payload.error }, 400);
    const status = String(payload.status || '');
    if (!['published', 'archived'].includes(status)) return json({ error: 'El estado de la noticia no es válido.' }, 400);
    const result = await env.DB.prepare("UPDATE news_posts SET status = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(status, adminNewsMatch[1]).run();
    if (!result.meta?.changes) return json({ error: 'No se encontró esa noticia.' }, 404);
    return json({ ok: true });
  }
  if (adminNewsMatch && request.method === 'DELETE') {
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    const user = await currentUser(request, env);
    if (!user) return json({ error: 'Inicia sesión primero.' }, 401);
    if (user.role !== 'admin') return json({ error: 'Solo los administradores pueden gestionar noticias.' }, 403);
    const result = await env.DB.prepare('DELETE FROM news_posts WHERE id = ?').bind(adminNewsMatch[1]).run();
    if (!result.meta?.changes) return json({ error: 'No se encontró esa noticia.' }, 404);
    return json({ ok: true });
  }

  if (url.pathname === '/api/forum/threads' && request.method === 'GET') {
    const { results = [] } = await env.DB.prepare(`SELECT t.id, t.title, t.body, t.author_name AS authorName, t.created_at AS createdAt,
      (SELECT COUNT(*) FROM forum_posts p WHERE p.thread_id = t.id) AS replyCount
      FROM forum_threads t ORDER BY t.created_at DESC LIMIT 50`).all();
    const user = await currentUser(request, env);
    let canCreateThread = false;
    if (user?.minecraftUsername) {
      const today = limaDateKey();
      const createdToday = await env.DB.prepare('SELECT id FROM forum_threads WHERE author_id = ? AND created_day = ? LIMIT 1').bind(user.id, today).first();
      canCreateThread = !createdToday;
    }
    return json({ threads: results, canCreateThread });
  }
  if (url.pathname === '/api/forum/threads' && request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    const user = await currentUser(request, env);
    if (!user) return json({ error: 'Entra con Google para publicar.' }, 401);
    if (!user.minecraftUsername) return json({ error: 'Añade tu nombre de Minecraft desde Mi perfil.' }, 403);
    const payload = await readJson(request, 6_000);
    if (payload.error) return json({ error: payload.error }, 400);
    const title = String(payload.title || '').trim();
    const body = String(payload.body || '').trim();
    if (title.length < 5 || title.length > 100) return json({ error: 'El título debe tener entre 5 y 100 caracteres.' }, 400);
    if (body.length < 10 || body.length > 5_000) return json({ error: 'El mensaje debe tener entre 10 y 5.000 caracteres.' }, 400);
    const createdDay = limaDateKey();
    const alreadyPosted = await env.DB.prepare('SELECT id FROM forum_threads WHERE author_id = ? AND created_day = ? LIMIT 1').bind(user.id, createdDay).first();
    if (alreadyPosted) return json({ error: 'Ya publicaste hoy. Vuelve mañana para crear otro tema.' }, 429);
    const id = crypto.randomUUID();
    try {
      await env.DB.prepare('INSERT INTO forum_threads (id, title, body, author_id, author_name, created_day) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, title, body, user.id, forumName(user), createdDay).run();
    } catch (error) {
      if (/unique|constraint/i.test(String(error?.message || ''))) return json({ error: 'Ya publicaste hoy. Vuelve mañana para crear otro tema.' }, 429);
      throw error;
    }
    return json({ ok: true, id }, 201);
  }
  const threadMatch = url.pathname.match(/^\/api\/forum\/threads\/([0-9a-f-]{36})$/i);
  if (threadMatch && request.method === 'GET') {
    const id = threadMatch[1];
    const thread = await env.DB.prepare(`SELECT id, title, body, author_name AS authorName, created_at AS createdAt
      FROM forum_threads WHERE id = ?`).bind(id).first();
    if (!thread) return json({ error: 'No se encontró ese tema.' }, 404);
    const { results = [] } = await env.DB.prepare(`SELECT id, body, author_name AS authorName, created_at AS createdAt
      FROM forum_posts WHERE thread_id = ? ORDER BY created_at ASC LIMIT 200`).bind(id).all();
    return json({ thread, posts: results });
  }
  const replyMatch = url.pathname.match(/^\/api\/forum\/threads\/([0-9a-f-]{36})\/posts$/i);
  if (replyMatch && request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    const user = await currentUser(request, env);
    if (!user) return json({ error: 'Entra con Google para responder.' }, 401);
    if (!user.minecraftUsername) return json({ error: 'Añade tu nombre de Minecraft desde Mi perfil.' }, 403);
    const threadId = replyMatch[1];
    const exists = await env.DB.prepare('SELECT id FROM forum_threads WHERE id = ?').bind(threadId).first();
    if (!exists) return json({ error: 'No se encontró ese tema.' }, 404);
    const payload = await readJson(request, 4_000);
    if (payload.error) return json({ error: payload.error }, 400);
    const body = String(payload.body || '').trim();
    if (body.length < 2 || body.length > 3_000) return json({ error: 'La respuesta debe tener entre 2 y 3.000 caracteres.' }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO forum_posts (id, thread_id, body, author_id, author_name) VALUES (?, ?, ?, ?, ?)')
      .bind(id, threadId, body, user.id, forumName(user)).run();
    return json({ ok: true, id }, 201);
  }
  if (url.pathname === '/api/providers' && request.method === 'GET') {
    return json(Object.fromEntries(Object.entries(providers).map(([name, config]) => [name, Boolean(env[config.idKey] && env[config.secretKey] && env.SESSION_SECRET)])));
  }
  if (url.pathname === '/api/register' && request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    const ticket = await readRegistrationTicket(request, env);
    if (!ticket) return json({ error: 'La verificación venció. Vuelve a entrar con Google.' }, 401);
    const payload = await readJson(request, 2_000);
    if (payload.error) return json({ error: payload.error }, 400);
    const username = String(payload.minecraftUsername || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) return json({ error: 'Usa de 3 a 16 letras, números o guion bajo.' }, 400);
    const existing = await env.DB.prepare('SELECT id FROM accounts WHERE provider = ? AND subject = ?').bind(ticket.provider, ticket.subject).first();
    const id = existing?.id || crypto.randomUUID();
    try {
      if (existing?.id) {
        await env.DB.prepare('UPDATE accounts SET email = ?, name = ?, role = ?, minecraft_username = ?, minecraft_verified = 0 WHERE id = ?')
          .bind(ticket.email, ticket.name, adminRole(ticket.email, env), username, id).run();
      } else {
        await env.DB.prepare('INSERT INTO accounts (id, provider, subject, email, name, role, minecraft_username, minecraft_verified) VALUES (?, ?, ?, ?, ?, ?, ?, 0)')
          .bind(id, ticket.provider, ticket.subject, ticket.email, ticket.name, adminRole(ticket.email, env), username).run();
      }
    } catch (error) {
      if (/unique|constraint/i.test(String(error?.message || ''))) return json({ error: 'Ese nombre de Minecraft ya está en uso.' }, 409);
      throw error;
    }
    const session = await makeSession(id, env);
    const user = await getPublicUser(env.DB, id);
    const response = json({ user, message: 'Cuenta creada. Tu usuario de Minecraft quedó guardado.' }, 201);
    const headers = new Headers(response.headers);
    headers.append('Set-Cookie', setCookie(cookieNames.session, session, 604800));
    headers.append('Set-Cookie', setCookie(cookieNames.registration, '', 0));
    return new Response(response.body, { status: response.status, headers });
  }
  if (url.pathname === '/api/me' && request.method === 'GET') {
    const session = await readSession(request, env);
    return json({ user: session ? await getPublicUser(env.DB, session.sub) : null });
  }
  if (url.pathname === '/api/profile/avatar') {
    const session = await readSession(request, env);
    if (!session) return json({ error: 'Inicia sesión primero.' }, 401);
    try {
      if (request.method === 'GET') {
        const row = await env.DB.prepare('SELECT avatar_data FROM accounts WHERE id = ?').bind(session.sub).first();
        return json({ avatarData: row?.avatar_data || null });
      }
      if (request.method === 'POST') {
        let payload;
        try { payload = await request.json(); } catch { return json({ error: 'No se pudo enviar. Inténtalo de nuevo.' }, 400); }
        const imageData = payload.imageData;
        if (typeof imageData !== 'string' || imageData.length > avatarMaxLength || !avatarPattern.test(imageData)) return json({ error: 'La foto no es válida o supera el tamaño permitido.' }, 400);
        await env.DB.prepare('UPDATE accounts SET avatar_data = ? WHERE id = ?').bind(imageData, session.sub).run();
        return json({ ok: true });
      }
      if (request.method === 'DELETE') {
        await env.DB.prepare('UPDATE accounts SET avatar_data = NULL WHERE id = ?').bind(session.sub).run();
        return json({ ok: true });
      }
    } catch (error) {
      if (String(error?.message || '').includes('avatar_data')) return json({ error: 'Falta aplicar la actualización de la base de datos para activar las fotos de perfil.' }, 503);
      throw error;
    }
    return json({ error: 'Método no permitido.' }, 405);
  }
  if (url.pathname === '/api/profile/username-availability' && request.method === 'GET') {
    const session = await readSession(request, env);
    if (!session) return json({ error: 'Inicia sesión primero.' }, 401);
    const username = String(url.searchParams.get('username') || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) return json({ available: false, valid: false, message: 'Usa de 3 a 16 letras, números o guion bajo.' });
    const account = await env.DB.prepare('SELECT id FROM accounts WHERE minecraft_username = ? COLLATE NOCASE LIMIT 1').bind(username).first();
    const available = !account || account.id === session.sub;
    return json({ available, valid: true, message: available ? 'Nombre disponible.' : 'Ese nombre ya está ocupado.' });
  }
  if (url.pathname === '/api/profile' && request.method === 'POST') {
    const session = await readSession(request, env);
    if (!session) return json({ error: 'Inicia sesión primero.' }, 401);
    let payload;
    try { payload = await request.json(); } catch { return json({ error: 'No se pudo enviar. Inténtalo de nuevo.' }, 400); }
    const username = String(payload.minecraftUsername || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) return json({ error: 'Usa de 3 a 16 letras, números o guion bajo.' }, 400);
    try {
      await env.DB.prepare('UPDATE accounts SET minecraft_username = ?, minecraft_verified = 0 WHERE id = ?').bind(username, session.sub).run();
    } catch { return json({ error: 'Ese nombre de Minecraft ya está en uso.' }, 409); }
    const user = await getPublicUser(env.DB, session.sub);
    return json({ user, message: 'Nombre guardado. Falta verificar dentro del servidor que la cuenta de Minecraft te pertenece.' });
  }
  if (url.pathname === '/auth/logout' && request.method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': setCookie(cookieNames.session, '', 0) });

  const auth = url.pathname.match(/^\/auth\/(google)$/);
  if (auth && request.method === 'GET') return startOAuth(auth[1], request, env);
  const callback = url.pathname.match(/^\/auth\/(google)\/callback$/);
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
    } catch (error) {
      console.error(`[CTG Worker] ${url.pathname}: ${error instanceof Error ? error.message : String(error)}`);
      if (url.pathname.startsWith('/auth/')) return redirect('/?auth=failed');
      return json({ error: 'Ocurrió un error al procesar la solicitud.' }, 500);
    }
  },
};

// Netlify sunucu fonksiyonu: Google oturumunu kalıcı yapar.
//
//   GET  /api/auth/start     → Google giriş sayfasına yönlendirir
//   GET  /api/auth/callback  → Google'dan dönüşte kodu anahtara çevirir, şifreli çereze yazar
//   POST /api/auth/refresh   → çerezdeki anahtarla yeni (1 saatlik) erişim anahtarı alır
//   POST /api/auth/logout    → Google iznini geri alır, çerezi siler
//
// Gerekli ortam değişkeni (Netlify → Site configuration → Environment variables):
//   GOOGLE_CLIENT_SECRET = Google Cloud'daki "İstemci gizli anahtarı"
//
// Uzun ömürlü Google anahtarı (refresh token) hiçbir yerde açık olarak saklanmaz:
// gizli anahtardan türetilen bir anahtarla AES-GCM ile şifrelenip yalnızca senin
// cihazındaki, JavaScript'in okuyamadığı (HttpOnly) bir çerezde durur.

import { GOOGLE_CLIENT_ID } from '../../js/config.js';

const SCOPES = 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/tasks';
const RT_COOKIE = 'tk_rt';
const STATE_COOKIE = 'tk_st';
const YEAR = 60 * 60 * 24 * 365;
const te = new TextEncoder();
const td = new TextDecoder();

// ---------- Şifreleme ----------
const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function aesKey(secret) {
  const base = await crypto.subtle.importKey('raw', te.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: te.encode('takvimim-oturum'), info: te.encode('refresh-token') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}
export async function seal(text, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), te.encode(text));
  return `${b64u(iv)}.${b64u(ct)}`;
}
export async function unseal(value, secret) {
  const [iv, ct] = value.split('.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await aesKey(secret), unb64u(ct));
  return td.decode(pt);
}

// ---------- Yardımcılar ----------
function readCookie(req, name) {
  for (const part of (req.headers.get('cookie') || '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}
const cookie = (name, value, maxAge, sameSite = 'Strict') =>
  `${name}=${value}; Path=/api/auth; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=${maxAge}`;

function json(body, status = 200, cookies = []) {
  const h = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  cookies.forEach(c => h.append('Set-Cookie', c));
  return new Response(JSON.stringify(body), { status, headers: h });
}
function redirect(location, cookies = []) {
  const h = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  cookies.forEach(c => h.append('Set-Cookie', c));
  return new Response(null, { status: 302, headers: h });
}
const back = (origin, params) => `${origin}/?${new URLSearchParams(params)}`;

async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, data };
}

const env = name => globalThis.Netlify?.env?.get?.(name) ?? globalThis.process?.env?.[name];

// ---------- Ana fonksiyon ----------
export default async function handler(req, context) {
  const url = new URL(req.url);
  const origin = url.origin;
  const action = context?.params?.action || url.pathname.split('/').pop();
  const secret = env('GOOGLE_CLIENT_SECRET');
  const clientId = env('GOOGLE_CLIENT_ID') || GOOGLE_CLIENT_ID;

  if (!secret) {
    const msg = 'Sunucuda GOOGLE_CLIENT_SECRET ortam değişkeni ayarlı değil.';
    return req.method === 'GET' ? redirect(back(origin, { auth: 'error', msg })) : json({ error: msg }, 500);
  }

  // 1) Girişi başlat: Google'a yönlendir
  if (action === 'start' && req.method === 'GET') {
    const state = b64u(crypto.getRandomValues(new Uint8Array(24)));
    const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    google.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${origin}/api/auth/callback`,
      response_type: 'code',
      scope: SCOPES,
      access_type: 'offline',  // uzun ömürlü anahtar (refresh token) iste
      prompt: 'consent',       // her cihazda yeni anahtar verilsin
      include_granted_scopes: 'true',
      state,
    }).toString();
    // Google'dan dönüş üst düzey bir yönlendirme olduğu için bu çerez "Lax" olmalı
    return redirect(google.toString(), [cookie(STATE_COOKIE, state, 600, 'Lax')]);
  }

  // 2) Google'dan dönüş
  if (action === 'callback' && req.method === 'GET') {
    const clearState = cookie(STATE_COOKIE, '', 0, 'Lax');
    const fail = msg => redirect(back(origin, { auth: 'error', msg }), [clearState]);
    if (url.searchParams.get('error')) return fail(url.searchParams.get('error') === 'access_denied' ? 'Google izni verilmedi.' : 'Google girişi iptal edildi.');
    const state = url.searchParams.get('state');
    if (!state || state !== readCookie(req, STATE_COOKIE)) return fail('Giriş oturumu zaman aşımına uğradı, tekrar dene.');
    const { ok, data } = await tokenRequest({
      code: url.searchParams.get('code') || '',
      client_id: clientId,
      client_secret: secret,
      redirect_uri: `${origin}/api/auth/callback`,
      grant_type: 'authorization_code',
    });
    if (!ok) return fail(`Google anahtarı alınamadı: ${data.error_description || data.error || 'bilinmeyen hata'}`);
    const granted = (data.scope || '').split(' ');
    if (!SCOPES.split(' ').every(s => granted.includes(s))) return fail('Takvim ve Görevler izinlerinin ikisini de işaretlemen gerekiyor.');
    if (!data.refresh_token) return fail('Google uzun ömürlü anahtar vermedi. Tekrar bağlanmayı dene.');
    return redirect(back(origin, { auth: 'ok' }), [clearState, cookie(RT_COOKIE, await seal(data.refresh_token, secret), YEAR)]);
  }

  // Aşağıdakiler yalnızca uygulamanın kendisinden gelen POST istekleri
  if (req.method !== 'POST') return json({ error: 'Desteklenmeyen istek' }, 405);
  const reqOrigin = req.headers.get('origin');
  if ((reqOrigin && reqOrigin !== origin) || req.headers.get('x-takvimim') !== '1') return json({ error: 'İzin verilmeyen istek' }, 403);

  // 3) Erişim anahtarını yenile
  if (action === 'refresh') {
    const sealed = readCookie(req, RT_COOKIE);
    if (!sealed) return json({ error: 'no_session' }, 401);
    let refreshToken;
    try { refreshToken = await unseal(sealed, secret); } catch { return json({ error: 'no_session' }, 401, [cookie(RT_COOKIE, '', 0)]); }
    const { ok, data } = await tokenRequest({ refresh_token: refreshToken, client_id: clientId, client_secret: secret, grant_type: 'refresh_token' });
    if (!ok) {
      if (data.error === 'invalid_grant') return json({ error: 'no_session' }, 401, [cookie(RT_COOKIE, '', 0)]); // izin geri alınmış / süresi dolmuş
      return json({ error: data.error_description || data.error || 'Google’a ulaşılamadı' }, 502);
    }
    // Çerezin ömrünü her kullanımda uzat
    return json({ access_token: data.access_token, expires_in: data.expires_in }, 200, [cookie(RT_COOKIE, sealed, YEAR)]);
  }

  // 4) Çıkış
  if (action === 'logout') {
    const sealed = readCookie(req, RT_COOKIE);
    if (sealed) {
      try {
        const rt = await unseal(sealed, secret);
        await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(rt)}`, { method: 'POST' });
      } catch { /* zaten geçersiz */ }
    }
    return json({ ok: true }, 200, [cookie(RT_COOKIE, '', 0)]);
  }

  return json({ error: 'Bilinmeyen işlem' }, 404);
}

export const config = { path: '/api/auth/:action' };

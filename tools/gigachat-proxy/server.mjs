#!/usr/bin/env node
/**
 * Локальный прокси GigaChat для Figma-плагина «Швейцар».
 *
 * Зачем: UI-iframe Figma имеет Origin: null → CORS; сертификаты НУЦ Минцифры
 * часто не доверены браузеру/Chromium Figma → TLS fail. Прокси на loopback
 * снимает оба ограничения и не светит ключ в чужой сети.
 *
 * Запуск:
 *   node tools/gigachat-proxy/server.mjs
 *   PORT=8787 node tools/gigachat-proxy/server.mjs
 *
 * Переменные:
 *   PORT                     — порт (по умолчанию 8787)
 *   HOST                     — bind (по умолчанию 127.0.0.1; URL для плагина — http://localhost:PORT)
 *   GIGACHAT_API_BASE        — https://api.giga.chat/v1
 *   GIGACHAT_OAUTH_URL       — https://ngw.devices.sberbank.ru:9443/api/v2/oauth
 *   NODE_EXTRA_CA_CERTS      — путь к PEM (по умолчанию ./certs/*.pem объединяются)
 *   GIGACHAT_TLS_INSECURE=1  — только отладка: отключить проверку TLS (не рекомендуется)
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_BASE = `http://localhost:${PORT}`;
const API_BASE = (process.env.GIGACHAT_API_BASE || 'https://api.giga.chat/v1').replace(/\/+$/, '');
const OAUTH_URL =
  process.env.GIGACHAT_OAUTH_URL || 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth';
const TLS_INSECURE = process.env.GIGACHAT_TLS_INSECURE === '1';

const certDir = path.join(__dirname, 'certs');
const caFiles = ['russian_trusted_root_ca.pem', 'russian_trusted_sub_ca.pem']
  .map((name) => path.join(certDir, name))
  .filter((p) => fs.existsSync(p));

if (!process.env.NODE_EXTRA_CA_CERTS && caFiles.length) {
  // Node не принимает несколько файлов в NODE_EXTRA_CA_CERTS — склеиваем во временный.
  const bundle = path.join(certDir, '_bundle.pem');
  fs.writeFileSync(bundle, caFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n'));
  process.env.NODE_EXTRA_CA_CERTS = bundle;
}

const httpsAgent = new https.Agent({
  ca: caFiles.length ? caFiles.map((f) => fs.readFileSync(f)) : undefined,
  rejectUnauthorized: !TLS_INSECURE,
});

/** @type {Map<string, { token: string, expiresAt: number }>} */
const tokenCache = new Map();

/**
 * CORS для Figma UI-iframe: Origin часто строка "null".
 * Chrome Private Network Access к loopback требует Allow-Private-Network на preflight.
 * @param {import('node:http').ServerResponse} res
 * @param {import('node:http').IncomingMessage} [req]
 */
function cors(res, req) {
  const origin = req?.headers?.origin;
  // null / отсутствует — типичный Figma plugin iframe; иначе отражаем localhost-origin.
  if (!origin || origin === 'null') {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, Accept, X-GigaChat-Credentials, X-GigaChat-Scope',
  );
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function sendJson(res, status, body, req) {
  cors(res, req);
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function normalizeBasic(credentials) {
  const trimmed = String(credentials || '').trim();
  if (trimmed.toLowerCase().startsWith('basic ')) return trimmed.slice(6).trim();
  return trimmed;
}

function httpsRequest(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method,
        headers,
        agent: httpsAgent,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          let data;
          try {
            data = text ? JSON.parse(text) : {};
          } catch {
            data = { raw: text.slice(0, 500) };
          }
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data, text });
        });
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function getAccessToken(credentials, scope) {
  const key = `${normalizeBasic(credentials)}::${scope}`;
  const cached = tokenCache.get(key);
  const now = Date.now();
  if (cached && cached.expiresAt > now + 60_000) {
    return cached.token;
  }

  const body = `scope=${encodeURIComponent(scope)}`;
  const result = await httpsRequest(OAUTH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      RqUID: randomUUID(),
      Authorization: `Basic ${normalizeBasic(credentials)}`,
      'Content-Length': Buffer.byteLength(body),
    },
    body,
  });

  if (!result.ok || !result.data?.access_token) {
    const err = new Error(
      `OAuth ${result.status}: ${result.data?.message || result.text?.slice(0, 300) || 'fail'}`,
    );
    err.status = result.status;
    throw err;
  }

  const expiresAt =
    typeof result.data.expires_at === 'number'
      ? result.data.expires_at
      : now + 25 * 60 * 1000;
  tokenCache.set(key, { token: result.data.access_token, expiresAt });
  return result.data.access_token;
}

async function handleChat(req, res) {
  const raw = await readBody(req);
  let payload;
  try {
    payload = JSON.parse(raw.toString('utf8') || '{}');
  } catch {
    return sendJson(res, 400, { error: 'invalid_json' }, req);
  }

  const credentials = payload.credentials || req.headers['x-gigachat-credentials'];
  const scope = payload.scope || req.headers['x-gigachat-scope'] || 'GIGACHAT_API_PERS';
  if (!credentials) return sendJson(res, 400, { error: 'missing_credentials' }, req);

  let token;
  try {
    token = await getAccessToken(credentials, scope);
  } catch (error) {
    return sendJson(
      res,
      error.status || 502,
      {
        error: 'oauth_failed',
        message: error instanceof Error ? error.message : String(error),
      },
      req,
    );
  }

  const upstreamBody = {
    model: payload.model || 'GigaChat-2-Pro',
    messages: payload.messages || [],
    stream: false,
  };
  if (payload.temperature != null) upstreamBody.temperature = payload.temperature;
  if (payload.max_tokens != null) upstreamBody.max_tokens = payload.max_tokens;
  if (payload.response_format) upstreamBody.response_format = payload.response_format;

  const bodyStr = JSON.stringify(upstreamBody);
  const result = await httpsRequest(`${API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'Content-Length': Buffer.byteLength(bodyStr),
    },
    body: bodyStr,
  });

  return sendJson(res, result.status, result.data, req);
}

async function handleFiles(req, res) {
  // Проксируем multipart как есть, но подставляем Bearer.
  // Клиент кладёт credentials/scope полями формы.
  const contentType = req.headers['content-type'] || '';
  const raw = await readBody(req);

  // Грубый разбор credentials из multipart без полной библиотеки:
  const textHead = raw.toString('binary');
  const credMatch = textHead.match(/name="credentials"\r\n\r\n([^\r\n]+)/);
  const scopeMatch = textHead.match(/name="scope"\r\n\r\n([^\r\n]+)/);
  const credentials =
    credMatch?.[1] || req.headers['x-gigachat-credentials'] || process.env.GIGACHAT_CREDENTIALS;
  const scope = scopeMatch?.[1] || req.headers['x-gigachat-scope'] || 'GIGACHAT_API_PERS';
  if (!credentials) return sendJson(res, 400, { error: 'missing_credentials' }, req);

  let token;
  try {
    token = await getAccessToken(credentials, scope);
  } catch (error) {
    return sendJson(
      res,
      error.status || 502,
      {
        error: 'oauth_failed',
        message: error instanceof Error ? error.message : String(error),
      },
      req,
    );
  }

  // Удаляем поля credentials/scope из multipart перед upstream — они не нужны GigaChat.
  // Если удаление сложно, upstream обычно игнорирует лишние поля; оставляем как есть.

  const result = await new Promise((resolve, reject) => {
    const u = new URL(`${API_BASE}/files`);
    const upstream = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': contentType,
          'Content-Length': raw.length,
        },
        agent: httpsAgent,
      },
      (upRes) => {
        const chunks = [];
        upRes.on('data', (c) => chunks.push(c));
        upRes.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          let data;
          try {
            data = text ? JSON.parse(text) : {};
          } catch {
            data = { raw: text.slice(0, 500) };
          }
          resolve({ status: upRes.statusCode || 502, data });
        });
      },
    );
    upstream.on('error', reject);
    upstream.write(raw);
    upstream.end();
  });

  return sendJson(res, result.status, result.data, req);
}

const server = http.createServer(async (req, res) => {
  cors(res, req);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', PUBLIC_BASE);

  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(
        res,
        200,
        {
          ok: true,
          url: PUBLIC_BASE,
          bind: `${HOST}:${PORT}`,
          apiBase: API_BASE,
          caFiles: caFiles.map((f) => path.basename(f)),
          tlsInsecure: TLS_INSECURE,
        },
        req,
      );
    }

    if (req.method === 'POST' && url.pathname === '/v1/chat') {
      return await handleChat(req, res);
    }

    if (req.method === 'POST' && url.pathname === '/v1/files') {
      return await handleFiles(req, res);
    }

    return sendJson(res, 404, { error: 'not_found', path: url.pathname }, req);
  } catch (error) {
    return sendJson(
      res,
      500,
      {
        error: 'proxy_error',
        message: error instanceof Error ? error.message : String(error),
      },
      req,
    );
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[gigachat-proxy] ${PUBLIC_BASE} (bind ${HOST}:${PORT})`);
  console.log(`[gigachat-proxy] API ${API_BASE}`);
  console.log(
    `[gigachat-proxy] CA: ${caFiles.length ? caFiles.map((f) => path.basename(f)).join(', ') : 'system / NODE_EXTRA_CA_CERTS'}`,
  );
  if (TLS_INSECURE) console.warn('[gigachat-proxy] TLS verification DISABLED');
});

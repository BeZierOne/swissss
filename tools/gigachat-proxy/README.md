# GigaChat proxy (loopback)

Локальный Node-прокси для плагина «Швейцар». Нужен, потому что:

1. **CORS** — iframe плагина Figma имеет `Origin: null`; GigaChat API не отдаёт `Access-Control-Allow-Origin: *`.
2. **Сертификаты НУЦ Минцифры** — `ngw.devices.sberbank.ru` и `api.giga.chat` выданы Russian Trusted CA; без корневого/промежуточного сертификата TLS падает. В Chromium Figma их часто нет.
3. **Ключ** — лучше не звать OAuth напрямую из UI (ключ в каждом запросе + preflight).

## Запуск

Из корня репозитория:

```bash
node tools/gigachat-proxy/server.mjs
# или: npm run gigachat-proxy
```

По умолчанию плагин ходит на **`http://localhost:8787`** (так же в `manifest.json` → `devAllowedDomains`). Сервер bind’ится на `127.0.0.1` (переопределение: `HOST=`).

Проверка:

```bash
curl http://localhost:8787/health
```

## Эндпоинты

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/health` | Статус и список CA |
| POST | `/v1/chat` | OAuth + `chat/completions` |
| POST | `/v1/files` | OAuth + загрузка файла (multipart) |

Тело `/v1/chat` (JSON):

```json
{
  "credentials": "<Authorization key без префикса Basic>",
  "scope": "GIGACHAT_API_PERS",
  "model": "GigaChat-2-Pro",
  "messages": [{ "role": "user", "content": "привет" }],
  "response_format": { "type": "json_schema", "schema": {}, "strict": true }
}
```

Ключ в репозиторий не кладётся. В плагине он хранится в `figma.clientStorage`.

## CORS

Прокси отвечает на preflight (`OPTIONS`) и обычные запросы:

- `Access-Control-Allow-Origin: *` при `Origin: null` / без Origin (Figma iframe);
- отражение `http://localhost` / `http://127.0.0.1` при таких Origin;
- `Access-Control-Allow-Private-Network: true` (Chrome PNA к loopback).

## Сертификаты

В `certs/` лежат публичные PEM НУЦ Минцифры (не секреты). Прокси склеивает их и выставляет `NODE_EXTRA_CA_CERTS`.

Обновить вручную:

```bash
curl -fsSL "https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt" -o tools/gigachat-proxy/certs/russian_trusted_root_ca.pem
curl -fsSL "https://gu-st.ru/content/lending/russian_trusted_sub_ca_pem.crt" -o tools/gigachat-proxy/certs/russian_trusted_sub_ca.pem
```

Только для отладки: `GIGACHAT_TLS_INSECURE=1` (не рекомендуется).

## Безопасность

- Слушает только `127.0.0.1` (или `HOST`).
- Не публикуйте порт наружу.
- Текст и скриншоты, ушедшие через прокси, всё равно попадают в облако GigaChat — в плагине нужен явный opt-in.

## Ограничения

- Без ключа заказчика реальный вызов API здесь не проверяется.
- Прямой `transport: direct` из iframe, скорее всего, не заработает (CORS/TLS) — оставлен как эксперимент.
- Миграция URL: целевой `https://api.giga.chat`; старый `gigachat.devices.sberbank.ru` отключают с 25.12.2026.
- В манифесте Figma `http://127.0.0.1` в `allowedDomains` **невалиден**; используйте `devAllowedDomains: ["http://localhost:8787"]`.

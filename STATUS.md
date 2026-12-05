# STATUS — Швейцар

## UI

shadcn/ui + Tailwind + Radix, без CDN. Язык: русский. Три шага: формат → материалы → варианты.

## Этапы 1–3 и UX / сетки

Выполнены (PR #1–#6 и ветки сеток). Сборка Windows-совместима (`scripts/clean.mjs`).

## GigaChat — опциональный LLM

**Статус:** реализовано в коде (ветка `cursor/gigachat-content-llm-bf16`).  
Реальный вызов API **не проверен** в этой среде (нет ключа заказчика). Есть mock/dry-run.

### Исследование API

- OAuth: `POST https://ngw.devices.sberbank.ru:9443/api/v2/oauth`, header `Authorization: Basic <key>`, `RqUID`, scope `GIGACHAT_API_PERS` (или B2B/CORP). Токен ~30 мин.
- Chat: `POST https://api.giga.chat/v1/chat/completions` (целевой URL; старый `gigachat.devices.sberbank.ru` отключают с 25.12.2026).
- Файлы/картинки: `POST /v1/files` (`purpose=general`), далее `attachments: [fileId]` в messages. До 1 изображения на message, до 10 на запрос.
- Structured output: `response_format: { type: "json_schema", schema, strict }`.
- Модели: `GigaChat-2`, `GigaChat-2-Pro` (дефолт в плагине), `GigaChat-2-Max`, …
- Сертификаты: цепочка **Russian Trusted CA (Минцифры)** — без корневого/sub CA TLS падает в Node/браузере без доверия.
- **CORS / Figma iframe:** Origin `null` → прямой fetch из UI почти наверняка блокируется. SDK официально предупреждает про браузер.

### Решение

- Слой провайдера `src/core/llm` (интерфейс, GigaChat, Mock), строгий JSON + zod, таймауты, лимит текста, без секретов в git.
- Ключ и opt-in «Разрешить отправку» → `figma.clientStorage` (по умолчанию выкл.).
- Локальный прокси `tools/gigachat-proxy` (CORS `*`, CA в `certs/`, loopback 127.0.0.1:8787).
- Manifest: минимальные `allowedDomains` + `reasoning` + `devAllowedDomains` для localhost.
- UI: Разметить / Проверить / Оценить; предложение разметки принять|отклонить; LLM-score только как soft-hint сортировки.

### Freemium PERS (доки + live `/balance`)

| Пул | Токены | Срок | Потоки |
|---|---|---|---|
| Lite `GigaChat`/`GigaChat-2` | 250 000 000 | 12 мес. | 1 |
| Pro `GigaChat-Pro`/`GigaChat-2-Pro` | 40 000 000 | 12 мес. | 1 |
| Max | 25 000 000 | 12 мес. | 1 |
| Ultra `GigaChat-3-Ultra` | 50 000 000 | 12 мес. | 1 |

Замер главы ~2900 знаков (Pro): разметка ≈1500 ток., проверка ≈900, критика без картинки ≈280, с картинкой ≈600. На Pro-пул — десятки тысяч вызовов. В UI — счётчик токенов сессии; кэш одинаковых запросов; укороченные промпты.

### Команды

```bash
npm install
npm run build
npm test
npm run typecheck
npm run gigachat-proxy
```

### Проверка у заказчика

1. Получить Authorization key в кабинете GigaChat.
2. `npm run gigachat-proxy`
3. В плагине включить согласие, вставить ключ, транспорт «прокси».
4. Mock — без ключа; затем реальный вызов трёх кнопок.

### Перенесено / не в этом PR

- Импорт референса PDF/фреймов (этап 4)
- Locks, история, словарь команд (этап 5)
- Хостинг прокси не на loopback (не нужен для MVP)

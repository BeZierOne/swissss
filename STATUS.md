# STATUS — Швейцар

## UI-библиотека (решение)

**shadcn/ui** (New York) на Tailwind 3 + Radix. Компоненты вендорятся в репозитории. Шрифт IBM Plex Sans и Lucide — из npm, без CDN. Сборка Vite + singlefile совместима с iframe Figma. Светлая/тёмная тема через `figma-light` / `figma-dark`.

## Этап 1 — рабочий каркас

**Статус:** выполнен (PR #1).

- Каркас TS / React / Vite / esbuild / Vitest / Zod
- Импорт выделения и файлов, список материалов (RU)
- Ядро: `schema`, `units`, `content`

## Этап 2 — первая реальная полоса

**Статус:** выполнен в коде + частичная проверка через Figma MCP (PR #2).

### Сделано

- Пресеты сеток (18 шт.), геометрия модулей, span, overlap
- Пресет `swiss-editorial` с **PT Sans** (fallback Inter/Roboto)
- Измерение текста: эвристика + адаптер Figma (`textAutoResize=HEIGHT`, кэш, fallback)
- При online-плагине UI вызывает `MEASURE_TEXT_BATCH` перед генерацией
- Генерация нескольких валидных вариантов + scoring
- SVG-превью и PNG через `exportAsync` (временный фрейм удаляется)
- Экспорт нативных слоёв; метаданные через `setSharedPluginData('swissss', …)`
- Синтетические фикстуры; 17 юнит-тестов

### Проверка Figma MCP (2026-03-05)

Файл заказчика [`g6CPNizIvyvLviT3JbGHvU`](https://www.figma.com/design/g6CPNizIvyvLviT3JbGHvU/Swissss) — **чтение OK**, **запись через MCP запрещена** (seat/Full gate). Результаты рендера оставлены в отдельном файле команды:

- [Swissss · MCP verify](https://www.figma.com/design/aLUmib4M5U1HjrTdGOzcy5) · страница `Swissss · MCP verify · этап 2`

| Проверка | Результат |
|---|---|
| Загрузка PT Sans Regular/Bold | OK (без fallback) |
| `textAutoResize=HEIGHT` + удаление temp-узлов | OK, leftovers = [] |
| Рендер frame/text/rectangle + image fill | OK, 3 варианта A4 |
| Размер A4 ≈ 595.28×841.89 | OK (float canvas) |
| `setPluginData` | **недоступен** в MCP host |
| `setSharedPluginData('swissss', …)` | OK — адаптер переведён |
| Запуск самого плагина (manifest UI) | **не проверено** (MCP не хостит plugin) |
| Запись страницы в файл заказчика | **не удалось** (seat) |

### Не проверено вручную в Figma Desktop

- Import plugin from manifest и полный UI-сценарий
- `clientStorage` / повторное открытие проекта
- Физический PDF-экспорт A4 из Figma

### Команды проверки

```bash
npm install
npm run build
npm test
```

Скрипт `build` очищает `dist` через `node scripts/clean.mjs` (`fs.rmSync`) — без `rm -rf`, чтобы работать на Windows.

## Этап 3+

Не начат: пагинация, референс PDF/Figma, locks, словарь команд, стабилизация.

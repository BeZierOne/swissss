# STATUS — Швейцар

## UI-библиотека (решение)

**shadcn/ui** (New York) на Tailwind 3 + Radix. Компоненты вендорятся в репозитории. Шрифт IBM Plex Sans и Lucide — из npm, без CDN. Сборка Vite + singlefile совместима с iframe Figma. Светлая/тёмная тема через `figma-light` / `figma-dark`.

## Этап 1 — рабочий каркас

**Статус:** выполнен (PR этапа 1).

- Каркас TS / React / Vite / esbuild / Vitest / Zod
- Импорт выделения и файлов, список материалов (RU)
- Ядро: `schema`, `units`, `content`

## Этап 2 — первая реальная полоса

**Статус:** реализован в коде; `npm install` / `build` / `test` — целевая гарантия агента.

### Сделано

- Пресеты сеток (18 шт.), геометрия модулей, span, overlap
- Пресет `swiss-editorial`, стили heading/body/caption
- Измерение текста: эвристика для тестов/UI + адаптер Figma (`textAutoResize=HEIGHT`, кэш, fallback шрифтов)
- Генерация нескольких валидных вариантов полосы (beam/patterns, scoring, diversify)
- SVG-превью по LayoutBlock и PNG через `exportAsync` (временный фрейм удаляется)
- Экспорт нативных слоёв (frame / text / rectangle + image fill)
- Синтетические фикстуры в `fixtures/`
- Юнит-тесты ядра, включая сценарий «заголовок + 2–3k текста + 3 фото → ≥2 варианта»

### Не проверено вручную

- Открытие плагина в **Figma Desktop** (Desktop в среде агента нет)
- Реальное измерение через `figma.loadFontAsync` / временные text-ноды
- Визуальный экспорт слоёв и PNG-превью внутри Figma
- Сверка физического размера A4 при PDF-экспорте из Figma
- Figma MCP: полноценный прогон плагина через MCP недоступен (нет Desktop plugin host); MCP пригоден для файлов Design, не для sandbox-плагина

### Команды проверки

```bash
npm install
npm run build
npm test
```

## Этап 3+

Не начат: пагинация, референс PDF/Figma, locks, словарь команд, стабилизация.

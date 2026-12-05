# STATUS — Швейцар

## Этап 1 — рабочий каркас

**Статус:** реализован в коде (сборка и юнит-тесты).

### Сделано

- Каркас TypeScript / React / Vite / esbuild / Vitest / Zod
- `manifest.json`, UI iframe, plugin main
- UI на **shadcn/ui + Tailwind + Radix** (локальные ресурсы, без CDN)
- Светлая/тёмная тема под классы Figma
- Импорт выделения и файлов, список материалов (RU)
- Чистые модули: `schema`, `units`, `content`
- Сообщения UI↔main с `requestId`
- README с установкой и импортом

### UI-библиотека (решение)

Выбран **shadcn/ui** (компоненты в `src/ui/components/ui`) на Tailwind 3 и Radix. Сборка Vite + `vite-plugin-singlefile` совместима с iframe Figma. Шрифт IBM Plex Sans и Lucide — из npm.

### Не проверено вручную

- Открытие в **Figma Desktop** (в среде агента Desktop нет)
- Фактический импорт выделения и изображений внутри Figma
- Визуальная проверка светлой/тёмной темы в iframe Figma

### Команды проверки

```bash
npm install
npm run build
npm test
```

## Этап 2+

Не начат в этой ветке.

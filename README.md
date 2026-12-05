# Швейцар

Локальный Figma-плагин для алгоритмической редакционной вёрстки книг, журналов и альбомов. Основной движок автономен: без нейросетей, серверов и ключей API.

## UI

Интерфейс плагина собран на **shadcn/ui** (стиль New York) + **Tailwind CSS** + **Radix UI**, React 18 и Vite. Компоненты (Button, Tabs, ScrollArea, Badge, Separator, Label, Textarea) лежат в репозитории; CLI shadcn использован как контракт (`components.json`), без загрузки с CDN.

- Шрифт: `@fontsource/ibm-plex-sans` (локальные файлы из npm)
- Иконки: `lucide-react` (локально)
- Темы: светлая/тёмная через классы Figma `figma-light` / `figma-dark` и CSS-переменные shadcn
- Сборка UI — один HTML (`vite-plugin-singlefile`) для iframe плагина

## Требования

- Node.js 20+
- Figma Desktop для запуска плагина

## Установка и сборка

```bash
npm install
npm run build
npm test
```

Артефакты: `dist/index.html` (UI), `dist/main.js` (sandbox), входная точка — `manifest.json`.

Дополнительно: `npm run typecheck`, `npm run test:watch`.

## Импорт в Figma Desktop

1. `npm run build`
2. Figma Desktop → Plugins → Development → Import plugin from manifest…
3. Выберите файл `manifest.json` в корне репозитория
4. Запустите «Швейцар»

Окно ~360×640, адаптивно под узкую колонку плагина.

## Этап 1 — что умеет каркас

- Связь UI ↔ main (типизированные сообщения)
- Импорт выделения (текст и растровые fills)
- Импорт TXT/Markdown и JPG/PNG/WebP из файловой системы UI
- Список материалов, сводка, черновик главы в чистом ядре
- Юнит-тесты ядра (`units`, `content`, `schema`, `base64`)

Генерация полос, измерение текста в Figma, превью и экспорт слоёв — этап 2.

## Проверка без Figma Desktop

```bash
npm install
npm run build
npm test
```

Эти команды гарантируются в CI/агенте. Открытие плагина в Desktop нужно проверить вручную (см. STATUS.md).

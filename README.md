# Швейцар

Локальный Figma-плагин для алгоритмической редакционной вёрстки книг, журналов и альбомов. Основной движок автономен: без нейросетей, серверов и ключей API.

## UI

Интерфейс плагина собран на **shadcn/ui** (стиль New York) + **Tailwind CSS** + **Radix UI**, React 18 и Vite. Компоненты лежат в `src/ui/components/ui`; контракт — `components.json`. CDN не используется.

- Шрифт UI: `@fontsource/ibm-plex-sans` (npm)
- Гарнитура вёрстки по умолчанию: **PT Sans** (с fallback Inter/Roboto в адаптере)
- Иконки: `lucide-react` (npm)
- Темы: `figma-light` / `figma-dark` + CSS-переменные shadcn
- Сборка UI — один HTML (`vite-plugin-singlefile`) для iframe

## Требования

- Node.js 20+
- Figma Desktop для запуска плагина

## Установка и сборка

```bash
npm install
npm run build
npm test
```

Артефакты: `dist/index.html`, `dist/main.js`, вход — `manifest.json`.

Дополнительно: `npm run typecheck`, `npm run test:watch`, `npm run fixtures`.

## Импорт в Figma Desktop

1. `npm run build`
2. Plugins → Development → Import plugin from manifest…
3. Укажите `manifest.json` в корне репозитория
4. Запустите «Швейцар»

### Ручная проверка этапа 2

1. Откройте плагин в Desktop.
2. Вкладка **Импорт** → «Загрузить демо (текст + 3 фото)» или свои файлы.
3. Вкладка **Полоса** → «Сверстать полосу» — при online плагин измеряет текст через временные text-ноды Figma; должно появиться ≥2 варианта и SVG-превью.
4. «Экспорт в Figma» — нативные фреймы A4 (≈595.28×841.89), текст, прямоугольники с image fill; метаданные в `sharedPluginData` namespace `swissss`.
5. Опционально «PNG из Figma» — точное превью через `exportAsync` (временный фрейм удаляется).

## Этапы

| Этап | Содержание |
|---|---|
| 1 | Каркас, импорт материалов, shadcn UI |
| 2 | Сетки, измерение текста, варианты полосы, превью, экспорт |
| 3+ | Многостраничность, референс, итерации — ещё не реализованы |

## Фикстуры

`fixtures/` — синтетические данные без фактов о реальных объектах:

- `sample-chapter.txt` — русский текст ~2000–3000 символов
- `images/plate-01..03.png` — абстрактные пластины
- `captions.json` — подписи к изображениям

## Проверка без Figma Desktop

```bash
npm install
npm run build
npm test
```

Юнит-тесты покрывают чистое ядро. Частичная проверка адаптеров через Figma MCP описана в `STATUS.md` (шрифты, measure, A4-рендер). Сам плагин через MCP не запускается — нужна Figma Desktop.

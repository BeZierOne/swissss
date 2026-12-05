import { useEffect, useMemo, useState } from 'react';
import { FileImage, FileText, Loader2, RefreshCw, Upload } from 'lucide-react';
import type { Asset, ImportedMaterial } from '@core/schema';
import { createId } from '@core/schema';
import { materialsToChapter, parsePlainText, summarizeMaterials } from '@core/content';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { createRequestId, requestFromPlugin, startPluginBridge } from './plugin-bridge';

function syncFigmaTheme(): void {
  const root = document.documentElement;
  const isDark =
    root.classList.contains('figma-dark') ||
    (!root.classList.contains('figma-light') &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', isDark);
}

export function App() {
  const [materials, setMaterials] = useState<ImportedMaterial[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [status, setStatus] = useState('Готов к работе');
  const [busy, setBusy] = useState(false);
  const [manualText, setManualText] = useState('');
  const [pluginOnline, setPluginOnline] = useState(false);

  useEffect(() => {
    const stop = startPluginBridge();
    syncFigmaTheme();
    const observer = new MutationObserver(syncFigmaTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', syncFigmaTheme);

    void requestFromPlugin({
      type: 'PING',
      requestId: createRequestId('ping'),
    })
      .then((res) => {
        if (res.type !== 'PONG') throw new Error('Неожиданный ответ');
        setPluginOnline(true);
        setStatus(`Связь с ${res.pluginName}`);
      })
      .catch(() => {
        setPluginOnline(false);
        setStatus('Нет ответа от main (откройте плагин из Figma Desktop)');
      });

    return () => {
      stop();
      observer.disconnect();
      media.removeEventListener('change', syncFigmaTheme);
    };
  }, []);

  const summary = useMemo(() => summarizeMaterials(materials), [materials]);

  async function importSelection() {
    setBusy(true);
    setStatus('Читаю выделение…');
    try {
      const result = await requestFromPlugin({
        type: 'IMPORT_SELECTION',
        requestId: createRequestId('sel'),
      });
      if (result.type !== 'IMPORT_SELECTION_RESULT') {
        throw new Error('Неожиданный ответ импорта');
      }
      setMaterials((prev) => [...prev, ...result.materials]);
      setAssets((prev) => [...prev, ...result.assets]);
      setStatus(`Добавлено из выделения: ${result.materials.length}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка импорта');
    } finally {
      setBusy(false);
    }
  }

  function addManualText() {
    const parsed = parsePlainText(manualText, 'Импортированный текст');
    if (!parsed.paragraphs.length && !manualText.trim()) {
      setStatus('Вставьте текст');
      return;
    }
    const next: ImportedMaterial[] = [];
    if (parsed.title && parsed.title !== 'Импортированный текст') {
      next.push({
        kind: 'text',
        id: createId('txt'),
        name: 'Заголовок',
        text: parsed.title,
        roleHint: 'heading',
      });
    }
    for (const [index, paragraph] of parsed.paragraphs.entries()) {
      next.push({
        kind: 'text',
        id: createId('txt'),
        name: `Абзац ${index + 1}`,
        text: paragraph,
        roleHint: index === 0 && next.length === 0 ? 'heading' : 'body',
      });
    }
    setMaterials((prev) => [...prev, ...next]);
    setManualText('');
    setStatus(`Добавлено текстовых блоков: ${next.length}`);
  }

  async function onFilesSelected(fileList: FileList | null) {
    if (!fileList?.length) return;
    setBusy(true);
    try {
      const nextMaterials: ImportedMaterial[] = [];
      const nextAssets: Asset[] = [];

      for (const file of Array.from(fileList)) {
        if (file.type.startsWith('text/') || file.name.endsWith('.md') || file.name.endsWith('.txt')) {
          const text = await file.text();
          const parsed = parsePlainText(text, file.name);
          nextMaterials.push({
            kind: 'text',
            id: createId('txt'),
            name: file.name,
            text: [parsed.title, ...parsed.paragraphs].join('\n\n'),
            roleHint: 'body',
          });
          continue;
        }

        if (file.type.startsWith('image/')) {
          const dataUrl = await readAsDataUrl(file);
          const size = await probeImage(dataUrl);
          const id = createId('img');
          nextAssets.push({
            id,
            kind: 'image',
            name: file.name,
            width: size.width,
            height: size.height,
            sourceRef: `file:${file.name}`,
            dataUrl,
          });
          nextMaterials.push({
            kind: 'image',
            id,
            name: file.name,
            width: size.width,
            height: size.height,
            sourceRef: `file:${file.name}`,
            dataUrl,
            caption: `Подпись к ${file.name}`,
          });
        }
      }

      setMaterials((prev) => [...prev, ...nextMaterials]);
      setAssets((prev) => [...prev, ...nextAssets]);
      setStatus(`Импортировано файлов: ${nextMaterials.length}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка чтения файлов');
    } finally {
      setBusy(false);
    }
  }

  function clearMaterials() {
    setMaterials([]);
    setAssets([]);
    setStatus('Список материалов очищен');
  }

  const chapterPreview = useMemo(() => materialsToChapter(materials), [materials]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-border px-3 py-3">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-base font-semibold tracking-tight">Швейцар</h1>
          <p className="text-2xs text-muted-foreground">Каркас плагина · этап 1</p>
        </div>
        <Badge variant={pluginOnline ? 'default' : 'muted'}>{pluginOnline ? 'online' : 'offline'}</Badge>
      </header>

      <Tabs defaultValue="materials" className="flex min-h-0 flex-1 flex-col px-3 pb-3">
        <TabsList className="mt-3">
          <TabsTrigger value="materials">Материалы</TabsTrigger>
          <TabsTrigger value="import">Импорт</TabsTrigger>
          <TabsTrigger value="about">Сводка</TabsTrigger>
        </TabsList>

        <TabsContent value="materials" className="min-h-0 flex-1">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Текст: {summary.texts} · Фото: {summary.images} · Подписи: {summary.captions}
            </p>
            <Button variant="ghost" size="sm" onClick={clearMaterials} disabled={!materials.length || busy}>
              Очистить
            </Button>
          </div>
          <ScrollArea className="h-[calc(100%-2rem)] rounded-md border border-border">
            <ul className="divide-y divide-border">
              {materials.length === 0 && (
                <li className="px-3 py-8 text-center text-xs text-muted-foreground">
                  Пока пусто. Импортируйте выделение Figma или файлы.
                </li>
              )}
              {materials.map((item) => (
                <li key={item.id} className="flex items-start gap-2 px-3 py-2.5">
                  {item.kind === 'text' ? (
                    <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <FileImage className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-medium">{item.name}</span>
                      <Badge variant="outline">{item.kind === 'text' ? item.roleHint ?? 'text' : 'image'}</Badge>
                    </div>
                    <p className="line-clamp-3 text-2xs text-muted-foreground">
                      {item.kind === 'text'
                        ? item.text
                        : `${item.width}×${item.height}${item.caption ? ` · ${item.caption}` : ''}`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="import" className="space-y-4">
          <div className="space-y-2">
            <Label>Выделение в Figma</Label>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void importSelection()} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                Прочитать выделение
              </Button>
            </div>
            <p className="text-2xs text-muted-foreground">
              Текстовые слои и растровые изображения из текущего выделения.
            </p>
          </div>

          <Separator />

          <div className="space-y-2">
            <Label htmlFor="files">Файлы UTF-8 / изображения</Label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-input px-3 py-6 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground">
              <Upload className="size-4" />
              Выбрать TXT, Markdown, JPG, PNG, WebP
              <input
                id="files"
                type="file"
                className="sr-only"
                multiple
                accept=".txt,.md,text/plain,text/markdown,image/jpeg,image/png,image/webp"
                onChange={(e) => void onFilesSelected(e.target.files)}
                disabled={busy}
              />
            </label>
          </div>

          <div className="space-y-2">
            <Label htmlFor="manual">Вставить текст</Label>
            <Textarea
              id="manual"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="Заголовок и абзацы…"
              disabled={busy}
            />
            <Button variant="secondary" onClick={addManualText} disabled={busy || !manualText.trim()}>
              Добавить текст
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="about" className="space-y-3 text-xs text-muted-foreground">
          <p>
            UI: shadcn/ui (New York) на Tailwind CSS и Radix. Шрифт IBM Plex Sans и иконки Lucide подключены
            локально через npm, без CDN.
          </p>
          <p>
            Ассетов в проекте: {assets.length}. Черновик главы «{chapterPreview.title}»: {chapterPreview.blocks.length}{' '}
            блоков, символов текста: {summary.totalChars}.
          </p>
          <p>Генерация полос и экспорт появятся на этапе 2.</p>
        </TabsContent>
      </Tabs>

      <footer className="border-t border-border px-3 py-2 text-2xs text-muted-foreground">{status}</footer>
    </div>
  );
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Не удалось прочитать ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function probeImage(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('Некорректное изображение'));
    img.src = dataUrl;
  });
}

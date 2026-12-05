import { useEffect, useMemo, useState } from 'react';
import {
  FileImage,
  FileText,
  LayoutTemplate,
  Loader2,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { Asset, BookProject, ImportedMaterial, LayoutVersion } from '@core/schema';
import { createId } from '@core/schema';
import { materialsToChapter, parsePlainText, summarizeMaterials } from '@core/content';
import { buildProjectFromMaterials, composeFirstPageVariants } from '@core/project';
import { createHeuristicMeasurer, type TextMeasurer } from '@core/typography';
import { createDemoMaterials } from '../presets/demo-fixture';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { PagePreview } from '@/components/PagePreview';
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
  const [project, setProject] = useState<BookProject | null>(null);
  const [versions, setVersions] = useState<LayoutVersion[]>([]);
  const [activeVersionId, setActiveVersionId] = useState<string | undefined>();
  const [status, setStatus] = useState('Готов к работе');
  const [busy, setBusy] = useState(false);
  const [manualText, setManualText] = useState('');
  const [pluginOnline, setPluginOnline] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [figmaPreview, setFigmaPreview] = useState<string | null>(null);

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
  const activeVersion = versions.find((v) => v.id === activeVersionId) ?? versions[0];
  const activePage = activeVersion?.pages[0];

  async function importSelection() {
    setBusy(true);
    setStatus('Читаю выделение…');
    try {
      const result = await requestFromPlugin({
        type: 'IMPORT_SELECTION',
        requestId: createRequestId('sel'),
      });
      if (result.type !== 'IMPORT_SELECTION_RESULT') throw new Error('Неожиданный ответ импорта');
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

  function loadDemoFixtures() {
    const demo = createDemoMaterials();
    setMaterials(demo.materials);
    setAssets(demo.assets);
    setVersions([]);
    setProject(null);
    setFigmaPreview(null);
    setStatus(`Загружена синтетическая фикстура · ${demo.charCount} символов, 3 изображения`);
  }

  function clearMaterials() {
    setMaterials([]);
    setAssets([]);
    setVersions([]);
    setProject(null);
    setFigmaPreview(null);
    setWarnings([]);
    setStatus('Список материалов очищен');
  }

  async function composePage() {
    if (!materials.length) {
      setStatus('Сначала добавьте материалы или загрузите фикстуру');
      return;
    }
    setBusy(true);
    setFigmaPreview(null);
    try {
      const draft = buildProjectFromMaterials('Учебная полоса', materials, assets);
      let measurer: TextMeasurer = createHeuristicMeasurer();
      let measureMode = 'эвристика';
      if (pluginOnline) {
        setStatus('Измеряю текст через Figma…');
        measurer = createBridgeMeasurer();
        measureMode = 'Figma textAutoResize=HEIGHT';
      } else {
        setStatus('Генерирую варианты полосы (эвристика)…');
      }
      const result = await composeFirstPageVariants(draft, {
        seed: Date.now() % 1_000_000,
        variantCount: 4,
        measurer,
      });
      setProject(result.project);
      setVersions(result.versions);
      setActiveVersionId(result.versions[0]?.id);
      setWarnings([
        ...result.warnings,
        pluginOnline
          ? undefined
          : 'Плагин offline: высоты текста эвристические; в Desktop возможны отличия',
      ].filter((w): w is string => Boolean(w)));
      setStatus(
        result.versions.length
          ? `Готово: ${result.versions.length} вариант(ов) · измерение: ${measureMode}`
          : 'Валидных вариантов нет',
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка генерации');
    } finally {
      setBusy(false);
    }
  }

  async function exportToFigma() {
    if (!project || !activeVersion) {
      setStatus('Нет варианта для экспорта');
      return;
    }
    setBusy(true);
    setStatus('Экспортирую слои в Figma…');
    try {
      const result = await requestFromPlugin({
        type: 'RENDER_BOOK',
        requestId: createRequestId('render'),
        project: { ...project, versions, activeVersionId: activeVersion.id },
        versionId: activeVersion.id,
        mode: 'export',
      });
      if (result.type !== 'RENDER_BOOK_RESULT') throw new Error('Неожиданный ответ экспорта');
      setStatus(`Экспортировано узлов: ${result.nodeIds.length}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка экспорта');
    } finally {
      setBusy(false);
    }
  }

  async function requestFigmaPreview() {
    if (!project || !activePage) return;
    setBusy(true);
    setStatus('Точное PNG-превью через Figma…');
    try {
      const result = await requestFromPlugin({
        type: 'EXPORT_PREVIEW',
        requestId: createRequestId('prev'),
        project: { ...project, versions, activeVersionId },
        page: activePage,
      });
      if (result.type !== 'EXPORT_PREVIEW_RESULT') throw new Error('Неожиданный ответ превью');
      setFigmaPreview(`data:image/png;base64,${result.pngBase64}`);
      setStatus('PNG-превью готово (временный фрейм удалён)');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка превью');
    } finally {
      setBusy(false);
    }
  }

  const chapterPreview = useMemo(() => materialsToChapter(materials), [materials]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-border px-3 py-3">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-base font-semibold tracking-tight">Швейцар</h1>
          <p className="text-2xs text-muted-foreground">Первая полоса · этап 2</p>
        </div>
        <Badge variant={pluginOnline ? 'default' : 'muted'}>{pluginOnline ? 'online' : 'offline'}</Badge>
      </header>

      <Tabs defaultValue="layout" className="flex min-h-0 flex-1 flex-col px-3 pb-3">
        <TabsList className="mt-3">
          <TabsTrigger value="materials">Материалы</TabsTrigger>
          <TabsTrigger value="import">Импорт</TabsTrigger>
          <TabsTrigger value="layout">Полоса</TabsTrigger>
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
                  Пока пусто. Загрузите фикстуру или импортируйте файлы.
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
            <Label>Синтетическая фикстура</Label>
            <Button variant="secondary" onClick={loadDemoFixtures} disabled={busy}>
              <Sparkles />
              Загрузить демо (текст + 3 фото)
            </Button>
          </div>

          <Separator />

          <div className="space-y-2">
            <Label>Выделение в Figma</Label>
            <Button onClick={() => void importSelection()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Прочитать выделение
            </Button>
          </div>

          <div className="space-y-2">
            <Label htmlFor="files">Файлы UTF-8 / изображения</Label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-input px-3 py-6 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground">
              <Upload className="size-4" />
              TXT, Markdown, JPG, PNG, WebP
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

        <TabsContent value="layout" className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void composePage()} disabled={busy || !materials.length}>
              {busy ? <Loader2 className="animate-spin" /> : <LayoutTemplate />}
              Сверстать полосу
            </Button>
            <Button
              variant="secondary"
              onClick={() => void exportToFigma()}
              disabled={busy || !activeVersion || !pluginOnline}
            >
              Экспорт в Figma
            </Button>
            <Button
              variant="outline"
              onClick={() => void requestFigmaPreview()}
              disabled={busy || !activePage || !pluginOnline}
            >
              PNG из Figma
            </Button>
          </div>

          {warnings.length > 0 && (
            <ul className="space-y-1 text-2xs text-muted-foreground">
              {warnings.map((w) => (
                <li key={w}>• {w}</li>
              ))}
            </ul>
          )}

          {versions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {versions.map((version) => (
                <Button
                  key={version.id}
                  size="sm"
                  variant={version.id === activeVersion?.id ? 'default' : 'outline'}
                  onClick={() => {
                    setActiveVersionId(version.id);
                    setFigmaPreview(null);
                  }}
                >
                  {version.label ?? version.id} · {version.score.total.toFixed(2)}
                </Button>
              ))}
            </div>
          )}

          <ScrollArea className="min-h-0 flex-1 rounded-md border border-border bg-muted/40 p-2">
            {project && activePage ? (
              <div className="space-y-2">
                <p className="text-2xs text-muted-foreground">
                  Быстрое SVG-превью по LayoutBlock
                  {activeVersion ? ` · сетка ${activePage.gridId}` : ''}
                </p>
                <PagePreview project={project} page={activePage} className="mx-auto max-h-[360px] w-full bg-white shadow-sm" />
                {figmaPreview && (
                  <div className="space-y-1">
                    <p className="text-2xs text-muted-foreground">Точное PNG через exportAsync</p>
                    <img src={figmaPreview} alt="Превью Figma" className="mx-auto max-h-[360px] w-full object-contain" />
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                Сгенерируйте полосу, чтобы увидеть превью
              </div>
            )}
          </ScrollArea>

          <p className="text-2xs text-muted-foreground">
            Черновик главы «{chapterPreview.title}»: {chapterPreview.blocks.length} блоков · символов:{' '}
            {summary.totalChars}
          </p>
        </TabsContent>
      </Tabs>

      <footer className="border-t border-border px-3 py-2 text-2xs text-muted-foreground">{status}</footer>
    </div>
  );
}

function createBridgeMeasurer(): TextMeasurer {
  return async (requests) => {
    const result = await requestFromPlugin({
      type: 'MEASURE_TEXT_BATCH',
      requestId: createRequestId('meas'),
      items: requests.map((req) => ({
        id: req.id,
        text: req.text,
        width: req.width,
        family: req.style.family,
        style: req.style.style,
        size: req.style.size,
        lineHeight: req.style.lineHeight,
        tracking: req.style.tracking,
      })),
    });
    if (result.type !== 'MEASURE_TEXT_BATCH_RESULT') {
      throw new Error('Неожиданный ответ измерения');
    }
    return result.heights;
  };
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

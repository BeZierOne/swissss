import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  LayoutTemplate,
  Loader2,
  MousePointerClick,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BookProject, LayoutVersion } from '@core/schema';
import { createId } from '@core/schema';
import {
  applyStripDesignSettings,
  DEFAULT_STRIP_DESIGN_SETTINGS,
  DENSITY_LABELS,
  FORMAT_LABELS,
  type DensityId,
  type PageFormatId,
  type StripDesignSettings,
} from '@core/design-settings';
import {
  assignSelectionTextsToDraft,
  createEmptyStripDraft,
  materialsToStripDraft,
  stripDraftToMaterials,
  summarizeStripDraft,
  type StripDraft,
  type StripPhoto,
} from '@core/strip-draft';
import { buildProjectFromMaterials, composeFirstPageVariants } from '@core/project';
import { createHeuristicMeasurer, type TextMeasurer } from '@core/typography';
import { createDemoMaterials } from '../presets/demo-fixture';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { PagePreview } from '@/components/PagePreview';
import { StepNav, type WizardStep } from '@/components/StepNav';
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
  const [step, setStep] = useState<WizardStep>(1);
  const [settings, setSettings] = useState<StripDesignSettings>(DEFAULT_STRIP_DESIGN_SETTINGS);
  const [draft, setDraft] = useState<StripDraft>(createEmptyStripDraft());
  const [project, setProject] = useState<BookProject | null>(null);
  const [versions, setVersions] = useState<LayoutVersion[]>([]);
  const [activeVersionId, setActiveVersionId] = useState<string | undefined>();
  const [status, setStatus] = useState('Готов к работе');
  const [busy, setBusy] = useState(false);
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

  const summary = useMemo(() => summarizeStripDraft(draft), [draft]);
  const activeVersion = versions.find((v) => v.id === activeVersionId) ?? versions[0];
  const activePage = activeVersion?.pages[0];

  const unlockedThrough: WizardStep = versions.length
    ? 4
    : summary.ready
      ? 3
      : 2;

  function patchSettings(patch: Partial<StripDesignSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  async function takeTextFromSelection(target: 'heading' | 'subheading' | 'body' | 'auto') {
    setBusy(true);
    setStatus('Читаю текстовые слои из выделения…');
    try {
      const result = await requestFromPlugin({
        type: 'IMPORT_SELECTION',
        requestId: createRequestId('sel'),
      });
      if (result.type !== 'IMPORT_SELECTION_RESULT') throw new Error('Неожиданный ответ импорта');
      const texts = result.materials
        .filter((m): m is Extract<(typeof result.materials)[number], { kind: 'text' }> => m.kind === 'text')
        .map((m) => m.text);
      if (!texts.length) {
        setStatus('В выделении нет текстовых слоёв');
        return;
      }
      setDraft((prev) => assignSelectionTextsToDraft(prev, texts, target));
      setStatus(
        target === 'auto'
          ? `Взято из выделения: ${texts.length} текст(ов)`
          : `Поле «${roleLabel(target)}» заполнено из выделения`,
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка импорта');
    } finally {
      setBusy(false);
    }
  }

  async function takeCaptionFromSelection(photoId: string) {
    setBusy(true);
    setStatus('Читаю текст для подписи…');
    try {
      const result = await requestFromPlugin({
        type: 'IMPORT_SELECTION',
        requestId: createRequestId('cap'),
      });
      if (result.type !== 'IMPORT_SELECTION_RESULT') throw new Error('Неожиданный ответ импорта');
      const text = result.materials.find((m) => m.kind === 'text');
      if (!text || text.kind !== 'text') {
        setStatus('Выделите текстовый слой с подписью');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        photos: prev.photos.map((p) => (p.id === photoId ? { ...p, caption: text.text } : p)),
      }));
      setStatus('Подпись взята из выделения');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка импорта');
    } finally {
      setBusy(false);
    }
  }

  async function importImagesFromSelection() {
    setBusy(true);
    setStatus('Читаю изображения из выделения…');
    try {
      const result = await requestFromPlugin({
        type: 'IMPORT_SELECTION',
        requestId: createRequestId('img'),
      });
      if (result.type !== 'IMPORT_SELECTION_RESULT') throw new Error('Неожиданный ответ импорта');
      const images = result.materials.filter(
        (m): m is Extract<(typeof result.materials)[number], { kind: 'image' }> => m.kind === 'image',
      );
      if (!images.length) {
        setStatus('В выделении нет изображений');
        return;
      }
      const photos: StripPhoto[] = images.map((img) => ({
        id: img.id,
        name: img.name,
        width: img.width,
        height: img.height,
        sourceRef: img.sourceRef,
        dataUrl: img.dataUrl,
        caption: img.caption ?? '',
      }));
      setDraft((prev) => ({ ...prev, photos: [...prev.photos, ...photos] }));
      setStatus(`Добавлено изображений: ${photos.length}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка импорта');
    } finally {
      setBusy(false);
    }
  }

  async function onFilesSelected(fileList: FileList | null) {
    if (!fileList?.length) return;
    setBusy(true);
    try {
      const nextPhotos: StripPhoto[] = [];
      let textChunks = 0;

      for (const file of Array.from(fileList)) {
        if (file.type.startsWith('text/') || file.name.endsWith('.md') || file.name.endsWith('.txt')) {
          const text = await file.text();
          setDraft((prev) => {
            if (!prev.heading.trim() && text.startsWith('#')) {
              const lines = text.replace(/\r\n/g, '\n').split('\n');
              const titleLine = lines[0].replace(/^#\s+/, '').trim();
              const body = lines.slice(1).join('\n').trim();
              return {
                ...prev,
                heading: prev.heading || titleLine,
                body: prev.body ? `${prev.body}\n\n${body}` : body,
              };
            }
            return {
              ...prev,
              body: prev.body ? `${prev.body}\n\n${text.trim()}` : text.trim(),
            };
          });
          textChunks += 1;
          continue;
        }

        if (file.type.startsWith('image/')) {
          const dataUrl = await readAsDataUrl(file);
          const size = await probeImage(dataUrl);
          nextPhotos.push({
            id: createId('img'),
            name: file.name,
            width: size.width,
            height: size.height,
            sourceRef: `file:${file.name}`,
            dataUrl,
            caption: '',
          });
        }
      }

      if (nextPhotos.length) {
        setDraft((prev) => ({ ...prev, photos: [...prev.photos, ...nextPhotos] }));
      }
      setStatus(
        `Импорт: текст ${textChunks}, фото ${nextPhotos.length}. У фото заполните подписи ниже.`,
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка чтения файлов');
    } finally {
      setBusy(false);
    }
  }

  function loadDemoFixtures() {
    const demo = createDemoMaterials();
    setDraft(materialsToStripDraft(demo.materials, demo.assets));
    setVersions([]);
    setProject(null);
    setFigmaPreview(null);
    setWarnings([]);
    setStatus(`Демо: ${demo.charCount} символов, 3 фото с подписями`);
    setStep(2);
  }

  function clearDraft() {
    setDraft(createEmptyStripDraft());
    setVersions([]);
    setProject(null);
    setFigmaPreview(null);
    setWarnings([]);
    setStatus('Материалы очищены');
  }

  function removePhoto(id: string) {
    setDraft((prev) => ({ ...prev, photos: prev.photos.filter((p) => p.id !== id) }));
  }

  function updatePhotoCaption(id: string, caption: string) {
    setDraft((prev) => ({
      ...prev,
      photos: prev.photos.map((p) => (p.id === id ? { ...p, caption } : p)),
    }));
  }

  async function composePage(mode: 'replace' | 'append' = 'replace') {
    if (!summary.ready) {
      setStatus('Нужны заголовок, основной текст и хотя бы одно фото');
      setStep(2);
      return;
    }
    setBusy(true);
    setFigmaPreview(null);
    try {
      const { materials, assets } = stripDraftToMaterials(draft);
      const design = applyStripDesignSettings(settings);
      const draftProject = buildProjectFromMaterials('Учебная полоса', materials, assets, design);
      let measurer: TextMeasurer = createHeuristicMeasurer();
      let measureMode = 'эвристика';
      if (pluginOnline) {
        setStatus('Измеряю текст через Figma…');
        measurer = createBridgeMeasurer();
        measureMode = 'Figma textAutoResize=HEIGHT';
      } else {
        setStatus(
          mode === 'append' ? 'Генерирую ещё варианты…' : 'Генерирую варианты полосы…',
        );
      }
      const result = await composeFirstPageVariants(draftProject, {
        seed: Date.now() % 1_000_000,
        variantCount: 4,
        measurer,
      });

      const nextVersions =
        mode === 'append'
          ? [
              ...versions,
              ...result.versions.map((v, i) => ({
                ...v,
                label: `Вариант ${versions.length + i + 1}`,
              })),
            ]
          : result.versions;

      setProject({
        ...result.project,
        versions: nextVersions,
        activeVersionId: mode === 'append' ? activeVersionId ?? nextVersions[0]?.id : nextVersions[0]?.id,
      });
      setVersions(nextVersions);
      if (mode !== 'append' || !activeVersionId) {
        setActiveVersionId(nextVersions[0]?.id);
      }
      setWarnings([
        ...result.warnings,
        pluginOnline
          ? undefined
          : 'Плагин offline: высоты текста эвристические; в Desktop возможны отличия',
      ].filter((w): w is string => Boolean(w)));
      setStatus(
        nextVersions.length
          ? `${mode === 'append' ? 'Добавлено' : 'Готово'}: ${result.versions.length} · всего ${nextVersions.length} · ${measureMode}`
          : 'Валидных вариантов нет — проверьте материалы и настройки',
      );
      if (nextVersions.length) setStep(3);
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

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-border px-3 py-3">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-base font-semibold tracking-tight">Швейцар</h1>
          <p className="text-2xs text-muted-foreground">Одна полоса · управление контентом</p>
        </div>
        <Badge variant={pluginOnline ? 'default' : 'muted'}>{pluginOnline ? 'online' : 'offline'}</Badge>
      </header>

      <StepNav step={step} onChange={setStep} unlockedThrough={unlockedThrough} />

      <div className="min-h-0 flex-1 overflow-hidden">
        {step === 1 && (
          <ScrollArea className="h-full">
            <div className="space-y-4 px-3 py-3">
              <Hint>
                Задайте формат страницы и типографику. Значения по умолчанию — строгая швейцарская
                вёрстка A4 с PT Sans.
              </Hint>

              <Field label="Формат страницы">
                <select
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
                  value={settings.format}
                  onChange={(e) => patchSettings({ format: e.target.value as PageFormatId })}
                >
                  {(Object.keys(FORMAT_LABELS) as PageFormatId[]).map((id) => (
                    <option key={id} value={id}>
                      {FORMAT_LABELS[id]}
                    </option>
                  ))}
                </select>
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Поля, мм">
                  <Input
                    type="number"
                    min={8}
                    max={40}
                    step={1}
                    value={settings.marginMm}
                    onChange={(e) => patchSettings({ marginMm: Number(e.target.value) || 19 })}
                  />
                </Field>
                <Field label="Колонки">
                  <Input
                    type="number"
                    min={2}
                    max={8}
                    step={1}
                    value={settings.columns}
                    onChange={(e) => patchSettings({ columns: Number(e.target.value) || 4 })}
                  />
                </Field>
              </div>

              <Field label="Гарнитура">
                <Input
                  value={settings.fontFamily}
                  onChange={(e) => patchSettings({ fontFamily: e.target.value })}
                  placeholder="PT Sans"
                />
                <p className="text-2xs text-muted-foreground">
                  Должна быть установлена в Figma. Иначе сработает fallback Inter/Roboto.
                </p>
              </Field>

              <div className="grid grid-cols-3 gap-2">
                <Field label="Заголовок, pt">
                  <Input
                    type="number"
                    min={12}
                    max={48}
                    value={settings.headingSize}
                    onChange={(e) => patchSettings({ headingSize: Number(e.target.value) || 22 })}
                  />
                </Field>
                <Field label="Текст, pt">
                  <Input
                    type="number"
                    min={8}
                    max={16}
                    value={settings.bodySize}
                    onChange={(e) => patchSettings({ bodySize: Number(e.target.value) || 10 })}
                  />
                </Field>
                <Field label="Подпись, pt">
                  <Input
                    type="number"
                    min={6}
                    max={12}
                    value={settings.captionSize}
                    onChange={(e) => patchSettings({ captionSize: Number(e.target.value) || 8 })}
                  />
                </Field>
              </div>

              <Field label="Плотность">
                <select
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
                  value={settings.density}
                  onChange={(e) => patchSettings({ density: e.target.value as DensityId })}
                >
                  {(Object.keys(DENSITY_LABELS) as DensityId[]).map((id) => (
                    <option key={id} value={id}>
                      {DENSITY_LABELS[id]}
                    </option>
                  ))}
                </select>
              </Field>

              <Separator />
              <div className="flex justify-end">
                <Button onClick={() => setStep(2)}>
                  Далее: материалы
                  <ChevronRight />
                </Button>
              </div>
            </div>
          </ScrollArea>
        )}

        {step === 2 && (
          <ScrollArea className="h-full">
            <div className="space-y-4 px-3 py-3">
              <Hint>
                Заполните поля по ролям: заголовок и подписи к фото — отдельно от основного текста.
                Подпись привязана к своему изображению.
              </Hint>

              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={loadDemoFixtures} disabled={busy}>
                  <Sparkles />
                  Демо
                </Button>
                <Button variant="outline" size="sm" onClick={clearDraft} disabled={busy}>
                  <Trash2 />
                  Очистить
                </Button>
                <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-xs font-medium hover:bg-accent hover:text-accent-foreground">
                  <Upload className="size-4" />
                  Файлы
                  <input
                    type="file"
                    className="sr-only"
                    multiple
                    accept=".txt,.md,text/plain,text/markdown,image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      void onFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                    disabled={busy}
                  />
                </label>
              </div>

              <TextRoleField
                label="Заголовок"
                hint="Короткий заголовок полосы"
                value={draft.heading}
                onChange={(heading) => setDraft((prev) => ({ ...prev, heading }))}
                rows={2}
                busy={busy}
                onTakeSelection={() => void takeTextFromSelection('heading')}
                pluginOnline={pluginOnline}
              />

              <TextRoleField
                label="Подзаголовок"
                hint="Необязательно"
                value={draft.subheading}
                onChange={(subheading) => setDraft((prev) => ({ ...prev, subheading }))}
                rows={2}
                busy={busy}
                onTakeSelection={() => void takeTextFromSelection('subheading')}
                pluginOnline={pluginOnline}
              />

              <TextRoleField
                label="Основной текст"
                hint="Абзацы полосы"
                value={draft.body}
                onChange={(body) => setDraft((prev) => ({ ...prev, body }))}
                rows={6}
                busy={busy}
                onTakeSelection={() => void takeTextFromSelection('body')}
                pluginOnline={pluginOnline}
              />

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Фотографии и подписи</Label>
                  <div className="flex gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || !pluginOnline}
                      onClick={() => void importImagesFromSelection()}
                    >
                      <MousePointerClick />
                      Из выделения
                    </Button>
                  </div>
                </div>

                {draft.photos.length === 0 ? (
                  <EmptyState>
                    Нет фото. Загрузите файлы или возьмите слои с изображениями из выделения Figma.
                    У каждого фото появится своё поле подписи.
                  </EmptyState>
                ) : (
                  <ul className="space-y-3">
                    {draft.photos.map((photo, index) => (
                      <li key={photo.id} className="space-y-2 rounded-md border border-border p-2">
                        <div className="flex items-start gap-2">
                          {photo.dataUrl ? (
                            <img
                              src={photo.dataUrl}
                              alt=""
                              className="size-14 shrink-0 rounded object-cover"
                            />
                          ) : (
                            <div className="flex size-14 shrink-0 items-center justify-center rounded bg-muted">
                              <ImagePlus className="size-4 text-muted-foreground" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-xs font-medium">
                                Фото {index + 1} · {photo.name}
                              </p>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => removePhoto(photo.id)}
                                disabled={busy}
                              >
                                <Trash2 />
                              </Button>
                            </div>
                            <p className="text-2xs text-muted-foreground">
                              {Math.round(photo.width)}×{Math.round(photo.height)}
                            </p>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor={`cap-${photo.id}`} className="text-2xs">
                              Подпись к этому фото
                            </Label>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy || !pluginOnline}
                              onClick={() => void takeCaptionFromSelection(photo.id)}
                            >
                              <MousePointerClick />
                              Из выделения
                            </Button>
                          </div>
                          <Textarea
                            id={`cap-${photo.id}`}
                            value={photo.caption}
                            onChange={(e) => updatePhotoCaption(photo.id, e.target.value)}
                            placeholder="Подпись, связанная с этим изображением…"
                            rows={2}
                            disabled={busy}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-md border border-dashed border-border px-3 py-2 text-2xs text-muted-foreground">
                Сводка: заголовок {summary.hasHeading ? '✓' : '—'} · текст{' '}
                {summary.hasBody ? '✓' : '—'} · фото {summary.photos} · подписи {summary.captions} ·{' '}
                {summary.totalChars} символов
              </div>

              <div className="flex justify-between gap-2">
                <Button variant="outline" onClick={() => setStep(1)}>
                  <ChevronLeft />
                  Назад
                </Button>
                <Button
                  onClick={() => void composePage('replace')}
                  disabled={busy || !summary.ready}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <LayoutTemplate />}
                  Сверстать варианты
                </Button>
              </div>
            </div>
          </ScrollArea>
        )}

        {step === 3 && (
          <div className="flex h-full min-h-0 flex-col gap-3 px-3 py-3">
            <Hint>
              Сравните миниатюры и выберите композицию. «Ещё варианты» добавит новые без сброса
              выбранного.
            </Hint>

            {!versions.length ? (
              <EmptyState>
                Вариантов пока нет. Вернитесь к материалам и нажмите «Сверстать варианты».
              </EmptyState>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || !summary.ready}
                    onClick={() => void composePage('append')}
                  >
                    {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                    Ещё варианты
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !summary.ready}
                    onClick={() => void composePage('replace')}
                  >
                    Пересобрать
                  </Button>
                </div>

                {warnings.length > 0 && (
                  <ul className="space-y-1 text-2xs text-muted-foreground">
                    {warnings.map((w) => (
                      <li key={w}>• {w}</li>
                    ))}
                  </ul>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {versions.map((version) => {
                    const page = version.pages[0];
                    const selected = version.id === activeVersion?.id;
                    return (
                      <button
                        key={version.id}
                        type="button"
                        onClick={() => {
                          setActiveVersionId(version.id);
                          setFigmaPreview(null);
                        }}
                        className={`overflow-hidden rounded-md border text-left transition-colors ${
                          selected
                            ? 'border-foreground ring-1 ring-foreground'
                            : 'border-border hover:border-muted-foreground'
                        }`}
                      >
                        {project && page ? (
                          <PagePreview
                            project={project}
                            page={page}
                            className="aspect-[3/4] w-full bg-white"
                          />
                        ) : null}
                        <div className="flex items-center justify-between gap-1 border-t border-border px-2 py-1">
                          <span className="truncate text-2xs font-medium">
                            {version.label ?? version.id}
                          </span>
                          <span className="text-2xs tabular-nums text-muted-foreground">
                            {version.score.total.toFixed(2)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <p className="text-2xs text-muted-foreground">
                  Закрепление (lock) элементов при перегенерации — следующий шаг (см. STATUS.md).
                </p>
              </>
            )}

            <div className="mt-auto flex justify-between gap-2 pt-2">
              <Button variant="outline" onClick={() => setStep(2)}>
                <ChevronLeft />
                Материалы
              </Button>
              <Button onClick={() => setStep(4)} disabled={!activeVersion}>
                К экспорту
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="flex h-full min-h-0 flex-col gap-3 px-3 py-3">
            <Hint>
              Проверьте выбранный вариант и перенесите его на холст Figma как редактируемые слои.
            </Hint>

            {!activeVersion || !project || !activePage ? (
              <EmptyState>Сначала выберите вариант на шаге 3.</EmptyState>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void exportToFigma()} disabled={busy || !pluginOnline}>
                    {busy ? <Loader2 className="animate-spin" /> : <LayoutTemplate />}
                    Экспорт в Figma
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => void requestFigmaPreview()}
                    disabled={busy || !pluginOnline}
                  >
                    PNG из Figma
                  </Button>
                </div>

                <p className="text-xs text-muted-foreground">
                  Выбран: {activeVersion.label ?? activeVersion.id} · сетка {activePage.gridId} ·
                  оценка {activeVersion.score.total.toFixed(2)}
                </p>

                <ScrollArea className="min-h-0 flex-1 rounded-md border border-border bg-muted/40 p-2">
                  <div className="space-y-2">
                    <p className="text-2xs text-muted-foreground">Быстрое SVG-превью</p>
                    <PagePreview
                      project={project}
                      page={activePage}
                      className="mx-auto max-h-[320px] w-full bg-white shadow-sm"
                    />
                    {figmaPreview && (
                      <div className="space-y-1">
                        <p className="text-2xs text-muted-foreground">Точное PNG через exportAsync</p>
                        <img
                          src={figmaPreview}
                          alt="Превью Figma"
                          className="mx-auto max-h-[320px] w-full object-contain"
                        />
                      </div>
                    )}
                  </div>
                </ScrollArea>
              </>
            )}

            <div className="flex justify-between gap-2">
              <Button variant="outline" onClick={() => setStep(3)}>
                <ChevronLeft />
                Варианты
              </Button>
            </div>
          </div>
        )}
      </div>

      <footer className="border-t border-border px-3 py-2 text-2xs text-muted-foreground">{status}</footer>
    </div>
  );
}

function roleLabel(role: 'heading' | 'subheading' | 'body'): string {
  if (role === 'heading') return 'Заголовок';
  if (role === 'subheading') return 'Подзаголовок';
  return 'Основной текст';
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="text-2xs leading-relaxed text-muted-foreground">{children}</p>;
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-border px-3 py-8 text-center text-xs text-muted-foreground">
      {children}
    </div>
  );
}

function TextRoleField({
  label,
  hint,
  value,
  onChange,
  rows,
  busy,
  onTakeSelection,
  pluginOnline,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  rows: number;
  busy: boolean;
  onTakeSelection: () => void;
  pluginOnline: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label>{label}</Label>
          <p className="text-2xs text-muted-foreground">{hint}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !pluginOnline}
          onClick={onTakeSelection}
          title={pluginOnline ? 'Взять текст из выделенных текстовых слоёв' : 'Нужен Figma Desktop'}
        >
          <MousePointerClick />
          Из выделения
        </Button>
      </div>
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        placeholder={`Вставьте ${label.toLowerCase()}…`}
        disabled={busy}
      />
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

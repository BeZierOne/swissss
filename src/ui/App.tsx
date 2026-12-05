import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  LayoutTemplate,
  Loader2,
  MousePointerClick,
  Plus,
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
  patchRoleStyle,
  type DensityId,
  type PageFormatId,
  type StripDesignSettings,
} from '@core/design-settings';
import { ROLE_LABELS_RU, TEXT_STYLE_ROLES, type TextStyleRole } from '@core/roles';
import {
  assignSelectionTextsToDraft,
  createEmptyStripDraft,
  createStripTextItem,
  materialsToStripDraft,
  nextOrderFor,
  stripDraftToMaterials,
  summarizeStripDraft,
  type SelectionTextTarget,
  type StripDraft,
  type StripPhoto,
  type StripTextItem,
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
import { RoleStyleEditor } from '@/components/RoleStyleEditor';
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
  const unlockedThrough: WizardStep = versions.length ? 4 : summary.ready ? 3 : 2;

  function patchSettings(patch: Partial<StripDesignSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  function updateSingleton(
    key: 'kicker' | 'heading' | 'subheading' | 'lead' | 'body' | 'runningHeader' | 'folio',
    patch: Partial<StripTextItem>,
  ) {
    setDraft((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }

  async function takeTextFromSelection(target: SelectionTextTarget) {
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
          ? `Взято из выделения: ${texts.length}`
          : `Поле «${ROLE_LABELS_RU[target]}» заполнено из выделения`,
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка импорта');
    } finally {
      setBusy(false);
    }
  }

  async function takeCaptionFromSelection(photoId: string) {
    setBusy(true);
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
        photos: prev.photos.map((p) =>
          p.id === photoId ? { ...p, caption: text.text, captionEnabled: true } : p,
        ),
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
      setDraft((prev) => {
        let order = prev.photos.reduce((m, p) => Math.max(m, p.order), 99);
        const photos: StripPhoto[] = images.map((img) => ({
          id: img.id,
          name: img.name,
          width: img.width,
          height: img.height,
          sourceRef: img.sourceRef,
          dataUrl: img.dataUrl,
          caption: img.caption ?? '',
          captionEnabled: Boolean(img.caption?.trim()),
          credit: '',
          creditEnabled: false,
          enabled: true,
          order: ++order,
        }));
        return { ...prev, photos: [...prev.photos, ...photos] };
      });
      setStatus(`Добавлено изображений: ${images.length}`);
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
            if (!prev.heading.text.trim() && text.startsWith('#')) {
              const lines = text.replace(/\r\n/g, '\n').split('\n');
              const titleLine = lines[0].replace(/^#\s+/, '').trim();
              const body = lines.slice(1).join('\n').trim();
              return {
                ...prev,
                heading: { ...prev.heading, text: prev.heading.text || titleLine, enabled: true },
                body: {
                  ...prev.body,
                  text: prev.body.text ? `${prev.body.text}\n\n${body}` : body,
                  enabled: true,
                },
              };
            }
            return {
              ...prev,
              body: {
                ...prev.body,
                text: prev.body.text ? `${prev.body.text}\n\n${text.trim()}` : text.trim(),
                enabled: true,
              },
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
            captionEnabled: true,
            credit: '',
            creditEnabled: false,
            enabled: true,
            order: 100 + nextPhotos.length,
          });
        }
      }
      if (nextPhotos.length) {
        setDraft((prev) => {
          let order = prev.photos.reduce((m, p) => Math.max(m, p.order), 99);
          return {
            ...prev,
            photos: [
              ...prev.photos,
              ...nextPhotos.map((p) => ({ ...p, order: ++order })),
            ],
          };
        });
      }
      setStatus(`Импорт: текст ${textChunks}, фото ${nextPhotos.length}`);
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
    setStatus(`Демо: ${demo.charCount} символов, 3 фото`);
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

  async function composePage(mode: 'replace' | 'append' = 'replace') {
    if (!summary.ready) {
      setStatus('Нужны заголовок, основной текст и хотя бы одно включённое фото');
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
        setStatus(mode === 'append' ? 'Генерирую ещё варианты…' : 'Генерирую варианты…');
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
        activeVersionId:
          mode === 'append' ? activeVersionId ?? nextVersions[0]?.id : nextVersions[0]?.id,
      });
      setVersions(nextVersions);
      if (mode !== 'append' || !activeVersionId) setActiveVersionId(nextVersions[0]?.id);
      setWarnings(
        [
          ...result.warnings,
          pluginOnline
            ? undefined
            : 'Плагин offline: высоты текста эвристические; в Desktop возможны отличия',
        ].filter((w): w is string => Boolean(w)),
      );
      setStatus(
        nextVersions.length
          ? `${mode === 'append' ? 'Добавлено' : 'Готово'}: ${result.versions.length} · всего ${nextVersions.length} · ${measureMode}`
          : 'Валидных вариантов нет',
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
    try {
      const result = await requestFromPlugin({
        type: 'EXPORT_PREVIEW',
        requestId: createRequestId('prev'),
        project: { ...project, versions, activeVersionId },
        page: activePage,
      });
      if (result.type !== 'EXPORT_PREVIEW_RESULT') throw new Error('Неожиданный ответ превью');
      setFigmaPreview(`data:image/png;base64,${result.pngBase64}`);
      setStatus('PNG-превью готово');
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
          <p className="text-2xs text-muted-foreground">Все сущности полосы · роли и стили</p>
        </div>
        <Badge variant={pluginOnline ? 'default' : 'muted'}>{pluginOnline ? 'online' : 'offline'}</Badge>
      </header>

      <StepNav step={step} onChange={setStep} unlockedThrough={unlockedThrough} />

      <div className="min-h-0 flex-1 overflow-hidden">
        {step === 1 && (
          <ScrollArea className="h-full">
            <div className="space-y-4 px-3 py-3">
              <Hint>
                Формат страницы и стиль каждой роли: шрифт из локальных гарнитур Figma, начертание,
                кегль, интерлиньяж, выключка.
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
                    value={settings.marginMm}
                    onChange={(e) => patchSettings({ marginMm: Number(e.target.value) || 19 })}
                  />
                </Field>
                <Field label="Колонки">
                  <Input
                    type="number"
                    min={2}
                    max={8}
                    value={settings.columns}
                    onChange={(e) => patchSettings({ columns: Number(e.target.value) || 4 })}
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
              <p className="text-xs font-medium">Стили ролей</p>
              <div className="space-y-2">
                {TEXT_STYLE_ROLES.map((role) => (
                  <RoleStyleEditor
                    key={role}
                    role={role}
                    value={settings.styles[role]}
                    pluginOnline={pluginOnline}
                    disabled={busy}
                    onChange={(patch) =>
                      setSettings((prev) => patchRoleStyle(prev, role as TextStyleRole, patch))
                    }
                  />
                ))}
              </div>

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
                У каждой сущности своё поле. Включайте только нужное на полосе. Фактоиды, цитаты и
                сноски можно добавлять несколько.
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
                <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-xs font-medium hover:bg-accent">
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

              <SingletonField
                item={draft.runningHeader}
                onChange={(patch) => updateSingleton('runningHeader', patch)}
                busy={busy}
                pluginOnline={pluginOnline}
                onTake={() => void takeTextFromSelection('runningHeader')}
                rows={1}
              />
              <SingletonField
                item={draft.kicker}
                onChange={(patch) => updateSingleton('kicker', patch)}
                busy={busy}
                pluginOnline={pluginOnline}
                onTake={() => void takeTextFromSelection('kicker')}
                rows={1}
              />
              <SingletonField
                item={draft.heading}
                onChange={(patch) => updateSingleton('heading', patch)}
                busy={busy}
                pluginOnline={pluginOnline}
                onTake={() => void takeTextFromSelection('heading')}
                rows={2}
              />
              <SingletonField
                item={draft.subheading}
                onChange={(patch) => updateSingleton('subheading', patch)}
                busy={busy}
                pluginOnline={pluginOnline}
                onTake={() => void takeTextFromSelection('subheading')}
                rows={2}
              />
              <SingletonField
                item={draft.lead}
                onChange={(patch) => updateSingleton('lead', patch)}
                busy={busy}
                pluginOnline={pluginOnline}
                onTake={() => void takeTextFromSelection('lead')}
                rows={3}
              />
              <SingletonField
                item={draft.body}
                onChange={(patch) => updateSingleton('body', patch)}
                busy={busy}
                pluginOnline={pluginOnline}
                onTake={() => void takeTextFromSelection('body')}
                rows={6}
              />

              <MultiList
                title="Фактоиды"
                items={draft.facts}
                busy={busy}
                onAdd={() =>
                  setDraft((prev) => ({
                    ...prev,
                    facts: [
                      ...prev.facts,
                      createStripTextItem('fact', nextOrderFor('fact', prev)),
                    ],
                  }))
                }
                onChange={(id, patch) =>
                  setDraft((prev) => ({
                    ...prev,
                    facts: prev.facts.map((f) => (f.id === id ? { ...f, ...patch } : f)),
                  }))
                }
                onRemove={(id) =>
                  setDraft((prev) => ({ ...prev, facts: prev.facts.filter((f) => f.id !== id) }))
                }
              />

              <MultiList
                title="Выносные цитаты"
                items={draft.quotes}
                busy={busy}
                onAdd={() =>
                  setDraft((prev) => ({
                    ...prev,
                    quotes: [
                      ...prev.quotes,
                      createStripTextItem('quote', nextOrderFor('quote', prev)),
                    ],
                  }))
                }
                onChange={(id, patch) =>
                  setDraft((prev) => ({
                    ...prev,
                    quotes: prev.quotes.map((f) => (f.id === id ? { ...f, ...patch } : f)),
                  }))
                }
                onRemove={(id) =>
                  setDraft((prev) => ({ ...prev, quotes: prev.quotes.filter((f) => f.id !== id) }))
                }
              />

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Изображения, подписи и кредиты</Label>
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
                {draft.photos.length === 0 ? (
                  <EmptyState>
                    Нет фото. Загрузите файлы или возьмите слои с image fill из выделения.
                  </EmptyState>
                ) : (
                  <ul className="space-y-3">
                    {draft.photos.map((photo, index) => (
                      <li key={photo.id} className="space-y-2 rounded-md border border-border p-2">
                        <div className="flex items-start gap-2">
                          <label className="mt-1 flex items-center gap-1 text-2xs">
                            <input
                              type="checkbox"
                              checked={photo.enabled}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  photos: prev.photos.map((p) =>
                                    p.id === photo.id ? { ...p, enabled: e.target.checked } : p,
                                  ),
                                }))
                              }
                            />
                            на полосе
                          </label>
                          {photo.dataUrl ? (
                            <img
                              src={photo.dataUrl}
                              alt=""
                              className="size-14 shrink-0 rounded object-cover"
                            />
                          ) : (
                            <div className="flex size-14 items-center justify-center rounded bg-muted">
                              <ImagePlus className="size-4 text-muted-foreground" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-xs font-medium">
                                Фото {index + 1} · {photo.name}
                              </p>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    photos: prev.photos.filter((p) => p.id !== photo.id),
                                  }))
                                }
                              >
                                <Trash2 />
                              </Button>
                            </div>
                            <p className="text-2xs text-muted-foreground">
                              порядок {photo.order} · {Math.round(photo.width)}×
                              {Math.round(photo.height)}
                            </p>
                          </div>
                        </div>
                        <label className="flex items-center gap-2 text-2xs">
                          <input
                            type="checkbox"
                            checked={photo.captionEnabled}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                photos: prev.photos.map((p) =>
                                  p.id === photo.id
                                    ? { ...p, captionEnabled: e.target.checked }
                                    : p,
                                ),
                              }))
                            }
                          />
                          Подпись к этому фото
                        </label>
                        {photo.captionEnabled && (
                          <div className="space-y-1">
                            <div className="flex justify-end">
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
                              value={photo.caption}
                              rows={2}
                              disabled={busy}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  photos: prev.photos.map((p) =>
                                    p.id === photo.id ? { ...p, caption: e.target.value } : p,
                                  ),
                                }))
                              }
                            />
                          </div>
                        )}
                        <label className="flex items-center gap-2 text-2xs">
                          <input
                            type="checkbox"
                            checked={photo.creditEnabled}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                photos: prev.photos.map((p) =>
                                  p.id === photo.id
                                    ? { ...p, creditEnabled: e.target.checked }
                                    : p,
                                ),
                              }))
                            }
                          />
                          Кредит
                        </label>
                        {photo.creditEnabled && (
                          <Textarea
                            value={photo.credit}
                            rows={1}
                            disabled={busy}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                photos: prev.photos.map((p) =>
                                  p.id === photo.id ? { ...p, credit: e.target.value } : p,
                                ),
                              }))
                            }
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <MultiList
                title="Сноски"
                items={draft.footnotes}
                busy={busy}
                onAdd={() =>
                  setDraft((prev) => ({
                    ...prev,
                    footnotes: [
                      ...prev.footnotes,
                      createStripTextItem('footnote', nextOrderFor('footnote', prev)),
                    ],
                  }))
                }
                onChange={(id, patch) =>
                  setDraft((prev) => ({
                    ...prev,
                    footnotes: prev.footnotes.map((f) => (f.id === id ? { ...f, ...patch } : f)),
                  }))
                }
                onRemove={(id) =>
                  setDraft((prev) => ({
                    ...prev,
                    footnotes: prev.footnotes.filter((f) => f.id !== id),
                  }))
                }
              />

              <SingletonField
                item={draft.folio}
                onChange={(patch) => updateSingleton('folio', patch)}
                busy={busy}
                pluginOnline={pluginOnline}
                onTake={() => void takeTextFromSelection('folio')}
                rows={1}
              />

              <div className="rounded-md border border-dashed border-border px-3 py-2 text-2xs text-muted-foreground">
                Заголовок {summary.hasHeading ? '✓' : '—'} · текст {summary.hasBody ? '✓' : '—'} ·
                фото {summary.photos} · подписи {summary.captions} · доп. {summary.extras} ·{' '}
                {summary.totalChars} симв.
              </div>

              <div className="flex justify-between gap-2">
                <Button variant="outline" onClick={() => setStep(1)}>
                  <ChevronLeft />
                  Назад
                </Button>
                <Button onClick={() => void composePage('replace')} disabled={busy || !summary.ready}>
                  {busy ? <Loader2 className="animate-spin" /> : <LayoutTemplate />}
                  Сверстать варианты
                </Button>
              </div>
            </div>
          </ScrollArea>
        )}

        {step === 3 && (
          <div className="flex h-full min-h-0 flex-col gap-3 px-3 py-3">
            <Hint>Сравните миниатюры и выберите композицию.</Hint>
            {!versions.length ? (
              <EmptyState>Вариантов пока нет — сверстайте на шаге 2.</EmptyState>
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
                <div className="grid grid-cols-2 gap-2 overflow-auto">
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
                        className={`overflow-hidden rounded-md border text-left ${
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
                        <div className="flex items-center justify-between border-t border-border px-2 py-1">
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
                  Locks при перегенерации — следующий шаг (STATUS.md).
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
            <Hint>Экспорт создаёт слои с именами по ролям (заголовок, фактоид, цитата…).</Hint>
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
                  {activeVersion.label ?? activeVersion.id} · сетка {activePage.gridId} ·{' '}
                  {activeVersion.score.total.toFixed(2)}
                </p>
                <ScrollArea className="min-h-0 flex-1 rounded-md border border-border bg-muted/40 p-2">
                  <PagePreview
                    project={project}
                    page={activePage}
                    className="mx-auto max-h-[320px] w-full bg-white shadow-sm"
                  />
                  {figmaPreview && (
                    <img
                      src={figmaPreview}
                      alt="Превью Figma"
                      className="mx-auto mt-2 max-h-[320px] w-full object-contain"
                    />
                  )}
                </ScrollArea>
              </>
            )}
            <Button variant="outline" onClick={() => setStep(3)}>
              <ChevronLeft />
              Варианты
            </Button>
          </div>
        )}
      </div>

      <footer className="border-t border-border px-3 py-2 text-2xs text-muted-foreground">{status}</footer>
    </div>
  );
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

function SingletonField({
  item,
  onChange,
  busy,
  pluginOnline,
  onTake,
  rows,
}: {
  item: StripTextItem;
  onChange: (patch: Partial<StripTextItem>) => void;
  busy: boolean;
  pluginOnline: boolean;
  onTake: () => void;
  rows: number;
}) {
  return (
    <div className="space-y-1.5 rounded-md border border-border p-2">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            checked={item.enabled}
            onChange={(e) => onChange({ enabled: e.target.checked })}
          />
          {ROLE_LABELS_RU[item.role]}
        </label>
        <div className="flex items-center gap-2">
          <span className="text-2xs text-muted-foreground">пор. {item.order}</span>
          <Input
            className="h-7 w-16"
            type="number"
            value={item.order}
            disabled={busy}
            onChange={(e) => onChange({ order: Number(e.target.value) || item.order })}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !pluginOnline}
            onClick={onTake}
          >
            <MousePointerClick />
            Из выделения
          </Button>
        </div>
      </div>
      {item.enabled && (
        <Textarea
          value={item.text}
          rows={rows}
          disabled={busy}
          placeholder={`Вставьте ${ROLE_LABELS_RU[item.role].toLowerCase()}…`}
          onChange={(e) => onChange({ text: e.target.value })}
        />
      )}
    </div>
  );
}

function MultiList({
  title,
  items,
  busy,
  onAdd,
  onChange,
  onRemove,
}: {
  title: string;
  items: StripTextItem[];
  busy: boolean;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<StripTextItem>) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>{title}</Label>
        <Button variant="outline" size="sm" disabled={busy} onClick={onAdd}>
          <Plus />
          Добавить
        </Button>
      </div>
      {items.length === 0 ? (
        <p className="text-2xs text-muted-foreground">Пока нет — добавьте при необходимости.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item, index) => (
            <li key={item.id} className="space-y-1 rounded-md border border-border p-2">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-2xs">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => onChange(item.id, { enabled: e.target.checked })}
                  />
                  {title} {index + 1}
                </label>
                <div className="flex items-center gap-1">
                  <Input
                    className="h-7 w-16"
                    type="number"
                    value={item.order}
                    disabled={busy}
                    onChange={(e) =>
                      onChange(item.id, { order: Number(e.target.value) || item.order })
                    }
                  />
                  <Button variant="ghost" size="sm" onClick={() => onRemove(item.id)}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
              {item.enabled && (
                <Textarea
                  value={item.text}
                  rows={2}
                  disabled={busy}
                  onChange={(e) => onChange(item.id, { text: e.target.value })}
                />
              )}
            </li>
          ))}
        </ul>
      )}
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

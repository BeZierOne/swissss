import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
  DEFAULT_LLM_SETTINGS,
  sortVersionsWithLlmHint,
  type LlmSettings,
} from '@core/llm';
import { LlmPanel } from '@/components/LlmPanel';
import {
  applyStripDesignSettings,
  baselineFromSettings,
  blueprintsForFormat,
  DEFAULT_STRIP_DESIGN_SETTINGS,
  DENSITY_LABELS,
  FORMAT_LABELS,
  GRID_PRESET_AUTO,
  getBlueprint,
  patchRoleMetrics,
  USE_CASE_LABELS,
  withFormat,
  type DensityId,
  type PageFormatId,
  type StripDesignSettings,
} from '@core/design-settings';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt } from '@core/units';
import { GridThumbnail } from '@/components/GridThumbnail';
import { ROLE_LABELS_RU, TEXT_STYLE_ROLES, type TextStyleRole } from '@core/roles';
import {
  assignSelectionToSection,
  createEmptySection,
  createEmptyStripDraft,
  materialsToStripDraft,
  stripDraftToMaterials,
  summarizeStripDraft,
  type ContentSection,
  type SelectionTextTarget,
  type StripDraft,
  type StripPhoto,
} from '@core/strip-draft';
import {
  buildProjectFromMaterials,
  composeBookProjectVariants,
  gridLabelRu,
} from '@core/project';
import { pagesOfSpread } from '@core/spreads';
import { createHeuristicMeasurer, type TextMeasurer } from '@core/typography';
import { createDemoMaterials } from '../presets/demo-fixture';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PanelScroll } from '@/components/PanelScroll';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { FontPicker } from '@/components/FontPicker';
import { PagePreview } from '@/components/PagePreview';
import { SpreadPreview } from '@/components/SpreadPreview';
import { RoleMetricsEditor } from '@/components/RoleStyleEditor';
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
  const [activeSpreadId, setActiveSpreadId] = useState<string | undefined>();
  const [status, setStatus] = useState('Готов к работе');
  const [busy, setBusy] = useState(false);
  const [pluginOnline, setPluginOnline] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [figmaPreview, setFigmaPreview] = useState<string | null>(null);
  const [llmSettings, setLlmSettings] = useState<LlmSettings>({ ...DEFAULT_LLM_SETTINGS });
  const [llmScores, setLlmScores] = useState<Record<string, number>>({});

  useEffect(() => {
    const stop = startPluginBridge();
    syncFigmaTheme();
    const observer = new MutationObserver(syncFigmaTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', syncFigmaTheme);

    void requestFromPlugin({ type: 'PING', requestId: createRequestId('ping') })
      .then((res) => {
        if (res.type !== 'PONG') throw new Error('Неожиданный ответ');
        setPluginOnline(true);
        setStatus(`Связь с ${res.pluginName}`);
      })
      .catch(() => {
        setPluginOnline(false);
        setStatus('Нет ответа от main (откройте плагин из Figma Desktop)');
      });

    void requestFromPlugin({
      type: 'LOAD_LLM_SETTINGS',
      requestId: createRequestId('llm'),
    })
      .then((res) => {
        if (res.type === 'LOAD_LLM_SETTINGS_RESULT') setLlmSettings(res.settings);
      })
      .catch(() => {
        /* offline / старый main — оставляем дефолт */
      });

    return () => {
      stop();
      observer.disconnect();
      media.removeEventListener('change', syncFigmaTheme);
    };
  }, []);

  const summary = useMemo(() => summarizeStripDraft(draft), [draft]);
  const sortedVersions = useMemo(
    () => sortVersionsWithLlmHint(versions, llmScores),
    [versions, llmScores],
  );
  const activeVersion = versions.find((v) => v.id === activeVersionId) ?? versions[0];
  const activeSpread =
    activeVersion?.spreads.find((s) => s.id === activeSpreadId) ?? activeVersion?.spreads[0];
  const activeSpreadPages =
    activeVersion && activeSpread
      ? pagesOfSpread(activeSpread, activeVersion.pages)
      : activeVersion?.pages.slice(0, 1) ?? [];
  const activePage = activeSpreadPages[0] ?? activeVersion?.pages[0];
  const unlockedThrough: WizardStep = versions.length ? 3 : summary.ready ? 3 : 2;

  const pageSummaries = useMemo(() => {
    if (!activeVersion || !project) return [] as string[];
    return activeVersion.pages.map((page) => {
      const roles = page.blocks
        .map((b) => {
          const content = project.chapters
            .flatMap((c) => c.blocks)
            .find((cb) => cb.id === b.contentId);
          return content?.role ?? b.styleId ?? 'block';
        })
        .slice(0, 8);
      return `${page.exportName ?? page.id} (${page.pageType}): ${roles.join(', ') || 'пусто'}`;
    });
  }, [activeVersion, project]);

  function patchSettings(patch: Partial<StripDesignSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  async function persistLlmSettings(next: LlmSettings) {
    const result = await requestFromPlugin({
      type: 'SAVE_LLM_SETTINGS',
      requestId: createRequestId('llm-save'),
      settings: next,
    });
    if (result.type !== 'SAVE_LLM_SETTINGS_RESULT') {
      throw new Error('Не удалось сохранить настройки LLM');
    }
  }

  const formatPageSize =
    settings.format === 'square'
      ? { width: mmToPt(210), height: mmToPt(210) }
      : settings.format === 'a5-portrait'
        ? { width: mmToPt(148), height: mmToPt(210) }
        : { width: A4_WIDTH_PT, height: A4_HEIGHT_PT };
  const gridBaseline = baselineFromSettings(settings);
  const formatBlueprints = blueprintsForFormat(settings.format);

  async function takeText(sectionId: string, target: SelectionTextTarget) {
    setBusy(true);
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
      setDraft((prev) => assignSelectionToSection(prev, sectionId, target, texts));
      setStatus(`Поле «${ROLE_LABELS_RU[target]}» заполнено из выделения`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка импорта');
    } finally {
      setBusy(false);
    }
  }

  async function takeCaption(photoId: string, inSectionId?: string) {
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
        sections: prev.sections.map((section) =>
          section.id !== inSectionId
            ? section
            : {
                ...section,
                photos: section.photos.map((p) =>
                  p.id === photoId ? { ...p, caption: text.text, captionEnabled: true } : p,
                ),
              },
        ),
        loosePhotos: prev.loosePhotos.map((p) =>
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

  async function importImages(sectionId?: string) {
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
      }));
      setDraft((prev) => {
        if (!sectionId) return { ...prev, loosePhotos: [...prev.loosePhotos, ...photos] };
        return {
          ...prev,
          sections: prev.sections.map((s) =>
            s.id === sectionId ? { ...s, photos: [...s.photos, ...photos] } : s,
          ),
        };
      });
      setStatus(`Добавлено изображений: ${photos.length}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка импорта');
    } finally {
      setBusy(false);
    }
  }

  async function onFilesSelected(fileList: FileList | null, sectionId?: string) {
    if (!fileList?.length) return;
    setBusy(true);
    try {
      const nextPhotos: StripPhoto[] = [];
      let textChunks = 0;
      for (const file of Array.from(fileList)) {
        if (file.type.startsWith('text/') || file.name.endsWith('.md') || file.name.endsWith('.txt')) {
          const text = await file.text();
          setDraft((prev) => {
            const targetId = sectionId ?? prev.sections[0]?.id;
            return {
              ...prev,
              sections: prev.sections.map((section) => {
                if (section.id !== targetId) return section;
                if (!section.heading.trim() && text.startsWith('#')) {
                  const lines = text.replace(/\r\n/g, '\n').split('\n');
                  const titleLine = lines[0].replace(/^#\s+/, '').trim();
                  const body = lines.slice(1).join('\n').trim();
                  return {
                    ...section,
                    heading: section.heading || titleLine,
                    headingEnabled: true,
                    body: section.body ? `${section.body}\n\n${body}` : body,
                    bodyEnabled: true,
                  };
                }
                return {
                  ...section,
                  body: section.body ? `${section.body}\n\n${text.trim()}` : text.trim(),
                  bodyEnabled: true,
                };
              }),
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
          });
        }
      }
      if (nextPhotos.length) {
        setDraft((prev) => {
          if (!sectionId) return { ...prev, loosePhotos: [...prev.loosePhotos, ...nextPhotos] };
          return {
            ...prev,
            sections: prev.sections.map((s) =>
              s.id === sectionId ? { ...s, photos: [...s.photos, ...nextPhotos] } : s,
            ),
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
      setStatus('Нужны заголовок, текст и хотя бы одно фото в блоках');
      setStep(2);
      return;
    }
    setBusy(true);
    setFigmaPreview(null);
    try {
      const { materials, assets } = stripDraftToMaterials(draft);
      const design = applyStripDesignSettings(settings);
      const draftProject = buildProjectFromMaterials('Учебная книга', materials, assets, design);
      let measurer: TextMeasurer = createHeuristicMeasurer();
      let measureMode = 'эвристика';
      if (pluginOnline) {
        setStatus('Измеряю текст через Figma…');
        measurer = createBridgeMeasurer();
        measureMode = 'Figma textAutoResize=HEIGHT';
      } else {
        setStatus(mode === 'append' ? 'Генерирую ещё варианты…' : 'Сверстываю книгу…');
      }
      const result = await composeBookProjectVariants(draftProject, {
        seed: Date.now() % 1_000_000,
        variantCount: 3,
        measurer,
        preferPoster: settings.allowPosterSpreads && settings.facingPages,
        forcedGridId: settings.gridPresetId === GRID_PRESET_AUTO ? 'auto' : settings.gridPresetId,
        format: settings.format,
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
      if (mode !== 'append' || !activeVersionId) {
        setActiveVersionId(nextVersions[0]?.id);
        setActiveSpreadId(nextVersions[0]?.spreads[0]?.id);
      }
      const pageCount = nextVersions[0]?.pages.length ?? 0;
      const spreadCount = nextVersions[0]?.spreads.length ?? 0;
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
          ? `${mode === 'append' ? 'Добавлено' : 'Готово'}: ${result.versions.length} вар. · ${pageCount} полос · ${spreadCount} разворотов · ${measureMode}`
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
        showGrid: settings.exportShowGrid,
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

  function moveSection(id: string, dir: -1 | 1) {
    setDraft((prev) => {
      const sorted = [...prev.sections].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((s) => s.id === id);
      const swap = idx + dir;
      if (idx < 0 || swap < 0 || swap >= sorted.length) return prev;
      const a = sorted[idx];
      const b = sorted[swap];
      return {
        ...prev,
        sections: prev.sections.map((s) => {
          if (s.id === a.id) return { ...s, order: b.order };
          if (s.id === b.id) return { ...s, order: a.order };
          return s;
        }),
      };
    });
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-3 py-3">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-base font-semibold tracking-tight">Швейцар</h1>
          <p className="text-2xs text-muted-foreground">Книга · развороты · главы</p>
        </div>
        <Badge variant={pluginOnline ? 'default' : 'muted'}>{pluginOnline ? 'online' : 'offline'}</Badge>
      </header>

      <div className="shrink-0">
        <StepNav step={step} onChange={setStep} unlockedThrough={unlockedThrough} />
      </div>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {step === 1 && (
          <PanelScroll contentClassName="space-y-4">
              <Hint>
                Выберите формат и кегль. Сетку и композицию программа подберёт сама по составу
                материалов (текст, фото, врезки). При желании сетку можно зафиксировать в
                «Дополнительно».
              </Hint>

              <Field label="Формат страницы">
                <div className="grid grid-cols-3 gap-1.5">
                  {(Object.keys(FORMAT_LABELS) as PageFormatId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={`rounded-md border px-2 py-1.5 text-2xs ${
                        settings.format === id
                          ? 'border-foreground bg-muted font-medium'
                          : 'border-border'
                      }`}
                      onClick={() => setSettings((prev) => withFormat(prev, id))}
                    >
                      {FORMAT_LABELS[id]}
                    </button>
                  ))}
                </div>
              </Field>

              <p className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-2xs text-muted-foreground">
                Сетка: <span className="font-medium text-foreground">Авто</span>
                {settings.gridPresetId !== GRID_PRESET_AUTO
                  ? ` → зафиксирована «${getBlueprint(settings.gridPresetId)?.nameRu ?? settings.gridPresetId}»`
                  : ` · базовая линия ${gridBaseline} pt · ${formatBlueprints.length} пресетов в библиотеке`}
              </p>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Кегль текста, pt">
                  <Input
                    type="number"
                    min={8}
                    max={14}
                    step={0.5}
                    value={settings.metrics.body.size}
                    onChange={(e) => {
                      const size = Number(e.target.value) || 10;
                      setSettings((prev) =>
                        patchRoleMetrics(prev, 'body', {
                          size,
                          lineHeight: Math.max(size + 2, prev.metrics.body.lineHeight),
                        }),
                      );
                    }}
                  />
                </Field>
                <Field label="Интерлиньяж, pt">
                  <Input
                    type="number"
                    min={10}
                    max={22}
                    step={0.5}
                    value={settings.metrics.body.lineHeight}
                    onChange={(e) =>
                      setSettings((prev) =>
                        patchRoleMetrics(prev, 'body', {
                          lineHeight: Number(e.target.value) || 14,
                        }),
                      )
                    }
                  />
                </Field>
              </div>

              <Field label="Плотность полей">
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

              <div className="space-y-2 rounded-md border border-border px-3 py-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={settings.facingPages}
                    onChange={(e) => patchSettings({ facingPages: e.target.checked })}
                  />
                  Развороты (левая / правая, зеркальные поля)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={settings.allowPosterSpreads}
                    disabled={!settings.facingPages}
                    onChange={(e) => patchSettings({ allowPosterSpreads: e.target.checked })}
                  />
                  Плакатные развороты (фото на две полосы)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={settings.showGridOverlay}
                    onChange={(e) => patchSettings({ showGridOverlay: e.target.checked })}
                  />
                  Сетка на превью
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={settings.exportShowGrid}
                    onChange={(e) => patchSettings({ exportShowGrid: e.target.checked })}
                  />
                  Сетка при экспорте в Figma (layoutGrids)
                </label>
              </div>

              <Separator />
              <p className="text-xs font-medium">Цвета</p>
              <p className="text-2xs text-muted-foreground">
                Раньше цвета были зафиксированы в пресете. Теперь их можно задать здесь — они
                применяются к фону страницы, обычному тексту, заголовкам и акценту.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <ColorField
                  label="Фон"
                  value={settings.colors.paper}
                  onChange={(paper) =>
                    patchSettings({ colors: { ...settings.colors, paper } })
                  }
                />
                <ColorField
                  label="Текст"
                  value={settings.colors.text}
                  onChange={(text) => patchSettings({ colors: { ...settings.colors, text } })}
                />
                <ColorField
                  label="Заголовки"
                  value={settings.colors.heading}
                  onChange={(heading) =>
                    patchSettings({ colors: { ...settings.colors, heading } })
                  }
                />
                <ColorField
                  label="Акцент"
                  value={settings.colors.accent}
                  onChange={(accent) =>
                    patchSettings({ colors: { ...settings.colors, accent } })
                  }
                />
              </div>

              <Separator />
              <p className="text-xs font-medium">Шрифты</p>
              <FontPicker
                label="Шрифт заголовков (рубрика, заголовок, подзаголовок, цитата, фактоид)"
                value={settings.headingFont}
                onChange={(headingFont) => patchSettings({ headingFont })}
                pluginOnline={pluginOnline}
                disabled={busy}
              />
              <FontPicker
                label="Шрифт текста (лид, основной текст, подписи, кредит, сноски, колонтитул)"
                value={settings.bodyFont}
                onChange={(bodyFont) => patchSettings({ bodyFont })}
                pluginOnline={pluginOnline}
                disabled={busy}
              />

              <details className="rounded-md border border-border px-2 py-2">
                <summary className="cursor-pointer text-xs font-medium">
                  Дополнительно — сетка и кегли ролей
                </summary>
                <div className="mt-3 space-y-3">
                  <div>
                    <p className="mb-1.5 text-xs font-medium">Модульная сетка</p>
                    <p className="mb-2 text-2xs text-muted-foreground">
                      По умолчанию «Авто»: движок перебирает пресеты Бокмана под контент. Можно
                      зафиксировать одну сетку.
                    </p>
                    <div className="mb-2">
                      <button
                        type="button"
                        className={`rounded-md border px-2.5 py-1.5 text-2xs ${
                          settings.gridPresetId === GRID_PRESET_AUTO
                            ? 'border-foreground bg-muted font-medium'
                            : 'border-border'
                        }`}
                        onClick={() => patchSettings({ gridPresetId: GRID_PRESET_AUTO })}
                      >
                        Авто (по контенту)
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {formatBlueprints.map((bp) => (
                        <GridThumbnail
                          key={bp.id}
                          blueprint={bp}
                          pageWidth={formatPageSize.width}
                          pageHeight={formatPageSize.height}
                          baseline={gridBaseline}
                          selected={settings.gridPresetId === bp.id}
                          onSelect={() => patchSettings({ gridPresetId: bp.id })}
                        />
                      ))}
                    </div>
                    {settings.gridPresetId !== GRID_PRESET_AUTO && (
                      <p className="mt-1.5 text-[10px] text-muted-foreground">
                        Подходит:{' '}
                        {(getBlueprint(settings.gridPresetId)?.uses ?? [])
                          .map((u) => USE_CASE_LABELS[u] ?? u)
                          .join(', ') || '—'}
                      </p>
                    )}
                  </div>
                  <Separator />
                  <p className="text-xs font-medium">Кегли ролей</p>
                  {TEXT_STYLE_ROLES.map((role) => (
                    <RoleMetricsEditor
                      key={role}
                      role={role}
                      value={settings.metrics[role]}
                      disabled={busy}
                      onChange={(patch) =>
                        setSettings((prev) => patchRoleMetrics(prev, role as TextStyleRole, patch))
                      }
                    />
                  ))}
                </div>
              </details>

              <div className="flex justify-end">
                <Button onClick={() => setStep(2)}>
                  Далее: материалы
                  <ChevronRight />
                </Button>
              </div>
          </PanelScroll>
        )}

        {step === 2 && (
          <PanelScroll contentClassName="space-y-4">
              <Hint>
                Содержимое делится на смысловые блоки: заголовок (+ рубрика/подзаголовок/лид) и текст
                (+ врезки и фото блока). Можно добавить несколько блоков и менять их порядок.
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
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      sections: [
                        ...prev.sections,
                        createEmptySection(
                          (prev.sections.reduce((m, s) => Math.max(m, s.order), 0) || 0) + 10,
                          `Блок ${prev.sections.length + 1}`,
                        ),
                      ],
                    }))
                  }
                >
                  <Plus />
                  Блок
                </Button>
              </div>

              <ChromeFields
                draft={draft}
                setDraft={setDraft}
                busy={busy}
                pluginOnline={pluginOnline}
                onTake={(target) => void takeText(draft.sections[0]?.id ?? '', target)}
              />

              {[...draft.sections]
                .sort((a, b) => a.order - b.order)
                .map((section, index) => (
                  <SectionCard
                    key={section.id}
                    section={section}
                    index={index}
                    busy={busy}
                    pluginOnline={pluginOnline}
                    onChange={(patch) =>
                      setDraft((prev) => ({
                        ...prev,
                        sections: prev.sections.map((s) =>
                          s.id === section.id ? { ...s, ...patch } : s,
                        ),
                      }))
                    }
                    onRemove={() =>
                      setDraft((prev) => ({
                        ...prev,
                        sections:
                          prev.sections.length <= 1
                            ? prev.sections
                            : prev.sections.filter((s) => s.id !== section.id),
                      }))
                    }
                    onMoveUp={() => moveSection(section.id, -1)}
                    onMoveDown={() => moveSection(section.id, 1)}
                    onTake={(target) => void takeText(section.id, target)}
                    onImportImages={() => void importImages(section.id)}
                    onFiles={(files) => void onFilesSelected(files, section.id)}
                    onCaption={(photoId) => void takeCaption(photoId, section.id)}
                  />
                ))}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Фото вне блоков</Label>
                  <div className="flex gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || !pluginOnline}
                      onClick={() => void importImages()}
                    >
                      <MousePointerClick />
                      Из выделения
                    </Button>
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-input px-2 text-xs">
                      <Upload className="size-4" />
                      Файлы
                      <input
                        type="file"
                        className="sr-only"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => {
                          void onFilesSelected(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                {draft.loosePhotos.length === 0 ? (
                  <p className="text-2xs text-muted-foreground">Нет отдельных фото.</p>
                ) : (
                  <PhotoList
                    photos={draft.loosePhotos}
                    busy={busy}
                    pluginOnline={pluginOnline}
                    onChange={(photos) => setDraft((prev) => ({ ...prev, loosePhotos: photos }))}
                    onCaption={(id) => void takeCaption(id)}
                  />
                )}
              </div>

              <div className="rounded-md border border-dashed border-border px-3 py-2 text-2xs text-muted-foreground">
                Блоков {summary.sections} · заголовок {summary.hasHeading ? '✓' : '—'} · текст{' '}
                {summary.hasBody ? '✓' : '—'} · фото {summary.photos} · {summary.totalChars} симв.
              </div>

              <LlmPanel
                llmSettings={llmSettings}
                onSettingsChange={setLlmSettings}
                onPersistSettings={persistLlmSettings}
                draft={draft}
                onApplyMarkup={(next) => {
                  setDraft(next);
                  setVersions([]);
                  setProject(null);
                }}
                activeVersion={activeVersion}
                activePage={activePage}
                pageSummaries={pageSummaries}
                figmaPreview={figmaPreview}
                onLlmScore={(versionId, score) =>
                  setLlmScores((prev) => ({ ...prev, [versionId]: score }))
                }
                busy={busy}
                setBusy={setBusy}
                setStatus={setStatus}
                pluginOnline={pluginOnline}
              />

              <div className="flex justify-between gap-2">
                <Button variant="outline" onClick={() => setStep(1)}>
                  <ChevronLeft />
                  Назад
                </Button>
                <Button onClick={() => void composePage('replace')} disabled={busy || !summary.ready}>
                  {busy ? <Loader2 className="animate-spin" /> : <LayoutTemplate />}
                  Сверстать книгу
                </Button>
              </div>
          </PanelScroll>
        )}

        {step === 3 && (
          <PanelScroll contentClassName="flex flex-col gap-3">
            <Hint>
              Варианты книги с разворотами. Экспорт создаёт именованные полосы и группы разворотов в
              Figma.
            </Hint>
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
                  <Button
                    size="sm"
                    disabled={busy || !pluginOnline || !activeVersion}
                    onClick={() => void exportToFigma()}
                  >
                    {busy ? <Loader2 className="animate-spin" /> : <LayoutTemplate />}
                    Экспортировать в Figma
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !pluginOnline || !activePage}
                    onClick={() => void requestFigmaPreview()}
                  >
                    PNG из Figma
                  </Button>
                </div>

                {activeVersion && (
                  <p className="text-xs text-muted-foreground">
                    {activeVersion.label ?? activeVersion.id} · {activeVersion.pages.length} полос ·{' '}
                    {activeVersion.spreads.length} разворотов · оценка{' '}
                    {activeVersion.score.total.toFixed(2)}
                    {typeof llmScores[activeVersion.id] === 'number'
                      ? ` · LLM ${llmScores[activeVersion.id]!.toFixed(2)}`
                      : ''}
                  </p>
                )}

                {warnings.length > 0 && (
                  <ul className="space-y-1 text-2xs text-muted-foreground">
                    {warnings.map((w) => (
                      <li key={w}>• {w}</li>
                    ))}
                  </ul>
                )}

                {/* Сетка и превью выше GigaChat — иначе высокий блок LLM выталкивает превью под футер */}
                <div className="grid grid-cols-2 gap-2">
                  {sortedVersions.map((version) => {
                    const spread = version.spreads[0];
                    const selected = version.id === activeVersion?.id;
                    const llm = llmScores[version.id];
                    return (
                      <button
                        key={version.id}
                        type="button"
                        onClick={() => {
                          setActiveVersionId(version.id);
                          setActiveSpreadId(version.spreads[0]?.id);
                          setFigmaPreview(null);
                        }}
                        className={`overflow-hidden rounded-md border text-left ${
                          selected
                            ? 'border-foreground ring-1 ring-foreground'
                            : 'border-border hover:border-muted-foreground'
                        }`}
                      >
                        {project && spread ? (
                          <SpreadPreview
                            project={project}
                            spread={spread}
                            pages={version.pages}
                            showGrid={settings.showGridOverlay}
                            className="aspect-[3/2] w-full bg-white"
                          />
                        ) : project && version.pages[0] ? (
                          <PagePreview
                            project={project}
                            page={version.pages[0]}
                            showGrid={settings.showGridOverlay}
                            className="aspect-[3/4] w-full bg-white"
                          />
                        ) : null}
                        <div className="space-y-0.5 border-t border-border px-2 py-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-2xs font-medium">
                              {version.label ?? version.id} · {version.pages.length} п.
                            </span>
                            <span className="text-2xs tabular-nums text-muted-foreground">
                              {version.score.total.toFixed(2)}
                              {typeof llm === 'number' ? ` / ${llm.toFixed(2)}` : ''}
                            </span>
                          </div>
                          <p className="truncate text-[10px] text-muted-foreground">
                            Сетка: {gridLabelRu(version.pages[0]?.gridId ?? '')}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {project && activeVersion && activeSpread && (
                  <div className="space-y-2 rounded-md border border-border bg-muted/40 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={
                          activeVersion.spreads.findIndex((s) => s.id === activeSpread.id) <= 0
                        }
                        onClick={() => {
                          const idx = activeVersion.spreads.findIndex(
                            (s) => s.id === activeSpread.id,
                          );
                          const prev = activeVersion.spreads[idx - 1];
                          if (prev) {
                            setActiveSpreadId(prev.id);
                            setFigmaPreview(null);
                          }
                        }}
                      >
                        <ChevronLeft />
                        Разворот
                      </Button>
                      <p className="min-w-0 flex-1 truncate text-center text-2xs text-muted-foreground">
                        {activeSpread.label ?? activeSpread.id}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={
                          activeVersion.spreads.findIndex((s) => s.id === activeSpread.id) >=
                          activeVersion.spreads.length - 1
                        }
                        onClick={() => {
                          const idx = activeVersion.spreads.findIndex(
                            (s) => s.id === activeSpread.id,
                          );
                          const next = activeVersion.spreads[idx + 1];
                          if (next) {
                            setActiveSpreadId(next.id);
                            setFigmaPreview(null);
                          }
                        }}
                      >
                        Разворот
                        <ChevronRight />
                      </Button>
                    </div>
                    <SpreadPreview
                      project={project}
                      spread={activeSpread}
                      pages={activeVersion.pages}
                      showGrid={settings.showGridOverlay}
                      className="mx-auto aspect-[3/2] max-h-48 w-full bg-white"
                    />
                    {figmaPreview && (
                      <img
                        src={figmaPreview}
                        alt="Превью Figma"
                        className="mx-auto mt-2 max-h-36 w-full object-contain"
                      />
                    )}
                  </div>
                )}

                <LlmPanel
                  compact
                  llmSettings={llmSettings}
                  onSettingsChange={setLlmSettings}
                  onPersistSettings={persistLlmSettings}
                  draft={draft}
                  onApplyMarkup={(next) => {
                    setDraft(next);
                    setStep(2);
                  }}
                  activeVersion={activeVersion}
                  activePage={activePage}
                  pageSummaries={pageSummaries}
                  figmaPreview={figmaPreview}
                  onLlmScore={(versionId, score) =>
                    setLlmScores((prev) => ({ ...prev, [versionId]: score }))
                  }
                  busy={busy}
                  setBusy={setBusy}
                  setStatus={setStatus}
                  pluginOnline={pluginOnline}
                />
              </>
            )}
            <Button variant="outline" onClick={() => setStep(2)}>
              <ChevronLeft />
              Материалы
            </Button>
          </PanelScroll>
        )}
      </main>

      <footer className="shrink-0 border-t border-border bg-background px-3 py-2 text-2xs text-muted-foreground">
        {status}
      </footer>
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

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-2xs">{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={normalizeHex(value)}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-10 cursor-pointer rounded border border-input bg-background"
        />
        <Input value={value} onChange={(e) => onChange(e.target.value)} className="font-mono text-xs" />
      </div>
    </div>
  );
}

function normalizeHex(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#161616';
}

function ChromeFields({
  draft,
  setDraft,
  busy,
  pluginOnline,
  onTake,
}: {
  draft: StripDraft;
  setDraft: (fn: (prev: StripDraft) => StripDraft) => void;
  busy: boolean;
  pluginOnline: boolean;
  onTake: (target: SelectionTextTarget) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border p-2">
      <p className="text-xs font-medium">Колонтитул и номер страницы</p>
      <label className="flex items-center gap-2 text-2xs">
        <input
          type="checkbox"
          checked={draft.runningHeaderEnabled}
          onChange={(e) => setDraft((prev) => ({ ...prev, runningHeaderEnabled: e.target.checked }))}
        />
        Колонтитул
      </label>
      {draft.runningHeaderEnabled && (
        <div className="flex gap-2">
          <Input
            value={draft.runningHeader}
            disabled={busy}
            onChange={(e) => setDraft((prev) => ({ ...prev, runningHeader: e.target.value }))}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !pluginOnline}
            onClick={() => onTake('runningHeader')}
          >
            <MousePointerClick />
          </Button>
        </div>
      )}
      <label className="flex items-center gap-2 text-2xs">
        <input
          type="checkbox"
          checked={draft.folioEnabled}
          onChange={(e) => setDraft((prev) => ({ ...prev, folioEnabled: e.target.checked }))}
        />
        Номер страницы
      </label>
      {draft.folioEnabled && (
        <Input
          value={draft.folio}
          disabled={busy}
          onChange={(e) => setDraft((prev) => ({ ...prev, folio: e.target.value }))}
        />
      )}
    </div>
  );
}

function SectionCard({
  section,
  index,
  busy,
  pluginOnline,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
  onTake,
  onImportImages,
  onFiles,
  onCaption,
}: {
  section: ContentSection;
  index: number;
  busy: boolean;
  pluginOnline: boolean;
  onChange: (patch: Partial<ContentSection>) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onTake: (target: SelectionTextTarget) => void;
  onImportImages: () => void;
  onFiles: (files: FileList | null) => void;
  onCaption: (photoId: string) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border p-2">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            checked={section.enabled}
            onChange={(e) => onChange({ enabled: e.target.checked })}
          />
          <Input
            className="h-7"
            value={section.title}
            disabled={busy}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </label>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onMoveUp}>
            <ChevronUp />
          </Button>
          <Button variant="ghost" size="sm" onClick={onMoveDown}>
            <ChevronDown />
          </Button>
          <Button variant="ghost" size="sm" onClick={onRemove}>
            <Trash2 />
          </Button>
        </div>
      </div>
      <p className="text-2xs text-muted-foreground">Блок {index + 1} · порядок {section.order}</p>

      {section.enabled && (
        <>
          <SectionField
            label={ROLE_LABELS_RU.kicker}
            enabled={section.kickerEnabled}
            onEnabled={(kickerEnabled) => onChange({ kickerEnabled })}
            value={section.kicker}
            onValue={(kicker) => onChange({ kicker })}
            rows={1}
            busy={busy}
            pluginOnline={pluginOnline}
            onTake={() => onTake('kicker')}
          />
          <SectionField
            label={ROLE_LABELS_RU.heading}
            enabled={section.headingEnabled}
            onEnabled={(headingEnabled) => onChange({ headingEnabled })}
            value={section.heading}
            onValue={(heading) => onChange({ heading })}
            rows={2}
            busy={busy}
            pluginOnline={pluginOnline}
            onTake={() => onTake('heading')}
          />
          <SectionField
            label={ROLE_LABELS_RU.subheading}
            enabled={section.subheadingEnabled}
            onEnabled={(subheadingEnabled) => onChange({ subheadingEnabled })}
            value={section.subheading}
            onValue={(subheading) => onChange({ subheading })}
            rows={2}
            busy={busy}
            pluginOnline={pluginOnline}
            onTake={() => onTake('subheading')}
          />
          <SectionField
            label={ROLE_LABELS_RU.lead}
            enabled={section.leadEnabled}
            onEnabled={(leadEnabled) => onChange({ leadEnabled })}
            value={section.lead}
            onValue={(lead) => onChange({ lead })}
            rows={2}
            busy={busy}
            pluginOnline={pluginOnline}
            onTake={() => onTake('lead')}
          />
          <SectionField
            label={ROLE_LABELS_RU.body}
            enabled={section.bodyEnabled}
            onEnabled={(bodyEnabled) => onChange({ bodyEnabled })}
            value={section.body}
            onValue={(body) => onChange({ body })}
            rows={5}
            busy={busy}
            pluginOnline={pluginOnline}
            onTake={() => onTake('body')}
          />

          <MiniList
            title="Фактоиды"
            items={section.facts}
            busy={busy}
            onAdd={() =>
              onChange({
                facts: [...section.facts, { id: createId('fact'), text: '', enabled: true }],
              })
            }
            onChange={(facts) => onChange({ facts })}
          />
          <MiniList
            title="Выносные цитаты"
            items={section.quotes}
            busy={busy}
            onAdd={() =>
              onChange({
                quotes: [...section.quotes, { id: createId('quote'), text: '', enabled: true }],
              })
            }
            onChange={(quotes) => onChange({ quotes })}
          />

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-2xs">Фото блока</Label>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !pluginOnline}
                  onClick={onImportImages}
                >
                  <MousePointerClick />
                </Button>
                <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-input px-2 text-2xs">
                  <Upload className="size-3.5" />
                  <input
                    type="file"
                    className="sr-only"
                    multiple
                    accept="image/jpeg,image/png,image/webp,.txt,.md"
                    onChange={(e) => {
                      onFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
            <PhotoList
              photos={section.photos}
              busy={busy}
              pluginOnline={pluginOnline}
              onChange={(photos) => onChange({ photos })}
              onCaption={onCaption}
            />
          </div>
        </>
      )}
    </div>
  );
}

function SectionField({
  label,
  enabled,
  onEnabled,
  value,
  onValue,
  rows,
  busy,
  pluginOnline,
  onTake,
}: {
  label: string;
  enabled: boolean;
  onEnabled: (v: boolean) => void;
  value: string;
  onValue: (v: string) => void;
  rows: number;
  busy: boolean;
  pluginOnline: boolean;
  onTake: () => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-2xs font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => onEnabled(e.target.checked)} />
          {label}
        </label>
        <Button variant="ghost" size="sm" disabled={busy || !pluginOnline} onClick={onTake}>
          <MousePointerClick />
        </Button>
      </div>
      {enabled && (
        <Textarea
          value={value}
          rows={rows}
          disabled={busy}
          onChange={(e) => onValue(e.target.value)}
        />
      )}
    </div>
  );
}

function MiniList({
  title,
  items,
  busy,
  onAdd,
  onChange,
}: {
  title: string;
  items: Array<{ id: string; text: string; enabled: boolean }>;
  busy: boolean;
  onAdd: () => void;
  onChange: (items: Array<{ id: string; text: string; enabled: boolean }>) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <Label className="text-2xs">{title}</Label>
        <Button variant="outline" size="sm" disabled={busy} onClick={onAdd}>
          <Plus />
        </Button>
      </div>
      {items.map((item) => (
        <div key={item.id} className="space-y-1 rounded border border-border/70 p-1.5">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-2xs">
              <input
                type="checkbox"
                checked={item.enabled}
                onChange={(e) =>
                  onChange(
                    items.map((x) => (x.id === item.id ? { ...x, enabled: e.target.checked } : x)),
                  )
                }
              />
              на полосе
            </label>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange(items.filter((x) => x.id !== item.id))}
            >
              <Trash2 />
            </Button>
          </div>
          {item.enabled && (
            <Textarea
              rows={2}
              value={item.text}
              disabled={busy}
              onChange={(e) =>
                onChange(items.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x)))
              }
            />
          )}
        </div>
      ))}
    </div>
  );
}

function PhotoList({
  photos,
  busy,
  pluginOnline,
  onChange,
  onCaption,
}: {
  photos: StripPhoto[];
  busy: boolean;
  pluginOnline: boolean;
  onChange: (photos: StripPhoto[]) => void;
  onCaption: (id: string) => void;
}) {
  if (!photos.length) {
    return <p className="text-2xs text-muted-foreground">Нет фото.</p>;
  }
  return (
    <ul className="space-y-2">
      {photos.map((photo) => (
        <li key={photo.id} className="space-y-1 rounded border border-border/70 p-1.5">
          <div className="flex items-start gap-2">
            <label className="mt-1 flex items-center gap-1 text-2xs">
              <input
                type="checkbox"
                checked={photo.enabled}
                onChange={(e) =>
                  onChange(
                    photos.map((p) => (p.id === photo.id ? { ...p, enabled: e.target.checked } : p)),
                  )
                }
              />
            </label>
            {photo.dataUrl ? (
              <img src={photo.dataUrl} alt="" className="size-12 rounded object-cover" />
            ) : (
              <div className="flex size-12 items-center justify-center rounded bg-muted">
                <ImagePlus className="size-4 text-muted-foreground" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <p className="truncate text-2xs font-medium">{photo.name}</p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onChange(photos.filter((p) => p.id !== photo.id))}
                >
                  <Trash2 />
                </Button>
              </div>
              <label className="flex items-center gap-1 text-2xs">
                <input
                  type="checkbox"
                  checked={photo.captionEnabled}
                  onChange={(e) =>
                    onChange(
                      photos.map((p) =>
                        p.id === photo.id ? { ...p, captionEnabled: e.target.checked } : p,
                      ),
                    )
                  }
                />
                Подпись
              </label>
              {photo.captionEnabled && (
                <div className="space-y-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || !pluginOnline}
                    onClick={() => onCaption(photo.id)}
                  >
                    <MousePointerClick />
                    Из выделения
                  </Button>
                  <Textarea
                    rows={2}
                    value={photo.caption}
                    disabled={busy}
                    onChange={(e) =>
                      onChange(
                        photos.map((p) =>
                          p.id === photo.id ? { ...p, caption: e.target.value } : p,
                        ),
                      )
                    }
                  />
                </div>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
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

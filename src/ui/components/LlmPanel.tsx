import { useMemo, useState, type ReactNode } from 'react';
import {
  Bot,
  Check,
  ClipboardCheck,
  Loader2,
  ScanSearch,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  createLlmProvider,
  DEFAULT_LLM_SETTINGS,
  markupToStripDraft,
  sharedSessionUsage,
  type ContentCheckResult,
  type LayoutCritiqueResult,
  type LlmSettings,
  type MarkupResult,
  type SessionUsageSnapshot,
} from '@core/llm';
import type { LayoutVersion, PageLayout } from '@core/schema';
import type { StripDraft } from '@core/strip-draft';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type Props = {
  llmSettings: LlmSettings;
  onSettingsChange: (next: LlmSettings) => void;
  onPersistSettings: (next: LlmSettings) => Promise<void>;
  draft: StripDraft;
  onApplyMarkup: (next: StripDraft) => void;
  activeVersion?: LayoutVersion;
  activePage?: PageLayout;
  pageSummaries: string[];
  figmaPreview: string | null;
  onLlmScore: (versionId: string, score: number) => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
  setStatus: (s: string) => void;
  pluginOnline: boolean;
  /** На шаге вариантов — без большого textarea разметки в первом экране */
  compact?: boolean;
};

export function LlmPanel(props: Props) {
  const [openSettings, setOpenSettings] = useState(false);
  const [rawForMarkup, setRawForMarkup] = useState('');
  const [proposal, setProposal] = useState<MarkupResult | null>(null);
  const [check, setCheck] = useState<ContentCheckResult | null>(null);
  const [critique, setCritique] = useState<LayoutCritiqueResult | null>(null);
  const [usage, setUsage] = useState<SessionUsageSnapshot>(() => sharedSessionUsage.snapshot());

  const providerLabel = useMemo(() => {
    if (props.llmSettings.provider === 'mock' || props.llmSettings.transport === 'mock') {
      return 'mock';
    }
    return props.llmSettings.transport === 'direct' ? 'GigaChat direct' : 'GigaChat proxy';
  }, [props.llmSettings]);

  function refreshUsage() {
    setUsage(sharedSessionUsage.snapshot());
  }

  function patch(partial: Partial<LlmSettings>) {
    props.onSettingsChange({ ...props.llmSettings, ...partial });
  }

  async function saveSettings() {
    props.setBusy(true);
    try {
      await props.onPersistSettings(props.llmSettings);
      props.setStatus('Настройки GigaChat сохранены в clientStorage');
      setOpenSettings(false);
    } catch (error) {
      props.setStatus(error instanceof Error ? error.message : 'Ошибка сохранения настроек');
    } finally {
      props.setBusy(false);
    }
  }

  function makeProvider() {
    return createLlmProvider({ settings: props.llmSettings });
  }

  async function runMarkup() {
    const text =
      rawForMarkup.trim() ||
      props.draft.sections
        .map((s) => [s.heading, s.body].filter(Boolean).join('\n'))
        .join('\n\n');
    if (!text.trim()) {
      props.setStatus('Нет текста для разметки');
      return;
    }
    props.setBusy(true);
    setProposal(null);
    try {
      const result = await makeProvider().markupContent(text);
      setProposal(result);
      refreshUsage();
      const snap = sharedSessionUsage.snapshot();
      props.setStatus(
        `Разметка: ${result.sections.length} блок(ов) · сессия ${snap.totalTokens} ток.`,
      );
    } catch (error) {
      props.setStatus(error instanceof Error ? error.message : 'Ошибка разметки');
    } finally {
      props.setBusy(false);
    }
  }

  async function runCheck() {
    props.setBusy(true);
    setCheck(null);
    try {
      const result = await makeProvider().checkContent(props.draft);
      setCheck(result);
      refreshUsage();
      props.setStatus(result.summary || `Замечаний: ${result.issues.length}`);
    } catch (error) {
      props.setStatus(error instanceof Error ? error.message : 'Ошибка проверки');
    } finally {
      props.setBusy(false);
    }
  }

  async function runCritique() {
    if (!props.activeVersion) {
      props.setStatus('Нет варианта для оценки');
      return;
    }
    props.setBusy(true);
    setCritique(null);
    try {
      const description = [
        `Вариант: ${props.activeVersion.label ?? props.activeVersion.id}`,
        `Полос: ${props.activeVersion.pages.length}, разворотов: ${props.activeVersion.spreads.length}`,
        `Оценка движка: ${props.activeVersion.score.total.toFixed(3)}`,
        'Полосы:',
        ...props.pageSummaries.map((line, i) => `${i + 1}. ${line}`),
      ].join('\n');
      const result = await makeProvider().critiqueLayout({
        description,
        imageBase64: props.figmaPreview ?? undefined,
      });
      setCritique(result);
      props.onLlmScore(props.activeVersion.id, result.score);
      refreshUsage();
      props.setStatus(`Критика: ${result.score.toFixed(2)} · ${result.summary}`);
    } catch (error) {
      props.setStatus(error instanceof Error ? error.message : 'Ошибка оценки');
    } finally {
      props.setBusy(false);
    }
  }

  function acceptProposal() {
    if (!proposal) return;
    props.onApplyMarkup(markupToStripDraft(proposal, { keepPhotosFrom: props.draft }));
    setProposal(null);
    props.setStatus('Разметка принята — проверьте блоки');
  }

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/30 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <Bot className="size-4 shrink-0" />
            <p className="text-xs font-medium">GigaChat</p>
            <Badge variant="muted">{providerLabel}</Badge>
            {!props.llmSettings.allowSend && props.llmSettings.transport !== 'mock' && (
              <Badge variant="muted">выкл.</Badge>
            )}
          </div>
          <p className="text-2xs text-muted-foreground">
            Опционально. Текст и скриншоты уходят наружу только после явного разрешения и по кнопке.
          </p>
          <p className="text-2xs tabular-nums text-muted-foreground">
            Сессия: {usage.totalTokens.toLocaleString('ru-RU')} ток. · {usage.calls} вызов.
            {usage.byOperation.markup ? ` · разметка ${usage.byOperation.markup}` : ''}
            {usage.byOperation.check ? ` · проверка ${usage.byOperation.check}` : ''}
            {usage.byOperation.critique ? ` · критика ${usage.byOperation.critique}` : ''}{' '}
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => {
                sharedSessionUsage.reset();
                refreshUsage();
              }}
            >
              сбросить
            </button>
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          type="button"
          onClick={() => setOpenSettings((v) => !v)}
        >
          <Settings2 />
          Настройки
        </Button>
      </div>

      {openSettings && (
        <div className="space-y-3 rounded-md border border-dashed border-border bg-background p-3">
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={props.llmSettings.allowSend}
              onChange={(e) => patch({ allowSend: e.target.checked })}
            />
            <span>
              <span className="font-medium">Разрешить отправку в GigaChat</span>
              <span className="mt-0.5 block text-2xs text-muted-foreground">
                По умолчанию выключено. Материалы покинут компьютер и попадут в API Сбера.
              </span>
            </span>
          </label>

          <Field label="Провайдер">
            <select
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              value={props.llmSettings.provider}
              onChange={(e) =>
                patch({
                  provider: e.target.value as LlmSettings['provider'],
                  transport:
                    e.target.value === 'mock' ? 'mock' : props.llmSettings.transport === 'mock'
                      ? 'proxy'
                      : props.llmSettings.transport,
                })
              }
            >
              <option value="gigachat">GigaChat (по умолчанию)</option>
              <option value="mock">Mock / dry-run (без сети)</option>
            </select>
          </Field>

          {props.llmSettings.provider === 'gigachat' && (
            <>
              <Field label="Транспорт">
                <select
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  value={props.llmSettings.transport}
                  onChange={(e) =>
                    patch({ transport: e.target.value as LlmSettings['transport'] })
                  }
                >
                  <option value="proxy">Локальный прокси (рекомендуется)</option>
                  <option value="direct">Прямой вызов (скорее всего CORS/TLS)</option>
                  <option value="mock">Mock</option>
                </select>
              </Field>

              <Field label="Ключ авторизации (Authorization key)">
                <Input
                  type="password"
                  autoComplete="off"
                  placeholder="Base64-ключ из кабинета GigaChat"
                  value={props.llmSettings.credentials}
                  onChange={(e) => patch({ credentials: e.target.value })}
                />
                <p className="text-2xs text-muted-foreground">
                  Хранится только в figma.clientStorage. В репозиторий не попадает.
                </p>
              </Field>

              <div className="grid grid-cols-2 gap-2">
                <Field label="Scope">
                  <Input
                    value={props.llmSettings.scope}
                    onChange={(e) => patch({ scope: e.target.value })}
                  />
                </Field>
                <Field label="Модель">
                  <select
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                    value={props.llmSettings.model}
                    onChange={(e) => patch({ model: e.target.value })}
                  >
                    <option value="GigaChat-2-Pro">GigaChat-2-Pro (пул 40M)</option>
                    <option value="GigaChat-2">GigaChat-2 Lite (пул 250M)</option>
                    <option value="GigaChat-2-Max">GigaChat-2-Max (пул 25M)</option>
                    <option value="GigaChat-3-Ultra">GigaChat-3-Ultra (пул 50M)</option>
                  </select>
                </Field>
              </div>
              <Field label="Лимит символов на запрос">
                <Input
                  type="number"
                  min={2000}
                  max={100000}
                  step={1000}
                  value={props.llmSettings.maxTextChars}
                  onChange={(e) => patch({ maxTextChars: Number(e.target.value) || 12_000 })}
                />
              </Field>

              {props.llmSettings.transport === 'proxy' && (
                <Field label="URL прокси">
                  <Input
                    value={props.llmSettings.proxyBaseUrl}
                    onChange={(e) => patch({ proxyBaseUrl: e.target.value })}
                    placeholder="http://localhost:8787"
                  />
                  <p className="text-2xs text-muted-foreground">
                    {props.pluginOnline
                      ? 'Запустите: npm run gigachat-proxy → http://localhost:8787'
                      : 'Сначала откройте плагин из Figma Desktop'}
                  </p>
                </Field>
              )}
            </>
          )}

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => props.onSettingsChange({ ...DEFAULT_LLM_SETTINGS })}
            >
              Сбросить
            </Button>
            <Button size="sm" type="button" disabled={props.busy} onClick={() => void saveSettings()}>
              {props.busy ? <Loader2 className="animate-spin" /> : <Check />}
              Сохранить
            </Button>
          </div>
        </div>
      )}

      {props.compact ? (
        <details className="rounded-md border border-dashed border-border px-2 py-1.5">
          <summary className="cursor-pointer text-2xs font-medium text-muted-foreground">
            Разметка / проверка текста
          </summary>
          <div className="mt-2 space-y-2">
            <Label className="text-2xs">Сплошной текст для разметки (опционально)</Label>
            <Textarea
              value={rawForMarkup}
              onChange={(e) => setRawForMarkup(e.target.value)}
              placeholder="Вставьте сырой текст… Если пусто — возьмём заголовки и тела текущих блоков."
              rows={2}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={props.busy}
                onClick={() => void runMarkup()}
              >
                {props.busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
                Разметить
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={props.busy}
                onClick={() => void runCheck()}
              >
                {props.busy ? <Loader2 className="animate-spin" /> : <ClipboardCheck />}
                Проверить
              </Button>
            </div>
          </div>
        </details>
      ) : (
        <div className="space-y-2">
          <Label className="text-2xs">Сплошной текст для разметки (опционально)</Label>
          <Textarea
            value={rawForMarkup}
            onChange={(e) => setRawForMarkup(e.target.value)}
            placeholder="Вставьте сырой текст… Если пусто — возьмём заголовки и тела текущих блоков."
            rows={3}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {!props.compact && (
          <>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={props.busy}
              onClick={() => void runMarkup()}
            >
              {props.busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
              Разметить контент
            </Button>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={props.busy}
              onClick={() => void runCheck()}
            >
              {props.busy ? <Loader2 className="animate-spin" /> : <ClipboardCheck />}
              Проверить контент
            </Button>
          </>
        )}
        <Button
          variant="secondary"
          size="sm"
          type="button"
          disabled={props.busy || !props.activeVersion}
          onClick={() => void runCritique()}
        >
          {props.busy ? <Loader2 className="animate-spin" /> : <ScanSearch />}
          Оценить вариант
        </Button>
      </div>

      {proposal && (
        <div className="space-y-2 rounded-md border border-border bg-background p-2">
          <p className="text-xs font-medium">
            Предложение разметки · {proposal.sections.length} блок(ов)
          </p>
          <ul className="max-h-28 space-y-1 overflow-auto overscroll-contain text-2xs text-muted-foreground">
            {proposal.sections.map((s, i) => (
              <li key={`${s.title}-${i}`}>
                <span className="font-medium text-foreground">{s.title}</span>
                {s.heading ? ` — ${s.heading}` : ''}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button size="sm" type="button" onClick={acceptProposal}>
              <Check />
              Принять
            </Button>
            <Button size="sm" variant="outline" type="button" onClick={() => setProposal(null)}>
              <X />
              Отклонить
            </Button>
          </div>
        </div>
      )}

      {check && (
        <ResultBox title={`Проверка · ${check.issues.length}`}>
          {check.summary && <p className="mb-1 text-2xs">{check.summary}</p>}
          <ul className="max-h-36 space-y-1 overflow-auto overscroll-contain text-2xs">
            {check.issues.map((issue, i) => (
              <li key={`${issue.code}-${i}`}>
                <span className="font-medium">[{issue.severity}]</span> {issue.message}
                {issue.sectionTitle || issue.sectionId
                  ? ` · ${issue.sectionTitle || issue.sectionId}`
                  : ''}
                {issue.field ? ` · ${issue.field}` : ''}
                {issue.photoId ? ` · фото ${issue.photoId}` : ''}
              </li>
            ))}
          </ul>
        </ResultBox>
      )}

      {critique && (
        <ResultBox title={`Критика · ${critique.score.toFixed(2)}`}>
          <p className="mb-1 text-2xs">{critique.summary}</p>
          <ul className="max-h-36 space-y-1 overflow-auto overscroll-contain text-2xs">
            {critique.issues.map((issue, i) => (
              <li key={`${issue.category}-${i}`}>
                <span className="font-medium">
                  [{issue.severity}/{issue.category}]
                </span>{' '}
                {issue.message}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-2xs text-muted-foreground">
            Оценка влияет на сортировку вариантов только как лёгкая подсказка, без изменения скоринга
            движка.
          </p>
        </ResultBox>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-2xs">{label}</Label>
      {children}
    </div>
  );
}

function ResultBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-background p-2">
      <p className="mb-1 text-xs font-medium">{title}</p>
      {children}
    </div>
  );
}

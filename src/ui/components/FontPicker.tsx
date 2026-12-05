import { useEffect, useMemo, useState } from 'react';
import type { FontChoice } from '@core/design-settings';
import type { FontFamilyInfo } from '@shared/messages';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createRequestId, requestFromPlugin } from '../plugin-bridge';

interface FontPickerProps {
  label: string;
  value: FontChoice;
  onChange: (value: FontChoice) => void;
  pluginOnline: boolean;
  disabled?: boolean;
}

export function FontPicker({ label, value, onChange, pluginOnline, disabled }: FontPickerProps) {
  const [families, setFamilies] = useState<FontFamilyInfo[]>([]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!pluginOnline) return;
    let cancelled = false;
    void requestFromPlugin({
      type: 'LIST_AVAILABLE_FONTS',
      requestId: createRequestId('fonts'),
    })
      .then((res) => {
        if (cancelled) return;
        if (res.type !== 'LIST_AVAILABLE_FONTS_RESULT') throw new Error('Неожиданный ответ шрифтов');
        setFamilies(res.families);
        setStatus(`Шрифтов: ${res.families.length}`);
      })
      .catch((error) => {
        if (!cancelled) {
          setStatus(error instanceof Error ? error.message : 'Не удалось получить список шрифтов');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pluginOnline]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return families.slice(0, 80);
    return families.filter((f) => f.family.toLowerCase().includes(q)).slice(0, 80);
  }, [families, query]);

  const currentStyles =
    families.find((f) => f.family === value.family)?.styles ??
    ['Regular', 'Bold', 'Italic', 'Bold Italic'];

  return (
    <div className="space-y-1.5 rounded-md border border-border p-2">
      <Label className="text-xs">{label}</Label>
      {pluginOnline && families.length > 0 ? (
        <>
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск семейства…"
            disabled={disabled}
          />
          <select
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
            value={value.family}
            disabled={disabled}
            onChange={(e) => {
              const family = e.target.value;
              const styles = families.find((f) => f.family === family)?.styles ?? ['Regular'];
              const style = styles.includes(value.style) ? value.style : styles[0];
              onChange({ family, style });
            }}
          >
            {!filtered.some((f) => f.family === value.family) && (
              <option value={value.family}>{value.family}</option>
            )}
            {filtered.map((f) => (
              <option key={f.family} value={f.family}>
                {f.family}
              </option>
            ))}
          </select>
          <select
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
            value={value.style}
            disabled={disabled}
            onChange={(e) => onChange({ family: value.family, style: e.target.value })}
          >
            {!currentStyles.includes(value.style) && (
              <option value={value.style}>{value.style}</option>
            )}
            {currentStyles.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Input
            value={value.family}
            onChange={(e) => onChange({ ...value, family: e.target.value })}
            placeholder="PT Sans"
            disabled={disabled}
          />
          <Input
            value={value.style}
            onChange={(e) => onChange({ ...value, style: e.target.value })}
            placeholder="Regular"
            disabled={disabled}
          />
        </div>
      )}
      <p className="text-2xs text-muted-foreground">
        {pluginOnline
          ? status || 'Загрузка через loadFontAsync; при ошибке — fallback'
          : 'Offline: введите имя вручную. Список — в Figma Desktop.'}
      </p>
    </div>
  );
}

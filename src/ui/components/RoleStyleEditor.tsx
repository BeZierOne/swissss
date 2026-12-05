import { ALIGN_LABELS, type RoleMetrics } from '@core/design-settings';
import { ROLE_LABELS_RU, type TextStyleRole } from '@core/roles';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface RoleMetricsEditorProps {
  role: TextStyleRole;
  value: RoleMetrics;
  onChange: (patch: Partial<RoleMetrics>) => void;
  disabled?: boolean;
}

/** Только кегль/интерлиньяж/трекинг/выключка — для блока «Дополнительно». */
export function RoleMetricsEditor({ role, value, onChange, disabled }: RoleMetricsEditorProps) {
  return (
    <div className="space-y-1.5 rounded-md border border-border/70 px-2 py-2">
      <p className="text-2xs font-medium">{ROLE_LABELS_RU[role]}</p>
      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1">
          <Label className="text-2xs">Кегль</Label>
          <Input
            type="number"
            min={6}
            max={72}
            step={0.5}
            value={value.size}
            disabled={disabled}
            onChange={(e) => onChange({ size: Number(e.target.value) || value.size })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-2xs">Интерлиньяж</Label>
          <Input
            type="number"
            min={6}
            max={96}
            step={0.5}
            value={value.lineHeight}
            disabled={disabled}
            onChange={(e) => onChange({ lineHeight: Number(e.target.value) || value.lineHeight })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-2xs">Трекинг</Label>
          <Input
            type="number"
            step={0.1}
            value={value.tracking}
            disabled={disabled}
            onChange={(e) => onChange({ tracking: Number(e.target.value) || 0 })}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-2xs">Выключка</Label>
        <select
          className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
          value={value.align}
          disabled={disabled}
          onChange={(e) => onChange({ align: e.target.value as RoleMetrics['align'] })}
        >
          {(Object.keys(ALIGN_LABELS) as Array<RoleMetrics['align']>).map((align) => (
            <option key={align} value={align}>
              {ALIGN_LABELS[align]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

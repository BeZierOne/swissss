import type { TypeStyle } from '@core/schema';
import { ALIGN_LABELS } from '@core/design-settings';
import { ROLE_LABELS_RU, type TextStyleRole } from '@core/roles';
import { FontPicker } from '@/components/FontPicker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface RoleStyleEditorProps {
  role: TextStyleRole;
  value: TypeStyle;
  onChange: (patch: Partial<TypeStyle>) => void;
  pluginOnline: boolean;
  disabled?: boolean;
}

export function RoleStyleEditor({
  role,
  value,
  onChange,
  pluginOnline,
  disabled,
}: RoleStyleEditorProps) {
  return (
    <details className="rounded-md border border-border px-2 py-2">
      <summary className="cursor-pointer text-xs font-medium">
        {ROLE_LABELS_RU[role]} · {value.family} {value.style} {value.size}/{value.lineHeight} pt
      </summary>
      <div className="mt-2 space-y-2">
        <FontPicker
          value={value}
          onChange={onChange}
          pluginOnline={pluginOnline}
          disabled={disabled}
        />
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
            onChange={(e) => onChange({ align: e.target.value as TypeStyle['align'] })}
          >
            {(Object.keys(ALIGN_LABELS) as Array<TypeStyle['align']>).map((align) => (
              <option key={align} value={align}>
                {ALIGN_LABELS[align]}
              </option>
            ))}
          </select>
        </div>
      </div>
    </details>
  );
}

import { cn } from '@/lib/utils';

export type WizardStep = 1 | 2 | 3 | 4;

const STEPS: Array<{ id: WizardStep; label: string; short: string }> = [
  { id: 1, label: 'Формат и сетка', short: '1' },
  { id: 2, label: 'Материалы', short: '2' },
  { id: 3, label: 'Варианты', short: '3' },
  { id: 4, label: 'Выбор и экспорт', short: '4' },
];

interface StepNavProps {
  step: WizardStep;
  onChange: (step: WizardStep) => void;
  unlockedThrough: WizardStep;
}

export function StepNav({ step, onChange, unlockedThrough }: StepNavProps) {
  return (
    <nav aria-label="Шаги" className="border-b border-border px-3 py-2">
      <ol className="flex items-stretch gap-1">
        {STEPS.map((item) => {
          const locked = item.id > unlockedThrough;
          const active = item.id === step;
          return (
            <li key={item.id} className="min-w-0 flex-1">
              <button
                type="button"
                disabled={locked}
                onClick={() => onChange(item.id)}
                className={cn(
                  'flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors',
                  active && 'bg-secondary text-secondary-foreground',
                  !active && !locked && 'hover:bg-accent',
                  locked && 'cursor-not-allowed opacity-40',
                )}
              >
                <span className="text-2xs font-medium tabular-nums text-muted-foreground">
                  Шаг {item.short}
                </span>
                <span className="truncate text-xs font-medium leading-tight">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

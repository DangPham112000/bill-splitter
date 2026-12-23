import { EXPENSE_CATEGORIES } from '@bill-splitter/shared';

/** The optional category of an expense, as chips; tapping the picked one clears it. */
export function CategoryPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string | null;
  onChange: (category: string | null) => void;
}) {
  return (
    <div id={id} className="flex flex-wrap gap-2" role="group" aria-label="Category">
      {EXPENSE_CATEGORIES.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={value === c.id}
          onClick={() => onChange(value === c.id ? null : c.id)}
          className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
            value === c.id
              ? 'border-primary bg-primary-soft text-primary-soft-foreground'
              : 'border-input bg-card hover:bg-muted'
          }`}
        >
          {c.emoji} {c.label}
        </button>
      ))}
    </div>
  );
}

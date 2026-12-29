import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Dropdown with tick boxes. Nothing ticked means "all". */
export function MultiSelectFilter({
  options,
  selected,
  onChange,
  allLabel,
  noun,
  icon,
  className = "w-56",
}: {
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  allLabel: string;
  /** Plural used in the button when several are ticked, e.g. "months". */
  noun: string;
  icon?: ReactNode;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const shown = options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()));
  const picked = new Set(selected);
  const toggle = (value: string) =>
    onChange(picked.has(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  const summary =
    selected.length === 0 ? allLabel
      : selected.length === 1 ? options.find((o) => o.value === selected[0])?.label || selected[0]
        : `${selected.length} ${noun} selected`;

  return (
    <Popover onOpenChange={(o) => { if (!o) setQuery(""); }}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={`h-8 text-xs justify-between gap-1.5 bg-background font-medium ${className}`}>
          <span className="flex items-center gap-1.5 truncate">{icon}<span className="truncate">{summary}</span></span>
          <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2 space-y-2">
        {options.length > 8 && (
          <Input className="h-7 text-xs" placeholder="Search..." value={query} onChange={(e) => setQuery(e.target.value)} />
        )}
        <div className="flex justify-between text-[11px]">
          <button type="button" className="text-primary hover:underline" onClick={() => onChange(Array.from(new Set([...selected, ...shown.map((o) => o.value)])))}>
            Select all
          </button>
          <button type="button" className="text-muted-foreground hover:underline" onClick={() => onChange([])}>
            Clear ({allLabel})
          </button>
        </div>
        <div className="max-h-56 overflow-y-auto space-y-0.5">
          {shown.map((o) => (
            <label key={o.value} className="flex items-center gap-2 rounded px-1.5 py-1 text-xs cursor-pointer hover:bg-muted">
              <Checkbox checked={picked.has(o.value)} onCheckedChange={() => toggle(o.value)} />
              <span className="truncate">{o.label}</span>
            </label>
          ))}
          {shown.length === 0 && <div className="px-1.5 py-1 text-xs text-muted-foreground">No matches</div>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

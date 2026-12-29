import { useEffect, useMemo, useState } from "react";
import { Command, Search, Sparkles, Zap, Globe2, X } from "lucide-react";
import type { ApiRequest } from "../../../../packages/request-core/types";

export interface PaletteAction {
  id: string;
  label: string;
  group: string;
  hint?: string;
  onSelect: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  requests: ApiRequest[];
  actions: PaletteAction[];
  onSelectRequest: (id: string) => void;
}

export function CommandPalette({ open, onClose, requests, actions, onSelectRequest }: Props) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const reqItems: PaletteAction[] = requests.map((r) => ({
      id: `req-${r.id}`,
      label: r.name,
      group: "Requests",
      hint: `${r.method} · ${r.url}`,
      onSelect: () => onSelectRequest(r.id),
    }));
    const all = [...actions, ...reqItems];
    if (!q) return all.slice(0, 20);
    return all.filter((i) => i.label.toLowerCase().includes(q) || (i.hint ?? "").toLowerCase().includes(q) || i.group.toLowerCase().includes(q)).slice(0, 25);
  }, [query, requests, actions, onSelectRequest]);

  if (!open) return null;
  return (
    <div className="assistant-backdrop centered-modal" onClick={onClose}>
      <div className="palette-modal" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <Search size={15} />
          <input
            autoFocus
            placeholder="Jump to request, action, protocol, or AI tool…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && items[0]) { items[0].onSelect(); onClose(); }
            }}
          />
          <button className="icon-button small" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="palette-list">
          {items.length === 0 && <div className="muted-empty" style={{ minHeight: 60 }}>No matching commands</div>}
          {items.map((item) => (
            <button key={item.id} className="palette-item" onClick={() => { item.onSelect(); onClose(); }}>
              <span className="palette-icon">
                {item.group === "AI" ? <Sparkles size={13} /> : item.group === "Requests" ? <Zap size={13} /> : item.group === "Environments" ? <Globe2 size={13} /> : <Command size={13} />}
              </span>
              <span className="palette-label">
                <strong>{item.label}</strong>
                {item.hint && <small>{item.hint}</small>}
              </span>
              <span className="palette-group">{item.group}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

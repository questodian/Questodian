import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useApp } from "../context/app";
import { Modal, useDrawer, useToast } from "../context/ui";
import { useDebounced } from "../lib/hooks";
import { touchScreen } from "../lib/util";
import type { Edition, SrdEntry } from "../types";
import { Checkbox, Markdown } from "./ui";

/** Opens an SRD entry (statblock, spell...) in the side drawer. */
export function useStatblock() {
  const drawer = useDrawer();
  const toast = useToast();
  const { edition } = useApp();
  return useCallback(
    async (srdId: string, title?: string) => {
      try {
        const e = await api.srdEntry(srdId, edition);
        drawer.open(title || e.name, (
          <>
            <p className="muted">{e.summary}</p>
            <Markdown source={e.body || ""} rollContext={title || e.name} />
          </>
        ));
      } catch (err) {
        toast((err as Error).message, "error");
      }
    },
    [drawer, toast, edition],
  );
}

/** Search an SRD category in a modal; each click hands an entry back. */
export function SrdPicker({ category, className = "", onPick, onClose, maxLevel, edition: forEdition, refuse, note, title = "Add from SRD", onlyClassFixed = false, filters }: {
  category: string;
  /** Spells: the class's list, or several as "Bard|Cleric" (any of them). */
  className?: string;
  /** More filters on the entries' data (`level: 6`, `ritual: "true"`, `casting_time: "Action"`). */
  filters?: Record<string, string | number>;
  onPick: (e: SrdEntry) => void;
  onClose: () => void;
  /** Spells: only up to this level (0 for cantrips only). */
  maxLevel?: number;
  /** The rules to search, when not the open campaign's (the character builder is 2024). */
  edition?: Edition;
  /** Why an entry can't be added right now, or null if it can. */
  refuse?: (e: SrdEntry) => string | null;
  note?: string;
  title?: string;
  /** Spells: only the class's list, with no switch to show others (the builder allows no others). */
  onlyClassFixed?: boolean;
}) {
  const toast = useToast();
  const app = useApp();
  const edition = forEdition ?? app.edition;
  const [q, setQ] = useState("");
  const [onlyClass, setOnlyClass] = useState(category === "spells" && !!className);
  const [results, setResults] = useState<SrdEntry[]>([]);
  const search = useDebounced((text: string, cls: boolean) => {
    api
      .srdSearch({ ...filters, q: text.trim(), category, limit: 60, classes: cls ? className : undefined, edition, level_max: maxLevel })
      .then((r) => setResults(r.results), (e: Error) => toast(e.message, "error"));
  }, 200);
  useEffect(() => search(q, onlyClass), [q, onlyClass, search]);

  return (
    <Modal title={title} onClose={onClose} actions={[{ label: "Done", primary: true }]}>
      <div className="stack">
        {/* Not focused on a touch screen: the keyboard would cover the list before anyone types. */}
        <input type="search" className="wide" {...(touchScreen() ? {} : { "data-autofocus": true })} placeholder={`Search ${category.replace("-", " ")}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        {category === "spells" && className && !onlyClassFixed && (
          <label className="check small"><Checkbox checked={onlyClass} onChange={setOnlyClass} /> Only {className.split("|").join(", ")} spells</label>
        )}
        <ul className="list pick-list">
          {results.map((e) => (
            <li key={e.id}>
              <button type="button" className="list-link" onClick={() => {
                const reason = refuse?.(e);
                if (reason) return toast(reason, "error");
                onPick(e);
                toast(`Added ${e.name}`);
              }}>
                <span className="grow">{e.name}</span>
                <span className="muted small">{e.summary}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small">{note ?? "Click to add; add as many as you like."}</p>
      </div>
    </Modal>
  );
}

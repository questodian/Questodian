// Uses a class, subclass or species gives (Rage, Natural Recovery, Breath Weapon), and the
// free casts of a spell it gives: how many there are and when they come back, read and edited on
// the Rules data page in words rather than JSON.

import { useState } from "react";
import { Icon } from "../components/icons";
import { NumInput, Select, TextInput, type Option } from "../components/ui";
import type { ResourceMax, ShortRest } from "../lib/builder";
import { ABILITIES, ABILITY_NAMES } from "../lib/util";
import type { Ability } from "../types";

export interface Use { name: string; max: ResourceMax; short_rest: ShortRest; level?: number }

type Form = "fixed" | "proficiency_bonus" | "ability_mod" | "per_level" | "by_level" | "column";
const FORMS: [Form, string, ResourceMax][] = [
  ["fixed", "A number", { fixed: 1 }],
  ["proficiency_bonus", "Proficiency Bonus", { proficiency_bonus: true }],
  ["ability_mod", "An ability modifier", { ability_mod: "cha", min: 1 }],
  ["per_level", "A number × the class level", { per_level: 5 }],
  ["by_level", "By level", { by_level: { "1": 1 } }],
  ["column", "A column of the class's level table", { column: 0 }],
];
const formOf = (m: ResourceMax): Form | undefined => FORMS.find(([f]) => !!m && typeof m === "object" && f in m)?.[0];

export const isUse = (v: unknown): v is Use =>
  !!v && typeof v === "object" && typeof (v as Use).name === "string" && !!formOf((v as Use).max);
export const isUses = (v: unknown): v is Use[] => Array.isArray(v) && v.every(isUse);
export const isCount = (v: unknown): v is ResourceMax => !!v && typeof v === "object" && !!formOf(v as ResourceMax);

/** How many: "Proficiency Bonus", "Charisma modifier (at least 1)", "1 from level 6, 2 from level 13". */
export function countText(m: ResourceMax, columns: string[] = [], species = false): string {
  if ("fixed" in m) return String(m.fixed);
  if ("proficiency_bonus" in m) return "Proficiency Bonus";
  if ("ability_mod" in m) return `${ABILITY_NAMES[m.ability_mod] ?? m.ability_mod} modifier (at least ${m.min})`;
  if ("per_level" in m) return `${m.per_level} × the ${species ? "character" : "class"} level`;
  if ("by_level" in m) {
    const steps = Object.entries(m.by_level).sort(([a], [b]) => Number(a) - Number(b));
    return steps.length ? steps.map(([lvl, n]) => `${n} from level ${lvl}`).join(", ") : "none";
  }
  return `the level table's ${columns[m.column] ? `“${columns[m.column]}”` : `column ${m.column + 1}`}`;
}

const SIMPLE: [string, string][] = [["none", "Long Rest only"], ["one", "Short Rest: one back"], ["all", "Short Rest: all back"]];

/** When they come back: "on a Long Rest", "all on a Short Rest", or one of those from a level. */
export function restText(r: ShortRest): string {
  if (typeof r === "object") return `${restText(r.else)} before level ${r.from_level}; from then, ${restText(r.then)}`;
  return r === "all" ? "all back on a Short or Long Rest" : r === "one" ? "one back on a Short Rest, all on a Long Rest" : "back on a Long Rest";
}

export function UsesView({ uses, columns, species = false }: { uses: Use[]; columns?: string[]; species?: boolean }) {
  if (!uses.length) return <span className="muted">None</span>;
  return (
    <ul className="grants">
      {uses.map((u, i) => <li key={i}><strong>{u.name || "Unnamed"}</strong>: {countText(u.max, columns, species)}, {restText(u.short_rest)}{(u.level ?? 1) > 1 && `, from level ${u.level}`}</li>)}
    </ul>
  );
}

/** How many: the form, and its numbers. */
export function CountEditor({ value, onChange, columns = [], species = false, name }: {
  value: ResourceMax;
  onChange: (v: ResourceMax) => void;
  columns?: string[];
  /** A species' (or lineage's): by the character's level, with no level table to count from. */
  species?: boolean;
  name: string;
}) {
  const form = formOf(value) ?? "fixed";
  const forms = FORMS.filter(([f]) => !species || f !== "column" || form === "column")
    .map(([f, label]): Option => [f, species && f === "per_level" ? "A number × the character level" : species && f === "column" ? `${label} (a species has none)` : label]);
  const pick = (
    <Select value={form} aria-label={`${name}: counted as`} options={forms}
      onChange={(f) => onChange(structuredClone(FORMS.find(([x]) => x === f)![2]))} />
  );
  let more = null;
  if ("fixed" in value) more = <NumInput className="num-input tiny" min={0} value={value.fixed} onChange={(n) => onChange({ fixed: n })} aria-label={`${name}: number`} />;
  if ("per_level" in value) more = <NumInput className="num-input tiny" min={0} value={value.per_level} onChange={(n) => onChange({ per_level: n })} aria-label={`${name}: per level`} />;
  if ("ability_mod" in value) {
    more = (
      <>
        <Select value={value.ability_mod} aria-label={`${name}: ability`} options={ABILITIES.map((a): Option => [a, ABILITY_NAMES[a]])}
          onChange={(a) => onChange({ ...value, ability_mod: a as Ability })} />
        <label className="row gap-sm">at least <NumInput className="num-input tiny" min={0} value={value.min} onChange={(n) => onChange({ ...value, min: n })} aria-label={`${name}: at least`} /></label>
      </>
    );
  }
  if ("column" in value) {
    const options: Option[] = columns.length ? columns.map((c, i): Option => [String(i), c || `Column ${i + 1}`]) : [];
    if (!options.some(([v]) => v === String(value.column))) options.push([String(value.column), `Column ${value.column + 1}`]);
    more = <Select value={String(value.column)} aria-label={`${name}: column`} options={options} onChange={(c) => onChange({ column: Number(c) })} />;
  }
  if ("by_level" in value) more = <ByLevel value={value.by_level} onChange={(by_level) => onChange({ by_level })} name={name} />;
  return <span className="row gap-sm wrap">{pick}{more}</span>;
}

/** Uses by level: each step's number and the level it starts at. A level is taken when you leave
 *  its box (so the steps don't re-sort while you type), and refused if another step has it. */
function ByLevel({ value, onChange, name }: { value: Record<string, number>; onChange: (v: Record<string, number>) => void; name: string }) {
  const [note, setNote] = useState("");
  const steps = Object.entries(value).sort(([a], [b]) => Number(a) - Number(b));
  const put = (list: [string, number][]) => onChange(Object.fromEntries(list));
  const free = Array.from({ length: 20 }, (_, i) => i + 1).find((l) => l > Number(steps.at(-1)?.[0] ?? 0) && !(String(l) in value));
  return (
    <span className="row gap-sm wrap">
      {steps.map(([lvl, n], i) => (
        <span key={lvl} className="row gap-sm by-level">
          <NumInput className="num-input tiny" min={0} value={n} aria-label={`${name}: uses from level ${lvl}`}
            onChange={(x) => put(steps.map(([l, v], j): [string, number] => [l, j === i ? x : v]))} />
          from level
          <NumInput commit className="num-input tiny" min={1} max={20} value={Number(lvl)} aria-label={`${name}: from level`}
            onChange={(x) => {
              if (!Number.isInteger(x) || x < 1 || x > 20) return setNote("A level is 1 to 20.");
              if (String(x) in value) return setNote(`Level ${x} already has a number: change that one instead.`);
              setNote("");
              put(steps.map(([l, v], j): [string, number] => [j === i ? String(x) : l, v]));
            }} />
          {steps.length > 1 && <button type="button" className="icon-btn" aria-label={`Remove level ${lvl}`} onClick={() => put(steps.filter((_, j) => j !== i))}><Icon name="close" /></button>}
        </span>
      ))}
      <button type="button" className="btn small" disabled={!free} title={free ? undefined : "Every level after the last one has a number"}
        onClick={() => free && put([...steps, [String(free), (steps.at(-1)?.[1] ?? 0) + 1]])}>+ Level</button>
      {note && <small className="bad-text">{note}</small>}
    </span>
  );
}

/** When they come back, simply or changing at a level (the Bard's Font of Inspiration). */
export function RestEditor({ value, onChange, name }: { value: ShortRest; onChange: (v: ShortRest) => void; name: string }) {
  const options: Option[] = [...SIMPLE, ["level", "Changes at a level"]];
  const simple = (v: ShortRest, set: (v: ShortRest) => void, label: string) => {
    const opts: Option[] = [...SIMPLE];
    if (typeof v === "object") opts.push(["custom", "As set in the data"]);
    return <Select value={typeof v === "object" ? "custom" : v} options={opts} aria-label={label} onChange={(x) => { if (x !== "custom") set(x as ShortRest); }} />;
  };
  if (typeof value !== "object") {
    return <Select value={value} options={options} aria-label={`${name}: comes back`}
      onChange={(x) => onChange(x === "level" ? { from_level: 5, then: "all", else: value } : (x as ShortRest))} />;
  }
  return (
    <span className="row gap-sm wrap">
      <Select value="level" options={options} aria-label={`${name}: comes back`} onChange={(x) => { if (x !== "level") onChange(x as ShortRest); }} />
      before level <NumInput className="num-input tiny" min={1} max={20} value={value.from_level} onChange={(n) => onChange({ ...value, from_level: n })} aria-label={`${name}: from level`} />
      {simple(value.else, (v) => onChange({ ...value, else: v }), `${name}: before then`)}
      from then {simple(value.then, (v) => onChange({ ...value, then: v }), `${name}: from then`)}
    </span>
  );
}

function UseFields({ use, onChange, onRemove, columns, species, name }: {
  use: Use; onChange: (u: Use) => void; onRemove: () => void; columns?: string[]; species?: boolean; name: string;
}) {
  return (
    <fieldset className="grant-edit">
      <div className="grant-head">
        <label>Name <TextInput value={use.name} onChange={(v) => onChange({ ...use, name: v })} aria-label={`${name}: name`} /></label>
        <button type="button" className="icon-btn" aria-label={`Remove ${use.name || "use"}`} onClick={onRemove}><Icon name="close" /></button>
      </div>
      <div className="use-line"><span className="muted">How many</span><CountEditor value={use.max} onChange={(max) => onChange({ ...use, max })} columns={columns} species={species} name={use.name || name} /></div>
      <div className="use-line"><span className="muted">Comes back</span><RestEditor value={use.short_rest} onChange={(short_rest) => onChange({ ...use, short_rest })} name={use.name || name} /></div>
      <div className="use-line"><span className="muted" title="The level it starts at, when its count doesn't say (1: from the start)">From level</span>
        <NumInput className="num-input tiny" min={1} max={20} value={use.level ?? 1} aria-label={`${use.name || name}: from level`}
          onChange={(n) => { const { level: _, ...rest } = use; onChange(n > 1 ? { ...rest, level: n } : rest); }} /></div>
    </fieldset>
  );
}

const BLANK: Use = { name: "", max: { fixed: 1 }, short_rest: "none" };

/** A class's or subclass's uses. */
export function UsesEditor({ value, onChange, columns, name }: { value: Use[]; onChange: (v: Use[]) => void; columns?: string[]; name: string }) {
  return (
    <div className="grants-edit">
      {value.map((u, i) => (
        <UseFields key={i} use={u} columns={columns} name={`${name} ${i + 1}`}
          onChange={(x) => onChange(value.map((y, j) => (j === i ? x : y)))} onRemove={() => onChange(value.filter((_, j) => j !== i))} />
      ))}
      <button type="button" className="btn small" onClick={() => onChange([...value, structuredClone(BLANK)])}>+ Use</button>
    </div>
  );
}

/** A species' one use, or none (by the character's level). */
export function UseEditor({ value, onChange, name }: { value: Use | null; onChange: (v: Use | null) => void; name: string }) {
  if (!value) return <button type="button" className="btn small" onClick={() => onChange(structuredClone(BLANK))}>+ Use</button>;
  return <UseFields use={value} onChange={onChange} onRemove={() => onChange(null)} species name={name} />;
}

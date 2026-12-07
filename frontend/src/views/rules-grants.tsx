// The spells a class, subclass or species gives (`granted_spells`), and a species' lineages with
// theirs, read and edited on the Rules data page as features with their spells, rather than as JSON.

import { useState } from "react";
import { SrdPicker, useStatblock } from "../components/srd";
import { Checkbox, NumInput, Select, TextArea, TextInput, type Option } from "../components/ui";
import { Icon } from "../components/icons";
import type { GrantRules, Lineage } from "../lib/builder";
import { CountEditor, RestEditor, countText, isCount, restText } from "./rules-uses";

/** The free casts the data uses, by name; anything else is kept as it is. */
const FREE: [string, string, GrantRules["free"]][] = [
  ["", "None", null],
  ["once", "Once per Long Rest", { max: { fixed: 1 }, short_rest: "none" }],
  ["pb", "Proficiency Bonus times per Long Rest", { max: { proficiency_bonus: true }, short_rest: "none" }],
];
/** Which of FREE, or "other" for any other number or rest. */
const freeKey = (free: GrantRules["free"]) => FREE.find(([, , f]) => JSON.stringify(f) === JSON.stringify(free))?.[0] ?? "other";
const freeText = (free: NonNullable<GrantRules["free"]>, species: boolean) => {
  const key = freeKey(free);
  return key === "other"
    ? `free casts: ${countText(free.max, [], species)}, ${restText(free.short_rest)}`
    : `${FREE.find(([k]) => k === key)![1].toLowerCase()} without a spell slot`;
};

export const isGrants = (v: unknown): v is GrantRules[] =>
  Array.isArray(v) && v.every((g) => !!g && typeof g === "object" && Array.isArray((g as GrantRules).spells)
    && (g.free === null || (!!g.free && isCount((g.free as { max: unknown }).max))));

const levelName = (n: number) => (n === 0 ? "cantrip" : `level ${n}`);

export function GrantsView({ grants, species = false }: { grants: GrantRules[]; species?: boolean }) {
  const showStatblock = useStatblock();
  if (!grants.length) return <span className="muted">None</span>;
  return (
    <ul className="grants">
      {grants.map((g, i) => (
        <li key={i}>
          <strong>{g.feature || "Unnamed feature"}</strong>, level {g.level}{g.option && <> ({g.option})</>}
          {g.always_prepared && <>, always prepared</>}{g.free && <>, {freeText(g.free, species)}</>}:{" "}
          {g.spells.length ? g.spells.map((s, j) => (
            <span key={j}>
              {j > 0 && ", "}
              {s.srd_id ? <button type="button" className="link" onClick={() => showStatblock(s.srd_id, s.name)}>{s.name}</button> : s.name}
              <span className="muted"> ({levelName(s.level)})</span>
            </span>
          )) : <span className="muted">no spells</span>}
        </li>
      ))}
    </ul>
  );
}

/** Each feature's level, option, preparing and free casts, and its spells: from the SRD or typed in. */
export function GrantsEditor({ value, options, onChange, name, species = false }: {
  value: GrantRules[];
  /** A species' or lineage's: free casts count by the character's level. */
  species?: boolean;
  /** The subclass's options (Circle of the Land's land types), if it has any. */
  options: string[];
  onChange: (v: GrantRules[]) => void;
  name: string;
}) {
  const [picking, setPicking] = useState<number | null>(null);
  // Features whose free casts were set with "Another number…", so their fields stay open even when
  // the number typed matches one of FREE.
  const [other, setOther] = useState<Set<number>>(new Set());
  const set = (i: number, g: Partial<GrantRules>) => onChange(value.map((x, j) => (j === i ? { ...x, ...g } : x)));
  const add = () => onChange([...value, { feature: value.at(-1)?.feature ?? "", level: 1, spells: [], option: "", always_prepared: true, free: null }]);
  return (
    <div className="grants-edit">
      {value.map((g, i) => {
        const free = g.free && other.has(i) ? "other" : freeKey(g.free);
        const freeOptions: Option[] = [...FREE.map(([k, label]): Option => [k, label]), ["other", "Another number…"]];
        const optionChoices: Option[] = [["", options.length ? "Every option" : "—"], ...options.map((o): Option => [o, o])];
        if (g.option && !options.includes(g.option)) optionChoices.push([g.option, `${g.option} (not an option)`]);
        return (
          <fieldset key={i} className="grant-edit">
            <div className="grant-head">
              <label>Feature <TextInput value={g.feature} onChange={(v) => set(i, { feature: v })} aria-label={`${name} ${i + 1}: feature`} /></label>
              <label>From level <NumInput className="num-input tiny" min={1} max={20} value={g.level} onChange={(v) => set(i, { level: v })} aria-label={`${name} ${i + 1}: level`} /></label>
              {(options.length > 0 || g.option) && (
                <label>Option <Select value={g.option} options={optionChoices} onChange={(v) => set(i, { option: v })} aria-label={`${name} ${i + 1}: option`} /></label>
              )}
              <label className="row gap-sm"><Checkbox checked={g.always_prepared} onChange={(v) => set(i, { always_prepared: v })} aria-label={`${name} ${i + 1}: always prepared`} /> Always prepared</label>
              <label>Free casts <Select value={free} options={freeOptions} aria-label={`${name} ${i + 1}: free casts`}
                onChange={(k) => {
                  setOther((o) => { const n = new Set(o); if (k === "other") n.add(i); else n.delete(i); return n; });
                  set(i, { free: k === "other" ? (g.free ?? { max: { fixed: 2 }, short_rest: "none" }) : FREE.find(([key]) => key === k)![2] });
                }} /></label>
              <button type="button" className="icon-btn" aria-label={`Remove ${g.feature || "feature"} (level ${g.level})`} title="Remove this feature's spells"
                onClick={() => { setOther(new Set()); onChange(value.filter((_, j) => j !== i)); }}><Icon name="close" /></button>
            </div>
            {g.free && free === "other" && (
              <>
                <div className="use-line"><span className="muted">Free casts</span>
                  <CountEditor value={g.free.max} onChange={(max) => set(i, { free: { ...g.free!, max } })} species={species} name={`${name} ${i + 1}: free casts`} /></div>
                <div className="use-line"><span className="muted">Come back</span>
                  <RestEditor value={g.free.short_rest} onChange={(short_rest) => set(i, { free: { ...g.free!, short_rest } })} name={`${name} ${i + 1}: free casts`} /></div>
              </>
            )}
            <table className="table compact">
              <tbody>
                {g.spells.map((s, j) => {
                  const setSpell = (p: Partial<GrantRules["spells"][number]>) => set(i, { spells: g.spells.map((x, k) => (k === j ? { ...x, ...p } : x)) });
                  return (
                    <tr key={j}>
                      <td><TextInput value={s.name} onChange={(v) => setSpell({ name: v })} disabled={!!s.srd_id} placeholder="Spell name" aria-label="Spell name"
                        title={s.srd_id ? "From the SRD: remove it and add another to change it" : undefined} /></td>
                      <td><NumInput className="num-input tiny" min={0} max={9} value={s.level} onChange={(v) => setSpell({ level: v })} disabled={!!s.srd_id} aria-label="Spell level"
                        title={s.srd_id ? "The SRD's level for this spell" : "0 for a cantrip"} /></td>
                      <td><button type="button" className="icon-btn" aria-label={`Remove ${s.name || "spell"}`} onClick={() => set(i, { spells: g.spells.filter((_, k) => k !== j) })}><Icon name="close" /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="row gap-sm wrap">
              <button type="button" className="btn small" onClick={() => setPicking(i)}>+ Spell from SRD</button>
              <button type="button" className="btn small" title="A spell that isn't in the SRD (homebrew): type its name and level"
                onClick={() => set(i, { spells: [...g.spells, { name: "", level: 1, srd_id: "" }] })}>+ Other spell</button>
            </div>
          </fieldset>
        );
      })}
      <button type="button" className="btn small" onClick={add}>+ Feature</button>
      {picking !== null && (
        <SrdPicker category="spells" edition="2024" title="Add a spell" onClose={() => setPicking(null)}
          refuse={(e) => (value[picking]?.spells.some((s) => s.srd_id === e.id) ? "Already in this feature's spells" : null)}
          onPick={(e) => {
            const g = value[picking];
            if (g) set(picking, { spells: [...g.spells, { name: e.name, level: Number(e.data.level) || 0, srd_id: e.id }] });
          }} />
      )}
    </div>
  );
}

export const isLineages = (v: unknown): v is Lineage[] =>
  Array.isArray(v) && v.every((l) => !!l && typeof l === "object" && typeof (l as Lineage).name === "string" && (l.granted_spells === undefined || isGrants(l.granted_spells)));

/** A species' lineages (or ancestries, legacies): each one's text, senses, speed and spells. */
export function LineagesView({ lineages }: { lineages: Lineage[] }) {
  if (!lineages.length) return <span className="muted">None</span>;
  return (
    <div className="grants-edit">
      {lineages.map((l, i) => (
        <div key={i}>
          <strong>{l.name}</strong>{l.darkvision > 0 && <> · Darkvision {l.darkvision} ft</>}{l.extra_speed > 0 && <> · Speed +{l.extra_speed} ft</>}
          {(l.resistances ?? []).filter(Boolean).length > 0 && <> · Resistance to {l.resistances!.filter(Boolean).join(", ")}</>}
          {l.text && <div className="small">{l.text}</div>}
          {(l.granted_spells ?? []).length > 0 && <GrantsView grants={l.granted_spells!} species />}
        </div>
      ))}
    </div>
  );
}

export function LineagesEditor({ value, onChange, name }: { value: Lineage[]; onChange: (v: Lineage[]) => void; name: string }) {
  const set = (i: number, l: Partial<Lineage>) => onChange(value.map((x, j) => (j === i ? { ...x, ...l } : x)));
  // The builder finds the chosen one by name (and takes no name for none chosen): the server
  // refuses a blank or repeated one, so say so here first.
  const key = (n: string) => n.trim().toLowerCase();
  const problem = (l: Lineage, i: number) =>
    !key(l.name) ? "Give it a name: one without can't be chosen."
      : value.some((x, j) => j < i && key(x.name) === key(l.name)) ? `Another one is already called ${l.name.trim()}.` : "";
  return (
    <div className="grants-edit">
      {value.map((l, i) => (
        <fieldset key={i} className="grant-edit">
          {problem(l, i) && <small className="bad-text">{problem(l, i)}</small>}
          <div className="grant-head">
            <label>Name <TextInput value={l.name} onChange={(v) => set(i, { name: v })} aria-label={`${name} ${i + 1}: name`} /></label>
            <label title="The higher of this and the species' own">Darkvision (ft) <NumInput className="num-input tiny" min={0} step={5} value={l.darkvision}
              onChange={(v) => set(i, { darkvision: v })} aria-label={`${l.name || name}: darkvision`} /></label>
            <label>Extra speed (ft) <NumInput className="num-input tiny" min={0} step={5} value={l.extra_speed}
              onChange={(v) => set(i, { extra_speed: v })} aria-label={`${l.name || name}: extra speed`} /></label>
            <button type="button" className="icon-btn" aria-label={`Remove ${l.name || "this one"}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon name="close" /></button>
          </div>
          <label className="small">Damage Resistances (comma between) <TextInput value={(l.resistances ?? []).join(", ")}
            onChange={(v) => set(i, { resistances: v.split(",").map((x) => x.trim()) })} aria-label={`${l.name || name}: resistances`} /></label>
          <TextArea rows={2} value={l.text} onChange={(v) => set(i, { text: v })} aria-label={`${l.name || name}: text`} />
          <div className="small muted">Spells it gives</div>
          <GrantsEditor value={l.granted_spells ?? []} options={[]} onChange={(g) => set(i, { granted_spells: g })} name={`${l.name || name} spells`} species />
        </fieldset>
      ))}
      <button type="button" className="btn small" onClick={() => onChange([...value, { name: "", text: "", darkvision: 0, extra_speed: 0, granted_spells: [], resistances: [] }])}>+ {name}</button>
    </div>
  );
}

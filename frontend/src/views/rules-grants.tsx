// The spells a class, subclass or species gives (`granted_spells`), read and edited on the Rules
// data page as features with their spells, rather than as JSON.

import { useState } from "react";
import { SrdPicker, useStatblock } from "../components/srd";
import { Checkbox, NumInput, Select, TextInput, type Option } from "../components/ui";
import { Icon } from "../components/icons";
import type { GrantRules } from "../lib/builder";

/** The free casts the data uses, by name; anything else is kept as it is. */
const FREE: [string, string, GrantRules["free"]][] = [
  ["", "None", null],
  ["once", "Once per Long Rest", { max: { fixed: 1 }, short_rest: "none" }],
  ["pb", "Proficiency Bonus times per Long Rest", { max: { proficiency_bonus: true }, short_rest: "none" }],
];
const freeKey = (free: GrantRules["free"]) => FREE.find(([, , f]) => JSON.stringify(f) === JSON.stringify(free))?.[0] ?? "custom";
const freeText = (free: GrantRules["free"]) => {
  const key = freeKey(free);
  return key === "custom" ? "free casts as set in the data" : key ? `${FREE.find(([k]) => k === key)![1].toLowerCase()} without a spell slot` : "";
};

export const isGrants = (v: unknown): v is GrantRules[] =>
  Array.isArray(v) && v.every((g) => !!g && typeof g === "object" && Array.isArray((g as GrantRules).spells));

const levelName = (n: number) => (n === 0 ? "cantrip" : `level ${n}`);

export function GrantsView({ grants }: { grants: GrantRules[] }) {
  const showStatblock = useStatblock();
  if (!grants.length) return <span className="muted">None</span>;
  return (
    <ul className="grants">
      {grants.map((g, i) => (
        <li key={i}>
          <strong>{g.feature || "Unnamed feature"}</strong>, level {g.level}{g.option && <> ({g.option})</>}
          {g.always_prepared && <>, always prepared</>}{g.free && <>, {freeText(g.free)}</>}:{" "}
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
export function GrantsEditor({ value, options, onChange, name }: {
  value: GrantRules[];
  /** The subclass's options (Circle of the Land's land types), if it has any. */
  options: string[];
  onChange: (v: GrantRules[]) => void;
  name: string;
}) {
  const [picking, setPicking] = useState<number | null>(null);
  const set = (i: number, g: Partial<GrantRules>) => onChange(value.map((x, j) => (j === i ? { ...x, ...g } : x)));
  const add = () => onChange([...value, { feature: value.at(-1)?.feature ?? "", level: 1, spells: [], option: "", always_prepared: true, free: null }]);
  return (
    <div className="grants-edit">
      {value.map((g, i) => {
        const free = freeKey(g.free);
        const freeOptions: Option[] = FREE.map(([k, label]) => [k, label]);
        if (free === "custom") freeOptions.push(["custom", "As set in the data"]);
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
                onChange={(k) => { if (k !== "custom") set(i, { free: FREE.find(([key]) => key === k)![2] }); }} /></label>
              <button type="button" className="icon-btn" aria-label={`Remove ${g.feature || "feature"} (level ${g.level})`} title="Remove this feature's spells"
                onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon name="close" /></button>
            </div>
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

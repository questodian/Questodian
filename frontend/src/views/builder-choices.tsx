// Spells you choose: the spells a feature lets the player pick (Magic Initiate, Mystic Arcanum,
// Spell Mastery, Signature Spells, Magical Discoveries, the High Elf's cantrip), one slot per
// choice, with the rule for changing them shown beside each. Changes are free: the rule informs.

import { useState } from "react";
import { SrdPicker, useStatblock } from "../components/srd";
import { Markdown, Select, type Option } from "../components/ui";
import { Icon } from "../components/icons";
import {
  FEATURE, choiceName, choiceWhat, keptPicks, setChoiceAbility, setInvocations, setPicks, spellClassOf,
  type Build, type ChoiceSlot, type Invocation, type InvocationRules, type Rules, type Sheet, type SpellPick,
} from "../lib/builder";
import { ABILITY_NAMES, signed } from "../lib/util";
import type { Ability, Character } from "../types";
import type { EditBuild } from "./builder";
import { countText, restText } from "./rules-uses";

const CHANGE: Record<ChoiceSlot["rule"]["change"], string> = {
  level: "When you gain a level, you can replace one with another that fits.",
  long_rest: "You can change it after a Long Rest.",
  rest: "You can change it after a Short or Long Rest.",
  never: "The rules don't let you change it once chosen.",
};

const levelName = (n: number) => (n === 0 ? "cantrip" : `level ${n}`);

/** How the chosen spells are cast, in words: "always prepared", "at will", "once per Long Rest without a slot". */
function howCast(c: ChoiceSlot): string {
  const r = c.rule;
  return [
    r.always_prepared && "always prepared",
    r.at_will && "cast at its lowest level without a slot, as often as you like",
    r.free && `free casts: ${countText(r.free.max)}, ${restText(r.free.short_rest)}`,
  ].filter(Boolean).join("; ");
}

/** The search's filters for a choice: its level when there's only one, Ritual, casting time. */
function filtersOf(c: ChoiceSlot): Record<string, string | number> {
  const f: Record<string, string | number> = {};
  if (c.rule.min_level === c.maxLevel) f.level = c.maxLevel;
  if (c.rule.ritual) f.ritual = "true";
  if (c.rule.casting_time) f.casting_time = c.rule.casting_time;
  return f;
}

export function BuilderChoices({ b, s, editBuild }: { b: Build; s: Sheet; editBuild: EditBuild }) {
  const showStatblock = useStatblock();
  const [picking, setPicking] = useState<ChoiceSlot | null>(null);
  // Picks kept for a source the character doesn't have now (a feat or lineage changed).
  const shown = new Set(s.choices.map((c) => `${c.source}\n${c.key}`));
  const kept = Object.entries(b.choices).flatMap(([source, c]) =>
    Object.entries(c.spells ?? {}).filter(([key, picks]) => picks.length && !shown.has(`${source}\n${key}`)).map(([key, picks]) => ({ source, key, picks })));
  const sources = s.choices.filter((c, i, all) => all.findIndex((x) => x.source === c.source) === i);
  if (!s.choices.length && !kept.length) return null;

  const set = (c: ChoiceSlot, picks: SpellPick[]) => editBuild((x) => setPicks(x, c.source, c.key, picks));
  return (
    <section className="panel">
      <h2>Spells you choose</h2>
      <p className="muted small">Spells a feature lets you pick. They go on the sheet with the feature's name; the rule for changing each is beside it.</p>
      {sources.map((first) => {
        const slots = s.choices.filter((c) => c.source === first.source);
        return (
          <div key={first.source} className="choice-source">
            <h3 className="small">{first.from}</h3>
            {first.abilities.length > 0 && (
              <label className="row gap-sm small">Ability for these spells
                <Select value={b.choices[first.source]?.ability ?? ""} aria-label={`Ability for ${first.from} spells`}
                  options={[["", "—"], ...first.abilities.map((a): Option => [a, ABILITY_NAMES[a]])]}
                  onChange={(v) => editBuild((x) => setChoiceAbility(x, first.source, v as Ability | ""))} />
                {first.ability && <span className="muted">{castingText(s, first)}</span>}
              </label>
            )}
            {slots.map((c) => <Slot key={c.key} c={c} onPick={() => setPicking(c)} onSet={(p) => set(c, p)} showStatblock={showStatblock} />)}
          </div>
        );
      })}
      {kept.length > 0 && (
        <div className="choice-source">
          <h3 className="small">Kept from before</h3>
          <p className="muted small">Picks for a feature you don't have now. They come back if you take it again.</p>
          <ul className="grants kept">
            {kept.map((k) => (
              <li key={`${k.source}\n${k.key}`} className="row gap-sm wrap">
                <span>{k.source.replace(/^\w+:/, "")}: {k.picks.map((p) => p.name).join(", ")}</span>
                <button type="button" className="btn small ghost" onClick={() => editBuild((x) => setPicks(x, k.source, k.key, []))}>Forget</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {picking && (
        <SrdPicker category="spells" edition="2024" title={`${choiceName(picking.rule)}: choose ${choiceWhat(picking)}`}
          className={picking.rule.lists.join("|") || undefined} onlyClassFixed={picking.rule.lists.length > 0}
          maxLevel={picking.maxLevel} filters={filtersOf(picking)} onClose={() => setPicking(null)}
          note={`Choose ${picking.rule.count}; click one to add it.${picking.rule.spellbook ? " It must be a spell in your spellbook." : ""}`}
          refuse={(e) => {
            const now = s.choices.find((c) => c.source === picking.source && c.key === picking.key) ?? picking;
            const level = Number(e.data.level) || 0;
            if (now.picks.some((p) => p.srd_id === e.id)) return `${e.name} is chosen already`;
            if (level < now.rule.min_level) return `${choiceName(now.rule)} takes spells of level ${now.rule.min_level} or higher`;
            if (keptPicks(now).length >= now.rule.count) return `${choiceName(now.rule)} takes ${now.rule.count}: remove one first`;
            return null;
          }}
          onPick={(e) => editBuild((x) => {
            const mine = x.choices[picking.source]?.spells?.[picking.key] ?? [];
            return setPicks(x, picking.source, picking.key, [...mine, { name: e.name, level: Number(e.data.level) || 0, srd_id: e.id }]);
          })} />
      )}
    </section>
  );
}

function castingText(s: Sheet, c: ChoiceSlot): string {
  const f = s.featureCasting.find((x) => c.source.endsWith(`:${x.source}`));
  return f && f.ability ? `save DC ${f.dc}, attack ${signed(f.attack)}` : "";
}

function Slot({ c, onPick, onSet, showStatblock }: {
  c: ChoiceSlot; onPick: () => void; onSet: (p: SpellPick[]) => void; showStatblock: (id: string, name: string) => void;
}) {
  const used = keptPicks(c);
  const unused = c.picks.filter((p) => !used.includes(p));
  const how = howCast(c);
  return (
    <div className={`choice-slot${c.active ? "" : " muted"}`}>
      <div>
        <strong>{choiceName(c.rule)}</strong>: {choiceWhat(c)}.
        {!c.active && <> From {c.owner === FEATURE ? "level" : `${c.owner} level`} {c.rule.level}.</>}
        {c.rule.replaces && <> Instead of {c.rule.replaces}, if you like.</>}
      </div>
      {how && <div className="small muted">{how[0].toUpperCase() + how.slice(1)}.</div>}
      <div className="small muted">{CHANGE[c.rule.change]}</div>
      <div className="chips">
        {c.picks.map((p, i) => (
          <span key={`${p.srd_id || p.name}-${i}`} className={`chip${unused.includes(p) ? " muted" : ""}`}
            title={unused.includes(p) ? "Not used: it doesn't fit this choice now" : undefined}>
            {p.srd_id ? <button type="button" className="link" onClick={() => showStatblock(p.srd_id, p.name)}>{p.name}</button> : p.name}
            <span className="muted"> ({levelName(p.level)})</span>
            <button type="button" className="chip-x" aria-label={`Remove ${p.name}`} onClick={() => onSet(c.picks.filter((_, j) => j !== i))}><Icon name="close" /></button>
          </span>
        ))}
        {used.length < c.rule.count && (
          <button type="button" className="btn small" onClick={onPick}>+ Choose{c.rule.count - used.length > 1 ? ` (${c.rule.count - used.length} left)` : ""}</button>
        )}
      </div>
    </div>
  );
}

/** The Warlock's Eldritch Invocations: as many as its level allows, each with its prerequisite shown
 *  (and warned about, not enforced), and what a repeatable one is for. */
export function BuilderInvocations({ b, s, rules, ch, editBuild }: { b: Build; s: Sheet; rules: Rules; ch: Character; editBuild: EditBuild }) {
  const inv = s.invocations;
  if (!inv) return null;
  const all = inv.taken.cls!.invocations!;
  const cls = inv.taken.pick.name;
  const needs = (r: InvocationRules) => [r.level > 1 && `${cls} ${r.level}+`, r.requires].filter(Boolean).join(", ");
  const label = (r: InvocationRules) => `${r.name}${needs(r) ? ` (${needs(r)})` : ""}`;
  const cantrips = ch.spellcasting.spells.filter((sp) => sp.level === 0 && spellClassOf(sp, s) === cls).map((sp) => sp.name);
  const origin = rules.feats.filter((f) => f.type === "Origin").map((f) => f.name);
  const set = (list: Invocation[]) => editBuild((x) => setInvocations(x, list));
  const taken = (name: string) => b.invocations.some((i) => i.name === name);
  return (
    <section className="panel">
      <h2>Eldritch Invocations</h2>
      <p className="muted small">
        {b.invocations.length} of {inv.allowed} at {cls} {inv.taken.pick.level}. When you gain a {cls} level, you can replace one with another you
        qualify for, but not one another of yours needs. Prerequisites are shown beside each; the sheet warns when one isn't met.
      </p>
      <div className="choice-source">
        {inv.list.map((i, n) => {
          const r = i.rules;
          const options: Option[] = all.map((x): Option => [x.name, label(x), x.name !== i.name && taken(x.name) && !x.repeatable]);
          if (!r) options.push([i.name, `${i.name} (not in the rules data)`]);
          const picks = [...(r?.pick === "cantrip" ? cantrips : r?.pick === "origin_feat" ? origin : [])];
          if (i.pick && !picks.includes(i.pick)) picks.push(i.pick);
          return (
            <div key={`${n}:${i.name}`} className="choice-slot">
              <div className="row gap-sm">
                <span className="row gap-sm wrap grow">
                <Select value={i.name} options={options} aria-label={`Invocation ${n + 1}`}
                  onChange={(v) => set(b.invocations.map((x, j) => (j === n ? { name: v } : x)))} />
                {r?.pick && (
                  <Select value={i.pick ?? ""} aria-label={`${i.name}: ${r.pick === "cantrip" ? "cantrip" : "Origin feat"}`}
                    options={[["", r.pick === "cantrip" ? "— its cantrip —" : "— its Origin feat —"], ...picks.map((x): Option => [x, x])]}
                    onChange={(v) => set(b.invocations.map((x, j) => (j === n ? (v ? { ...x, pick: v } : { name: x.name }) : x)))} />
                )}
                </span>
                <button type="button" className="icon-btn" aria-label={`Remove ${i.name}`} onClick={() => set(b.invocations.filter((_, j) => j !== n))}><Icon name="close" /></button>
              </div>
              {r && <details className="small"><summary>What it does</summary><Markdown source={r.text} /></details>}
            </div>
          );
        })}
        <Select value="" aria-label="Add an invocation" className="small-select"
          options={[["", "+ Add an invocation"], ...all.map((x): Option => [x.name, label(x), taken(x.name) && !x.repeatable])]}
          onChange={(v) => v && set([...b.invocations, { name: v }])} />
        {inv.list.some((i) => i.rules?.pick === "cantrip") && !cantrips.length && (
          <small className="muted">Add your {cls} cantrips under Spellcasting to choose one here.</small>
        )}
      </div>
    </section>
  );
}

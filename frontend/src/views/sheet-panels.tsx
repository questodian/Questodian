// The character sheet's panels: shared by a sheet the builder works out and one filled in by hand
// (with `built`, a panel shows the worked-out numbers instead of inputs).

import { Fragment, useState, type ReactNode } from "react";
import { api } from "../api";
import { SrdPicker, useStatblock } from "../components/srd";
import {
  Checkbox, Conditions, Field, ListSection, NumInput, Select, TextArea, TextInput, type Option,
} from "../components/ui";
import { useApp } from "../context/app";
import { Modal, useToast } from "../context/ui";
import {
  FEATURE, cantPrepare, classSpells, enforceSpells, addBack, grantNotes, grantOf, itemWeight, listsFor, madeBy, offListSpells, resetText, sameSpell, spellClassOf, type Build, type Rules, type Sheet as Built,
} from "../lib/builder";
import { type Derived } from "../lib/derive";
import { useLoad } from "../lib/hooks";
import { ABILITIES, ABILITY_NAMES, d20, damageRoll, hitDiceLeft, hitDicePools, signed, titleCase } from "../lib/util";
import type { Ability, Campaign, Character, Edition, Resource, RollResult, SkillProficiency, SrdEntry } from "../types";
import { BuilderSpellNotes } from "./builder";
import { Icon, type IconName } from "../components/icons";

/** A change to the character (applied to a draft and saved). */
export type Edit = (fn: (d: Character) => void) => void;
/** Roll dice, labelled. */
export type Roll = (expr: string, label: string) => void;

const ALIGNMENTS = ["", "Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "True Neutral", "Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil", "Unaligned"];
const PROF_CYCLE: SkillProficiency[] = ["none", "proficient", "expertise", "half"];
const PROF_ICON: Record<SkillProficiency, IconName> = { none: "prof-none", half: "prof-half", proficient: "prof-full", expertise: "prof-expert" };
const PROF_LABEL: Record<SkillProficiency, string> = { none: "Not proficient", half: "Half proficiency", proficient: "Proficient", expertise: "Expertise" };

const normBonus = (b: string) => {
  const n = parseInt(String(b).replace(/\s/g, ""), 10);
  return isNaN(n) ? "+0" : signed(n);
};

interface SrdLists {
  classes: SrdEntry[];
  races: SrdEntry[];
  backgrounds: SrdEntry[];
}
const srdCache: Partial<Record<Edition, Promise<SrdLists>>> = {};
function srdLists(edition: Edition) {
  // 2024 rules call races "species".
  const races = edition === "2024" ? "species" : "races";
  srdCache[edition] ??= Promise.all(["classes", races, "backgrounds"].map((category) => api.srdSearch({ category, limit: 50, edition }))).then(
    ([c, r, b]) => ({ classes: c.results, races: r.results, backgrounds: b.results }),
    (e: Error) => {
      delete srdCache[edition]; // try again next time instead of keeping the failure
      throw e;
    },
  );
  return srdCache[edition]!;
}

const RESETS: Option[] = [["long", resetText("long")], ["short", resetText("short")], ["short_one", resetText("short_one")], ["none", resetText("none")]];

/** Resources tracked by hand: name, uses left, maximum and when they come back. */
export function ResourcesPanel({ title, items, onChange }: { title: string; items: Resource[]; onChange: (items: Resource[]) => void }) {
  return (
    <ListSection<Resource>
      title={title}
      items={items}
      onChange={onChange}
      blank={() => ({ name: "", current: 1, max: 1, reset: "long" })}
      head={["Name", "Current", "Max", "Resets on", ""]}
      row={(r, set) => [
        <TextInput value={r.name} onChange={(v) => set({ name: v })} placeholder="Rage, Ki, Channel Divinity…" aria-label="Resource" />,
        <NumInput value={r.current} onChange={(v) => set({ current: v })} aria-label="Current" />,
        <NumInput value={r.max} onChange={(v) => set({ max: v })} aria-label="Max" />,
        <Select value={r.reset} options={RESETS} onChange={(v) => set({ reset: v as typeof r.reset })} aria-label="Resets on" />,
      ]}
    />
  );
}

export function CoinsPanel({ ch, edit }: { ch: Character; edit: Edit }) {
  return (
    <section className="panel">
      <h2>Coins</h2>
      <div className="row gap wrap currency">
        {(["cp", "sp", "ep", "gp", "pp"] as const).map((k) => (
          <label key={k} className="field coin"><span>{k.toUpperCase()}</span><NumInput min={0} value={ch.currency[k]} onChange={(v) => edit((x) => void (x.currency[k] = v))} /></label>
        ))}
      </div>
    </section>
  );
}

/** What features give that has no other place on the sheet: a bonus to every save, Damage
 *  Resistances, immunities, senses and speeds besides walking. With the builder, it fills them in
 *  (Aura of Protection, a Tiefling's Resistance...): what you change here is kept. */
export function DefensesFields({ ch, edit, built }: { ch: Character; edit: Edit; built?: boolean }) {
  const aura = ch.features.some((f) => f.name === "Aura of Protection");
  const text = (k: "resistances" | "immunities" | "senses" | "other_speeds", label: string, placeholder: string) => (
    <Field label={label}><TextInput value={ch[k] ?? ""} placeholder={placeholder} onChange={(v) => edit((x) => void (x[k] = v))} /></Field>
  );
  return (
    <>
      <h3 className="small">Defenses, senses and speeds</h3>
      {built && <p className="muted small">Filled in from your features. Change them and your text is kept.</p>}
      <Field label="Bonus to every saving throw" hint={aura ? "Includes Aura of Protection: take it off while you're Incapacitated" : "Aura of Protection, a magic item…"}>
        <NumInput className="num-input tiny" aria-label="Bonus to every saving throw" value={ch.save_bonus ?? 0} onChange={(v) => edit((x) => void (x.save_bonus = v))} />
      </Field>
      {text("resistances", "Damage Resistances", "e.g. Fire, Poison")}
      {text("immunities", "Immunities", "e.g. Poisoned condition")}
      {text("senses", "Senses", "e.g. Darkvision 60 ft")}
      {text("other_speeds", "Other speeds", "e.g. Climb 30 ft, Swim 30 ft")}
    </>
  );
}

export function FeaturesPanel({ ch, edit }: { ch: Character; edit: Edit }) {
  return (
    <ListSection
      title="Features & Traits"
      items={ch.features}
      onChange={(v) => edit((x) => void (x.features = v))}
      blank={() => ({ name: "", source: "", description: "" })}
      head={["Name", "Source", "Description", ""]}
      row={(f, set) => [
        <TextInput value={f.name} onChange={(v) => set({ name: v })} aria-label="Feature" />,
        <TextInput value={f.source} onChange={(v) => set({ source: v })} placeholder="Class, species, feat…" aria-label="Source" />,
        <TextArea rows={2} value={f.description} onChange={(v) => set({ description: v })} aria-label="Description" />,
      ]}
    />
  );
}

export function PersonalityPanel({ ch, edit }: { ch: Character; edit: Edit }) {
  return (
    <section className="panel">
      <h2>Personality &amp; Story</h2>
      <div className="form-grid">
        {(["traits", "ideals", "bonds", "flaws"] as const).map((k) => (
          <Field key={k} label={titleCase(k)}><TextArea rows={2} value={ch.personality[k]} onChange={(v) => edit((x) => void (x.personality[k] = v))} /></Field>
        ))}
      </div>
      {(["appearance", "backstory", "notes"] as const).map((k) => (
        <Field key={k} label={titleCase(k)}><TextArea rows={k === "appearance" ? 2 : 5} value={ch[k]} onChange={(v) => edit((x) => void (x[k] = v))} /></Field>
      ))}
    </section>
  );
}

const NO_LISTS: SrdLists = { classes: [], races: [], backgrounds: [] };

export function SheetHeader({ ch, d, edit, campaigns }: { ch: Character; d: Derived; edit: Edit; campaigns: Campaign[] }) {
  // Suggestions follow the character's own campaign edition, and switch when it's relinked.
  const lists = useLoad(() => srdLists(d.edition), [d.edition]).data ?? NO_LISTS;
  const { meta } = useApp();
  const next = meta?.xp_by_level?.[d.level];

  const setClass = (i: number, patch: Partial<Character["classes"][number]>) =>
    edit((x) => {
      Object.assign(x.classes[i], patch);
      if (patch.name !== undefined) {
        // Fill in what the SRD class implies, without overwriting anything already set.
        const entry = lists.classes.find((c) => c.name.toLowerCase() === String(patch.name).toLowerCase());
        if (entry) {
          if (i === 0 && !x.save_proficiencies.length) x.save_proficiencies = [...entry.data.saves];
          if (entry.data.spellcasting_ability && !x.spellcasting.ability) x.spellcasting.ability = entry.data.spellcasting_ability;
        }
      }
      if (patch.name !== undefined || patch.level !== undefined) {
        const parts: Record<number, number> = {};
        for (const k of x.classes) {
          const die = meta?.hit_dice?.[String(k.name).toLowerCase()];
          if (die) parts[die] = (parts[die] || 0) + (Number(k.level) || 0);
        }
        const txt = Object.entries(parts).sort((a, b) => Number(b[0]) - Number(a[0])).map(([die, n]) => `${n}d${die}`).join(" + ");
        if (txt) x.hit_dice.total = txt;
      }
    });

  return (
    <section className="panel sheet-header">
      <datalist id="dl-classes">{lists.classes.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      <datalist id="dl-races">{lists.races.flatMap((r) => [r.name, ...(r.data.subraces || [])]).map((n) => <option key={n} value={n} />)}</datalist>
      <datalist id="dl-backgrounds">{lists.backgrounds.map((b) => <option key={b.id} value={b.name} />)}</datalist>
      <div className="row gap wrap">
        <TextInput className="title-input grow" value={ch.name} onChange={(v) => edit((x) => void (x.name = v))} aria-label="Character name" />
        <label className="check"><Checkbox checked={ch.inspiration} onChange={(v) => edit((x) => void (x.inspiration = v))} /> Inspiration</label>
      </div>
      <div className="form-grid">
        <Field label="Player"><TextInput value={ch.player} onChange={(v) => edit((x) => void (x.player = v))} /></Field>
        <Field label={d.edition === "2024" ? "Species" : "Race"}><TextInput list="dl-races" value={ch.race} onChange={(v) => edit((x) => void (x.race = v))} /></Field>
        <Field label="Background"><TextInput list="dl-backgrounds" value={ch.background} onChange={(v) => edit((x) => void (x.background = v))} /></Field>
        <Field label="Alignment"><Select value={ch.alignment} options={ALIGNMENTS.map((a): Option => [a, a || "—"])} onChange={(v) => edit((x) => void (x.alignment = v))} /></Field>
        <Field label="Campaign">
          <Select value={ch.campaign_id} options={[["", "— none —"], ...campaigns.map((c): Option => [c.id, c.name])]} onChange={(v) => edit((x) => void (x.campaign_id = v))} />
        </Field>
        <Field label="Experience"><NumInput min={0} value={ch.xp} onChange={(v) => edit((x) => void (x.xp = v))} /></Field>
      </div>
      <div className="row gap wrap level-line">
        <strong>Level {d.level}</strong>
        <span className="tag">Proficiency {signed(d.pb)}</span>
        <span className="muted small">{next ? `Next level at ${next.toLocaleString()} XP${ch.xp >= next ? " — level up!" : ""}` : "Max level"}</span>
      </div>
      <Field label="Classes" group>
        <div className="stack">
          {ch.classes.map((k, i) => (
            <div className="row gap class-row" key={i}>
              <TextInput list="dl-classes" placeholder="Class" aria-label={`Class ${i + 1}`} value={k.name} onChange={(v) => setClass(i, { name: v })} />
              <TextInput placeholder="Subclass" aria-label={`${k.name || `Class ${i + 1}`} subclass`} value={k.subclass} onChange={(v) => setClass(i, { subclass: v })} />
              <NumInput min={1} max={20} aria-label={`${k.name || `Class ${i + 1}`} level`} value={k.level} onChange={(v) => setClass(i, { level: v })} />
              {ch.classes.length > 1 && (
                <button type="button" className="icon-btn" aria-label={`Remove ${k.name || `class ${i + 1}`}`} onClick={() => edit((x) => void x.classes.splice(i, 1))}><Icon name="close" /></button>
              )}
            </div>
          ))}
          <button type="button" className="link small" onClick={() => edit((x) => void x.classes.push({ name: "", subclass: "", level: 1 }))}>+ Add a class</button>
        </div>
      </Field>
    </section>
  );
}

export function AbilitiesPanel({ ch, d, edit, roll }: { ch: Character; d: Derived; edit: Edit; roll: Roll }) {
  const { meta } = useApp();
  const [rolled, setRolled] = useState<RollResult[] | null>(null);
  const cost = meta?.point_buy?.cost || {};
  const scores = ABILITIES.map((a) => Number(ch.abilities[a]));
  const pointBuy = scores.every((s) => s in cost)
    ? `Point buy: ${scores.reduce((t, s) => t + cost[s], 0)}/27`
    : `Point buy: n/a (scores must be 8–15 before ${d.edition === "2024" ? "background" : "racial"} increases)`;
  const toggleSave = (a: Ability, on: boolean) =>
    edit((x) => void (x.save_proficiencies = on ? [...new Set([...x.save_proficiencies, a])] : x.save_proficiencies.filter((s) => s !== a)));

  return (
    <section className="panel">
      <div className="panel-head"><h2>Abilities</h2></div>
      <div className="abilities">
        {ABILITIES.map((a) => (
          <div className="ability" key={a}>
            <div className="ability-name">{ABILITY_NAMES[a]}</div>
            <button type="button" className="ability-mod" title={`Roll ${ABILITY_NAMES[a]} check (${signed(d.checks[a])})`} onClick={() => roll(d20(d.checks[a]), `${ABILITY_NAMES[a]} check`)}>{signed(d.mods[a])}</button>
            <NumInput className="ability-score" min={1} max={30} aria-label={`${ABILITY_NAMES[a]} score`} value={ch.abilities[a]} onChange={(v) => edit((x) => void (x.abilities[a] = v))} />
            <div className="ability-save">
              <label className="check small" title="Proficient in this saving throw">
                <Checkbox checked={ch.save_proficiencies.includes(a)} onChange={(v) => toggleSave(a, v)} /> Save{" "}
              </label>
              <button type="button" className="link" onClick={() => roll(d20(d.saves[a]), `${ABILITY_NAMES[a]} save`)}>{signed(d.saves[a])}</button>
            </div>
          </div>
        ))}
      </div>
      <div className="row gap wrap">
        <button type="button" className="btn small" onClick={async () => setRolled((await api.stats()).results)}><Icon name="d20" /> Roll stats</button>
        <button type="button" className="btn small" onClick={() => edit((x) => ABILITIES.forEach((a, i) => (x.abilities[a] = [15, 14, 13, 12, 10, 8][i])))}>Standard array</button>
        <span className="muted small">{pointBuy}</span>
      </div>
      {rolled && (
        <Modal title="Rolled ability scores (4d6 drop lowest)" onClose={() => setRolled(null)} actions={[
          { label: "Cancel" },
          { label: "Apply", primary: true, onClick: () => edit((x) => ABILITIES.forEach((a, i) => (x.abilities[a] = rolled[i].total))) },
        ]}>
          <div className="stack">
            <div className="row gap wrap">{rolled.map((x, i) => <span key={i} className="tag big">{x.total}</span>)}</div>
            <p className="muted small">{rolled.map((x) => x.breakdown.replace(/~~/g, "")).join(" · ")}</p>
            <p>Total {rolled.reduce((a, b) => a + b.total, 0)}. Apply in order (Str → Cha)? You can rearrange afterwards.</p>
          </div>
        </Modal>
      )}
    </section>
  );
}

export function SkillsPanel({ ch, d, edit, roll }: { ch: Character; d: Derived; edit: Edit; roll: Roll }) {
  const { meta } = useApp();
  return (
    <section className="panel">
      <div className="panel-head"><h2>Skills</h2><span className="muted small prof-legend">{(["none", "proficient", "expertise", "half"] as const).map((p) => <span key={p}><Icon name={PROF_ICON[p]} /> {p}</span>)}</span></div>
      <ul className="skills">
        {Object.entries(meta?.skills || {}).map(([skill, ab]) => {
          const p = ch.skills[skill] || "none";
          return (
            <li key={skill} className={`skill prof-${p}`}>
              <button
                type="button"
                className="prof-toggle"
                title={`${PROF_LABEL[p]} — click to change`}
                aria-label={`${titleCase(skill)}: ${PROF_LABEL[p]}`}
                onClick={() => edit((x) => {
                  const next = PROF_CYCLE[(PROF_CYCLE.indexOf(p) + 1) % PROF_CYCLE.length];
                  if (next === "none") delete x.skills[skill];
                  else x.skills[skill] = next;
                })}
              ><Icon name={PROF_ICON[p]} /></button>
              <button type="button" className="link skill-name" onClick={() => roll(d20(d.skills[skill]), titleCase(skill))}>
                {titleCase(skill)}<span className="muted small"> ({ab.toUpperCase()})</span>
              </button>
              <strong className="skill-bonus">{signed(d.skills[skill])}</strong>
            </li>
          );
        })}
      </ul>
      <p className="muted small">Passive Perception {d.passive.perception} · Investigation {d.passive.investigation} · Insight {d.passive.insight}</p>
    </section>
  );
}

function StatBox({ label, children }: { label: string; children: ReactNode }) {
  return <div className="stat-box"><span>{label}</span>{children}</div>;
}

export function CombatPanel({ ch, d, edit, roll, rest, built, tiles }: {
  ch: Character;
  d: Derived;
  edit: Edit;
  roll: Roll;
  rest: (t: "short" | "long") => void;
  /** With the builder: AC, speed, max HP and Hit Dice are worked out, shown in `tiles`. */
  built?: Built;
  tiles?: ReactNode;
}) {
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const changeHp = (sign: number) => {
    const n = Math.abs(parseInt(amount, 10));
    if (!n) return;
    const dead = ch.death_saves.failures >= 3;
    const before = ch.hp.current;
    // Damage left after temp HP and reaching 0 (rules/damage-and-healing in both SRDs).
    const overflow = n - ch.hp.temp - before;
    edit((x) => {
      if (sign < 0) {
        const absorbed = Math.min(x.hp.temp, n);
        x.hp.temp -= absorbed;
        x.hp.current = Math.max(0, x.hp.current - (n - absorbed));
        if (before === 0 && overflow > 0) x.death_saves.failures = Math.min(3, x.death_saves.failures + 1);
      } else {
        x.hp.current = Math.min(x.hp.max || Infinity, x.hp.current + n);
        // A dead character (3 failures) keeps them: coming back takes revival magic.
        if (before === 0 && !dead) x.death_saves = { successes: 0, failures: 0 };
      }
    });
    if (sign < 0 && ch.hp.max && overflow >= ch.hp.max) {
      edit((x) => void (x.death_saves.failures = 3));
      toast("Massive damage: the remaining damage equals or exceeds max HP, so the character dies", "error");
    }
    else if (sign < 0 && before === 0 && overflow > 0) toast("Damage at 0 HP: one death save failure (two if it was a critical hit)");
    else if (sign > 0 && dead) toast("This character has 3 failed death saves; clear them if revival magic brought them back");
    setAmount("");
  };
  // Hit Point Dice by size ("3d10 + 2d6"): what's left of each is tracked separately.
  const pools = hitDicePools(ch.hit_dice);
  const setLeft = (sides: number, left: number) => edit((x) => {
    x.hit_dice = hitDiceLeft(x.hit_dice.total, hitDicePools(x.hit_dice).map((p) => (p.sides === sides ? { ...p, left: Math.max(0, Math.min(p.count, left)) } : p)));
  });
  const spendHitDie = (size = pools[0]?.sides) => {
    const pool = pools.find((p) => p.sides === size);
    if (!pool) return toast("Set your hit dice first (e.g. 3d10)", "error");
    if (pool.left < 1) return toast(`No d${size} hit dice left`, "error");
    // Hit dice are spent during a short rest, which needs 1 HP in 2024 (rules-glossary-short-rest).
    if (d.edition === "2024" && ch.hp.current < 1) return toast("A short rest needs at least 1 HP", "error");
    setLeft(pool.sides, pool.left - 1);
    // 2024 rules: regain at least 1 HP (rules-glossary-short-rest). 2014 has no minimum.
    roll(d.edition === "2024" ? `max(1, d${size}${signed(d.mods.con)})` : `d${size}${signed(d.mods.con)}`, "Hit die");
  };
  const deathBoxes = (key: "successes" | "failures") => (
    <span className="row gap-sm">
      {[0, 1, 2].map((i) => (
        <Checkbox key={i} aria-label={`${key} ${i + 1}`} checked={ch.death_saves[key] > i} onChange={(v) => edit((x) => void (x.death_saves[key] = v ? i + 1 : i))} />
      ))}
    </span>
  );

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Combat</h2>
        <div className="row gap">
          <button type="button" className="btn small" onClick={() => rest("short")}>Short rest</button>
          <button type="button" className="btn small" onClick={() => rest("long")}>Long rest</button>
        </div>
      </div>
      {tiles ?? <div className="stat-boxes">
        <StatBox label="Armor Class"><NumInput className="num-input big-num" aria-label="Armor class" value={ch.ac} onChange={(v) => edit((x) => void (x.ac = v))} /></StatBox>
        <StatBox label="Initiative">
          <button type="button" className="big-num link" onClick={() => roll(d20(d.initiative), "Initiative")}>{signed(d.initiative)}</button>
          <label className="small muted">misc <NumInput className="num-input tiny" aria-label="Initiative misc bonus" value={ch.initiative_misc} onChange={(v) => edit((x) => void (x.initiative_misc = v))} /></label>
        </StatBox>
        <StatBox label="Speed">
          <NumInput className="num-input big-num" aria-label="Speed" value={ch.speed} onChange={(v) => edit((x) => void (x.speed = v))} />
          {d.speed !== Number(ch.speed) && <span className="small muted">{d.speed} ft. while exhausted</span>}
        </StatBox>
        <StatBox label="Passive Perception"><strong className="big-num">{d.passive.perception}</strong></StatBox>
      </div>}
      <div className="hp-block">
        <div className="row gap wrap">
          <label className="field"><span>Current HP</span><NumInput className="num-input big-num" aria-label="Current HP" value={ch.hp.current} onChange={(v) => edit((x) => void (x.hp.current = v))} /></label>
          {built
            ? <div className="field" title={built.hp.how}><span>Max HP</span><strong className="readout">{ch.hp.max}</strong></div>
            : <label className="field"><span>Max HP</span><NumInput value={ch.hp.max} onChange={(v) => edit((x) => void (x.hp.max = v))} /></label>}
          <label className="field"><span>Temp HP</span><NumInput aria-label="Temporary HP" value={ch.hp.temp} onChange={(v) => edit((x) => void (x.hp.temp = v))} /></label>
          <div className="field">
            <span>Damage / heal</span>
            <div className="row gap-sm">
              <input type="number" min={0} className="num-input" placeholder="0" aria-label="HP change" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button type="button" className="btn small danger" onClick={() => changeHp(-1)}>−</button>
              <button type="button" className="btn small ok" onClick={() => changeHp(1)}>+</button>
            </div>
          </div>
        </div>
        <div className="row gap wrap">
          {built
            ? <div className="field"><span>Hit dice</span><strong className="readout">{ch.hit_dice.total}</strong></div>
            : <label className="field"><span>Hit dice</span><TextInput placeholder="e.g. 5d10" aria-label="Hit dice total" value={ch.hit_dice.total} onChange={(v) => edit((x) => void (x.hit_dice.total = v))} /></label>}
          {pools.length > 1 ? (
            // Each size on its own: what's left of it, and a roll that spends one.
            <Field label="Remaining" group hint="Each die size is tracked on its own">
              <div className="row gap-sm wrap">
                {pools.map((p) => (
                  <span key={p.sides} className="row gap-sm nowrap">
                    <NumInput className="num-input tiny" min={0} max={p.count} aria-label={`d${p.sides} hit dice remaining`} value={p.left} onChange={(v) => setLeft(p.sides, v)} />
                    <span className="small muted">of {p.count}d{p.sides}</span>
                  </span>
                ))}
              </div>
            </Field>
          ) : (
            <label className="field"><span>Remaining</span><NumInput min={0} aria-label="Hit dice remaining" value={ch.hit_dice.remaining}
              onChange={(v) => edit((x) => void (x.hit_dice = pools.length ? hitDiceLeft(x.hit_dice.total, [{ ...pools[0], left: Math.max(0, Math.min(pools[0].count, v)) }]) : { ...x.hit_dice, remaining: v }))} /></label>
          )}
          <Field label="Spend" group>
            {pools.length > 1 ? (
              <div className="row gap-sm">{pools.map((p) => (
                <button type="button" key={p.sides} className="btn small" disabled={p.left < 1} title={p.left < 1 ? `No d${p.sides} left` : undefined}
                  onClick={() => spendHitDie(p.sides)}><Icon name="d20" /> Roll d{p.sides}</button>
              ))}</div>
            ) : <button type="button" className="btn small" disabled={pools.length === 1 && pools[0].left < 1} onClick={() => spendHitDie()}><Icon name="d20" /> Roll hit die</button>}
          </Field>
          <label className="field">
            <span>Exhaustion</span>
            <Select value={String(ch.exhaustion)} options={["0", "1", "2", "3", "4", "5", "6"]} onChange={(v) => edit((x) => void (x.exhaustion = Number(v)))} />
            {d.exhaustion.length > 0 && <span className="small muted">{d.exhaustion.join("; ")}</span>}
          </label>
        </div>
      </div>
      <Field label="Conditions"><Conditions value={ch.conditions} onChange={(v) => edit((x) => void (x.conditions = v))} /></Field>
      <div className="field">
        <span>Death saves</span>
        <div className="death-saves">
          <div><span className="small">Successes </span>{deathBoxes("successes")}</div>
          <div><span className="small">Failures </span>{deathBoxes("failures")}</div>
          <button type="button" className="btn small" onClick={() => roll("d20", "Death save")}><Icon name="d20" /> Death save</button>
        </div>
      </div>
    </section>
  );
}

export function AttacksPanel({ ch, edit, roll, title = "Attacks & Actions" }: { ch: Character; edit: Edit; roll: Roll; title?: string }) {
  const toast = useToast();
  const rollDamage = (a: Character["attacks"][number], crit: boolean) => {
    const expr = damageRoll(a.damage, crit);
    if (!expr) return toast("Damage should start with dice, e.g. 1d8+3", "error");
    roll(expr, `${a.name || "Attack"} damage${crit ? " (crit)" : ""}`);
  };
  return (
    <ListSection
      title={title}
      items={ch.attacks}
      onChange={(v) => edit((x) => void (x.attacks = v))}
      blank={() => ({ name: "", bonus: "+0", damage: "1d6", notes: "" })}
      head={["Name", "Attack", "Damage", "Notes", ""]}
      row={(a, set) => [
        <TextInput value={a.name} onChange={(v) => set({ name: v })} placeholder="Longsword" aria-label="Attack name" />,
        <div className="row gap-sm nowrap">
          <TextInput className="num-input" value={a.bonus} onChange={(v) => set({ bonus: v })} placeholder="+5" aria-label="Attack bonus" />
          <button type="button" className="btn small" title="Roll attack" onClick={() => roll(`d20${normBonus(a.bonus)}`, `${a.name || "Attack"} to hit`)}><Icon name="d20" /></button>
        </div>,
        <div className="row gap-sm nowrap">
          <TextInput value={a.damage} onChange={(v) => set({ damage: v })} placeholder="1d8+3 slashing" aria-label="Damage" />
          <button type="button" className="btn small" title="Roll damage" onClick={() => rollDamage(a, false)}><Icon name="d20" /></button>
          <button type="button" className="btn small" title="Roll critical damage" onClick={() => rollDamage(a, true)}>Crit</button>
        </div>,
        <TextInput value={a.notes} onChange={(v) => set({ notes: v })} placeholder="finesse, 5 ft." aria-label="Notes" />,
      ]}
    />
  );
}

export function SpellsPanel({ ch, d, edit, roll, built, b }: { ch: Character; d: Derived; edit: Edit; roll: Roll; built?: Built; b?: Build }) {
  const toast = useToast();
  const showStatblock = useStatblock();
  // Each SRD 5.2.1 spell's lists, to say when one on the list isn't on its class's (the builder's
  // sheets only: 2024).
  const { data: srdSpells } = useLoad(() => (built ? api.srdSearch({ category: "spells", edition: "2024", limit: 500 }) : Promise.resolve(null)), [!!built]);
  const spellLists = srdSpells ? new Map(srdSpells.results.map((e) => [e.id, (e.data.classes ?? []) as string[]])) : null;
  // "class": the class's own spells, within its limits. "feature": spells a feature, feat or
  // species gives (Thaumaturge, Magic Initiate, a lineage, Mystic Arcanum), which don't count.
  // With several casting classes, "class" is the class whose list is open.
  const [picking, setPicking] = useState<"" | "class" | "feature">("");
  const [listClass, setListClass] = useState("");
  const sc = ch.spellcasting;
  const slot = (lvl: number) => sc.slots[lvl] || { max: 0, used: 0 };
  // With the builder, each class's spells are held to that class's own limits (as if
  // single-classed: Multiclassing, Spellcasting), and the sheet can't be talked past them. A
  // builder character without spellcasting can still take spells from a feat (Magic Initiate:
  // cantrips and level 1).
  const perClass = built ? classSpells(sc.spells, built) : [];
  const several = !!built && built.casters.length > 1;
  // The Class column: with several casting classes, or a spell with no class or one the character
  // no longer has (so it can be given one).
  const unplaced = !!built && built.casters.length > 0
    && sc.spells.some((sp) => !sp.class || (sp.class !== FEATURE && !built.casters.some((c) => c.name === sp.class)));
  const classColumn = several || unplaced;
  const refuseSpell = (cls: string) => (e: SrdEntry) => {
    if (!built || !built.spell) return null;
    if (sc.spells.some((sp) => sp.srd_id === e.id && spellClassOf(sp, built) === cls)) return `${e.name} is already one of your ${several ? `${cls} ` : ""}spells`;
    // A spell the class is given (a subclass's, say) can be added for it whatever its list.
    if (built.granted.some((g) => g.class === cls && sameSpell(g, { name: e.name, srd_id: e.id }))) return null;
    const mine = perClass.find((c) => c.name === cls);
    // Only the lists the class prepares from: its own, and any Magical Secrets opens.
    const caster = built.casters.find((c) => c.name === cls);
    const allowed = caster ? listsFor(caster, e.data.level) : [cls];
    const lists = (e.data.classes ?? []) as string[];
    if (mine && lists.length && !lists.some((l) => allowed.includes(l))) {
      return e.data.level === 0 && caster && caster.lists.length > 1
        ? `${cls} cantrips come from the ${cls} list (${caster.listsFrom.join(", ")} is for level 1+ spells)`
        : `${e.name} isn't on the ${allowed.length > 1 ? `${allowed.join(", ")} lists` : `${cls} list`} (it's ${lists.join(", ")})`;
    }
    if (mine && e.data.level === 0 && mine.cantrips >= mine.maxCantrips) return `${cls} knows ${mine.maxCantrips} cantrips already: remove one first`;
    if (mine && e.data.level > mine.highest) return `${cls} can only have spells up to level ${mine.highest}`;
    return null;
  };
  const prepareLimit = (sp: Character["spellcasting"]["spells"][number]) => {
    if (!built || sp.prepared) return {};
    const why = cantPrepare(sp, sc.spells, built);
    return why ? { disabled: true, title: why } : {};
  };
  const setSpells = (v: Character["spellcasting"]["spells"]) => edit((x) => {
    const sorted = [...v].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
    x.spellcasting.spells = built ? enforceSpells(sc.spells, sorted, built) : sorted;
  });
  const setSlot = (lvl: number, next: { max: number; used: number }) => edit((x) => void (x.spellcasting.slots[lvl] = next));
  // Pact Magic beside another class's spell slots: kept as a resource (it comes back on a Short
  // Rest), shown here as slots of its level.
  const pact = ch.resources.find((r) => /^Pact Magic slots \(level \d+\)$/.test(r.name));
  const pactLevel = Number(pact?.name.match(/\d+/)?.[0] ?? 0);
  const setPactUsed = (used: number) => edit((x) => {
    const r = x.resources.find((y) => y.name === pact!.name);
    if (r) r.current = Math.max(0, Math.min(r.max, r.max - used));
  });
  const autoFill = async () => {
    try {
      const slots = await api.slots(ch.classes, d.edition);
      edit((x) => {
        for (let lvl = 1; lvl <= 9; lvl++) {
          const max = slots[lvl - 1] || 0;
          x.spellcasting.slots[lvl] = { max, used: Math.min(x.spellcasting.slots[lvl]?.used || 0, max) };
        }
      });
      toast(slots.length ? "Spell slots set from your class levels" : "None of these classes has spell slots at these levels");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <section className="panel">
      <h2>Spellcasting</h2>
      <div className="row gap wrap">
        {built ? (
          <Field label="Spellcasting ability"><span className="readout">{built.spell ? ABILITY_NAMES[built.spell.ability] : "—"}</span></Field>
        ) : (
          <Field label="Spellcasting ability">
            <Select value={sc.ability} options={[["", "— none —"], ...ABILITIES.map((a): Option => [a, ABILITY_NAMES[a]])]} onChange={(v) => edit((x) => void (x.spellcasting.ability = v))} />
          </Field>
        )}
        {several ? built!.casters.map((c) => (
          // Each class casts with its own ability, save DC and attack.
          <Fragment key={c.name}>
            <StatBox label={`${c.name} DC`}><strong className="big-num">{c.dc}</strong></StatBox>
            <StatBox label={`${c.name} attack`}>
              <button type="button" className="link big-num" onClick={() => roll(d20(c.attack), `${c.name} spell attack`)}>{signed(c.attack)}</button>
            </StatBox>
          </Fragment>
        )) : (
          <>
            <StatBox label="Save DC"><strong className="big-num">{d.spell ? d.spell.dc : "—"}</strong></StatBox>
            <StatBox label="Spell attack">
              <button type="button" className="link big-num" onClick={() => d.spell && roll(d20(d.spell.atk), "Spell attack")}>{d.spell ? signed(d.spell.atk) : "—"}</button>
            </StatBox>
          </>
        )}
        {!built && <button type="button" className="btn small" onClick={autoFill}>Auto-fill slots</button>}
      </div>
      {several && <p className="small muted">Each spell uses the ability of the class it's for: {built!.casters.map((c) => `${c.name} ${ABILITY_NAMES[c.ability]}`).join(", ")}.</p>}
      {built && b && <BuilderSpellNotes b={b} s={built} ch={ch} />}
      {built && spellLists && offListSpells(sc.spells, built, (id) => spellLists.get(id)).map((t) => <p key={t} className="check-result small">{t}</p>)}
      {built && grantNotes(sc.spells, built, madeBy(ch)).map((n) => (
        <p key={n.text} className="check-result small">
          {n.text}{" "}
          {n.restore && (
            <button type="button" className="link small" onClick={() => edit((x) => void Object.assign(x, addBack(x, n.restore!)))}>Add it back</button>
          )}
        </p>
      ))}
      <h3>Spell slots</h3>
      <div className="slots">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) => {
          const s = slot(lvl);
          return (
            <div key={lvl} className={`slot ${s.max ? "" : "empty-slot"}`}>
              <span className="slot-level">L{lvl}</span>
              {built ? <strong className="slot-max">{s.max}</strong> : (
                <NumInput className="num-input tiny" min={0} max={9} aria-label={`Level ${lvl} slots`} value={s.max}
                  onChange={(v) => setSlot(lvl, { max: Math.max(0, v), used: Math.min(s.used, Math.max(0, v)) })} />
              )}
              <div className="pips">
                {Array.from({ length: s.max }, (_, i) => (
                  <button type="button" key={i} className={`pip ${i < s.used ? "used" : ""}`} aria-label={`Level ${lvl} slot ${i + 1}${i < s.used ? " (used)" : ""}`}
                    onClick={() => setSlot(lvl, { ...s, used: i < s.used ? i : i + 1 })} />
                ))}
              </div>
            </div>
          );
        })}
        {pact && (
          <div className="slot pact-slot" title="Pact Magic: these come back on a Short or Long Rest, and can cast spells of any of your classes">
            <span className="slot-level">Pact L{pactLevel}</span>
            <strong className="slot-max">{pact.max}</strong>
            <div className="pips">
              {Array.from({ length: pact.max }, (_, i) => {
                const used = pact.max - pact.current;
                return <button type="button" key={i} className={`pip ${i < used ? "used" : ""}`} aria-label={`Pact Magic slot ${i + 1}, level ${pactLevel}${i < used ? " (used)" : ""}`}
                  onClick={() => setPactUsed(i < used ? i : i + 1)} />;
              })}
            </div>
          </div>
        )}
      </div>
      <ListSection
        title="Spells"
        items={sc.spells}
        onChange={setSpells}
        blank={() => ({ name: "", level: 0, prepared: false, notes: "", srd_id: "", class: built?.casters.length === 1 ? built.casters[0].name : "" })}
        head={classColumn ? ["Lvl", "Name", "Prep", "Class", "Notes", ""] : ["Lvl", "Name", "Prep", "Notes", ""]}
        extra={
          <>
            {built && built.casters.length > 1
              ? built.casters.map((c) => <button type="button" key={c.name} className="btn small" onClick={() => { setListClass(c.name); setPicking("class"); }}>+ {c.name} spell</button>)
              : <button type="button" className="btn small" onClick={() => { setListClass(""); setPicking("class"); }}>+ From SRD</button>}
            {built && <button type="button" className="btn small" onClick={() => setPicking("feature")}
              title="Spells a feature gives that the builder doesn't add or offer under Spells you choose (a magic item's, a homebrew feature's): they don't count toward your class's numbers">+ From a feature</button>}
          </>
        }
        row={(sp, set) => {
          // An SRD spell's name and level are the SRD's, and its class the list it came from: to
          // change them, remove it and add it again (so none can be typed past the rules).
          const locked = !!built && !!sp.srd_id;
          const given = built ? grantOf(sp, built) : undefined;
          const cells = [
            <NumInput className="num-input tiny" min={0} max={9} aria-label="Spell level" value={sp.level} onChange={(v) => set({ level: v })}
              disabled={locked} title={locked ? "The SRD's level for this spell" : undefined} />,
            <div className="row gap-sm spell-name">
              <TextInput value={sp.name} onChange={(v) => set({ name: v })} placeholder="Spell name" aria-label="Spell name"
                disabled={locked} title={locked ? "From the SRD: its name, level and list are the SRD's" : undefined} />
              {sp.srd_id && <button type="button" className="btn small" title="Read spell" aria-label="Read spell" onClick={() => showStatblock(sp.srd_id, sp.name)}><Icon name="book" /></button>}
              {given && <span className="tag" title={`${given.always ? "Always prepared" : given.atWill ? "At will" : given.noSlot ? "Cast without a spell slot" : "Castable"}, not counted toward your prepared spells: ${given.sources.join("; ")}`}>
                {given.atWill ? "At will" : given.noSlot ? "No slot" : given.always ? "Always prepared" : given.sources[0].replace(/ \(.*$/, "")}</span>}
            </div>,
            <Checkbox aria-label="Prepared" checked={sp.prepared} onChange={(v) => set({ prepared: v })} {...prepareLimit(sp)}
              {...(given?.always && sp.level > 0 ? { title: `Always prepared (${given.sources.join("; ")}): you can untick it, but the rules have it prepared` } : {})} />,
          ];
          if (classColumn) {
            const current = spellClassOf(sp, built!);
            cells.push(
              <Select aria-label="Spell's class" value={current} disabled={locked && !!current}
                title={locked && current ? "The list it was added from: remove it and add it from another class's list to change" : undefined}
                options={[["", "— choose —"], ...built!.casters.map((c): Option => [c.name, c.name]), [FEATURE, "From a feature"]]}
                onChange={(v) => set({ class: v, prepared: false })} />,
            );
          }
          cells.push(<TextInput value={sp.notes} onChange={(v) => set({ notes: v })} aria-label="Notes" />);
          return cells;
        }}
      />
      {built && sc.spells.some((sp) => sp.srd_id) && (
        <p className="small muted">Spells from the SRD keep the SRD's name and level{classColumn ? ", and the class whose list they came from" : ""}: to change them, remove one and add it again.</p>
      )}
      {picking && (
        picking === "feature" ? (
          <SrdPicker category="spells" onClose={() => setPicking("")} edition="2024"
            note={"Spells from a feature, feat or species, from any list. They're marked as a feature's and don't count toward any class's numbers; write where each comes from in its notes."}
            onPick={(e) => edit((x) => void x.spellcasting.spells.push({ name: e.name, level: e.data.level, prepared: e.data.level > 0, notes: `From a feature. ${e.summary}`, srd_id: e.id, class: built ? FEATURE : "" }))} />
        ) : (
          (() => {
            // One class's list, up to the highest level it can prepare on its own (Multiclassing).
            const caster = built?.casters.find((c) => c.name === listClass) ?? (built?.casters.length === 1 ? built.casters[0] : undefined);
            // Without a casting class, a builder character's spells come from a feat: up to level 1.
            const top = caster ? caster.highest : built ? 1 : 9;
            const ofClass = caster ? `${caster.name} ` : "";
            return (
              <SrdPicker category="spells" className={caster ? caster.lists.join("|") : b?.class ?? ch.classes[0]?.name} onClose={() => setPicking("")}
                title={caster ? `Add a ${caster.name} spell` : undefined} onlyClassFixed={!!caster}
                maxLevel={built ? top : undefined} edition={built ? "2024" : undefined} refuse={built && caster ? refuseSpell(caster.name) : undefined}
                note={built ? (built.spell
                  ? (() => {
                    const mine = perClass.find((c) => c.name === caster?.name);
                    const wider = caster && caster.lists.length > 1 ? ` (from the ${caster.lists.join(", ")} lists: ${caster.listsFrom.join(", ")})` : "";
                    return `Showing ${ofClass}cantrips${top ? ` and ${ofClass}spells up to level ${top}` : ""}${wider}: what ${caster ? `${caster.name} ${caster.level}` : `level ${b?.level}`} can have on its own.`
                      + (mine ? `${mine.maxCantrips ? ` Cantrips ${mine.cantrips} of ${mine.maxCantrips};` : ""} prepare up to ${mine.maxPrepared}.` : "")
                      + ' Spells from a feature: use "+ From a feature".';
                  })()
                  : "Your class doesn't cast spells; this is for spells from a feat such as Magic Initiate (cantrips and level 1).") : undefined}
                onPick={(e) => edit((x) => void x.spellcasting.spells.push({ name: e.name, level: e.data.level, prepared: false, notes: e.summary, srd_id: e.id, class: caster?.name ?? (built ? FEATURE : "") }))} />
            );
          })()
        )
      )}
    </section>
  );
}

export function InventoryPanel({ ch, edit, rules, capacity, onStartingGear }: {
  ch: Character;
  edit: Edit;
  /** With the builder: item weights fill in from the rules data, and the starting gear button shows. */
  rules?: Rules;
  capacity?: number;
  onStartingGear?: () => void;
}) {
  const [picking, setPicking] = useState<"" | "equipment" | "magic-items">("");
  const weight = ch.inventory.reduce((t, i) => t + (Number(i.weight) || 0) * (Number(i.qty) || 0), 0);
  const coins = Object.values(ch.currency).reduce((a, b) => a + (Number(b) || 0), 0) / 50;
  const max = capacity ?? (Number(ch.abilities.str) || 10) * 15;
  const total = Math.round((weight + coins) * 10) / 10;
  const carrying = `Carrying ${total} / ${max} lb.${total > max ? " Over capacity: Speed drops to 5 ft." : ""}`;
  const named = (name: string) => {
    const w = rules ? itemWeight(rules, name) : null;
    return w === null ? { name } : { name, weight: w };
  };
  return (
    <>
      <ListSection
        title="Inventory"
        items={ch.inventory}
        onChange={(v) => edit((x) => void (x.inventory = v))}
        blank={() => ({ name: "", qty: 1, weight: 0, equipped: false, notes: "" })}
        head={["Item", "Qty", "Wt (lb)", "Equipped", "Notes", ""]}
        extra={
          <>
            <span className={`small ${total > max ? "bad-text" : "muted"}`}>{carrying}</span>
            {onStartingGear && <button type="button" className="btn small" onClick={onStartingGear}>Fill starting gear</button>}
            <button type="button" className="btn small" onClick={() => setPicking("equipment")}>+ Equipment</button>
            <button type="button" className="btn small" onClick={() => setPicking("magic-items")}>+ Magic item</button>
          </>
        }
        row={(it, set) => [
          <TextInput list={rules ? "dl-items" : undefined} value={it.name} onChange={(v) => set(named(v))} aria-label="Item" />,
          <NumInput className="num-input tiny" min={0} aria-label="Quantity" value={it.qty} onChange={(v) => set({ qty: v })} />,
          <NumInput className="num-input tiny" min={0} step="0.1" aria-label="Weight" value={it.weight} onChange={(v) => set({ weight: v })} />,
          <Checkbox aria-label="Equipped" checked={it.equipped} onChange={(v) => set({ equipped: v })} />,
          <TextInput value={it.notes} onChange={(v) => set({ notes: v })} aria-label="Notes" />,
        ]}
      />
      {rules && <datalist id="dl-items">{[...rules.items.map((i) => i.name), ...rules.weapons.map((w) => w.name)].map((n) => <option key={n} value={n} />)}</datalist>}
      {picking && (
        <SrdPicker category={picking} onClose={() => setPicking("")} onPick={(e) =>
          edit((x) => void x.inventory.push({ name: e.name, qty: 1, weight: picking === "equipment" ? e.data.weight || 0 : 0, equipped: false, notes: e.summary || "" }))} />
      )}
    </>
  );
}


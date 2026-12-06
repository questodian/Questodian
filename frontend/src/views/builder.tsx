// The character builder's parts of the sheet: every choice is a pick from the rules data, and
// everything else is worked out (lib/builder.ts) with a note on how.

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Checkbox, Field, NumInput, Select, TextInput, type Option } from "../components/ui";
import { Modal, useDialogs, useToast } from "../context/ui";
import {
  METHODS, canStep, changeClass, classSpells, laterClassText, noneOf, overlapNotes, removeClass, hitDieOf, primaryShort, setStyle, spellProblems, standardArrayOK, styleClasses, styleOf, levelUp, needsLineage, ordinal,
  featureOptions, parts, pickBackground, setFeatureOption, resetScores, resetText, skillKey, spellGuide, startingGear, step, subclassesOf, type Build, type BuiltWeapon, type Method, type Rules, type Sheet,
} from "../lib/builder";
import { ABILITIES, ABILITY_NAMES, damageRoll, signed, d20 } from "../lib/util";
import type { Ability, Campaign, Character, Resource } from "../types";
import type { Edit, Roll } from "./sheet-panels";
import { Icon } from "../components/icons";

/** The subclass box: one from the list (its spells are added for you) or any other name. */
const SUBCLASS_HINT = "Pick from the list to have its spells added for you, or type any other subclass (add its spells yourself, or add it on the Rules data page)";

export type EditBuild = (fn: (b: Build) => Build) => void;

// ------------------------------------------------------------------ the rules data, shared

let rulesCache: Promise<Rules> | null = null;
const listeners = new Set<(r: Rules) => void>();

export function loadRules() {
  rulesCache ??= api.rules().catch((e: Error) => {
    rulesCache = null; // try again next time
    throw e;
  });
  return rulesCache;
}

/** After an edit to the rules data: everything showing it updates. */
export function setRules(rules: Rules) {
  rulesCache = Promise.resolve(rules);
  for (const listener of listeners) listener(rules);
}

export function useRules() {
  const [rules, setState] = useState<Rules | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let live = true;
    loadRules().then((r) => live && setState(r), (e: Error) => live && setError(e));
    listeners.add(setState);
    return () => {
      live = false;
      listeners.delete(setState);
    };
  }, []);
  return { rules, error };
}

/** "Farmer", or "Farmer (edited)" / "Gunslinger (yours)" for entries changed on the Rules data page. */
const label = (e: { name: string; source?: string }) =>
  `${e.name}${e.source === "added" ? " (yours)" : e.source === "edited" ? " (edited)" : ""}`;

/** A number with its explanation on hover and tap. */
function How({ how, children }: { how: string; children: ReactNode }) {
  return <span className="how" title={how} tabIndex={0}>{children}</span>;
}

// ------------------------------------------------------------------ who you are

export function BuilderHeader({ ch, b, s, rules, edit, editBuild, campaigns, onLevelUp }: {
  ch: Character;
  b: Build;
  s: Sheet;
  rules: Rules;
  edit: Edit;
  editBuild: EditBuild;
  campaigns: Campaign[];
  onLevelUp: () => void;
}) {
  const p = parts(b, rules);
  const { confirm } = useDialogs();
  const set = <K extends keyof Build>(key: K, value: Build[K]) => editBuild((x) => ({ ...x, [key]: value }));
  const dash: Option = ["", "—"];
  const multi = b.classes.length > 1;
  const remove = async (i: number) => {
    const c = b.classes[i];
    const ok = await confirm(`Remove ${c.name} ${c.level}? Its levels and its Fighting Style come off: level ${b.level} becomes ${b.level - c.level}, and the sheet is worked out again. If you rolled its Hit Points at level up, the difference from the average stays in your maximum.`, { label: "Remove", danger: true });
    if (ok) editBuild((x) => removeClass(x, i));
  };
  return (
    <section className="panel sheet-header">
      <div className="row gap wrap">
        <TextInput className="title-input grow" value={ch.name} onChange={(v) => edit((x) => void (x.name = v))} aria-label="Character name" />
        <label className="check" title={p.species?.heroic_inspiration_on_long_rest ? "Humans regain Heroic Inspiration after every Long Rest (Resourceful)" : "Spend it to reroll one die you just rolled"}>
          <Checkbox checked={ch.inspiration} onChange={(v) => edit((x) => void (x.inspiration = v))} /> Heroic Inspiration
        </label>
      </div>
      <div className="form-grid">
        <Field label="Player"><TextInput value={ch.player} onChange={(v) => edit((x) => void (x.player = v))} /></Field>
        {!multi && (
          <>
            <Field label="Class">
              <Select value={b.class} options={rules.classes.map((c): Option => [c.name, label(c)])} onChange={(v) => editBuild((x) => changeClass(x, 0, { name: v }))} />
            </Field>
            <Field label="Subclass">
              <TextInput value={b.subclass} list={`dl-subclasses-${b.class}`} onChange={(v) => editBuild((x) => changeClass(x, 0, { subclass: v }))}
                placeholder={b.level >= 3 ? "Choose at level 3" : "From level 3"} title={SUBCLASS_HINT} />
            </Field>
          </>
        )}
        <Field label="Level" group>
          <div className="row gap-sm">
            <strong className="big-num">{b.level}</strong>
            <button type="button" className="btn small primary" disabled={b.level >= 20} onClick={onLevelUp}>Level up</button>
          </div>
        </Field>
        {multi && (
          <Field label="Classes" group className="span-all" hint="The first is the class you started with. Level up to add a class or raise one.">
            <div className="stack class-rows">
              {b.classes.map((c, i) => (
                <div key={i} className="class-row">
                  <Select aria-label={`Class ${i + 1}`} value={c.name}
                    options={rules.classes.filter((k) => k.name === c.name || !b.classes.some((x) => x.name === k.name)).map((k): Option => [k.name, label(k)])}
                    onChange={(v) => editBuild((x) => changeClass(x, i, { name: v }))} />
                  <span className="tag" title={`${c.name} level`}>Level {c.level}</span>
                  <TextInput aria-label={`${c.name} subclass`} value={c.subclass} list={`dl-subclasses-${c.name}`} onChange={(v) => editBuild((x) => changeClass(x, i, { subclass: v }))}
                    placeholder={c.level >= 3 ? "Subclass: choose at level 3" : "Subclass from level 3"} title={SUBCLASS_HINT} />
                  {i > 0 ? <button type="button" className="btn small ghost" aria-label={`Remove ${c.name}`} title={`Remove ${c.name}`} onClick={() => void remove(i)}><Icon name="close" /></button> : <span />}
                </div>
              ))}
            </div>
          </Field>
        )}
        {b.classes.map((c) => <datalist key={c.name} id={`dl-subclasses-${c.name}`}>{subclassesOf(rules, c.name).map((x) => <option key={x.name} value={x.name} />)}</datalist>)}
        {p.taken.filter((t) => t.sub?.options.length).map((t) => (
          <Field key={t.pick.name} label={`${t.sub!.option_label} (${t.sub!.name})`} hint="Change it after each Long Rest: its spells change with it">
            <Select value={b.spell_options[t.pick.name] ?? ""} options={[dash, ...t.sub!.options.map((o): Option => [o, o])]}
              onChange={(v) => editBuild((x) => ({ ...x, spell_options: { ...x.spell_options, [t.pick.name]: v } }))} />
          </Field>
        ))}
        {featureOptions(b, p).map((r) => (
          <Field key={`${r.cls}:${r.f.feature}`} label={multi ? `${r.f.feature} (${r.cls})` : r.f.feature} hint={r.chosen?.text ?? r.f.options.map((o) => o.name).join(" or ")}>
            <Select value={r.chosen?.name ?? ""} options={[dash, ...r.f.options.map((o): Option => [o.name, o.name])]}
              onChange={(v) => editBuild((x) => setFeatureOption(x, r.cls, r.f.feature, v))} />
          </Field>
        ))}
        {s.resistanceChoices.map((c) => (
          <Field key={c.feature} label={multi ? `${c.feature} (${c.cls})` : c.feature} hint={`You have Resistance to this damage type: ${c.change}`}>
            <Select value={c.chosen} options={[dash, ...c.types.map((t): Option => [t, t])]}
              onChange={(v) => editBuild((x) => setFeatureOption(x, c.cls, c.feature, v))} />
          </Field>
        ))}
        <Field label="Species">
          <Select value={b.species} options={[dash, ...rules.species.map((x): Option => [x.name, label(x)])]} onChange={(v) => editBuild((x) => ({ ...x, species: v, lineage: "", human_feat: "" }))} />
        </Field>
        <Field label={p.species?.choice_label ?? "Lineage"} hint={needsLineage(p) ? undefined : "No choice for this species"}>
          <Select value={b.lineage} disabled={!needsLineage(p) && !b.lineage} options={[dash, ...(p.species?.choices ?? []).map((c): Option => [c.name, c.name]),
            ...(b.lineage && !p.lineage ? [[b.lineage, `${b.lineage} (not in the rules data)`] as Option] : [])]} onChange={(v) => set("lineage", v)} />
        </Field>
        {!!p.species?.spell_abilities?.length && (
          <Field label={`Ability for ${p.species.name} spells`} hint="Chosen with the lineage">
            <Select value={b.spell_ability} options={[dash, ...p.species.spell_abilities.map((a): Option => [a, ABILITY_NAMES[a]])]}
              onChange={(v) => set("spell_ability", v as Build["spell_ability"])} />
          </Field>
        )}
        <Field label="Background">
          <Select value={b.background} options={[dash, ...rules.backgrounds.map((x): Option => [x.name, label(x)])]} onChange={(v) => set("background", v)} />
        </Field>
        <Field label="Origin feat" hint="From your background">
          <span className="readout">{p.background?.feat ?? "—"}</span>
        </Field>
        <Field label="Extra Origin feat" hint={p.species?.extra_origin_feat ? `${p.species.name}: a second Origin feat` : "Only Humans get a second Origin feat"}>
          <Select value={b.human_feat} disabled={!p.species?.extra_origin_feat}
            options={[dash, ...rules.feats.filter((f) => f.type === "Origin").map((f): Option => [f.name, label(f)])]} onChange={(v) => set("human_feat", v)} />
        </Field>
        {styleClasses(p).length <= 1 ? (
          <Field label={multi && styleClasses(p)[0] ? `Fighting style (${styleClasses(p)[0].pick.name})` : "Fighting style"} hint={styleClasses(p).length ? undefined : "Fighters from level 1, Paladins and Rangers from level 2"}>
            <Select value={styleClasses(p)[0] ? styleOf(b, styleClasses(p)[0].pick.name) : ""} disabled={!styleClasses(p).length}
              options={[dash, ...rules.fighting_styles, ...(styleClasses(p)[0]?.cls?.style_options ?? [])]}
              onChange={(v) => editBuild((x) => setStyle(x, styleClasses(p)[0].pick.name, v))} />
          </Field>
        ) : styleClasses(p).map((t) => {
          // One per class, and never the same one twice: the others' are greyed out here.
          const others = styleClasses(p).filter((o) => o !== t).map((o) => styleOf(b, o.pick.name)).filter(Boolean);
          return (
            <Field key={t.pick.name} label={`Fighting style (${t.pick.name})`} hint={others.length ? `Not ${others.join(" or ")}: taken already` : undefined}>
              <Select value={styleOf(b, t.pick.name)} options={[dash, ...[...rules.fighting_styles, ...(t.cls?.style_options ?? [])].map((f): Option => [f, f, others.includes(f)])]}
                onChange={(v) => editBuild((x) => setStyle(x, t.pick.name, v))} />
            </Field>
          );
        })}
        <Field label="Alignment"><Select value={ch.alignment} options={[dash, ...rules.alignments]} onChange={(v) => edit((x) => void (x.alignment = v))} /></Field>
        <Field label="Size"><span className="readout">{p.species?.size ?? "—"}</span></Field>
        <Field label="Campaign">
          <Select value={ch.campaign_id} options={[["", "— none —"], ...campaigns.map((c): Option => [c.id, c.name])]} onChange={(v) => edit((x) => void (x.campaign_id = v))} />
        </Field>
        <Field label="Experience"><NumInput min={0} value={ch.xp} onChange={(v) => edit((x) => void (x.xp = v))} /></Field>
      </div>
      <div className="row gap wrap level-line">
        <strong>Level {b.level}</strong>
        {multi && <span className="muted">{b.classes.map((c) => `${c.name} ${c.level}`).join(" / ")}</span>}
        <span className="tag">Proficiency {signed(s.pb)}</span>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ ability scores

export function BuilderAbilities({ ch, b, s, rules, editBuild, roll }: { ch: Character; b: Build; s: Sheet; rules: Rules; editBuild: EditBuild; roll: Roll }) {
  // With the sheet's bonus to every save (Aura of Protection's, and anything the player added).
  const bonus = Number(ch.save_bonus) || 0;
  const save = (a: Ability) => s.mods[a] + (s.saves.includes(a) ? s.pb : 0) + bonus;
  const { confirm } = useDialogs();
  const bg = parts(b, rules).background;
  const methodNote = {
    point_buy: `Point Buy: ${rules.point_buy.budget} points. Costs: ${Object.entries(rules.point_buy.costs).map(([k, v]) => `${k} = ${v}`).join(", ")}.`,
    standard_array: `Standard Array: use ${rules.standard_array.join(", ")} once each. − / + swap with the next score in the array.`,
    rolled: `Rolled: 4d6, drop the lowest, six times. Scores ${rules.rolled.min} to ${rules.rolled.max}.`,
  }[b.method];
  const left = b.method === "point_buy" ? s.checks.points === "—" ? `use ${rules.point_buy.min}–${rules.point_buy.max}` : `${rules.point_buy.budget - Number(s.checks.points.split(" ")[0])} of ${rules.point_buy.budget}` : "";
  const reset = async () => {
    const what = b.method === "point_buy" ? `All scores go to ${rules.point_buy.min} and you get ${rules.point_buy.budget} points to spend.`
      : b.method === "standard_array" ? "The array is dealt out the way the SRD suggests for your class; use − / + to swap."
      : "All scores go to 10; step them to your rolls, or roll them here.";
    if (await confirm(`Reset the six base scores? ${what}`, { label: "Reset", danger: false })) editBuild((x) => resetScores(x, rules));
  };
  const rollScores = async () => {
    const { results } = await api.stats();
    const text = results.map((r) => r.total).join(", ");
    if (await confirm(`Rolled ${text} (4d6, drop the lowest). Use them in order, Strength to Charisma? You can step them afterwards.`, { label: "Use them", danger: false }))
      editBuild((x) => ({ ...x, base: Object.fromEntries(ABILITIES.map((a, i) => [a, results[i].total])) as Record<Ability, number> }));
  };
  const radio = (a: Ability, amount: 1 | 2) => {
    const on = (b.background_bonus[a] ?? 0) === amount;
    const allowed = !!bg?.abilities.includes(a);
    return (
      <button type="button" role="radio" aria-checked={on} disabled={!allowed} className={`radio-pick ${on ? "on" : ""}`}
        title={allowed ? `${on ? "Clear" : "Give"} +${amount} ${ABILITY_NAMES[a]}` : bg ? `${bg.name} raises ${bg.abilities.map((x) => ABILITY_NAMES[x]).join(", ")}` : "Pick a background first"}
        onClick={() => editBuild((x) => pickBackground(x, rules, a, amount))}>
        <Icon name={on ? "prof-full" : "prof-none"} /> +{amount}
      </button>
    );
  };
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Ability scores</h2>
        <div className="row gap wrap">
          <Select aria-label="Ability method" value={b.method} options={METHODS} onChange={(v) => editBuild((x) => {
            const next = { ...x, method: v as Method };
            // The standard array's − / + only work on the array: deal it out if the scores aren't one.
            return next.method === "standard_array" && !standardArrayOK(next, rules) ? resetScores(next, rules) : next;
          })} />
          {b.method === "rolled" && <button type="button" className="btn small" onClick={rollScores}><Icon name="d20" /> Roll</button>}
          <button type="button" className="btn small" onClick={reset}>Reset scores</button>
        </div>
      </div>
      <div className="table-wrap">
        {/* On a phone each ability's row stacks, its cells labelled from the head (.table.stack-rows). */}
        <table className="table compact ability-table stack-rows">
          <thead>
            <tr><th>Ability</th><th>Base</th><th title="+2 and +1 on two of your background's abilities, or +1 on all three">Background</th><th title="Ability Score Improvements and other feats">Other +</th><th>Score</th><th>Mod</th><th>Save</th></tr>
          </thead>
          <tbody>
            {ABILITIES.map((a) => (
              <tr key={a} title={`${s.scoreHow[a]}\n${rules.ability_uses[a]}`}>
                <th scope="row">{ABILITY_NAMES[a]}{s.spell?.ability === a && <span className="tag">Spellcasting</span>}</th>
                <td data-label="Base">
                  <div className="stepper">
                    <button type="button" className="btn small" aria-label={`Lower ${ABILITY_NAMES[a]}`} disabled={!canStep(b, rules, a, -1)} onClick={() => editBuild((x) => step(x, rules, a, -1))}>−</button>
                    <strong>{b.base[a]}</strong>
                    <button type="button" className="btn small" aria-label={`Raise ${ABILITY_NAMES[a]}`} disabled={!canStep(b, rules, a, 1)} onClick={() => editBuild((x) => step(x, rules, a, 1))}>+</button>
                  </div>
                </td>
                <td data-label="Background"><div className="row gap-sm nowrap" role="radiogroup" aria-label={`${ABILITY_NAMES[a]} background bonus`}>{radio(a, 2)}{radio(a, 1)}</div></td>
                <td data-label="Other +"><NumInput className="num-input tiny" min={0} max={10} aria-label={`${ABILITY_NAMES[a]} other bonus`} value={b.other_bonus[a] ?? 0}
                  onChange={(v) => editBuild((x) => ({ ...x, other_bonus: { ...x.other_bonus, [a]: Math.max(0, v) } }))} /></td>
                <td data-label="Score"><strong className="score">{s.scores[a]}</strong></td>
                <td data-label="Mod"><button type="button" className="link mod" title={`Roll ${ABILITY_NAMES[a]} check`} onClick={() => roll(d20(s.mods[a]), `${ABILITY_NAMES[a]} check`)}>{signed(s.mods[a])}</button></td>
                <td data-label="Save">
                  <button type="button" className="link" title={`${s.saves.includes(a) ? `Proficient: ${s.savesHow}` : "Not proficient"}${bonus ? `. Includes ${signed(bonus)} to every save${s.aura.value ? ` (Aura of Protection +${s.aura.value})` : ""}` : ""}`} onClick={() => roll(d20(save(a)), `${ABILITY_NAMES[a]} save`)}>
                    {s.saves.includes(a) && <><Icon name="check" label="Proficient" />{" "}</>}{signed(save(a))}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row gap wrap">
        {b.method === "point_buy" && <span className={`tag big ${s.checks.abilities === "OK" ? "" : "bad"}`}>Points left {left}</span>}
        <Check label="Ability scores" result={s.checks.abilities} />
        <Check label="Background +" result={s.checks.background} />
      </div>
      {s.aura.value > 0 && <p className="small">{s.aura.how}</p>}
      <p className="muted small">{methodNote} {bg ? `${bg.name}: +2 to one and +1 to another of ${bg.abilities.map((x) => ABILITY_NAMES[x]).join(", ")}, or +1 to all three. Nothing above ${rules.score_cap}.` : "Pick a background: it decides which abilities get +2 and +1."}</p>
    </section>
  );
}

function Check({ label: name, result }: { label: string; result: string }) {
  const ok = result === "OK";
  return <span className={`check-result ${ok ? "ok" : "bad"}`}><Icon name={ok ? "check" : "close"} /> {name}{ok ? "" : `: ${result}`}</span>;
}

// ------------------------------------------------------------------ skills

export function BuilderSkills({ b, s, rules, editBuild, roll }: { b: Build; s: Sheet; rules: Rules; editBuild: EditBuild; roll: Roll }) {
  const cls = parts(b, rules).cls;
  const options = cls?.skill_options === "any" ? null : new Set((cls?.skill_options ?? []).map(skillKey));
  const toggle = (key: string, list: "skill_picks" | "expertise", on: boolean) =>
    editBuild((x) => {
      const next = on ? [...new Set([...x[list], key])] : x[list].filter((k) => k !== key);
      // Dropping a skill drops its Expertise too.
      return list === "skill_picks" && !on ? { ...x, skill_picks: next, expertise: x.expertise.filter((k) => k !== key) } : { ...x, [list]: next };
    });
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Skills</h2>
        <div className="stack">
          <span className={`check-result ${s.skillPicks.ok ? "ok" : "bad"}`}><Icon name={s.skillPicks.ok ? "check" : "close"} /> {s.skillPicks.text}</span>
          {s.expertise.text && <span className={`check-result ${s.expertise.ok ? "ok" : "bad"}`}><Icon name={s.expertise.ok ? "check" : "close"} /> {s.expertise.text}</span>}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table compact">
          <thead><tr><th>Skill</th><th title="Your class can pick it">Class</th><th>Given by</th><th>Pick</th><th title="Only when a feature (e.g. Bard, Rogue) grants it">Expertise</th><th>Bonus</th></tr></thead>
          <tbody>
            {Object.entries(rules.skills).map(([name, ab]) => {
              const key = skillKey(name);
              const sk = s.skills[key];
              const fromBg = sk.from === "Background";
              const proficient = sk.prof === "proficient" || sk.prof === "expertise";
              return (
                <tr key={key} className={`prof-${sk.prof}`}>
                  <td>{name} <span className="muted small">({ab.toUpperCase()})</span></td>
                  <td>{(!options || options.has(key)) && <Icon name="check" label="Allowed" />}</td>
                  <td className="small">{fromBg ? "Background" : ""}</td>
                  <td><Checkbox aria-label={`Pick ${name}`} disabled={fromBg} checked={fromBg || b.skill_picks.includes(key)} onChange={(v) => toggle(key, "skill_picks", v)} /></td>
                  <td>
                    {/* Only as many as the class gives at this level, and only on skills it allows. */}
                    <Checkbox aria-label={`${name} expertise`} checked={b.expertise.includes(key)} onChange={(v) => toggle(key, "expertise", v)}
                      disabled={!b.expertise.includes(key) && (!proficient || s.expertise.used >= s.expertise.allowed || (!!s.expertise.options && !s.expertise.options.includes(key)))} />
                  </td>
                  <td><button type="button" className="link" onClick={() => roll(d20(sk.bonus), name)}>{signed(sk.bonus)}</button>{sk.prof === "half" && <span className="muted small" title="Jack of All Trades: half Proficiency Bonus"> ½</span>}
                    {sk.extra && <span className="muted small" title={`Checks only: ${sk.extra}`}> {sk.extra}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Bonus = ability modifier + Proficiency Bonus if proficient (twice it with Expertise).{s.jack ? " Jack of All Trades: half your Proficiency Bonus on skills you aren't proficient in." : ""}{" "}
        Passive Perception <How how={s.passivePerception.how}>{s.passivePerception.value}</How>.
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ in a fight

/** The numbers worked out for a fight. `initiative` is the rolled bonus (after exhaustion). */
export function BuilderTiles({ s, initiative, roll }: { s: Sheet; initiative: number; roll: Roll }) {
  const tile = (name: string, value: ReactNode, how: string, onClick?: () => void) => (
    <div className="stat-box" title={how}>
      <span>{name}</span>
      {onClick ? <button type="button" className="big-num link" onClick={onClick}>{value}</button> : <strong className="big-num">{value}</strong>}
    </div>
  );
  return (
    <div className="stat-boxes">
      {tile("Armor Class", s.ac.value, s.ac.how)}
      {tile("Initiative", signed(s.initiative.value), s.initiative.how, () => roll(d20(initiative), "Initiative"))}
      {tile("Speed", `${s.speed.value} ft`, s.speed.how)}
      {tile("HP max", s.hp.value, s.hp.how)}
      {tile("Darkvision", s.darkvision.value ? `${s.darkvision.value} ft` : "None", s.darkvision.how)}
      {s.senses.value && tile("Senses", s.senses.value, s.senses.how)}
      {s.otherSpeeds.value && tile("Climb / Swim", s.otherSpeeds.value, s.otherSpeeds.how)}
      {s.resistances.value.length > 0 && tile("Resistances", s.resistances.value.map((r) => r.type).join(", "), s.resistances.how)}
      {s.immunities.value.length > 0 && tile("Immune to", s.immunities.value.map((r) => r.type).join(", "), s.immunities.how)}
      {tile("Passive Perception", s.passivePerception.value, s.passivePerception.how)}
      {tile("Attacks / action", s.attacksPerAction.value, s.attacksPerAction.how)}
      {tile("Weapon masteries", s.masteries.value, s.masteries.how)}
    </div>
  );
}

// ------------------------------------------------------------------ weapons and armor

export function BuilderWeapons({ b, s, rules, editBuild, roll }: { b: Build; s: Sheet; rules: Rules; editBuild: EditBuild; roll: Roll }) {
  const toast = useToast();
  const p = parts(b, rules);
  const rollDamage = (w: BuiltWeapon, crit: boolean) => {
    const expr = damageRoll(w.damage, crit);
    if (!expr) return toast("No dice in this damage", "error");
    roll(expr, `${w.name} damage${crit ? " (crit)" : ""}`);
  };
  const row = (w: BuiltWeapon, i: number | null) => (
    <tr key={`${w.name}-${i}`}>
      <td>{w.name}{w.mastery && <div className="muted small">Mastery: {w.mastery}</div>}</td>
      <td title={w.how}><button type="button" className="btn small" onClick={() => roll(d20(w.attack), `${w.name} to hit`)}>{signed(w.attack)}</button></td>
      <td title={w.damageHow}>
        <div className="row gap-sm nowrap">
          <span>{w.damage}</span>
          <button type="button" className="btn small" title="Roll damage" onClick={() => rollDamage(w, false)}><Icon name="d20" /></button>
          <button type="button" className="btn small" title="Roll critical damage" onClick={() => rollDamage(w, true)}>Crit</button>
        </div>
      </td>
      <td className={`small ${w.proficient ? "" : "bad-text"}`}>{w.notes}</td>
      <td>{i !== null && <button type="button" className="icon-btn" aria-label={`Remove ${w.name}`} onClick={() => editBuild((x) => ({ ...x, weapons: x.weapons.filter((_, j) => j !== i) }))}><Icon name="close" /></button>}</td>
    </tr>
  );
  // Everything the character is trained with: later classes' and a role's (Protector) too.
  const training = p.cls ? `Training: ${s.proficiencies.armor || "none"}. Weapons: ${s.proficiencies.weapons}.` : "";
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Weapons and armor</h2>
        <Select aria-label="Add a weapon" className="small-select" value=""
          options={[["", "+ weapon"], ...rules.weapons.map((w): Option => [w.name, `${w.name} (${w.category} ${w.kind.toLowerCase()})`])]}
          onChange={(v) => v && editBuild((x) => ({ ...x, weapons: [...x.weapons, v] }))} />
      </div>
      <div className="row gap wrap">
        <Field label="Armor">
          <Select value={b.armor} options={rules.armor.filter((a) => a.category !== "Shield").map((a): Option => [a.name, a.category === "None" ? a.name : `${a.name} (${a.category}, AC ${a.base_ac})`])}
            onChange={(v) => editBuild((x) => ({ ...x, armor: v }))} />
        </Field>
        <label className="check"><Checkbox checked={b.shield} onChange={(v) => editBuild((x) => ({ ...x, shield: v }))} /> Shield (+2 AC)</label>
      </div>
      <p className="muted small">{training}</p>
      <div className="table-wrap">
        <table className="table compact">
          <thead><tr><th>Weapon</th><th>Attack</th><th>Damage</th><th>Range · properties</th><th></th></tr></thead>
          <tbody>
            {s.weapons.map((w, i) => row(w, i))}
            {row(s.unarmed, null)}
          </tbody>
        </table>
      </div>
      <p className="muted small">Hover an attack or damage to see how it's worked out.</p>
    </section>
  );
}

// ------------------------------------------------------------------ resources

export function BuilderResources({ ch, s, edit }: { ch: Character; s: Sheet; edit: Edit }) {
  if (!s.resources.length) return null;
  const setCurrent = (name: string, current: number) =>
    edit((x) => {
      const r = x.resources.find((y) => y.name === name);
      if (r) r.current = Math.max(0, Math.min(r.max, current));
    });
  return (
    <section className="panel">
      <h2>Class resources</h2>
      <div className="table-wrap">
        <table className="table compact">
          <thead><tr><th>Resource</th><th>Left</th><th>Max</th><th>Recharges</th></tr></thead>
          <tbody>
            {s.resources.map((r) => {
              const current = ch.resources.find((x: Resource) => x.name === r.name)?.current ?? r.max;
              return (
                <tr key={r.name} title={r.how}>
                  <td>{r.name}</td>
                  <td>
                    {r.max <= 10 ? (
                      <div className="pips">
                        {Array.from({ length: r.max }, (_, i) => (
                          <button type="button" key={i} className={`pip ${i < current ? "" : "used"}`} aria-label={`${r.name} ${i + 1}${i < current ? "" : " (used)"}`}
                            onClick={() => setCurrent(r.name, i < current ? i : i + 1)} />
                        ))}
                      </div>
                    ) : <NumInput className="num-input tiny" min={0} max={r.max} aria-label={`${r.name} left`} value={current} onChange={(v) => setCurrent(r.name, v)} />}
                  </td>
                  <td>{r.max}</td>
                  <td className="small">{resetText(r.reset)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ warnings and explanations

export function BuilderWarnings({ s, ch }: { s: Sheet; ch: Character }) {
  // Features the player added that overlap the build's (Thirsting Blade beside Extra Attack).
  const notes = overlapNotes(ch.features, s);
  if (!s.warnings.length && !notes.length) return <p className="check-result ok panel"><Icon name="check" /> Nothing to fix: every choice is made and adds up.</p>;
  return (
    <section className="panel warnings">
      <h2>Warnings and notes</h2>
      <ul>{[...s.warnings, ...notes].map((w) => <li key={w}>{w}</li>)}</ul>
    </section>
  );
}

export function BuilderHow({ b, s, rules }: { b: Build; s: Sheet; rules: Rules }) {
  const p = parts(b, rules);
  const feat = (name: string) => rules.feats.find((f) => f.name === name)?.text ?? "";
  const lines: [string, string][] = [
    ["Armor Class", s.ac.how],
    ["Initiative", s.initiative.how],
    ["Hit Points", s.hp.how],
    ["Hit Point Dice", `${s.hitDice.length > 1 ? `${s.hitDice.map((d) => `${d.count}d${d.die}`).join(" + ")}: one die per level of each class, kept apart by size` : `One d${s.hitDie} per level`}. Short Rest: roll each one you spend + Con ${signed(s.mods.con)} (at least 1 HP each). Long Rest: all back.`],
    ["Speed", s.speed.how],
    ["Proficiency Bonus", `${signed(s.pb)} at level ${b.level} (+2 at levels 1–4, +3 at 5–8, +4 at 9–12, +5 at 13–16, +6 at 17–20). Added to anything you're proficient in.`],
    ["Passive Perception", s.passivePerception.how],
    ["Darkvision", s.darkvision.how],
    ["Saving throws", `Proficient: ${s.savesHow || "none"}.${s.aura.how ? ` ${s.aura.how}` : ""}`],
    ["Resistances", s.resistances.how],
    ...(s.senses.how ? [["Senses", s.senses.how] as [string, string]] : []),
    ["Other speeds", s.otherSpeeds.how],
    ["Spellcasting", s.spell ? [s.spell.how, s.slotHow].filter(Boolean).join(" ")
      : `${noneOf(b, "cast")} spells (their spellcasting subclasses aren't in the SRD).`],
    ["Attacks", s.attacksPerAction.how],
    ["Weapon Mastery", s.masteries.how],
    ["Carrying", s.carry.how],
    ["Origin feat", p.background ? `${p.background.feat} (from ${p.background.name}): ${feat(p.background.feat)}` : "Pick a background: it gives you an Origin feat."],
  ];
  for (const t of p.taken.filter((x) => !x.first && x.cls?.multiclass)) {
    lines.push([`Multiclassing: ${t.pick.name}`, laterClassText(t.cls!)]);
  }
  if (p.species?.extra_origin_feat) lines.push([`${p.species.name}'s feat`, b.human_feat ? `${b.human_feat}: ${feat(b.human_feat)}` : "Pick a second Origin feat."]);
  if (p.species) lines.push([p.species.choice_label ?? "Species traits", `${p.species.traits}${p.lineage ? ` · ${p.lineage.name}: ${p.lineage.text}` : ""}`]);
  for (const a of ABILITIES) lines.push([ABILITY_NAMES[a], `${s.scoreHow[a]} Used for: ${rules.ability_uses[a]}`]);
  for (const w of [...s.weapons, s.unarmed]) lines.push([w.name, `${w.how} ${w.damageHow}`]);
  for (const r of s.resources) lines.push([r.name, `${r.how}. ${resetText(r.reset)}.`]);
  return (
    <details className="panel how-panel">
      <summary><h2>How it's worked out</h2></summary>
      <dl>
        {lines.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </details>
  );
}

// ------------------------------------------------------------------ spells

export function BuilderSpellNotes({ b, s, ch }: { b: Build; s: Sheet; ch: Character }) {
  const spells = ch.spellcasting.spells;
  // Each class on its own: its cantrips, its prepared spells, its highest level. No sharing.
  const perClass = classSpells(spells, s);
  const problems = spellProblems(spells, s);
  return (
    <div className="spell-notes">
      {perClass.map((c) => {
        const over = c.cantrips > c.maxCantrips || c.prepared > c.maxPrepared;
        const full = c.cantrips === c.maxCantrips && c.prepared === c.maxPrepared;
        return (
          <p key={c.name} className={`check-result ${over ? "bad" : "ok"}`}>
            {[perClass.length > 1 ? `${c.name}:` : "", c.maxCantrips ? `cantrips ${c.cantrips} of ${c.maxCantrips} ·` : "",
              `prepared ${c.prepared} of ${c.maxPrepared} · up to level ${c.highest} · ${over ? "too many" : full ? "all chosen" : "room for more"}`]
              .filter(Boolean).join(" ").replace(/^\w/, (x) => x.toUpperCase())}
          </p>
        );
      })}
      {s.pact.slots > 0 && <p className="muted small">{s.pact.slots} Pact Magic slot{s.pact.slots > 1 ? "s" : ""}, {ordinal(s.pact.level)} level</p>}
      {problems.map((x) => <p key={x} className="check-result bad">{x}</p>)}
      <ul className="small muted">{spellGuide(b, s).map((line) => <li key={line}>{line}</li>)}</ul>
      {s.featureCasting.filter((f) => f.ability).map((f) => (
        <p key={f.source} className="small muted">Spells from {f.source} use {ABILITY_NAMES[f.ability!]}: save DC {f.dc}, attack {signed(f.attack)}.</p>
      ))}
      <p className="small muted">Spells your class, subclass, species and lineage give are added for you, and so are the ones you pick under Spells you choose (Magic Initiate, Mystic Arcanum, Spell Mastery): none count toward a class. For any other feature's spells, use "+ From a feature".</p>
    </div>
  );
}

// ------------------------------------------------------------------ level up

export function LevelUpDialog({ b, s, rules, onClose, onDone }: { b: Build; s: Sheet; rules: Rules; onClose: () => void; onDone: (next: Build) => void }) {
  const [choice, setChoice] = useState<"average" | "roll">("average");
  const [rolled, setRolled] = useState<number | null>(null);
  const [result, setResult] = useState<ReturnType<typeof levelUp>>(null);
  // Which class gains the level. Like BG3's level-up screen: it opens on the class you're
  // levelling, and a separate "Add a class" button switches to picking a new one (Multiclassing).
  const others = rules.classes.filter((c) => !b.classes.some((x) => x.name === c.name));
  const [target, setTarget] = useState(b.classes.at(-1)?.name ?? b.class);
  const [adding, setAdding] = useState(false);
  const [newClass, setNewClass] = useState("");
  const className = adding ? newClass : target;
  const die = hitDieOf(rules, className);
  const avg = die / 2 + 1;
  const con = s.mods.con;
  // Multiclassing needs 13 in the primary ability of the new class and every current one: warned, not enforced.
  const shortFor = (name: string) => [...b.classes.map((c) => c.name), name].map((n) => rules.classes.find((c) => c.name === n)).filter((c) => !!c)
    .map((c) => [c!.name, primaryShort(c!, s.scores)]).filter(([, need]) => need);
  const short = adding && newClass ? shortFor(newClass) : [];
  // On a small screen, picking a class brings what it means (the warning, the HP) into view.
  const picked = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (newClass) picked.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [newClass]);
  const pickRoll = (next: typeof choice) => {
    setChoice(next);
    setRolled(null);
  };
  if (result) {
    return (
      <Modal title={`Welcome to level ${result.entry.level}!`} onClose={onClose} actions={[{ label: "Done", primary: true }]}>
        {result.entry.class && b.classes.length + (adding ? 1 : 0) > 1 && <p>{result.entry.class}</p>}
        <h3>What you gained</h3>
        <ul>{result.entry.gained.map((g) => <li key={g}>{g}</li>)}</ul>
        <h3>What to do</h3>
        <ul>{result.entry.todo.map((t) => <li key={t}>{t}</li>)}</ul>
        <p className="muted small">This is kept in the level log at the bottom of the sheet.</p>
      </Modal>
    );
  }
  const go = () => {
    if (!className || (choice === "roll" && rolled === null)) return false;
    const r = levelUp(b, rules, choice === "roll" ? rolled : null, className);
    if (!r) return false;
    onDone(r.build);
    setResult(r);
    return false;
  };
  return (
    <Modal title={`Level up to level ${b.level + 1}?`} onClose={onClose} actions={[{ label: "Cancel" }, { label: "Level up", primary: true, onClick: go, disabled: !className }]}>
      {!adding ? (
        <>
          <div className="row gap wrap level-up-class">
            {b.classes.length > 1 ? (
              <div className="row gap-sm wrap" role="group" aria-label="Class to level up">
                {b.classes.map((c) => (
                  <button type="button" key={c.name} aria-pressed={target === c.name} className={`btn small ${target === c.name ? "primary" : ""}`}
                    onClick={() => { setTarget(c.name); setRolled(null); }}>{c.name} {c.level} → {c.level + 1}</button>
                ))}
              </div>
            ) : <strong>{target} {b.classes[0]?.level} → {(b.classes[0]?.level ?? 0) + 1}</strong>}
            {others.length > 0 && (
              <button type="button" className="btn small ghost push-right" onClick={() => { setAdding(true); setNewClass(""); setRolled(null); }}>
                + Add a class
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="row gap wrap">
            <strong>Add a class</strong>
            <button type="button" className="btn small ghost push-right" onClick={() => { setAdding(false); setRolled(null); }}>Back</button>
          </div>
          <div className="class-picks" role="group" aria-label="New class">
            {others.map((c) => {
              // "Needs Strength 13"; a class you have is named when it's the one short.
              const need = shortFor(c.name).map(([n, x]) => (n === c.name ? x : `${x} (for ${n})`)).join("; ");
              return (
                <button type="button" key={c.name} aria-pressed={newClass === c.name} className={`class-pick ${newClass === c.name ? "on" : ""}`}
                  onClick={() => { setNewClass(c.name); setRolled(null); }}>
                  <strong>{label(c)}</strong>
                  <span className="small muted">d{c.hit_die}{Array.isArray(c.primary_abilities) && c.primary_abilities.length ? ` · ${c.primary_abilities.map((a) => ABILITY_NAMES[a] ?? a).join(c.primary_any ? " or " : " and ")}` : ""}</span>
                  {need && <span className="small bad">Needs {need}</span>}
                </button>
              );
            })}
          </div>
          {!newClass && <p className="small muted">Pick a class to add, then Level up.</p>}
          <div ref={picked}>
            {newClass && (() => {
              const cls = rules.classes.find((c) => c.name === newClass);
              return cls?.multiclass ? <p className="small">{laterClassText(cls)}</p> : null;
            })()}
          {short.length > 0 && (
            <p className="check-result bad small">
              Multiclassing needs 13 in each class's primary ability: {short.map(([n, need]) => `${n} needs ${need}`).join("; ")}. You can still go ahead if your DM allows it.
            </p>
          )}
          </div>
        </>
      )}
      {className && (
        <>
      <h3>Hit points</h3>
      <p>Your Hit Point maximum goes up by the {className || "class"}'s Hit Die (d{die}) + your Constitution modifier ({signed(con)}). Take the fixed average or roll.</p>
      <div className="stack">
        <label className="check"><input type="radio" name="hp" checked={choice === "average"} onChange={() => pickRoll("average")} /> Take the fixed value: {avg} {signed(con)} = {avg + con} HP</label>
        <label className="check"><input type="radio" name="hp" checked={choice === "roll"} onChange={() => pickRoll("roll")} /> Roll a d{die} (at least 1 HP)</label>
        {choice === "roll" && (
          <div className="row gap">
            <button type="button" className="btn small" onClick={async () => setRolled((await api.roll(`d${die}`)).total)}><Icon name="d20" /> Roll d{die}</button>
            <label className="row gap-sm">or type it <NumInput className="num-input tiny" min={1} max={die} value={rolled ?? 0} onChange={(v) => setRolled(v >= 1 && v <= die ? v : null)} /></label>
            {rolled !== null && <strong>{rolled} {signed(con)} = {Math.max(1, rolled + con)} HP</strong>}
          </div>
        )}
      </div>
        </>
      )}
      {!adding && b.classes.length > 1 && <p className="muted small">Character level {b.level} → {b.level + 1}.</p>}
    </Modal>
  );
}

export function LevelLog({ b }: { b: Build }) {
  if (!b.level_log.length) return null;
  return (
    <section className="panel">
      <h2>Level log</h2>
      <div className="table-wrap">
        <table className="table compact">
          <thead><tr><th>Date</th><th>Level</th><th>HP gained</th><th>What you gained</th><th>What to do</th></tr></thead>
          <tbody>
            {[...b.level_log].reverse().map((e, i) => (
              <tr key={i}><td className="nowrap">{e.date}</td><td>{e.level}{e.class ? <span className="muted small"> ({e.class})</span> : null}</td><td>+{e.hp}</td><td className="small">{e.gained.join("; ")}</td><td className="small">{e.todo.join(" ")}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ starting gear

export function StartingGearDialog({ b, rules, onClose, onFill }: {
  b: Build;
  rules: Rules;
  onClose: () => void;
  onFill: (fill: ReturnType<typeof startingGear>) => void;
}) {
  const { confirm } = useDialogs();
  const p = parts(b, rules);
  const classOptions = Object.keys(p.cls?.starting_gear ?? {});
  const bgOptions = Object.keys(p.background?.starting_gear ?? {});
  const [co, setCo] = useState(classOptions[0] ?? "");
  const [bo, setBo] = useState(bgOptions[0] ?? "");
  const describe = (lines: { item: string; qty: number }[] = []) => lines.map((l) => (l.item === "GP" || l.item === "SP" ? `${l.qty} ${l.item}` : l.qty > 1 ? `${l.qty} × ${l.item}` : l.item)).join(", ");
  if (!p.cls || !p.background) {
    return <Modal title="Starting equipment" onClose={onClose} actions={[{ label: "OK" }]}><p>Pick a class and a background first.</p></Modal>;
  }
  const fill = async () => {
    if (!(await confirm(`This replaces your armor, shield, weapons, inventory and coins with ${p.cls!.name} option ${co} and ${p.background!.name} option ${bo}.`, { label: "Fill", danger: false }))) return false;
    onFill(startingGear(b, rules, co, bo));
  };
  return (
    <Modal title="Starting equipment" onClose={onClose} actions={[{ label: "Cancel" }, { label: "Fill", primary: true, onClick: fill }]}>
      <h3>From your class ({p.cls.name})</h3>
      {classOptions.map((o) => (
        <label key={o} className="check gear-option"><input type="radio" name="class-gear" checked={co === o} onChange={() => setCo(o)} /> <strong>{o}</strong> {describe(p.cls!.starting_gear[o])}</label>
      ))}
      <h3>From your background ({p.background.name})</h3>
      {bgOptions.map((o) => (
        <label key={o} className="check gear-option"><input type="radio" name="bg-gear" checked={bo === o} onChange={() => setBo(o)} /> <strong>{o}</strong> {describe(p.background!.starting_gear[o])}</label>
      ))}
      <p className="muted small">Items marked "your choice" or "same kind": rename them to the exact one you picked.</p>
    </Modal>
  );
}

// ------------------------------------------------------------------ switching on and off

export function BuilderBanner({ onStart, again }: { onStart: () => void; again: boolean }) {
  return (
    <section className="panel builder-banner">
      <div className="row gap wrap">
        <div className="grow">
          <strong>{again ? "This sheet is edited by hand." : "Use the character builder?"}</strong>
          <p className="muted small">{again
            ? "Switch back to the builder to have your scores, skills, AC, HP, attacks and resources worked out from your choices again."
            : "Pick a class, species and background, set your scores with point buy, the standard array or rolls, and the sheet works out the rest (2024 rules)."}</p>
        </div>
        <button type="button" className="btn primary" onClick={onStart}>{again ? "Back to the builder" : "Use the builder"}</button>
      </div>
    </section>
  );
}

export function RulesDataLink() {
  return <Link to="/rules-data" className="btn small">Rules data</Link>;
}

/** If the rules data has been edited into a shape the builder can't read, say so instead of a blank page. */
export class BuilderGuard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="panel warnings">
        <h2>The builder can't work this sheet out</h2>
        <p>Something in the rules data doesn't have the shape it expects ({this.state.error.message}). It's most likely an edit: open <Link to="/rules-data">Rules data</Link> and reset the entries or settings marked "edited", then come back.</p>
      </section>
    );
  }
}

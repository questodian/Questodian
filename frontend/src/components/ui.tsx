// Form controls and small building blocks shared by the views.

import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { markdown } from "../lib/markdown";
import { hpLevel, titleCase } from "../lib/util";
import { useApp } from "../context/app";
import { Icon } from "./icons";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">;

/**
 * A labelled form field. Use `group` when the content is a readout with a
 * button or several controls: a <label> would lend its text to the first
 * control inside it (a button called "Level" instead of "Level up").
 */
export function Field({ label, hint, className = "", group = false, children }: {
  label: ReactNode;
  hint?: string;
  className?: string;
  group?: boolean;
  children: ReactNode;
}) {
  const Tag = group ? "div" : "label";
  // A group names itself after its label for screen readers, as a <label> does its control.
  const groupProps = group ? { role: "group", "aria-label": typeof label === "string" ? label : undefined } : {};
  return (
    <Tag className={`field ${className}`} {...groupProps}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </Tag>
  );
}

export function TextInput({ value, onChange, ...rest }: InputProps & { value: string; onChange: (v: string) => void }) {
  return <input type="text" {...rest} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
}

/**
 * Number box that keeps its own text so it can be cleared while typing.
 * With `commit`, it only reports on blur / Enter (for inputs whose change
 * triggers a server round trip).
 */
export function NumInput({ value, onChange, commit = false, className = "num-input", ...rest }: InputProps & {
  value: number;
  onChange: (v: number) => void;
  commit?: boolean;
}) {
  const [text, setText] = useState(String(value ?? 0));
  useEffect(() => {
    setText((t) => (Number(t) === value && t !== "" ? t : String(value ?? 0)));
  }, [value]);
  const report = (t: string) => {
    const n = t === "" ? 0 : Number(t);
    if (!Number.isNaN(n) && n !== value) onChange(n);
  };
  return (
    <input
      type="number"
      className={className}
      {...rest}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        if (!commit) report(e.target.value);
      }}
      onBlur={() => {
        if (!commit) return;
        report(text);
        // Show the stored value again; if the change goes through, it arrives as the new value.
        setText(String(value ?? 0));
      }}
      onKeyDown={(e) => {
        if (!commit || e.key !== "Enter") return;
        // Enter saves like leaving the box; it mustn't also press a button a confirmation opens.
        e.preventDefault();
        e.currentTarget.blur();
      }}
    />
  );
}

export function TextArea({ value, onChange, rows = 4, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onChange: (v: string) => void;
}) {
  return <textarea rows={rows} {...rest} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
}

/** A value, or [value, label], or [value, label, disabled] (shown but can't be picked). */
export type Option = string | [value: string, label: string] | [value: string, label: string, disabled: boolean];

export function Select({ value, options, onChange, ...rest }: Omit<InputHTMLAttributes<HTMLSelectElement>, "value" | "onChange"> & {
  value: string;
  options: Option[];
  onChange: (v: string) => void;
}) {
  return (
    <select {...rest} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => {
        const [v, label, disabled] = Array.isArray(o) ? o : [o, o, false];
        return <option key={v} value={v} disabled={!!disabled}>{label}</option>;
      })}
    </select>
  );
}

export function Checkbox({ checked, onChange, ...rest }: InputProps & { checked: boolean; onChange: (v: boolean) => void }) {
  return <input type="checkbox" {...rest} checked={!!checked} onChange={(e) => onChange(e.target.checked)} />;
}

/** A ⋯ button that opens a short list of actions; it closes on a choice, a tap elsewhere or Escape. */
export function Menu({ label, className = "btn small ghost", children }: { label: string; className?: string; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <details ref={menu} className="menu">
      <summary className={className} aria-label={label} title={label}><Icon name="more" /></summary>
      <div className="menu-pop" onClick={(e) => (e.target as HTMLElement).closest("button") && menu.current && (menu.current.open = false)}>{children}</div>
    </details>
  );
}

export function EmptyState({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export function Loading() {
  return <div className="loading">Loading…</div>;
}

export function LoadError({ error }: { error: Error }) {
  return <EmptyState title="Something went wrong" text={error.message} />;
}

/** Rendered Markdown; dice in the text roll on click, labelled with `rollContext`. */
export function Markdown({ source, rollContext }: { source: string; rollContext?: string }) {
  return <div className="md" data-roll-context={rollContext} dangerouslySetInnerHTML={{ __html: markdown(source) }} />;
}

export function HpBar({ current, max }: { current: number; max: number }) {
  const pct = max ? Math.max(0, Math.min(100, (current / max) * 100)) : 0;
  return (
    <div className="hp-bar" role="presentation">
      <div className="hp-fill" style={{ width: `${pct}%` }} data-level={hpLevel(pct)} />
    </div>
  );
}

export function SaveStatus({ status }: { status: string }) {
  return <span className="save-status muted small">{status}</span>;
}

/** Condition chips with a picker to add more. */
export function Conditions({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { meta } = useApp();
  const available = (meta?.conditions || []).filter((k) => !value.includes(k));
  return (
    <div className="chips">
      {value.map((k) => (
        <span className="chip" key={k}>
          {titleCase(k)}
          <button type="button" className="chip-x" aria-label={`Remove ${k}`} onClick={() => onChange(value.filter((x) => x !== k))}><Icon name="close" /></button>
        </span>
      ))}
      <Select
        className="small-select"
        aria-label="Add condition"
        value=""
        options={[["", "+ condition"], ...available.map((k): Option => [k, titleCase(k)])]}
        onChange={(v) => v && onChange([...value, v])}
      />
    </div>
  );
}

/** A table of editable rows with add / remove. */
export function ListSection<T>({ title, items, onChange, blank, head, row, extra }: {
  title: string;
  items: T[];
  onChange: (items: T[]) => void;
  blank: () => T;
  head: string[];
  /** Cells for one row; `set` merges a change into that row. */
  row: (item: T, set: (patch: Partial<T>) => void, index: number) => ReactNode[];
  extra?: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
        <div className="row gap wrap">
          {extra}
          <button type="button" className="btn small" onClick={() => onChange([...items, blank()])}>+ Add</button>
        </div>
      </div>
      <div className="table-wrap">
        {/* On a phone each row stacks, its cells labelled from the head (.table.stack-rows). */}
        <table className="table compact stack-rows">
          <thead><tr>{head.map((t, i) => <th key={i}>{t}</th>)}</tr></thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                {row(it, (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))), i).map((cell, j) => <td key={j} data-label={head[j] ?? ""}>{cell}</td>)}
                <td className="stack-end">
                  <button type="button" className="icon-btn" aria-label="Remove row" onClick={() => onChange(items.filter((_, j) => j !== i))}><Icon name="close" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

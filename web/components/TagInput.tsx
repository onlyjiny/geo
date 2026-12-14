"use client";

import { useState } from "react";

/** Chip list editor. Submits as one hidden field, values separated by newlines. */
const cleanDomain = (v: string) => v.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];

export function TagInput({ name, initial = [], placeholder = "+ 추가", label, domain = false }: {
  name: string;
  initial?: string[];
  placeholder?: string;
  label: string;
  domain?: boolean; // strip scheme, www and path
}) {
  const [tags, setTags] = useState<string[]>(initial);
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const vals = raw.split(/[\n,]/).map((v) => (domain ? cleanDomain(v.trim()) : v.trim())).filter(Boolean);
    if (vals.length) setTags((t) => [...new Set([...t, ...vals])]);
    setDraft("");
  };

  return (
    <div className="chips">
      <input type="hidden" name={name} value={tags.join("\n")} />
      {tags.map((t) => (
        <span key={t} className="chip">
          {t}
          <button type="button" aria-label={`${t} 삭제`} onClick={() => setTags((x) => x.filter((v) => v !== t))}>×</button>
        </span>
      ))}
      <input
        type="text"
        className="chip-input"
        aria-label={`${label} 추가`}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return; // Korean IME: wait until the syllable is finished
          if (e.key === "Enter") { e.preventDefault(); add(draft); }
          if (e.key === "Backspace" && !draft && tags.length) setTags((t) => t.slice(0, -1));
        }}
        onBlur={() => draft && add(draft)}
      />
    </div>
  );
}

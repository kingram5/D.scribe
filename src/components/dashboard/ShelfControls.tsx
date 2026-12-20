"use client";

import { useLayoutEffect, useRef } from "react";
import type { ShelfCounts, ShelfFilter } from "./Bookshelf";

const FILTERS = [
  ["all", "All"],
  ["draft", "Draft"],
  ["in_progress", "In progress"],
  ["complete", "Complete"],
  ["erased", "Erased"],
] as const;

export function ShelfFilters({ counts, filter, onFilter }: {
  counts: ShelfCounts;
  filter: ShelfFilter;
  onFilter: (filter: ShelfFilter) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const bar = group.current!;
    const pill = indicator.current!;
    const selected = bar.querySelector<HTMLButtonElement>('[aria-selected="true"]')!;
    function align() {
      const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = selected;
      pill.dataset.direction = top !== pill.offsetTop ? "wrap" : left > pill.offsetLeft ? "right" : "left";
      pill.style.inset = `${top}px ${bar.clientWidth - left - width}px auto ${left}px`;
      pill.style.height = `${height}px`;
    }
    align();
    // Counts, web fonts and wrapping can all change tab positions.
    const observer = new ResizeObserver(align);
    for (const button of bar.querySelectorAll("button")) observer.observe(button);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [filter]);

  return (
    <div className="bs-pills" role="tablist" aria-label="Filter books" ref={group}>
      <span ref={indicator} className="bs-indicator" aria-hidden="true" />
      {FILTERS.map(([key, label], index) => (
        <button
          key={key}
          role="tab"
          aria-selected={filter === key}
          tabIndex={filter === key ? 0 : -1}
          className="bs-pill"
          onClick={() => onFilter(key)}
          onKeyDown={(e) => {
            const n = FILTERS.length;
            const next = { ArrowRight: (index + 1) % n, ArrowLeft: (index + n - 1) % n, Home: 0, End: n - 1 }[e.key];
            if (next === undefined) return;
            e.preventDefault();
            group.current?.querySelectorAll("button")[next].focus();
            onFilter(FILTERS[next][0]);
          }}
        >
          {label} <span className="bs-pill-n">{counts[key]}</span>
        </button>
      ))}
    </div>
  );
}

export function ShelfSearch({ search, onSearch }: { search: string; onSearch: (query: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="bs-search" role="search">
      <div className="bs-search-field" data-filled={!!search}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path d="m16.5 16.5 5 5" />
        </svg>
        <input
          ref={input}
          type="search"
          className="bs-search-input"
          placeholder="Search titles"
          aria-label="Search your books by title"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            if (search) onSearch("");
            else e.currentTarget.blur();
          }}
          autoComplete="off"
          enterKeyHint="search"
        />
        {search && (
          <button type="button" className="bs-search-clear" onClick={() => {
            onSearch("");
            input.current?.focus();
          }} aria-label="Clear search">✕</button>
        )}
      </div>
    </div>
  );
}

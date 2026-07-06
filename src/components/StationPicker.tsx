"use client";

import { useEffect, useRef, useState } from "react";
import { stationSuggestions } from "@/app/station-actions";

type Station = { name: string; lat: number; lng: number };

/**
 * Nearest-station input with autocomplete: as the user types an approximate
 * name, matching stations are suggested and picking one records its
 * coordinates. Free text is still accepted (server geocodes it as a fallback).
 */
export default function StationPicker({
  defaultName = "",
  className = "",
}: {
  defaultName?: string;
  className?: string;
}) {
  // A saved station is treated as already valid until the user retypes.
  const [value, setValue] = useState(defaultName);
  const [picked, setPicked] = useState<Station | null>(
    defaultName ? { name: defaultName, lat: NaN, lng: NaN } : null,
  );
  const [confirmed, setConfirmed] = useState(!!defaultName);
  const [suggestions, setSuggestions] = useState<Station[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Block form submission unless a station was selected (or unchanged/empty).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const ok = value.trim() === "" || confirmed;
    el.setCustomValidity(ok ? "" : "候補から駅を選択してください");
  }, [value, confirmed]);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function onChange(next: string) {
    setValue(next);
    setPicked(null);
    setConfirmed(false);
    if (timer.current) clearTimeout(timer.current);
    if (next.trim().length < 1) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    setLoading(true);
    timer.current = setTimeout(async () => {
      try {
        const list = await stationSuggestions(next);
        setSuggestions(list);
        setOpen(list.length > 0);
      } finally {
        setLoading(false);
      }
    }, 300);
  }

  function choose(s: Station) {
    setPicked(s);
    setConfirmed(true);
    setValue(s.name);
    setOpen(false);
    setSuggestions([]);
  }

  const base =
    className ||
    "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-[#06C755] focus:bg-white";

  return (
    <div className="relative">
      <input
        ref={inputRef}
        name="nearest_station"
        value={value}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => suggestions.length > 0 && setOpen(true)}
        placeholder="例：しんじゅく / 横浜"
        className={base}
      />
      {/* Coordinates from the picked suggestion (only when freshly selected). */}
      <input
        type="hidden"
        name="nearest_station_lat"
        value={Number.isFinite(picked?.lat) ? String(picked!.lat) : ""}
      />
      <input
        type="hidden"
        name="nearest_station_lng"
        value={Number.isFinite(picked?.lng) ? String(picked!.lng) : ""}
      />

      {open ? (
        <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          {loading ? (
            <li className="px-3 py-2 text-xs text-slate-400">検索中…</li>
          ) : suggestions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-400">候補なし</li>
          ) : (
            suggestions.map((s) => (
              <li key={`${s.name}:${s.lat}`}>
                <button
                  type="button"
                  onClick={() => choose(s)}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-[#06C755]/10"
                >
                  <span>🚉</span>
                  <span className="truncate">{s.name}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
      {picked ? (
        <p className="mt-1 text-[11px] text-[#06C755]">✓ {picked.name} を選択</p>
      ) : null}
    </div>
  );
}

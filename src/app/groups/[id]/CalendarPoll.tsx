"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toggleSlot, confirmDate } from "./calendar-actions";

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const SLOTS = [
  { key: "am", label: "午前" },
  { key: "pm", label: "午後" },
  { key: "night", label: "夜" },
  { key: "allday", label: "終日" },
] as const;
// Detail slots (excludes the default "allday").
const DETAIL_SLOTS = [
  { key: "am", label: "午前" },
  { key: "pm", label: "午後" },
  { key: "night", label: "夜" },
] as const;
// Slots shown in the single open detail panel — "終日" first since it's the default.
const PANEL_SLOTS = [{ key: "allday", label: "終日" }, ...DETAIL_SLOTS] as const;
const SLOT_LABEL: Record<string, string> = {
  am: "午前",
  pm: "午後",
  night: "夜",
  allday: "終日",
};

function isoOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function labelOf(d: Date) {
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`;
}

export default function CalendarPoll({
  itemId,
  groupId,
  meId,
}: {
  itemId: string;
  groupId: string;
  meId: string;
}) {
  const supabase = useRef(createClient()).current;
  const [status, setStatus] = useState("proposed");
  const [chosenLabel, setChosenLabel] = useState<string | null>(null);
  // My availability: date -> set of slots.
  const [mine, setMine] = useState<Map<string, Set<string>>>(new Map());
  // People available per date (any slot) and per date+slot.
  const [byDate, setByDate] = useState<Map<string, number>>(new Map());
  const [bySlot, setBySlot] = useState<Map<string, number>>(new Map());
  const [members, setMembers] = useState(0);
  const [respondents, setRespondents] = useState(0);
  const [openDate, setOpenDate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const days = useMemo(() => {
    const arr: Date[] = [];
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    for (let i = 0; i < 28; i++) {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      arr.push(d);
    }
    return arr;
  }, []);

  const load = useCallback(async () => {
    const { data: item } = await supabase
      .from("decision_items")
      .select("status, chosen_option_id")
      .eq("id", itemId)
      .single();
    setStatus(item?.status ?? "proposed");
    if (item?.chosen_option_id) {
      const { data: o } = await supabase
        .from("item_options")
        .select("label")
        .eq("id", item.chosen_option_id)
        .single();
      setChosenLabel(o?.label ?? null);
    }
    const { data: av } = await supabase
      .from("date_availability")
      .select("user_id, date, slot")
      .eq("group_id", groupId);

    const usersByDate = new Map<string, Set<string>>();
    const slotCount = new Map<string, number>();
    const users = new Set<string>();
    const my = new Map<string, Set<string>>();
    for (const a of av ?? []) {
      users.add(a.user_id);
      const set = usersByDate.get(a.date) ?? new Set<string>();
      set.add(a.user_id);
      usersByDate.set(a.date, set);
      const sk = `${a.date}|${a.slot}`;
      slotCount.set(sk, (slotCount.get(sk) ?? 0) + 1);
      if (a.user_id === meId) {
        const ms = my.get(a.date) ?? new Set<string>();
        ms.add(a.slot);
        my.set(a.date, ms);
      }
    }
    setByDate(new Map([...usersByDate].map(([k, v]) => [k, v.size])));
    setBySlot(slotCount);
    setRespondents(users.size);
    setMine(my);

    const { data: mem } = await supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", groupId);
    setMembers(mem?.length ?? 0);
  }, [itemId, groupId, meId, supabase]);

  useEffect(() => {
    load();
  }, [load]);

  // Live-update when anyone marks availability or the date is decided.
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      if (!active) return;
      channel = supabase
        .channel(`cal:${itemId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "date_availability", filter: `group_id=eq.${groupId}` },
          () => load(),
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "decision_items", filter: `id=eq.${itemId}` },
          () => load(),
        )
        .subscribe();
    })();
    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, [itemId, groupId, load, supabase]);

  const decided = status === "decided";

  // Apply one or more slot toggles for a date, optimistically setting the
  // resulting slot set, then reconcile with the server.
  async function applyToggles(
    iso: string,
    calls: string[],
    next: Set<string> | null,
  ) {
    if (calls.length === 0) return;
    setBusy(true);
    setMine((prev) => {
      const n = new Map(prev);
      if (!next || next.size === 0) n.delete(iso);
      else n.set(iso, next);
      return n;
    });
    for (const slot of calls) await toggleSlot(groupId, iso, slot);
    await load();
    setBusy(false);
  }

  // Cell tap = mark the day "allday" (the default) if not yet selected, and
  // open its detail panel — only the tapped day's panel is ever shown, so
  // picking more days doesn't pile up a growing list below the grid.
  async function onTapDate(iso: string) {
    if (busy || decided) return;
    const cur = mine.get(iso) ?? new Set<string>();
    if (cur.size === 0) {
      await applyToggles(iso, ["allday"], new Set(["allday"]));
    }
    setOpenDate(iso);
  }

  // Panel slot select (終日/午前/午後/夜) for whichever date is open.
  // Picking "allday" clears any specific slots; picking a specific slot drops
  // "allday" and toggles that slot.
  async function onSelectSlot(iso: string, slot: string) {
    if (busy || decided) return;
    const cur = mine.get(iso) ?? new Set<string>();
    if (slot === "allday") {
      if (cur.size === 1 && cur.has("allday")) return; // already allday-only
      await applyToggles(iso, [...cur, "allday"], new Set(["allday"]));
      return;
    }
    const next = new Set(cur);
    const calls: string[] = [];
    if (next.has("allday")) {
      next.delete("allday");
      calls.push("allday");
    }
    if (next.has(slot)) next.delete(slot);
    else next.add(slot);
    calls.push(slot);
    await applyToggles(iso, calls, next.size > 0 ? next : null);
  }

  // Explicit "選択解除" — clears the date entirely and closes its panel.
  async function onClearDate(iso: string) {
    if (busy || decided) return;
    const cur = mine.get(iso) ?? new Set<string>();
    if (cur.size === 0) return;
    await applyToggles(iso, [...cur], null);
    setOpenDate(null);
  }

  const selectedDates = useMemo(
    () => [...mine.keys()].filter((iso) => (mine.get(iso)?.size ?? 0) > 0).sort(),
    [mine],
  );

  // Winning date = most people available (any slot); winning slot = the most
  // popular slot on that date.
  let top: { iso: string; n: number } | null = null;
  for (const [iso, n] of byDate) if (!top || n > top.n) top = { iso, n };
  const topDate = top ? days.find((d) => isoOf(d) === top!.iso) : null;
  let winSlot = "allday";
  if (top) {
    let best = -1;
    for (const s of SLOTS) {
      const c = bySlot.get(`${top.iso}|${s.key}`) ?? 0;
      if (c > best) {
        best = c;
        winSlot = s.key;
      }
    }
  }
  const quorum =
    respondents >= Math.max(2, Math.ceil(members / 2)) && !!top && top.n > 0;
  const confirmLabel =
    topDate && winSlot !== "allday"
      ? `${labelOf(topDate)} ${SLOT_LABEL[winSlot]}`
      : topDate
        ? labelOf(topDate)
        : "";

  async function onConfirm() {
    if (!top || !topDate || busy) return;
    setBusy(true);
    await confirmDate(groupId, itemId, top.iso, confirmLabel, winSlot);
    await load();
    setBusy(false);
  }

  return (
    <div className="mt-1 w-72 max-w-full rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <p className="mb-1 text-sm font-bold text-slate-700">
        📅 行ける日をタップ
      </p>
      <p className="mb-2 text-[11px] text-slate-400">
        タップした日を終日で登録。時間帯を変えたい日はもう一度タップすると下に出ます。
      </p>
      <div className="grid grid-cols-7 gap-1.5">
        {WEEK.map((w) => (
          <div key={w} className="text-center text-[11px] font-medium text-slate-400">
            {w}
          </div>
        ))}
        {Array.from({ length: days[0].getDay() }).map((_, i) => (
          <div key={`pad${i}`} />
        ))}
        {days.map((d) => {
          const iso = isoOf(d);
          const n = byDate.get(iso) ?? 0;
          const isMine = (mine.get(iso)?.size ?? 0) > 0;
          return (
            <button
              key={iso}
              disabled={busy || decided}
              onClick={() => onTapDate(iso)}
              className={`relative flex aspect-square items-center justify-center rounded-lg text-sm font-medium transition ${
                isMine
                  ? "bg-[#06C755] text-white"
                  : n > 0
                    ? "bg-[#06C755]/10 text-slate-700"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {d.getDate()}
              {n > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-white">
                  {n}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Compact overview chips — tap one to (re)open its detail panel below */}
      {selectedDates.length > 0 && !decided ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {selectedDates.map((iso) => {
            const d = days.find((x) => isoOf(x) === iso);
            const set = mine.get(iso) ?? new Set<string>();
            const isAllday = set.has("allday");
            const summary = isAllday
              ? "終日"
              : DETAIL_SLOTS.filter((s) => set.has(s.key))
                  .map((s) => s.label)
                  .join("・");
            const isOpen = openDate === iso;
            return (
              <button
                key={iso}
                disabled={busy}
                onClick={() => setOpenDate(isOpen ? null : iso)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  isOpen
                    ? "bg-[#06C755] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {d ? labelOf(d) : iso}
                <span className="ml-1 font-normal opacity-80">{summary}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Only the currently-open date's detail panel is ever shown — picking
          more days never piles up a growing list. */}
      {openDate && !decided
        ? (() => {
            const d = days.find((x) => isoOf(x) === openDate);
            const set = mine.get(openDate) ?? new Set<string>();
            return (
              <div className="mt-2 rounded-xl bg-slate-50 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    {d ? labelOf(d) : openDate}
                  </span>
                  <button
                    disabled={busy}
                    onClick={() => onClearDate(openDate)}
                    className="text-[11px] font-semibold text-rose-400"
                  >
                    選択解除
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {PANEL_SLOTS.map((s) => {
                    const on = set.has(s.key);
                    const c = bySlot.get(`${openDate}|${s.key}`) ?? 0;
                    return (
                      <button
                        key={s.key}
                        disabled={busy}
                        onClick={() => onSelectSlot(openDate, s.key)}
                        className={`rounded-lg px-1 py-1.5 text-xs font-bold transition ${
                          on
                            ? "bg-[#06C755] text-white"
                            : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {s.label}
                        {c > 0 ? (
                          <span className="ml-0.5 text-[10px] opacity-80">{c}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()
        : null}

      <p className="mt-2.5 text-xs text-slate-500">
        回答 {respondents}/{members}
        {topDate ? `・最多 ${confirmLabel}(${top!.n}人)` : ""}
      </p>
      {!decided && quorum && topDate ? (
        <button
          disabled={busy}
          onClick={onConfirm}
          className="mt-2.5 w-full rounded-xl bg-[#06C755] px-3 py-2.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-50"
        >
          {confirmLabel} で決定する
        </button>
      ) : null}
      {decided ? (
        <p className="mt-2 text-xs font-bold text-[#06C755]">
          ✓ {chosenLabel} に決定
        </p>
      ) : null}
    </div>
  );
}

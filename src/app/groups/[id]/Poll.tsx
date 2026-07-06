"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { castVote, confirmDecision } from "./vote-actions";
import { tallyItem, type Stance } from "@/lib/tally";
import MapView, { type MapPoint } from "@/components/MapView";

type OptMeta = {
  lat?: number;
  lng?: number;
  rating?: number;
  priceLevel?: string;
};
type Opt = { id: string; label: string; meta: OptMeta };
type Resp = { user_id: string; option_id: string | null; stance: Stance };

const PRICE: Record<string, string> = {
  PRICE_LEVEL_FREE: "無料",
  PRICE_LEVEL_INEXPENSIVE: "¥",
  PRICE_LEVEL_MODERATE: "¥¥",
  PRICE_LEVEL_EXPENSIVE: "¥¥¥",
  PRICE_LEVEL_VERY_EXPENSIVE: "¥¥¥¥",
};

export default function Poll({
  itemId,
  groupId,
  meId,
}: {
  itemId: string;
  groupId: string;
  meId: string;
}) {
  const supabase = useRef(createClient()).current;
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("proposed");
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [opts, setOpts] = useState<Opt[]>([]);
  const [resp, setResp] = useState<Resp[]>([]);
  const [members, setMembers] = useState(0);
  const [myOpt, setMyOpt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data: item } = await supabase
      .from("decision_items")
      .select("title, status, chosen_option_id")
      .eq("id", itemId)
      .single();
    if (item) {
      setTitle(item.title);
      setStatus(item.status);
      setChosenId(item.chosen_option_id);
    }
    const { data: options } = await supabase
      .from("item_options")
      .select("id, label, meta")
      .eq("item_id", itemId);
    setOpts(
      (options ?? []).map((o) => ({
        id: o.id,
        label: o.label,
        meta: (o.meta ?? {}) as OptMeta,
      })),
    );
    const { data: responses } = await supabase
      .from("item_responses")
      .select("user_id, option_id, stance")
      .eq("item_id", itemId);
    const rs = (responses ?? []).map((r) => ({
      user_id: r.user_id,
      option_id: r.option_id,
      stance: r.stance as Stance,
    }));
    setResp(rs);
    setMyOpt(rs.find((r) => r.user_id === meId)?.option_id ?? null);
    const { data: mem } = await supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", groupId);
    setMembers(mem?.length ?? 0);
  }, [itemId, groupId, meId, supabase]);

  useEffect(() => {
    load();
  }, [load]);

  // Live-update when anyone votes or the item is decided.
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      if (!active) return;
      channel = supabase
        .channel(`poll:${itemId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "item_responses", filter: `item_id=eq.${itemId}` },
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
  }, [itemId, load, supabase]);

  const decided = status === "decided";
  const t = tallyItem(members, opts, resp);
  const countOf = (id: string) => resp.filter((r) => r.option_id === id).length;

  const mapPoints: MapPoint[] = opts
    .filter((o) => typeof o.meta.lat === "number" && typeof o.meta.lng === "number")
    .map((o) => ({ label: o.label, lat: o.meta.lat!, lng: o.meta.lng! }));

  async function onVote(optionId: string) {
    if (busy || decided) return;
    setBusy(true);
    setMyOpt(optionId);
    await castVote(groupId, itemId, optionId);
    await load();
    setBusy(false);
  }
  async function onConfirm(optionId: string) {
    if (busy) return;
    setBusy(true);
    await confirmDecision(groupId, itemId, optionId);
    await load();
    setBusy(false);
  }

  if (opts.length === 0) return null;

  return (
    <div className="mt-1 w-72 max-w-full rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <p className="mb-2 text-sm font-bold text-slate-700">🗳 {title}</p>
      {mapPoints.length > 0 ? (
        <div className="mb-2.5 overflow-hidden rounded-xl">
          <MapView points={mapPoints} />
        </div>
      ) : null}
      <div className="space-y-1.5">
        {opts.map((o) => {
          const mine = myOpt === o.id && !decided;
          const isChosen = decided && chosenId === o.id;
          return (
            <button
              key={o.id}
              disabled={busy || decided}
              onClick={() => onVote(o.id)}
              className={`flex w-full items-center justify-between gap-1 rounded-xl px-3 py-2.5 text-sm transition active:scale-[0.99] ${
                isChosen
                  ? "bg-[#06C755] text-white"
                  : mine
                    ? "bg-[#06C755]/15 text-[#06C755] ring-1 ring-[#06C755]"
                    : "bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate">
                  {isChosen ? "✓ " : ""}
                  {o.label}
                  {mine ? " ✓" : ""}
                </span>
                {o.meta.rating ? (
                  <span className="shrink-0 text-[11px] opacity-80">
                    ★{o.meta.rating}
                  </span>
                ) : null}
                {o.meta.priceLevel && PRICE[o.meta.priceLevel] ? (
                  <span className="shrink-0 text-[11px] opacity-70">
                    {PRICE[o.meta.priceLevel]}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 opacity-70">{countOf(o.id)}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 text-xs text-slate-500">
        回答 {t.respondentCount}/{members}
      </p>
      {!decided && t.quorumMet && t.leader ? (
        <button
          disabled={busy}
          onClick={() => onConfirm(t.leader!.id)}
          className="mt-2.5 w-full rounded-xl bg-[#06C755] px-3 py-2.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-50"
        >
          「{t.leader.label}」で決定する
        </button>
      ) : null}
      {decided ? (
        <p className="mt-2 text-xs font-bold text-[#06C755]">✓ 決定済み</p>
      ) : null}
    </div>
  );
}

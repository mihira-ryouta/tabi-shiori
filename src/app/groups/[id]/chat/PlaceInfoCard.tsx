import type { PlaceCard } from "@/lib/shiori-ai";

/** Concise, factual place card — per-person cost is the headline. */
export default function PlaceInfoCard({ card }: { card: PlaceCard }) {
  return (
    <div className="mt-1.5 w-64 max-w-full overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-[#06C755]/25">
      <div className="flex items-center gap-2 bg-gradient-to-br from-[#06C755] to-[#38d17f] px-3.5 py-2.5 text-white">
        <span className="text-xl">{card.emoji || "📍"}</span>
        <div className="min-w-0">
          <p className="truncate text-base font-extrabold leading-tight">
            {card.name}
          </p>
          {card.oneLine ? (
            <p className="truncate text-[12px] text-white/90">{card.oneLine}</p>
          ) : null}
        </div>
      </div>

      <div className="px-3.5 py-2.5">
        {card.perPerson ? (
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-bold text-slate-400">1人あたり</span>
            <span className="text-lg font-extrabold text-[#06C755]">
              {card.perPerson}
            </span>
          </div>
        ) : null}
        {card.hours ? (
          <p className="mt-1 flex items-baseline justify-between text-[13px]">
            <span className="text-[11px] font-bold text-slate-400">営業</span>
            <span className="text-slate-700">{card.hours}</span>
          </p>
        ) : null}
        {card.location ? (
          <p className="mt-1.5 flex items-start gap-1 text-[11px] text-slate-400">
            <span>📍</span>
            <span className="break-words">{card.location}</span>
          </p>
        ) : null}
      </div>

      {card.disclaimer ? (
        <p className="bg-slate-50 px-3.5 py-1.5 text-[10px] leading-snug text-slate-400">
          {card.disclaimer}
        </p>
      ) : null}
    </div>
  );
}

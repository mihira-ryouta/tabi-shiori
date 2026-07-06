"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  searchUsers,
  addFriend,
  removeFriend,
  type FriendLite,
} from "@/app/friends-actions";

function Avatar({ f }: { f: FriendLite }) {
  if (f.avatar_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={f.avatar_url}
        alt={f.display_name}
        className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
      />
    );
  }
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#06C755] text-sm font-bold text-white">
      {(f.display_name || "?").charAt(0)}
    </div>
  );
}

export default function FriendManager({
  initialFriends,
}: {
  initialFriends: FriendLite[];
}) {
  const [friends, setFriends] = useState<FriendLite[]>(initialFriends);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<FriendLite[]>([]);
  const [searching, setSearching] = useState(false);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const friendIds = new Set(friends.map((f) => f.id));

  // Debounced search (300ms).
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const term = q.trim();
    if (!term) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(async () => {
      try {
        const r = await searchUsers(term);
        setResults(r);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q]);

  function handleAdd(f: FriendLite) {
    startTransition(async () => {
      await addFriend(f.id);
      setFriends((prev) =>
        prev.some((p) => p.id === f.id) ? prev : [...prev, f],
      );
      setQ("");
      setResults([]);
    });
  }

  function handleRemove(id: string) {
    startTransition(async () => {
      await removeFriend(id);
      setFriends((prev) => prev.filter((p) => p.id !== id));
    });
  }

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <p className="mb-3 text-sm font-bold text-slate-700">フレンド</p>

      {/* Search + add */}
      <div className="relative">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="名前で検索して追加"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-[#06C755] focus:bg-white"
        />
        {q.trim() ? (
          <div className="mt-2 max-h-64 space-y-1 overflow-y-auto">
            {searching ? (
              <p className="px-1 py-2 text-xs text-slate-400">検索中…</p>
            ) : results.length === 0 ? (
              <p className="px-1 py-2 text-xs text-slate-400">
                該当するユーザーがいません。
              </p>
            ) : (
              results.map((r) => {
                const already = friendIds.has(r.id);
                return (
                  <div
                    key={r.id}
                    className="flex items-center gap-3 rounded-xl bg-slate-50 px-2.5 py-2"
                  >
                    <Link
                      href={`/profile/${r.id}`}
                      className="flex min-w-0 flex-1 items-center gap-3"
                    >
                      <Avatar f={r} />
                      <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
                        {r.display_name || "名無し"}
                      </span>
                    </Link>
                    <button
                      type="button"
                      disabled={already || pending}
                      onClick={() => handleAdd(r)}
                      className="shrink-0 rounded-lg bg-[#06C755] px-3 py-1.5 text-xs font-bold text-white disabled:bg-slate-200 disabled:text-slate-500"
                    >
                      {already ? "追加済み" : "追加"}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : null}
      </div>

      {/* Current friends */}
      <div className="mt-4 max-h-80 space-y-1 overflow-y-auto">
        {friends.length === 0 ? (
          <p className="px-1 py-2 text-xs text-slate-400">
            まだフレンドがいません。上の検索から追加できます。
          </p>
        ) : (
          friends.map((f) => (
            <div
              key={f.id}
              className="flex items-center gap-3 rounded-xl px-1 py-1.5"
            >
              <Link
                href={`/profile/${f.id}`}
                className="flex min-w-0 flex-1 items-center gap-3"
              >
                <Avatar f={f} />
                <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
                  {f.display_name || "名無し"}
                </span>
              </Link>
              <button
                type="button"
                disabled={pending}
                onClick={() => handleRemove(f.id)}
                className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-400 active:bg-rose-50 disabled:opacity-50"
              >
                削除
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

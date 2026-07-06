"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toggleTask } from "../tasks-actions";

type Task = { id: string; title: string; done: boolean };

/**
 * Compact, personal-only strip of this member's own not-yet-done tasks for
 * this trip (e.g. "レンタカーを予約する"). Never shows anyone else's tasks —
 * kept as small as possible since it's just a reminder, not the main UI.
 */
export default function MyTasksBar({
  groupId,
  meId,
}: {
  groupId: string;
  meId: string;
}) {
  const [supabase] = useState(() => createClient());
  const [tasks, setTasks] = useState<Task[]>([]);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data } = await supabase
        .from("member_tasks")
        .select("id, title, done")
        .eq("group_id", groupId)
        .eq("user_id", meId)
        .eq("done", false)
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true });
      if (active) setTasks(data ?? []);
    }
    load();

    const channel = supabase
      .channel(`tasks:${groupId}:${meId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "member_tasks", filter: `group_id=eq.${groupId}` },
        () => load(),
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [groupId, meId, supabase]);

  if (tasks.length === 0) return null;

  function handleDone(id: string) {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    toggleTask(groupId, id, true).catch(() => {});
  }

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto border-t border-black/5 bg-white px-2 py-1.5">
      <span className="shrink-0 text-[11px] text-slate-400">🧳 自分のタスク</span>
      {tasks.map((t) => (
        <label
          key={t.id}
          className="flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[11px] text-slate-600"
        >
          <input
            type="checkbox"
            checked={false}
            onChange={() => handleDone(t.id)}
            className="h-3 w-3 accent-[#06C755]"
          />
          {t.title}
        </label>
      ))}
    </div>
  );
}

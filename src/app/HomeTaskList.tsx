"use client";

import { useState } from "react";
import { toggleTask } from "./groups/[id]/tasks-actions";

export type HomeTask = {
  id: string;
  group_id: string;
  title: string;
  due_date: string | null;
  group_name: string;
};

function formatDue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** Chronological list of the signed-in member's own tasks, across all their trips. */
export default function HomeTaskList({ initial }: { initial: HomeTask[] }) {
  const [tasks, setTasks] = useState(initial);

  function handleDone(t: HomeTask) {
    setTasks((prev) => prev.filter((x) => x.id !== t.id));
    toggleTask(t.group_id, t.id, true).catch(() => {});
  }

  if (tasks.length === 0) return null;

  return (
    <div className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-slate-700">🧳 やることリスト</h2>
      <ul className="mt-2 space-y-1.5">
        {tasks.map((t) => (
          <li
            key={t.id}
            className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"
          >
            <input
              type="checkbox"
              checked={false}
              onChange={() => handleDone(t)}
              className="h-4 w-4 shrink-0 accent-[#06C755]"
            />
            <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
              {t.title}
            </span>
            <span className="shrink-0 text-[11px] text-slate-400">
              {t.due_date ? `${formatDue(t.due_date)}・` : ""}
              {t.group_name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

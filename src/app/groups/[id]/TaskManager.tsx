"use client";

import { useState, useTransition } from "react";
import { createTask, toggleTask, deleteTask } from "./tasks-actions";

export type MemberTask = {
  id: string;
  user_id: string;
  title: string;
  done: boolean;
  due_date: string | null;
};

/** Group-wide view of who's assigned to bring/arrange what (organizer overview). */
export default function TaskManager({
  groupId,
  members,
  initialTasks,
}: {
  groupId: string;
  members: { id: string; name: string }[];
  initialTasks: MemberTask[];
}) {
  const [tasks, setTasks] = useState<MemberTask[]>(initialTasks);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState(members[0]?.id ?? "");
  const [dueDate, setDueDate] = useState("");
  const [pending, startTransition] = useTransition();

  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? "名無し";

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t || !assignee || pending) return;
    startTransition(async () => {
      await createTask(groupId, assignee, t, dueDate || undefined);
      setTasks((prev) => [
        ...prev,
        {
          id: `tmp-${Date.now()}`,
          user_id: assignee,
          title: t,
          done: false,
          due_date: dueDate || null,
        },
      ]);
      setTitle("");
      setDueDate("");
    });
  }

  function handleToggle(task: MemberTask) {
    startTransition(async () => {
      await toggleTask(groupId, task.id, !task.done);
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)),
      );
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      await deleteTask(groupId, id);
      setTasks((prev) => prev.filter((t) => t.id !== id));
    });
  }

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-base font-semibold text-slate-700">🧳 持ち物・タスク</h2>
      <p className="mt-1 text-xs text-slate-400">
        誰が何を持っていく・準備するかを割り当てて管理できます。
      </p>

      <form onSubmit={handleAdd} className="mt-3 space-y-1.5">
        <div className="flex gap-1.5">
          <select
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            className="w-28 shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-xs outline-none focus:border-[#06C755]"
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例：折りたたみ傘を持っていく"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#06C755]"
          />
        </div>
        <div className="flex gap-1.5">
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-500 outline-none focus:border-[#06C755]"
          />
          <button
            type="submit"
            disabled={pending || !title.trim()}
            className="ml-auto shrink-0 rounded-lg bg-[#06C755] px-3 py-1.5 text-xs font-bold text-white disabled:bg-slate-200 disabled:text-slate-400"
          >
            追加
          </button>
        </div>
      </form>

      {tasks.length > 0 ? (
        <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto">
          {tasks.map((t) => (
            <li
              key={t.id}
              className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"
            >
              <input
                type="checkbox"
                checked={t.done}
                onChange={() => handleToggle(t)}
                className="h-4 w-4 shrink-0 accent-[#06C755]"
              />
              <span
                className={`min-w-0 flex-1 truncate text-sm ${
                  t.done ? "text-slate-300 line-through" : "text-slate-700"
                }`}
              >
                {t.title}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400">
                {nameOf(t.user_id)}
              </span>
              <button
                type="button"
                onClick={() => handleDelete(t.id)}
                className="shrink-0 text-xs text-slate-300"
                aria-label="削除"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-center text-xs text-slate-400">
          まだタスクはありません。
        </p>
      )}
    </div>
  );
}

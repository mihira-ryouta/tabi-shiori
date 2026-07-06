"use client";

import { useState } from "react";
import { talkConsiderations } from "./actions";

type Turn = { role: "user" | "assistant"; content: string };

const GREETING =
  "はじめまして！まずは食べ物から。好きな食べ物はある？（例：ラーメン / 寿司 / スイーツ）苦手なものやアレルギーがあれば、それも教えてね。";

export default function OnboardingChat() {
  const [turns, setTurns] = useState<Turn[]>([
    { role: "assistant", content: GREETING },
  ]);
  const [summary, setSummary] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    setBusy(true);
    setInput("");
    const history = turns;
    setTurns((t) => [...t, { role: "user", content: text }]);
    try {
      const { reply, summary: s } = await talkConsiderations(history, text);
      setTurns((t) => [...t, { role: "assistant", content: reply }]);
      if (s) setSummary(s);
    } catch {
      setTurns((t) => [
        ...t,
        { role: "assistant", content: "うまく聞き取れなかったみたい。もう一度お願い！" },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
      <div className="max-h-56 space-y-2 overflow-y-auto p-1">
        {turns.map((t, i) => (
          <div
            key={i}
            className={`flex ${t.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <span
              className={`inline-block max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                t.role === "user"
                  ? "bg-[#06C755] text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              {t.content}
            </span>
          </div>
        ))}
        {busy ? (
          <div className="flex justify-start">
            <span className="inline-block rounded-2xl bg-slate-100 px-3 py-2 text-sm text-slate-400">
              …
            </span>
          </div>
        ) : null}
      </div>

      <div className="mt-2 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="例：甲殻類アレルギーがあります"
          className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-[#06C755] focus:bg-white"
        />
        <button
          type="button"
          onClick={send}
          disabled={busy || !input.trim()}
          className="shrink-0 rounded-xl bg-[#06C755] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
        >
          送信
        </button>
      </div>

      {/* Editable prose summary — user can fix it before saving. Submitted with
          the onboarding form as `considerations`. */}
      <div className="mt-3 border-t border-slate-100 pt-3">
        <label className="text-xs font-bold text-slate-600">
          配慮事項のまとめ（自由に修正できます）
        </label>
        <textarea
          name="considerations"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          rows={3}
          placeholder="上のチャットで話すと、ここに文章でまとまります。直接書いてもOK。"
          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-[#06C755] focus:bg-white"
        />
      </div>
    </div>
  );
}

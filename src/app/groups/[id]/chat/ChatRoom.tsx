"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { onChatMessage, onChatImage } from "../chat-actions";
import DecisionWidget from "../DecisionWidget";
import PlaceInfoCard from "./PlaceInfoCard";
import MyTasksBar from "./MyTasksBar";
import type { PlaceCard } from "@/lib/shiori-ai";

export type ChatMessage = {
  id: string;
  user_id: string | null;
  content: string;
  created_at: string;
  is_ai?: boolean;
  poll_item_id?: string | null;
  card?: PlaceCard | null;
  image_url?: string | null;
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export default function ChatRoom({
  groupId,
  meId,
  initial,
  names,
}: {
  groupId: string;
  meId: string;
  initial: ChatMessage[];
  names: Record<string, string>;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const supabaseRef = useRef(createClient());

  useEffect(() => {
    const supabase = supabaseRef.current;
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        await supabase.realtime.setAuth(data.session.access_token);
      }
      if (!active) return;
      channel = supabase
        .channel(`messages:${groupId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "messages",
            filter: `group_id=eq.${groupId}`,
          },
          (payload) => {
            const m = payload.new as ChatMessage;
            setMessages((prev) =>
              prev.some((x) => x.id === m.id) ? prev : [...prev, m],
            );
          },
        )
        .subscribe();
    })();

    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, [groupId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setText("");
    const { data, error } = await supabaseRef.current
      .from("messages")
      .insert({ group_id: groupId, user_id: meId, content })
      .select("id, user_id, content, created_at, is_ai")
      .single();
    setSending(false);
    if (error) {
      setText(content);
      return;
    }
    if (data) {
      setMessages((prev) =>
        prev.some((x) => x.id === data.id) ? prev : [...prev, data as ChatMessage],
      );
    }
    // Local LLM judges relevance (0 cloud tokens); only trip-relevant messages
    // trigger Gemini extraction. Chit-chat is ignored. Fire-and-forget.
    onChatMessage(groupId, content).catch(() => {});
  }

  async function pickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again later
    if (!file) return;
    setUploadError(null);
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError("画像は8MB以下にしてください");
      return;
    }
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    const path = `${groupId}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabaseRef.current.storage
      .from("chat-images")
      .upload(path, file, { contentType: file.type || undefined });
    if (upErr) {
      setUploadError("画像の送信に失敗しました");
      return;
    }
    const { data: pub } = supabaseRef.current.storage.from("chat-images").getPublicUrl(path);
    const { data, error } = await supabaseRef.current
      .from("messages")
      .insert({ group_id: groupId, user_id: meId, content: "📷 写真", image_url: pub.publicUrl })
      .select("id, user_id, content, created_at, is_ai, image_url")
      .single();
    if (error) {
      setUploadError("画像の送信に失敗しました");
      return;
    }
    if (data) {
      setMessages((prev) =>
        prev.some((x) => x.id === data.id) ? prev : [...prev, data as ChatMessage],
      );
    }
    // しおりAI writes back only if it can confidently name the place shown
    // (see onChatImage / lib/identify.ts) — silent otherwise. Fire-and-forget.
    onChatImage(groupId, pub.publicUrl).catch(() => {});
  }

  return (
    <div className="flex flex-1 flex-col bg-[#8aa4c4]">
      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-4">
        {messages.length === 0 ? (
          <p className="mt-8 text-center text-sm text-white/90">
            まだ発言がありません。最初のひとことをどうぞ。
          </p>
        ) : (
          messages.map((m) => {
            const mine = !m.is_ai && m.user_id === meId;
            if (mine) {
              return (
                <div key={m.id} className="flex items-end justify-end gap-1">
                  <span className="mb-0.5 shrink-0 text-[10px] text-white/80">
                    {formatTime(m.created_at)}
                  </span>
                  {m.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={m.image_url}
                      alt="送信した写真"
                      className="max-w-[65%] rounded-2xl rounded-br-md object-cover shadow-sm"
                    />
                  ) : (
                    <div className="max-w-[75%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-[#06C755] px-3.5 py-2.5 text-[15px] text-white shadow-sm">
                      {m.content}
                    </div>
                  )}
                </div>
              );
            }
            const isAi = !!m.is_ai;
            const name = isAi ? "しおりAI" : (names[m.user_id ?? ""] ?? "名無し");
            const avatar = (
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-bold ${
                  isAi ? "bg-[#06C755] text-white" : "bg-white/90 text-slate-600"
                }`}
              >
                {isAi ? "🤖" : name.charAt(0)}
              </span>
            );
            return (
              <div key={m.id} className="flex items-end gap-2">
                {isAi || !m.user_id ? (
                  avatar
                ) : (
                  <Link href={`/profile/${m.user_id}`}>{avatar}</Link>
                )}
                <div className="min-w-0">
                  {isAi || !m.user_id ? (
                    <p className="mb-1 text-xs text-white/90">{name}</p>
                  ) : (
                    <Link
                      href={`/profile/${m.user_id}`}
                      className="mb-1 block text-xs text-white/90 hover:underline"
                    >
                      {name}
                    </Link>
                  )}
                  <div className="flex items-end gap-1">
                    {m.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={m.image_url}
                        alt="送信された写真"
                        className="max-w-[65%] rounded-2xl rounded-bl-md object-cover shadow-sm"
                      />
                    ) : (
                      <div
                        className={`inline-block max-w-full whitespace-pre-wrap break-words rounded-2xl rounded-bl-md px-3.5 py-2.5 text-[15px] shadow-sm ${
                          isAi
                            ? "bg-[#eafaf0] text-slate-800 ring-1 ring-[#06C755]/30"
                            : "bg-white text-slate-800"
                        }`}
                      >
                        {m.content}
                      </div>
                    )}
                    <span className="mb-0.5 shrink-0 text-[10px] text-white/80">
                      {formatTime(m.created_at)}
                    </span>
                  </div>
                  {m.card ? <PlaceInfoCard card={m.card} /> : null}
                  {m.poll_item_id ? (
                    <DecisionWidget
                      itemId={m.poll_item_id}
                      groupId={groupId}
                      meId={meId}
                    />
                  ) : null}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <MyTasksBar groupId={groupId} meId={meId} />

      {uploadError ? (
        <p className="bg-red-50 px-3 py-1.5 text-center text-[12px] text-red-600">
          {uploadError}
        </p>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={pickImage}
      />

      <form
        onSubmit={send}
        className="flex items-center gap-1 border-t border-black/5 bg-white px-2 py-2"
      >
        <button
          type="button"
          className="flex h-8 w-7 items-center justify-center text-2xl leading-none text-slate-400"
          aria-label="追加"
        >
          ＋
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex h-8 w-7 items-center justify-center text-lg text-slate-400"
          aria-label="カメラ"
        >
          📷
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Aa"
          maxLength={2000}
          className="min-w-0 flex-1 rounded-full bg-slate-100 px-4 py-2.5 text-[15px] outline-none focus:bg-slate-50"
        />
        {text.trim() ? (
          <button
            type="submit"
            disabled={sending}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#06C755] text-white transition disabled:opacity-40"
            aria-label="送信"
          >
            ➤
          </button>
        ) : (
          <>
            <button
              type="button"
              className="flex h-8 w-7 items-center justify-center text-lg text-slate-400"
              aria-label="スタンプ"
            >
              😊
            </button>
            <button
              type="button"
              className="flex h-8 w-7 items-center justify-center text-lg text-slate-400"
              aria-label="音声"
            >
              🎤
            </button>
          </>
        )}
      </form>
    </div>
  );
}

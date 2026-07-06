import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ChatRoom, { type ChatMessage } from "./ChatRoom";
import AppHeader from "@/components/AppHeader";

export default async function ChatPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: group } = await supabase
    .from("trip_groups")
    .select("id, name")
    .eq("id", id)
    .single();
  if (!group) redirect("/groups?error=" + encodeURIComponent("グループが見つかりません"));

  const { data: messages } = await supabase
    .from("messages")
    .select("id, user_id, content, created_at, is_ai, poll_item_id, card, image_url")
    .eq("group_id", id)
    .order("created_at", { ascending: true })
    .limit(200);

  const { data: members } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", id);
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, display_name")
    .in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  const names: Record<string, string> = {};
  for (const p of profiles ?? []) names[p.id] = p.display_name || "名無し";

  return (
    <div className="mx-auto flex h-screen max-w-md flex-col">
      <AppHeader
        title={group.name}
        back="/groups"
        right={
          <span className="flex items-center gap-4 pr-1 text-slate-500">
            <Link
              href={`/groups/${id}/shiori`}
              aria-label="しおり"
              className="text-xl"
            >
              🧾
            </Link>
            <Link
              href={`/groups/${id}`}
              aria-label="グループ情報"
              className="text-xl"
            >
              ☰
            </Link>
          </span>
        }
      />
      <ChatRoom
        groupId={id}
        meId={user.id}
        initial={(messages ?? []) as ChatMessage[]}
        names={names}
      />
    </div>
  );
}

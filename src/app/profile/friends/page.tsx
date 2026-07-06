import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppHeader from "@/components/AppHeader";
import FriendManager from "@/components/FriendManager";
import { listFriends } from "../../friends-actions";

export default async function FriendsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const friends = await listFriends();

  return (
    <div className="mx-auto min-h-screen max-w-md bg-[#f7f8fa] pb-20">
      <AppHeader title="フレンド" back="/profile" />
      <div className="p-4">
        <FriendManager initialFriends={friends} />
      </div>
    </div>
  );
}

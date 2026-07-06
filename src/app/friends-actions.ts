"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type FriendLite = {
  id: string;
  display_name: string;
  avatar_url: string | null;
};

/** Search other users by display name (partial match), max 8, excluding self. */
export async function searchUsers(q: string): Promise<FriendLite[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const term = q.trim();
  if (!term) return [];

  const { data } = await supabase
    .from("profiles")
    .select("id, display_name, avatar_url")
    .ilike("display_name", `%${term}%`)
    .neq("id", user.id)
    .limit(8);

  return (data ?? []) as FriendLite[];
}

/** Add a friend (mutual) via the SECURITY DEFINER function. */
export async function addFriend(friendId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  await supabase.rpc("add_friend", { friend: friendId });
}

/** List the signed-in user's friends with their profile info. */
export async function listFriends(): Promise<FriendLite[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: rows } = await supabase
    .from("friendships")
    .select("friend_id")
    .eq("user_id", user.id);

  const ids = (rows ?? []).map((r) => r.friend_id as string);
  if (ids.length === 0) return [];

  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, display_name, avatar_url")
    .in("id", ids);

  return (profiles ?? []) as FriendLite[];
}

/** Remove a friend (own side of the friendship). */
export async function removeFriend(friendId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  await supabase
    .from("friendships")
    .delete()
    .eq("user_id", user.id)
    .eq("friend_id", friendId);
}

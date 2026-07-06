"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { stationInfo, geocode, type StationInfo } from "@/lib/geo";
import { planTrain, planCar, type PlanMember } from "@/lib/transport";

async function membersForPlan(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
): Promise<PlanMember[]> {
  const { data: mem } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId);
  const ids = (mem ?? []).map((m) => m.user_id);
  if (ids.length === 0) return [];
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, display_name, nearest_station_lat, nearest_station_lng, has_car")
    .in("id", ids);
  return (profiles ?? [])
    .filter(
      (p) =>
        typeof p.nearest_station_lat === "number" &&
        typeof p.nearest_station_lng === "number",
    )
    .map((p) => ({
      userId: p.id,
      name: p.display_name || "メンバー",
      lat: p.nearest_station_lat as number,
      lng: p.nearest_station_lng as number,
      hasCar: !!p.has_car,
    }));
}

/** Stations the group already named in chat (e.g. "新宿駅で集合しよ"). */
async function mentionedStations(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
): Promise<StationInfo[]> {
  const { data: msgs } = await supabase
    .from("messages")
    .select("content")
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .limit(60);
  const names = new Set<string>();
  for (const m of msgs ?? []) {
    const matches = m.content.matchAll(/([一-龥ぁ-んァ-ヶー\w]{1,8}駅)/g);
    for (const mt of matches) names.add(mt[1]);
  }
  const out: StationInfo[] = [];
  for (const n of [...names].slice(0, 3)) {
    const s = await stationInfo(n);
    if (s) out.push({ name: s.name, lat: s.lat, lng: s.lng });
  }
  return out;
}

async function destinationCoord(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
): Promise<(StationInfo & { lat: number; lng: number }) | null> {
  // Prefer a decided place option's coordinates; else geocode the group's
  // destination text.
  const { data: items } = await supabase
    .from("decision_items")
    .select("id, chosen_option_id, status")
    .eq("group_id", groupId)
    .eq("type", "place")
    .eq("status", "decided");
  const chosen = (items ?? []).find((i) => i.chosen_option_id)?.chosen_option_id;
  if (chosen) {
    const { data: o } = await supabase
      .from("item_options")
      .select("label, meta")
      .eq("id", chosen)
      .single();
    const meta = (o?.meta ?? {}) as { lat?: number; lng?: number };
    if (typeof meta.lat === "number" && typeof meta.lng === "number") {
      return { name: o?.label ?? "目的地", lat: meta.lat, lng: meta.lng };
    }
  }
  const { data: grp } = await supabase
    .from("trip_groups")
    .select("destination")
    .eq("id", groupId)
    .single();
  if (grp?.destination) {
    const g = await geocode(grp.destination);
    if (g) return { name: grp.destination, lat: g.lat, lng: g.lng };
  }
  return null;
}

// Representative clock time for each calendar slot (see CalendarPoll's slots).
const SLOT_HOUR: Record<string, number> = { am: 9, pm: 13, night: 18, allday: 9 };

/**
 * The group's actual decided trip date/time, so transit-time estimates use
 * real timetables for that day instead of "whenever this happens to run".
 * Null if no date has been decided yet (accessMinutes then falls back to
 * "soon" as before).
 */
async function decidedDepartureAt(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
): Promise<Date | null> {
  const { data: items } = await supabase
    .from("decision_items")
    .select("chosen_option_id")
    .eq("group_id", groupId)
    .eq("type", "date")
    .eq("status", "decided");
  const chosen = (items ?? []).find((i) => i.chosen_option_id)?.chosen_option_id;
  if (!chosen) return null;

  const { data: o } = await supabase
    .from("item_options")
    .select("meta")
    .eq("id", chosen)
    .single();
  const meta = (o?.meta ?? {}) as { date?: string; slot?: string };
  if (!meta.date) return null;

  const [y, m, d] = meta.date.split("-").map(Number);
  if (!y || !m || !d) return null;
  const hour = SLOT_HOUR[meta.slot ?? "allday"] ?? 9;
  return new Date(y, m - 1, d, hour, 0, 0);
}

/** Choose transport mode and (re)compute the plan. */
export async function setTransport(formData: FormData) {
  const groupId = String(formData.get("group_id") ?? "");
  const mode = String(formData.get("mode") ?? "");
  const carSource = String(formData.get("car_source") ?? "") || null;
  const carOwner = String(formData.get("car_owner") ?? "") || null;
  if (!groupId) return;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const members = await membersForPlan(supabase, groupId);

  let plan = null;
  if (mode === "train") {
    const dest = await destinationCoord(supabase, groupId);
    const departureAt = await decidedDepartureAt(supabase, groupId);
    plan = await planTrain(
      members,
      await mentionedStations(supabase, groupId),
      dest,
      departureAt,
    );
  } else if (mode === "car") {
    const dest = await destinationCoord(supabase, groupId);
    plan = await planCar(
      members,
      carSource === "rental" ? "rental" : "owned",
      carOwner,
      dest,
    );
  }

  await supabase.from("group_transport").upsert(
    {
      group_id: groupId,
      mode: mode || null,
      car_source: mode === "car" ? carSource : null,
      car_owner: mode === "car" && carSource === "owned" ? carOwner : null,
      plan,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "group_id" },
  );

  // Getting a car is something one specific person has to arrange — surface
  // it as a personal task automatically instead of only as plan text.
  if (mode === "car") {
    const assignee = carSource === "owned" && carOwner ? carOwner : user.id;
    const title = carSource === "rental" ? "レンタカーを予約する" : "車を出す準備をする";
    const { data: existing } = await supabase
      .from("member_tasks")
      .select("id")
      .eq("group_id", groupId)
      .eq("source", "auto")
      .eq("title", title)
      .maybeSingle();
    if (!existing) {
      await supabase.from("member_tasks").insert({
        group_id: groupId,
        user_id: assignee,
        created_by: user.id,
        title,
        source: "auto",
      });
    }
  }

  revalidatePath(`/groups/${groupId}`);
}

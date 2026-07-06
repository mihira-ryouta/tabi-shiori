"use server";

import { createClient } from "@/lib/supabase/server";
import { suggestStations, type StationInfo } from "@/lib/geo";

/** Station name suggestions for the profile / onboarding picker. */
export async function stationSuggestions(query: string): Promise<StationInfo[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];
  return suggestStations(query);
}

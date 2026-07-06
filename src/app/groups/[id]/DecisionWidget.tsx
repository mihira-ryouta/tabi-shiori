"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Poll from "./Poll";
import CalendarPoll from "./CalendarPoll";

/** Renders the right in-chat decision UI: a calendar for dates, a poll otherwise. */
export default function DecisionWidget({
  itemId,
  groupId,
  meId,
}: {
  itemId: string;
  groupId: string;
  meId: string;
}) {
  const supabase = useRef(createClient()).current;
  const [type, setType] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase
      .from("decision_items")
      .select("type")
      .eq("id", itemId)
      .single()
      .then(({ data }) => {
        if (active) setType(data?.type ?? null);
      });
    return () => {
      active = false;
    };
  }, [itemId, supabase]);

  if (!type) return null;
  return type === "date" ? (
    <CalendarPoll itemId={itemId} groupId={groupId} meId={meId} />
  ) : (
    <Poll itemId={itemId} groupId={groupId} meId={meId} />
  );
}

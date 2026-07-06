// Build the "しおり" (itinerary) from the decision graph + tallies.
//
// Fixed output schema (always the same shape → predictable experience):
//   1. 第一案 (exactly one value per line — the confirmed or leading option)
//   2. 確度 (high/mid/low) + 回答状況
//   3. 次のアクション (the single most important open item)
//   4. 温存中の代替案数

import { CONFIDENCE_LABEL, type Confidence, type Tally } from "./tally";

const RANK: Record<Confidence, number> = { low: 0, mid: 1, high: 2 };

export type ItemWithTally = {
  id: string;
  type: string;
  title: string;
  tally: Tally;
  optionCount: number;
  status?: string; // 'proposed' | 'deciding' | 'decided'
  chosenLabel?: string | null; // label of chosen_option_id when decided
};

export type ItineraryLine = {
  id: string;
  type: string;
  title: string;
  chosen: string | null;
  confidence: Confidence;
  respondents: number;
  members: number;
  decided: boolean; // confirmed (status === 'decided')
  canDecide: boolean; // quorum met, awaiting confirmation
};

export type NextAction =
  | { kind: "confirm"; itemId: string; title: string; reason: string }
  | { kind: "vote"; itemId: string; title: string; reason: string };

export type Itinerary = {
  lines: ItineraryLine[];
  totalCount: number;
  decidedCount: number;
  alternativesCount: number;
  overallConfidence: Confidence;
  nextAction: NextAction | null;
};

function isDecided(it: ItemWithTally): boolean {
  return it.status === "decided";
}

export function buildItinerary(items: ItemWithTally[]): Itinerary {
  const lines: ItineraryLine[] = items.map((it) => {
    const decided = isDecided(it);
    const chosen = decided
      ? (it.chosenLabel ?? it.tally.leader?.label ?? null)
      : (it.tally.leader?.label ?? null);
    return {
      id: it.id,
      type: it.type,
      title: it.title,
      chosen,
      confidence: decided ? "high" : it.tally.confidence,
      respondents: it.tally.respondentCount,
      members: it.tally.memberCount,
      decided,
      canDecide: !decided && it.tally.quorumMet,
    };
  });

  const totalCount = items.length;
  const decidedCount = items.filter(isDecided).length;
  const alternativesCount = items.reduce(
    (sum, i) => sum + Math.max(0, i.optionCount - 1),
    0,
  );

  // Overall confidence = weakest among lines that have a chosen value.
  const chosenLines = lines.filter((l) => l.chosen);
  let overallConfidence: Confidence = "low";
  if (chosenLines.length > 0) {
    overallConfidence = chosenLines.reduce<Confidence>(
      (acc, l) => (RANK[l.confidence] < RANK[acc] ? l.confidence : acc),
      "high",
    );
  }

  // Next action = the single thing to do now.
  // Priority 1: an item that has quorum but isn't confirmed → confirm it.
  const open = items.filter((i) => !isDecided(i));
  const readyToConfirm = open.find((i) => i.tally.quorumMet);
  let nextAction: NextAction | null = null;
  if (readyToConfirm) {
    nextAction = {
      kind: "confirm",
      itemId: readyToConfirm.id,
      title: readyToConfirm.title,
      reason: `回答が集まり「${readyToConfirm.tally.leader?.label}」が優勢です。確定できます。`,
    };
  } else {
    // Priority 2: the lowest-confidence undecided item → gather votes.
    const need = open
      .slice()
      .sort((a, b) => RANK[a.tally.confidence] - RANK[b.tally.confidence])[0];
    if (need) {
      nextAction = {
        kind: "vote",
        itemId: need.id,
        title: need.title,
        reason:
          need.tally.respondentCount === 0
            ? "まだ誰も投票していません。まず投票を集めましょう。"
            : `回答 ${need.tally.respondentCount}/${need.tally.memberCount}・確度${CONFIDENCE_LABEL[need.tally.confidence]}。もう少し投票が集まれば確定できます。`,
      };
    }
  }

  return {
    lines,
    totalCount,
    decidedCount,
    alternativesCount,
    overallConfidence,
    nextAction,
  };
}

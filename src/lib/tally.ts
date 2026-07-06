// Tally a decision item's responses into a quorum/confidence summary.
//
// 4 states drive the score: 'yes' (積極賛成) = +2, 'ok' (消極的容認) = +1,
// 'no' (反対) = -2 against the chosen option. 無回答 (silent) contributes
// nothing but lowers the respondent ratio (and therefore confidence).

export type Stance = "yes" | "ok" | "no";

export type ResponseRow = {
  user_id: string;
  option_id: string | null;
  stance: Stance;
};

export type OptionRow = { id: string; label: string };

export type OptionTally = {
  id: string;
  label: string;
  score: number;
  yes: number;
  ok: number;
  no: number;
};

export type Confidence = "high" | "mid" | "low";

export type Tally = {
  memberCount: number;
  respondentCount: number;
  silentCount: number;
  perOption: OptionTally[];
  leader: OptionTally | null;
  confidence: Confidence;
  quorumMet: boolean;
};

export function tallyItem(
  memberCount: number,
  options: OptionRow[],
  responses: ResponseRow[],
): Tally {
  const respondentCount = responses.length;
  const silentCount = Math.max(0, memberCount - respondentCount);

  const perOption: OptionTally[] = options
    .map((o) => {
      const forOpt = responses.filter((r) => r.option_id === o.id);
      const yes = forOpt.filter((r) => r.stance === "yes").length;
      const ok = forOpt.filter((r) => r.stance === "ok").length;
      const no = forOpt.filter((r) => r.stance === "no").length;
      return { id: o.id, label: o.label, score: yes * 2 + ok - no * 2, yes, ok, no };
    })
    .sort((a, b) => b.score - a.score);

  const leader =
    perOption.length > 0 && perOption[0].score > 0 ? perOption[0] : null;

  const ratio = memberCount > 0 ? respondentCount / memberCount : 0;

  // Quorum: at least half the members responded (min 2) and there is a leader.
  const quorumMet = respondentCount >= 2 && ratio >= 0.5 && leader !== null;

  let confidence: Confidence = "low";
  if (leader) {
    const margin =
      perOption.length > 1 ? perOption[0].score - perOption[1].score : perOption[0].score;
    if (ratio >= 0.8 && margin >= 2) confidence = "high";
    else if (ratio >= 0.5) confidence = "mid";
  }

  return {
    memberCount,
    respondentCount,
    silentCount,
    perOption,
    leader,
    confidence,
    quorumMet,
  };
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: "高",
  mid: "中",
  low: "低",
};

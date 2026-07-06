import "server-only";
import {
  haversineKm,
  rankedStations,
  nearestStationTo,
  accessMinutes,
  drivingMinutes,
  type StationInfo,
  type RankedStation,
} from "@/lib/geo";

export type Coord = { lat: number; lng: number };
export type PlanMember = {
  userId: string;
  name: string;
  lat: number; // nearest-station coordinate
  lng: number;
  hasCar: boolean;
};

export type TrainPlan = {
  mode: "train";
  station: StationInfo & { rating?: number };
  legs: { label: string; minutes: number | null }[];
  alternatives: string[];
  reason: string;
};

export type PickupCluster = {
  order: number;
  point: StationInfo;
  members: string[];
  driveFromPrevMin: number | null;
};

export type CarPlan = {
  mode: "car";
  source: "owned" | "rental";
  ownerName?: string;
  acquisition: StationInfo;
  pickups: PickupCluster[];
  destination: (StationInfo & {}) | null;
  totalDriveMin: number | null;
  note: string;
};

export type TransportPlan = TrainPlan | CarPlan;

function centroid(ps: Coord[]): Coord {
  return {
    lat: ps.reduce((s, p) => s + p.lat, 0) / ps.length,
    lng: ps.reduce((s, p) => s + p.lng, 0) / ps.length,
  };
}

/** Greedy proximity clustering of members by their nearest station. */
function clusterMembers(members: PlanMember[], thresholdKm = 2): PlanMember[][] {
  const clusters: PlanMember[][] = [];
  const used = new Set<number>();
  for (let i = 0; i < members.length; i++) {
    if (used.has(i)) continue;
    const group = [members[i]];
    used.add(i);
    for (let j = i + 1; j < members.length; j++) {
      if (used.has(j)) continue;
      if (haversineKm(members[i], members[j]) <= thresholdKm) {
        group.push(members[j]);
        used.add(j);
      }
    }
    clusters.push(group);
  }
  return clusters;
}

/** Nearest-neighbour ordering of points starting from `start`. */
function nearestNeighbourOrder<T extends Coord>(points: T[], start: Coord): T[] {
  const remaining = [...points];
  const route: T[] = [];
  let cur: Coord = start;
  while (remaining.length) {
    let bi = 0;
    let bd = Infinity;
    remaining.forEach((p, idx) => {
      const d = haversineKm(cur, p);
      if (d < bd) {
        bd = d;
        bi = idx;
      }
    });
    const [next] = remaining.splice(bi, 1);
    route.push(next);
    cur = next;
  }
  return route;
}

/**
 * TRAIN: recommend a meeting station that is (a) central to everyone's nearest
 * stations, (b) developed (large hub → activities), preferring any station the
 * group already mentioned in chat. Includes each member's transit time.
 */
export async function planTrain(
  members: PlanMember[],
  mentioned: StationInfo[],
  destination?: Coord | null,
  departureAt?: Date | null,
): Promise<TrainPlan | null> {
  if (members.length === 0) return null;
  const c = centroid(members);
  // Bias the search point toward the destination too, so candidate hub
  // stations aren't pulled only from members' home-side of the map.
  const searchPoint = destination
    ? { lat: c.lat * 0.5 + destination.lat * 0.5, lng: c.lng * 0.5 + destination.lng * 0.5 }
    : c;

  const ranked = await rankedStations(searchPoint.lat, searchPoint.lng);
  // Candidate pool: conversation-mentioned stations + ranked hubs near centroid.
  const pool: RankedStation[] = [
    ...mentioned.map((m) => ({ ...m })),
    ...ranked,
  ];
  if (pool.length === 0) {
    const fallback = await nearestStationTo(searchPoint.lat, searchPoint.lng);
    if (!fallback) return null;
    pool.push(fallback);
  }

  // Score: developed (ratingCount) minus distance penalties from both the
  // members' centroid (fairness) and the decided destination (usefulness —
  // a "fair" station is pointless if it's far from where the group is going).
  const scored = pool.map((s) => {
    const dev = Math.log10((s.ratingCount ?? 0) + 10); // 1..~5
    const distPenalty = haversineKm(c, s) / 5; // ~0.2 per km
    const destPenalty = destination ? haversineKm(destination, s) / 2.5 : 0; // ~0.4 per km, dominant when set
    const mentionedBonus = mentioned.some((m) => m.name === s.name) ? 1.5 : 0;
    return { s, score: dev - distPenalty - destPenalty + mentionedBonus };
  });
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0].s;

  const legs = await Promise.all(
    members.map(async (m) => ({
      label: m.name,
      minutes: await accessMinutes(m, best, departureAt ?? undefined),
    })),
  );

  const mentionedHit = mentioned.some((m) => m.name === best.name);
  return {
    mode: "train",
    station: { name: best.name, lat: best.lat, lng: best.lng, rating: best.rating },
    legs,
    alternatives: scored.slice(1, 4).map((x) => x.s.name),
    reason: mentionedHit
      ? "会話で出た駅で、みんなの中心にも近い集合駅です。"
      : destination
        ? "みんなの最寄駅の中心と目的地の両方に近い、栄えた集合駅です。"
        : "みんなの最寄駅の中心に近く、栄えていて遊びやすい駅です。",
  };
}

/**
 * CAR: cluster members into shared pickup points, choose where the car is
 * obtained (owner's station or a rental near the centre), and order the pickups
 * as a nearest-neighbour route ending at the destination.
 */
export async function planCar(
  members: PlanMember[],
  source: "owned" | "rental",
  ownerUserId: string | null,
  destination: (StationInfo & Coord) | null,
): Promise<CarPlan | null> {
  if (members.length === 0) return null;
  const c = centroid(members);

  // Acquisition point: owner's station, or a rental near the group's centre.
  let acquisition: StationInfo;
  let ownerName: string | undefined;
  if (source === "owned") {
    const owner =
      members.find((m) => m.userId === ownerUserId) ??
      members.find((m) => m.hasCar) ??
      members[0];
    ownerName = owner.name;
    acquisition = { name: `${owner.name}さん宅付近`, lat: owner.lat, lng: owner.lng };
  } else {
    const st = await nearestStationTo(c.lat, c.lng);
    acquisition = st
      ? { name: `レンタカー（${st.name}付近）`, lat: st.lat, lng: st.lng }
      : { name: "レンタカー（集合地点付近）", lat: c.lat, lng: c.lng };
  }

  // Cluster members who aren't the acquisition owner into pickup points.
  const toPickup =
    source === "owned"
      ? members.filter((m) => m.userId !== (ownerUserId ?? members.find((x) => x.hasCar)?.userId))
      : members;
  const clusters = clusterMembers(toPickup);
  const rawPoints = await Promise.all(
    clusters.map(async (grp) => {
      const cc = centroid(grp);
      const st = (await nearestStationTo(cc.lat, cc.lng)) ?? {
        name: grp.map((m) => m.name).join("・") + " 付近",
        lat: cc.lat,
        lng: cc.lng,
      };
      return { point: st, members: grp.map((m) => m.name) };
    }),
  );

  // Order pickups by nearest-neighbour from the acquisition point.
  const ordered = nearestNeighbourOrder(
    rawPoints.map((p) => ({ ...p.point, _members: p.members })),
    acquisition,
  );

  // Driving times along the route (acquisition → pickups → destination).
  const stops: Coord[] = [acquisition, ...ordered];
  if (destination) stops.push(destination);
  const legMins = await Promise.all(
    stops.slice(1).map((s, i) => drivingMinutes(stops[i], s)),
  );
  const total = legMins.every((x) => x != null)
    ? legMins.reduce((s, x) => s + (x ?? 0), 0)
    : null;

  const pickups: PickupCluster[] = ordered.map((p, i) => ({
    order: i + 1,
    point: { name: p.name, lat: p.lat, lng: p.lng },
    members: p._members,
    driveFromPrevMin: legMins[i] ?? null,
  }));

  return {
    mode: "car",
    source,
    ownerName,
    acquisition,
    pickups,
    destination,
    totalDriveMin: total,
    note:
      source === "owned"
        ? `${ownerName ?? "所有者"}さんの車で、遠い人の最寄りを順に巡って拾っていくルートです。`
        : "レンタカーを借りて、みんなを順に拾っていくルートです。近い人はまとめて同じ地点で合流します。",
  };
}

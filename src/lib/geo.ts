// Server-side Google Maps helpers (Geocoding / Routes).
// Uses GOOGLE_MAPS_SERVER_KEY (never expose this key to the browser).

export type GeoPoint = { lat: number; lng: number; address?: string };
export type PlaceInfo = GeoPoint & {
  name?: string; // the place actually matched (for verifying against a candidate name)
  rating?: number;
  priceLevel?: string;
};

/**
 * Places API (New) Text Search — richer than geocoding for POIs: returns
 * location plus rating and price level. Falls back to null on failure.
 */
export async function placeInfo(query: string): Promise<PlaceInfo | null> {
  const key = serverKey();
  if (!key || !query.trim()) return null;
  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask":
          "places.displayName,places.location,places.formattedAddress,places.rating,places.priceLevel",
      },
      body: JSON.stringify({
        textQuery: query,
        languageCode: "ja",
        regionCode: "JP",
        maxResultCount: 1,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      places?: {
        displayName?: { text?: string };
        location?: { latitude: number; longitude: number };
        formattedAddress?: string;
        rating?: number;
        priceLevel?: string;
      }[];
    };
    const p = data.places?.[0];
    if (!p?.location) return null;
    return {
      lat: p.location.latitude,
      lng: p.location.longitude,
      address: p.formattedAddress,
      name: p.displayName?.text,
      rating: p.rating,
      priceLevel: p.priceLevel,
    };
  } catch {
    return null;
  }
}

/**
 * Loose sanity check that two place names plausibly refer to the same spot —
 * used to catch a Text Search top-hit that drifted from what was actually
 * identified (e.g. a same-named branch in a different city). Not a precise
 * match; only meant to block obviously unrelated results.
 */
export function placesMatch(a: string, b: string): boolean {
  const norm = (s: string) =>
    s.replace(/[\s　・,、。!！?？'"()（）\-ー]/g, "").toLowerCase();
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  return na.includes(nb) || nb.includes(na);
}

function serverKey(): string | null {
  return (
    process.env.GOOGLE_GEOCODING_KEY ||
    process.env.GOOGLE_MAPS_SERVER_KEY ||
    null
  );
}

/** Geocode a free-text place (e.g. "京都" / "清水寺") to a coordinate. */
export async function geocode(query: string): Promise<GeoPoint | null> {
  const key = serverKey();
  if (!key || !query.trim()) return null;
  const url =
    "https://maps.googleapis.com/maps/api/geocode/json" +
    `?address=${encodeURIComponent(query)}` +
    `&language=ja&region=jp&components=country:JP&key=${key}`;
  try {
    const res = await fetch(url);
    const data = (await res.json()) as {
      status: string;
      results?: {
        formatted_address: string;
        geometry: { location: { lat: number; lng: number } };
      }[];
    };
    if (data.status !== "OK" || !data.results?.length) return null;
    const r = data.results[0];
    return {
      lat: r.geometry.location.lat,
      lng: r.geometry.location.lng,
      address: r.formatted_address,
    };
  } catch {
    return null;
  }
}

/** Geocode a station name, biased to a train station (e.g. "新宿" → 新宿駅). */
export async function stationInfo(
  name: string,
): Promise<(GeoPoint & { name: string }) | null> {
  const q = /駅$/.test(name.trim()) ? name.trim() : `${name.trim()}駅`;
  const g = await geocode(q);
  if (!g) return null;
  return { ...g, name: q };
}

export type StationInfo = { name: string; lat: number; lng: number };

/** Great-circle distance in km. */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export type RankedStation = StationInfo & {
  rating?: number;
  ratingCount?: number;
};

/**
 * Train stations near a point, ranked by how "developed" they are
 * (userRatingCount as a proxy for hub size / activities nearby).
 */
export async function rankedStations(
  lat: number,
  lng: number,
): Promise<RankedStation[]> {
  const key = serverKey();
  if (!key) return [];
  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask":
          "places.displayName,places.location,places.rating,places.userRatingCount",
      },
      body: JSON.stringify({
        textQuery: "駅",
        languageCode: "ja",
        regionCode: "JP",
        includedType: "train_station",
        maxResultCount: 10,
        locationBias: {
          circle: { center: { latitude: lat, longitude: lng }, radius: 8000 },
        },
      }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      places?: {
        displayName?: { text?: string };
        location?: { latitude: number; longitude: number };
        rating?: number;
        userRatingCount?: number;
      }[];
    };
    return (data.places ?? [])
      .filter((p) => p.location && p.displayName?.text)
      .map((p) => ({
        name: p.displayName!.text as string,
        lat: p.location!.latitude,
        lng: p.location!.longitude,
        rating: p.rating,
        ratingCount: p.userRatingCount,
      }))
      .sort((a, b) => (b.ratingCount ?? 0) - (a.ratingCount ?? 0));
  } catch {
    return [];
  }
}

/** Driving travel time in minutes (Google Routes). Null when unavailable. */
export async function drivingMinutes(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): Promise<number | null> {
  const key = serverKey();
  if (!key) return null;
  try {
    const res = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "routes.duration",
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
          destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
          travelMode: "DRIVE",
          languageCode: "ja",
          regionCode: "JP",
        }),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { routes?: { duration?: string }[] };
    const dur = data.routes?.[0]?.duration;
    if (!dur) return null;
    const secs = parseInt(dur.replace(/s$/, ""), 10);
    return Number.isFinite(secs) ? Math.round(secs / 60) : null;
  } catch {
    return null;
  }
}

/**
 * Suggest train stations matching a (possibly partial / approximate) name, so
 * the user can pick the right one instead of typing an exact string. Returns
 * up to 5 candidates with coordinates.
 */
export async function suggestStations(query: string): Promise<StationInfo[]> {
  const key = serverKey();
  const q = query.trim();
  if (!key || q.length < 1) return [];
  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.displayName,places.location",
      },
      body: JSON.stringify({
        textQuery: /駅$/.test(q) ? q : `${q}駅`,
        languageCode: "ja",
        regionCode: "JP",
        includedType: "train_station",
        maxResultCount: 5,
      }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      places?: {
        displayName?: { text?: string };
        location?: { latitude: number; longitude: number };
      }[];
    };
    return (data.places ?? [])
      .filter((p) => p.location && p.displayName?.text)
      .map((p) => ({
        name: p.displayName!.text as string,
        lat: p.location!.latitude,
        lng: p.location!.longitude,
      }));
  } catch {
    return [];
  }
}

/**
 * Find the nearest train station to a coordinate via Places Text Search,
 * biased around the point. Used to turn a group's geographic centre into a
 * concrete meeting station.
 */
export async function nearestStationTo(
  lat: number,
  lng: number,
): Promise<StationInfo | null> {
  const key = serverKey();
  if (!key) return null;
  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.displayName,places.location",
      },
      body: JSON.stringify({
        textQuery: "駅",
        languageCode: "ja",
        regionCode: "JP",
        includedType: "train_station",
        maxResultCount: 1,
        locationBias: {
          circle: { center: { latitude: lat, longitude: lng }, radius: 5000 },
        },
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      places?: {
        displayName?: { text?: string };
        location?: { latitude: number; longitude: number };
      }[];
    };
    const p = data.places?.[0];
    if (!p?.location) return null;
    return {
      name: p.displayName?.text ?? "集合駅",
      lat: p.location.latitude,
      lng: p.location.longitude,
    };
  } catch {
    return null;
  }
}

/**
 * Public-transit travel time in minutes between two coordinates (Google Routes
 * API). Returns null when unavailable so callers can degrade gracefully.
 */
export async function transitMinutes(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  departureAt?: Date,
): Promise<number | null> {
  const key = serverKey();
  if (!key) return null;
  // TRANSIT needs a departure time to return routes. Prefer the group's actual
  // decided trip date/time (so results reflect real timetables for that day);
  // fall back to "a bit from now" when there's no decided date yet. The API
  // rejects times in the past, so clamp forward if a stale date slipped through.
  const now = Date.now();
  const soon = new Date(now + 5 * 60 * 1000);
  const departureTime = departureAt && departureAt.getTime() > now ? departureAt : soon;
  try {
    const res = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "routes.duration",
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
          destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
          travelMode: "TRANSIT",
          departureTime: departureTime.toISOString(),
          languageCode: "ja",
          regionCode: "JP",
        }),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { routes?: { duration?: string }[] };
    const dur = data.routes?.[0]?.duration; // e.g. "1834s"
    if (!dur) return null;
    const secs = parseInt(dur.replace(/s$/, ""), 10);
    if (!Number.isFinite(secs)) return null;
    return Math.round(secs / 60);
  } catch {
    return null;
  }
}

/**
 * Access time in minutes: public transit if available, otherwise driving as a
 * proxy (some keys/regions don't return TRANSIT routes). Null if neither works.
 */
export async function accessMinutes(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  departureAt?: Date,
): Promise<number | null> {
  return (
    (await transitMinutes(from, to, departureAt)) ?? (await drivingMinutes(from, to))
  );
}

/**
 * Propose the "fairest" meeting station for a set of member stations: the
 * station nearest their geographic centroid, plus each member's transit time
 * to it. Times are best-effort (null when the Routes API is unavailable).
 */
export async function proposeMeetingStation(
  members: { label: string; lat: number; lng: number }[],
): Promise<{
  station: StationInfo;
  legs: { label: string; minutes: number | null }[];
} | null> {
  if (members.length === 0) return null;
  const cLat = members.reduce((s, m) => s + m.lat, 0) / members.length;
  const cLng = members.reduce((s, m) => s + m.lng, 0) / members.length;
  const station = await nearestStationTo(cLat, cLng);
  if (!station) return null;
  const legs = await Promise.all(
    members.map(async (m) => ({
      label: m.label,
      minutes: await accessMinutes(
        { lat: m.lat, lng: m.lng },
        { lat: station.lat, lng: station.lng },
      ),
    })),
  );
  return { station, legs };
}

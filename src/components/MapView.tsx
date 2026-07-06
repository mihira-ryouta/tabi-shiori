"use client";

import { useEffect, useRef } from "react";
import { setOptions, importLibrary } from "@googlemaps/js-api-loader";

export type MapPoint = { label: string; lat: number; lng: number };

export default function MapView({ points }: { points: MapPoint[] }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    if (!key || points.length === 0 || !ref.current) return;
    let cancelled = false;

    setOptions({ key, v: "weekly" });
    importLibrary("maps")
      .then((maps) => {
        if (cancelled || !ref.current) return;
        const map = new maps.Map(ref.current, {
          center: { lat: points[0].lat, lng: points[0].lng },
          zoom: 10,
          disableDefaultUI: true,
          zoomControl: true,
        });
        const bounds = new google.maps.LatLngBounds();
        points.forEach((p) => {
          new google.maps.Marker({
            position: { lat: p.lat, lng: p.lng },
            map,
            title: p.label,
          });
          bounds.extend({ lat: p.lat, lng: p.lng });
        });
        if (points.length > 1) map.fitBounds(bounds);
      })
      .catch((e) => console.error("[MapView] failed to load map", e));

    return () => {
      cancelled = true;
    };
  }, [points]);

  if (points.length === 0) return null;
  return <div ref={ref} className="h-56 w-full overflow-hidden rounded-2xl" />;
}

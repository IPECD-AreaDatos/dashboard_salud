"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

function colorPorNBI(pct: number) {
  if (pct >= 30) return "#991b1b"; // Crítico
  if (pct >= 20) return "#dc2626"; // Muy alto
  if (pct >= 12) return "#f97316"; // Alto
  if (pct >= 6) return "#facc15";  // Medio
  return "#86efac";                // Bajo
}

export default function MapaNBICapital() {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!mapRef.current || instanceRef.current) return;

    const map = L.map(mapRef.current).setView([-27.48, -58.81], 12);
    instanceRef.current = map;

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
    }).addTo(map);

    const basePath = window.location.pathname.startsWith("/salud-dashboard")
      ? "/salud-dashboard"
      : "";

    fetch(`${basePath}/pobreza_radios_capital.geojson`)
      .then((res) => res.json())
      .then((geojson) => {
        const layer = L.geoJSON(geojson, {
          style: (feature) => {
            const pct = Number(feature?.properties?.["%nbi_si"] ?? 0);
            return {
              fillColor: colorPorNBI(pct),
              weight: 1,
              opacity: 0.9,
              color: "#475569",
              fillOpacity: 0.6,
            };
          },
          onEachFeature: (feature, lyr) => {
            const p = feature.properties || {};
            lyr.bindPopup(`
              <div style="font-size:12px; line-height:1.4">
                <strong>Radio INDEC:</strong> ${p.cod_indec ?? "—"}<br/>
                <strong>Hogares:</strong> ${p.hog ?? 0}<br/>
                <strong>Con NBI:</strong> ${p.nbi_si ?? 0} (${p["%nbi_si"] ?? 0}%)<br/>
                <strong>Sin NBI:</strong> ${p.nbi_no ?? 0} (${p["%nbi_no"] ?? 0}%)<br/>
                <strong>IPMH con priv.:</strong> ${p.hog_cpriv ?? 0}
              </div>
            `);
          },
        }).addTo(map);

        map.fitBounds(layer.getBounds());
      })
      .catch((err) => console.error("Error cargando GeoJSON NBI:", err));

    return () => {
      map.remove();
      instanceRef.current = null;
    };
  }, []);

  return (
    <div style={{ width: "100%", height: "520px", borderRadius: "10px", overflow: "hidden" }}>
      <div ref={mapRef} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
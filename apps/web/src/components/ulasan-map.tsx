/**
 * Maps for /ulasan: MapLibre GL JS on OpenFreeMap vector tiles (OpenStreetMap data),
 * recoloured to the chill6 inks. Loaded lazily; import it through React.lazy only.
 *
 * No library popups: the selected review is drawn by React, so no DOM class names
 * contain words that ad blockers hide.
 */

import type {
	ExpressionSpecification,
	Marker,
	Map as MlMap,
} from "maplibre-gl";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./ulasan-map.css";
// MapLibre finds its worker next to its own module, which bundling breaks; point at the bundled copy.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import type { MapPin, Pin } from "@/lib/ulasan-api";

maplibregl.setWorkerUrl(workerUrl);

const STYLE = "https://tiles.openfreemap.org/styles/dark";
/** Jakarta: maps open here; pins elsewhere are a zoom-out away. */
const HOME = { center: [106.8456, -6.2088] as [number, number], zoom: 10.5 };
const PIN_ZOOM = 15;

// chill6 tokens (src/index.css).
const INK = {
	950: "#141212",
	900: "#1e1b1b",
	800: "#2a2727",
	700: "#3a3636",
	500: "#9a9595",
	paper: "#f4f4f4",
	sun: "#ffd60a",
};

const reducedMotion = () =>
	window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const LABEL: ExpressionSpecification = [
	"coalesce",
	["get", "name:id"],
	["get", "name:latin"],
	["get", "name"],
];

/** Paint the OpenFreeMap "dark" style in chill6 colours with Indonesian labels. Unknown layers are left as they are. */
function recolour(map: MlMap) {
	const set = (layer: string, prop: string, value: string) => {
		// biome-ignore lint/suspicious/noExplicitAny: paint keys vary by layer type
		if (map.getLayer(layer)) map.setPaintProperty(layer, prop as any, value);
	};
	set("background", "background-color", INK[950]);
	set("water", "fill-color", "#101a22");
	set("waterway", "line-color", "#101a22");
	set("landuse_residential", "fill-color", INK[900]);
	set("landcover_wood", "fill-color", "#18201a");
	set("landuse_park", "fill-color", "#18201a");
	set("building", "fill-color", INK[800]);
	for (const layer of map.getStyle().layers) {
		if (layer.id.startsWith("highway_") && layer.type === "line")
			set(
				layer.id,
				"line-color",
				layer.id.includes("casing") ? INK[900] : INK[700],
			);
		if (layer.type === "symbol") {
			const major = /^place_(city|country|state)/.test(layer.id);
			set(layer.id, "text-color", major ? INK.paper : INK[500]);
			set(layer.id, "text-halo-color", INK[950]);
			// Indonesian names where OSM has them ("Jawa Tengah", not "Central Java"),
			// else the Latin-script name, else the local one. Refs (road numbers) stay.
			const field = map.getLayoutProperty(layer.id, "text-field");
			if (JSON.stringify(field ?? "").includes('"name'))
				map.setLayoutProperty(layer.id, "text-field", LABEL);
		}
	}
}

function useMap(container: React.RefObject<HTMLElement | null>) {
	const [map, setMap] = useState<MlMap | null>(null);
	useEffect(() => {
		if (!container.current) return;
		const m = new maplibregl.Map({
			container: container.current,
			style: STYLE,
			...HOME,
			attributionControl: { compact: true },
			cooperativeGestures: true,
			dragRotate: false,
			pitchWithRotate: false,
		});
		m.touchZoomRotate.disableRotation();
		m.addControl(
			new maplibregl.NavigationControl({ showCompass: false }),
			"top-right",
		);
		m.on("style.load", () => recolour(m));
		setMap(m);
		return () => m.remove();
	}, [container]);
	return map;
}

/** A 40 px tap target with a dot inside; the selected review's dot turns white and grows. */
function pinElement(label: string, draggable = false) {
	const el = document.createElement("button");
	el.type = "button";
	el.setAttribute("aria-label", label);
	el.className = `group grid h-10 w-10 place-items-center ${draggable ? "cursor-grab" : ""}`;
	const dot = document.createElement("span");
	dot.className = draggable
		? "block h-6 w-6 rounded-full border-[3px] border-ink-950 bg-sun shadow-[0_0_0_3px_rgba(255,214,10,0.35)]"
		: "block h-4 w-4 rounded-full border-2 border-ink-950 bg-sun shadow-[0_2px_8px_rgba(0,0,0,0.5)] transition-all group-hover:h-5 group-hover:w-5 group-aria-pressed:h-6 group-aria-pressed:w-6 group-aria-pressed:bg-paper";
	el.append(dot);
	return el;
}

/** Every pinned review matching the timeline filters (GET /pins). */
export function ReviewMap({
	pins: pinned,
	loaded,
	focus,
}: {
	pins: MapPin[];
	/** Ids of reviews in the timeline right now; only those can be scrolled to. */
	loaded: Set<number>;
	/** Changes when a review's place is tapped in the timeline. */
	focus: { id: number; n: number } | null;
}) {
	const container = useRef<HTMLElement>(null);
	const map = useMap(container);
	const markers = useRef(new Map<number, Marker>());
	const [selected, setSelected] = useState<number | null>(null);
	const key = pinned.map((p) => p.id).join(",");

	// Sync markers with the pinned posts; the view stays where the reader is.
	// biome-ignore lint/correctness/useExhaustiveDependencies: key stands for pinned
	useEffect(() => {
		if (!map) return;
		for (const m of markers.current.values()) m.remove();
		markers.current.clear();
		for (const p of pinned) {
			const el = pinElement(`Ulasan ${p.place}`);
			el.addEventListener("click", (e) => {
				e.stopPropagation();
				setSelected(p.id);
			});
			markers.current.set(
				p.id,
				new maplibregl.Marker({ element: el })
					.setLngLat([p.lng, p.lat])
					.addTo(map),
			);
		}
		setSelected(null);
	}, [map, key]);

	useEffect(() => {
		for (const [id, m] of markers.current)
			m.getElement().setAttribute("aria-pressed", String(id === selected));
	}, [selected]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: run per focus request only
	useEffect(() => {
		if (!map || !focus) return;
		const p = pinned.find((x) => x.id === focus.id);
		if (!p) return;
		setSelected(p.id);
		const to = { center: [p.lng, p.lat] as [number, number], zoom: PIN_ZOOM };
		if (reducedMotion()) map.jumpTo(to);
		else map.flyTo(to);
	}, [map, focus]);

	useEffect(() => {
		if (!map) return;
		const clear = () => setSelected(null);
		map.on("click", clear);
		return () => {
			map.off("click", clear);
		};
	}, [map]);

	const post = pinned.find((p) => p.id === selected);

	return (
		<div className="relative mb-4 overflow-hidden rounded-card bg-ink-800">
			<section
				ref={container}
				className="h-64 w-full sm:h-80"
				aria-label="Peta ulasan"
			/>
			<p className="pointer-events-none absolute top-2 left-2 rounded-full bg-ink-950/80 px-2.5 py-1 font-mono text-[11px] text-ink-500">
				( {pinned.length} ulasan berpin )
			</p>
			{post && (
				<div className="absolute inset-x-2 bottom-2 rounded-card bg-ink-950/95 p-3 shadow-[0_8px_24px_rgba(0,0,0,0.5)] sm:right-auto sm:max-w-sm">
					<div className="flex items-start justify-between gap-2">
						<p className="font-semibold text-sm [overflow-wrap:anywhere]">
							{post.place}
						</p>
						<button
							type="button"
							onClick={() => setSelected(null)}
							aria-label="Tutup"
							className="-mt-1 -mr-1 h-7 w-7 shrink-0 rounded-control text-ink-500 hover:text-paper"
						>
							×
						</button>
					</div>
					<p className="mt-1 line-clamp-2 text-ink-500 text-xs leading-relaxed">
						{post.excerpt}
						{post.excerpt.length >= 140 && "…"}
					</p>
					{loaded.has(post.id) && (
						<button
							type="button"
							onClick={() =>
								document.getElementById(`ulasan-${post.id}`)?.scrollIntoView({
									behavior: reducedMotion() ? "auto" : "smooth",
									block: "center",
								})
							}
							className="mt-2 font-mono text-sun text-xs hover:underline"
						>
							Lihat ulasan →
						</button>
					)}
				</div>
			)}
		</div>
	);
}

/** Small map in the composer: tap or drag to put the pin on the place. */
export function LocationPicker({
	pin,
	onChange,
}: {
	pin: Pin | null;
	onChange: (pin: Pin) => void;
}) {
	const container = useRef<HTMLElement>(null);
	const map = useMap(container);
	const marker = useRef<Marker | null>(null);
	const change = useRef(onChange);
	change.current = onChange;

	useEffect(() => {
		if (!map) return;
		const m = new maplibregl.Marker({
			element: pinElement("Pin tempat, geser untuk memindah", true),
			draggable: true,
		});
		m.on("dragend", () => {
			const { lat, lng } = m.getLngLat();
			change.current({ lat, lng });
		});
		marker.current = m;
		const tap = (e: maplibregl.MapMouseEvent) =>
			change.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
		map.on("click", tap);
		return () => {
			map.off("click", tap);
			m.remove();
		};
	}, [map]);

	// Follow the pin; recentre only when it moved off screen (e.g. picked from search).
	useEffect(() => {
		if (!map || !marker.current) return;
		if (!pin) {
			marker.current.remove();
			return;
		}
		marker.current.setLngLat([pin.lng, pin.lat]).addTo(map);
		if (!map.getBounds().contains([pin.lng, pin.lat]) || map.getZoom() < 10)
			map.jumpTo({ center: [pin.lng, pin.lat], zoom: PIN_ZOOM });
	}, [map, pin]);

	return (
		<section
			ref={container}
			className="h-48 w-full overflow-hidden rounded-control bg-ink-800"
			aria-label="Peta untuk memilih lokasi tempat"
		/>
	);
}

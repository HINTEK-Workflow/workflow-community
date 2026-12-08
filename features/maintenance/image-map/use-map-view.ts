"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Zooma och panorera i bildkartan (2026-12-07: "zooma ut – det finns stora lokaler"): the map's sheet is drawn in a world box
 * as large as the viewport and moved with one transform (translate, then scale from the top left corner). At zoom 1 the whole sheet
 * fills the viewport (Visa allt); one never zooms out past that, and the sheet always covers the viewport, so nothing empty shows.
 *
 * The wheel zooms round the pointer while editing, when the map is already zoomed in, or with Ctrl (a trackpad's pinch); otherwise it
 * scrolls the page as before. Two fingers pinch; buttons zoom round the middle. Pure state – the canvas owns the pointers.
 */
export type MapView = { z: number; x: number; y: number };
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 40;
const FIT: MapView = { z: 1, x: 0, y: 0 };

/** The view kept inside its limits for a viewport of `size`. */
export function clampView(view: MapView, size: { w: number; h: number }): MapView {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.z));
  return { z, x: Math.min(0, Math.max(size.w - size.w * z, view.x)), y: Math.min(0, Math.max(size.h - size.h * z, view.y)) };
}
/** The view after zooming by `factor` round the point (cx, cy) of the viewport: that point stays under the pointer. */
export function zoomedAt(view: MapView, factor: number, cx: number, cy: number, size: { w: number; h: number }): MapView {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.z * factor));
  const k = z / view.z;
  return clampView({ z, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k }, size);
}

/** The view with the point (fx, fy) – fractions of the sheet – in the middle of the viewport, at the same zoom (the minimap). */
export function centeredAt(view: MapView, fx: number, fy: number, size: { w: number; h: number }): MapView {
  return clampView({ z: view.z, x: size.w / 2 - fx * size.w * view.z, y: size.h / 2 - fy * size.h * view.z }, size);
}

/**
 * What a turn of the wheel (or two fingers on a trackpad) does where it happens (#52, 2026-12-08: in the drawing mode the whole page
 * moved under the pointer): over the picture it zooms while editing, zoomed in or with Ctrl, and otherwise scrolls the page as before.
 * Beside the picture but on the map's own card (its row of Planlösning and zoom, its margin) it zooms the drawing too while editing,
 * round the nearest point of the picture, so the page never jumps while one draws; when only looking it is the page's.
 */
export function wheelOutcome({ inPicture, editing, ctrl, zoom }: { inPicture: boolean; editing: boolean; ctrl: boolean; zoom: number }): "zoom" | "page" {
  if (editing) return "zoom";
  return inPicture && (ctrl || zoom > MIN_ZOOM) ? "zoom" : "page";
}

/** A point of the screen as a point of the picture's box (rect), moved in to its nearest edge when it lies outside. */
export function pointIn(rect: { left: number; top: number; width: number; height: number }, clientX: number, clientY: number) {
  return { x: Math.min(rect.width, Math.max(0, clientX - rect.left)), y: Math.min(rect.height, Math.max(0, clientY - rect.top)) };
}

/**
 * `surface`: the card the picture stands in (its row of controls and margin). While editing a wheel anywhere on it belongs to the
 * drawing; without it only the picture itself listens.
 */
export function useMapView(viewport: RefObject<HTMLDivElement | null>, size: { w: number; h: number }, wheelAlways: boolean, surface?: RefObject<HTMLDivElement | null>) {
  const [stored, setStored] = useState<MapView>(FIT);
  // Kept inside its limits for the viewport as it is now (the window or the panel beside it may have changed its size).
  const view = clampView(stored, size);
  const latest = useRef({ view, size, wheelAlways });
  useEffect(() => { latest.current = { view, size, wheelAlways }; });
  const zoomAt = (factor: number, cx: number, cy: number) => setStored((current) => zoomedAt(clampView(current, latest.current.size), factor, cx, cy, latest.current.size));
  const zoomBy = (factor: number) => zoomAt(factor, size.w / 2, size.h / 2);
  const fit = () => setStored(FIT);
  const centerAt = (fx: number, fy: number) => setStored((current) => centeredAt(clampView(current, latest.current.size), fx, fy, latest.current.size));
  const panBy = (dx: number, dy: number) => setStored((current) => clampView({ ...current, x: current.x + dx, y: current.y + dy }, latest.current.size));
  /** A point of the screen in world pixels (the sheet's own pixels at zoom 1). */
  const toWorld = (clientX: number, clientY: number) => {
    const box = viewport.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return { x: (clientX - box.left - view.x) / view.z, y: (clientY - box.top - view.y) / view.z };
  };

  // The wheel needs a listener that may prevent the page's scroll (React's onWheel is passive). It sits on the card round the picture
  // when there is one, so a turn just beside the picture while drawing does not scroll the page either.
  useEffect(() => {
    const element = viewport.current;
    const listener = surface?.current ?? element;
    if (!element || !listener) return;
    const wheel = (event: WheelEvent) => {
      const { view: now, wheelAlways: always, size: box } = latest.current;
      const inPicture = element.contains(event.target as Node | null);
      if (wheelOutcome({ inPicture, editing: always, ctrl: event.ctrlKey, zoom: now.z }) === "page") return;
      event.preventDefault();
      const at = pointIn(element.getBoundingClientRect(), event.clientX, event.clientY);
      // A trackpad scrolled sideways only (deltaY 0) changes nothing, but the page stays where it is.
      const step = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * box.h : event.deltaY;
      const factor = Math.exp(-step * (event.ctrlKey ? 0.01 : 0.0015));
      if (factor !== 1) setStored((current) => zoomedAt(clampView(current, box), factor, at.x, at.y, box));
    };
    listener.addEventListener("wheel", wheel, { passive: false });
    return () => listener.removeEventListener("wheel", wheel);
  }, [viewport, surface]);

  return { view, zoomAt, zoomBy, fit, panBy, toWorld, centerAt };
}

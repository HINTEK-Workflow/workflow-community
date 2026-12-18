"use client";

import { contentLayout, wrapText, type LabelContent, type LabelItem } from "@/lib/labels/layout";

/**
 * QR-etiketter (2026-12-10): one label drawn as a picture at a printer's resolution, from the same layout as the preview, for
 * an adapter that sends a picture to a printer's own program (DYMO). The QR code is the same SVG the preview shows, drawn
 * at a whole number of dots per module so its edges stay sharp; the text is drawn in the app's own typeface.
 */

const PX_PER_MM = (dpi: number) => dpi / 25.4;

/** A QR code's SVG and its size in modules (the viewBox the qrcode package writes). */
async function loadQr(src: string): Promise<{ image: HTMLImageElement; modules: number }> {
  // A code made in the browser is read from its own data address (the content policy's connect-src has no data:).
  const inline = /^data:image\/svg\+xml;charset=utf-8,([\s\S]*)$/.exec(src);
  let svg: string;
  if (inline) svg = decodeURIComponent(inline[1]);
  else {
    if (!src.startsWith("/")) throw new Error("QR-koden kunde inte hämtas.");
    const response = await fetch(src, { credentials: "same-origin", cache: "force-cache" });
    if (!response.ok) throw new Error("QR-koden kunde inte hämtas.");
    svg = await response.text();
  }
  const modules = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)?.[1]);
  if (!Number.isFinite(modules) || modules < 1) throw new Error("QR-koden kunde inte läsas.");
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { image, modules };
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** The label as a PNG in base64 (no data: prefix), `widthMm` × `heightMm` at `dpi`. */
export async function renderLabelPng(item: LabelItem, { widthMm, heightMm, paddingMm, content, frame, dpi }: { widthMm: number; heightMm: number; paddingMm: number; content: LabelContent; frame: boolean; dpi: number }): Promise<string> {
  const scale = PX_PER_MM(dpi);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(widthMm * scale);
  canvas.height = Math.round(heightMm * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Etiketten kunde inte ritas.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const layout = contentLayout(widthMm, heightMm, paddingMm, content, item.details.length > 0);
  // The code: a whole number of dots per module, centred in its square.
  const { image, modules } = await loadQr(item.qrSrc);
  const box = layout.qr.sizeMm * scale;
  const side = Math.max(modules, Math.floor(box / modules) * modules);
  context.imageSmoothingEnabled = false;
  context.drawImage(image, Math.round(layout.qr.xMm * scale + (box - side) / 2), Math.round(layout.qr.yMm * scale + (box - side) / 2), side, side);
  context.fillStyle = "#000000";
  if (layout.text) {
    const family = getComputedStyle(document.body).fontFamily || "Arial, sans-serif";
    const ptToPx = (pt: number) => (pt / 72) * dpi;
    const width = layout.text.widthMm * scale;
    const blocks: { lines: string[]; font: string; height: number; colour: string }[] = [];
    if (content.showTitle && item.title) {
      context.font = `700 ${ptToPx(layout.titlePt)}px ${family}`;
      blocks.push({ lines: wrapText(item.title, width, 3, (text) => context.measureText(text).width), font: context.font, height: ptToPx(layout.titlePt) * 1.15, colour: "#000000" });
    }
    if (content.showDetails) {
      context.font = `500 ${ptToPx(layout.detailPt)}px ${family}`;
      for (const detail of item.details) blocks.push({ lines: wrapText(detail, width, 2, (text) => context.measureText(text).width), font: context.font, height: ptToPx(layout.detailPt) * 1.2, colour: "#333333" });
    }
    const room = layout.text.heightMm * scale;
    const bar = item.scaleBarMm ? Math.min(item.scaleBarMm, layout.text.widthMm) * scale : 0;
    const gap = ptToPx(layout.detailPt) * 0.3;
    // Lines that do not fit are left out, as the preview's box cuts them.
    let used = bar ? ptToPx(3) + gap : 0;
    const shown: typeof blocks = [];
    for (const block of blocks) {
      const lines = block.lines.filter((_, index) => used + (index + 1) * block.height <= room || (shown.length === 0 && index === 0));
      if (!lines.length) break;
      shown.push({ ...block, lines });
      used += lines.length * block.height + gap;
    }
    let y = layout.text.yMm * scale + Math.max(0, (room - used) / 2);
    context.textBaseline = "top";
    for (const block of shown) {
      context.font = block.font;
      context.fillStyle = block.colour;
      for (const line of block.lines) { context.fillText(line, layout.text.xMm * scale, y); y += block.height; }
      y += gap;
    }
    if (bar) { context.fillStyle = "#000000"; context.fillRect(layout.text.xMm * scale, y, bar, Math.max(2, ptToPx(1))); }
  }
  if (frame) { context.strokeStyle = "#999999"; context.lineWidth = Math.max(1, scale * 0.2); context.strokeRect(0, 0, canvas.width, canvas.height); }
  return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
}

/** A QR code made here in the browser, as an SVG data address the preview and the picture both read. */
export async function qrSvgDataUrl(value: string): Promise<string> {
  const { default: QRCode } = await import("qrcode");
  const svg = await QRCode.toString(value, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#000000", light: "#ffffff" } });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

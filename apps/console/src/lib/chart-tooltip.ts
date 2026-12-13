export interface TooltipBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const HEIGHT = 28;
const GAP = 6;
const PAD_X = 10;
/** Average advance of a 12px label; the drawing cannot measure text, so the box is sized from the length. */
const CHAR_WIDTH = 6.6;

/**
 * Where a chart tooltip goes, in the drawing's own coordinates: centred over the mark, kept inside the
 * drawing, and flipped underneath when there is no room above. Drawn with SVG attributes because the CSP
 * refuses the inline styles a floating HTML tooltip would need.
 */
export function tooltipBox({ centerX, top, bottom, text, viewWidth }: { centerX: number; top: number; bottom: number; text: string; viewWidth: number }): TooltipBox {
  const width = Math.ceil(text.length * CHAR_WIDTH + PAD_X * 2);
  const x = Math.min(Math.max(centerX - width / 2, 0), Math.max(0, viewWidth - width));
  const above = top - HEIGHT - GAP;
  return { x, y: above >= 0 ? above : bottom + GAP, width, height: HEIGHT };
}

export type TreeView = { x: number; y: number; scale: number };
export type Frame = { width: number; height: number };
type Point = { x: number; y: number };
type Touch = { pageX: number; pageY: number };
export const minZoom = 0.4;
export const maxZoom = 2.5;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function gesture(touches: readonly Touch[]) {
  const [a, b = a] = touches;
  return {
    x: (a.pageX + b.pageX) / 2,
    y: (a.pageY + b.pageY) / 2,
    span: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY),
    count: touches.length,
  };
}

function axis(offset: number, extent: number, viewport: number, pad: number) {
  if (extent + 2 * pad <= viewport) return (viewport - extent) / 2;
  return clamp(offset, viewport - extent - pad, pad);
}

export function constrain(view: TreeView, tree: Frame, frame: Frame): TreeView {
  return {
    x: axis(view.x, tree.width * view.scale, frame.width, 8),
    y: axis(view.y, tree.height * view.scale, frame.height, 22),
    scale: view.scale,
  };
}

// Preserve the point under the midpoint of the two fingers as they move apart.
export function zoomAt(view: TreeView, scale: number, start: Point, end = start): TreeView {
  scale = clamp(scale, minZoom, maxZoom);
  return {
    x: end.x - (start.x - view.x) * scale / view.scale,
    y: end.y - (start.y - view.y) * scale / view.scale,
    scale,
  };
}

export function moveTree(view: TreeView, from: ReturnType<typeof gesture>,
  to: ReturnType<typeof gesture>, origin: Point) {
  if (from.count !== to.count) return view;
  const scale = from.span > 1 ? view.scale * to.span / from.span : view.scale;
  return zoomAt(view, scale,
    { x: from.x - origin.x, y: from.y - origin.y },
    { x: to.x - origin.x, y: to.y - origin.y });
}

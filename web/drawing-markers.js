export function getOvalDrawingMarkerGeometry(marker, viewBoxHeight = 1000) {
  const x1 = Number(marker.x1);
  const y1 = Number(marker.y1);
  const x2 = Number(marker.x2);
  const y2 = Number(marker.y2);
  const cx = (x1 + x2) * 500;
  const cy = (y1 + y2) * viewBoxHeight / 2;
  const dx = (x2 - x1) * 1000;
  const dy = (y2 - y1) * viewBoxHeight;
  const rx = Math.hypot(dx, dy) / 2;
  const ovality = Math.min(1, Math.max(0.15, Number(marker.ovality ?? 0.45)));
  return {
    cx,
    cy,
    rx,
    ry: rx * ovality,
    rotation: Math.atan2(dy, dx) * 180 / Math.PI,
  };
}

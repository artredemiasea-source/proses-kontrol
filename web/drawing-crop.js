export function getNormalizedCropRect(start, end) {
  const left = Math.min(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const right = Math.max(start.x, end.x);
  const bottom = Math.max(start.y, end.y);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function normalizedCropToPdfBox(rect, viewport) {
  const [a, b, c, d, e, f] = viewport.transform;
  const determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || determinant === 0) {
    throw new TypeError("PDF sayfa dönüşümü geçersiz.");
  }
  const toPdfPoint = (x, y) => ({
    x: (d * (x * viewport.width - e) - c * (y * viewport.height - f)) / determinant,
    y: (-b * (x * viewport.width - e) + a * (y * viewport.height - f)) / determinant,
  });
  const corners = [
    toPdfPoint(rect.x, rect.y),
    toPdfPoint(rect.x + rect.width, rect.y),
    toPdfPoint(rect.x, rect.y + rect.height),
    toPdfPoint(rect.x + rect.width, rect.y + rect.height),
  ];
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const normalizeZero = (value) => Object.is(value, -0) ? 0 : value;
  const x = normalizeZero(Math.min(...xs));
  const y = normalizeZero(Math.min(...ys));
  const width = Math.max(...xs) - x;
  const height = Math.max(...ys) - y;
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    throw new TypeError("Kırpma alanı PDF sayfası için geçersiz.");
  }
  return { x, y, width, height };
}

export function applyPdfPageCrop(pdfDocument, pageNumber, rect, viewport) {
  const page = pdfDocument.getPages()[pageNumber - 1];
  if (!page || !viewport) throw new RangeError(`Kırpılacak PDF sayfası bulunamadı: ${pageNumber}`);
  const box = normalizedCropToPdfBox(rect, viewport);
  page.setCropBox(box.x, box.y, box.width, box.height);
  return box;
}

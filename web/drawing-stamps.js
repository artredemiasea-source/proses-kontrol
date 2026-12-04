export function getPdfStampPlacement(stamp, viewport, aspectRatio) {
  const [a, b, c, d, e, f] = viewport.transform;
  const determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || determinant === 0) {
    throw new TypeError("PDF sayfa dönüşümü geçersiz.");
  }
  const inverseVector = (x, y) => ({
    x: (d * x - c * y) / determinant,
    y: (-b * x + a * y) / determinant,
  });
  const inversePoint = (x, y) => {
    const point = inverseVector(x - e, y - f);
    return point;
  };
  const visualWidth = viewport.width * stamp.width;
  const visualHeight = visualWidth / aspectRatio;
  const angle = Number(stamp.rotation || 0) * Math.PI / 180;
  const right = inverseVector(Math.cos(angle), Math.sin(angle));
  const up = inverseVector(Math.sin(angle), -Math.cos(angle));
  const center = inversePoint(stamp.x * viewport.width, stamp.y * viewport.height);
  const width = Math.hypot(right.x, right.y) * visualWidth;
  const height = Math.hypot(up.x, up.y) * visualHeight;
  return {
    x: center.x - (right.x * visualWidth + up.x * visualHeight) / 2,
    y: center.y - (right.y * visualWidth + up.y * visualHeight) / 2,
    width,
    height,
    rotation: Math.atan2(right.y, right.x) * 180 / Math.PI,
  };
}

export async function applyStampsToPdf(pdfDocument, stamps, stampBytes, viewports, degrees, aspectRatio) {
  const pages = pdfDocument.getPages();
  if (pages.length !== viewports.length) {
    throw new Error("PDF sayfa bilgileri ile belge sayfa sayısı eşleşmiyor.");
  }
  const image = await pdfDocument.embedPng(stampBytes);
  for (const stamp of stamps) {
    const pageIndex = Number(stamp.page || 1) - 1;
    const page = pages[pageIndex];
    const viewport = viewports[pageIndex];
    if (!page || !viewport) throw new RangeError(`Kaşe için PDF sayfası bulunamadı: ${stamp.page}`);
    const { rotation, ...placement } = getPdfStampPlacement(stamp, viewport, aspectRatio);
    page.drawImage(image, {
      ...placement,
      rotate: degrees(rotation),
    });
  }
}

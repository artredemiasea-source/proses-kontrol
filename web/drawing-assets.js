const DATABASE_NAME = "proses-kontrol-drawing-assets";
const STORE_NAME = "drawings";
const MAX_DRAWING_BYTES = 40 * 1024 * 1024;
let databasePromise;
let pdfJsPromise;

function openAssetDatabase() {
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("Tarayıcı çizim dosyaları için yerel depolamayı desteklemiyor."));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Çizim deposu açılamadı."));
    });
  }
  return databasePromise;
}

function transact(mode, operation) {
  return openAssetDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));
    let result;
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => reject(request.error || new Error("Çizim dosyası işlemi başarısız oldu."));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error("Çizim dosyası işlemi başarısız oldu."));
    transaction.onabort = () => reject(transaction.error || new Error("Çizim dosyası işlemi iptal edildi."));
  }));
}

export function validateDrawingAsset(file, fallback = "") {
  if (!file || typeof file.size !== "number") throw new TypeError("Teknik resim dosyası seçilmedi.");
  if (file.size === 0) throw new TypeError("Teknik resim dosyası boş.");
  if (file.size > MAX_DRAWING_BYTES) throw new RangeError("Teknik resim dosyası 40 MB sınırını aşıyor.");
  const extension = file.name?.split(".").pop()?.toLowerCase();
  const extensionTypes = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", pdf: "application/pdf" };
  const extensionType = extensionTypes[extension];
  const validTypes = ["application/pdf", "image/png", "image/jpeg"];
  const mimeType = validTypes.includes(file.type) ? file.type : fallback;
  if (extensionType && mimeType && extensionType !== mimeType) {
    throw new TypeError("Dosya uzantısı ile teknik resim türü uyuşmuyor.");
  }
  if (mimeType && validTypes.includes(mimeType)) return mimeType;
  if (extensionType) return extensionType;
  throw new TypeError("Yalnızca PNG, JPG veya PDF teknik resimleri yükleyebilirsiniz.");
}

export async function saveDrawingAsset(file, options = {}) {
  const mimeType = validateDrawingAsset(file, options.mimeType);
  const name = options.name || file.name || "teknik-resim";
  const response = await fetch("/api/drawings", {
    method: "POST",
    headers: {
      "Content-Type": mimeType,
      "X-Drawing-Name": encodeURIComponent(name),
    },
    body: file.slice(0, file.size, mimeType),
  });
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.error || "Teknik resim sunucuya yüklenemedi.");
  }
  const result = await response.json();
  return result.id;
}

export async function getDrawingAsset(id) {
  if (!id) return Promise.resolve(null);
  const response = await fetch(`/api/drawings/${encodeURIComponent(id)}`);
  if (response.status === 404) return null;
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.error || "Teknik resim sunucudan alınamadı.");
  }
  return {
    id,
    name: decodeURIComponent(response.headers.get("X-Drawing-Name") || "teknik-resim"),
    mimeType: response.headers.get("Content-Type") || "application/octet-stream",
    blob: await response.blob(),
  };
}

export async function deleteDrawingAsset(id) {
  if (!id) return Promise.resolve();
  const response = await fetch(`/api/drawings/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.error || "Teknik resim sunucudan silinemedi.");
  }
}

export function getLegacyDrawingAsset(id) {
  if (!id) return Promise.resolve(null);
  return transact("readonly", (store) => store.get(id));
}

export function listLegacyDrawingAssets() {
  return transact("readonly", (store) => store.getAll());
}

export function clearLegacyDrawingAssets() {
  return transact("readwrite", (store) => store.clear()).then(() => undefined);
}

export function dataUrlToBlob(dataUrl, name) {
  const match = /^data:(image\/(?:png|jpeg)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
  if (!match) throw new TypeError(`Yedek dosyasındaki teknik resim geçersiz: ${name}`);
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: match[1] });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("Teknik resim yedeklenemedi."));
    reader.readAsDataURL(blob);
  });
}

async function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import("/pdfjs/pdf.mjs").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.mjs";
      return pdfjs;
    });
  }
  return pdfJsPromise;
}

export async function renderPdfPage(blob, pageNumber, canvas) {
  const pdfjs = await loadPdfJs();
  const pdf = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise;
  try {
    const page = await pdf.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const availableWidth = Math.max(canvas.parentElement.clientWidth, 320);
    const scale = Math.min(availableWidth / baseViewport.width, 2);
    const viewport = page.getViewport({ scale });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const renderViewport = page.getViewport({ scale: scale * pixelRatio });
    const context = canvas.getContext("2d", { alpha: false });
    canvas.width = Math.ceil(renderViewport.width);
    canvas.height = Math.ceil(renderViewport.height);
    canvas.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
    await page.render({ canvasContext: context, viewport: renderViewport }).promise;
    return pdf.numPages;
  } finally {
    await pdf.destroy();
  }
}

export async function getPdfPageViewports(blob) {
  const pdfjs = await loadPdfJs();
  const pdf = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise;
  try {
    const viewports = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      viewports.push({
        width: viewport.width,
        height: viewport.height,
        transform: Array.from(viewport.transform),
      });
    }
    return viewports;
  } finally {
    await pdf.destroy();
  }
}

import {
  PROCESS_QUESTIONS,
  calculateOverallResult,
  computeDeviation,
  formatNumber,
  parseNumber,
} from "./core.js";
import {
  blobToDataUrl,
  dataUrlToBlob,
  deleteDrawingAsset,
  clearLegacyDrawingAssets,
  getPdfPageViewports,
  getDrawingAsset,
  getLegacyDrawingAsset,
  listLegacyDrawingAssets,
  renderPdfPage,
  saveDrawingAsset,
  validateDrawingAsset,
} from "./drawing-assets.js";
import { applyPdfPageCrop, getNormalizedCropRect } from "./drawing-crop.js";
import { getOvalDrawingMarkerGeometry } from "./drawing-markers.js";
import { applyStampsToPdf } from "./drawing-stamps.js";
import { planTemplateDeletion } from "./reference-lifecycle.js";

const STORAGE_KEY = "proses-kontrol-web-v1";
const STAMP_IMAGE_URL = "/assets/controlled-copy-stamp.png";
const STAMP_ASPECT_RATIO = 549 / 192;
const content = document.querySelector("#app-content");
const dialog = document.querySelector("#app-dialog");
const toastRegion = document.querySelector("#toast-region");
const iconPaths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5h6a1.5 1.5 0 0 0-3-1 1.5 1.5 0 0 0-3 1Z"/><path d="M9 11h6M9 15h6"/>',
  download: '<path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M5 17v3h14v-3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8.6 8.6 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8.6 8.6 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1A7.4 7.4 0 0 1 7.1 13l-1.8-.5v-2.8l1.8-.4a7.4 7.4 0 0 1 .6-1.7L6.6 6.2 8 3.8l1.7.7a8.6 8.6 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8.6 8.6 0 0 1 1.6.9l1.7-.7 1.4 2.4L18 7.3a7.4 7.4 0 0 1 .6 1.7l1.8.4v2.8l-1.8.5a7.4 7.4 0 0 1-.6 1.7Z"/>',
  moon: '<path d="M20.7 14.4A8.5 8.5 0 0 1 9.6 3.3 8.6 8.6 0 1 0 20.7 14.4Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="m8 5 11 7-11 7V5Z"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
  edit: '<path d="m14 5 5 5M4 20l4.4-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Z"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  box: '<path d="m12 3 9 5v9l-9 5-9-5V8l9-5Z"/><path d="m3.5 8.5 8.5 5 8.5-5M12 13.5V22"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  chart: '<path d="M4 19V5m0 14h17"/><path d="m7 15 4-4 3 2 5-6"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h8"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};

function icon(name, className = "") {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || ""}</svg>`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function localDate(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDate(value) {
  if (!value) return "—";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short", year: "numeric" })
    .format(new Date(year, month - 1, day));
}

function dateLabel() {
  return new Intl.DateTimeFormat("tr-TR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
}

function loadLegacyDatabase() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { data: null, error: null };
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed.templates) || !Array.isArray(parsed.records) || !parsed.masters) {
      throw new TypeError("Kayıt yapısı tanınmıyor.");
    }
    return { data: parsed, error: null };
  } catch (error) {
    return {
      data: null,
      error: `Eski tarayıcı verileri okunamadı; otomatik aktarım yapılamadı. Ayrıntı: ${error.message}`,
    };
  }
}

const legacyLoad = loadLegacyDatabase();
let legacyDatabase = legacyLoad.data;
let database = { templates: [], records: [], masters: { operators: [], inspectors: [], devices: [] }, theme: "light", auditLogs: [] };
let currentUser = null;
let stateVersion = 0;
let userAccounts = [];
let currentPage = "dashboard";
let selectedTemplateId = null;
let toastTimer;
const drawingViewerStates = new WeakMap();
let pdfLibPromise;

async function apiRequest(url, options = {}) {
  try {
    const request = { ...options, headers: { ...(options.headers || {}) } };
    if (options.body !== undefined && typeof options.body !== "string" && !(options.body instanceof Blob)) {
      request.headers["Content-Type"] = "application/json";
      request.body = JSON.stringify(options.body);
    }
    const response = await fetch(url, request);
    const isJson = response.headers.get("Content-Type")?.includes("application/json");
    const result = isJson ? await response.json() : await response.blob();
    if (!response.ok) {
      throw Object.assign(new Error(result.error || "Sunucu isteği tamamlayamadı."), { status: response.status });
    }
    return result;
  } catch (error) {
    if (error instanceof TypeError) throw new Error("Sunucuya bağlanılamadı. Ağ bağlantısını ve PC sunucusunu kontrol edin.");
    throw error;
  }
}

async function persistDatabase() {
  if (currentUser?.role !== "admin") {
    showToast("Bu işlem için yönetici yetkisi gerekir.", true);
    return false;
  }
  try {
    const result = await apiRequest("/api/state", {
      method: "PUT",
      body: { data: database, version: stateVersion },
    });
    stateVersion = result.version;
    return true;
  } catch (error) {
    showToast(`Veriler sunucuya kaydedilemedi: ${error.message}`, true);
    return false;
  }
}

async function loadServerState() {
  const result = await apiRequest("/api/state");
  database = result.data;
  stateVersion = result.version;
}

function showToast(message, isError = false) {
  const toast = document.createElement("div");
  toast.className = `toast${isError ? " toast--error" : ""}`;
  toast.textContent = message;
  toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 3800);
}

async function setTheme(theme) {
  const previousTheme = database.theme || "light";
  database.theme = theme;
  document.body.dataset.theme = theme;
  const themeIcon = document.querySelector("#theme-toggle [data-icon]");
  themeIcon.innerHTML = icon(theme === "dark" ? "sun" : "moon");
  if (currentUser?.role === "admin" && !(await persistDatabase())) {
    database.theme = previousTheme;
    render();
  }
}

function getTemplate(id) {
  return database.templates.find((template) => template.id === id);
}

function templateReferenceCode(template) {
  const partNo = String(template?.partNo || "—");
  const moldNo = String(template?.moldNo || "").trim();
  return moldNo ? `${moldNo} - ${partNo}` : partNo;
}

function templateForRecord(record) {
  return getTemplate(record.templateId);
}

function renderDrawingLegend(items, editable = false) {
  if (!items.length) return '<div class="drawing-legend-empty">Bu referansta ölçü tanımlı değil.</div>';
  return `<div class="drawing-legend" data-drawing-legend>${items.map((item, index) => {
    const mapped = Boolean(item.marker);
    return `<button class="drawing-legend-item" type="button" ${editable ? `data-drawing-select="${escapeHtml(item.id)}"` : "disabled"}>
      <span class="drawing-number">${index + 1}</span>
      <span class="drawing-legend-copy"><strong>${escapeHtml(item.name)}</strong><small>${mapped ? "Çizimde işaretli" : "Çizim alanı işaretlenmemiş"}</small></span>
    </button>`;
  }).join("")}</div>`;
}

function renderDrawingPanel(assetId, items, options = {}) {
  const editable = Boolean(options.editable);
  const stamps = Array.isArray(options.stamps) ? options.stamps : [];
  const emptyMessage = options.emptyMessage || "Bu referansa ait orijinal teknik resim yüklenmemiş.";
  const optionsMarkup = items.map((item, index) =>
    `<option value="${escapeHtml(item.id)}">${index + 1}. ${escapeHtml(item.name)}</option>`).join("");
  return `<div class="drawing-panel">
    <div class="drawing-viewer" data-drawing-viewer data-asset-id="${escapeHtml(assetId || "")}" data-original-asset-id="${escapeHtml(options.originalAssetId || assetId || "")}" data-editable="${editable}" data-active-page="1" data-markers="${escapeHtml(JSON.stringify(items))}" data-stamps="${escapeHtml(JSON.stringify(stamps))}">
      ${editable ? `<div class="drawing-viewer-toolbar">
        <label class="drawing-characteristic-field"><span>İşaretlenecek ölçü</span><select class="control" data-drawing-characteristic>${optionsMarkup}</select></label>
        <label class="drawing-marker-shape-field"><span>İşaret biçimi</span><select class="control" data-drawing-marker-shape><option value="line">Çizgi</option><option value="oval">Oval bölge</option></select></label>
        <label class="drawing-ovality-field" data-drawing-ovality-control hidden><span>Ovalite <output data-drawing-ovality-value>45%</output></span><input type="range" min="15" max="100" step="1" value="45" data-drawing-ovality><small>İnce-uzun ile yuvarlağa yakın arası</small></label>
        <span class="drawing-file-name" data-drawing-file-name="">${assetId ? "Teknik resim yükleniyor..." : "Dosya seçilmedi"}</span>
      </div>` : `<div class="drawing-viewer-toolbar"><span class="drawing-file-name" data-drawing-file-name="">${assetId ? "Teknik resim yükleniyor..." : "Orijinal teknik resim"}</span></div>`}
      <div class="drawing-zoom-controls" aria-label="Teknik resim yakınlaştırma kontrolleri">
        <button class="button button--secondary button--small" type="button" data-drawing-zoom="-1" aria-label="Uzaklaştır" disabled>-</button>
        <button class="button button--secondary button--small drawing-zoom-level" type="button" data-drawing-zoom-reset aria-label="Yakınlaştırmayı sıfırla" disabled>100%</button>
        <button class="button button--secondary button--small" type="button" data-drawing-zoom="1" aria-label="Yakınlaştır" disabled>+</button>
        <button class="button button--secondary button--small" type="button" data-drawing-pan-toggle aria-pressed="false" disabled>Gezin</button>
        ${editable ? `<button class="button button--secondary button--small" type="button" data-drawing-stamp-toggle aria-pressed="false" disabled>KAŞE MODU</button>` : ""}
        ${editable || stamps.length ? `<button class="button button--secondary button--small" type="button" data-drawing-stamp-export ${stamps.length ? "" : "hidden"} disabled>Kaşeli resmi indir</button>` : ""}
      </div>
      ${editable ? `<div class="drawing-crop-controls" data-drawing-crop-controls>
        <div class="drawing-crop-actions">
          <button class="button button--secondary button--small" type="button" data-drawing-crop-toggle disabled>Alan seç</button>
          <button class="button button--small" type="button" data-drawing-crop-apply disabled>Seçili alanı kırp</button>
          <button class="button button--secondary button--small" type="button" data-drawing-crop-reset disabled>Orijinale dön</button>
        </div>
        <small data-drawing-crop-hint>Gereksiz bölümü seçip kırpın. PDF sayfalarını ayrı ayrı seçebilirsiniz; orijinal dosya korunur.</small>
      </div>` : ""}
      ${editable ? `<div class="drawing-stamp-controls" data-drawing-stamp-controls hidden>
        <span class="drawing-stamp-hint" data-drawing-stamp-hint></span>
        <label>Boyut <input type="range" min="8" max="60" step="1" value="24" data-drawing-stamp-size><output data-drawing-stamp-size-value>24%</output></label>
        <label>Döndür <input type="range" min="-180" max="180" step="1" value="0" data-drawing-stamp-rotation><output data-drawing-stamp-rotation-value>0°</output></label>
        <button class="button button--danger button--small" type="button" data-drawing-stamp-delete>Kaşeyi sil</button>
      </div>` : ""}
      <div class="drawing-empty" data-drawing-empty ${assetId ? "hidden" : ""}>${escapeHtml(emptyMessage)}</div>
      <div class="drawing-stage" data-drawing-stage ${assetId ? "" : "hidden"}>
        <div class="drawing-surface" data-drawing-surface>
          <div class="drawing-content" data-drawing-content></div>
          <svg class="drawing-overlay" data-drawing-overlay viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"></svg>
          <div class="drawing-stamps" data-drawing-stamps aria-label="Kontrollü kopya kaşeleri"></div>
        </div>
      </div>
      <div class="drawing-page-controls" data-drawing-page-controls hidden>
        <button class="button button--secondary button--small" type="button" data-drawing-page-step="-1" aria-label="Önceki sayfa">←</button>
        <span data-drawing-page-label></span>
        <button class="button button--secondary button--small" type="button" data-drawing-page-step="1" aria-label="Sonraki sayfa">→</button>
      </div>
    </div>
    ${renderDrawingLegend(items, editable)}
  </div>`;
}

function readDrawingMarkers(viewer) {
  try {
    const markers = JSON.parse(viewer.dataset.markers || "[]");
    return Array.isArray(markers) ? markers : [];
  } catch {
    return [];
  }
}

function selectedDrawingMarker(viewer) {
  const selectedId = viewer.querySelector("[data-drawing-characteristic]")?.value;
  return readDrawingMarkers(viewer).find((item) => item.id === selectedId) || null;
}

function updateDrawingMarkerControls(viewer, marker = selectedDrawingMarker(viewer)) {
  const shape = viewer.querySelector("[data-drawing-marker-shape]");
  const ovality = viewer.querySelector("[data-drawing-ovality]");
  const ovalityControl = viewer.querySelector("[data-drawing-ovality-control]");
  const ovalityValue = viewer.querySelector("[data-drawing-ovality-value]");
  if (!shape || !ovality || !ovalityControl || !ovalityValue) return;
  shape.value = marker?.marker?.shape === "oval" ? "oval" : "line";
  if (shape.value === "oval" && marker?.marker?.shape === "oval") {
    ovality.value = String(Math.round(Math.min(1, Math.max(0.15, Number(marker.marker.ovality ?? 0.45))) * 100));
  }
  ovalityControl.hidden = shape.value !== "oval";
  ovalityValue.textContent = `${ovality.value}%`;
}

function updateSelectedDrawingMarker(viewer, update) {
  const selected = selectedDrawingMarker(viewer);
  if (!selected?.marker) return;
  const marker = { ...selected.marker, ...update };
  const editor = [...dialog.querySelectorAll("[data-dimension-editor]")]
    .find((item) => item.dataset.dimensionKey === selected.id);
  if (editor) editor.dataset.drawingMarker = JSON.stringify(marker);
  viewer.dataset.markers = JSON.stringify(readDrawingMarkers(viewer).map((item) =>
    item.id === selected.id ? { ...item, marker } : item));
  drawDrawingOverlay(viewer);
}

function readDrawingStamps(viewer) {
  try {
    const stamps = JSON.parse(viewer.dataset.stamps || "[]");
    return Array.isArray(stamps) ? stamps : [];
  } catch {
    return [];
  }
}

function drawDrawingStamps(viewer) {
  const layer = viewer.querySelector("[data-drawing-stamps]");
  if (!layer) return;
  const state = drawingViewerStates.get(viewer);
  const editable = viewer.dataset.editable === "true";
  const page = Number(viewer.dataset.activePage || 1);
  const stamps = readDrawingStamps(viewer).filter((stamp) => Number(stamp.page || 1) === page);
  layer.replaceChildren();
  stamps.forEach((stamp) => {
    const stampElement = document.createElement(editable ? "button" : "div");
    if (editable) {
      stampElement.type = "button";
      stampElement.setAttribute("aria-label", "Kaşeyi seçip sürükleyin");
    } else {
      stampElement.setAttribute("role", "img");
      stampElement.setAttribute("aria-label", "Kontrollü kopya kaşesi");
    }
    stampElement.className = `drawing-stamp${state?.selectedStampId === stamp.id ? " is-selected" : ""}`;
    stampElement.dataset.stampId = stamp.id;
    stampElement.style.left = `${Number(stamp.x) * 100}%`;
    stampElement.style.top = `${Number(stamp.y) * 100}%`;
    stampElement.style.width = `${Number(stamp.width) * 100}%`;
    stampElement.style.transform = `translate(-50%, -50%) rotate(${Number(stamp.rotation || 0)}deg)`;
    const image = document.createElement("img");
    image.src = STAMP_IMAGE_URL;
    image.alt = "";
    image.draggable = false;
    stampElement.append(image);
    layer.append(stampElement);
  });
}

function updateDrawingStampControls(viewer) {
  const state = drawingViewerStates.get(viewer);
  const stamps = readDrawingStamps(viewer);
  const editable = viewer.dataset.editable === "true";
  const modeButton = viewer.querySelector("[data-drawing-stamp-toggle]");
  if (modeButton) {
    modeButton.disabled = !state?.blob;
    modeButton.setAttribute("aria-pressed", String(Boolean(state?.stampMode)));
    modeButton.classList.toggle("is-active", Boolean(state?.stampMode));
  }
  const exportButton = viewer.querySelector("[data-drawing-stamp-export]");
  if (exportButton) {
    exportButton.hidden = !state?.blob || stamps.length === 0;
    exportButton.disabled = !state?.blob || stamps.length === 0;
  }
  const controls = viewer.querySelector("[data-drawing-stamp-controls]");
  if (!controls) return;
  const selected = stamps.find((stamp) =>
    stamp.id === state?.selectedStampId && Number(stamp.page || 1) === Number(state.page));
  controls.hidden = !editable || (!selected && !state?.stampMode);
  const hint = controls.querySelector("[data-drawing-stamp-hint]");
  hint.textContent = state?.stampMode
    ? "KAŞE MODU açık: çizime tıklayarak kaşe ekleyin. ESC ile kapatın."
    : "Kaşeyi sürükleyin; boyut ve açı için kontrolleri kullanın.";
  const size = controls.querySelector("[data-drawing-stamp-size]");
  const rotation = controls.querySelector("[data-drawing-stamp-rotation]");
  const deleteButton = controls.querySelector("[data-drawing-stamp-delete]");
  size.disabled = !selected;
  rotation.disabled = !selected;
  deleteButton.disabled = !selected;
  if (!selected) return;
  size.value = String(Math.round(Number(selected.width) * 100));
  rotation.value = String(Math.round(Number(selected.rotation || 0)));
  controls.querySelector("[data-drawing-stamp-size-value]").textContent = `${size.value}%`;
  controls.querySelector("[data-drawing-stamp-rotation-value]").textContent = `${rotation.value}°`;
}

function updateDrawingCropControls(viewer) {
  const state = drawingViewerStates.get(viewer);
  const toggle = viewer.querySelector("[data-drawing-crop-toggle]");
  const apply = viewer.querySelector("[data-drawing-crop-apply]");
  const reset = viewer.querySelector("[data-drawing-crop-reset]");
  const hint = viewer.querySelector("[data-drawing-crop-hint]");
  if (!toggle || !apply || !reset || !hint) return;
  toggle.disabled = !state?.blob;
  toggle.setAttribute("aria-pressed", String(Boolean(state?.cropMode)));
  toggle.classList.toggle("is-active", Boolean(state?.cropMode));
  toggle.textContent = state?.cropMode ? "Seçimi iptal et" : "Alan seç";
  apply.disabled = !state?.cropSelection;
  reset.disabled = !state?.hasCrop;
  hint.textContent = state?.cropMode
    ? "Kırpılacak bölgeyi sürükleyerek seçin. PDF'de her sayfa ayrı kırpılır."
    : state?.assetChanged
      ? "Kırpılmış kopya önizleniyor; isterseniz orijinal dosyaya dönebilirsiniz."
      : "Gereksiz bölümü seçip kırpın. PDF sayfalarını ayrı ayrı seçebilirsiniz; orijinal dosya korunur.";
}

function setDrawingCropMode(viewer, enabled) {
  const state = drawingViewerStates.get(viewer);
  if (!state || viewer.dataset.editable !== "true") return;
  state.cropMode = Boolean(enabled) && Boolean(state.blob);
  state.stampMode = false;
  state.panMode = false;
  state.cropStart = null;
  state.cropCurrent = null;
  state.cropPointerId = null;
  if (state.cropMode) state.cropSelection = null;
  applyDrawingTransform(viewer, state);
  drawDrawingOverlay(viewer);
  updateDrawingStampControls(viewer);
  updateDrawingCropControls(viewer);
}

async function cropRasterDrawing(blob, rect, mimeType) {
  const image = await createImageBitmap(blob);
  try {
    const sx = Math.floor(rect.x * image.width);
    const sy = Math.floor(rect.y * image.height);
    const right = Math.ceil((rect.x + rect.width) * image.width);
    const bottom = Math.ceil((rect.y + rect.height) * image.height);
    const width = Math.min(image.width - sx, right - sx);
    const height = Math.min(image.height - sy, bottom - sy);
    if (width < 1 || height < 1) throw new RangeError("Seçilen kırpma alanı görsel için çok küçük.");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: mimeType !== "image/jpeg" });
    context.drawImage(image, sx, sy, width, height, 0, 0, width, height);
    return await canvasToBlob(canvas, mimeType);
  } finally {
    image.close();
  }
}

async function cropPdfDrawing(blob, pageNumber, rect) {
  const [pdfLib, viewports] = await Promise.all([loadPdfLib(), getPdfPageViewports(blob)]);
  const pdfDocument = await pdfLib.PDFDocument.load(await blob.arrayBuffer());
  const viewport = viewports[pageNumber - 1];
  applyPdfPageCrop(pdfDocument, pageNumber, rect, viewport);
  return new Blob([await pdfDocument.save()], { type: "application/pdf" });
}

async function renderCurrentDrawingPage(viewer, state) {
  const contentNode = viewer.querySelector("[data-drawing-content]");
  if (state.mimeType === "application/pdf") {
    let canvas = contentNode.querySelector(".drawing-pdf-canvas");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "drawing-pdf-canvas";
      canvas.setAttribute("aria-label", `Teknik resim ${state.name}`);
      contentNode.replaceChildren(canvas);
    }
    state.numPages = await renderPdfPage(state.blob, state.page, canvas);
    state.page = Math.min(Math.max(1, state.page), state.numPages);
  } else {
    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = URL.createObjectURL(state.blob);
    const image = new Image();
    image.className = "drawing-image";
    image.alt = `Teknik resim: ${state.name}`;
    image.src = state.objectUrl;
    contentNode.replaceChildren(image);
    await image.decode();
    state.page = 1;
    state.numPages = 1;
  }
  viewer.dataset.activePage = String(state.page);
  updateDrawingPageControls(viewer, state);
  drawDrawingOverlay(viewer);
  drawDrawingStamps(viewer);
  applyDrawingTransform(viewer, state);
}

async function applyDrawingCrop(viewer) {
  const state = drawingViewerStates.get(viewer);
  const rect = state?.cropSelection;
  if (!state?.blob || !rect) return;
  if (rect.width < 0.01 || rect.height < 0.01) {
    throw new RangeError("Lütfen daha geniş bir kırpma alanı seçin.");
  }
  const pageNumber = state.page;
  const removedMarkers = readDrawingMarkers(viewer).filter((item) =>
    item.marker && Number(item.marker.page || 1) === pageNumber);
  const stamps = readDrawingStamps(viewer);
  const removedStamps = stamps.filter((stamp) => Number(stamp.page || 1) === pageNumber);
  const affectedEditors = [];
  for (const editor of dialog.querySelectorAll("[data-dimension-editor]")) {
    let marker;
    try {
      marker = editor.dataset.drawingMarker ? JSON.parse(editor.dataset.drawingMarker) : null;
    } catch (error) {
      throw new Error(`Ölçü işareti okunamadığı için kırpma tamamlanamadı: ${error.message}`);
    }
    if (marker && Number(marker.page || 1) === pageNumber) affectedEditors.push(editor);
  }
  if ((removedMarkers.length || removedStamps.length) && !window.confirm(
    `Sayfa ${pageNumber} kırpıldığında bu sayfadaki ${removedMarkers.length} ölçü işareti ve ${removedStamps.length} kaşe sıfırlanacak. Devam edilsin mi?`,
  )) return;

  const cropped = state.mimeType === "application/pdf"
    ? await cropPdfDrawing(state.blob, pageNumber, rect)
    : await cropRasterDrawing(state.blob, rect, state.mimeType);
  state.blob = cropped;
  state.assetChanged = true;
  state.hasCrop = true;
  state.assetId = "";
  const extension = state.sourceName.match(/\.[^.]+$/)?.[0] || "";
  state.name = `${state.sourceName.slice(0, state.sourceName.length - extension.length)}-kirpilmis${extension}`;
  state.cropSelection = null;
  state.cropMode = false;
  state.cropStart = null;
  state.cropCurrent = null;
  state.cropPointerId = null;

  for (const editor of affectedEditors) editor.dataset.drawingMarker = "";
  refreshEditorDrawing(viewer);
  writeDrawingStamps(viewer, stamps.filter((stamp) => Number(stamp.page || 1) !== pageNumber));
  await renderCurrentDrawingPage(viewer, state);
  updateDrawingCropControls(viewer);
  updateDrawingStampControls(viewer);
  showToast(`Sayfa ${pageNumber} kırpıldı; orijinal dosya korunuyor.`);
}

async function restoreOriginalDrawing(viewer) {
  const state = drawingViewerStates.get(viewer);
  if (!state?.hasCrop) return;
  state.blob = state.sourceBlob;
  state.mimeType = state.sourceMimeType;
  state.name = state.sourceName;
  state.assetId = state.sourceAssetId;
  state.assetChanged = false;
  state.hasCrop = false;
  state.cropMode = false;
  state.cropSelection = null;
  state.cropStart = null;
  state.cropCurrent = null;
  state.cropPointerId = null;
  viewer.dataset.assetId = state.sourceAssetId;
  viewer.dataset.originalAssetId = state.sourceAssetId;
  await renderCurrentDrawingPage(viewer, state);
  updateDrawingCropControls(viewer);
  showToast("Orijinal teknik resme dönüldü.");
}

function writeDrawingStamps(viewer, stamps) {
  viewer.dataset.stamps = JSON.stringify(stamps);
  drawDrawingStamps(viewer);
  updateDrawingStampControls(viewer);
}

function setDrawingStampMode(viewer, enabled) {
  const state = drawingViewerStates.get(viewer);
  if (!state || viewer.dataset.editable !== "true") return;
  state.stampMode = Boolean(enabled) && Boolean(state.blob);
  state.cropMode = false;
  state.panMode = false;
  state.selectedStampId = null;
  state.stampDrag = null;
  state.stampPlacementPoint = null;
  applyDrawingTransform(viewer, state);
  drawDrawingStamps(viewer);
  updateDrawingStampControls(viewer);
}

function addDrawingStamp(viewer, point) {
  const state = drawingViewerStates.get(viewer);
  if (!state) return;
  const stamp = {
    id: `stamp-${crypto.randomUUID()}`,
    page: state.page,
    x: point.x,
    y: point.y,
    width: 0.24,
    rotation: 0,
  };
  state.selectedStampId = stamp.id;
  writeDrawingStamps(viewer, [...readDrawingStamps(viewer), stamp]);
}

function updateSelectedDrawingStamp(viewer, property, value) {
  const state = drawingViewerStates.get(viewer);
  if (!state?.selectedStampId) return;
  const stamps = readDrawingStamps(viewer);
  const stamp = stamps.find((item) => item.id === state.selectedStampId);
  if (!stamp) return;
  stamp[property] = property === "width"
    ? Math.min(0.6, Math.max(0.08, Number(value) / 100))
    : Math.min(180, Math.max(-180, Number(value)));
  writeDrawingStamps(viewer, stamps);
}

function deleteSelectedDrawingStamp(viewer) {
  const state = drawingViewerStates.get(viewer);
  if (!state?.selectedStampId) return;
  writeDrawingStamps(viewer, readDrawingStamps(viewer).filter((stamp) => stamp.id !== state.selectedStampId));
  state.selectedStampId = null;
  updateDrawingStampControls(viewer);
}

function drawDrawingOverlay(viewer) {
  const overlay = viewer.querySelector("[data-drawing-overlay]");
  if (!overlay) return;
  overlay.replaceChildren();
  const contentBounds = viewer.querySelector("[data-drawing-content]").getBoundingClientRect();
  const viewBoxHeight = contentBounds.width ? contentBounds.height / contentBounds.width * 1000 : 1000;
  overlay.setAttribute("viewBox", `0 0 1000 ${viewBoxHeight}`);
  const page = Number(viewer.dataset.activePage || 1);
  const selectedId = viewer.querySelector("[data-drawing-characteristic]")?.value;
  const svgNamespace = "http://www.w3.org/2000/svg";
  const allMarkers = readDrawingMarkers(viewer);
  const state = drawingViewerStates.get(viewer);
  const dragStart = state?.dragStart;
  if (dragStart && viewer.dataset.editable === "true") {
    const selectedId = viewer.querySelector("[data-drawing-characteristic]")?.value;
    const selectedIndex = allMarkers.findIndex((item) => item.id === selectedId);
    const selected = allMarkers[selectedIndex];
    if (selected) {
      const markerShape = viewer.querySelector("[data-drawing-marker-shape]")?.value;
      allMarkers[selectedIndex] = {
        ...selected,
        marker: {
          x1: dragStart.x,
          y1: dragStart.y,
          x2: state.dragCurrent?.x ?? dragStart.x,
          y2: state.dragCurrent?.y ?? dragStart.y,
          page: state.page,
          shape: markerShape === "oval" ? "oval" : "line",
          ovality: Number(viewer.querySelector("[data-drawing-ovality]")?.value || 45) / 100,
        },
      };
    }
  }
  const markers = allMarkers
    .map((item, index) => ({ ...item, index }))
    .filter((item) => item.marker && Number(item.marker.page || 1) === page);
  markers.forEach((item) => {
    const marker = item.marker;
    const group = document.createElementNS(svgNamespace, "g");
    const number = item.index + 1;
    const active = viewer.dataset.editable === "true" && selectedId === item.id;
    group.setAttribute("class", `drawing-mark${active ? " is-active" : ""}`);
    if (marker.shape === "oval") {
      const ellipse = document.createElementNS(svgNamespace, "ellipse");
      const geometry = getOvalDrawingMarkerGeometry(marker, viewBoxHeight);
      ellipse.setAttribute("cx", String(geometry.cx));
      ellipse.setAttribute("cy", String(geometry.cy));
      ellipse.setAttribute("rx", String(geometry.rx));
      ellipse.setAttribute("ry", String(geometry.ry));
      ellipse.setAttribute("transform", `rotate(${geometry.rotation} ${geometry.cx} ${geometry.cy})`);
      ellipse.setAttribute("class", "drawing-mark-oval");
      group.append(ellipse);
    } else {
      const line = document.createElementNS(svgNamespace, "line");
      line.setAttribute("x1", String(Number(marker.x1) * 1000));
      line.setAttribute("y1", String(Number(marker.y1) * viewBoxHeight));
      line.setAttribute("x2", String(Number(marker.x2) * 1000));
      line.setAttribute("y2", String(Number(marker.y2) * viewBoxHeight));
      line.setAttribute("class", "drawing-mark-line");
      group.append(line);
    }
    const badge = document.createElementNS(svgNamespace, "circle");
    badge.setAttribute("cx", String((Number(marker.x1) + Number(marker.x2)) * 500));
    badge.setAttribute("cy", String((Number(marker.y1) + Number(marker.y2)) * viewBoxHeight / 2));
    badge.setAttribute("r", "17");
    badge.setAttribute("class", "drawing-mark-badge");
    group.append(badge);
    const label = document.createElementNS(svgNamespace, "text");
    label.setAttribute("x", badge.getAttribute("cx"));
    label.setAttribute("y", badge.getAttribute("cy"));
    label.setAttribute("class", "drawing-mark-label");
    label.textContent = String(number);
    group.append(label);
    overlay.append(group);
  });
  const cropSelection = state?.cropStart && state.cropCurrent
    ? getNormalizedCropRect(state.cropStart, state.cropCurrent)
    : state?.cropSelection;
  if (cropSelection) {
    const selection = document.createElementNS(svgNamespace, "rect");
    selection.setAttribute("x", String(cropSelection.x * 1000));
    selection.setAttribute("y", String(cropSelection.y * viewBoxHeight));
    selection.setAttribute("width", String(cropSelection.width * 1000));
    selection.setAttribute("height", String(cropSelection.height * viewBoxHeight));
    selection.setAttribute("class", "drawing-crop-selection");
    overlay.append(selection);
  }
}

function updateDrawingPageControls(viewer, state) {
  const controls = viewer.querySelector("[data-drawing-page-controls]");
  const label = viewer.querySelector("[data-drawing-page-label]");
  if (!controls || !label) return;
  controls.hidden = state.numPages <= 1;
  label.textContent = `Sayfa ${state.page} / ${state.numPages}`;
  viewer.querySelector('[data-drawing-page-step="-1"]').disabled = state.page <= 1;
  viewer.querySelector('[data-drawing-page-step="1"]').disabled = state.page >= state.numPages;
}

async function loadDrawingViewer(viewer, asset, page = 1, options = {}) {
  const previous = drawingViewerStates.get(viewer);
  if (previous?.objectUrl) URL.revokeObjectURL(previous.objectUrl);
  const mimeType = asset.mimeType || asset.blob.type;
  const sourceAsset = options.sourceAsset || asset;
  const state = {
    blob: asset.blob,
    mimeType,
    name: asset.name,
    assetId: asset.id || "",
    assetChanged: false,
    hasCrop: Boolean(asset.id && sourceAsset.id && asset.id !== sourceAsset.id),
    sourceBlob: sourceAsset.blob,
    sourceMimeType: sourceAsset.mimeType || sourceAsset.blob.type,
    sourceName: sourceAsset.name,
    sourceAssetId: sourceAsset.id || "",
    page,
    numPages: 1,
    objectUrl: null,
    zoom: 1,
    panX: 0,
    panY: 0,
    panMode: false,
    pointers: new Map(),
    pinch: null,
    dragStart: null,
    dragCurrent: null,
    pointerId: null,
    panStart: null,
    stampMode: false,
    selectedStampId: null,
    stampDrag: null,
    stampPlacementPoint: null,
    stampPointerId: null,
    cropMode: false,
    cropStart: null,
    cropCurrent: null,
    cropPointerId: null,
    cropSelection: null,
  };
  drawingViewerStates.set(viewer, state);
  const stage = viewer.querySelector("[data-drawing-stage]");
  const contentNode = viewer.querySelector("[data-drawing-content]");
  const emptyNode = viewer.querySelector("[data-drawing-empty]");
  const fileName = viewer.querySelector("[data-drawing-file-name]");
  stage.hidden = false;
  emptyNode.hidden = true;
  contentNode.replaceChildren();
  fileName.textContent = asset.name;

  if (mimeType === "application/pdf" || asset.name.toLowerCase().endsWith(".pdf")) {
    const canvas = document.createElement("canvas");
    canvas.className = "drawing-pdf-canvas";
    canvas.setAttribute("aria-label", `Teknik resim ${asset.name}`);
    contentNode.append(canvas);
    state.numPages = await renderPdfPage(asset.blob, page, canvas);
    state.page = Math.min(Math.max(1, page), state.numPages);
    viewer.dataset.activePage = String(state.page);
    updateDrawingPageControls(viewer, state);
  } else {
    const image = new Image();
    image.className = "drawing-image";
    image.alt = `Orijinal teknik resim: ${asset.name}`;
    state.objectUrl = URL.createObjectURL(asset.blob);
    image.src = state.objectUrl;
    contentNode.append(image);
    await image.decode();
    viewer.dataset.activePage = "1";
    updateDrawingPageControls(viewer, state);
  }
  drawDrawingOverlay(viewer);
  updateDrawingMarkerControls(viewer);
  drawDrawingStamps(viewer);
  configureDrawingInteraction(viewer);
  applyDrawingTransform(viewer, state);
  updateDrawingStampControls(viewer);
  const legend = viewer.closest(".drawing-panel")?.querySelector("[data-drawing-legend]");
  if (legend) legend.classList.toggle("is-drawing-ready", true);
}

async function mountDrawingViewers(root = document) {
  for (const viewer of root.querySelectorAll("[data-drawing-viewer]")) {
    if (drawingViewerStates.has(viewer) || !viewer.dataset.assetId) continue;
    try {
      const asset = await getDrawingAsset(viewer.dataset.assetId);
      if (!asset) throw new Error("Bu yedekte teknik resim dosyası bulunamadı.");
      const sourceId = viewer.dataset.originalAssetId;
      const sourceAsset = sourceId && sourceId !== asset.id ? await getDrawingAsset(sourceId) : asset;
      if (!sourceAsset) throw new Error("Orijinal teknik resim dosyası bulunamadı.");
      await loadDrawingViewer(viewer, asset, 1, { sourceAsset });
    } catch (error) {
      const emptyNode = viewer.querySelector("[data-drawing-empty]");
      emptyNode.hidden = false;
      emptyNode.textContent = `Teknik resim açılamadı: ${error.message}`;
      viewer.querySelector("[data-drawing-stage]").hidden = true;
      showToast(`Teknik resim açılamadı: ${error.message}`, true);
    }
  }
}

const MAX_DRAWING_ZOOM = 5;

function clampDrawingPan(state) {
  if (state.zoom <= 1) state.panMode = false;
  state.panX = Math.min(0, Math.max(1 - state.zoom, state.panX));
  state.panY = Math.min(0, Math.max(1 - state.zoom, state.panY));
}

function updateDrawingZoomControls(viewer, state) {
  const zoomOut = viewer.querySelector('[data-drawing-zoom="-1"]');
  const zoomIn = viewer.querySelector('[data-drawing-zoom="1"]');
  const zoomLevel = viewer.querySelector("[data-drawing-zoom-reset]");
  const panToggle = viewer.querySelector("[data-drawing-pan-toggle]");
  if (zoomOut) zoomOut.disabled = state.zoom <= 1;
  if (zoomIn) zoomIn.disabled = state.zoom >= MAX_DRAWING_ZOOM;
  if (zoomLevel) {
    zoomLevel.disabled = false;
    zoomLevel.textContent = `${Math.round(state.zoom * 100)}%`;
  }
  const stage = viewer.querySelector("[data-drawing-stage]");
  if (stage) {
    stage.dataset.panMode = String(state.panMode);
    stage.dataset.stampMode = String(state.stampMode);
    stage.dataset.cropMode = String(state.cropMode);
  }
  if (panToggle) {
    panToggle.disabled = state.zoom <= 1 || state.stampMode || state.cropMode;
    panToggle.setAttribute("aria-pressed", String(state.panMode));
    panToggle.classList.toggle("is-active", state.panMode);
  }
  updateDrawingStampControls(viewer);
  updateDrawingCropControls(viewer);
}

function applyDrawingTransform(viewer, state) {
  const surface = viewer.querySelector("[data-drawing-surface]");
  if (!surface) return;
  clampDrawingPan(state);
  surface.style.transform = `translate(${state.panX * 100}%, ${state.panY * 100}%) scale(${state.zoom})`;
  updateDrawingZoomControls(viewer, state);
}

function zoomDrawing(viewer, requestedZoom, clientX, clientY) {
  const state = drawingViewerStates.get(viewer);
  const stage = viewer.querySelector("[data-drawing-stage]");
  if (!state || !stage) return;
  const bounds = stage.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const nextZoom = Math.min(MAX_DRAWING_ZOOM, Math.max(1, requestedZoom));
  if (nextZoom === state.zoom) return;
  const focusX = clientX === undefined ? 0.5 : (clientX - bounds.left) / bounds.width;
  const focusY = clientY === undefined ? 0.5 : (clientY - bounds.top) / bounds.height;
  const ratio = nextZoom / state.zoom;
  state.panX = focusX - (focusX - state.panX) * ratio;
  state.panY = focusY - (focusY - state.panY) * ratio;
  state.zoom = nextZoom;
  applyDrawingTransform(viewer, state);
}

function drawingPoint(event, stage, state) {
  const bounds = stage.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, ((event.clientX - bounds.left) / bounds.width - state.panX) / state.zoom)),
    y: Math.min(1, Math.max(0, ((event.clientY - bounds.top) / bounds.height - state.panY) / state.zoom)),
  };
}

function configureDrawingInteraction(viewer) {
  const stage = viewer.querySelector("[data-drawing-stage]");
  if (!stage || stage.dataset.interactionReady) return;
  stage.dataset.interactionReady = "true";
  stage.addEventListener("pointerdown", (event) => {
    const state = drawingViewerStates.get(viewer);
    if (!state || stage.hidden) return;
    state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, type: event.pointerType });
    if (event.pointerType === "touch") event.preventDefault();
    stage.setPointerCapture(event.pointerId);

    const touchPointers = [...state.pointers.values()].filter((pointer) => pointer.type === "touch");
    if (touchPointers.length >= 2) {
      state.dragStart = null;
      state.dragCurrent = null;
      state.pointerId = null;
      state.cropStart = null;
      state.cropCurrent = null;
      state.cropPointerId = null;
      state.panStart = null;
      state.stampDrag = null;
      state.stampPlacementPoint = null;
      state.stampPointerId = null;
      const bounds = stage.getBoundingClientRect();
      const first = touchPointers[0];
      const second = touchPointers[1];
      const centerX = ((first.x + second.x) / 2 - bounds.left) / bounds.width;
      const centerY = ((first.y + second.y) / 2 - bounds.top) / bounds.height;
      state.pinch = {
        startDistance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
        startZoom: state.zoom,
        imageX: (centerX - state.panX) / state.zoom,
        imageY: (centerY - state.panY) / state.zoom,
      };
      drawDrawingOverlay(viewer);
      return;
    }

    const editable = viewer.dataset.editable === "true";
    if (editable && state.cropMode) {
      state.cropStart = drawingPoint(event, stage, state);
      state.cropCurrent = state.cropStart;
      state.cropPointerId = event.pointerId;
      event.preventDefault();
      drawDrawingOverlay(viewer);
      return;
    }
    const stampElement = event.target.closest("[data-stamp-id]");
    if (editable && stampElement) {
      const selectedStamp = readDrawingStamps(viewer).find((stamp) => stamp.id === stampElement.dataset.stampId);
      if (!selectedStamp) return;
      state.selectedStampId = selectedStamp.id;
      state.stampDrag = {
        pointerId: event.pointerId,
        startPoint: drawingPoint(event, stage, state),
        startX: Number(selectedStamp.x),
        startY: Number(selectedStamp.y),
      };
      state.stampPlacementPoint = null;
      state.stampPointerId = null;
      event.preventDefault();
      drawDrawingStamps(viewer);
      updateDrawingStampControls(viewer);
      return;
    }
    if (editable && state.stampMode) {
      state.selectedStampId = null;
      state.stampPlacementPoint = drawingPoint(event, stage, state);
      state.stampPointerId = event.pointerId;
      event.preventDefault();
      drawDrawingStamps(viewer);
      updateDrawingStampControls(viewer);
      return;
    }

    if (state.panMode && state.zoom > 1) {
      const bounds = stage.getBoundingClientRect();
      state.panStart = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        panX: state.panX,
        panY: state.panY,
        width: bounds.width,
        height: bounds.height,
      };
      event.preventDefault();
      return;
    }
    if (!editable) return;
    const selectedId = viewer.querySelector("[data-drawing-characteristic]")?.value;
    if (!selectedId) {
      showToast("Önce çizimde işaretlenecek ölçüyü seçin.", true);
      return;
    }
    event.preventDefault();
    state.dragStart = drawingPoint(event, stage, state);
    state.dragCurrent = state.dragStart;
    state.pointerId = event.pointerId;
    drawDrawingOverlay(viewer);
  });
  stage.addEventListener("pointermove", (event) => {
    const state = drawingViewerStates.get(viewer);
    if (!state) return;
    if (state.pointers.has(event.pointerId)) {
      state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, type: event.pointerType });
    }
    if (state.cropStart && state.cropPointerId === event.pointerId) {
      state.cropCurrent = drawingPoint(event, stage, state);
      drawDrawingOverlay(viewer);
      return;
    }
    if (state.pinch) {
      const touchPointers = [...state.pointers.values()].filter((pointer) => pointer.type === "touch");
      if (touchPointers.length < 2) return;
      const bounds = stage.getBoundingClientRect();
      const first = touchPointers[0];
      const second = touchPointers[1];
      const centerX = ((first.x + second.x) / 2 - bounds.left) / bounds.width;
      const centerY = ((first.y + second.y) / 2 - bounds.top) / bounds.height;
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      state.zoom = Math.min(MAX_DRAWING_ZOOM, Math.max(1, state.pinch.startZoom * distance / state.pinch.startDistance));
      state.panX = centerX - state.pinch.imageX * state.zoom;
      state.panY = centerY - state.pinch.imageY * state.zoom;
      applyDrawingTransform(viewer, state);
      return;
    }
    if (state.stampDrag?.pointerId === event.pointerId) {
      const point = drawingPoint(event, stage, state);
      const stamps = readDrawingStamps(viewer);
      const stamp = stamps.find((item) => item.id === state.selectedStampId);
      if (stamp) {
        stamp.x = Math.min(1, Math.max(0, state.stampDrag.startX + point.x - state.stampDrag.startPoint.x));
        stamp.y = Math.min(1, Math.max(0, state.stampDrag.startY + point.y - state.stampDrag.startPoint.y));
        writeDrawingStamps(viewer, stamps);
      }
      return;
    }
    if (state.panStart?.pointerId === event.pointerId) {
      state.panX = state.panStart.panX + (event.clientX - state.panStart.x) / state.panStart.width;
      state.panY = state.panStart.panY + (event.clientY - state.panStart.y) / state.panStart.height;
      applyDrawingTransform(viewer, state);
      return;
    }
    if (!state.dragStart || state.pointerId !== event.pointerId) return;
    state.dragCurrent = drawingPoint(event, stage, state);
    drawDrawingOverlay(viewer);
  });
  stage.addEventListener("pointerup", (event) => {
    const state = drawingViewerStates.get(viewer);
    if (!state) return;
    const wasPinching = Boolean(state.pinch);
    state.pointers.delete(event.pointerId);
    if (wasPinching) {
      if ([...state.pointers.values()].filter((pointer) => pointer.type === "touch").length < 2) state.pinch = null;
      return;
    }
    if (state.cropStart && state.cropPointerId === event.pointerId) {
      state.cropCurrent = drawingPoint(event, stage, state);
      state.cropSelection = getNormalizedCropRect(state.cropStart, state.cropCurrent);
      state.cropStart = null;
      state.cropCurrent = null;
      state.cropPointerId = null;
      state.cropMode = false;
      applyDrawingTransform(viewer, state);
      drawDrawingOverlay(viewer);
      updateDrawingCropControls(viewer);
      return;
    }
    if (state.panStart?.pointerId === event.pointerId) {
      state.panStart = null;
      return;
    }
    if (state.stampDrag?.pointerId === event.pointerId) {
      const point = drawingPoint(event, stage, state);
      const stamps = readDrawingStamps(viewer);
      const stamp = stamps.find((item) => item.id === state.selectedStampId);
      if (stamp) {
        stamp.x = Math.min(1, Math.max(0, state.stampDrag.startX + point.x - state.stampDrag.startPoint.x));
        stamp.y = Math.min(1, Math.max(0, state.stampDrag.startY + point.y - state.stampDrag.startPoint.y));
        writeDrawingStamps(viewer, stamps);
      }
      state.stampDrag = null;
      return;
    }
    if (state.stampPointerId === event.pointerId && state.stampPlacementPoint) {
      const point = drawingPoint(event, stage, state);
      state.stampPlacementPoint = null;
      state.stampPointerId = null;
      addDrawingStamp(viewer, point);
      return;
    }
    if (!state.dragStart || state.pointerId !== event.pointerId) return;
    const selectedId = viewer.querySelector("[data-drawing-characteristic]")?.value;
    const items = readDrawingMarkers(viewer);
    const selected = items.find((item) => item.id === selectedId);
    const end = drawingPoint(event, stage, state);
    state.dragCurrent = end;
    if (selected) {
      selected.marker = {
        x1: state.dragStart.x,
        y1: state.dragStart.y,
        x2: end.x,
        y2: end.y,
        page: state.page,
        shape: viewer.querySelector("[data-drawing-marker-shape]")?.value === "oval" ? "oval" : "line",
        ovality: Number(viewer.querySelector("[data-drawing-ovality]")?.value || 45) / 100,
      };
      const editor = [...dialog.querySelectorAll("[data-dimension-editor]")]
        .find((item) => item.dataset.dimensionKey === selectedId);
      if (editor) editor.dataset.drawingMarker = JSON.stringify(selected.marker);
      refreshEditorDrawing(viewer);
    }
    state.dragStart = null;
    state.dragCurrent = null;
    state.pointerId = null;
    drawDrawingOverlay(viewer);
  });
  stage.addEventListener("pointercancel", () => {
    const state = drawingViewerStates.get(viewer);
    if (!state) return;
    state.pointers.clear();
    state.pinch = null;
    state.dragStart = null;
    state.dragCurrent = null;
    state.pointerId = null;
    state.panStart = null;
    state.cropStart = null;
    state.cropCurrent = null;
    state.cropPointerId = null;
    state.stampDrag = null;
    state.stampPlacementPoint = null;
    state.stampPointerId = null;
    drawDrawingOverlay(viewer);
  });
  stage.addEventListener("wheel", (event) => {
    const state = drawingViewerStates.get(viewer);
    if (!state) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomDrawing(viewer, state.zoom * factor, event.clientX, event.clientY);
  }, { passive: false });
}

async function changeDrawingPage(viewer, step) {
  const state = drawingViewerStates.get(viewer);
  if (!state || state.mimeType !== "application/pdf") return;
  if (state.cropSelection) {
    showToast("Seçili kırpma alanını önce uygulayın veya temizleyin.", true);
    return;
  }
  const page = Math.min(state.numPages, Math.max(1, state.page + step));
  if (page === state.page) return;
  const canvas = viewer.querySelector(".drawing-pdf-canvas");
  try {
    await renderPdfPage(state.blob, page, canvas);
    state.page = page;
    viewer.dataset.activePage = String(page);
    updateDrawingPageControls(viewer, state);
    applyDrawingTransform(viewer, state);
    drawDrawingOverlay(viewer);
    state.selectedStampId = null;
    drawDrawingStamps(viewer);
    updateDrawingStampControls(viewer);
  } catch (error) {
    showToast(`PDF sayfası açılamadı: ${error.message}`, true);
  }
}

function loadPdfLib() {
  if (window.PDFLib?.PDFDocument) return Promise.resolve(window.PDFLib);
  if (!pdfLibPromise) {
    pdfLibPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/pdf-lib/pdf-lib.min.js";
      script.onload = () => window.PDFLib?.PDFDocument
        ? resolve(window.PDFLib)
        : reject(new Error("PDF dışa aktarma kütüphanesi yüklenemedi."));
      script.onerror = () => reject(new Error("PDF dışa aktarma kütüphanesi yüklenemedi."));
      document.head.append(script);
    }).catch((error) => {
      pdfLibPromise = null;
      throw error;
    });
  }
  return pdfLibPromise;
}

function canvasToBlob(canvas, mimeType) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Kaşeli görsel dosyası oluşturulamadı."));
    }, mimeType, mimeType === "image/jpeg" ? 0.95 : undefined);
  });
}

async function exportStampedDrawing(viewer) {
  const state = drawingViewerStates.get(viewer);
  const stamps = readDrawingStamps(viewer);
  if (!state?.blob || !stamps.length) throw new Error("Dışa aktarılacak kaşeli teknik resim bulunamadı.");

  const stampResponse = await fetch(STAMP_IMAGE_URL);
  if (!stampResponse.ok) throw new Error("Kaşe görseli yüklenemedi.");
  const stampBlob = await stampResponse.blob();
  const filename = `${state.name.replace(/\.[^.]+$/, "")}-kaseli`;
  if (state.mimeType === "application/pdf" || state.name.toLowerCase().endsWith(".pdf")) {
    const pdfLib = await loadPdfLib();
    const pdfDocument = await pdfLib.PDFDocument.load(await state.blob.arrayBuffer());
    const viewports = await getPdfPageViewports(state.blob);
    await applyStampsToPdf(
      pdfDocument,
      stamps,
      new Uint8Array(await stampBlob.arrayBuffer()),
      viewports,
      pdfLib.degrees,
      STAMP_ASPECT_RATIO,
    );
    const bytes = await pdfDocument.save();
    triggerDownload(new Blob([bytes], { type: "application/pdf" }), `${filename}.pdf`);
    return;
  }

  if (stamps.some((stamp) => Number(stamp.page || 1) !== 1)) {
    throw new RangeError("Görsel teknik resimde yalnızca ilk sayfaya kaşe eklenebilir.");
  }
  const [sourceImage, stampImage] = await Promise.all([
    createImageBitmap(state.blob),
    createImageBitmap(stampBlob),
  ]);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = sourceImage.width;
    canvas.height = sourceImage.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Görsel dışa aktarma tuvali açılamadı.");
    context.drawImage(sourceImage, 0, 0);
    stamps.forEach((stamp) => {
      const width = Number(stamp.width) * canvas.width;
      const height = width / STAMP_ASPECT_RATIO;
      context.save();
      context.translate(Number(stamp.x) * canvas.width, Number(stamp.y) * canvas.height);
      context.rotate(Number(stamp.rotation || 0) * Math.PI / 180);
      context.drawImage(stampImage, -width / 2, -height / 2, width, height);
      context.restore();
    });
    const mimeType = state.mimeType === "image/jpeg" ? "image/jpeg" : "image/png";
    const extension = mimeType === "image/jpeg" ? "jpg" : "png";
    triggerDownload(await canvasToBlob(canvas, mimeType), `${filename}.${extension}`);
  } finally {
    sourceImage.close();
    stampImage.close();
  }
}

function currentEditorDrawingItems() {
  return [...dialog.querySelectorAll("[data-dimension-editor]")].map((editor) => {
    let marker = null;
    try {
      marker = editor.dataset.drawingMarker ? JSON.parse(editor.dataset.drawingMarker) : null;
    } catch {
      marker = null;
    }
    return {
      id: editor.dataset.dimensionKey,
      name: editor.querySelector('[name="dimensionName"]').value.trim() || "Adsız ölçü",
      marker,
    };
  });
}

function refreshEditorDrawing(viewer = dialog.querySelector("[data-drawing-viewer]")) {
  if (!viewer) return;
  const items = currentEditorDrawingItems();
  const select = viewer.querySelector("[data-drawing-characteristic]");
  const selectedId = select?.value;
  viewer.dataset.markers = JSON.stringify(items);
  if (select) {
    select.innerHTML = items.map((item, index) =>
      `<option value="${escapeHtml(item.id)}">${index + 1}. ${escapeHtml(item.name)}</option>`).join("");
    if (items.some((item) => item.id === selectedId)) select.value = selectedId;
  }
  const legend = viewer.closest(".drawing-panel")?.querySelector("[data-drawing-legend]");
  if (legend) legend.outerHTML = renderDrawingLegend(items, true);
  drawDrawingOverlay(viewer);
}

function clearDrawingViewers(root) {
  root.querySelectorAll("[data-drawing-viewer]").forEach((viewer) => {
    const state = drawingViewerStates.get(viewer);
    if (state?.objectUrl) URL.revokeObjectURL(state.objectUrl);
    drawingViewerStates.delete(viewer);
  });
}

function completedRecords() {
  return database.records.filter((record) => record.status === "completed");
}

function resultBadge(result, status = "completed") {
  if (status === "draft") return '<span class="badge badge--draft">TASLAK</span>';
  return result === "RED"
    ? '<span class="badge badge--red">RED</span>'
    : '<span class="badge badge--accepted">KABUL</span>';
}

function getDueStatus(template) {
  const last = completedRecords()
    .filter((record) => record.templateId === template.id)
    .sort((a, b) => `${b.recordDate}T${b.recordTime}`.localeCompare(`${a.recordDate}T${a.recordTime}`))[0];
  if (!last) return { label: "Henüz kayıt yok", className: "due-time--overdue" };

  const dueAt = new Date(`${last.recordDate}T${last.recordTime || "00:00"}:00`);
  dueAt.setHours(dueAt.getHours() + 3);
  const minutesLeft = Math.floor((dueAt.getTime() - Date.now()) / 60000);
  if (minutesLeft < 0) return { label: `${Math.abs(minutesLeft)} dk gecikti`, className: "due-time--overdue" };
  if (minutesLeft <= 45) return { label: `${minutesLeft} dk kaldı`, className: "due-time--soon" };
  const hours = Math.floor(minutesLeft / 60);
  return { label: `${hours} sa ${minutesLeft % 60} dk`, className: "" };
}

function makeKpi(label, value, note, iconName, color, tint) {
  return `<article class="kpi-card" style="--kpi-color:${color};--kpi-tint:${tint};--kpi-orb:${tint}">
    <div class="kpi-top"><span>${escapeHtml(label)}</span><span class="kpi-icon">${icon(iconName)}</span></div>
    <div class="kpi-value">${escapeHtml(value)}</div><div class="kpi-note">${escapeHtml(note)}</div>
  </article>`;
}

function trendSvg(template) {
  const characteristic = template?.characteristics?.[0];
  const points = completedRecords()
    .filter((record) => record.templateId === template?.id)
    .sort((a, b) => `${a.recordDate}T${a.recordTime}`.localeCompare(`${b.recordDate}T${b.recordTime}`))
    .slice(-10)
    .map((record) => {
      const measurement = record.measurements?.find((item) => item.characteristicId === characteristic?.id);
      return measurement?.values?.[0] == null ? null : { value: Number(measurement.values[0]), date: record.recordDate };
    })
    .filter(Boolean);

  if (points.length < 2) {
    return '<div class="empty-state">Trend grafiği için en az iki ölçüm kaydı gerekli.</div>';
  }

  const lower = Number(characteristic.lowerLimit);
  const upper = Number(characteristic.upperLimit);
  const values = [...points.map((point) => point.value), lower, upper];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const x = (index) => 28 + index * (440 / Math.max(1, points.length - 1));
  const y = (value) => 150 - ((value - min) / range) * 112;
  const line = points.map((point, index) => `${x(index)},${y(point.value)}`).join(" ");
  const lowerY = y(lower);
  const upperY = y(upper);
  const markers = points.map((point, index) =>
    `<circle class="chart-point" cx="${x(index)}" cy="${y(point.value)}" r="3.7"><title>${escapeHtml(formatDate(point.date))}: ${escapeHtml(formatNumber(point.value))}</title></circle>`).join("");
  const labels = points.map((point, index) =>
    index === 0 || index === points.length - 1 || index % 3 === 0
      ? `<text class="chart-label" x="${x(index)}" y="172" text-anchor="middle">${escapeHtml(point.date.slice(5).replace("-", "."))}</text>`
      : "").join("");

  return `<svg class="trend-chart" viewBox="0 0 500 182" role="img" aria-label="Son ölçümlerin trend grafiği">
    <line class="chart-grid" x1="20" y1="38" x2="480" y2="38"/><line class="chart-grid" x1="20" y1="94" x2="480" y2="94"/><line class="chart-grid" x1="20" y1="150" x2="480" y2="150"/>
    <line class="chart-limit" x1="20" y1="${upperY}" x2="480" y2="${upperY}"/><line class="chart-limit" x1="20" y1="${lowerY}" x2="480" y2="${lowerY}"/>
    <polyline class="chart-line" points="${line}"/>${markers}${labels}
  </svg>`;
}

function renderSevenDayBars() {
  const days = Array.from({ length: 7 }, (_, index) => {
    const offset = index - 6;
    const date = localDate(offset);
    const rows = completedRecords().filter((record) => record.recordDate === date);
    return { date, label: formatDate(date).split(" ")[0], accepted: rows.filter((record) => record.overallResult === "KABUL").length, rejected: rows.filter((record) => record.overallResult === "RED").length };
  });
  const maximum = Math.max(1, ...days.map((day) => day.accepted + day.rejected));
  return days.map((day) => {
    const acceptedHeight = day.accepted ? Math.max(10, (day.accepted / maximum) * 100) : 2;
    const rejectedHeight = day.rejected ? Math.max(10, (day.rejected / maximum) * 100) : 2;
    return `<div class="day-column" title="${escapeHtml(day.date)}: ${day.accepted} KABUL, ${day.rejected} RED">
      <div class="day-bars"><span class="day-bar" style="height:${acceptedHeight}%"></span><span class="day-bar day-bar--red" style="height:${rejectedHeight}%"></span></div>
      <span class="day-label">${escapeHtml(day.label)}</span>
    </div>`;
  }).join("");
}

function renderRecentRows(records) {
  if (!records.length) return '<div class="empty-state">Henüz kontrol kaydı yok.</div>';
  return records.slice(0, 5).map((record) => {
    const template = templateForRecord(record);
    return `<button class="recent-row button-reset" data-action="view-record" data-id="${escapeHtml(record.id)}">
      <span class="recent-part"><strong>${escapeHtml(templateReferenceCode(template))} · ${escapeHtml(template?.partName || "")}</strong><small>${escapeHtml(formatDate(record.recordDate))} · ${escapeHtml(record.recordTime)} · Lot ${escapeHtml(record.productionLot || "—")}</small></span>
      ${resultBadge(record.overallResult, record.status)}
    </button>`;
  }).join("");
}

function renderDashboard() {
  const records = completedRecords();
  const today = records.filter((record) => record.recordDate === localDate());
  const accepted = records.filter((record) => record.overallResult === "KABUL").length;
  const rejected = records.filter((record) => record.overallResult === "RED").length;
  const acceptance = records.length ? Math.round((accepted / records.length) * 100) : 100;
  const outOfSpec = records.filter((record) => record.measurements?.some((measurement) => measurement.status === "NOK")).length;
  const drafts = database.records.filter((record) => record.status === "draft").length;
  const recent = [...records].sort((a, b) => `${b.recordDate}T${b.recordTime}`.localeCompare(`${a.recordDate}T${a.recordTime}`));
  const firstTemplate = database.templates[0];
  const dueRows = database.templates.slice(0, 4).map((template) => {
    const due = getDueStatus(template);
    return `<div class="due-row">
      <span class="due-part"><strong>${escapeHtml(templateReferenceCode(template))} · ${escapeHtml(template.partName)}</strong><small>${escapeHtml(template.customer)} · ${escapeHtml(template.operation)}</small></span>
      <span class="due-time ${due.className}">${escapeHtml(due.label)}</span>
    </div>`;
  }).join("") || '<div class="empty-state">Aktif referans bulunamadı.</div>';

  return `<section class="page-heading">
    <div><div class="eyebrow">B.R Levent Plastik · KLT-F24</div><h1>Seribaşı / üretimbaşı kontrol</h1><p>Üretim kalitesini takip edin, ölçümleri kaydedin ve proses sapmalarını erken görün.</p></div>
    <div class="heading-actions">
      <button class="button button--secondary" data-action="new-template">${icon("plus")} Yeni referans</button>
      <button class="button" data-action="start-control" data-id="${escapeHtml(firstTemplate?.id || "")}" ${firstTemplate ? "" : "disabled"}>${icon("play")} Yeni kontrol</button>
    </div>
  </section>
  <section class="kpi-grid" aria-label="Özet göstergeler">
    ${makeKpi("Bugünkü kontroller", today.length, `${records.length} tamamlanmış kayıt`, "clipboard", "#3478f6", "#edf4ff")}
    ${makeKpi("Kabul oranı", `${acceptance}%`, `${accepted} KABUL · ${rejected} RED`, "check", "#15956e", "#e9f7f1")}
    ${makeKpi("Limit dışı kayıt", outOfSpec, "Ölçü sapması bulunan kontroller", "chart", "#d54d5c", "#fff0f1")}
    ${makeKpi("Bekleyen taslak", drafts, drafts ? "Devam edilmeyi bekliyor" : "Açık taslak bulunmuyor", "file", "#bc7b18", "#fff5e3")}
  </section>
  <section class="dashboard-grid">
    <article class="panel">
      <div class="panel-header"><div><h2 class="panel-title">Ölçüm trendi</h2><p class="panel-subtitle">${escapeHtml(firstTemplate ? templateReferenceCode(firstTemplate) : "Referans yok")} · Son kontrollerde ilk ölçü</p></div><button class="panel-action" data-page="records">Kayıtlara git →</button></div>
      <div class="trend-wrap">${trendSvg(firstTemplate)}</div>
      <div class="chart-legend"><span class="legend-item"><i class="legend-dot"></i> Ölçüm</span><span class="legend-item"><i class="legend-dash"></i> Minimum / maksimum</span></div>
    </article>
    <article class="panel">
      <div class="panel-header"><div><h2 class="panel-title">Son 7 gün</h2><p class="panel-subtitle">Vardiya kontrol sonuçları</p></div></div>
      <div class="day-chart">${renderSevenDayBars()}</div>
      <div class="chart-legend"><span class="legend-item"><i class="legend-square"></i> KABUL</span><span class="legend-item"><i class="legend-square legend-square--red"></i> RED</span></div>
    </article>
  </section>
  <section class="dashboard-grid dashboard-grid--lower">
    <article class="panel">
      <div class="panel-header"><div><h2 class="panel-title">Kontrol zamanı yaklaşan referanslar</h2><p class="panel-subtitle">Son kontrol zamanına göre takip</p></div><button class="panel-action" data-page="references">Tüm referanslar →</button></div>
      <div class="due-list">${dueRows}</div>
    </article>
    <article class="panel">
      <div class="panel-header"><div><h2 class="panel-title">Son kayıtlar</h2><p class="panel-subtitle">En son tamamlanan kontroller</p></div><button class="panel-action" data-page="records">Tümü →</button></div>
      <div class="recent-list">${renderRecentRows(recent)}</div>
    </article>
  </section>`;
}

function renderOperatorDashboard() {
  const cards = database.templates.map((template) => `<article class="operator-part-card">
    <div class="operator-part-heading"><span class="operator-part-mark">${icon("box")}</span><div><small>${escapeHtml(template.customer)}</small><h2>${escapeHtml(templateReferenceCode(template))}</h2><strong>${escapeHtml(template.partName)}</strong></div></div>
    <p>${escapeHtml(template.operation || "Operasyon belirtilmemiş")}</p>
    <div class="operator-part-meta"><span>${template.characteristics.length} ölçüm noktası</span><span>Rev. ${escapeHtml(template.revision)}</span></div>
    <button class="button operator-start-button" type="button" data-action="start-control" data-id="${escapeHtml(template.id)}">${icon("play")} Kontrole başla</button>
  </article>`).join("");
  return `<section class="operator-home">
    <header class="operator-welcome"><div class="eyebrow">Üretim kalite kontrolü</div><h1>Merhaba, ${escapeHtml(currentUser.displayName)}</h1><p>Kontrol edeceğiniz parçayı seçerek başlayın.</p></header>
    <section class="operator-part-grid" aria-label="Kontrol edilebilir parçalar">${cards || '<div class="empty-state">Henüz kontrol edilebilir parça tanımlanmamış. Yöneticinizden destek isteyin.</div>'}</section>
  </section>`;
}

function renderReferences() {
  const cards = database.templates.map((template) => {
    const records = completedRecords().filter((record) => record.templateId === template.id);
    const last = [...records].sort((a, b) => `${b.recordDate}T${b.recordTime}`.localeCompare(`${a.recordDate}T${a.recordTime}`))[0];
    const due = getDueStatus(template);
    const searchable = `${template.customer} ${template.moldNo || ""} ${template.partNo} ${template.partName} ${template.material}`.toLocaleLowerCase("tr");
    return `<article class="reference-card" data-search="${escapeHtml(searchable)}">
      <div class="reference-top"><div><div class="customer-label">${escapeHtml(template.customer)}</div><h2 class="reference-title">${escapeHtml(templateReferenceCode(template))} · ${escapeHtml(template.partName)}</h2></div><span class="due-time ${due.className}">${escapeHtml(due.label)}</span></div>
      <p class="reference-description">${escapeHtml(template.operation)} · ${escapeHtml(template.material)}</p>
      <div class="reference-meta"><span class="meta-chip">${template.characteristics.length} ölçü</span><span class="meta-chip">${records.length} kayıt</span><span class="meta-chip">Rev. ${escapeHtml(template.revision)}</span></div>
      <div class="reference-footer"><small>Son kontrol: ${last ? `${escapeHtml(formatDate(last.recordDate))} · ${escapeHtml(last.overallResult)}` : "Henüz kayıt yok"}</small>
        <div class="card-actions"><button class="button button--secondary button--small" data-action="edit-template" data-id="${escapeHtml(template.id)}" aria-label="Şablonu düzenle">${icon("edit")}</button><button class="button button--small" data-action="open-reference" data-id="${escapeHtml(template.id)}">Detay ${icon("arrow")}</button></div>
      </div>
    </article>`;
  }).join("");

  return `<section class="page-heading"><div><div class="eyebrow">Referans yönetimi</div><h1>Parça referansları</h1><p>Kontrol planlarını, ölçüm limitlerini ve üretim referanslarını yönetin.</p></div><div class="heading-actions"><button class="button" data-action="new-template">${icon("plus")} Yeni referans</button></div></section>
    <div class="filter-bar"><div class="field field--wide"><label for="reference-search">Referans ara</label><input class="control" id="reference-search" type="search" placeholder="Kalıp no, parça no, adı veya müşteri..."></div><span class="filter-count" id="reference-filter-count">${database.templates.length} aktif referans</span></div>
    <section class="reference-grid" id="reference-grid">${cards || '<div class="empty-state">Henüz referans yok. Yeni referans oluşturarak başlayın.</div>'}</section>`;
}

function renderRecords() {
  const records = [...database.records].sort((a, b) => `${b.recordDate}T${b.recordTime}`.localeCompare(`${a.recordDate}T${a.recordTime}`));
  const rows = records.map((record) => {
    const template = templateForRecord(record);
    const searchable = `${template?.moldNo || ""} ${template?.partNo || ""} ${template?.partName || ""} ${record.productionLot} ${record.operatorName} ${record.inspectorName}`.toLocaleLowerCase("tr");
    return `<tr data-record-row data-search="${escapeHtml(searchable)}" data-shift="${escapeHtml(record.shift)}" data-result="${escapeHtml(record.overallResult)}">
      <td class="primary-cell">${escapeHtml(formatDate(record.recordDate))}<br><span style="color:var(--muted);font-size:9px;font-weight:500">${escapeHtml(record.recordTime)}</span></td>
      <td><span class="primary-cell">${escapeHtml(templateReferenceCode(template))}</span><br>${escapeHtml(template?.partName || "")}</td>
      <td>${escapeHtml(record.productionLot || "—")}</td><td>${escapeHtml(record.shift)} vardiyası</td>
      <td>${escapeHtml(record.operatorName || "—")}</td><td>${escapeHtml(record.controlType || "—")}</td>
      <td>${resultBadge(record.overallResult, record.status)}</td>
      <td><button class="button button--secondary button--small" data-action="view-record" data-id="${escapeHtml(record.id)}">İncele</button></td>
    </tr>`;
  }).join("");
  const accepted = completedRecords().filter((record) => record.overallResult === "KABUL").length;
  const rejected = completedRecords().filter((record) => record.overallResult === "RED").length;

  return `<section class="page-heading"><div><div class="eyebrow">Üretim kalite geçmişi</div><h1>Kontrol kayıtları</h1><p>Kontrol sonuçlarını lot, vardiya ve parça bilgisine göre arayın.</p></div><div class="heading-actions"><button class="button" data-action="start-control" data-id="${escapeHtml(database.templates[0]?.id || "")}" ${database.templates.length ? "" : "disabled"}>${icon("plus")} Kontrol başlat</button></div></section>
    <div class="summary-strip"><span class="summary-pill">Toplam <strong>${records.length}</strong></span><span class="summary-pill">KABUL <strong>${accepted}</strong></span><span class="summary-pill">RED <strong>${rejected}</strong></span></div>
    <div class="filter-bar" id="records-filters">
      <div class="field field--wide"><label for="record-search">Kayıt ara</label><input class="control" id="record-search" type="search" placeholder="Parça, lot, operatör..."></div>
      <div class="field"><label for="record-shift">Vardiya</label><select class="control" id="record-shift"><option value="">Tüm vardiyalar</option><option>A</option><option>B</option><option>C</option></select></div>
      <div class="field"><label for="record-result">Sonuç</label><select class="control" id="record-result"><option value="">Tüm sonuçlar</option><option value="KABUL">KABUL</option><option value="RED">RED</option></select></div>
      <span class="filter-count" id="record-filter-count">${records.length} kayıt</span>
    </div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Tarih / Saat</th><th>Parça</th><th>Üretim lotu</th><th>Vardiya</th><th>Operatör</th><th>Kontrol türü</th><th>Sonuç</th><th></th></tr></thead><tbody>${rows || '<tr><td class="table-empty" colspan="8">Kayıt bulunamadı.</td></tr>'}</tbody></table></div>`;
}

function renderReferenceDetail(templateId) {
  const template = getTemplate(templateId);
  if (!template) return `<section class="page-heading"><div><h1>Referans bulunamadı</h1><p>Bu parça referansı kaldırılmış olabilir.</p></div><button class="button button--secondary" data-page="references">Referanslara dön</button></section>`;
  const records = completedRecords().filter((record) => record.templateId === template.id)
    .sort((a, b) => `${b.recordDate}T${b.recordTime}`.localeCompare(`${a.recordDate}T${a.recordTime}`));
  const dimensions = template.characteristics.map((characteristic, index) => `<div class="dimension-row">
    <span class="drawing-number drawing-number--${index % 6}">${index + 1}</span>
    <span class="dimension-row-copy"><strong>${escapeHtml(characteristic.name)}</strong><small>${escapeHtml(characteristic.method || "Ölçüm metodu belirtilmemiş")} · ${characteristic.eyeCount} göz</small></span>
    <span class="meta-chip">Minimum ${escapeHtml(formatNumber(characteristic.lowerLimit))} · Maksimum ${escapeHtml(formatNumber(characteristic.upperLimit))}</span>
  </div>`).join("");
  const historyRows = records.slice(0, 10).map((record) => `<tr><td>${escapeHtml(formatDate(record.recordDate))} · ${escapeHtml(record.recordTime)}</td><td>${escapeHtml(record.productionLot)}</td><td>${escapeHtml(record.operatorName)}</td><td>${escapeHtml(record.shift)}</td><td>${resultBadge(record.overallResult)}</td><td><button class="button button--secondary button--small" data-action="view-record" data-id="${escapeHtml(record.id)}">İncele</button></td></tr>`).join("");
  const drawingItems = template.characteristics.map((characteristic) => ({
    id: characteristic.id,
    name: characteristic.name,
    marker: characteristic.drawingMarker || null,
  }));

  return `<section class="page-heading"><div><div class="eyebrow">${escapeHtml(template.customer)} · Rev ${escapeHtml(template.revision)}</div><h1>${escapeHtml(templateReferenceCode(template))} · ${escapeHtml(template.partName)}</h1><p>${escapeHtml(template.operation)} · ${escapeHtml(template.material)}</p></div><div class="heading-actions"><button class="button button--secondary" data-action="edit-template" data-id="${escapeHtml(template.id)}">${icon("edit")} Düzenle</button><button class="button" data-action="start-control" data-id="${escapeHtml(template.id)}">${icon("play")} Kontrol başlat</button></div></section>
    <div class="detail-layout">
      <section class="panel"><div class="panel-header"><div><h2 class="panel-title">Parça bilgileri</h2><p class="panel-subtitle">Kontrol planı özeti</p></div></div>
        <div class="detail-info"><div class="info-row"><small>Müşteri</small><strong>${escapeHtml(template.customer)}</strong></div><div class="info-row"><small>Kalıp No</small><strong>${escapeHtml(template.moldNo || "—")}</strong></div><div class="info-row"><small>Fonksiyonel sınıf</small><strong>${escapeHtml(template.functionalClass || "—")}</strong></div><div class="info-row"><small>Operasyon</small><strong>${escapeHtml(template.operation || "—")}</strong></div><div class="info-row"><small>Malzeme</small><strong>${escapeHtml(template.material || "—")}</strong></div><div class="info-row"><small>Görsel kriter</small><strong>${escapeHtml(template.visualCriteria || "Belirtilmemiş")}</strong></div></div>
      </section>
      <section class="panel"><div class="panel-header"><div><h2 class="panel-title">Teknik resim</h2><p class="panel-subtitle">${template.characteristics.length} ölçü · numaralı çizgiler ölçüm alanlarını gösterir</p></div></div>
        ${renderDrawingPanel(template.drawingAssetId, drawingItems, { stamps: template.stamps || [], emptyMessage: "Gerçek teknik resim henüz eklenmemiş. Referansı düzenleyip PNG, JPG veya PDF dosyasını yükleyin." })}
        <div class="reference-dimensions">${dimensions || '<div class="empty-state">Ölçü tanımlanmamış.</div>'}</div>
      </section>
    </div>
    <section class="panel" style="margin-top:14px"><div class="panel-header"><div><h2 class="panel-title">Geçmiş kontrol kayıtları</h2><p class="panel-subtitle">${records.length} tamamlanmış kayıt</p></div></div>
      <div class="table-wrap" style="box-shadow:none"><table class="data-table"><thead><tr><th>Tarih</th><th>Lot</th><th>Operatör</th><th>Vardiya</th><th>Sonuç</th><th></th></tr></thead><tbody>${historyRows || '<tr><td colspan="6" class="table-empty">Bu referans için kayıt yok.</td></tr>'}</tbody></table></div>
    </section>
    <button class="button button--quiet" style="margin-top:15px" data-page="references">← Referanslara dön</button>`;
}

function renderExport() {
  const templateOptions = database.templates.map((template) => `<option value="${escapeHtml(template.id)}">${escapeHtml(templateReferenceCode(template))} · ${escapeHtml(template.partName)}</option>`).join("");
  return `<section class="page-heading"><div><div class="eyebrow">Raporlama</div><h1>Kayıtları dışa aktar</h1><p>Excel (.xlsx) seçili D0CW1046 kayıtlarını orijinal forma yerleştirir; sayfa düzeni, logolar ve çizimler korunur. CSV yalnızca veri tablosudur. Ölçüler şablondaki adlarına göre ilgili sütunlara aktarılır; kaydı olmayan ölçüler boş kalır. İlk ölçünün limitleri -0,3/+0,3 ayarlanır. Excel şablonunun diğer sayfaları ve kaynak dosyanız korunur; uygulamada kaydı tutulmayan Kırma/Granül alanı boş kalır. Veriler internet üzerinden gönderilmez.</p></div></section>
    <section class="panel">
      <div class="form-section"><h2 class="form-section-title"><span>1</span> Aktarım kapsamı</h2>
        <div class="form-grid form-grid--three">
          <div class="field"><label for="export-template">Referans</label><select class="control" id="export-template"><option value="">Tüm referanslar</option>${templateOptions}</select></div>
          <div class="field"><label for="export-from">Başlangıç tarihi</label><input class="control" id="export-from" type="date"></div>
          <div class="field"><label for="export-to">Bitiş tarihi</label><input class="control" id="export-to" type="date"></div>
          <div class="field"><label for="export-lot">Üretim lotu</label><input class="control" id="export-lot" placeholder="Örn. LOT-2407"></div>
          <div class="field"><label for="export-shift">Vardiya</label><select class="control" id="export-shift"><option value="">Tüm vardiyalar</option><option>A</option><option>B</option><option>C</option></select></div>
          <div class="field"><label for="export-result">Sonuç</label><select class="control" id="export-result"><option value="">Tüm sonuçlar</option><option>KABUL</option><option>RED</option></select></div>
        </div>
      </div>
      <hr class="form-divider">
      <div class="panel-header"><div><h2 class="panel-title">Dışa aktarma önizlemesi</h2><p class="panel-subtitle" id="export-summary">Tüm tamamlanmış kayıtlar listeleniyor.</p></div><div class="export-actions"><button class="button button--secondary" data-action="export-csv">CSV indir</button><button class="button" data-action="export-xlsx">${icon("download")} Excel (.xlsx) indir</button></div></div>
      <div class="table-wrap" style="box-shadow:none"><table class="data-table"><thead><tr><th>Tarih</th><th>Parça</th><th>Lot</th><th>Vardiya</th><th>Operatör</th><th>Sonuç</th></tr></thead><tbody id="export-preview"></tbody></table></div>
    </section>`;
}

function renderMasterList(category, title) {
  const rows = database.masters[category].map((name, index) => `<div class="master-row"><span>${escapeHtml(name)}</span><button type="button" data-action="remove-master" data-category="${category}" data-index="${index}" aria-label="${escapeHtml(name)} kaldır">×</button></div>`).join("");
  return `<section class="settings-card"><h2>${title}</h2><p>Yeni kişi ekleyebilir veya listeden kaldırabilirsiniz.</p>
    <form class="master-form" data-master-form="${category}"><input class="control" name="name" required placeholder="Ad soyad"><button class="button button--small" type="submit">${icon("plus")} Ekle</button></form>
    <div class="master-list">${rows || '<div class="empty-state">Liste boş.</div>'}</div>
  </section>`;
}

function renderAdmin() {
  const audit = (database.auditLogs || []).slice(-8).reverse().map((entry) => `<div class="audit-row"><span class="audit-dot"></span><span><strong>${escapeHtml(entry.action)}</strong> · ${escapeHtml(entry.detail)}<br><small>${escapeHtml(entry.time)}</small></span></div>`).join("");
  const users = userAccounts === null
    ? '<div class="empty-state">Kullanıcılar yükleniyor...</div>'
    : userAccounts.map((user) => `<div class="user-row"><div><strong>${escapeHtml(user.displayName)}</strong><small>${escapeHtml(user.username)} · ${user.role === "admin" ? "Yönetici" : "Prosesçi"}</small></div><button class="button button--secondary button--small" type="button" data-action="delete-user" data-id="${escapeHtml(user.id)}" ${user.id === currentUser.id ? "disabled" : ""}>Kaldır</button></div>`).join("") || '<div class="empty-state">Henüz başka kullanıcı yok.</div>';
  const legacyNotice = legacyDatabase
    ? `<section class="settings-card legacy-migration-card"><h2>Eski tarayıcı verileri bulundu</h2><p>${legacyDatabase.templates.length} referans ve ${legacyDatabase.records.length} kontrol kaydı bu bilgisayarın önceki tarayıcı depolamasında duruyor. Sunucuya aktarılana kadar eski kayıtları silmeyin.</p><button class="button" type="button" data-action="migrate-legacy">${icon("download")} Sunucuya güvenle aktar</button></section>`
    : "";
  return `<section class="page-heading"><div><div class="eyebrow">Sistem</div><h1>Yönetim ve ayarlar</h1><p>Merkezi referansları, kullanıcı hesaplarını ve sistem ayarlarını yönetin.</p></div></section>
    <div class="settings-grid">
      <section class="settings-card"><h2>Görünüm teması</h2><p>Arayüzün açık veya koyu görünümünü seçin.</p><div class="heading-actions"><button class="button ${database.theme === "light" ? "" : "button--secondary"}" data-action="set-theme" data-theme="light">${icon("sun")} Açık</button><button class="button ${database.theme === "dark" ? "" : "button--secondary"}" data-action="set-theme" data-theme="dark">${icon("moon")} Koyu</button></div></section>
      <section class="settings-card"><h2>Yedekleme</h2><p>Merkezi referansları, çizimleri ve kontrol kayıtlarını JSON dosyasına yedekleyin veya geri yükleyin.</p><div class="backup-actions"><button class="button button--secondary" data-action="backup-export">${icon("download")} Yedek indir</button><button class="button button--secondary" data-action="backup-import">${icon("file")} Yedek yükle</button></div><p class="small-note">Veriler bu PC’deki SQLite veritabanında tutulur; yedekleri güvenli bir konumda saklayın.</p></section>
      <section class="settings-card"><h2>Yönetici giriş bilgileri</h2><p>Kullanıcı adınızı ve şifrenizi buradan değiştirebilirsiniz.</p>
        ${currentUser.mustChangePassword ? '<div class="callout legacy-summary">Varsayılan şifre yalnızca bu PC’den kullanılabilir. Tabletten giriş için önce burada değiştirin.</div>' : ""}
        <form class="user-form" id="credential-form">
          <div class="field"><label for="credential-username">Kullanıcı adı</label><input class="control" id="credential-username" name="username" required minlength="3" maxlength="32" value="${escapeHtml(currentUser.username)}" autocomplete="username"></div>
          <div class="field"><label for="credential-current-password">Mevcut şifre</label><input class="control" id="credential-current-password" name="currentPassword" type="password" required autocomplete="current-password"></div>
          <div class="field"><label for="credential-new-password">Yeni şifre (en az 8 karakter)</label><input class="control" id="credential-new-password" name="password" type="password" required minlength="8" autocomplete="new-password"></div>
          <div class="field"><label for="credential-confirm-password">Yeni şifre tekrar</label><input class="control" id="credential-confirm-password" name="confirmPassword" type="password" required minlength="8" autocomplete="new-password"></div>
          <button class="button" type="submit">${icon("check")} Giriş bilgilerini güncelle</button>
        </form>
      </section>
      <section class="settings-card"><h2>Kullanıcı hesapları</h2><p>Yönetici veya prosesçi hesabı ekleyin. Prosesçi hesabı yalnızca referansları görüntüleyip yeni kontrol kaydı oluşturabilir.</p>
        <form class="user-form" id="user-form">
          <div class="field"><label for="user-username">Kullanıcı adı</label><input class="control" id="user-username" name="username" required minlength="3" maxlength="32" autocomplete="off"></div>
          <div class="field"><label for="user-role">Rol</label><select class="control" id="user-role" name="role"><option value="operator">Prosesçi</option><option value="admin">Yönetici</option></select></div>
          <div class="field"><label for="user-password">İlk şifre (en az 8 karakter)</label><input class="control" id="user-password" name="password" type="password" required minlength="8" autocomplete="new-password"></div>
          <button class="button" type="submit">${icon("plus")} Hesap oluştur</button>
        </form>
        <div class="user-list">${users}</div>
      </section>
      ${renderMasterList("operators", "Operatörler")}
      ${renderMasterList("inspectors", "Kontrol edenler")}
      <section class="settings-card"><h2>Son işlemler</h2><p>Merkezi sistemdeki son işlemler.</p><div class="audit-list">${audit || '<div class="empty-state">Henüz yeni işlem yapılmadı.</div>'}</div></section>
      ${legacyNotice}
    </div>`;
}

function pageName(page) {
  return ({
    dashboard: "Genel Bakış",
    references: "Parça Referansları",
    records: "Kontrol Kayıtları",
    export: "Dışa Aktar",
    admin: "Yönetim",
    detail: "Referans Detayı",
  })[page] || "Genel Bakış";
}

function render() {
  if (!currentUser) return;
  document.body.classList.remove("auth-required");
  document.body.dataset.role = currentUser.role;
  if (currentUser.role === "operator" && currentPage !== "dashboard") {
    currentPage = "dashboard";
    selectedTemplateId = null;
  }
  clearDrawingViewers(content);
  document.body.dataset.theme = database.theme || "light";
  document.querySelector("#today-label").textContent = dateLabel();
  document.querySelector("#page-title").textContent = pageName(currentPage);
  document.querySelector("#reference-count").textContent = String(database.templates.length);
  const nameParts = currentUser.displayName.trim().split(/\s+/);
  document.querySelector("#profile-button").textContent = nameParts.slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("tr");
  document.querySelectorAll(".nav-item[data-page]").forEach((button) => {
    button.hidden = currentUser.role === "operator" && button.dataset.page !== "dashboard";
    button.classList.toggle("is-active", button.dataset.page === (currentPage === "detail" ? "references" : currentPage));
  });
  document.querySelector(".side-label--bottom").hidden = currentUser.role === "operator";
  document.querySelector("#theme-toggle [data-icon]").innerHTML = icon(database.theme === "dark" ? "sun" : "moon");

  const views = {
    dashboard: currentUser.role === "operator" ? renderOperatorDashboard : renderDashboard,
    references: renderReferences,
    records: renderRecords,
    export: renderExport,
    admin: renderAdmin,
    detail: () => renderReferenceDetail(selectedTemplateId),
  };
  content.innerHTML = (views[currentPage] || renderDashboard)();
  mountDrawingViewers(content);
  if (currentPage === "export") updateExportPreview();
  if (currentPage === "admin" && userAccounts === null) {
    apiRequest("/api/users").then((result) => {
      userAccounts = result.users;
      if (currentPage === "admin") render();
    }).catch((error) => showToast(`Kullanıcılar yüklenemedi: ${error.message}`, true));
  }
}

function navigate(page, templateId = null) {
  if (currentUser?.role === "operator" && page !== "dashboard") page = "dashboard";
  currentPage = page;
  selectedTemplateId = templateId;
  render();
  content.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showDialog(markup, wide = false) {
  clearDrawingViewers(dialog);
  dialog.classList.toggle("app-dialog--wide", wide);
  dialog.innerHTML = markup;
  if (!dialog.open) dialog.showModal();
  mountDrawingViewers(dialog);
}

function closeDialog() {
  clearDrawingViewers(dialog);
  if (dialog.open) dialog.close();
}

function modalFrame(title, subtitle, body, footer, headingId = "") {
  return `<div class="modal-shell"><header class="modal-header"><div><h2 ${headingId ? `id="${headingId}"` : ""}>${title}</h2><p>${subtitle}</p></div><button class="modal-close" type="button" data-action="close-dialog" aria-label="Kapat">×</button></header><div class="modal-body">${body}</div>${footer ? `<footer class="modal-footer">${footer}</footer>` : ""}</div>`;
}

function dimensionEditor(characteristic = {}, index = 0) {
  const dimensionKey = characteristic.id || `draft-${crypto.randomUUID()}`;
  return `<div class="characteristic-editor" data-dimension-editor data-dimension-key="${escapeHtml(dimensionKey)}" data-drawing-marker="${escapeHtml(characteristic.drawingMarker ? JSON.stringify(characteristic.drawingMarker) : "")}">
    <div class="field"><label>Ölçü adı</label><input class="control" name="dimensionName" required value="${escapeHtml(characteristic.name || "")}" placeholder="Örn. Boy sapması"></div>
    <div class="field"><label>Minimum</label><input class="control" name="lowerLimit" inputmode="decimal" value="${escapeHtml(characteristic.lowerLimit == null || characteristic.lowerLimit === "" ? "" : formatNumber(characteristic.lowerLimit))}" placeholder="-0,3"></div>
    <div class="field"><label>Maksimum</label><input class="control" name="upperLimit" inputmode="decimal" value="${escapeHtml(characteristic.upperLimit == null || characteristic.upperLimit === "" ? "" : formatNumber(characteristic.upperLimit))}" placeholder="0,3"></div>
    <div class="field"><label>Ölçüm cihazı</label><input class="control" name="measurementMethod" value="${escapeHtml(characteristic.method || "")}" placeholder="Kumpas"></div>
    <div class="field"><label>Kontrol sıklığı</label><input class="control" name="dimensionFrequency" value="${escapeHtml(characteristic.frequency || "")}" placeholder="3 saatte bir"></div>
    <div class="field"><label>Göz sayısı</label><select class="control" name="eyeCount">${[1, 2, 3, 4].map((count) => `<option value="${count}" ${Number(characteristic.eyeCount || 2) === count ? "selected" : ""}>${count}</option>`).join("")}</select></div>
    <button class="remove-dimension" type="button" data-action="remove-dimension" aria-label="Ölçüyü kaldır">×</button>
  </div>`;
}

async function loadTemplateDrawingFile(file) {
  const mimeType = validateDrawingAsset(file);
  const viewer = dialog.querySelector("[data-drawing-viewer]");
  if (!viewer) throw new Error("Teknik resim önizleme alanı bulunamadı.");
  const removeDrawing = dialog.querySelector('[name="removeDrawing"]');
  if (removeDrawing) removeDrawing.checked = false;
  viewer.dataset.stamps = "[]";
  viewer.dataset.assetId = "";
  viewer.dataset.originalAssetId = "";
  setDrawingStampMode(viewer, false);
  dialog.querySelectorAll("[data-dimension-editor]").forEach((editor) => { editor.dataset.drawingMarker = ""; });
  refreshEditorDrawing(viewer);
  await loadDrawingViewer(viewer, { blob: file, name: file.name, mimeType });
}

async function importTemplateExcel(file) {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new TypeError("Yalnızca .xlsx dosyaları içe aktarılabilir.");
  if (file.size === 0) throw new TypeError("Seçilen Excel dosyası boş.");
  if (file.size > 20 * 1024 * 1024) throw new RangeError("Excel dosyası 20 MB sınırını aşıyor.");

  const form = dialog.querySelector("#template-form");
  const button = dialog.querySelector('[data-action="import-template-xlsx"]');
  const status = dialog.querySelector("#template-import-status");
  if (!form || !button) throw new Error("Referans formu bulunamadı.");
  button.disabled = true;
  if (status) status.textContent = "Excel inceleniyor…";
  try {
    const response = await fetch("/api/import-xlsx", {
      method: "POST",
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
      body: await file.arrayBuffer(),
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("Sunucudan Excel aktarım yanıtı okunamadı.");
    }
    if (!response.ok) throw new Error(result.error || "Excel dosyası okunamadı.");

    for (const [name, value] of Object.entries(result.fields || {})) {
      const field = form.elements.namedItem(name);
      if (field && value) field.value = value;
    }

    const characteristics = Array.isArray(result.characteristics) ? result.characteristics : [];
    if (characteristics.length) {
      const list = form.querySelector(".characteristic-list");
      list.innerHTML = characteristics.map((item, index) => dimensionEditor(item, index)).join("");
      refreshEditorDrawing();
    }

    let drawingImported = false;
    let drawingError = null;
    if (result.drawing?.data) {
      const drawingInput = form.elements.namedItem("drawingFile");
      if (!drawingInput) throw new Error("Teknik resim dosya alanı bulunamadı.");
      const binary = atob(result.drawing.data);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const drawingFile = new File([bytes], `teknik-resim.${result.drawing.extension}`, { type: result.drawing.mimeType });
      const transfer = new DataTransfer();
      transfer.items.add(drawingFile);
      drawingInput.files = transfer.files;
      try {
        await loadTemplateDrawingFile(drawingFile);
        drawingImported = true;
      } catch (error) {
        drawingInput.value = "";
        drawingError = error;
      }
    }

    const fieldCount = Object.values(result.fields || {}).filter(Boolean).length;
    const summary = `${fieldCount} parça alanı ve ${characteristics.length} ölçü${drawingImported ? " ile teknik resim" : ""}`;
    const message = drawingError
      ? `${summary} aktarıldı; teknik resim yüklenemedi: ${drawingError.message}`
      : `${summary} aktarıldı${result.drawing?.data ? "" : " (teknik resim bulunamadı)"}. Kaydetmeden önce kontrol edin.`;
    if (status) status.textContent = message;
    showToast(message, Boolean(drawingError));
  } finally {
    button.disabled = false;
  }
}

function openTemplateModal(template = null) {
  if (currentUser?.role !== "admin") {
    showToast("Referansları yalnızca yönetici hesabı düzenleyebilir.", true);
    return;
  }
  const editing = Boolean(template);
  const characteristics = template?.characteristics?.length ? template.characteristics : [{ name: "", lowerLimit: "", upperLimit: "", eyeCount: 2 }];
  const dimensionKeys = characteristics.map((item) => item.id || `draft-${crypto.randomUUID()}`);
  const drawingItems = characteristics.map((item, index) => ({
    id: dimensionKeys[index],
    name: item.name || `Ölçü ${index + 1}`,
    marker: item.drawingMarker || null,
  }));
  const body = `<form id="template-form" novalidate>
    <input type="hidden" name="templateId" value="${escapeHtml(template?.id || "")}">
    <section class="form-section"><div class="form-section-heading"><h3 class="form-section-title"><span>1</span> Parça tanımı</h3>${editing ? "" : `<div class="template-import-control"><input class="sr-only" id="template-excel-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><button class="button button--secondary button--small" type="button" data-action="import-template-xlsx">${icon("file")} Excel'den içe aktar</button><small id="template-import-status" aria-live="polite">Excel'deki tanınan bilgiler forma alınır.</small></div>`}</div>
      <div class="form-grid form-grid--three">
        <div class="field"><label for="template-customer">Müşteri *</label><input class="control" id="template-customer" name="customer" required value="${escapeHtml(template?.customer || "")}" placeholder="Müşteri adı"></div>
        <div class="field"><label for="template-part-no">Parça numarası *</label><input class="control" id="template-part-no" name="partNo" required value="${escapeHtml(template?.partNo || "")}" placeholder="Örn. D0CW1046"></div>
        <div class="field"><label for="template-mold-no">Kalıp No</label><input class="control" id="template-mold-no" name="moldNo" value="${escapeHtml(template?.moldNo || "")}" placeholder="Örn. 516"></div>
        <div class="field"><label for="template-revision">Revizyon</label><input class="control" id="template-revision" name="revision" value="${escapeHtml(template?.revision || "01")}"></div>
        <div class="field"><label for="template-part-name">Parça adı *</label><input class="control" id="template-part-name" name="partName" required value="${escapeHtml(template?.partName || "")}" placeholder="Parça adı"></div>
        <div class="field"><label for="template-operation">Operasyon</label><input class="control" id="template-operation" name="operation" value="${escapeHtml(template?.operation || "OP.30 PLASTİK ENJEKSİYON")}"></div>
        <div class="field"><label for="template-material">Malzeme</label><input class="control" id="template-material" name="material" value="${escapeHtml(template?.material || "")}"></div>
        <div class="field"><label for="template-class">Fonksiyonel sınıf</label><input class="control" id="template-class" name="functionalClass" value="${escapeHtml(template?.functionalClass || "")}"></div>
        <div class="field"><label for="template-visual-method">Görsel kontrol metodu</label><input class="control" id="template-visual-method" name="visualMethod" value="${escapeHtml(template?.visualMethod || "Göz")}"></div>
        <div class="field"><label for="template-visual-frequency">Kontrol sıklığı</label><input class="control" id="template-visual-frequency" name="visualFrequency" value="${escapeHtml(template?.visualFrequency || "Seribaşı-Üretimbaşı / 3 saat")}"></div>
        <div class="field" style="grid-column:1/-1"><label for="template-visual-criteria">Görsel kabul kriteri</label><textarea class="control" id="template-visual-criteria" name="visualCriteria">${escapeHtml(template?.visualCriteria || "Parçada eksik enjeksiyon veya çapak olmamalı")}</textarea></div>
      </div>
    </section>
    <hr class="form-divider">
    <section class="form-section"><h3 class="form-section-title"><span>2</span> Orijinal teknik resim</h3>
      <div class="drawing-upload-row">
        <div class="field"><label for="template-drawing-file">PNG, JPG veya PDF dosyası</label><input class="control drawing-file-input" id="template-drawing-file" name="drawingFile" type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"><small>PDF sayfalarını ayrı ayrı kırpabilirsiniz. Kırpma, orijinali koruyarak yeni bir kopya oluşturur.</small></div>
        ${template?.drawingAssetId ? `<label class="drawing-remove-option"><input type="checkbox" name="removeDrawing"> Mevcut resmi referanstan kaldır</label>` : ""}
      </div>
      <p class="drawing-instruction">Çizgi veya oval bölgeyi seçip çizim üzerinde sürükleyin; oval bölgenin genişliğini Ovalite sürgüsüyle ayarlayın. Yakınlaştırmak için tekerleği veya dokunmatik ekranda iki parmağı kullanın; büyütülmüş çizimi taşımak için "Gezin" düğmesine basın. Kontrollü kopya kaşesi için KAŞE MODU'nu açıp çizime tıklayın.</p>
      ${renderDrawingPanel(template?.drawingAssetId, drawingItems, { editable: true, originalAssetId: template?.originalDrawingAssetId || template?.drawingAssetId, stamps: template?.stamps || [], emptyMessage: "Önce bu parça için PNG, JPG veya PDF teknik resmini seçin." })}
    </section>
    <hr class="form-divider">
    <section class="form-section"><h3 class="form-section-title"><span>3</span> Ölçü planı</h3>
      <div class="characteristic-list">${characteristics.map((item, index) => dimensionEditor({ ...item, id: dimensionKeys[index] }, index)).join("")}</div>
      <button class="button button--secondary button--small" type="button" data-action="add-dimension">${icon("plus")} Ölçü ekle</button>
    </section>
  </form>`;
  const footer = `${editing ? `<button class="button button--secondary button--small template-delete-button" type="button" data-action="delete-template" data-id="${escapeHtml(template.id)}">${icon("trash")} Parçayı kalıcı olarak sil</button>` : ""}<button class="button button--secondary" type="button" data-action="close-dialog">Vazgeç</button><button class="button" type="submit" form="template-form">${icon("check")} ${editing ? "Değişiklikleri kaydet" : "Referansı oluştur"}</button>`;
  showDialog(modalFrame(editing ? "Referansı düzenle" : "Yeni referans oluştur", "Parça bilgilerini, orijinal teknik resmi ve ölçü alanlarını tanımlayın.", body, footer), true);
}

function questionSelect(question) {
  if (question.key === "pq_alt_device") {
    return `<select class="control" name="process-${question.key}"><option value="Kullanılmadı">Kullanılmadı</option><option value="Kullanılıyor">Kullanılıyor</option></select>`;
  }
  return `<select class="control" name="process-${question.key}"><option value="OK">Uygun</option><option value="NOK">Uygun değil</option></select>`;
}

function openControlModal(templateId) {
  const template = getTemplate(templateId);
  if (!template) {
    showToast("Kontrol başlatmak için önce bir referans oluşturun.", true);
    return;
  }
  const now = new Date();
  const date = localDate();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const drawingItems = template.characteristics.map((characteristic) => ({
    id: characteristic.id,
    name: characteristic.name,
    marker: characteristic.drawingMarker || null,
  }));
  const dimensions = template.characteristics.map((characteristic, characteristicIndex) => `<div class="dimension-input-card" data-dimension-card data-id="${escapeHtml(characteristic.id)}">
    <div class="dimension-input-header"><span class="dimension-measure-heading"><span class="drawing-number">${characteristicIndex + 1}</span><span><strong>${escapeHtml(characteristic.name)}</strong><br><small>Minimum: ${escapeHtml(formatNumber(characteristic.lowerLimit))} · Maksimum: ${escapeHtml(formatNumber(characteristic.upperLimit))} · ${escapeHtml(characteristic.method || "Metot belirtilmemiş")}</small></span></span><span class="badge badge--accepted">${characteristic.eyeCount} göz</span></div>
    <div class="eye-inputs">${Array.from({ length: Math.max(1, Number(characteristic.eyeCount) || 1) }, (_, index) => `<div class="field"><label for="measure-${escapeHtml(characteristic.id)}-${index}">${index + 1}. göz ölçümü</label><input class="control measurement-input" id="measure-${escapeHtml(characteristic.id)}-${index}" name="measure-${escapeHtml(characteristic.id)}" data-eye-index="${index}" inputmode="decimal" autocomplete="off" required placeholder="Örn. ${escapeHtml(formatNumber((Number(characteristic.lowerLimit) + Number(characteristic.upperLimit)) / 2))}"></div>`).join("")}</div>
    <div class="dimension-status" data-dimension-status>Ölçüm girildiğinde limit sonucu burada görünür.</div>
  </div>`).join("");
  const operators = database.masters.operators.map((name) => `<option>${escapeHtml(name)}</option>`).join("");
  const inspectors = database.masters.inspectors.map((name) => `<option>${escapeHtml(name)}</option>`).join("");
  const questions = PROCESS_QUESTIONS.map((question) => `<div class="question-row"><label for="process-${escapeHtml(question.key)}">${escapeHtml(question.label)}</label>${questionSelect(question).replace(`name="process-${question.key}"`, `id="process-${question.key}" name="process-${question.key}"`)}</div>`).join("");
  const operatorField = currentUser.role === "operator"
    ? `<div class="field"><label for="control-operator">Prosesçi</label><input class="control" id="control-operator" name="operatorName" readonly value="${escapeHtml(currentUser.displayName)}"></div>`
    : `<div class="field"><label for="control-operator">Operatör</label><select class="control" id="control-operator" name="operatorName">${operators}</select></div>`;
  const inspectorField = currentUser.role === "operator"
    ? ""
    : `<div class="field"><label for="control-inspector">Kontrol eden</label><select class="control" id="control-inspector" name="inspectorName">${inspectors}</select></div>`;
  const visualResultField = currentUser.role === "operator"
    ? `<fieldset class="operator-result-group"><legend>${escapeHtml(template.visualCriteria || "Parçanın görsel kriterlere uygunluğunu kontrol edin.")}</legend>
        <label class="operator-result-option operator-result-option--ok"><input type="radio" name="visualResult" value="OK" required checked><span>UYGUN</span></label>
        <label class="operator-result-option operator-result-option--nok"><input type="radio" name="visualResult" value="NOK" required><span>UYGUN DEĞİL</span></label>
      </fieldset>`
    : `<div class="field"><label for="visual-result">${escapeHtml(template.visualCriteria || "Parçanın görsel kriterlere uygunluğunu kontrol edin.")}</label><select class="control" id="visual-result" name="visualResult"><option value="OK">Uygun</option><option value="NOK">Uygun değil</option></select></div>`;

  const body = `<form id="control-form" novalidate ${currentUser.role === "operator" ? 'data-control-wizard="true"' : ""}>
    <input type="hidden" name="templateId" value="${escapeHtml(template.id)}">
    ${currentUser.role === "operator" ? '<div class="operator-step-progress" data-control-step-progress aria-live="polite"></div>' : ""}
    <section class="form-section" data-control-step="0"><h3 class="form-section-title"><span>1</span> Kontrol bilgileri</h3>
      <div class="form-grid form-grid--four">
        <div class="field"><label for="control-date">Tarih</label><input class="control" id="control-date" name="recordDate" type="date" required value="${date}"></div>
        <div class="field"><label for="control-time">Saat (24 saat)</label><input class="control" id="control-time" name="recordTime" type="text" inputmode="text" autocomplete="off" spellcheck="false" maxlength="5" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" title="Saati 00:00–23:59 biçiminde girin." placeholder="00:00" required value="${time}"></div>
        <div class="field"><label for="control-shift">Vardiya</label><select class="control" id="control-shift" name="shift"><option>A</option><option>B</option><option>C</option></select></div>
        <div class="field"><label for="control-type">Kontrol türü</label><select class="control" id="control-type" name="controlType"><option>Seribaşı/Üretimbaşı</option><option>Proses Kontrol</option><option>Son Kontrol</option></select></div>
        <div class="field"><label for="control-lot">Üretim lotu *</label><input class="control" id="control-lot" name="productionLot" required placeholder="LOT-2408"></div>
        <div class="field"><label for="control-material-lot">Malzeme lotu</label><input class="control" id="control-material-lot" name="materialLot" placeholder="ML-8804"></div>
        ${operatorField}
        ${inspectorField}
      </div>
    </section>
    <hr class="form-divider" data-control-divider>
    <section class="form-section" data-control-step="1"><h3 class="form-section-title"><span>2</span> Görsel kontrol</h3>
      ${visualResultField}
      <div class="field" style="margin-top:9px"><label for="visual-note">Görsel kontrol notu</label><input class="control" id="visual-note" name="visualNote" placeholder="Varsa hata açıklaması"></div>
    </section>
    <hr class="form-divider" data-control-divider>
    <section class="form-section" data-control-step="2"><h3 class="form-section-title"><span>3</span> Ölçüsel kontroller</h3>
      ${renderDrawingPanel(template.drawingAssetId, drawingItems, { stamps: template.stamps || [], emptyMessage: "Bu referansa teknik resim eklenmemiş; ölçüleri ölçü planındaki numaralara göre kontrol edin." })}
      <div class="control-dimensions">${dimensions || '<div class="callout">Bu referansta ölçü tanımlı değil. Ölçü eklemek için referansı düzenleyin.</div>'}</div>
    </section>
    <hr class="form-divider" data-control-divider>
    <section class="form-section" data-control-step="3"><h3 class="form-section-title"><span>4</span> Proses kontrol listesi</h3>${questions}</section>
    <hr class="form-divider" data-control-divider>
    <section class="form-section" data-control-step="4"><h3 class="form-section-title"><span>5</span> Sonuç ve açıklama</h3>
      <div class="result-preview" id="result-preview"><span>Önerilen sonuç</span><strong id="result-preview-value">KABUL</strong><small id="result-preview-note">Tüm kontroller uygun.</small></div>
      <div class="field" style="margin-top:11px"><label for="control-explanation">Açıklama / alınan aksiyon</label><textarea class="control" id="control-explanation" name="explanation" placeholder="Özellikle RED sonucu için sapma ve yapılan aksiyonu not edin."></textarea></div>
    </section>
  </form>`;
  const footer = currentUser.role === "operator"
    ? `<button class="button button--secondary" type="button" data-action="close-dialog">İptal</button><button class="button button--secondary" type="button" data-action="control-step-prev" disabled>Geri</button><span class="operator-step-count" data-control-step-count>Adım 1 / 5</span><button class="button" type="button" data-action="control-step-next">Devam et</button><button class="button" type="submit" form="control-form" data-control-submit hidden>${icon("check")} Kaydı tamamla</button>`
    : `<button class="button button--secondary" type="button" data-action="close-dialog">İptal</button><button class="button" type="submit" form="control-form">${icon("check")} Kontrolü kaydet</button>`;
  showDialog(modalFrame(`Yeni kontrol · ${escapeHtml(templateReferenceCode(template))}`, `${escapeHtml(template.customer)} · ${escapeHtml(template.partName)} · Rev ${escapeHtml(template.revision)}`, body, footer), true);
  if (currentUser.role === "operator") setControlStep(dialog.querySelector("#control-form"), 0);
  updateControlPreview();
}

function setControlStep(form, step) {
  const steps = [...form.querySelectorAll("[data-control-step]")];
  const currentStep = Math.max(0, Math.min(step, steps.length - 1));
  steps.forEach((section, index) => { section.hidden = index !== currentStep; });
  form.querySelectorAll("[data-control-divider]").forEach((divider) => { divider.hidden = true; });
  form.querySelector("[data-control-step-progress]").innerHTML = steps.map((section, index) => {
    const title = section.querySelector(".form-section-title")?.textContent.trim().replace(/^\d+\s*/, "") || `Adım ${index + 1}`;
    return `<span class="operator-step-dot${index === currentStep ? " is-current" : index < currentStep ? " is-complete" : ""}" aria-label="${escapeHtml(title)}">${index + 1}</span>`;
  }).join("");
  const previous = dialog.querySelector('[data-action="control-step-prev"]');
  const next = dialog.querySelector('[data-action="control-step-next"]');
  const submit = dialog.querySelector("[data-control-submit]");
  const count = dialog.querySelector("[data-control-step-count]");
  if (previous) previous.disabled = currentStep === 0;
  if (next) next.hidden = currentStep === steps.length - 1;
  if (submit) submit.hidden = currentStep !== steps.length - 1;
  if (count) count.textContent = `Adım ${currentStep + 1} / ${steps.length}`;
  form.dataset.currentStep = String(currentStep);
  if (currentStep === 4) updateControlPreview();
}

function moveControlStep(direction) {
  const form = dialog.querySelector("#control-form[data-control-wizard]");
  if (!form) return;
  const currentStep = Number(form.dataset.currentStep || 0);
  if (direction > 0) {
    const section = form.querySelector(`[data-control-step="${currentStep}"]`);
    const invalid = [...section.querySelectorAll("input, select, textarea")].find((input) => !input.checkValidity());
    if (invalid) {
      invalid.reportValidity();
      return;
    }
  }
  setControlStep(form, currentStep + direction);
  dialog.querySelector(".modal-body").scrollTo({ top: 0, behavior: "smooth" });
}

function updateControlPreview() {
  const form = dialog.querySelector("#control-form");
  if (!form) return;
  const measurements = [];
  let invalid = false;
  form.querySelectorAll("[data-dimension-card]").forEach((card) => {
    const template = getTemplate(form.elements.templateId.value);
    const characteristic = template?.characteristics.find((item) => item.id === card.dataset.id);
    if (!characteristic) return;
    let values = [];
    try {
      values = [...card.querySelectorAll(".measurement-input")].map((input) => parseNumber(input.value));
    } catch {
      invalid = true;
    }
    const filledValues = values.filter((value) => value !== null);
    const result = computeDeviation(characteristic.lowerLimit, characteristic.upperLimit, filledValues);
    const complete = values.length > 0 && values.every((value) => value !== null);
    const statusNode = card.querySelector("[data-dimension-status]");
    statusNode.textContent = !complete
      ? "Tüm göz ölçümlerini girin."
      : result.status === "NOK"
        ? `Limit dışı ölçüm · Sapma ${result.display}`
        : "Ölçümler belirlenen limitler içinde.";
    statusNode.style.color = complete ? (result.status === "NOK" ? "var(--red)" : "var(--green)") : "var(--muted)";
    measurements.push({ lowerLimit: characteristic.lowerLimit, upperLimit: characteristic.upperLimit, values: filledValues });
  });
  const processAnswers = Object.fromEntries(PROCESS_QUESTIONS.map((question) => [
    question.key,
    form.elements[`process-${question.key}`]?.value || "OK",
  ]));
  const result = calculateOverallResult(form.elements.visualResult.value, measurements, processAnswers);
  const preview = form.querySelector("#result-preview");
  preview.classList.toggle("is-red", result === "RED");
  form.querySelector("#result-preview-value").textContent = invalid ? "ÖLÇÜMÜ KONTROL ET" : result;
  form.querySelector("#result-preview-note").textContent = invalid
    ? "Sayısal değerleri kontrol edin."
    : result === "RED" ? "Görsel, ölçüsel veya proses uygunsuzluğu var." : "Tüm kontroller uygun.";
}

function openRecordModal(recordId) {
  const record = database.records.find((item) => item.id === recordId);
  if (!record) return;
  const template = templateForRecord(record);
  const dimensions = (record.measurements || []).map((measurement, index) => `<div class="detail-chip"><small><span class="drawing-number drawing-number--${index % 6}">${index + 1}</span> ${escapeHtml(measurement.name)}</small><strong>${escapeHtml(measurement.values.map(formatNumber).join(" / "))} · ${escapeHtml(measurement.status === "NOK" ? measurement.display : "Limit içinde")}</strong></div>`).join("");
  const process = Object.entries(record.processAnswers || {}).map(([key, value]) => {
    const question = PROCESS_QUESTIONS.find((item) => item.key === key);
    return `<div class="detail-chip"><small>${escapeHtml(question?.label || key)}</small><strong>${escapeHtml(value)}</strong></div>`;
  }).join("");
  const body = `<div class="record-detail-grid">
    <div class="detail-chip"><small>Parça</small><strong>${escapeHtml(templateReferenceCode(template))} · ${escapeHtml(template?.partName || "")}</strong></div>
    <div class="detail-chip"><small>Tarih / saat</small><strong>${escapeHtml(formatDate(record.recordDate))} · ${escapeHtml(record.recordTime)}</strong></div>
    <div class="detail-chip"><small>Üretim lotu / vardiya</small><strong>${escapeHtml(record.productionLot || "—")} · ${escapeHtml(record.shift)}</strong></div>
    <div class="detail-chip"><small>Operatör / kontrol eden</small><strong>${escapeHtml(record.operatorName || "—")} / ${escapeHtml(record.inspectorName || "—")}</strong></div>
    <div class="detail-chip"><small>Kontrol türü</small><strong>${escapeHtml(record.controlType)}</strong></div>
    <div class="detail-chip"><small>Sonuç</small><strong>${resultBadge(record.overallResult, record.status)}</strong></div>
  </div>
  <hr class="form-divider"><h3 class="form-section-title"><span>Ö</span> Ölçüm sonuçları</h3>
  ${renderDrawingPanel(record.drawingAssetId || template?.drawingAssetId, (record.measurements || []).map((measurement, index) => {
    const characteristic = template?.characteristics.find((item) => item.id === measurement.characteristicId);
    return {
      id: measurement.characteristicId || `record-measure-${index}`,
      name: measurement.name,
      marker: measurement.drawingMarker || characteristic?.drawingMarker || null,
    };
  }), { stamps: template?.stamps || [], emptyMessage: "Bu kayda ait teknik resim saklanmamış. Referans düzenlenerek güncel teknik resim eklenebilir." })}
  <div class="record-detail-grid">${dimensions || '<div class="empty-state">Ölçüm kaydı yok.</div>'}</div>
  <hr class="form-divider"><h3 class="form-section-title"><span>P</span> Proses kontrolü</h3><div class="record-detail-grid">${process || '<div class="empty-state">Proses yanıtı yok.</div>'}</div>
  ${record.visualNote || record.explanation ? `<hr class="form-divider"><div class="callout"><strong>Açıklama:</strong> ${escapeHtml([record.visualNote, record.explanation].filter(Boolean).join(" · "))}</div>` : ""}`;
  showDialog(modalFrame("Kontrol kaydı", `${escapeHtml(record.productionLot || "Lot belirtilmemiş")} · ${escapeHtml(record.controlType)}`, body, `<button class="button button--secondary" type="button" data-action="close-dialog">Kapat</button>`));
}

function addAudit(action, detail) {
  database.auditLogs ||= [];
  database.auditLogs.push({
    action,
    detail,
    time: new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" }).format(new Date()),
  });
  database.auditLogs = database.auditLogs.slice(-50);
}

async function deleteTemplate(templateId) {
  const plan = planTemplateDeletion(database, templateId);
  if (!plan) {
    showToast("Silinecek parça referansı bulunamadı.", true);
    return;
  }

  const confirmed = window.confirm(
    `"${plan.template.partName} (${templateReferenceCode(plan.template)})" parça bilgisi kalıcı olarak silinsin mi?\n\n` +
    `Bu referansa bağlı ${plan.recordCount} kontrol kaydı da silinecek. Kullanılmayan teknik resim dosyaları kaldırılacak; başka referansların kullandığı dosyalar korunacak.\n\n` +
    "İşlem geri alınamaz. Emin misiniz?",
  );
  if (!confirmed) return;

  const previousDatabase = database;
  database = plan.database;
  addAudit("Parça bilgisi kalıcı silindi", `${plan.recordCount} bağlı kontrol kaydı silindi`);
  if (!(await persistDatabase())) {
    database = previousDatabase;
    return;
  }

  closeDialog();
  navigate("references");

  const cleanupErrors = [];
  for (const assetId of plan.unusedAssetIds) {
    try {
      await deleteDrawingAsset(assetId);
    } catch (error) {
      cleanupErrors.push(error);
    }
  }

  if (cleanupErrors.length) {
    showToast(
      `Parça bilgisi ve ${plan.recordCount} kontrol kaydı silindi; ${cleanupErrors.length} teknik resim dosyası depodan kaldırılamadı. ${cleanupErrors[0].message}`,
      true,
    );
    return;
  }
  showToast(`Parça bilgisi ve ${plan.recordCount} bağlı kontrol kaydı kalıcı olarak silindi.`);
}

async function saveTemplateForm(form) {
  const formData = new FormData(form);
  const existingId = formData.get("templateId");
  const existing = existingId ? getTemplate(existingId) : null;
  const removeDrawing = Boolean(form.elements.removeDrawing?.checked);
  const required = ["customer", "partNo", "partName"];
  for (const name of required) {
    if (!String(formData.get(name) || "").trim()) {
      form.elements[name].focus();
      throw new Error("Müşteri, parça numarası ve parça adı zorunludur.");
    }
  }

  const characteristicEditors = [...form.querySelectorAll("[data-dimension-editor]")];
  if (characteristicEditors.length === 0) throw new Error("En az bir ölçü tanımlayın.");
  const characteristics = characteristicEditors.map((editor, index) => {
    const name = editor.querySelector('[name="dimensionName"]').value.trim();
    const lowerText = editor.querySelector('[name="lowerLimit"]').value;
    const upperText = editor.querySelector('[name="upperLimit"]').value;
    const lowerLimit = parseNumber(lowerText);
    const upperLimit = parseNumber(upperText);
    if (!name) throw new Error(`Ölçü ${index + 1} için bir ad girin.`);
    if ((lowerLimit === null) !== (upperLimit === null)) throw new Error(`${name}: Minimum ve maksimum birlikte girilmelidir.`);
    if (lowerLimit !== null && lowerLimit >= upperLimit) throw new Error(`${name}: Minimum maksimumdan küçük olmalıdır.`);
    let drawingMarker = null;
    try {
      drawingMarker = editor.dataset.drawingMarker ? JSON.parse(editor.dataset.drawingMarker) : null;
    } catch {
      throw new Error(`${name}: Teknik resimdeki ölçüm işareti okunamadı.`);
    }
    return {
      id: editor.dataset.dimensionKey,
      name,
      lowerLimit,
      upperLimit,
      drawingMarker,
      method: editor.querySelector('[name="measurementMethod"]').value.trim(),
      cc: existing?.characteristics[index]?.cc || "",
      frequency: editor.querySelector('[name="dimensionFrequency"]').value.trim() || existing?.characteristics[index]?.frequency || "Seribaşı-Üretimbaşı / 3 saat",
      eyeCount: Number(editor.querySelector('[name="eyeCount"]').value),
    };
  });

  const drawingFile = form.elements.drawingFile.files?.[0];
  const drawingViewer = form.querySelector("[data-drawing-viewer]");
  const drawingState = drawingViewer ? drawingViewerStates.get(drawingViewer) : null;
  if (removeDrawing) characteristics.forEach((characteristic) => { characteristic.drawingMarker = null; });
  const uploadedDrawingIds = [];
  let drawingAssetId = null;
  let originalDrawingAssetId = null;
  try {
    if (!removeDrawing && drawingState?.assetChanged) {
      originalDrawingAssetId = drawingState.sourceAssetId || await saveDrawingAsset(drawingState.sourceBlob, {
        name: drawingState.sourceName,
        mimeType: drawingState.sourceMimeType,
      });
      if (!drawingState.sourceAssetId) uploadedDrawingIds.push(originalDrawingAssetId);
      drawingAssetId = await saveDrawingAsset(drawingState.blob, {
        name: drawingState.name,
        mimeType: drawingState.mimeType,
      });
      uploadedDrawingIds.push(drawingAssetId);
    } else if (!removeDrawing && drawingState?.assetId && drawingState.assetId !== existing?.drawingAssetId) {
      drawingAssetId = drawingState.assetId;
      originalDrawingAssetId = drawingState.sourceAssetId || drawingState.assetId;
    } else if (!removeDrawing && drawingFile) {
      drawingAssetId = await saveDrawingAsset(drawingFile);
      originalDrawingAssetId = drawingAssetId;
      uploadedDrawingIds.push(drawingAssetId);
    } else if (!removeDrawing) {
      drawingAssetId = existing?.drawingAssetId || null;
      originalDrawingAssetId = existing?.originalDrawingAssetId || existing?.drawingAssetId || null;
    }
  } catch (error) {
    for (const id of uploadedDrawingIds) {
      try {
        await deleteDrawingAsset(id);
      } catch (cleanupError) {
        showToast(`Kırpılmış teknik resim hazırlanamadı ve geçici dosya temizlenemedi: ${cleanupError.message}`, true);
      }
    }
    throw error;
  }
  const drawingStamps = removeDrawing
    ? []
    : readDrawingStamps(drawingViewer);
  const template = {
    id: existing?.id || `tpl-${Date.now()}`,
    customer: String(formData.get("customer")).trim(),
    partNo: String(formData.get("partNo")).trim(),
    moldNo: String(formData.get("moldNo") || "").trim(),
    partName: String(formData.get("partName")).trim(),
    revision: String(formData.get("revision") || "01").trim(),
    functionalClass: String(formData.get("functionalClass") || "").trim(),
    operation: String(formData.get("operation") || "").trim(),
    material: String(formData.get("material") || "").trim(),
    visualCriteria: String(formData.get("visualCriteria") || "").trim(),
    visualMethod: String(formData.get("visualMethod") || "Göz").trim(),
    visualFrequency: String(formData.get("visualFrequency") || "").trim(),
    characteristics,
    drawingAssetId,
    originalDrawingAssetId,
    stamps: drawingStamps,
  };

  const previousDatabase = JSON.parse(JSON.stringify(database));
  if (existing) {
    const removedIds = new Set(existing.characteristics.filter((item) => !characteristics.some((newItem) => newItem.id === item.id)).map((item) => item.id));
    database.records.forEach((record) => {
      if (record.templateId === existing.id) {
        record.measurements = (record.measurements || []).filter((item) => !removedIds.has(item.characteristicId));
      }
    });
    database.templates = database.templates.map((item) => item.id === existing.id ? template : item);
    addAudit("Referans güncellendi", `${template.partNo} · ${template.partName}`);
  } else {
    database.templates.unshift(template);
    addAudit("Referans oluşturuldu", `${template.partNo} · ${template.partName}`);
  }

  if (!(await persistDatabase())) {
    database = previousDatabase;
    for (const id of uploadedDrawingIds) {
      try {
        await deleteDrawingAsset(id);
      } catch (error) {
        showToast(`Kayıt iptal edildi ancak yüklenen teknik resim temizlenemedi: ${error.message}`, true);
      }
    }
    return;
  }
  let drawingCleanupError = null;
  if (existing) {
    const referencedAssets = new Set([
      ...database.templates.flatMap((item) => [item.drawingAssetId, item.originalDrawingAssetId]),
      ...database.records.map((record) => record.drawingAssetId),
    ].filter(Boolean));
    const previousAssets = new Set([existing.drawingAssetId, existing.originalDrawingAssetId].filter(Boolean));
    for (const id of previousAssets) {
      if (referencedAssets.has(id)) continue;
      try {
        await deleteDrawingAsset(id);
      } catch (error) {
        drawingCleanupError ||= error;
      }
    }
  }
  closeDialog();
  navigate(existing ? "detail" : "references", existing ? template.id : null);
  if (drawingCleanupError) {
    showToast(`Referans kaydedildi ancak kullanılmayan teknik resim temizlenemedi: ${drawingCleanupError.message}`, true);
  } else {
    showToast(existing ? "Referans güncellendi." : "Yeni referans oluşturuldu.");
  }
}

async function saveControlForm(form) {
  const formData = new FormData(form);
  const template = getTemplate(formData.get("templateId"));
  if (!template) throw new Error("Kontrol planı bulunamadı.");
  const measurements = template.characteristics.map((characteristic) => {
    const inputs = [...form.querySelectorAll(`[name="measure-${CSS.escape(characteristic.id)}"]`)];
    const values = inputs.map((input) => parseNumber(input.value));
    if (values.length === 0 || values.some((value) => value === null)) {
      throw new Error(`${characteristic.name}: Tüm göz ölçümlerini girin.`);
    }
    return {
      characteristicId: characteristic.id,
      name: characteristic.name,
      lowerLimit: characteristic.lowerLimit,
      upperLimit: characteristic.upperLimit,
      values,
      drawingMarker: characteristic.drawingMarker || null,
      ...computeDeviation(characteristic.lowerLimit, characteristic.upperLimit, values),
    };
  });
  const processAnswers = Object.fromEntries(PROCESS_QUESTIONS.map((question) => [
    question.key,
    String(formData.get(`process-${question.key}`) || "OK"),
  ]));
  const visualResult = String(formData.get("visualResult"));
  const overallResult = calculateOverallResult(visualResult, measurements, processAnswers);
  const record = {
    templateId: template.id,
    recordDate: String(formData.get("recordDate")),
    shift: String(formData.get("shift")),
    recordTime: String(formData.get("recordTime")),
    productionLot: String(formData.get("productionLot")).trim(),
    controlType: String(formData.get("controlType")),
    operatorName: String(formData.get("operatorName") || ""),
    inspectorName: String(formData.get("inspectorName") || ""),
    visualResult,
    visualNote: String(formData.get("visualNote") || "").trim(),
    materialLot: String(formData.get("materialLot") || "").trim(),
    overallResult,
    explanation: String(formData.get("explanation") || "").trim(),
    measurements,
    drawingAssetId: template.drawingAssetId || null,
    processAnswers,
    status: "completed",
  };
  const saved = await apiRequest("/api/records", { method: "POST", body: record });
  database.records.unshift(saved.record);
  stateVersion = saved.version;
  if (currentUser.role === "admin") addAudit("Kontrol kaydedildi", `${template.partNo} · ${record.productionLot} · ${overallResult}`);
  closeDialog();
  navigate(currentUser.role === "operator" ? "dashboard" : "records");
  showToast(`Kontrol kaydedildi: ${saved.record.overallResult}.`);
}

function currentExportRecords() {
  const templateId = document.querySelector("#export-template")?.value || "";
  const dateFrom = document.querySelector("#export-from")?.value || "";
  const dateTo = document.querySelector("#export-to")?.value || "";
  const lot = document.querySelector("#export-lot")?.value.trim().toLocaleLowerCase("tr") || "";
  const shift = document.querySelector("#export-shift")?.value || "";
  const result = document.querySelector("#export-result")?.value || "";
  return completedRecords().filter((record) => {
    return (!templateId || record.templateId === templateId)
      && (!dateFrom || record.recordDate >= dateFrom)
      && (!dateTo || record.recordDate <= dateTo)
      && (!lot || record.productionLot.toLocaleLowerCase("tr").includes(lot))
      && (!shift || record.shift === shift)
      && (!result || record.overallResult === result);
  }).sort((a, b) => `${b.recordDate}T${b.recordTime}`.localeCompare(`${a.recordDate}T${a.recordTime}`));
}

function updateExportPreview() {
  const preview = document.querySelector("#export-preview");
  if (!preview) return;
  const records = currentExportRecords();
  const summary = document.querySelector("#export-summary");
  summary.textContent = `${records.length} kontrol kaydı dışa aktarılacak. Ölçü sonuçları da dosyaya eklenir.`;
  preview.innerHTML = records.slice(0, 8).map((record) => {
    const template = templateForRecord(record);
    return `<tr><td>${escapeHtml(formatDate(record.recordDate))} · ${escapeHtml(record.recordTime)}</td><td>${escapeHtml(template?.partNo || "—")}</td><td>${escapeHtml(record.productionLot)}</td><td>${escapeHtml(record.shift)}</td><td>${escapeHtml(record.operatorName)}</td><td>${resultBadge(record.overallResult)}</td></tr>`;
  }).join("") || '<tr><td colspan="6" class="table-empty">Seçilen filtrelerle eşleşen kayıt yok.</td></tr>';
}

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCsv() {
  const records = currentExportRecords();
  if (!records.length) {
    showToast("Dışa aktarılacak kayıt bulunamadı.", true);
    return;
  }
  const measurements = [...new Map(records.flatMap((record) => record.measurements || []).map((measurement) => [measurement.characteristicId || measurement.name, measurement.name])).entries()];
  const headers = ["Tarih", "Saat", "Müşteri", "Parça No", "Parça Adı", "Vardiya", "Üretim Lotu", "Malzeme Lotu", "Kontrol Türü", "Operatör", "Kontrol Eden", "Görsel Sonuç", ...measurements.flatMap(([, name]) => [`${name} ölçümleri`, `${name} sapma`]), ...PROCESS_QUESTIONS.map((question) => `Proses: ${question.label}`), "Sonuç", "Açıklama"];
  const lines = [headers, ...records.map((record) => {
    const template = templateForRecord(record);
    const values = [
      record.recordDate,
      record.recordTime,
      template?.customer || "",
      template?.partNo || "",
      template?.partName || "",
      record.shift,
      record.productionLot,
      record.materialLot,
      record.controlType,
      record.operatorName,
      record.inspectorName,
      record.visualResult,
    ];
    for (const [id] of measurements) {
      const measurement = (record.measurements || []).find((item) => (item.characteristicId || item.name) === id);
      values.push(measurement?.values?.map(formatNumber).join(" / ") || "");
      values.push(measurement?.display || "");
    }
    values.push(...PROCESS_QUESTIONS.map((question) => record.processAnswers?.[question.key] || ""));
    values.push(record.overallResult, record.explanation);
    return values;
  })].map((row) => row.map(csvCell).join(";")).join("\r\n");
  const blob = new Blob(["\uFEFF", lines], { type: "text/csv;charset=utf-8" });
  triggerDownload(blob, `KLT-F24-Kontrol-Kayitlari-${localDate()}.csv`);
  showToast(`${records.length} kayıt için CSV indirme başlatıldı.`);
}

async function exportXlsx() {
  const records = currentExportRecords();
  if (!records.length) {
    showToast("Dışa aktarılacak kayıt bulunamadı.", true);
    return;
  }
  const unsupportedRecord = records.find((record) => {
    const template = templateForRecord(record);
    return template?.partNo !== "D0CW1046"
      || ![1, 2].includes(template?.characteristics?.length);
  });
  if (unsupportedRecord) {
    showToast("Orijinal Excel şablonu yalnızca D0CW1046 ve en fazla iki tanımlı ölçüyü destekliyor. Filtreleri daraltın.", true);
    return;
  }
  const payload = records.map((record) => {
    const template = templateForRecord(record);
    return {
      partNo: template?.partNo || "",
      recordDate: record.recordDate,
      recordTime: record.recordTime,
      shift: record.shift,
      productionLot: record.productionLot,
      controlType: record.controlType,
      operatorName: record.operatorName,
      inspectorName: record.inspectorName,
      visualResult: record.visualResult,
      visualNote: record.visualNote,
      materialLot: record.materialLot,
      overallResult: record.overallResult,
      explanation: record.explanation,
      measurements: (record.measurements || []).map((measurement) => ({
        name: measurement.name,
        values: measurement.values,
        status: measurement.status,
        deviation: measurement.deviation,
      })),
      processAnswers: record.processAnswers || {},
    };
  });
  try {
    const response = await fetch("/api/export-xlsx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ records: payload }),
    });
    if (!response.ok) {
      const body = await response.json();
      throw new Error(body.error || "Sunucu Excel dosyasını oluşturamadı.");
    }
    const blob = await response.blob();
    triggerDownload(blob, `KLT-F24-Kontrol-Kayitlari-${localDate()}.xlsx`);
    showToast(`${records.length} kayıt için Excel indirme başlatıldı.`);
  } catch (error) {
    showToast(`Excel dışa aktarılamadı: ${error.message}`, true);
  }
}

function downloadJson(value, filename) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json;charset=utf-8" });
  triggerDownload(blob, filename);
}

async function exportDatabaseBackup() {
  const backup = JSON.parse(JSON.stringify(database));
  const drawingIds = new Set([
    ...backup.templates.flatMap((template) => [template.drawingAssetId, template.originalDrawingAssetId]).filter(Boolean),
    ...backup.records.map((record) => record.drawingAssetId).filter(Boolean),
  ]);
  backup.drawingAssets = [];
  for (const id of drawingIds) {
    const asset = await getDrawingAsset(id);
    if (!asset) throw new Error(`Yedeklenemeyen teknik resim dosyası: ${id}`);
    backup.drawingAssets.push({
      id,
      name: asset.name,
      mimeType: asset.mimeType,
      dataUrl: await blobToDataUrl(asset.blob),
    });
  }
  downloadJson(backup, `proses-kontrol-yedek-${localDate()}.json`);
  showToast("Yedek ve teknik resimler indirildi.");
}

function applyRecordFilters() {
  const search = document.querySelector("#record-search")?.value.trim().toLocaleLowerCase("tr") || "";
  const shift = document.querySelector("#record-shift")?.value || "";
  const result = document.querySelector("#record-result")?.value || "";
  let visible = 0;
  document.querySelectorAll("[data-record-row]").forEach((row) => {
    const matches = (!search || row.dataset.search.includes(search))
      && (!shift || row.dataset.shift === shift)
      && (!result || row.dataset.result === result);
    row.hidden = !matches;
    if (matches) visible += 1;
  });
  const count = document.querySelector("#record-filter-count");
  if (count) count.textContent = `${visible} kayıt`;
}

function applyReferenceFilter() {
  const query = document.querySelector("#reference-search")?.value.trim().toLocaleLowerCase("tr") || "";
  let visible = 0;
  document.querySelectorAll(".reference-card").forEach((card) => {
    const matches = !query || card.dataset.search.includes(query);
    card.hidden = !matches;
    if (matches) visible += 1;
  });
  const count = document.querySelector("#reference-filter-count");
  if (count) count.textContent = `${visible} referans`;
}

function renderAuthScreen(mode, errorMessage = "") {
  document.body.classList.add("auth-required");
  document.body.removeAttribute("data-role");
  content.innerHTML = mode === "setup"
    ? `<section class="auth-card">
        <div class="brand-mark auth-brand">PK</div><div class="eyebrow">İlk kurulum</div><h1>Yönetici girişi</h1>
        <p>İlk giriş bilgileri: admin / adminadmin. Şifrenizi Yönetim bölümünden değiştirebilirsiniz.</p>
        ${legacyDatabase ? `<div class="callout legacy-summary">Bu bilgisayarda eski tarayıcı verileri bulundu: ${legacyDatabase.templates.length} referans, ${legacyDatabase.records.length} kontrol kaydı. Yönetici kurulumundan sonra otomatik olarak sunucuya aktarılacak.</div>` : legacyLoad.error ? `<div class="toast--error auth-error">${escapeHtml(legacyLoad.error)}</div>` : ""}
        <form id="setup-form" class="auth-form">
          <label class="field"><span>Kullanıcı adı</span><input class="control" name="username" required minlength="3" maxlength="32" pattern="[a-zA-Z0-9._\\-]{3,32}" autocomplete="username" value="admin"></label>
          <label class="field"><span>Şifre</span><input class="control" name="password" type="password" required minlength="8" autocomplete="new-password" value="adminadmin"></label>
          <p class="auth-error" id="auth-error" role="alert">${escapeHtml(errorMessage)}</p>
          <button class="button auth-submit" type="submit">Yönetici hesabını oluştur</button>
        </form>
      </section>`
    : `<section class="auth-card">
        <div class="brand-mark auth-brand">PK</div><div class="eyebrow">Merkezi çalışma alanı</div><h1>${mode === "offline" ? "Sunucuya bağlanılamadı" : "Giriş yapın"}</h1>
        <p>${mode === "offline" ? "PC sunucusunun çalıştığını ve ağ bağlantısını kontrol edin." : "Devam etmek için kullanıcı bilgilerinizle giriş yapın."}</p>
        ${mode === "offline" ? `<p class="auth-error" role="alert">${escapeHtml(errorMessage)}</p><button class="button auth-submit" type="button" data-action="retry-connection">Yeniden dene</button>` : `<form id="login-form" class="auth-form">
          <label class="field"><span>Kullanıcı adı</span><input class="control" name="username" required autocomplete="username"></label>
          <label class="field"><span>Şifre</span><input class="control" name="password" type="password" required autocomplete="current-password"></label>
          <p class="auth-error" id="auth-error" role="alert">${escapeHtml(errorMessage)}</p>
          <button class="button auth-submit" type="submit">Giriş yap</button>
        </form>`}
      </section>`;
}

async function migrateLegacyDatabase() {
  if (!legacyDatabase) return;
  const migrated = JSON.parse(JSON.stringify(legacyDatabase));
  const drawingIds = new Set([
    ...migrated.templates.flatMap((template) => [template.drawingAssetId, template.originalDrawingAssetId]).filter(Boolean),
    ...migrated.records.map((record) => record.drawingAssetId).filter(Boolean),
  ]);
  const remappedIds = new Map();
  const uploadedIds = [];
  let committed = false;
  try {
    for (const oldId of drawingIds) {
      const asset = await getLegacyDrawingAsset(oldId);
      if (!asset) throw new Error(`Eski teknik resim dosyası bulunamadı (${oldId}); eski veriler değiştirilmedi.`);
      const file = new File([asset.blob], asset.name, { type: asset.mimeType });
      const newId = await saveDrawingAsset(file, { name: asset.name, mimeType: asset.mimeType });
      remappedIds.set(oldId, newId);
      uploadedIds.push(newId);
    }
    for (const template of migrated.templates) {
      if (template.drawingAssetId) template.drawingAssetId = remappedIds.get(template.drawingAssetId);
      if (template.originalDrawingAssetId) template.originalDrawingAssetId = remappedIds.get(template.originalDrawingAssetId);
    }
    for (const record of migrated.records) {
      if (record.drawingAssetId) record.drawingAssetId = remappedIds.get(record.drawingAssetId);
    }
    migrated.auditLogs ||= [];
    migrated.theme = migrated.theme === "dark" ? "dark" : "light";
    const result = await apiRequest("/api/state", {
      method: "PUT",
      body: { data: migrated, version: stateVersion },
    });
    stateVersion = result.version;
    database = migrated;
    committed = true;
  } catch (error) {
    if (!committed) {
      for (const id of uploadedIds) {
        try {
          await deleteDrawingAsset(id);
        } catch (cleanupError) {
          showToast(`Aktarım tamamlanamadı ve geçici bir çizim dosyası temizlenemedi: ${cleanupError.message}`, true);
        }
      }
    }
    throw error;
  }

  let cleanupError = null;
  try {
    await clearLegacyDrawingAssets();
  } catch (error) {
    cleanupError = error;
  }
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    cleanupError ||= error;
  }
  legacyDatabase = null;
  if (cleanupError) {
    showToast(`Veriler sunucuya aktarıldı ancak eski tarayıcı kopyası tamamen temizlenemedi: ${cleanupError.message}`, true);
  } else {
    showToast("Eski referanslar, kontrol kayıtları ve teknik resimler sunucuya aktarıldı; tarayıcıdaki eski kopya temizlendi.");
  }
}

async function finishLogin(user) {
  currentUser = user;
  userAccounts = null;
  await loadServerState();
  currentPage = "dashboard";
  selectedTemplateId = null;
  render();
  if (legacyLoad.error && currentUser.role === "admin") showToast(legacyLoad.error, true);
}

async function initializeApp() {
  renderAuthScreen("offline", "Sunucu durumu kontrol ediliyor...");
  try {
    const status = await apiRequest("/api/status");
    if (!status.initialized) {
      renderAuthScreen("setup");
      return;
    }
    const session = await apiRequest("/api/session");
    if (!session.user) {
      renderAuthScreen("login");
      return;
    }
    await finishLogin(session.user);
  } catch (error) {
    renderAuthScreen("offline", error.message);
  }
}

async function submitSetup(form) {
  const errorNode = form.querySelector("#auth-error");
  const submitButton = form.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    const result = await apiRequest("/api/setup", {
      method: "POST",
      body: {
        displayName: "Yönetici",
        username: form.elements.username.value,
        password: form.elements.password.value,
      },
    });
    await finishLogin(result.user);
    if (legacyDatabase) {
      try {
        await migrateLegacyDatabase();
        render();
      } catch (error) {
        showToast(`Yönetici oluşturuldu ancak eski verilerin aktarımı tamamlanamadı: ${error.message}. Yönetim ekranından tekrar deneyebilirsiniz.`, true);
      }
    }
  } catch (error) {
    errorNode.textContent = error.message;
    submitButton.disabled = false;
  }
}

async function submitLogin(form) {
  const errorNode = form.querySelector("#auth-error");
  const submitButton = form.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    const result = await apiRequest("/api/login", {
      method: "POST",
      body: { username: form.elements.username.value, password: form.elements.password.value },
    });
    await finishLogin(result.user);
  } catch (error) {
    errorNode.textContent = error.message;
    submitButton.disabled = false;
  }
}

async function createUserAccount(form) {
  const values = new FormData(form);
  const result = await apiRequest("/api/users", {
    method: "POST",
    body: {
      username: values.get("username"),
      role: values.get("role"),
      password: values.get("password"),
    },
  });
  userAccounts = [...(userAccounts || []), result.user].sort((a, b) => a.username.localeCompare(b.username));
  render();
  showToast(`${result.user.displayName} hesabı oluşturuldu.`);
}

async function updateOwnCredentials(form) {
  const values = new FormData(form);
  const password = String(values.get("password") || "");
  if (password !== values.get("confirmPassword")) throw new Error("Yeni şifreler eşleşmiyor.");
  const result = await apiRequest("/api/account/credentials", {
    method: "POST",
    body: {
      username: values.get("username"),
      currentPassword: values.get("currentPassword"),
      password,
    },
  });
  currentUser = result.user;
  userAccounts = userAccounts?.map((user) => user.id === result.user.id ? { ...user, ...result.user } : user) || null;
  render();
  showToast("Yönetici giriş bilgileri güncellendi.");
}

async function removeUserAccount(userId) {
  const user = userAccounts?.find((item) => item.id === userId);
  if (!user || !window.confirm(`${user.displayName} hesabı silinsin mi? Bu işlem bu kullanıcının açık oturumlarını kapatır.`)) return;
  await apiRequest(`/api/users/${encodeURIComponent(userId)}`, { method: "DELETE" });
  userAccounts = userAccounts.filter((item) => item.id !== userId);
  render();
  showToast("Kullanıcı hesabı silindi.");
}

async function logout() {
  try {
    await apiRequest("/api/logout", { method: "POST" });
  } finally {
    currentUser = null;
    database = { templates: [], records: [], masters: { operators: [], inspectors: [], devices: [] }, theme: "light", auditLogs: [] };
    userAccounts = null;
    renderAuthScreen("login");
  }
}

function handleClick(event) {
  const drawingSelection = event.target.closest("[data-drawing-select]");
  if (drawingSelection) {
    const viewer = drawingSelection.closest(".drawing-panel")?.querySelector("[data-drawing-viewer]");
    const select = viewer?.querySelector("[data-drawing-characteristic]");
    if (select) {
      select.value = drawingSelection.dataset.drawingSelect;
      updateDrawingMarkerControls(viewer);
      drawDrawingOverlay(viewer);
      const marker = readDrawingMarkers(viewer).find((item) => item.id === select.value)?.marker;
      const state = drawingViewerStates.get(viewer);
      if (marker && state && Number(marker.page || 1) !== state.page) {
        changeDrawingPage(viewer, Number(marker.page || 1) - state.page);
      }
    }
    return;
  }
  const drawingStampButton = event.target.closest("[data-stamp-id]");
  if (drawingStampButton) {
    const viewer = drawingStampButton.closest("[data-drawing-viewer]");
    const state = drawingViewerStates.get(viewer);
    if (state && viewer.dataset.editable === "true") {
      state.selectedStampId = drawingStampButton.dataset.stampId;
      drawDrawingStamps(viewer);
      updateDrawingStampControls(viewer);
    }
    return;
  }
  const stampModeButton = event.target.closest("[data-drawing-stamp-toggle]");
  if (stampModeButton) {
    const viewer = stampModeButton.closest("[data-drawing-viewer]");
    const state = drawingViewerStates.get(viewer);
    if (state) setDrawingStampMode(viewer, !state.stampMode);
    return;
  }
  const stampDeleteButton = event.target.closest("[data-drawing-stamp-delete]");
  if (stampDeleteButton) {
    deleteSelectedDrawingStamp(stampDeleteButton.closest("[data-drawing-viewer]"));
    return;
  }
  const stampExportButton = event.target.closest("[data-drawing-stamp-export]");
  if (stampExportButton) {
    exportStampedDrawing(stampExportButton.closest("[data-drawing-viewer]"))
      .then(() => showToast("Kaşeli teknik resim indirildi."))
      .catch((error) => showToast(`Kaşeli teknik resim indirilemedi: ${error.message}`, true));
    return;
  }
  const zoomButton = event.target.closest("[data-drawing-zoom]");
  if (zoomButton) {
    const viewer = zoomButton.closest("[data-drawing-viewer]");
    const state = drawingViewerStates.get(viewer);
    if (state) zoomDrawing(viewer, state.zoom * (Number(zoomButton.dataset.drawingZoom) > 0 ? 1.25 : 0.8));
    return;
  }
  const zoomReset = event.target.closest("[data-drawing-zoom-reset]");
  if (zoomReset) {
    zoomDrawing(zoomReset.closest("[data-drawing-viewer]"), 1);
    return;
  }
  const panToggle = event.target.closest("[data-drawing-pan-toggle]");
  if (panToggle) {
    const viewer = panToggle.closest("[data-drawing-viewer]");
    const state = drawingViewerStates.get(viewer);
    if (state) {
      state.panMode = !state.panMode;
      updateDrawingZoomControls(viewer, state);
    }
    return;
  }
  const cropToggle = event.target.closest("[data-drawing-crop-toggle]");
  if (cropToggle) {
    const viewer = cropToggle.closest("[data-drawing-viewer]");
    const state = drawingViewerStates.get(viewer);
    if (state) setDrawingCropMode(viewer, !state.cropMode);
    return;
  }
  const cropApply = event.target.closest("[data-drawing-crop-apply]");
  if (cropApply) {
    const viewer = cropApply.closest("[data-drawing-viewer]");
    applyDrawingCrop(viewer).catch((error) => showToast(`Kırpma uygulanamadı: ${error.message}`, true));
    return;
  }
  const cropReset = event.target.closest("[data-drawing-crop-reset]");
  if (cropReset) {
    const viewer = cropReset.closest("[data-drawing-viewer]");
    restoreOriginalDrawing(viewer).catch((error) => showToast(`Orijinal resme dönülemedi: ${error.message}`, true));
    return;
  }
  const pageStep = event.target.closest("[data-drawing-page-step]");
  if (pageStep) {
    changeDrawingPage(pageStep.closest("[data-drawing-viewer]"), Number(pageStep.dataset.drawingPageStep));
    return;
  }
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) {
    event.preventDefault();
    navigate(pageButton.dataset.page);
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;

  if (action === "close-dialog") closeDialog();
  else if (action === "logout") logout().catch((error) => showToast(`Oturum kapatılamadı: ${error.message}`, true));
  else if (action === "retry-connection") initializeApp();
  else if (action === "new-template") openTemplateModal();
  else if (action === "edit-template") openTemplateModal(getTemplate(id));
  else if (action === "delete-template") {
    deleteTemplate(id).catch((error) => showToast(`Parça bilgisi silinirken hata oluştu: ${error.message}`, true));
  }
  else if (action === "control-step-prev") moveControlStep(-1);
  else if (action === "control-step-next") moveControlStep(1);
  else if (action === "delete-user") removeUserAccount(id).catch((error) => showToast(`Kullanıcı silinemedi: ${error.message}`, true));
  else if (action === "migrate-legacy") {
    button.disabled = true;
    migrateLegacyDatabase().then(() => render()).catch((error) => {
      button.disabled = false;
      showToast(`Eski veriler aktarılamadı: ${error.message}. Tarayıcıdaki eski kopya korunuyor.`, true);
    });
  }
  else if (action === "import-template-xlsx") dialog.querySelector("#template-excel-file")?.click();
  else if (action === "open-reference") navigate("detail", id);
  else if (action === "start-control") openControlModal(id);
  else if (action === "view-record") openRecordModal(id);
  else if (action === "export-csv") exportCsv();
  else if (action === "export-xlsx") exportXlsx();
  else if (action === "add-dimension") {
    const list = dialog.querySelector(".characteristic-list");
    list.insertAdjacentHTML("beforeend", dimensionEditor({ eyeCount: 2 }, list.children.length));
    refreshEditorDrawing();
    list.lastElementChild.querySelector('[name="dimensionName"]').focus();
  } else if (action === "remove-dimension") {
    const list = button.closest(".characteristic-list");
    if (list.children.length <= 1) {
      showToast("En az bir ölçü tanımlı kalmalıdır.", true);
      return;
    }
    button.closest("[data-dimension-editor]").remove();
    refreshEditorDrawing();
  } else if (action === "set-theme") {
    setTheme(button.dataset.theme).then(() => render()).catch((error) => showToast(`Tema değiştirilemedi: ${error.message}`, true));
  } else if (action === "backup-export") {
    exportDatabaseBackup().catch((error) => showToast(`Yedek oluşturulamadı: ${error.message}`, true));
  } else if (action === "backup-import") {
    document.querySelector("#backup-file").click();
  } else if (action === "remove-master") {
    const previousDatabase = JSON.parse(JSON.stringify(database));
    const list = database.masters[button.dataset.category];
    list.splice(Number(button.dataset.index), 1);
    persistDatabase().then((saved) => {
      if (!saved) database = previousDatabase;
      else showToast("Liste güncellendi.");
      render();
    });
  }
}

document.addEventListener("click", handleClick);
document.querySelector("#theme-toggle").addEventListener("click", () => {
  setTheme(database.theme === "dark" ? "light" : "dark")
    .then(() => render())
    .catch((error) => showToast(`Tema değiştirilemedi: ${error.message}`, true));
});

document.addEventListener("input", (event) => {
  const ovality = event.target.closest("[data-drawing-ovality]");
  if (ovality) {
    const viewer = ovality.closest("[data-drawing-viewer]");
    const ovalityValue = viewer.querySelector("[data-drawing-ovality-value]");
    ovalityValue.textContent = `${ovality.value}%`;
    updateSelectedDrawingMarker(viewer, { ovality: Number(ovality.value) / 100 });
  }
  const stampSize = event.target.closest("[data-drawing-stamp-size]");
  const stampRotation = event.target.closest("[data-drawing-stamp-rotation]");
  if (stampSize || stampRotation) {
    updateSelectedDrawingStamp(
      event.target.closest("[data-drawing-viewer]"),
      stampSize ? "width" : "rotation",
      event.target.value,
    );
  }
  if (event.target.id === "reference-search") applyReferenceFilter();
  if (event.target.closest("#records-filters")) applyRecordFilters();
  if (event.target.closest("#control-form")) updateControlPreview();
  if (event.target.matches('#template-form [name="dimensionName"]')) refreshEditorDrawing();
  if (event.target.closest("#export-template") || event.target.closest("#export-from") || event.target.closest("#export-to") || event.target.closest("#export-lot")) updateExportPreview();
});

document.addEventListener("keydown", (event) => {
  const viewers = [...document.querySelectorAll("[data-drawing-viewer]")];
  if (event.key === "Escape") {
    const activeViewer = viewers.find((viewer) => drawingViewerStates.get(viewer)?.stampMode);
    if (activeViewer) {
      event.preventDefault();
      setDrawingStampMode(activeViewer, false);
      return;
    }
  }
  if (event.key !== "Delete" && event.key !== "Backspace") return;
  if (event.target.matches("input, textarea, select, [contenteditable='true']")) return;
  const selectedViewer = viewers.find((viewer) => drawingViewerStates.get(viewer)?.selectedStampId);
  if (!selectedViewer) return;
  event.preventDefault();
  deleteSelectedDrawingStamp(selectedViewer);
});

document.addEventListener("change", async (event) => {
  if (event.target.closest("#records-filters")) applyRecordFilters();
  if (event.target.matches("#export-template, #export-from, #export-to, #export-lot, #export-shift, #export-result")) updateExportPreview();
  if (event.target.matches("[data-drawing-characteristic]")) {
    const viewer = event.target.closest("[data-drawing-viewer]");
    updateDrawingMarkerControls(viewer);
    drawDrawingOverlay(viewer);
  }
  if (event.target.matches("[data-drawing-marker-shape]")) {
    const viewer = event.target.closest("[data-drawing-viewer]");
    const shape = event.target.value === "oval" ? "oval" : "line";
    viewer.querySelector("[data-drawing-ovality-control]").hidden = shape !== "oval";
    const ovality = Number(viewer.querySelector("[data-drawing-ovality]")?.value || 45) / 100;
    updateSelectedDrawingMarker(viewer, {
      shape,
      ovality,
    });
    drawDrawingOverlay(viewer);
  }
  if (event.target.matches("#template-excel-file")) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      await importTemplateExcel(file);
    } catch (error) {
      showToast(`Excel içe aktarılamadı: ${error.message}`, true);
    }
    return;
  }
  if (event.target.matches("#template-drawing-file")) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await loadTemplateDrawingFile(file);
    } catch (error) {
      event.target.value = "";
      showToast(error.message, true);
    }
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (form.id === "setup-form") {
    event.preventDefault();
    if (!form.reportValidity()) return;
    await submitSetup(form);
  } else if (form.id === "login-form") {
    event.preventDefault();
    if (!form.reportValidity()) return;
    await submitLogin(form);
  } else if (form.id === "user-form") {
    event.preventDefault();
    if (!form.reportValidity()) return;
    try {
      await createUserAccount(form);
    } catch (error) {
      showToast(`Kullanıcı oluşturulamadı: ${error.message}`, true);
    }
  } else if (form.id === "credential-form") {
    event.preventDefault();
    if (!form.reportValidity()) return;
    try {
      await updateOwnCredentials(form);
    } catch (error) {
      showToast(`Giriş bilgileri güncellenemedi: ${error.message}`, true);
    }
  } else if (form.id === "template-form") {
    event.preventDefault();
    saveTemplateForm(form).catch((error) => showToast(error.message, true));
  } else if (form.id === "control-form") {
    event.preventDefault();
    try {
      if (currentUser.role === "admin" && !form.reportValidity()) return;
      const saved = await saveControlForm(form);
      return saved;
    } catch (error) {
      showToast(error.message, true);
    }
  } else if (form.matches("[data-master-form]")) {
    event.preventDefault();
    const name = new FormData(form).get("name").trim();
    if (!name) return;
    const category = form.dataset.masterForm;
    if (!database.masters[category].includes(name)) database.masters[category].push(name);
    const saved = await persistDatabase();
    if (saved) showToast("Listeye kişi eklendi.");
    else database.masters[category].pop();
    render();
  }
});

dialog.addEventListener("click", (event) => {
  if (event.target === dialog) closeDialog();
});
dialog.addEventListener("cancel", (event) => {
  const viewer = dialog.querySelector("[data-drawing-viewer]");
  if (viewer && drawingViewerStates.get(viewer)?.stampMode) {
    event.preventDefault();
    setDrawingStampMode(viewer, false);
  }
});
dialog.addEventListener("close", () => clearDrawingViewers(dialog));
document.querySelector("#backup-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported.templates) || !Array.isArray(imported.records) || !imported.masters) {
      throw new TypeError("Dosya geçerli bir Proses Kontrol yedeği değil.");
    }
    const importedAssets = imported.drawingAssets || [];
    if (!Array.isArray(importedAssets)) throw new TypeError("Yedekteki teknik resim listesi geçersiz.");
    const assetIds = new Map();
    const uploadedIds = [];
    for (const asset of importedAssets) {
      const blob = dataUrlToBlob(asset.dataUrl, asset.name);
      const id = await saveDrawingAsset(blob, { name: asset.name, mimeType: asset.mimeType });
      assetIds.set(asset.id, id);
      uploadedIds.push(id);
    }
    for (const template of imported.templates) {
      if (template.drawingAssetId) template.drawingAssetId = assetIds.get(template.drawingAssetId) || null;
      if (template.originalDrawingAssetId) template.originalDrawingAssetId = assetIds.get(template.originalDrawingAssetId) || null;
      else template.originalDrawingAssetId = template.drawingAssetId || null;
    }
    for (const record of imported.records) {
      if (record.drawingAssetId) record.drawingAssetId = assetIds.get(record.drawingAssetId) || null;
    }
    delete imported.drawingAssets;
    const previousDatabase = database;
    const previousVersion = stateVersion;
    database = imported;
    const saved = await persistDatabase();
    if (!saved) {
      database = previousDatabase;
      stateVersion = previousVersion;
      for (const id of uploadedIds) {
        try {
          await deleteDrawingAsset(id);
        } catch (cleanupError) {
          showToast(`Yedek yüklenemedi ve teknik resim temizlenemedi: ${cleanupError.message}`, true);
        }
      }
      return;
    }
    navigate(currentUser.role === "operator" ? "dashboard" : "dashboard");
    showToast("Yedek başarıyla yüklendi.");
  } catch (error) {
    showToast(`Yedek yüklenemedi: ${error.message}`, true);
  } finally {
    event.target.value = "";
  }
});

initializeApp();

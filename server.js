import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { calculateOverallResult, computeDeviation, PROCESS_QUESTIONS } from "./web/core.js";
import { createExcelExportBuffer } from "./excel-export.js";
import { inspectExcelTemplate } from "./excel-import.js";
import { ProcessStore } from "./server-db.js";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(projectRoot, "web");
const pdfRoot = path.resolve(projectRoot, "node_modules", "pdfjs-dist", "build");
const pdfLibRoot = path.resolve(projectRoot, "node_modules", "pdf-lib", "dist");
const excelMimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const drawingTypes = new Map([
  ["application/pdf", { extension: "pdf", signature: (buffer) => buffer.subarray(0, 5).toString("ascii") === "%PDF-" }],
  ["image/png", { extension: "png", signature: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ["image/jpeg", { extension: "jpg", signature: (buffer) => buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255 }],
]);
const scrypt = promisify(crypto.scrypt);
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const minimumPasswordLength = 8;
const defaultAdminPassword = "adminadmin";
const maxJsonBytes = 25 * 1024 * 1024;
const maxDrawingBytes = 40 * 1024 * 1024;
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};

function httpError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function sendJson(response, statusCode, value, headers = {}) {
  const body = JSON.stringify(value);
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(body);
}

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let exceeded = false;
    const chunks = [];
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        exceeded = true;
        chunks.length = 0;
      } else if (!exceeded) {
        chunks.push(chunk);
      }
    });
    request.on("end", () => {
      if (exceeded) {
        reject(httpError("İstek izin verilen boyutu aşıyor.", 413));
        return;
      }
      resolve(Buffer.concat(chunks));
    });
    request.on("error", reject);
    request.on("aborted", () => reject(httpError("İstek tamamlanmadan bağlantı kesildi.", 400)));
  });
}

async function readJsonBody(request) {
  if (!String(request.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
    throw httpError("İstek JSON biçiminde olmalıdır.", 415);
  }
  try {
    return JSON.parse((await readBody(request, maxJsonBytes)).toString("utf8"));
  } catch (error) {
    if (error.statusCode) throw error;
    throw httpError("İstek geçerli JSON değil.", 400);
  }
}

function readCookies(request) {
  return Object.fromEntries(String(request.headers.cookie || "").split(";").map((part) => {
    const separator = part.indexOf("=");
    return separator < 0
      ? ["", ""]
      : [part.slice(0, separator).trim(), decodeURIComponent(part.slice(separator + 1).trim())];
  }).filter(([name]) => name));
}

function requestIp(request) {
  return String(request.socket.remoteAddress || "").replace(/^::ffff:/, "");
}

function isLoopback(request) {
  const ip = requestIp(request);
  return ip === "127.0.0.1" || ip === "::1";
}

function checkSameOrigin(request, secure) {
  const origin = request.headers.origin;
  if (!origin) return;
  const expected = `${secure ? "https" : "http"}://${request.headers.host}`;
  if (origin !== expected) throw httpError("İstek kaynağı doğrulanamadı.", 403);
}

function parsePath(request) {
  try {
    return new URL(request.url, `http://${request.headers.host}`).pathname;
  } catch {
    throw httpError("İstek adresi geçersiz.", 400);
  }
}

function parseJsonState(value) {
  if (!value || !Array.isArray(value.templates) || !Array.isArray(value.records) || !value.masters) {
    throw httpError("Veri yapısı geçersiz.", 400);
  }
  for (const key of ["operators", "inspectors", "devices"]) {
    if (!Array.isArray(value.masters[key])) throw httpError("Yönetim listeleri geçersiz.", 400);
  }
  if (value.theme !== "light" && value.theme !== "dark") throw httpError("Görünüm teması geçersiz.", 400);
  if (value.users !== undefined) throw httpError("Kullanıcı hesapları uygulama verilerinden ayrı tutulmalıdır.", 400);
  return {
    templates: value.templates,
    records: value.records,
    masters: value.masters,
    theme: value.theme,
    auditLogs: Array.isArray(value.auditLogs) ? value.auditLogs.slice(-50) : [],
  };
}

function validateDrawingReferences(state, store) {
  const assetIds = new Set(store.listDrawings().map((asset) => asset.id));
  for (const item of [...state.templates, ...state.records]) {
    if (item.drawingAssetId && !assetIds.has(item.drawingAssetId)
      || item.originalDrawingAssetId && !assetIds.has(item.originalDrawingAssetId)) {
      throw httpError("Kayıttaki teknik resim dosyası sunucuda bulunamadı.", 400);
    }
  }
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}

function validateCredentials(username, password, displayName = username) {
  const cleanUsername = String(username || "").trim();
  const cleanDisplayName = String(displayName || "").trim();
  const cleanPassword = String(password || "");
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(cleanUsername)) {
    throw httpError("Kullanıcı adı 3–32 karakter olmalı; harf, sayı, nokta, tire veya alt çizgi kullanın.");
  }
  if (cleanPassword.length < minimumPasswordLength || cleanPassword.length > 200) {
    throw httpError(`Şifre en az ${minimumPasswordLength}, en fazla 200 karakter olmalıdır.`);
  }
  if (!cleanDisplayName || cleanDisplayName.length > 80) {
    throw httpError("Görünen ad 1–80 karakter olmalıdır.");
  }
  return { username: cleanUsername, password: cleanPassword, displayName: cleanDisplayName };
}

async function createPasswordHash(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return { passwordSalt: salt.toString("hex"), passwordHash: Buffer.from(hash).toString("hex") };
}

async function verifyPassword(password, user) {
  const expected = Buffer.from(user.passwordHash, "hex");
  const received = Buffer.from(await scrypt(password, Buffer.from(user.passwordSalt, "hex"), expected.length));
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

function createEmptyState() {
  return {
    templates: [],
    records: [],
    masters: { operators: [], inspectors: [], devices: [] },
    theme: "light",
    auditLogs: [],
  };
}

function sanitizeRecord(input, user, state) {
  if (!input || typeof input !== "object") throw httpError("Kontrol kaydı geçersiz.");
  const template = state.templates.find((item) => item.id === input.templateId);
  if (!template) throw httpError("Kontrol planı bulunamadı.", 409);

  const recordDate = String(input.recordDate || "");
  const recordTime = String(input.recordTime || "");
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(recordDate) ? Date.parse(`${recordDate}T00:00:00Z`) : Number.NaN;
  if (!Number.isFinite(parsedDate) || new Date(parsedDate).toISOString().slice(0, 10) !== recordDate) {
    throw httpError("Kontrol tarihi geçersiz.");
  }
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(recordTime)) throw httpError("Kontrol saati 00:00–23:59 biçiminde olmalıdır.");
  if (!["A", "B", "C"].includes(input.shift)) throw httpError("Vardiya seçimi geçersiz.");
  if (!["Seribaşı/Üretimbaşı", "Proses Kontrol", "Son Kontrol"].includes(input.controlType)) {
    throw httpError("Kontrol türü geçersiz.");
  }
  const productionLot = String(input.productionLot || "").trim();
  if (!productionLot || productionLot.length > 100) throw httpError("Üretim lotu zorunludur (en fazla 100 karakter).");
  if (!["OK", "NOK"].includes(input.visualResult)) throw httpError("Görsel kontrol sonucu geçersiz.");
  if (!Array.isArray(input.measurements) || input.measurements.length !== template.characteristics.length) {
    throw httpError("Ölçü listesi güncel kontrol planıyla uyuşmuyor.", 409);
  }

  const measurements = template.characteristics.map((characteristic) => {
    const inputMeasurement = input.measurements.find((item) => item && item.characteristicId === characteristic.id);
    const eyeCount = Math.max(1, Number(characteristic.eyeCount) || 1);
    if (!inputMeasurement || !Array.isArray(inputMeasurement.values) || inputMeasurement.values.length !== eyeCount) {
      throw httpError(`${characteristic.name}: Göz ölçümleri eksik veya güncel planla uyuşmuyor.`, 409);
    }
    const values = inputMeasurement.values.map((value) => {
      if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return Number.NaN;
      return typeof value === "string" ? Number(value.replace(",", ".")) : Number(value);
    });
    if (values.some((value) => !Number.isFinite(value))) throw httpError(`${characteristic.name}: Sayısal ölçüm geçersiz.`);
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

  const processAnswers = Object.fromEntries(PROCESS_QUESTIONS.map((question) => {
    const answer = String(input.processAnswers?.[question.key] || "");
    const validAnswers = question.key === "pq_alt_device" ? ["Kullanılmadı", "Kullanılıyor"] : ["OK", "NOK"];
    if (!validAnswers.includes(answer)) throw httpError("Proses kontrol yanıtlarından biri geçersiz.");
    return [question.key, answer];
  }));
  const overallResult = calculateOverallResult(input.visualResult, measurements, processAnswers);

  return {
    id: `record-${crypto.randomUUID()}`,
    templateId: template.id,
    recordDate,
    recordTime,
    shift: input.shift,
    controlType: input.controlType,
    productionLot,
    materialLot: String(input.materialLot || "").trim().slice(0, 100),
    operatorName: user.role === "operator" ? user.displayName : String(input.operatorName || "").trim().slice(0, 80),
    inspectorName: user.role === "operator" ? "" : String(input.inspectorName || "").trim().slice(0, 80),
    visualResult: input.visualResult,
    visualNote: String(input.visualNote || "").trim().slice(0, 1000),
    overallResult,
    explanation: String(input.explanation || "").trim().slice(0, 2000),
    measurements,
    drawingAssetId: template.drawingAssetId || null,
    processAnswers,
    status: "completed",
  };
}

function referencedDrawing(state, id) {
  return state.templates.some((template) => template.drawingAssetId === id || template.originalDrawingAssetId === id)
    || state.records.some((record) => record.drawingAssetId === id);
}

export function createAppServer(options = {}) {
  const dataDirectory = path.resolve(options.dataDirectory || process.env.PROCESS_CONTROL_DATA_DIR || path.join(projectRoot, "data"));
  const store = options.store || new ProcessStore(dataDirectory);
  const sessions = new Map();
  const loginFailures = new Map();
  const secure = Boolean(options.secure);

  function getSession(request, response) {
    const token = readCookies(request).pk_session;
    const session = token ? sessions.get(token) : null;
    if (!session || session.expiresAt <= Date.now()) {
      if (token) sessions.delete(token);
      if (token) response.setHeader("Set-Cookie", "pk_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
      return null;
    }
    const user = store.getUserById(session.userId);
    if (!user) {
      sessions.delete(token);
      response.setHeader("Set-Cookie", "pk_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
      return null;
    }
    return { token, user };
  }

  function requireUser(request, response, roles = null) {
    const session = getSession(request, response);
    if (!session) throw httpError("Devam etmek için giriş yapın.", 401);
    if (roles && !roles.includes(session.user.role)) throw httpError("Bu işlem için yetkiniz yok.", 403);
    return session;
  }

  function setSessionCookie(response, token) {
    const secureFlag = secure ? "; Secure" : "";
    response.setHeader("Set-Cookie", `pk_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(sessionLifetimeMs / 1000)}${secureFlag}`);
  }

  async function handleApi(request, response, pathname) {
    const method = request.method;
    if (method !== "GET" && method !== "HEAD") checkSameOrigin(request, secure);

    if (method === "GET" && pathname === "/api/status") {
      sendJson(response, 200, store.getStatus());
      return;
    }

    if (method === "POST" && pathname === "/api/setup") {
      if (!isLoopback(request)) throw httpError("İlk yönetici hesabı yalnızca sunucu bilgisayarından oluşturulabilir.", 403);
      if (store.getStatus().initialized) throw httpError("İlk yönetici hesabı zaten oluşturulmuş.", 409);
      const input = await readJsonBody(request);
      const credentials = validateCredentials(input.username, input.password, input.displayName || "Yönetici");
      const hash = await createPasswordHash(credentials.password);
      const user = {
        id: crypto.randomUUID(),
        username: credentials.username,
        displayName: credentials.displayName,
        mustChangePassword: credentials.password === defaultAdminPassword,
        ...hash,
        createdAt: new Date().toISOString(),
      };
      store.initializeAdmin(user, createEmptyState());
      const token = crypto.randomBytes(32).toString("hex");
      sessions.set(token, { userId: user.id, expiresAt: Date.now() + sessionLifetimeMs });
      setSessionCookie(response, token);
      sendJson(response, 201, { user: publicUser({ ...user, role: "admin" }) });
      return;
    }

    if (method === "POST" && pathname === "/api/login") {
      const ip = requestIp(request);
      const failures = loginFailures.get(ip) || { count: 0, resetAt: Date.now() + 10 * 60 * 1000 };
      if (failures.resetAt <= Date.now()) {
        failures.count = 0;
        failures.resetAt = Date.now() + 10 * 60 * 1000;
      }
      if (failures.count >= 10) throw httpError("Çok fazla hatalı giriş denemesi. Birkaç dakika sonra tekrar deneyin.", 429);
      const input = await readJsonBody(request);
      const username = String(input.username || "").trim();
      const user = store.getUserByUsername(username);
      if (!user || !(await verifyPassword(String(input.password || ""), user))) {
        failures.count += 1;
        loginFailures.set(ip, failures);
        throw httpError("Kullanıcı adı veya şifre hatalı.", 401);
      }
      if (user.mustChangePassword && !isLoopback(request)) {
        throw httpError("Varsayılan şifreyle yalnızca PC’den giriş yapılabilir. Önce PC’de Yönetim bölümünden şifrenizi değiştirin.", 403);
      }
      loginFailures.delete(ip);
      const token = crypto.randomBytes(32).toString("hex");
      sessions.set(token, { userId: user.id, expiresAt: Date.now() + sessionLifetimeMs });
      setSessionCookie(response, token);
      sendJson(response, 200, { user: publicUser(user) });
      return;
    }

    if (method === "GET" && pathname === "/api/session") {
      const session = getSession(request, response);
      sendJson(response, 200, { user: session ? publicUser(session.user) : null });
      return;
    }

    if (method === "POST" && pathname === "/api/logout") {
      const session = requireUser(request, response);
      sessions.delete(session.token);
      response.setHeader("Set-Cookie", "pk_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
      sendJson(response, 200, { ok: true });
      return;
    }

    if (method === "GET" && pathname === "/api/state") {
      const { user } = requireUser(request, response);
      const stored = store.getState();
      if (!stored) throw httpError("Uygulama veritabanı henüz başlatılmadı.", 503);
      const data = user.role === "admin"
        ? stored.data
        : { ...stored.data, records: [], auditLogs: [], masters: { operators: [], inspectors: [], devices: [] } };
      sendJson(response, 200, { data, version: stored.version });
      return;
    }

    if (method === "PUT" && pathname === "/api/state") {
      requireUser(request, response, ["admin"]);
      const input = await readJsonBody(request);
      const data = parseJsonState(input.data);
      validateDrawingReferences(data, store);
      const version = store.saveState(data, Number(input.version));
      sendJson(response, 200, { version });
      return;
    }

    if (method === "POST" && pathname === "/api/records") {
      const { user } = requireUser(request, response, ["admin", "operator"]);
      const stored = store.getState();
      if (!stored) throw httpError("Uygulama veritabanı henüz başlatılmadı.", 503);
      const record = sanitizeRecord(await readJsonBody(request), user, stored.data);
      const saved = store.appendRecord(record);
      sendJson(response, 201, { record: saved.record, version: saved.version });
      return;
    }

    if (method === "GET" && pathname === "/api/users") {
      requireUser(request, response, ["admin"]);
      sendJson(response, 200, { users: store.listUsers() });
      return;
    }

    if (method === "POST" && pathname === "/api/account/credentials") {
      const session = requireUser(request, response, ["admin"]);
      const currentUser = store.getUserByUsername(session.user.username);
      if (!currentUser) throw httpError("Kullanıcı bulunamadı.", 404);
      const input = await readJsonBody(request);
      const credentials = validateCredentials(input.username, input.password, session.user.displayName);
      if (!(await verifyPassword(String(input.currentPassword || ""), currentUser))) {
        throw httpError("Mevcut şifre doğru değil.", 403);
      }
      if (credentials.password === defaultAdminPassword) {
        throw httpError("Başlangıç şifresi yeni şifre olarak kullanılamaz.");
      }
      if (await verifyPassword(credentials.password, currentUser)) {
        throw httpError("Yeni şifre mevcut şifreden farklı olmalıdır.");
      }
      const hash = await createPasswordHash(credentials.password);
      const user = store.updateUserCredentials(
        session.user.id,
        credentials.username,
        hash.passwordSalt,
        hash.passwordHash,
      );
      for (const [token, item] of sessions) {
        if (item.userId === user.id && token !== session.token) sessions.delete(token);
      }
      sendJson(response, 200, { user: publicUser(user) });
      return;
    }

    if (method === "POST" && pathname === "/api/users") {
      requireUser(request, response, ["admin"]);
      const input = await readJsonBody(request);
      const credentials = validateCredentials(input.username, input.password, input.displayName);
      if (!["admin", "operator"].includes(input.role)) throw httpError("Kullanıcı rolü geçersiz.");
      if (credentials.password === defaultAdminPassword) throw httpError("Başlangıç şifresi yeni hesaplarda kullanılamaz.");
      if (store.getUserByUsername(credentials.username)) throw httpError("Bu kullanıcı adı zaten kullanılıyor.", 409);
      const hash = await createPasswordHash(credentials.password);
      const user = store.createUser({
        id: crypto.randomUUID(),
        username: credentials.username,
        displayName: credentials.displayName,
        role: input.role,
        ...hash,
        createdAt: new Date().toISOString(),
      });
      sendJson(response, 201, { user });
      return;
    }

    const userDeleteMatch = pathname.match(/^\/api\/users\/([a-f0-9-]{36})$/);
    if (method === "DELETE" && userDeleteMatch) {
      const session = requireUser(request, response, ["admin"]);
      const id = userDeleteMatch[1];
      if (id === session.user.id) throw httpError("Kendi hesabınızı silemezsiniz.", 409);
      if (!store.deleteUser(id)) throw httpError("Kullanıcı bulunamadı.", 404);
      for (const [token, item] of sessions) {
        if (item.userId === id) sessions.delete(token);
      }
      sendJson(response, 200, { ok: true });
      return;
    }

    if (method === "POST" && pathname === "/api/drawings") {
      requireUser(request, response, ["admin"]);
      const mimeType = String(request.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      const drawingType = drawingTypes.get(mimeType);
      if (!drawingType) throw httpError("Yalnızca PNG, JPG veya PDF teknik resimleri yükleyebilirsiniz.", 415);
      const buffer = await readBody(request, maxDrawingBytes);
      if (!buffer.length || !drawingType.signature(buffer)) throw httpError("Teknik resim dosyasının içeriği veya biçimi geçersiz.", 400);
      let name;
      try {
        name = decodeURIComponent(String(request.headers["x-drawing-name"] || "teknik-resim"));
      } catch {
        throw httpError("Teknik resim dosya adı geçersiz.", 400);
      }
      name = path.basename(name).replace(/[\u0000-\u001f]/g, "").trim().slice(0, 180) || `teknik-resim.${drawingType.extension}`;
      const id = crypto.randomUUID();
      const fileName = `${id}.${drawingType.extension}`;
      const filePath = path.join(store.drawingsDirectory, fileName);
      await fs.promises.writeFile(filePath, buffer, { flag: "wx" });
      try {
        store.addDrawing({ id, name, mimeType, fileName, byteLength: buffer.length, createdAt: new Date().toISOString() });
      } catch (error) {
        await fs.promises.rm(filePath, { force: true });
        throw error;
      }
      sendJson(response, 201, { id, name, mimeType });
      return;
    }

    const drawingMatch = pathname.match(/^\/api\/drawings\/([a-f0-9-]{36})$/);
    if (drawingMatch && method === "GET") {
      const { user } = requireUser(request, response, ["admin", "operator"]);
      const asset = store.getDrawing(drawingMatch[1]);
      if (!asset) throw httpError("Teknik resim bulunamadı.", 404);
      if (user.role === "operator" && !referencedDrawing(store.getState().data, asset.id)) {
        throw httpError("Bu teknik resme erişim yetkiniz yok.", 403);
      }
      const filePath = path.join(store.drawingsDirectory, asset.fileName);
      const stat = await fs.promises.stat(filePath).catch(() => null);
      if (!stat || !stat.isFile()) throw httpError("Teknik resim dosyası sunucuda bulunamadı.", 404);
      response.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Length": stat.size,
        "Content-Type": asset.mimeType,
        "X-Drawing-Name": encodeURIComponent(asset.name),
        "X-Content-Type-Options": "nosniff",
      });
      fs.createReadStream(filePath).pipe(response);
      return;
    }

    if (drawingMatch && method === "DELETE") {
      requireUser(request, response, ["admin"]);
      const asset = store.getDrawing(drawingMatch[1]);
      if (!asset) {
        sendJson(response, 200, { ok: true });
        return;
      }
      if (referencedDrawing(store.getState().data, asset.id)) {
        throw httpError("Hala kullanımda olan teknik resim silinemez.", 409);
      }
      store.removeDrawing(asset.id);
      await fs.promises.rm(path.join(store.drawingsDirectory, asset.fileName), { force: true });
      sendJson(response, 200, { ok: true });
      return;
    }

    if (method === "POST" && pathname === "/api/export-xlsx") {
      requireUser(request, response, ["admin"]);
      const input = await readJsonBody(request);
      const buffer = await createExcelExportBuffer(input?.records);
      response.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Length": buffer.byteLength,
        "Content-Type": excelMimeType,
        "X-Content-Type-Options": "nosniff",
      });
      response.end(buffer);
      return;
    }

    if (method === "POST" && pathname === "/api/import-xlsx") {
      requireUser(request, response, ["admin"]);
      if (!String(request.headers["content-type"] || "").toLowerCase().startsWith(excelMimeType)) {
        throw httpError("Yalnızca .xlsx çalışma kitapları içe aktarılabilir.", 415);
      }
      const buffer = await readBody(request, 20 * 1024 * 1024);
      const result = await inspectExcelTemplate(buffer);
      sendJson(response, 200, result);
      return;
    }

    if (pathname.startsWith("/api/")) throw httpError("API adresi bulunamadı.", 404);
    if (method !== "GET" && method !== "HEAD") throw httpError("Bu HTTP yöntemi desteklenmiyor.", 405);
    serveStatic(request, response, pathname);
  }

  function serveStatic(request, response, pathname) {
    const isPdfAsset = pathname.startsWith("/pdfjs/");
    const isPdfLibAsset = pathname.startsWith("/pdf-lib/");
    const assetRoot = isPdfAsset ? pdfRoot : isPdfLibAsset ? pdfLibRoot : webRoot;
    const requestedPath = pathname === "/" ? "/index.html"
      : isPdfAsset ? pathname.slice(6)
        : isPdfLibAsset ? pathname.slice(8) : pathname;
    const filePath = path.resolve(assetRoot, `.${requestedPath}`);
    if (filePath !== assetRoot && !filePath.startsWith(`${assetRoot}${path.sep}`)) {
      sendJson(response, 403, { error: "Erişim reddedildi." });
      return;
    }
    fs.stat(filePath, (statError, stats) => {
      if (statError || !stats.isFile()) {
        sendJson(response, 404, { error: "Dosya bulunamadı." });
        return;
      }
      response.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Length": stats.size,
        "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "same-origin",
      });
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      fs.createReadStream(filePath).pipe(response);
    });
  }

  const server = (options.key && options.cert)
    ? https.createServer({ key: options.key, cert: options.cert }, (request, response) => route(request, response))
    : http.createServer((request, response) => route(request, response));

  function route(request, response) {
    let pathname;
    try {
      pathname = parsePath(request);
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
      return;
    }
    Promise.resolve(handleApi(request, response, pathname)).catch((error) => {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      const statusCode = error.statusCode || 500;
      if (statusCode >= 500) console.error(`İstek işlenemedi: ${error.message}`);
      sendJson(response, statusCode, { error: statusCode >= 500 ? "Sunucuda beklenmeyen bir hata oluştu." : error.message });
    });
  }

  return { server, store, sessions };
}

function isEntryPoint() {
  return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isEntryPoint()) {
  const keyPath = process.env.PROCESS_CONTROL_TLS_KEY;
  const certPath = process.env.PROCESS_CONTROL_TLS_CERT;
  if (Boolean(keyPath) !== Boolean(certPath)) {
    console.error("HTTPS için PROCESS_CONTROL_TLS_KEY ve PROCESS_CONTROL_TLS_CERT birlikte ayarlanmalıdır.");
    process.exitCode = 1;
  } else {
    const options = {
      dataDirectory: process.env.PROCESS_CONTROL_DATA_DIR,
      secure: Boolean(keyPath),
      ...(keyPath ? { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) } : {}),
    };
    const { server } = createAppServer(options);
    const host = process.env.HOST || "0.0.0.0";
    const port = Number(process.env.PORT || 4173);
    server.listen(port, host, () => {
      const protocol = keyPath ? "https" : "http";
      console.log(`Proses Kontrol sunucusu: ${protocol}://${host}:${port}`);
      if (!keyPath) console.warn("Uyarı: HTTPS yapılandırılmadı; LAN üzerinden giriş bilgileri şifrelenmeden taşınır. Güvenilir, özel ağ dışında kullanmayın.");
    });
    server.on("error", (error) => {
      console.error(`Proses Kontrol sunucusu başlatılamadı: ${error.message}`);
      process.exitCode = 1;
    });
  }
}

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createAppServer } from "../server.js";
import { ProcessStore } from "../server-db.js";
import { PROCESS_QUESTIONS } from "./core.js";

const initialState = {
  templates: [{
    id: "tpl-test",
    partNo: "PART-100",
    partName: "TEST PARÇA",
    customer: "TEST",
    revision: "01",
    characteristics: [{
      id: "dim-1",
      name: "Boy",
      lowerLimit: 1,
      upperLimit: 3,
      eyeCount: 2,
      method: "Kumpas",
      frequency: "Saatlik",
      drawingMarker: null,
    }],
  }],
  records: [],
  masters: { operators: [], inspectors: [], devices: [] },
  theme: "light",
  auditLogs: [],
};
const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=", "base64");

async function postJson(baseUrl, route, body, cookie) {
  return fetch(`${baseUrl}${route}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("adds the password-change flag to an existing user database", () => {
  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "proses-kontrol-db-migration-"));
  const database = new DatabaseSync(path.join(dataDirectory, "proses-kontrol.sqlite"));
  database.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'operator')),
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    INSERT INTO users VALUES ('user-1', 'legacy', 'Legacy Admin', 'admin', 'salt', 'hash', '2026-01-01');
  `);
  database.close();

  const store = new ProcessStore(dataDirectory);
  try {
    assert.equal(store.getUserByUsername("legacy").mustChangePassword, 0);
    assert.ok(store.database.prepare("PRAGMA table_info(users)").all()
      .some((column) => column.name === "must_change_password"));
  } finally {
    store.close();
    fs.rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test("central API authenticates roles and only allows operators to create validated records", async () => {
  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "proses-kontrol-api-"));
  const app = createAppServer({ dataDirectory });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  try {
    const setupResponse = await postJson(baseUrl, "/api/setup", {
      username: "admin",
      password: "adminadmin",
    });
    assert.equal(setupResponse.status, 201);
    const setupResult = await setupResponse.json();
    assert.equal(setupResult.user.displayName, "Yönetici");
    assert.equal(setupResult.user.mustChangePassword, true);
    const adminCookie = setupResponse.headers.get("set-cookie").split(";")[0];

    const originalDrawingResponse = await fetch(`${baseUrl}/api/drawings`, {
      method: "POST",
      headers: {
        "Content-Type": "image/png",
        "X-Drawing-Name": encodeURIComponent("original.png"),
        Cookie: adminCookie,
      },
      body: tinyPng,
    });
    assert.equal(originalDrawingResponse.status, 201);
    const originalDrawing = await originalDrawingResponse.json();

    const credentialResponse = await postJson(baseUrl, "/api/account/credentials", {
      username: "admin",
      currentPassword: "adminadmin",
      password: "AdminSecure8",
    }, adminCookie);
    assert.equal(credentialResponse.status, 200);
    assert.equal((await credentialResponse.json()).user.mustChangePassword, false);

    const reusedDefaultPassword = await postJson(baseUrl, "/api/account/credentials", {
      username: "admin",
      currentPassword: "AdminSecure8",
      password: "adminadmin",
    }, adminCookie);
    assert.equal(reusedDefaultPassword.status, 400);

    const emptyStateResponse = await fetch(`${baseUrl}/api/state`, { headers: { Cookie: adminCookie } });
    const emptyState = await emptyStateResponse.json();
    assert.equal(emptyState.data.templates.length, 0);

    const seedResponse = await fetch(`${baseUrl}/api/state`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({
        data: {
          ...initialState,
          templates: initialState.templates.map((template) => ({
            ...template,
            originalDrawingAssetId: originalDrawing.id,
          })),
        },
        version: emptyState.version,
      }),
    });
    assert.equal(seedResponse.status, 200);
    const seededVersion = (await seedResponse.json()).version;

    const createUserResponse = await postJson(baseUrl, "/api/users", {
      username: "operator1",
      password: "Oper8pass",
      role: "operator",
    }, adminCookie);
    assert.equal(createUserResponse.status, 201);
    assert.equal((await createUserResponse.json()).user.displayName, "operator1");

    const loginResponse = await postJson(baseUrl, "/api/login", {
      username: "operator1",
      password: "Oper8pass",
    });
    assert.equal(loginResponse.status, 200);
    const operatorCookie = loginResponse.headers.get("set-cookie").split(";")[0];

    const operatorStateResponse = await fetch(`${baseUrl}/api/state`, { headers: { Cookie: operatorCookie } });
    const operatorState = await operatorStateResponse.json();
    assert.equal(operatorState.data.templates.length, 1);
    assert.deepEqual(operatorState.data.records, []);
    const operatorOriginalDrawing = await fetch(`${baseUrl}/api/drawings/${originalDrawing.id}`, {
      headers: { Cookie: operatorCookie },
    });
    assert.equal(operatorOriginalDrawing.status, 200);
    const deleteReferencedOriginal = await fetch(`${baseUrl}/api/drawings/${originalDrawing.id}`, {
      method: "DELETE",
      headers: { Cookie: adminCookie },
    });
    assert.equal(deleteReferencedOriginal.status, 409);

    const forbiddenUpdate = await fetch(`${baseUrl}/api/state`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: operatorCookie },
      body: JSON.stringify({ data: initialState, version: operatorState.version }),
    });
    assert.equal(forbiddenUpdate.status, 403);
    const forbiddenUsers = await fetch(`${baseUrl}/api/users`, { headers: { Cookie: operatorCookie } });
    assert.equal(forbiddenUsers.status, 403);

    const processAnswers = Object.fromEntries(PROCESS_QUESTIONS.map((question) => [
      question.key,
      question.key === "pq_alt_device" ? "Kullanılmadı" : "OK",
    ]));
    const recordResponse = await postJson(baseUrl, "/api/records", {
      templateId: "tpl-test",
      recordDate: "2026-12-04",
      recordTime: "14:30",
      shift: "A",
      controlType: "Proses Kontrol",
      productionLot: "LOT-1",
      operatorName: "Başka kullanıcı",
      visualResult: "OK",
      overallResult: "RED",
      measurements: [{ characteristicId: "dim-1", values: [2, 2] }],
      processAnswers,
    }, operatorCookie);
    assert.equal(recordResponse.status, 201);
    const saved = await recordResponse.json();
    assert.equal(saved.record.operatorName, "operator1");
    assert.equal(saved.record.overallResult, "KABUL");
    assert.equal(saved.version, seededVersion + 1);

    const operatorHistory = await fetch(`${baseUrl}/api/state`, { headers: { Cookie: operatorCookie } });
    assert.deepEqual((await operatorHistory.json()).data.records, []);
    const adminHistory = await fetch(`${baseUrl}/api/state`, { headers: { Cookie: adminCookie } });
    assert.equal((await adminHistory.json()).data.records.length, 1);

    const staleWrite = await fetch(`${baseUrl}/api/state`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ data: initialState, version: seededVersion }),
    });
    assert.equal(staleWrite.status, 409);

    const unauthenticated = await fetch(`${baseUrl}/api/state`);
    assert.equal(unauthenticated.status, 401);
  } finally {
    await new Promise((resolve, reject) => app.server.close((error) => error ? reject(error) : resolve()));
    app.store.close();
    fs.rmSync(dataDirectory, { recursive: true, force: true });
  }
});

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

function httpError(message, statusCode) {
  return Object.assign(new Error(message), { statusCode });
}

function transaction(database, operation) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export class ProcessStore {
  constructor(dataDirectory) {
    fs.mkdirSync(dataDirectory, { recursive: true });
    this.dataDirectory = dataDirectory;
    this.drawingsDirectory = path.join(dataDirectory, "drawings");
    fs.mkdirSync(this.drawingsDirectory, { recursive: true });
    this.database = new DatabaseSync(path.join(dataDirectory, "proses-kontrol.sqlite"));
    this.database.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS app_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        payload TEXT NOT NULL,
        version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL COLLATE NOCASE UNIQUE,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'operator')),
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        must_change_password INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS drawing_assets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_name TEXT NOT NULL UNIQUE,
        byte_length INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    const userColumns = this.database.prepare("PRAGMA table_info(users)").all();
    if (!userColumns.some((column) => column.name === "must_change_password")) {
      this.database.exec("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0");
    }
  }

  getStatus() {
    const users = this.database.prepare("SELECT COUNT(*) AS count FROM users").get().count;
    return { initialized: users > 0, userCount: users };
  }

  getState() {
    const row = this.database.prepare("SELECT payload, version FROM app_state WHERE id = 1").get();
    return row ? { data: JSON.parse(row.payload), version: row.version } : null;
  }

  initializeAdmin(user, initialState) {
    return transaction(this.database, () => {
      if (this.database.prepare("SELECT 1 FROM users LIMIT 1").get()) {
        throw httpError("İlk yönetici hesabı zaten oluşturulmuş.", 409);
      }
      this.database.prepare(`
        INSERT INTO users (
          id, username, display_name, role, password_salt, password_hash, created_at, must_change_password
        ) VALUES (?, ?, ?, 'admin', ?, ?, ?, ?)
      `).run(
        user.id,
        user.username,
        user.displayName,
        user.passwordSalt,
        user.passwordHash,
        user.createdAt,
        Number(Boolean(user.mustChangePassword)),
      );
      this.database.prepare("INSERT INTO app_state (id, payload, version) VALUES (1, ?, 1)")
        .run(JSON.stringify(initialState));
      return 1;
    });
  }

  saveState(data, expectedVersion) {
    return transaction(this.database, () => {
      const current = this.database.prepare("SELECT version FROM app_state WHERE id = 1").get();
      if (!current) throw httpError("Uygulama veritabanı henüz başlatılmadı.", 503);
      if (current.version !== expectedVersion) {
        throw httpError("Veriler başka bir kullanıcı tarafından güncellendi. Sayfayı yenileyip değişiklikleri tekrar deneyin.", 409);
      }
      const version = current.version + 1;
      this.database.prepare("UPDATE app_state SET payload = ?, version = ? WHERE id = 1")
        .run(JSON.stringify(data), version);
      return version;
    });
  }

  appendRecord(record) {
    return transaction(this.database, () => {
      const row = this.database.prepare("SELECT payload, version FROM app_state WHERE id = 1").get();
      if (!row) throw httpError("Uygulama veritabanı henüz başlatılmadı.", 503);
      const data = JSON.parse(row.payload);
      if (!data.templates.some((template) => template.id === record.templateId)) {
        throw httpError("Kontrol planı artık mevcut değil. Verileri yenileyip tekrar deneyin.", 409);
      }
      data.records.unshift(record);
      data.auditLogs ||= [];
      const template = data.templates.find((item) => item.id === record.templateId);
      data.auditLogs.push({
        action: "Kontrol kaydedildi",
        detail: `${template.partNo} · ${record.productionLot} · ${record.overallResult}`,
        time: new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" }).format(new Date()),
      });
      data.auditLogs = data.auditLogs.slice(-50);
      const version = row.version + 1;
      this.database.prepare("UPDATE app_state SET payload = ?, version = ? WHERE id = 1")
        .run(JSON.stringify(data), version);
      return { record, version };
    });
  }

  getUserByUsername(username) {
    return this.database.prepare(`
      SELECT id, username, display_name AS displayName, role, password_salt AS passwordSalt,
        password_hash AS passwordHash, must_change_password AS mustChangePassword
      FROM users WHERE username = ?
    `).get(username);
  }

  getUserById(id) {
    return this.database.prepare(`
      SELECT id, username, display_name AS displayName, role,
        must_change_password AS mustChangePassword
      FROM users WHERE id = ?
    `).get(id);
  }

  listUsers() {
    return this.database.prepare(`
      SELECT id, username, display_name AS displayName, role, created_at AS createdAt
      FROM users ORDER BY role, username COLLATE NOCASE
    `).all();
  }

  createUser(user) {
    this.database.prepare(`
      INSERT INTO users (
        id, username, display_name, role, password_salt, password_hash, created_at, must_change_password
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      user.id,
      user.username,
      user.displayName,
      user.role,
      user.passwordSalt,
      user.passwordHash,
      user.createdAt,
    );
    return this.getUserById(user.id);
  }

  updateUserCredentials(id, username, passwordSalt, passwordHash) {
    return transaction(this.database, () => {
    const conflictingUser = this.database.prepare("SELECT id FROM users WHERE username = ?").get(username);
    if (conflictingUser && conflictingUser.id !== id) {
      throw httpError("Bu kullanıcı adı zaten kullanılıyor.", 409);
    }
    const result = this.database.prepare(`
      UPDATE users
      SET username = ?, password_salt = ?, password_hash = ?, must_change_password = 0
      WHERE id = ?
    `).run(username, passwordSalt, passwordHash, id);
    if (result.changes === 0) throw httpError("Kullanıcı bulunamadı.", 404);
    return this.getUserById(id);
    });
  }

  deleteUser(id) {
    return transaction(this.database, () => {
      const user = this.database.prepare("SELECT role FROM users WHERE id = ?").get(id);
      if (!user) return false;
      if (user.role === "admin") {
        const admins = this.database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count;
        if (admins <= 1) throw httpError("Son yönetici hesabı silinemez.", 409);
      }
      this.database.prepare("DELETE FROM users WHERE id = ?").run(id);
      return true;
    });
  }

  addDrawing(asset) {
    this.database.prepare(`
      INSERT INTO drawing_assets (id, name, mime_type, file_name, byte_length, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(asset.id, asset.name, asset.mimeType, asset.fileName, asset.byteLength, asset.createdAt);
  }

  getDrawing(id) {
    return this.database.prepare(`
      SELECT id, name, mime_type AS mimeType, file_name AS fileName, byte_length AS byteLength
      FROM drawing_assets WHERE id = ?
    `).get(id);
  }

  listDrawings() {
    return this.database.prepare("SELECT id, name, mime_type AS mimeType FROM drawing_assets").all();
  }

  removeDrawing(id) {
    this.database.prepare("DELETE FROM drawing_assets WHERE id = ?").run(id);
  }

  close() {
    this.database.close();
  }
}

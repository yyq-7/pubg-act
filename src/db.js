const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");
const XLSX = require("xlsx");

const BUILTIN_FIELDS = [
  { key: "code", name: "编号", type: "string", builtin: 1, readonly: 1 },
  { key: "baseInfo", name: "初始信息", type: "string", builtin: 1 },
  { key: "purchasePrice", name: "进价", type: "number", builtin: 1 },
  { key: "salePrice", name: "售价", type: "number", builtin: 1 },
  { key: "profit", name: "利润", type: "number", builtin: 1 },
  { key: "highlights", name: "账号亮点", type: "string", builtin: 1 },
  {
    key: "status",
    name: "状态",
    type: "select",
    options: ["未售", "已售", "处理中"],
    builtin: 1
  },
  { key: "stockTime", name: "入库时间", type: "datetime", builtin: 1, readonly: 1 }
];

const BUILTIN_MAP = {
  code: "code",
  baseInfo: "base_info",
  purchasePrice: "purchase_price",
  salePrice: "sale_price",
  profit: "profit",
  highlights: "highlights",
  status: "status",
  stockTime: "stock_time"
};

function createDatabaseApi(userDataPath) {
  const databasePath = path.join(userDataPath, "data.db");
  console.log("数据库路径:", databasePath);
  let db;
  let statements;

  function closeDatabase() {
    if (db) {
      db.close();
      db = null;
    }
  }

  function createStatements(database) {
    return {
      selectFields: database.prepare("SELECT * FROM fields ORDER BY builtin DESC, created_at ASC"),
      selectRecords: database.prepare("SELECT * FROM records ORDER BY stock_time DESC, id DESC"),
      selectSettings: database.prepare("SELECT * FROM settings"),
      insertRecord: database.prepare(`
        INSERT INTO records (
          code, base_info, purchase_price, sale_price, profit, profit_manual,
          highlights, status, stock_time, extra_data, created_at, updated_at
        ) VALUES (
          @code, @base_info, @purchase_price, @sale_price, @profit, @profit_manual,
          @highlights, @status, @stock_time, @extra_data, @created_at, @updated_at
        )
      `),
      updateRecord: database.prepare(`
        UPDATE records
        SET base_info = @base_info,
            purchase_price = @purchase_price,
            sale_price = @sale_price,
            profit = @profit,
            profit_manual = @profit_manual,
            highlights = @highlights,
            status = @status,
            extra_data = @extra_data,
            updated_at = @updated_at
        WHERE id = @id
      `),
      deleteRecord: database.prepare("DELETE FROM records WHERE id = ?"),
      selectRecordByCode: database.prepare("SELECT 1 FROM records WHERE code = ? LIMIT 1"),
      insertField: database.prepare(`
        INSERT INTO fields (key, name, type, options, builtin, readonly, created_at)
        VALUES (@key, @name, @type, @options, @builtin, @readonly, @created_at)
        ON CONFLICT(key) DO UPDATE SET
          name = excluded.name,
          type = excluded.type,
          options = excluded.options
      `),
      deleteField: database.prepare("DELETE FROM fields WHERE key = ?"),
      upsertSetting: database.prepare(`
        INSERT INTO settings (key, value) VALUES (@key, @value)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `),
      clearRecords: database.prepare("DELETE FROM records")
    };
  }

  function initializeDatabase() {
    closeDatabase();
    db = new Database(databasePath);
    db.pragma("journal_mode = WAL");

    db.exec(`
    CREATE TABLE IF NOT EXISTS fields (
      key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      options TEXT DEFAULT '[]',
      builtin INTEGER DEFAULT 0,
      readonly INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      base_info TEXT DEFAULT '',
      purchase_price REAL DEFAULT 0,
      sale_price REAL DEFAULT 0,
      profit REAL DEFAULT 0,
      profit_manual INTEGER DEFAULT 0,
      highlights TEXT DEFAULT '',
      status TEXT DEFAULT '未售',
      stock_time TEXT NOT NULL,
      extra_data TEXT DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

    seedDefaults(db);
    statements = createStatements(db);
  }

  initializeDatabase();

  function getFields() {
    return statements.selectFields.all().map((field) => ({
      ...field,
      options: safeJsonParse(field.options, [])
    }));
  }

  function getRecords() {
    return statements.selectRecords.all().map((row) => formatRecord(row));
  }

  function getSettings() {
    const defaults = { allowManualProfit: false };
    for (const item of statements.selectSettings.all()) {
      defaults[item.key] = safeJsonParse(item.value, item.value);
    }
    return defaults;
  }

  function getAppState() {
    return {
      fields: getFields(),
      records: getRecords(),
      settings: getSettings()
    };
  }

  function createRecord() {
    const now = new Date().toISOString();
    const record = {
      code: generateUniqueCode(statements.selectRecordByCode),
      base_info: "",
      purchase_price: 0,
      sale_price: 0,
      profit: 0,
      profit_manual: 0,
      highlights: "",
      status: "未售",
      stock_time: now,
      extra_data: "{}",
      created_at: now,
      updated_at: now
    };
    const result = statements.insertRecord.run(record);
    return {
      ...formatRecord({ id: result.lastInsertRowid, ...record }),
      isNew: true
    };
  }

  function updateRecord(payload) {
    const fields = getFields();
    const fieldMap = Object.fromEntries(fields.map((field) => [field.key, field]));
    const current = db.prepare("SELECT * FROM records WHERE id = ?").get(payload.id);

    if (!current) {
      throw new Error("记录不存在");
    }

    const currentExtra = safeJsonParse(current.extra_data, {});
    const nextExtra = { ...currentExtra };

    const baseRecord = {
      id: payload.id,
      base_info: current.base_info,
      purchase_price: current.purchase_price,
      sale_price: current.sale_price,
      profit: current.profit,
      profit_manual: current.profit_manual,
      highlights: current.highlights,
      status: current.status,
      updated_at: new Date().toISOString()
    };
    let touchedPurchasePrice = false;
    let touchedSalePrice = false;
    let touchedProfit = false;

    for (const [key, incomingValue] of Object.entries(payload.changes || {})) {
      if (!fieldMap[key]) {
        continue;
      }

      if (BUILTIN_MAP[key]) {
        if (key === "profit" && !payload.allowManualProfit) {
          continue;
        }

        const normalized = normalizeValue(fieldMap[key], incomingValue);
        baseRecord[BUILTIN_MAP[key]] = normalized;
        if (key === "purchasePrice") {
          touchedPurchasePrice = true;
        }
        if (key === "salePrice") {
          touchedSalePrice = true;
        }
        if (key === "profit") {
          baseRecord.profit_manual = 1;
          touchedProfit = true;
        }
      } else {
        nextExtra[key] = normalizeValue(fieldMap[key], incomingValue);
      }
    }

    if (!payload.allowManualProfit) {
      baseRecord.profit = roundNumber(
        Number(baseRecord.sale_price || 0) - Number(baseRecord.purchase_price || 0)
      );
      baseRecord.profit_manual = 0;
    } else if (touchedProfit) {
      baseRecord.profit_manual = 1;
    } else if (touchedPurchasePrice || touchedSalePrice) {
      if (baseRecord.profit_manual) {
        baseRecord.profit = roundNumber(
          Number(baseRecord.sale_price || 0) - Number(baseRecord.purchase_price || 0)
        );
        baseRecord.profit_manual = 0;
      } else {
        baseRecord.profit = roundNumber(
          Number(baseRecord.sale_price || 0) - Number(baseRecord.purchase_price || 0)
        );
      }
    }

    baseRecord.extra_data = JSON.stringify(nextExtra);
    statements.updateRecord.run(baseRecord);

    const updated = db.prepare("SELECT * FROM records WHERE id = ?").get(payload.id);
    return formatRecord(updated);
  }

  function deleteRecord(recordId) {
    statements.deleteRecord.run(recordId);
    return { ok: true };
  }

  function saveField(payload) {
    const trimmedName = String(payload.name || "").trim();
    if (!trimmedName) {
      throw new Error("字段名称不能为空");
    }

    const key = payload.key || makeFieldKey(trimmedName);

    if (!key) {
      throw new Error("字段标识生成失败，请修改字段名称");
    }

    if (BUILTIN_MAP[key]) {
      throw new Error("系统字段不支持修改结构");
    }

    if (payload.type === "select" && !(payload.options || []).length) {
      throw new Error("枚举字段至少需要一个选项");
    }

    statements.insertField.run({
      key,
      name: trimmedName,
      type: payload.type,
      options: JSON.stringify(payload.options || []),
      builtin: 0,
      readonly: 0,
      created_at: new Date().toISOString()
    });

    return getFields();
  }

  function deleteField(fieldKey) {
    const field = db.prepare("SELECT * FROM fields WHERE key = ?").get(fieldKey);
    if (!field) {
      return getFields();
    }
    if (field.builtin) {
      throw new Error("系统字段不可删除");
    }

    const allRecords = statements.selectRecords.all();
    const updateExtra = db.prepare("UPDATE records SET extra_data = ?, updated_at = ? WHERE id = ?");
    const now = new Date().toISOString();

    const transaction = db.transaction(() => {
      statements.deleteField.run(fieldKey);
      for (const row of allRecords) {
        const extra = safeJsonParse(row.extra_data, {});
        delete extra[fieldKey];
        updateExtra.run(JSON.stringify(extra), now, row.id);
      }
    });

    transaction();
    return getFields();
  }

  function updateSettings(payload) {
    for (const [key, value] of Object.entries(payload || {})) {
      statements.upsertSetting.run({
        key,
        value: JSON.stringify(value)
      });
    }
    return getSettings();
  }

  function importRows(payload) {
    const workbook = XLSX.readFile(payload.filePath, { cellDates: false });
    const firstSheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    const currentFields = getFields();
    const fieldMap = Object.fromEntries(currentFields.map((field) => [field.key, field]));
    const mappings = payload.mappings || {};

    const customFieldsToCreate = [];
    for (const [sourceHeader, target] of Object.entries(mappings)) {
      if (typeof target === "string" && target.startsWith("__create__:")) {
        const name = target.replace("__create__:", "").trim();
        const key = makeFieldKey(name);
        if (!fieldMap[key]) {
          customFieldsToCreate.push({ key, name, type: "string", options: [] });
          fieldMap[key] = { key, name, type: "string" };
        }
        mappings[sourceHeader] = key;
      }
    }

    const usedCodes = new Set(db.prepare("SELECT code FROM records").all().map((item) => item.code));

    const transaction = db.transaction(() => {
      if (payload.mode === "replace") {
        statements.clearRecords.run();
        usedCodes.clear();
      }

      for (const field of customFieldsToCreate) {
        statements.insertField.run({
          key: field.key,
          name: field.name,
          type: field.type,
          options: JSON.stringify(field.options),
          builtin: 0,
          readonly: 0,
          created_at: new Date().toISOString()
        });
      }

      for (const row of rows) {
        const record = buildRecordFromImportRow(
          row,
          mappings,
          fieldMap,
          payload.allowManualProfit,
          usedCodes
        );
        usedCodes.add(record.code);
        statements.insertRecord.run(record);
      }
    });

    transaction();
    return getAppState();
  }

  function replaceDatabase(sourcePath) {
    const resolvedSourcePath = path.resolve(sourcePath);
    const resolvedDatabasePath = path.resolve(databasePath);

    if (resolvedSourcePath === resolvedDatabasePath) {
      throw new Error("不能导入当前数据库文件");
    }

    closeDatabase();
    try {
      fs.copyFileSync(resolvedSourcePath, databasePath);
      initializeDatabase();
      return getAppState();
    } catch (error) {
      initializeDatabase();
      throw error;
    }
  }

  return {
    getAppState,
    createRecord,
    updateRecord,
    deleteRecord,
    saveField,
    deleteField,
    updateSettings,
    importRows,
    replaceDatabase,
    getDatabasePath: () => databasePath
  };
}

function seedDefaults(db) {
  const insertField = db.prepare(`
    INSERT OR IGNORE INTO fields (key, name, type, options, builtin, readonly, created_at)
    VALUES (@key, @name, @type, @options, @builtin, @readonly, @created_at)
  `);

  const now = new Date().toISOString();
  for (const field of BUILTIN_FIELDS) {
    insertField.run({
      key: field.key,
      name: field.name,
      type: field.type,
      options: JSON.stringify(field.options || []),
      builtin: field.builtin ? 1 : 0,
      readonly: field.readonly ? 1 : 0,
      created_at: now
    });
  }

  db.prepare(`
    INSERT OR IGNORE INTO settings (key, value)
    VALUES ('allowManualProfit', 'false')
  `).run();
}

function safeJsonParse(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function formatRecord(row) {
  return {
    id: row.id,
    code: row.code,
    baseInfo: row.base_info,
    purchasePrice: row.purchase_price,
    salePrice: row.sale_price,
    profit: row.profit,
    profitManual: Boolean(row.profit_manual),
    highlights: row.highlights,
    status: row.status,
    stockTime: row.stock_time,
    extraData: safeJsonParse(row.extra_data, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function normalizeValue(field, value) {
  if (field.type === "number") {
    const number = Number(value);
    return Number.isFinite(number) ? roundNumber(number) : 0;
  }
  if (field.type === "datetime") {
    if (!value) {
      return "";
    }
    const time = new Date(value);
    return Number.isNaN(time.getTime()) ? String(value) : time.toISOString();
  }
  return String(value ?? "").trim();
}

function roundNumber(value) {
  return Math.round(value * 100) / 100;
}

function makeFieldKey(name) {
  return String(name || "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^\w\u4e00-\u9fa5]/g, "")
    .replace(/_+/g, "_")
    .toLowerCase();
}

function generateUniqueCode(existsStatement) {
  const now = new Date();
  const base = `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;

  for (let offset = 0; offset < 10000; offset += 1) {
    const candidate = String((Number(base) + offset) % 10000).padStart(4, "0");
    if (!existsStatement.get(candidate)) {
      return candidate;
    }
  }
  throw new Error("无法生成唯一编号");
}

function buildRecordFromImportRow(row, mappings, fieldMap, allowManualProfit, usedCodes) {
  const now = new Date().toISOString();
  const baseRecord = {
    code: "",
    base_info: "",
    purchase_price: 0,
    sale_price: 0,
    profit: 0,
    profit_manual: 0,
    highlights: "",
    status: "未售",
    stock_time: now,
    extra_data: "{}",
    created_at: now,
    updated_at: now
  };
  const extra = {};

  for (const [sourceHeader, targetFieldKey] of Object.entries(mappings)) {
    if (!targetFieldKey || !fieldMap[targetFieldKey]) {
      continue;
    }

    const field = fieldMap[targetFieldKey];
    const value = normalizeValue(field, row[sourceHeader]);

    if (BUILTIN_MAP[targetFieldKey]) {
      if (targetFieldKey === "profit" && !allowManualProfit) {
        continue;
      }
      baseRecord[BUILTIN_MAP[targetFieldKey]] = value;
      if (targetFieldKey === "profit") {
        baseRecord.profit_manual = 1;
      }
    } else {
      extra[targetFieldKey] = value;
    }
  }

  if (!allowManualProfit || !baseRecord.profit_manual) {
    baseRecord.profit = roundNumber(Number(baseRecord.sale_price) - Number(baseRecord.purchase_price));
    baseRecord.profit_manual = 0;
  }
  baseRecord.extra_data = JSON.stringify(extra);
  if (baseRecord.code) {
    const normalizedCode = String(baseRecord.code).replace(/[^\d]/g, "").slice(-4).padStart(4, "0");
    if (!usedCodes.has(normalizedCode)) {
      baseRecord.code = normalizedCode;
    } else {
      baseRecord.code = generateImportCode(usedCodes);
    }
  } else {
    baseRecord.code = generateImportCode(usedCodes);
  }
  if (!baseRecord.stock_time) {
    baseRecord.stock_time = now;
  }
  return baseRecord;
}

function generateImportCode(usedCodes) {
  const now = new Date();
  const seed = Number(
    `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`
  );

  for (let offset = 0; offset < 10000; offset += 1) {
    const candidate = String((seed + offset) % 10000).padStart(4, "0");
    if (!usedCodes.has(candidate)) {
      return candidate;
    }
  }

  throw new Error("导入时无法生成唯一编号");
}

module.exports = {
  createDatabaseApi,
  BUILTIN_FIELDS
};

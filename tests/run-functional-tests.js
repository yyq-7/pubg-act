const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const XLSX = require("xlsx");
const { createDatabaseApi } = require("../src/db");
const { exportRowsToCsv, exportRowsToXlsx } = require("../src/exporters");

function test(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    console.error(error.stack || error.message);
    process.exitCode = 1;
  }
}

function createTempApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acct-sales-"));
  return {
    dir,
    api: createDatabaseApi(dir)
  };
}

function writeWorkbook(filePath, rows) {
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, worksheet, "Sheet1");
  XLSX.writeFile(workbook, filePath);
}

test("初始化默认字段与设置", () => {
  const { api } = createTempApp();
  const state = api.getAppState();
  assert.equal(state.fields.length, 8);
  assert.equal(state.settings.allowManualProfit, false);
});

test("新增记录并自动生成编号和入库时间", () => {
  const { api } = createTempApp();
  const record = api.createRecord();
  assert.match(record.code, /^\d{4}$/);
  assert.ok(record.stockTime);
  assert.equal(record.status, "未售");
});

test("编辑进价售价时自动重算利润", () => {
  const { api } = createTempApp();
  const record = api.createRecord();
  const updated = api.updateRecord({
    id: record.id,
    changes: {
      purchasePrice: 120,
      salePrice: 300
    },
    allowManualProfit: false
  });
  assert.equal(updated.purchasePrice, 120);
  assert.equal(updated.salePrice, 300);
  assert.equal(updated.profit, 180);
  assert.equal(updated.profitManual, false);
});

test("允许手动利润覆盖时仅在价格变动时重置手动利润", () => {
  const { api } = createTempApp();
  const record = api.createRecord();
  let updated = api.updateRecord({
    id: record.id,
    changes: {
      purchasePrice: 100,
      salePrice: 300,
      profit: 260
    },
    allowManualProfit: true
  });
  assert.equal(updated.profit, 260);
  assert.equal(updated.profitManual, true);

  updated = api.updateRecord({
    id: record.id,
    changes: {
      highlights: "保留手动利润"
    },
    allowManualProfit: true
  });
  assert.equal(updated.profit, 260);
  assert.equal(updated.profitManual, true);

  updated = api.updateRecord({
    id: record.id,
    changes: {
      salePrice: 360
    },
    allowManualProfit: true
  });
  assert.equal(updated.profit, 260);
  assert.equal(updated.profitManual, false);
});

test("新增自定义字段并写入数据", () => {
  const { api } = createTempApp();
  api.saveField({
    name: "账号平台",
    type: "string",
    options: []
  });
  const record = api.createRecord();
  const updated = api.updateRecord({
    id: record.id,
    changes: {
      账号平台: "Steam"
    },
    allowManualProfit: false
  });
  assert.equal(updated.extraData["账号平台"], "Steam");
});

test("删除自定义字段时清理历史 extra_data", () => {
  const { api } = createTempApp();
  api.saveField({
    name: "服务器区服",
    type: "string",
    options: []
  });
  const record = api.createRecord();
  api.updateRecord({
    id: record.id,
    changes: {
      服务器区服: "亚服"
    },
    allowManualProfit: false
  });
  api.deleteField("服务器区服");
  const state = api.getAppState();
  assert.equal(state.fields.find((field) => field.key === "服务器区服"), undefined);
  assert.equal(state.records[0].extraData["服务器区服"], undefined);
});

test("导入 Excel 可创建新字段并在覆盖模式下重建数据", () => {
  const { api, dir } = createTempApp();
  const importFile = path.join(dir, "import.xlsx");
  writeWorkbook(importFile, [
    { 初始信息: "A账号", 进价: 50, 售价: 80, 自定义列: "高权重" },
    { 初始信息: "B账号", 进价: 20, 售价: 60, 自定义列: "可刀" }
  ]);

  const state = api.importRows({
    filePath: importFile,
    mappings: {
      初始信息: "baseInfo",
      进价: "purchasePrice",
      售价: "salePrice",
      自定义列: "__create__:自定义列"
    },
    mode: "replace",
    allowManualProfit: false
  });

  assert.equal(state.records.length, 2);
  assert.equal(state.records[0].profit > 0, true);
  assert.equal(Boolean(state.fields.find((field) => field.key === "自定义列")), true);
});

test("导入时生成的编号保持唯一", () => {
  const { api, dir } = createTempApp();
  const importFile = path.join(dir, "codes.xlsx");
  writeWorkbook(importFile, [
    { 编号: "0001", 初始信息: "A" },
    { 编号: "0001", 初始信息: "B" }
  ]);

  const state = api.importRows({
    filePath: importFile,
    mappings: {
      编号: "code",
      初始信息: "baseInfo"
    },
    mode: "append",
    allowManualProfit: false
  });

  const codes = state.records.map((item) => item.code);
  assert.equal(new Set(codes).size, codes.length);
});

test("CSV 导出包含表头和数据行", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acct-export-"));
  const filePath = path.join(dir, "records.csv");
  exportRowsToCsv(filePath, ["编号", "利润"], [{ 编号: "0001", 利润: 120 }]);
  const content = fs.readFileSync(filePath, "utf8");
  assert.equal(content.includes("编号,利润"), true);
  assert.equal(content.includes("0001,120"), true);
});

test("Excel 导出可被重新读取", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acct-export-"));
  const filePath = path.join(dir, "records.xlsx");
  exportRowsToXlsx(filePath, ["编号", "状态"], [{ 编号: "0002", 状态: "已售" }]);
  const workbook = XLSX.readFile(filePath);
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: "" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]["编号"], "0002");
  assert.equal(rows[0]["状态"], "已售");
});

if (process.exitCode) {
  process.exit(process.exitCode);
}

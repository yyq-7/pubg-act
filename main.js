const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const XLSX = require("xlsx");
const { createDatabaseApi } = require("./src/db");
const { exportRowsToCsv, exportRowsToXlsx } = require("./src/exporters");

let mainWindow;
let dbApi;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 760,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      devTools: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, "renderer-dist/index.html"));
  mainWindow.webContents.openDevTools({ mode: "detach" });

  mainWindow.webContents.on("before-input-event", (_, input) => {
    const isF12 = input.key === "F12";
    const isInspectorShortcut =
      input.key.toLowerCase() === "i" && input.control && input.shift;

    if (isF12 || isInspectorShortcut) {
      if (mainWindow.webContents.isDevToolsOpened()) {
        mainWindow.webContents.closeDevTools();
      } else {
        mainWindow.webContents.openDevTools({ mode: "detach" });
      }
    }
  });
}

function parseWorkbookRows(filePath) {
  if (path.extname(filePath).toLowerCase() === ".csv") {
    const csvText = readCsvText(filePath);
    const workbook = XLSX.read(csvText, { type: "string", cellDates: false });
    const firstSheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    return { headers, rows };
  }

  const workbook = XLSX.readFile(filePath, { cellDates: false });
  const firstSheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  return { headers, rows };
}

function readCsvText(filePath) {
  const buffer = fs.readFileSync(filePath);
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.toString("utf8").slice(1);
  }

  const utf8Text = buffer.toString("utf8");
  const gb18030Text = new TextDecoder("gb18030").decode(buffer);

  return scoreCsvText(gb18030Text) > scoreCsvText(utf8Text) ? gb18030Text : utf8Text;
}

function scoreCsvText(text) {
  const cjkMatches = text.match(/[\u4e00-\u9fff]/g) || [];
  const replacementMatches = text.match(/\uFFFD/g) || [];
  return cjkMatches.length * 5 - replacementMatches.length * 20;
}

app.whenReady().then(() => {
  dbApi = createDatabaseApi(app.getPath("userData"));
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

ipcMain.handle("app:get-state", () => dbApi.getAppState());
ipcMain.handle("records:create", () => dbApi.createRecord());
ipcMain.handle("records:update", (_, payload) => dbApi.updateRecord(payload));
ipcMain.handle("records:delete", (_, recordId) => dbApi.deleteRecord(recordId));
ipcMain.handle("fields:save", (_, payload) => dbApi.saveField(payload));
ipcMain.handle("fields:delete", (_, fieldKey) => dbApi.deleteField(fieldKey));
ipcMain.handle("settings:update", (_, payload) => dbApi.updateSettings(payload));

ipcMain.handle("import:select-file", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "选择 CSV 或 Excel 文件",
    properties: ["openFile"],
    filters: [
      { name: "Data Files", extensions: ["csv", "xlsx", "xls"] }
    ]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  const filePath = result.filePaths[0];
  const { headers, rows } = parseWorkbookRows(filePath);
  return {
    filePath,
    fileName: path.basename(filePath),
    headers,
    previewRows: rows.slice(0, 5)
  };
});

ipcMain.handle("import:run", (_, payload) => dbApi.importRows(payload));

ipcMain.handle("export:run", async (_, payload) => {
  const extension = payload.format === "xlsx" ? "xlsx" : "csv";
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "导出数据",
    defaultPath: `account-sales-export.${extension}`,
    filters: [
      {
        name: extension.toUpperCase(),
        extensions: [extension]
      }
    ]
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  if (payload.format === "xlsx") {
    exportRowsToXlsx(result.filePath, payload.columns, payload.rows);
  } else {
    exportRowsToCsv(result.filePath, payload.columns, payload.rows);
  }

  return {
    canceled: false,
    filePath: result.filePath
  };
});

ipcMain.handle("template:download", async (_, payload) => {
  const extension = payload.format === "csv" ? "csv" : "xlsx";
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "下载模板",
    defaultPath: `account-sales-template.${extension}`,
    filters: [
      {
        name: extension.toUpperCase(),
        extensions: [extension]
      }
    ]
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  if (extension === "xlsx") {
    exportRowsToXlsx(result.filePath, payload.columns, []);
  } else {
    exportRowsToCsv(result.filePath, payload.columns, []);
  }

  return {
    canceled: false,
    filePath: result.filePath
  };
});

ipcMain.handle("backup:export-db", async () => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "备份数据库",
    defaultPath: "account-sales-data.db",
    filters: [{ name: "SQLite Database", extensions: ["db"] }]
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  fs.copyFileSync(dbApi.getDatabasePath(), result.filePath);
  return {
    canceled: false,
    filePath: result.filePath
  };
});

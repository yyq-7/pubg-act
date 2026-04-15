const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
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
ipcMain.handle("records:delete-batch", (_, recordIds) => dbApi.deleteRecords(recordIds));
ipcMain.handle("records:quick-import", (_, payload) => dbApi.quickImportRecords(payload));
ipcMain.handle("fields:save", (_, payload) => dbApi.saveField(payload));
ipcMain.handle("fields:delete", (_, fieldKey) => dbApi.deleteField(fieldKey));
ipcMain.handle("settings:update", (_, payload) => dbApi.updateSettings(payload));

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

ipcMain.handle("database:import-db", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "导入数据库",
    properties: ["openFile"],
    filters: [{ name: "SQLite Database", extensions: ["db"] }]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const filePath = result.filePaths[0];
  const nextState = dbApi.replaceDatabase(filePath);
  return {
    canceled: false,
    filePath,
    state: nextState
  };
});

ipcMain.handle("chart:export-overview", async (_, payload) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "导出数据总览图表",
    defaultPath: "account-sales-overview.png",
    filters: [{ name: "PNG Image", extensions: ["png"] }]
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  const dataUrl = String(payload?.dataUrl || "");
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
  fs.writeFileSync(result.filePath, Buffer.from(base64, "base64"));

  return {
    canceled: false,
    filePath: result.filePath
  };
});

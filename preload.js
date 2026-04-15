const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  getAppState: () => ipcRenderer.invoke("app:get-state"),
  createRecord: () => ipcRenderer.invoke("records:create"),
  updateRecord: (payload) => ipcRenderer.invoke("records:update", payload),
  deleteRecord: (recordId) => ipcRenderer.invoke("records:delete", recordId),
  deleteRecords: (recordIds) => ipcRenderer.invoke("records:delete-batch", recordIds),
  quickImportRecords: (payload) => ipcRenderer.invoke("records:quick-import", payload),
  saveField: (payload) => ipcRenderer.invoke("fields:save", payload),
  deleteField: (fieldKey) => ipcRenderer.invoke("fields:delete", fieldKey),
  updateSettings: (payload) => ipcRenderer.invoke("settings:update", payload),
  runExport: (payload) => ipcRenderer.invoke("export:run", payload),
  importDatabase: () => ipcRenderer.invoke("database:import-db"),
  exportOverviewChart: (payload) => ipcRenderer.invoke("chart:export-overview", payload),
  exportDatabaseBackup: () => ipcRenderer.invoke("backup:export-db")
});

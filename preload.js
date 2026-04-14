const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  getAppState: () => ipcRenderer.invoke("app:get-state"),
  createRecord: () => ipcRenderer.invoke("records:create"),
  updateRecord: (payload) => ipcRenderer.invoke("records:update", payload),
  deleteRecord: (recordId) => ipcRenderer.invoke("records:delete", recordId),
  saveField: (payload) => ipcRenderer.invoke("fields:save", payload),
  deleteField: (fieldKey) => ipcRenderer.invoke("fields:delete", fieldKey),
  updateSettings: (payload) => ipcRenderer.invoke("settings:update", payload),
  selectImportFile: () => ipcRenderer.invoke("import:select-file"),
  runImport: (payload) => ipcRenderer.invoke("import:run", payload),
  runExport: (payload) => ipcRenderer.invoke("export:run", payload),
  downloadTemplate: (payload) => ipcRenderer.invoke("template:download", payload),
  exportDatabaseBackup: () => ipcRenderer.invoke("backup:export-db")
});

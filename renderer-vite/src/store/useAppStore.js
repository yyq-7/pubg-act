import { reactive, ref, computed, watch, proxyRefs } from "vue";

let singleton;

export function useAppStore() {
  if (singleton) {
    return singleton;
  }

  const fields = ref([]);
  const records = ref([]);
  const settings = reactive({ allowManualProfit: false });
  const filters = reactive({
    globalSearch: "",
    quickStatus: "",
    perField: {}
  });
  const advancedFiltersVisible = ref(false);
  const quickProfitFilter = ref("");
  const pagination = reactive({
    page: 1,
    pageSize: 10
  });
  const fieldDialog = reactive({
    visible: false,
    mode: "create",
    form: {
      key: "",
      name: "",
      type: "string",
      optionsText: ""
    }
  });
  const importDialog = reactive({
    visible: false,
    filePath: "",
    summary: "",
    mode: "append",
    mappings: []
  });
  const editBuffer = reactive({});
  const editingRows = reactive({});
  const sortState = reactive({
    prop: "",
    order: ""
  });
  const readonlyFields = new Set(["code", "stockTime"]);
  const tableFieldOrder = [
    "code",
    "stockTime",
    "purchasePrice",
    "salePrice",
    "profit",
    "baseInfo",
    "highlights",
    "status"
  ];
  const statusOrderMap = {
    未售: 1,
    处理中: 2,
    已售: 3
  };

  const filteredRecords = computed(() => {
    const keyword = filters.globalSearch.trim().toLowerCase();

    return records.value.filter((record) => {
      if (filters.quickStatus && record.status !== filters.quickStatus) {
        return false;
      }

      if (quickProfitFilter.value) {
        const profit = Number(record.profit || 0);
        if (quickProfitFilter.value === "positive" && !(profit > 0)) return false;
        if (quickProfitFilter.value === "negative" && !(profit < 0)) return false;
        if (quickProfitFilter.value === "zero" && profit !== 0) return false;
      }

      if (keyword) {
        const content = fields.value
          .map((field) => String(getRecordValue(record, field.key) ?? "").toLowerCase())
          .join(" ");
        if (!content.includes(keyword)) {
          return false;
        }
      }

      for (const field of fields.value) {
        const rule = filters.perField[field.key];
        if (!rule) continue;
        const value = getRecordValue(record, field.key);

        if (field.type === "number") {
          const number = Number(value || 0);
          if (rule.min !== null && rule.min !== undefined && rule.min !== "" && number < Number(rule.min)) return false;
          if (rule.max !== null && rule.max !== undefined && rule.max !== "" && number > Number(rule.max)) return false;
        } else if (field.type === "select") {
          if (rule.equals && String(value) !== rule.equals) return false;
        } else if (field.type === "datetime") {
          const time = value ? new Date(value).getTime() : 0;
          if (rule.from && time < new Date(rule.from).getTime()) return false;
          if (rule.to && time > new Date(rule.to).getTime()) return false;
        } else if (rule.contains) {
          if (!String(value ?? "").toLowerCase().includes(String(rule.contains).toLowerCase())) return false;
        }
      }

      return true;
    });
  });

  const sortedRecords = computed(() => {
    const list = [...filteredRecords.value];
    if (!sortState.prop || !sortState.order) {
      return list;
    }

    const direction = sortState.order === "ascending" ? 1 : -1;
    return list.sort((left, right) => compareRecords(left, right, sortState.prop) * direction);
  });

  const statCards = computed(() => {
    const sold = sortedRecords.value.filter((item) => item.status === "已售").length;
    const unsold = sortedRecords.value.filter((item) => item.status === "未售").length;
    const totalProfit = sortedRecords.value.reduce((sum, item) => sum + Number(item.profit || 0), 0);
    const avgProfit = sortedRecords.value.length ? totalProfit / sortedRecords.value.length : 0;
    return [
      { label: "记录总数", value: sortedRecords.value.length },
      { label: "总利润", value: formatNumber(totalProfit) },
      { label: "平均利润", value: formatNumber(avgProfit) },
      { label: "已售 / 未售", value: `${sold} / ${unsold}` }
    ];
  });

  const pagedRecords = computed(() => {
    const start = (pagination.page - 1) * pagination.pageSize;
    return sortedRecords.value.slice(start, start + pagination.pageSize);
  });

  const orderedFields = computed(() => {
    const orderMap = new Map(tableFieldOrder.map((key, index) => [key, index]));
    return [...fields.value].sort((left, right) => {
      const leftIndex = orderMap.has(left.key) ? orderMap.get(left.key) : Number.MAX_SAFE_INTEGER;
      const rightIndex = orderMap.has(right.key) ? orderMap.get(right.key) : Number.MAX_SAFE_INTEGER;
      if (leftIndex !== rightIndex) {
        return leftIndex - rightIndex;
      }
      return fields.value.indexOf(left) - fields.value.indexOf(right);
    });
  });

  watch(
    () => fields.value.map((field) => field.key).join("|"),
    () => {
      for (const field of fields.value) {
        perFieldFilter(field.key);
      }
    }
  );

  watch(
    () => [sortedRecords.value.length, pagination.pageSize].join("|"),
    () => {
      const maxPage = Math.max(1, Math.ceil(sortedRecords.value.length / pagination.pageSize));
      if (pagination.page > maxPage) {
        pagination.page = maxPage;
      }
    }
  );

  async function loadState() {
    const appState = await window.electronAPI.getAppState();
    fields.value = appState.fields;
    records.value = appState.records;
    settings.allowManualProfit = Boolean(appState.settings.allowManualProfit);
  }

  function perFieldFilter(fieldKey) {
    if (!filters.perField[fieldKey]) {
      filters.perField[fieldKey] = { contains: "", min: null, max: null, equals: "", from: "", to: "" };
    }
    return filters.perField[fieldKey];
  }

  function resetFilters() {
    filters.globalSearch = "";
    filters.quickStatus = "";
    quickProfitFilter.value = "";
    filters.perField = {};
    pagination.page = 1;
    for (const field of fields.value) {
      perFieldFilter(field.key);
    }
  }

  function getRecordValue(record, fieldKey) {
    if (fieldKey in record) return record[fieldKey];
    return record.extraData?.[fieldKey] ?? "";
  }

  function isReadonly(fieldKey) {
    return readonlyFields.has(fieldKey) || (fieldKey === "profit" && !settings.allowManualProfit);
  }

  function fieldBufferKey(rowId, fieldKey) {
    return `${rowId}:${fieldKey}`;
  }

  function isRowEditing(rowId) {
    return Boolean(editingRows[rowId]);
  }

  function clearRowDrafts(rowId) {
    for (const key of Object.keys(editBuffer)) {
      if (key.startsWith(`${rowId}:`)) {
        delete editBuffer[key];
      }
    }
  }

  function startEditing(rowId) {
    editingRows[rowId] = true;
  }

  function stopEditing(rowId) {
    editingRows[rowId] = false;
    clearRowDrafts(rowId);
  }

  function setSort({ prop, order }) {
    sortState.prop = prop || "";
    sortState.order = order || "";
    pagination.page = 1;
  }

  function primeDraft(row, field) {
    const key = fieldBufferKey(row.id, field.key);
    if (editBuffer[key] === undefined) {
      editBuffer[key] = inputValue(field, getRecordValue(row, field.key));
    }
  }

  function updateDraft(row, field, value) {
    editBuffer[fieldBufferKey(row.id, field.key)] = value;
  }

  function getDraftValue(row, field) {
    const key = fieldBufferKey(row.id, field.key);
    return editBuffer[key] !== undefined ? editBuffer[key] : inputValue(field, getRecordValue(row, field.key));
  }

  async function commitDraft(row, field, value) {
    const key = fieldBufferKey(row.id, field.key);
    const nextValue = value ?? editBuffer[key] ?? inputValue(field, getRecordValue(row, field.key));
    delete editBuffer[key];
    if (String(nextValue ?? "") === String(inputValue(field, getRecordValue(row, field.key)) ?? "")) return;
    await updateCell(row.id, field.key, nextValue);
  }

  async function updateCell(recordId, fieldKey, value) {
    const updated = await window.electronAPI.updateRecord({
      id: recordId,
      changes: { [fieldKey]: value },
      allowManualProfit: settings.allowManualProfit
    });
    const index = records.value.findIndex((item) => item.id === recordId);
    if (index >= 0) {
      records.value[index] = updated;
    }
  }

  async function addRecord() {
    const record = await window.electronAPI.createRecord();
    records.value.unshift(record);
    editingRows[record.id] = true;
    pagination.page = 1;
  }

  async function removeRecord(record) {
    await window.electronAPI.deleteRecord(record.id);
    records.value = records.value.filter((item) => item.id !== record.id);
    delete editingRows[record.id];
    clearRowDrafts(record.id);
  }

  async function toggleManualProfit() {
    const next = await window.electronAPI.updateSettings({ allowManualProfit: settings.allowManualProfit });
    settings.allowManualProfit = Boolean(next.allowManualProfit);
  }

  function openFieldDialog(field) {
    fieldDialog.visible = true;
    if (field) {
      fieldDialog.mode = "edit";
      fieldDialog.form.key = field.key;
      fieldDialog.form.name = field.name;
      fieldDialog.form.type = field.type;
      fieldDialog.form.optionsText = (field.options || []).join(",");
    } else {
      fieldDialog.mode = "create";
      fieldDialog.form.key = "";
      fieldDialog.form.name = "";
      fieldDialog.form.type = "string";
      fieldDialog.form.optionsText = "";
    }
  }

  async function saveField() {
    await window.electronAPI.saveField({
      key: fieldDialog.form.key || undefined,
      name: fieldDialog.form.name.trim(),
      type: fieldDialog.form.type,
      options: fieldDialog.form.type === "select"
        ? fieldDialog.form.optionsText.split(",").map((item) => item.trim()).filter(Boolean)
        : []
    });
    fieldDialog.visible = false;
    await loadState();
  }

  async function removeField(field) {
    await window.electronAPI.deleteField(field.key);
    await loadState();
  }

  async function selectImportFile() {
    const context = await window.electronAPI.selectImportFile();
    if (!context) return;
    importDialog.filePath = context.filePath;
    importDialog.summary = `${context.fileName} · 检测到 ${context.headers.length} 个字段`;
    importDialog.mode = "append";
    importDialog.mappings = context.headers.map((header) => {
      const matched = fields.value.find((field) => field.name === header || field.key === header.toLowerCase());
      return { sourceHeader: header, target: matched ? matched.key : "" };
    });
    importDialog.visible = true;
  }

  async function confirmImport() {
    const mappings = Object.fromEntries(importDialog.mappings.map((item) => [item.sourceHeader, item.target]));
    const nextState = await window.electronAPI.runImport({
      filePath: importDialog.filePath,
      mappings,
      mode: importDialog.mode,
      allowManualProfit: settings.allowManualProfit
    });
    fields.value = nextState.fields;
    records.value = nextState.records;
    settings.allowManualProfit = Boolean(nextState.settings.allowManualProfit);
    importDialog.visible = false;
  }

  async function exportRows(format) {
    const columns = orderedFields.value.map((field) => field.name);
    const rows = filteredRecords.value.map((record) => {
      const row = {};
      for (const field of orderedFields.value) {
        row[field.name] = field.key === "stockTime" ? formatDateTimeForExport(getRecordValue(record, field.key)) : getRecordValue(record, field.key);
      }
      return row;
    });
    return window.electronAPI.runExport({ format, columns, rows });
  }

  async function downloadTemplate(format = "xlsx") {
    const columns = orderedFields.value.map((field) => field.name);
    return window.electronAPI.downloadTemplate({ format, columns });
  }

  async function backupDb() {
    return window.electronAPI.exportDatabaseBackup();
  }

  function formatDateTime(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString("zh-CN", { hour12: false });
  }

  function formatDateTimeForExport(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    const pad = (input) => String(input).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function inputValue(field, value) {
    if (field.type === "datetime") return toLocalDateValue(value);
    return value ?? "";
  }

  function displayValue(field, row) {
    const value = getRecordValue(row, field.key);
    return field.key === "stockTime" ? formatDateTime(value) : (value ?? "");
  }

  function displayTagType(field, row) {
    if (field.key === "code") {
      return "primary";
    }
    if (field.key === "status") {
      const value = String(getRecordValue(row, field.key) ?? "");
      if (value === "已售") {
        return "success";
      }
      if (value === "处理中") {
        return "warning";
      }
      return "info";
    }
    if (field.key === "profit") {
      const numeric = Number(getRecordValue(row, field.key) || 0);
      if (numeric > 0) {
        return "success";
      }
      if (numeric < 0) {
        return "danger";
      }
      return "info";
    }
    return "";
  }

  function profitClass(fieldKey, value) {
    if (fieldKey !== "profit") return "";
    const numeric = Number(value);
    if (numeric > 0) return "profit-positive";
    if (numeric < 0) return "profit-negative";
    return "profit-neutral";
  }

  function toLocalDateValue(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const pad = (input) => String(input).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function formatNumber(value) {
    return Number(value || 0).toFixed(2);
  }

  function compareRecords(left, right, fieldKey) {
    if (fieldKey === "status") {
      return (statusOrderMap[left.status] || 99) - (statusOrderMap[right.status] || 99);
    }

    if (["purchasePrice", "salePrice", "profit"].includes(fieldKey)) {
      return Number(getRecordValue(left, fieldKey) || 0) - Number(getRecordValue(right, fieldKey) || 0);
    }

    const leftValue = String(getRecordValue(left, fieldKey) ?? "");
    const rightValue = String(getRecordValue(right, fieldKey) ?? "");
    return leftValue.localeCompare(rightValue, "zh-CN");
  }

  singleton = proxyRefs({
    fields,
    records,
    settings,
    filters,
    advancedFiltersVisible,
    quickProfitFilter,
    pagination,
    fieldDialog,
    importDialog,
    editingRows,
    sortState,
    filteredRecords,
    sortedRecords,
    pagedRecords,
    orderedFields,
    statCards,
    loadState,
    perFieldFilter,
    resetFilters,
    getRecordValue,
    isReadonly,
    isRowEditing,
    primeDraft,
    updateDraft,
    getDraftValue,
    commitDraft,
    updateCell,
    startEditing,
    stopEditing,
    setSort,
    addRecord,
    removeRecord,
    toggleManualProfit,
    openFieldDialog,
    saveField,
    removeField,
    selectImportFile,
    confirmImport,
    exportRows,
    downloadTemplate,
    backupDb,
    displayValue,
    displayTagType,
    profitClass
  });

  return singleton;
}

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
  const selectedRecordIds = ref([]);
  const editBuffer = reactive({});
  const editingRows = reactive({});
  const sortState = reactive({
    prop: "",
    order: ""
  });
  const readonlyFields = new Set(["code"]);
  const tableFieldOrder = [
    "code",
    "stockTime",
    "purchasePrice",
    "salePrice",
    "profit",
    "remark",
    "highlights",
    "baseInfo",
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
    const totalPurchasePrice = sortedRecords.value.reduce((sum, item) => sum + Number(item.purchasePrice || 0), 0);
    const totalSalePrice = sortedRecords.value.reduce((sum, item) => sum + Number(item.salePrice || 0), 0);
    const totalProfit = sortedRecords.value.reduce((sum, item) => sum + Number(item.profit || 0), 0);
    const totalProfitClass = totalProfit > 0 ? "profit-positive" : (totalProfit < 0 ? "profit-negative" : "profit-neutral");
    return [
      { label: "记录总数", value: sortedRecords.value.length },
      { label: "总利润", value: formatNumber(totalProfit), valueClass: totalProfitClass },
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
    selectedRecordIds.value = [];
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
    selectedRecordIds.value = selectedRecordIds.value.filter((id) => id !== record.id);
  }

  function setSelectedRecords(rows, pageRows) {
    const currentPageRows = Array.isArray(pageRows) ? pageRows : [];
    const selectedRows = Array.isArray(rows) ? rows : [];
    const nextSet = new Set(selectedRecordIds.value);

    for (const row of currentPageRows) {
      nextSet.delete(row.id);
    }
    for (const row of selectedRows) {
      nextSet.add(row.id);
    }

    selectedRecordIds.value = Array.from(nextSet);
  }

  async function removeSelectedRecords() {
    const ids = [...selectedRecordIds.value];
    if (!ids.length) {
      return { ok: true, deleted: 0 };
    }

    try {
      await window.electronAPI.deleteRecords(ids);
    } catch (error) {
      const message = String(error?.message || error || "");
      if (!message.includes("No handler registered for 'records:delete-batch'")) {
        throw error;
      }

      for (const id of ids) {
        await window.electronAPI.deleteRecord(id);
      }
    }

    const idSet = new Set(ids);
    records.value = records.value.filter((item) => !idSet.has(item.id));
    selectedRecordIds.value = [];
    for (const id of ids) {
      delete editingRows[id];
      clearRowDrafts(id);
    }

    return { ok: true, deleted: ids.length };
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

  async function exportRows(format) {
    const exportSchema = buildExportSchema();
    const columns = exportSchema.map((item) => item.header);
    const selectedIds = new Set(selectedRecordIds.value);
    const sourceRecords = selectedIds.size
      ? records.value.filter((record) => selectedIds.has(record.id))
      : filteredRecords.value;

    const rows = sourceRecords.map((record) => {
      const row = {};
      for (const item of exportSchema) {
        const value = getRecordValue(record, item.field.key);
        row[item.header] = item.field.key === "stockTime" ? formatDateTimeForExport(value) : value;
      }
      return row;
    });
    return window.electronAPI.runExport({ format, columns, rows });
  }

  function buildExportSchema() {
    const headerCount = new Map();
    return orderedFields.value.map((field) => {
      const baseHeader = String(field.name || field.key || "").trim() || String(field.key || "未命名字段");
      const currentCount = headerCount.get(baseHeader) || 0;
      headerCount.set(baseHeader, currentCount + 1);
      const header = currentCount === 0 ? baseHeader : `${baseHeader}(${currentCount + 1})`;
      return { field, header };
    });
  }

  function buildOverviewChartSnapshot() {
    const totalRecords = records.value.length;
    const totalPurchasePrice = records.value.reduce((sum, item) => sum + Number(item.purchasePrice || 0), 0);
    const totalSalePrice = records.value.reduce((sum, item) => sum + Number(item.salePrice || 0), 0);
    const soldRecords = records.value.filter((item) => item.status === "已售").length;
    const unsoldRecords = records.value.filter((item) => item.status === "未售").length;
    const processingRecords = records.value.filter((item) => item.status === "处理中").length;
    const totalProfit = records.value.reduce((sum, item) => sum + Number(item.profit || 0), 0);
    const avgProfit = totalRecords ? totalProfit / totalRecords : 0;
    const manualProfitRecords = records.value.filter((item) => item.profitManual).length;

    return {
      totalRecords,
      totalPurchasePrice,
      totalSalePrice,
      soldRecords,
      unsoldRecords,
      processingRecords,
      totalProfit,
      avgProfit,
      manualProfitRecords
    };
  }

  async function exportOverviewChart() {
    const snapshot = buildOverviewChartSnapshot();
    if (!snapshot.totalRecords) {
      throw new Error("当前没有可导出的数据");
    }

    const echarts = await import("echarts");

    const container = document.createElement("div");
    container.style.width = "1280px";
    container.style.height = "720px";
    container.style.position = "fixed";
    container.style.left = "-10000px";
    container.style.top = "-10000px";
    container.style.pointerEvents = "none";
    document.body.appendChild(container);

    const chart = echarts.init(container, null, {
      renderer: "canvas",
      width: 1280,
      height: 720
    });

    const option = {
      backgroundColor: "#ffffff",
      title: [
        {
          text: "数据总览关键图表",
          subtext: `记录 ${snapshot.totalRecords} 条 · 进价 ${formatNumber(snapshot.totalPurchasePrice)} · 售价 ${formatNumber(snapshot.totalSalePrice)} · 利润 ${formatNumber(snapshot.totalProfit)}`,
          left: 24,
          top: 18,
          textStyle: { fontSize: 24, fontWeight: 700, color: "#1f2d3d" },
          subtextStyle: { fontSize: 13, color: "#7a8799" }
        },
        {
          text: "状态分布",
          left: "67%",
          top: 18,
          textStyle: { fontSize: 18, fontWeight: 600, color: "#1f2d3d" }
        }
      ],
      tooltip: { trigger: "item" },
      legend: {
        bottom: 16,
        left: "center",
        textStyle: { color: "#475569" }
      },
      graphic: [
        {
          type: "group",
          left: 24,
          top: 92,
          children: [
            { type: "rect", shape: { width: 560, height: 430, r: 18 }, style: { fill: "#f8fbff", stroke: "#dbeafe", lineWidth: 1 } },
            { type: "text", left: 24, top: 20, style: { text: "核心指标", fill: "#475569", fontSize: 16, fontWeight: 600 } },
            {
              type: "group",
              left: 24,
              top: 58,
              children: [
                { type: "rect", shape: { width: 160, height: 86, r: 14 }, style: { fill: "#ffffff", stroke: "#bfdbfe" } },
                { type: "text", left: 16, top: 16, style: { text: "记录总数", fill: "#64748b", fontSize: 13 } },
                { type: "text", left: 16, top: 40, style: { text: String(snapshot.totalRecords), fill: "#2563eb", fontSize: 26, fontWeight: 700 } }
              ]
            },
            {
              type: "group",
              left: 200,
              top: 58,
              children: [
                { type: "rect", shape: { width: 160, height: 86, r: 14 }, style: { fill: "#ffffff", stroke: "#bbf7d0" } },
                { type: "text", left: 16, top: 16, style: { text: "总利润", fill: "#64748b", fontSize: 13 } },
                { type: "text", left: 16, top: 40, style: { text: formatNumber(snapshot.totalProfit), fill: snapshot.totalProfit >= 0 ? "#16a34a" : "#dc2626", fontSize: 26, fontWeight: 700 } }
              ]
            },
            {
              type: "group",
              left: 376,
              top: 58,
              children: [
                { type: "rect", shape: { width: 160, height: 86, r: 14 }, style: { fill: "#ffffff", stroke: "#fef3c7" } },
                { type: "text", left: 16, top: 16, style: { text: "平均利润", fill: "#64748b", fontSize: 13 } },
                { type: "text", left: 16, top: 40, style: { text: formatNumber(snapshot.avgProfit), fill: "#d97706", fontSize: 26, fontWeight: 700 } }
              ]
            },
            {
              type: "group",
              left: 24,
              top: 168,
              children: [
                { type: "rect", shape: { width: 512, height: 86, r: 14 }, style: { fill: "#ffffff", stroke: "#e2e8f0" } },
                { type: "text", left: 20, top: 14, style: { text: `已售 ${snapshot.soldRecords} 条`, fill: "#16a34a", fontSize: 16, fontWeight: 600 } },
                { type: "text", left: 188, top: 14, style: { text: `未售 ${snapshot.unsoldRecords} 条`, fill: "#64748b", fontSize: 16, fontWeight: 600 } },
                { type: "text", left: 356, top: 14, style: { text: `处理中 ${snapshot.processingRecords} 条`, fill: "#d97706", fontSize: 16, fontWeight: 600 } },
                { type: "text", left: 20, top: 46, style: { text: `进价总计 ${formatNumber(snapshot.totalPurchasePrice)}`, fill: "#2563eb", fontSize: 14, fontWeight: 600 } },
                { type: "text", left: 208, top: 46, style: { text: `售价总计 ${formatNumber(snapshot.totalSalePrice)}`, fill: "#7c3aed", fontSize: 14, fontWeight: 600 } },
                { type: "text", left: 388, top: 46, style: { text: `利润总计 ${formatNumber(snapshot.totalProfit)}`, fill: snapshot.totalProfit >= 0 ? "#16a34a" : "#dc2626", fontSize: 14, fontWeight: 600 } }
              ]
            },
            {
              type: "group",
              left: 24,
              top: 252,
              children: [
                { type: "rect", shape: { width: 512, height: 144, r: 14 }, style: { fill: "#ffffff", stroke: "#e2e8f0" } },
                { type: "text", left: 20, top: 18, style: { text: "手动利润记录", fill: "#64748b", fontSize: 13 } },
                { type: "text", left: 20, top: 44, style: { text: String(snapshot.manualProfitRecords), fill: "#0f172a", fontSize: 28, fontWeight: 700 } },
                { type: "text", left: 20, top: 86, style: { text: "用于反映哪些数据是手动覆盖利润", fill: "#94a3b8", fontSize: 12 } },
                { type: "text", left: 280, top: 18, style: { text: "利润结构", fill: "#64748b", fontSize: 13 } },
                { type: "text", left: 280, top: 48, style: { text: `正利润：${records.value.filter((item) => Number(item.profit || 0) > 0).length} 条`, fill: "#16a34a", fontSize: 14 } },
                { type: "text", left: 280, top: 74, style: { text: `负利润：${records.value.filter((item) => Number(item.profit || 0) < 0).length} 条`, fill: "#dc2626", fontSize: 14 } },
                { type: "text", left: 280, top: 100, style: { text: `零利润：${records.value.filter((item) => Number(item.profit || 0) === 0).length} 条`, fill: "#64748b", fontSize: 14 } }
              ]
            }
          ]
        }
      ],
      series: [
        {
          type: "pie",
          radius: ["42%", "68%"],
          center: ["78%", "53%"],
          avoidLabelOverlap: false,
          itemStyle: { borderRadius: 10, borderColor: "#fff", borderWidth: 2 },
          label: {
            color: "#1f2d3d",
            formatter: "{b}\n{d}%"
          },
          data: [
            { name: "已售", value: snapshot.soldRecords, itemStyle: { color: "#22c55e" } },
            { name: "未售", value: snapshot.unsoldRecords, itemStyle: { color: "#60a5fa" } },
            { name: "处理中", value: snapshot.processingRecords, itemStyle: { color: "#f59e0b" } }
          ]
        }
      ]
    };

    chart.setOption(option);

    const dataUrl = chart.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: "#ffffff"
    });

    chart.dispose();
    container.remove();

    try {
      return await window.electronAPI.exportOverviewChart({ dataUrl });
    } catch (error) {
      const message = String(error?.message || error || "");
      if (!message.includes("No handler registered for 'chart:export-overview'")) {
        throw error;
      }

      const anchor = document.createElement("a");
      anchor.href = dataUrl;
      anchor.download = "account-sales-overview.png";
      anchor.click();

      return {
        canceled: false,
        filePath: "account-sales-overview.png"
      };
    }
  }

  async function quickImportEntries(entries) {
    if (!Array.isArray(entries) || !entries.length) {
      throw new Error("未解析到可导入的记录");
    }

    let nextState;
    try {
      nextState = await window.electronAPI.quickImportRecords({
        records: entries,
        allowManualProfit: settings.allowManualProfit
      });
    } catch (error) {
      const message = String(error?.message || error || "");
      if (message.includes("No handler registered for 'records:quick-import'")) {
        throw new Error("快速导入句柄未加载，请完全退出当前应用后重新启动再试");
      }
      throw error;
    }

    fields.value = nextState.fields;
    records.value = nextState.records;
    settings.allowManualProfit = Boolean(nextState.settings.allowManualProfit);
    return nextState;
  }

  async function importDatabase() {
    let result;
    try {
      result = await window.electronAPI.importDatabase();
    } catch (error) {
      const message = String(error?.message || error || "");
      if (message.includes("No handler registered for 'database:import-db'")) {
        throw new Error("数据库导入句柄未加载，请完全退出当前应用后重新启动再试");
      }
      throw error;
    }

    if (result && !result.canceled && result.state) {
      fields.value = result.state.fields;
      records.value = result.state.records;
      settings.allowManualProfit = Boolean(result.state.settings.allowManualProfit);
    }
    return result;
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

  function formatTimeOnly(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).split("T")[1] || String(value);
    const pad = (input) => String(input).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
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
    return field.key === "stockTime" ? formatTimeOnly(value) : (value ?? "");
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

  function splitHighlightsLines(value) {
    const text = String(value ?? "").trim();
    if (!text) {
      return [];
    }

    return text
      .replace(/\r\n/g, "\n")
      .split(/\n+/g)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  function getHighlightsGroups(row) {
    const rawValue = String(getRecordValue(row, "highlights") ?? "").trim();
    if (!rawValue) {
      return [];
    }

    const lines = splitHighlightsLines(rawValue);
    if (!lines.length) {
      return [];
    }

    const qualityMeta = [
      { tone: "elite" },
      { tone: "premium" },
      { tone: "good" }
    ];

    const groups = [];

    lines.forEach((lineText, lineIndex) => {
      const meta = qualityMeta[lineIndex] || qualityMeta[qualityMeta.length - 1];
      const items = String(lineText)
        .split(/\s*(?:\+|➕|加)\s*/g)
        .map((item) => item.trim())
        .filter(Boolean);

      for (const [itemIndex, text] of items.entries()) {
        groups.push({
          tone: meta.tone,
          text,
          index: lineIndex,
          itemIndex
        });
      }
    });

    return groups;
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
    selectedRecordIds,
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
    setSelectedRecords,
    removeSelectedRecords,
    toggleManualProfit,
    openFieldDialog,
    saveField,
    removeField,
    exportRows,
    quickImportEntries,
    importDatabase,
    backupDb,
    displayValue,
    displayTagType,
    getHighlightsGroups,
    profitClass
  });

  return singleton;
}

<script setup>
import { computed, reactive } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { useAppStore } from "../store/useAppStore";

const store = useAppStore();
const menus = [
  { path: "/dashboard", label: "数据总览" },
  { path: "/fields", label: "字段管理" }
];
const quickImportDialog = reactive({
  visible: false,
  text: "",
  loading: false
});

function normalizeLabel(value) {
  return String(value || "")
    .trim()
    .replace(/[：:\s]/g, "")
    .toLowerCase();
}

function getFieldLookup(fields) {
  const lookup = new Map();
  for (const field of fields || []) {
    lookup.set(normalizeLabel(field.name), field);
    lookup.set(normalizeLabel(field.key), field);
  }
  return lookup;
}

function parseQuickImportText(text, fields) {
  const normalized = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const fieldLookup = getFieldLookup(fields);
  function resolveFieldKey(label) {
    const normalizedLabel = normalizeLabel(label);
    const directField = fieldLookup.get(normalizedLabel);
    if (directField) return directField.key;

    const builtinKeyMap = {
      编号: "code",
      初始信息: "baseInfo",
      进价: "purchasePrice",
      售价: "salePrice",
      利润: "profit",
      账号亮点: "highlights",
      亮点: "highlights",
      备注: "remark",
      状态: "status",
      入库时间: "stockTime"
    };
    return builtinKeyMap[label] || builtinKeyMap[normalizedLabel] || "";
  }

  const blocks = normalized
    .split(/\n\s*-{5,}\s*\n/g)
    .map((block) => block.trim())
    .filter(Boolean);

  return blocks.map((block, index) => {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    let purchasePrice = 0;
    let salePrice = 0;
    let highlights = "";
    let remark = "";
    let status = "未售";
    let baseInfo = "";
    let stockTime = "";
    let collectingHighlights = false;
    const extraData = {};

    for (const line of lines) {
      const labelMatch = line.match(/^([^:：]+)[:：]\s*(.*)$/);
      if (labelMatch) {
        const label = labelMatch[1].trim();
        const value = labelMatch[2].trim();
        const targetKey = resolveFieldKey(label);

        if (targetKey === "purchasePrice") {
          purchasePrice = Number(value.replace(/[^0-9.]/g, "")) || 0;
          continue;
        }
        if (targetKey === "salePrice") {
          salePrice = Number(value.replace(/[^0-9.]/g, "")) || 0;
          continue;
        }
        if (targetKey === "highlights") {
          highlights = value;
          collectingHighlights = true;
          continue;
        }
        if (targetKey === "remark") {
          remark = value;
          continue;
        }
        if (targetKey === "baseInfo") {
          baseInfo = value || baseInfo;
          continue;
        }
        if (targetKey === "status") {
          status = value || status;
          continue;
        }
        if (targetKey === "stockTime") {
          stockTime = value;
          collectingHighlights = false;
          continue;
        }
        if (targetKey) {
          collectingHighlights = false;
          extraData[targetKey] = value;
          continue;
        }
        if (value) extraData[label] = value;
        continue;
      }

      if (collectingHighlights) {
        highlights = highlights ? `${highlights}\n${line}` : line;
        continue;
      }

      const purchaseMatch = line.match(/^进价[:：]\s*([0-9]+(?:\.[0-9]+)?)/);
      if (purchaseMatch) {
        purchasePrice = Number(purchaseMatch[1]);
        continue;
      }
      const saleMatch = line.match(/^售价[:：]\s*([0-9]+(?:\.[0-9]+)?)/);
      if (saleMatch) {
        salePrice = Number(saleMatch[1]);
        continue;
      }
      const highlightMatch = line.match(/^亮点[:：]\s*(.*)$/);
      if (highlightMatch) {
        highlights = highlightMatch[1].trim();
        collectingHighlights = true;
        continue;
      }

      baseInfo = baseInfo ? `${baseInfo}\n${line}` : line;
    }

    return {
      id: `${index}-${purchasePrice}-${highlights.slice(0, 8)}`,
      purchasePrice,
      salePrice,
      highlights,
      remark,
      baseInfo: baseInfo.trim(),
      status,
      stockTime,
      extraData
    };
  }).filter((item) => item.purchasePrice || item.salePrice || item.highlights || item.baseInfo);
}

const quickImportRecords = computed(() => parseQuickImportText(quickImportDialog.text, store.fields));

function openQuickImportDialog() {
  quickImportDialog.visible = true;
}

function closeQuickImportDialog() {
  quickImportDialog.visible = false;
}

function resetQuickImportDialog() {
  quickImportDialog.text = "";
}

async function handleQuickImport() {
  if (!quickImportRecords.value.length) {
    ElMessage.warning("未解析到可导入内容");
    return;
  }

  try {
    await ElMessageBox.confirm(
      `确认快速导入 ${quickImportRecords.value.length} 条记录？`,
      "快速导入",
      { type: "warning" }
    );
    quickImportDialog.loading = true;
    await store.quickImportEntries(quickImportRecords.value);
    ElMessage.success(`已快速导入 ${quickImportRecords.value.length} 条记录`);
    quickImportDialog.visible = false;
    quickImportDialog.text = "";
  } catch (error) {
    if (String(error?.message || error || "").includes("cancel")) {
      return;
    }
    ElMessage.error(error.message || "快速导入失败");
  } finally {
    quickImportDialog.loading = false;
  }
}
async function handleToggleManualProfit() {
  try {
    await store.toggleManualProfit();
    ElMessage.success("配置已更新");
  } catch (error) {
    ElMessage.error(error.message || "配置更新失败");
  }
}

async function handleBackupDb() {
  try {
    const result = await store.backupDb();
    if (!result.canceled) {
      ElMessage.success(`数据库已备份到 ${result.filePath}`);
    }
  } catch (error) {
    ElMessage.error(error.message || "数据库备份失败");
  }
}

async function handleImportDb() {
  try {
    await ElMessageBox.confirm(
      "导入数据库会直接覆盖当前数据，确定继续吗？",
      "导入数据库",
      { type: "warning" }
    );
    const result = await store.importDatabase();
    if (!result.canceled) {
      ElMessage.success(`数据库已导入：${result.filePath}`);
    }
  } catch (error) {
    ElMessage.error(error.message || "数据库导入失败");
  }
}

async function handleExportOverviewChart() {
  try {
    const result = await store.exportOverviewChart();
    if (!result.canceled) {
      ElMessage.success(`图表已导出到 ${result.filePath}`);
    }
  } catch (error) {
    ElMessage.error(error.message || "图表导出失败");
  }
}
</script>

<template>
  <header class="app-header">
    <div class="app-header__brand">
      <div class="app-header__title">账号销售记录系统</div>
      <nav class="top-nav">
        <RouterLink v-for="item in menus" :key="item.path" :to="item.path" class="top-nav__item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </div>
    <div class="app-header__actions">
      <el-switch
        v-model="store.settings.allowManualProfit"
        active-text="允许手动覆盖利润"
        @change="handleToggleManualProfit"
      />
      <el-button plain @click="openQuickImportDialog">快速导入</el-button>
      <el-button @click="handleImportDb">导入数据库</el-button>
      <el-button @click="handleBackupDb">导出数据库</el-button>
      <el-button type="primary" plain @click="handleExportOverviewChart">导出图表</el-button>
    </div>
  </header>

  <el-dialog
    v-model="quickImportDialog.visible"
    title="快速导入"
    width="920px"
    align-center
    destroy-on-close
    @closed="resetQuickImportDialog"
  >
    <div class="quick-import-panel">
      <div class="quick-import-panel__main">
        <el-input
          v-model="quickImportDialog.text"
          type="textarea"
          :rows="18"
          resize="none"
          placeholder="把模板内容直接粘贴到这里，系统会自动解析进价、亮点和其余信息。"
          class="quick-import-textarea"
        />
      </div>
      <aside class="quick-import-panel__side">
        <div class="quick-import-summary">
          <span class="muted">已解析条数</span>
          <strong>{{ quickImportRecords.length }}</strong>
        </div>
        <div class="quick-import-preview" v-if="quickImportRecords.length">
          <article v-for="item in quickImportRecords" :key="item.id" class="quick-import-card">
            <div class="quick-import-card__title">进价 {{ item.purchasePrice || 0 }} 元</div>
            <div class="quick-import-card__meta">{{ item.highlights || '未识别亮点' }}</div>
            <div class="quick-import-card__meta quick-import-card__meta--muted">
              {{ item.baseInfo || '未识别其余信息' }}
            </div>
          </article>
        </div>
        <div class="quick-import-preview quick-import-preview--empty" v-else>
          粘贴后会自动生成预览
        </div>
      </aside>
    </div>

    <template #footer>
      <el-button @click="closeQuickImportDialog">取消</el-button>
      <el-button type="primary" :loading="quickImportDialog.loading" :disabled="!quickImportRecords.length" @click="handleQuickImport">
        直接导入
      </el-button>
    </template>
  </el-dialog>
</template>

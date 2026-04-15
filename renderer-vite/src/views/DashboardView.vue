<script setup>
import { nextTick, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { useAppStore } from "../store/useAppStore";

const store = useAppStore();
const tableRef = ref(null);

async function run(action, successText, silentCancel = false) {
  try {
    const result = await action();
    if (successText && (!result || !result.canceled)) {
      ElMessage.success(typeof successText === "function" ? successText(result) : successText);
    }
  } catch (error) {
    if (!silentCancel) {
      ElMessage.error(error.message || "操作失败");
    }
  }
}

async function handleRemoveRecord(record) {
  try {
    await ElMessageBox.confirm(`确认删除记录 ${record.code}？`, "删除确认", { type: "warning" });
    await run(() => store.removeRecord(record), "记录已删除");
  } catch {
    return;
  }
}

async function handleRemoveSelectedRecords() {
  if (!store.selectedRecordIds.length) {
    return;
  }

  try {
    await ElMessageBox.confirm(
      `确认删除已选中的 ${store.selectedRecordIds.length} 条记录？`,
      "批量删除确认",
      { type: "warning" }
    );
    await run(store.removeSelectedRecords, "批量删除完成");
  } catch {
    return;
  }
}

async function handleStartEdit(row) {
  store.startEditing(row.id);
}

async function handleFieldBlur(row, field, value) {
  return handleRowFieldBlur(row, field, value);
}

async function handleRowFieldBlur(row, field, value, event) {
  if (!store.isRowEditing(row.id)) {
    return;
  }

  const nextTarget = event?.relatedTarget;
  if (nextTarget && nextTarget.closest?.(`[data-row-id="${row.id}"]`)) {
    return;
  }

  try {
    await store.commitDraft(row, field, value);
  } catch (error) {
    ElMessage.error(error.message || "保存失败");
  } finally {
    store.stopEditing(row.id);
  }
}

async function handleDatePickerCommit(row, field, value) {
  if (value !== undefined) {
    store.updateDraft(row, field, value);
  }

  await nextTick();
  await handleRowFieldBlur(row, field, store.getDraftValue(row, field));
}

function handleDatePickerVisibleChange(row, field, visible) {
  if (!visible) {
    void handleDatePickerCommit(row, field);
  }
}

function getDateRange(fieldKey) {
  const filter = store.perFieldFilter(fieldKey);
  if (!filter.from && !filter.to) {
    return null;
  }
  return [filter.from || null, filter.to || null];
}

function setDateRange(fieldKey, value) {
  const filter = store.perFieldFilter(fieldKey);
  filter.from = value?.[0] || "";
  filter.to = value?.[1] || "";
}

function handleSelectionChange(rows) {
  store.setSelectedRecords(rows || [], store.pagedRecords || []);
}

function syncPageSelection() {
  const table = tableRef.value;
  if (!table) {
    return;
  }

  const selectedSet = new Set(store.selectedRecordIds || []);
  table.clearSelection();
  for (const row of store.pagedRecords || []) {
    if (selectedSet.has(row.id)) {
      table.toggleRowSelection(row, true);
    }
  }
}

watch(
  () => [
    (store.pagedRecords || []).map((row) => row.id).join("|"),
    (store.selectedRecordIds || []).join("|")
  ].join("::"),
  async () => {
    await nextTick();
    syncPageSelection();
  },
  { immediate: true }
);

function isMultilineField(field) {
  const key = String(field?.key || "").toLowerCase();
  const name = String(field?.name || "").toLowerCase();
  return ["baseinfo", "highlights", "remark", "note", "备注"].includes(key)
    || ["初始信息", "账号亮点", "亮点", "备注"].includes(field?.name)
    || ["remark", "note", "备注"].includes(name);
}

function formatSummaryNumber(value) {
  const number = Number(value || 0);
  return Number.isFinite(number)
    ? number.toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    : "0";
}

function tableSummaryMethod({ columns }) {
  const summary = new Array(columns.length).fill("");
  const records = store.filteredRecords;
  const totalPurchasePrice = records.reduce((sum, item) => sum + Number(item.purchasePrice || 0), 0);
  const totalSalePrice = records.reduce((sum, item) => sum + Number(item.salePrice || 0), 0);
  const totalProfit = records.reduce((sum, item) => sum + Number(item.profit || 0), 0);

  columns.forEach((column, index) => {
    if (column.type === "selection") {
      summary[index] = "";
      return;
    }

    if (column.label === "操作") {
      summary[index] = "";
      return;
    }

    if (column.property === "code") {
      summary[index] = "总计";
      return;
    }

    if (column.property === "purchasePrice") {
      summary[index] = `进价 ${formatSummaryNumber(totalPurchasePrice)}`;
      return;
    }

    if (column.property === "salePrice") {
      summary[index] = `售价 ${formatSummaryNumber(totalSalePrice)}`;
      return;
    }

    if (column.property === "profit") {
      summary[index] = `利润 ${formatSummaryNumber(totalProfit)}`;
    }
  });

  return summary;
}

function highlightTagType(tone) {
  if (tone === 'elite') return 'error';
  if (tone === 'premium') return 'success';
  return 'primary';
}
</script>

<template>
  <div class="page-body">
    <section class="page-head">
      <div>
        <h2 class="page-title">数据总览</h2>
        <p class="section-subtitle">录入、筛选、统计和导出都在这里完成。</p>
      </div>
      <div class="page-head-actions">
        <el-button type="primary" @click="run(store.addRecord, '已新增一条记录')">新增记录</el-button>
        <el-button type="danger" plain :disabled="!store.selectedRecordIds.length" @click="handleRemoveSelectedRecords">批量删除</el-button>
        <el-button @click="run(() => store.exportRows('csv'), (result) => '已导出到 ' + result.filePath, true)">导出 CSV</el-button>
        <el-button @click="run(() => store.exportRows('xlsx'), (result) => '已导出到 ' + result.filePath, true)">导出 Excel</el-button>
      </div>
    </section>

    <section class="stats stats-inline">
      <article
        v-for="item in store.statCards"
        :key="item.label"
        :class="[
          'stat-card',
          item.label === '记录总数' ? 'stat-card--count' : '',
          item.label === '总利润' ? 'stat-card--profit' : '',
          item.label === '已售 / 未售' ? 'stat-card--status' : ''
        ]"
      >
        <span class="muted">{{ item.label }}</span>
        <strong :class="item.valueClass || ''">{{ item.value }}</strong>
      </article>
    </section>

    <section class="toolbar">
      <div class="section-head">
        <div>
          <h2>筛选与搜索</h2>
          <p class="section-subtitle">常用条件直接筛，复杂组合展开高级筛选。</p>
        </div>
        <div class="toolbar-actions">
          <el-button plain @click="store.advancedFiltersVisible = !store.advancedFiltersVisible">
            {{ store.advancedFiltersVisible ? '收起高级筛选' : '高级筛选' }}
          </el-button>
          <el-button plain @click="store.resetFilters">重置筛选</el-button>
        </div>
      </div>

      <div class="toolbar-row toolbar-row-primary">
        <el-input v-model="store.filters.globalSearch" placeholder="全局模糊搜索" clearable />
        <el-select v-model="store.filters.quickStatus" placeholder="状态筛选" clearable>
          <el-option label="未售" value="未售" />
          <el-option label="已售" value="已售" />
          <el-option label="处理中" value="处理中" />
        </el-select>
        <el-select v-model="store.quickProfitFilter" placeholder="利润表现" clearable>
          <el-option label="利润为正" value="positive" />
          <el-option label="利润为负" value="negative" />
          <el-option label="利润为零" value="zero" />
        </el-select>
      </div>

      <div v-if="store.advancedFiltersVisible" class="filter-grid">
        <div v-for="field in store.fields" :key="field.key" class="filter-card">
          <label class="filter-title">{{ field.name }}</label>
          <div v-if="field.type === 'number'" class="filter-content filter-content--range-inline">
            <div class="range-inline-item">
              <span>最小</span>
              <el-input-number v-model="store.perFieldFilter(field.key).min" :controls="false" class="filter-control" />
            </div>
            <div class="range-inline-item">
              <span>最大</span>
              <el-input-number v-model="store.perFieldFilter(field.key).max" :controls="false" class="filter-control" />
            </div>
          </div>
          <el-select
            v-else-if="field.type === 'select'"
            v-model="store.perFieldFilter(field.key).equals"
            clearable
            class="filter-control"
          >
            <el-option v-for="option in field.options || []" :key="option" :label="option" :value="option" />
          </el-select>
          <el-date-picker
            v-else-if="field.type === 'datetime'"
            :model-value="getDateRange(field.key)"
            @update:model-value="(value) => setDateRange(field.key, value)"
            type="datetimerange"
            value-format="YYYY-MM-DDTHH:mm:ss"
            range-separator="至"
            start-placeholder="开始时间"
            end-placeholder="结束时间"
            class="filter-control filter-control--range"
          />
          <el-input v-else v-model="store.perFieldFilter(field.key).contains" placeholder="包含关键字" clearable class="filter-control" />
        </div>
      </div>
    </section>

    <section class="table-card">
      <div class="table-meta">
        <span>显示 {{ store.pagedRecords.length }} / {{ store.filteredRecords.length }} / {{ store.records.length }} 条记录</span>
        <span class="muted" v-if="!store.settings.allowManualProfit">利润列当前为自动计算</span>
      </div>
      <div class="table-wrap">
        <el-table
          ref="tableRef"
          :data="store.pagedRecords"
          :row-key="(row) => row.id"
          border
          height="100%"
          style="width: 100%"
          header-row-class-name="table-header-row"
          show-summary
          :summary-method="tableSummaryMethod"
          @selection-change="handleSelectionChange"
          @sort-change="store.setSort"
        >
          <el-table-column type="selection" width="50" fixed="left" align="center" header-align="center" />
          <el-table-column
            v-for="field in store.orderedFields"
            :key="field.key"
            :prop="field.key"
            :label="field.name"
            :width="isMultilineField(field) ? 400 : undefined"
            :min-width="isMultilineField(field) ? undefined : (field.type === 'string' ? 180 : 140)"
            :sortable="['purchasePrice', 'salePrice', 'profit', 'status'].includes(field.key) ? 'custom' : false"
            :class-name="isMultilineField(field) ? 'multiline-column' : ''"
            :fixed="['highlights', 'status'].includes(field.key) ? 'right' : false"
            align="center"
            header-align="center"
            :show-overflow-tooltip="!isMultilineField(field)"
          >
            <template #default="{ row }">
              <div
                v-if="!store.isRowEditing(row.id) || store.isReadonly(field.key)"
                class="readonly-cell"
                :class="[
                  store.profitClass(field.key, store.getRecordValue(row, field.key)),
                  isMultilineField(field) ? 'readonly-cell--multiline' : '',
                  ['code', 'status', 'profit'].includes(field.key) ? 'readonly-cell--tag' : '',
                  field.key === 'highlights' ? 'readonly-cell--highlights' : '',
                  field.key === 'stockTime' ? 'readonly-cell--time' : ''
                ]"
                :title="store.displayValue(field, row)"
              >
                <el-tag
                  v-if="['code', 'status', 'profit'].includes(field.key)"
                  size="small"
                  effect="light"
                  :type="store.displayTagType(field, row)"
                >
                  {{ store.displayValue(field, row) }}
                </el-tag>
                <div v-else-if="field.key === 'highlights'" class="highlight-group-tags">
                  <el-tag
                    v-for="group in store.getHighlightsGroups(row)"
                    :key="`${group.index}-${group.itemIndex}-${group.text}`"
                    effect="light"
                    round
                    :type="highlightTagType(group.tone)"
                  >
                    {{ group.text }}
                  </el-tag>
                </div>
                <span v-else>
                  {{ store.displayValue(field, row) }}
                </span>
              </div>
              <select
                v-else-if="field.type === 'select'"
                class="table-input table-select"
                :data-row-id="row.id"
                :value="store.getDraftValue(row, field)"
                @focus="store.primeDraft(row, field)"
                @change="(event) => store.updateDraft(row, field, event.target.value)"
                @blur="(event) => handleRowFieldBlur(row, field, event.target.value, event)"
              >
                <option v-for="option in field.options || []" :key="option" :value="option">{{ option }}</option>
              </select>
              <el-date-picker
                v-else-if="field.type === 'datetime'"
                class="table-date-picker"
                type="datetime"
                value-format="YYYY-MM-DDTHH:mm:ss"
                popper-class="table-datetime-popper"
                :data-row-id="row.id"
                :title="store.displayValue(field, row)"
                :model-value="store.getDraftValue(row, field)"
                placeholder="选择时间"
                @focus="store.primeDraft(row, field)"
                @update:model-value="(value) => store.updateDraft(row, field, value)"
                @change="(value) => handleDatePickerCommit(row, field, value)"
                @visible-change="(visible) => handleDatePickerVisibleChange(row, field, visible)"
              />
              <textarea
                v-else-if="isMultilineField(field)"
                class="table-textarea"
                :data-row-id="row.id"
                :title="store.displayValue(field, row)"
                :value="store.getDraftValue(row, field)"
                @focus="store.primeDraft(row, field)"
                @input="(event) => store.updateDraft(row, field, event.target.value)"
                @blur="(event) => handleRowFieldBlur(row, field, event.target.value, event)"
              ></textarea>
              <input
                v-else-if="field.type === 'number'"
                class="table-input"
                type="number"
                :data-row-id="row.id"
                :title="store.displayValue(field, row)"
                :value="store.getDraftValue(row, field)"
                @focus="store.primeDraft(row, field)"
                @input="(event) => store.updateDraft(row, field, event.target.value)"
                @blur="(event) => handleRowFieldBlur(row, field, event.target.value, event)"
                @keyup.enter="(event) => handleRowFieldBlur(row, field, event.target.value, event)"
              />
              <input
                v-else
                class="table-input"
                type="text"
                :data-row-id="row.id"
                :title="store.displayValue(field, row)"
                :value="store.getDraftValue(row, field)"
                @focus="store.primeDraft(row, field)"
                @input="(event) => store.updateDraft(row, field, event.target.value)"
                @blur="(event) => handleRowFieldBlur(row, field, event.target.value, event)"
                @keyup.enter="(event) => handleRowFieldBlur(row, field, event.target.value, event)"
              />
            </template>
          </el-table-column>
          <el-table-column label="操作" fixed="right" width="160" align="center" header-align="center">
            <template #default="{ row }">
              <el-button size="small" @click="handleStartEdit(row)">编辑</el-button>
              <el-button type="danger" plain size="small" @click="handleRemoveRecord(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
      <div class="table-pagination">
        <el-pagination
          v-model:current-page="store.pagination.page"
          v-model:page-size="store.pagination.pageSize"
          :page-sizes="[10, 20, 50, 100]"
          background
          layout="total, sizes, prev, pager, next"
          :total="store.filteredRecords.length"
        />
      </div>
    </section>
  </div>
</template>

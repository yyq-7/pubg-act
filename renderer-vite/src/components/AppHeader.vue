<script setup>
import { ElMessage } from "element-plus";
import { useAppStore } from "../store/useAppStore";

const store = useAppStore();
const menus = [
  { path: "/dashboard", label: "数据总览" },
  { path: "/fields", label: "字段管理" }
];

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
      <el-button @click="handleBackupDb">备份数据库</el-button>
    </div>
  </header>
</template>

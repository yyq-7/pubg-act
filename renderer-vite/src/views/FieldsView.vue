<script setup>
import { ElMessage, ElMessageBox } from "element-plus";
import { useAppStore } from "../store/useAppStore";

const store = useAppStore();

async function handleRemoveField(field) {
  try {
    await ElMessageBox.confirm(`删除字段“${field.name}”会清空该列已有值，是否继续？`, "删除字段", { type: "warning" });
    await store.removeField(field);
    ElMessage.success("字段已删除");
  } catch (error) {
    if (error !== "cancel") {
      ElMessage.error(error.message || "字段删除失败");
    }
  }
}
</script>

<template>
  <div class="page-body">
    <section class="page-head">
      <div>
        <h2 class="page-title">字段管理</h2>
        <p class="section-subtitle">统一维护自定义字段，避免主页面过载。</p>
      </div>
      <div class="page-head-actions">
        <el-button type="primary" @click="store.openFieldDialog()">新增字段</el-button>
      </div>
    </section>

    <section class="manage-card">
      <div class="manage-header">
        <strong>当前字段</strong>
        <span class="muted">系统字段与自定义字段统一管理</span>
      </div>
      <div class="manage-list">
        <div v-for="field in store.fields" :key="field.key" class="manage-item">
          <div class="manage-main">
            <div class="manage-name">{{ field.name }}</div>
            <div class="manage-meta">
              <span>{{ field.key }}</span>
              <span>{{ field.builtin ? "系统字段" : field.type }}</span>
              <span v-if="field.options?.length">{{ field.options.join(" / ") }}</span>
            </div>
          </div>
          <div class="manage-actions">
            <el-button v-if="!field.builtin" size="small" @click="store.openFieldDialog(field)">编辑</el-button>
            <el-button v-if="!field.builtin" size="small" type="danger" plain @click="handleRemoveField(field)">删除</el-button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

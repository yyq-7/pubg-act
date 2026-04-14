<script setup>
import { ElMessage } from "element-plus";
import { useAppStore } from "../store/useAppStore";

const store = useAppStore();

async function handleConfirm() {
  try {
    await store.confirmImport();
    ElMessage.success("导入完成");
  } catch (error) {
    ElMessage.error(error.message || "导入失败");
  }
}
</script>

<template>
  <el-dialog v-model="store.importDialog.visible" title="导入字段映射" width="760px">
    <div class="muted">{{ store.importDialog.summary }}</div>
    <div class="mapping-list">
      <div v-for="mapping in store.importDialog.mappings" :key="mapping.sourceHeader" class="mapping-item">
        <div>
          <strong>{{ mapping.sourceHeader }}</strong>
          <div class="muted">源字段</div>
        </div>
        <el-select v-model="mapping.target" style="width: 100%">
          <el-option label="忽略该列" value="" />
          <el-option v-for="field in store.fields" :key="field.key" :label="field.name" :value="field.key" />
          <el-option :label="'创建新字段：' + mapping.sourceHeader" :value="'__create__:' + mapping.sourceHeader" />
        </el-select>
      </div>
    </div>
    <el-radio-group v-model="store.importDialog.mode">
      <el-radio value="append">追加导入</el-radio>
      <el-radio value="replace">覆盖现有数据</el-radio>
    </el-radio-group>
    <template #footer>
      <el-button @click="store.importDialog.visible = false">取消</el-button>
      <el-button type="primary" @click="handleConfirm">开始导入</el-button>
    </template>
  </el-dialog>
</template>

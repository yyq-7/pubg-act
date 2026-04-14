<script setup>
import { ElMessage } from "element-plus";
import { useAppStore } from "../store/useAppStore";

const store = useAppStore();

async function handleSave() {
  try {
    await store.saveField();
    ElMessage.success("字段已保存");
  } catch (error) {
    ElMessage.error(error.message || "字段保存失败");
  }
}
</script>

<template>
  <el-dialog v-model="store.fieldDialog.visible" :title="store.fieldDialog.mode === 'create' ? '新增字段' : '编辑字段'" width="520px">
    <el-form label-position="top">
      <el-form-item label="字段名称">
        <el-input v-model="store.fieldDialog.form.name" />
      </el-form-item>
      <el-form-item label="字段类型">
        <el-select v-model="store.fieldDialog.form.type" style="width: 100%">
          <el-option label="文本" value="string" />
          <el-option label="数字" value="number" />
          <el-option label="枚举" value="select" />
          <el-option label="时间" value="datetime" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="store.fieldDialog.form.type === 'select'" label="枚举选项">
        <el-input v-model="store.fieldDialog.form.optionsText" placeholder="使用英文逗号分隔，如：未售,已售,处理中" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="store.fieldDialog.visible = false">取消</el-button>
      <el-button type="primary" @click="handleSave">保存</el-button>
    </template>
  </el-dialog>
</template>

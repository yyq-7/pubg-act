# 账号销售记录系统

基于 `Electron + SQLite` 的本地账号销售记录管理工具，覆盖以下核心能力：

- 类 Excel 表格录入与编辑
- 自动编号、自动入库时间
- 利润自动计算，可切换为手动覆盖
- 多字段组合筛选、全局搜索、统计面板
- 动态新增/删除字段
- CSV / Excel 导入导出
- SQLite 单文件本地存储与备份

## 启动

```bash
npm install
npm start
```

如遇到 `better-sqlite3` 的 `NODE_MODULE_VERSION` 不匹配，可执行：

```bash
npm run rebuild:sqlite
```

## 打包（macOS / Windows）

```bash
# 仅构建应用目录（不生成安装包）
npm run pack

# 当前平台完整打包
npm run dist

# 打 macOS 包（dmg + zip）
npm run dist:mac

# 打 Windows 包（nsis + zip）
npm run dist:win
```

产物输出目录：`release/`

说明：

- 在 macOS 上构建 Windows 安装包通常需要 Wine 环境；如果失败，建议在 Windows 机器或 CI 中执行 `npm run dist:win`。
- 首次打包前请先执行 `npm install`，并确保已完成 `better-sqlite3` 的重建。

## 技术方案

- 桌面框架：Electron
- UI 框架：Vue 3 + Element Plus
- 数据库：SQLite（`better-sqlite3`）
- Excel 处理：`xlsx`
- 渲染层：Vue 模板直挂载到 Electron Renderer

## 数据模型

- `fields`：字段定义，包含系统字段和动态自定义字段
- `records`：记录主表，系统字段用固定列存储，自定义字段存入 `extra_data` JSON
- `settings`：全局配置，例如“允许手动覆盖利润”

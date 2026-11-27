# 小老板APP 开发与仓库管理

[返回首页](../README.md) · [需求草案](REQUIREMENTS.md) · [更新记录](CHANGELOG.md)

源码仓库为 [GoesM/J-Personal-BOSS-APP](https://github.com/GoesM/J-Personal-BOSS-APP)，本地工作目录名为「小老板APP」。

## 目录约定

| 路径 | 用途 |
| --- | --- |
| `README.md` | 项目定位、当前阶段和文档入口 |
| `AGENTS.md` | 后续开发与发布的项目维护约定 |
| `docs/` | 需求、开发说明和版本记录 |
| `demo与设计/` | 可按需创建的本地原型与讨论材料目录，由 Git 忽略 |
| `release/` | 发布说明和本地打包输出，当前只跟踪说明文件 |

## Windows 本地开发

使用 Node.js 24 和 Electron 44.4.1。运行 `npm ci` 安装开发依赖，`npm test` 验证存储约束，`npm start` 启动客户端，`npm run package:win` 生成解压目录和 ZIP。打包脚本还接受同版本 Electron 的本机 Windows x64 运行时目录作为参数。验收成品时用 `--smoke-test` 启动 EXE 并等待退出码，0 表示通过。验收模式使用临时目录。

| 模块 | 职责 |
| --- | --- |
| `src/task-graph.js` | 前后端共用的依赖校验、状态约束、父项汇总和待分配判断 |
| `src/tasks.js`、`src/task-canvas.js` | 任务表单、层级与排序、画布导航、卡片布局及尺寸交互 |
| `src/canvas-wires.js`、`src/task-links.js` | 任务与技能的连线路由及折叠端点定位，项目内关系的创建与编辑 |
| `src/canvas-actions.js` | 选卡与快捷键、子树副本、按范围保存视图以及任务进度快捷编辑 |
| `src/workspace.js` | 团队管理、项目和人员维护、工作区状态切换 |
| `desktop/main.cjs`、`desktop/preload.cjs` | 原生目录选择、上次目录设置、限定来源的窗口接口 |
| `desktop/library.cjs` | SQLite 格式校验、团队行隔离、事务和修订号检查 |

0.2.0 使用数据库版本 2。首次打开版本 1 时，通过 VACUUM INTO 在原目录生成一致的旧库快照，再通过事务升级。每个团队一行，含稳定 ID、名称、修订号和该团队的模型。窗口只能拿到团队目录中的名称和 ID，以及当前团队的完整内容。保存时同时核对目录会话、活动团队和修订号。事务中校验卡片、人员、链与技能引用，拒绝层级环路和跨项目关联。数据库中记住上次选中的团队，系统应用数据目录中的 `location.json` 记录上次选中的文件夹。

0.12.0 使用数据库版本 6。打开旧库时先生成备份，再迁移各团队的任务与分工。运行 `npm test` 可验证旧库迁移、跨层级依赖、状态冲突和父项色带的计数。发行包冒烟测试会实际拖线、修正冲突并检查成员档案中的共同分工。

0.16.0 的发行包会用临时团队测试任务改名、从端口拖线与点选端点、依赖环路提示、跨层连线删除、右键新建和人员搜索多选。图标偏好存放在本机应用配置中，验收使用临时快捷方式验证选图。

0.17.0 的 TaskGraph 统一汇总项目、父任务的状态与完成时间。验证时覆盖旧数据缺时间、修改完成时间、项目归档后改派、按时间范围筛选、恢复项目及重新打开任务。成员通览读取同一团队当前的 owners 与 exploring，避免维护第二份分工或贡献历史。

## 成员信息智能体

`src/members.js` 负责材料核对、成员选择及字段映射，`src/member-files.js` 在本地读取文字与 Office 文档并生成填写结果。API 请求和系统凭据加密由主进程负责。凭据保存在用户配置目录下的 `member-api.json`，与团队数据库分开。字段提取和表头匹配均使用 JSON 响应。实现依据见 [DeepSeek JSON 输出文档](https://api-docs.deepseek.com/guides/json_mode/)。

## Git 工作流

- `main` 作为主分支，按可独立验证的改动提交。
- 提交前查看 `git status --short` 和 `git diff --cached --check`，确认只暂存本次相关文件。
- 涉及任务拆分、人员分配或进度统计时，验证同一项分工在任务链和人员视图中一致。验收与示例使用虚构数据。
- 远端源码仓库启用后，运行产生的人员档案、任务、导出、备份和凭据仍放在源码仓库外。

## 版本发布

形成可用版本后，更新 [更新记录](CHANGELOG.md) 和 [发布说明](../release/README.md)，完成测试并验证交付包，再为对应提交打版本标签。如启用 GitHub 发行，安装包通过 GitHub Release 分发。本地输出放在 `release/`，由 Git 忽略。

Windows 打包依次执行临时发行包冒烟测试、归档、更新发行目录与已有桌面快捷方式、保留最近两个版本。若旧版解压目录中含额外文件，清理脚本会报告路径并停止，以便迁出数据后重跑 `scripts/retain-releases.ps1 -Version <最新版号>`。

# J人-团队APP 开发与仓库管理

[返回首页](../README.md) · [需求草案](REQUIREMENTS.md) · [更新记录](CHANGELOG.md)

源码仓库为 [GoesM/J-Personal-BOSS-APP](https://github.com/GoesM/J-Personal-BOSS-APP)，本地工作目录名为「团队APP」。

## v1.4.5 更名与升级兼容

- 三端统一显示「J人-团队APP」。Windows 可执行文件为 `J人-团队APP.exe`。打包后检查 `release/J人-团队APP.lnk` 和桌面 `J人-团队APP.lnk` 的目标、工作目录和图标。
- Windows 打包脚本将个人桌面图标按内容摘要缓存在 `%LOCALAPPDATA%\J-Personal-BOSS-APP\ShortcutIcons`，并通知资源管理器刷新该快捷方式。公共桌面和发布目录继续使用随包图标。若需重建本项目的标准快捷方式，在 PowerShell 中执行 `./scripts/update-release-shortcut.ps1 -Executable "./release/windows-1.4.5/J人-团队APP.exe" -Rebuild`，将示例版本号换成当前版本。
- 保留包名 `j-personal-boss-app`、Linux 启动命令 `./j-personal-boss-app`、Android 应用 ID 和原签名。三端归档文件继续使用 `J-Personal-BOSS-APP-1.4.5-` 前缀，详见[发布说明](../release/README.md)。
- 桌面端升级需兼容旧版 Electron `userData` 路径。用临时配置和虚构团队验证能从原 `location.json` 找到数据目录，保留原 `J-Team-Leader.sqlite` 文件名。用户无需迁移数据或修改设置路径。

## 导航与阅读回归

「产品与帮助」在独立的全窗口视图中展示，工作区保持挂载。主题、搜索和示例位于 `src/product-help.js`。打开帮助资源时，渲染进程只传固定标识，`desktop/help-links.cjs` 在主进程选择随包指南或预置网址。不要将用户输入拼接成要打开的路径或网址。

发布前用 `desktop/product-help-smoke.cjs` 检查首次启动、窄屏、搜索、键盘和示例，并在技能文档验收中核对未保存的草稿。对外展示使用虚构团队，介绍与示例截图在 `docs/产品介绍.md` 和 `docs/images/`。

`src/team-switcher.js` 只负责切换列表的呈现、筛选和键盘操作。沿用团队管理的 `team-select` 与 `team-create` 入口，保持同一套未保存确认和团队隔离逻辑。布局按侧栏与画布各自可用宽度响应，右栏打开时应一起验收。

Windows 包验收会运行 `desktop/team-switcher-smoke.cjs`、`desktop/canvas-usability-smoke.cjs` 与 `desktop/skill-document-smoke.cjs`。在临时数据目录检查长团队名、窄栏与导航的边界、键盘焦点、搜索结果高度、文档连续保存和取消离开后的编辑状态。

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
| `desktop/skill-documents.cjs`、`src/skill-document-format.js` | 文档原件、工作副本、外部改动检查与文件名规则 |
| `src/skill-documents.js`、`src/skill-reader.js` | 导入与卡片转换、正文预览和文本编辑 |
| `src/skill-inspector.js` | 技能详情、文档列表、人员操作与外部文件核对 |
| `desktop/app-updates.cjs` | 查询 GitHub 正式版、比较版本、缓存提醒状态及打开对应发布页 |
| `src/app-updates.js`、`src/app-updates.css` | 启动与每日检查、手动检查入口、版本角标和更新提示 |
| `src/team-sync.js`、`src/team-sync.css` | 团队仓库设置、改动审阅、冲突选择与推送反馈 |
| `desktop/team-sync.cjs`、`desktop/team-sync-settings.cjs` | 会话与团队校验、合并事务、绑定配置和凭据管理 |
| `desktop/team-snapshot.cjs`、`desktop/team-merge.cjs` | 团队快照、附件引用、三方比对与合并规则 |
| `desktop/team-git.cjs` | 隔离的系统 Git 进程、远端文件读取和分支更新 |
| `desktop/team-proxy.cjs` | 手动代理地址校验和系统代理解析 |

0.2.0 使用数据库版本 2。首次打开版本 1 时，通过 VACUUM INTO 在原目录生成一致的旧库快照，再通过事务升级。每个团队一行，含稳定 ID、名称、修订号和该团队的模型。窗口只能拿到团队目录中的名称和 ID，以及当前团队的完整内容。保存时同时核对目录会话、活动团队和修订号。事务中校验卡片、人员、链与技能引用，拒绝层级环路和跨项目关联。数据库中记住上次选中的团队，系统应用数据目录中的 `location.json` 记录上次选中的文件夹。

0.12.0 使用数据库版本 6。打开旧库时先生成备份，再迁移各团队的任务与分工。运行 `npm test` 可验证旧库迁移、跨层级依赖、状态冲突和父项色带的计数。发行包冒烟测试会实际拖线、修正冲突并检查成员档案中的共同分工。

0.16.0 的发行包会用临时团队测试任务改名、从端口拖线与点选端点、依赖环路提示、跨层连线删除、右键新建和人员搜索多选。图标偏好存放在本机应用配置中，验收使用临时快捷方式验证选图。

0.17.0 的 TaskGraph 统一汇总项目、父任务的状态与完成时间。验证时覆盖旧数据缺时间、修改完成时间、项目归档后改派、按时间范围筛选、恢复项目及重新打开任务。成员通览读取同一团队当前的 owners 与 exploring，避免维护第二份分工或贡献历史。

## 成员信息智能体

`src/members.js` 负责材料核对、成员选择及字段映射，`src/member-files.js` 在本地读取文字与 Office 文档并生成填写结果。API 请求和系统凭据加密由主进程负责。凭据保存在用户配置目录下的 `member-api.json`，与团队数据库分开。字段提取和表头匹配均使用 JSON 响应。实现依据见 [DeepSeek JSON 输出文档](https://api-docs.deepseek.com/guides/json_mode/)。

## 技能文档开发与验收

文档沿用技能节点与末级人员归属。新增、替换、编辑文件时，通过团队保存的 `documentUploads` 传入技能 ID 与字节，校验团队会话、修订号、文件名、大小和内容摘要。用 `skillDocuments` 接口按当前团队与技能 ID 读取原件、打开文件或检查工作副本。[查看原件、目录索引与升级约定](DATA_MODEL.md#skill-documents)

1. 用两个临时团队测试文件导入和资源管理器操作。确认不读取团队以外的原件，外部编辑确认后才写入。单文件上限 64 MiB，单批上限 128 MiB。
2. 检查单击看右栏、双击改名、原位展开和聚焦。将有掌握人和探索人的普通技能绑定文件，再转回普通技能，核对原卡 ID、连线、新子卡的两类名单及父级覆盖率。
3. 第一次保存文档必须先备份 v8 库，在事务中升级到 v9。验证首次从同步接收文档也遵守这条规则。SQLite 提交成功后再更新磁盘副本，避免事务回滚却改变工作文件。
4. 运行 `node --test tests/team-merge.test.cjs tests/team-sync.test.cjs`，覆盖多设备文档变更、两份并存、远端清单版本切换与原件损坏时停止写入。

## 应用更新检查与验收

主进程通过 Electron 默认网络访问 `https://api.github.com/repos/GoesM/J-Personal-BOSS-APP/releases/latest`。检查不使用团队 Git 绑定、代理配置或访问令牌，不上传团队资料。提醒状态见[本机更新缓存](DATA_MODEL.md#app-updates)。

用模拟响应验证后台检查失败、版本相同和本地领先时均不弹窗。分别从侧栏和未选择数据目录的页面手动检查。模拟发现新版，确认「查看新版」只打开该标签的官方发布页。「稍后提醒」后检查角标、24 小时内同版静默、到期恢复以及更高版本仍提醒。

## 团队资料同步开发与验收

本功能调用系统 Git。开发和验收均使用临时团队、虚构内容和专用裸仓库。源码仓库的工作树、分支和凭据不参与同步。可在新的临时路径执行 `git init --bare <路径>`，在两个独立数据目录各建测试团队，绑定同一裸仓库和分支。

1. 第一端首推成员、任务、照片与附件。第二端首次接入，核对团队后整份采用远端，检查原件与分工。
2. 两端分别改动同一任务的不同字段，验证自动合并。再把同一字段改成两个值，检查共同版本、双方差异、筛选与撤销。冲突未决或引用失效时应禁止写入。
3. 在一端审阅期间让另一端先推送，检查旧方案被拒绝。模拟推送失败，确认本地事务已保留，重试时以上次审阅的远端为比较依据。
4. 验证取消审阅、切换团队、解绑和换机。检查远端仅写入[团队快照与原件](DATA_MODEL.md#team-sync)，无数据库、令牌或智能体配置。

`npm test` 运行回归测试。可单独运行 `node --test tests/team-git.test.cjs tests/team-merge.test.cjs` 检查 Git 传输与合并。传输测试使用本机临时裸仓库，并模拟 HTTPS 网络进程。实际 HTTPS 服务的证书、权限、分支保护和文件大小策略应另用测试仓库验收。

### 传输边界

HTTPS 绑定默认通过 Electron 会话的 `resolveProxy` 查询系统代理。仅采用系统首选路径，解析失败或代理不可用时提示用户，避免自动绕过代理。手动代理地址只接受带端口且不含凭据的端点。网络进程通过临时 `http.proxy` 配置使用所选代理，所有 Git 拉取、按需读取与推送使用同一路径。代理相关用例见 `tests/team-proxy.test.cjs`、`tests/team-git.test.cjs` 和 `tests/team-sync.test.cjs`。

在已有分支上使用 `fetch --filter=blob:none` 时，临时仓库可能没有未改动附件的内容。增量推送从审阅过的树开始，新增内容先经 `hash-object -w` 写入，再用 `write-tree --missing-ok` 保留未改动的对象引用。首次推送和本机裸库仍使用普通 `write-tree`。HTTPS 会话内，本地命令禁用按需拉取及传输协议，只有明确的网络命令获得代理与凭据。回归测试将 HTTPS 地址重写到临时文件仓库，验证未下载旧附件也能更新清单、添加新附件并保留原件。

HTTPS 测试连接使用 `ls-remote` 和临时空提交的 `push --dry-run`，无需传输团队文件。同步时仅在存在待上传内容时才预检写权限。推送后重新读取分支头，只有精确匹配本次提交才确认成功，不自动重复上传。应用只接收脱敏文案和带方案 ID 的阶段进度。打包验收使用临时裸库分支锁复现写入失败，并验证失败记录和重试。

HTTPS 同步在临时裸仓库中读取目标分支的最新提交，服务器支持时按需下载文件内容。令牌仅借助 Git 网络进程环境传递，禁用交互式认证、用户凭据助手、钩子、地址重定向与全局 Git 配置。支持标准 SHA-1 Git 仓库。本地路径只接受标准裸仓库，直接使用 Git 对象库和带预期旧值的 `update-ref`。

写入时从已审阅的树生成新树，保留其他文件。新提交的父提交必须是已审阅的分支头。HTTPS 推送显式指定预期分支头的 `--force-with-lease`，首次创建时要求分支不存在，防止在最后一次核对后误建、覆盖或恢复被删除的分支。无改动时不生成多余提交。临时仓库在会话结束后清理。

## Git 工作流

- `main` 作为主分支，按可独立验证的改动提交。
- 提交前查看 `git status --short` 和 `git diff --cached --check`，确认只暂存本次相关文件。
- 涉及任务拆分、人员分配或进度统计时，验证同一项分工在任务链和人员视图中一致。验收与示例使用虚构数据。
- 远端源码仓库启用后，运行产生的人员档案、任务、导出、备份和凭据仍放在源码仓库外。

## 三端同步构建与发布

同一版使用一个源码提交、一个标签和一个 GitHub Release。构建在本机完成，手机和桌面端共享 SQLite 数据结构及 Git 分支格式。仓库只跟踪源码、签名证书的公开摘要和说明。

### 准备构建机

- Windows x64 主机安装 Node.js 24、Git、PowerShell，运行 `npm ci`。Windows 默认取本地 Electron 44.4.1 的 dist，可设置 `BOSS_ELECTRON_WIN_DIST` 指向同版本运行时。
- Linux x64 使用 WSL Ubuntu 24.04 或在 Linux 本机执行单端命令。支持 `BOSS_WSL_DISTRO` 和 `BOSS_ELECTRON_LINUX_ZIP`。运行时按 Electron 提供的校验值核对。测试使用 Python 3.12、Git、DBus、GNOME Keyring、X11 或 Xvfb。Ubuntu 24.04 缺少密钥环时，验收脚本可从系统软件源下载到临时目录使用，不修改系统安装。正常使用时请解锁 GNOME Keyring 或 KWallet。
- Android 使用 JDK 17+、SDK Platform 36 或 36.1、Build Tools 36.1.0。设置 `JAVA_HOME`、`ANDROID_SDK_ROOT`。签名材料固定在用户目录 `~/.j-personal-boss-app/android/`，可通过 `JBOSS_ANDROID_KEY_HOME` 指向原签名目录。将整套材料单独安全备份，不能提交。签名丢失时须恢复原件。应用 ID 为 `cn.goesm.jboss`，versionCode 按主版本 × 1000000 + 次版本 × 1000 + 补丁号生成。
- Android 页面只加载随包资产。`android/app.cjs` 将宿主接口交给共享服务，`android/runtime.cjs` 适配原生 SQLite、文件、密钥和网络。`android/git.cjs` 用内置 Git 客户端收发团队清单及附件，保持提交前分支核对和冲突审阅。单次请求及响应上限均为 128 MiB，支持 HTTP 和 SOCKS5 代理。APK 不包含 Node、系统 Git、签名私钥或团队库。

### 每次更新的顺序

1. 同步版本号、用户指南、[更新记录](CHANGELOG.md) 和 [发布说明](../release/README.md)。更新记录第一节用 `## X.Y.Z · 标题`，其正文将作为公开发行说明。
2. 在专用 Android 模拟器上安装 `node scripts/package-android.cjs --test` 生成的测试 APK。验证建队、触控、附件、备份导出、桌面读取后回传导入、切换团队、重启和覆盖更新。测试包启用 WebView 调试，不能用于发布。
3. 运行 `npm run package:all`。该命令执行回归测试，签名 APK，从 Windows 和 Linux 桌面成品运行隔离验收。已有同版包会核对版本与内容后复用。`npm run package:win`、`npm run package:linux`、`npm run package:android` 只用于单端排障。三端全部就绪后刷新 Windows 快捷方式与 SHA256SUMS.txt，按平台保留两版。Linux 和 Android 只清理有本地验收记录且内容未变的旧包。
4. 运行 `npm run release:verify`。核对 Windows 解压内容及 ZIP、Linux 文件和权限、Android 版本、源码摘要、正式签名与非调试标记，以及三份 SHA-256。遇到不匹配请检查本地变动，避免覆盖已有正式包。
5. 按 [维护约定](../AGENTS.md) 获得用户一次确认后，提交并将 main 推送到源码仓库，再执行 `npm run release:publish`。它先校验本地与 GitHub 提交，上传至同版本草稿，四份附件全部匹配后才转为最新正式版。失败后保留可核验的进度。不要修改团队仓库或复用成员凭据。

## 多层目录

团队 JSON 的可选 `skillFolders` 记录技能目录，目录和顶层技能通过 `directory` 引用父目录。技能卡的 `parent` 继续表示能力拆分。项目和独立任务画布均沿用 `spaces`，可选 `directory` 引用父项目；`chainOnly` 表示任务链入口，`grouped` 表示作为分组使用的项目。缺少这些字段的旧数据保留原入口和主链 ID。保存时校验父对象和循环，目录变更与卡片在同一次团队修订中写入。

任务链可以直属根目录。以 grouped 标识显式分组，早期无分组标记的独立 space 表示同名任务链。读取旧混合条目时，仅对同时含画布和目录的记录拆分，原 space ID、画布 ID 和任务引用留给原链，目录继承归档状态。兼容转换在读取副本上执行，随下一次常规保存持久化。

目录与任务链入口通过可选的 `boardLayout` 保存画布坐标与尺寸，各团队各目录的视口和展开偏好独立保存。复制在选区内重新映射实体与连线 ID；剪切保留 ID。跨链剪切要求依赖两端同时迁移，任务进度继续由 TaskGraph 汇总。

## 团队档案

档案结构按团队保存，附件使用与该团队绑定的 ID。档案写入与普通工作区保存共用团队修订号。上传、元数据更新与失去引用的文件回收须在同一事务中完成。目录引用禁止循环。照片墙与首页只引用已有内容，智能体提案同样走常规档案保存入口。

履历条目及目录的右键、拖放与键盘操作统一经过团队身份和修订号检查。目录移动保留节点 ID 及后代引用，并检查目标是否位于源目录内。`wall.aspect` 记录整面照片墙的展示比例，`items` 按顺序保存照片与图注。读取旧墙时优先使用墙级设置。如果只有逐张设置，则统一的比例自动提升为墙级比例，混用多种比例或空墙采用 `original`。渲染与档案智能体共用这套规则。

档案智能体在主进程按已选范围建立可检索上下文。根据当前问题选择片段和对话记录，模型可继续检索、分页读取或请求范围内的原件。原件访问受选材和用户开关约束。输入上下文超限时缩小请求，遇到输出截断时按服务允许的输出预算调整，并分段恢复。密集图片的裁块保持同一原件标识。生成提案前核对材料是否完整，只允许完整、已校验的方案进入确认流程。两种权限共用该流程与文稿导出。维护提案由主进程校验，确认请求须匹配团队、修订号和方案，并在同一事务中应用选中的步骤。只读模式拒绝写入操作。

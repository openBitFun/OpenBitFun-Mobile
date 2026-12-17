# 毕方小应用（MiniApp）UI/UX 与功能迁移设计

2026-12-15 · OpenBitFun Mobile / NSH Personal Agent（`wgq/miniapp-migration`）

> **实现状态（2026-12-18）**：HarmonyOS 构建已升级到 NSH 0.10.0，并在模拟器完成真实安装、模型请求、原生饮水小应用打开和本地记账验收。文中关于 NSH 0.9 与旧 WebView 小应用的描述属于迁移背景，当前原生 `native_water` / `native_ui` 路径以代码和测试为准。

本文沉淀自对 `origin/1.0.0-backup` 旧三端小应用体系的盘点、当前 `main` 分支毕方（Bifang）架构核对及第一性原理审阅收敛，作为 P0–P3 分阶段落地的权威设计基准。

---

## 1. 第一性原理的产品定义

**小应用 = 毕方根据用户需求按需生成的轻量可交互界面；默认零门槛创建即用（覆盖一次性工具与小游戏，保证 Day 1 体验），一旦用户「收藏留下」，就具备独立生命周期与持续数据沉淀，逐步演化为个人工具（形成 Day 30 留存）。**

### 三层交付物边界（用户意图驱动）

| 类型 | 用户意图与交互时长 | 呈现载体 | 渲染与隔离技术 |
| --- | --- | --- | --- |
| **GenUI 轻卡片** | 看一下、选一下、确认一下 | 对话流内闭环 | 纯 NSH 原生组件（[GenUICard](../../ai-messenger/components/GenUICard.tsx)） |
| **交付物（Artifact）** | 获得并保存、查阅一份静态/图文成果 | 独立阅读页（[Artifact](../../ai-messenger/screens/Artifact.tsx)） | NSH 原生富文本/Markdown |
| **小应用（MiniApp）** | 反复使用、持续录入数据、实时互动 | 全出血独立运行环境（`MiniAppRunner`） | NSH `<WebView>` 沙箱 + 受控宿主桥接 |

---

## 2. 信息架构与导航设计（方案 A）

保持 `对话 · 此刻 · 我的` 三 Tab 主导航不变，不破坏 Personal Agent 的轻量秩序；产品界面统一命名为 **「小应用」**（去掉应用商店意味的「馆」字）。

### 三大触达入口
1. **左抽屉（[TopicsScreen](../../ai-messenger/screens/Topics.tsx)）**：在「此刻」正下方、分隔线之上设置固定一级入口 **「小应用」**，打开 `MiniAppList` 页面。
2. **「此刻」（[NowTab](../../ai-messenger/screens/NowTab.tsx)）**：保持动态工作面纯度，**仅展示用户主动置顶（`pinnedToNow`）的小应用**；未置顶且未触发动态时不占位。
3. **「对话」（[ChatTab](../../ai-messenger/screens/ChatTab.tsx)）**：完全融入毕方主对话与专题（共享同一套模型配置、记忆上下文与会话历史），不另立孤立的「小应用 Bot」；P1 起在 `+` 附件菜单补充「做个小应用」轻引导。

### 核心页面交互
- **「小应用」页（`MiniAppList`）**：
  - 采用自适应结构：**「最近使用」**（至少打开 1 个应用后才出现） + **「我的小应用」**（2 列实景预览网格，空态折叠为轻量引导卡） + **「内置小应用」**。
  - P2 提供可选的「卡片堆叠」沉浸浏览视图切换，兼顾展示质感与 20+ 应用的高效查找。
- **全出血运行页（`MiniAppRunner`）**：
  - 继承 `Home` 的 Liquid Glass 悬浮双胶囊语言：左上返回、右上 `…` 菜单，平时隐藏标题栏将 100% 画面还给应用/游戏。
  - **「让毕方改一改」（P1 核心闭环）**：点击右上菜单首项在底部弹出轻量修改 Sheet，提交后触发增量修补并原子热更新当前界面。

---

## 3. 数据演进、隐私与生命周期约束

### 1. 隐私优先的增量修改（Schema-only Summary）
- P1 运行「让毕方改一改」时，**严禁默认将完整 `$state` JSON 发送给模型**，防止将用户记账、健康、日记等私人历史数据随一次外观调整外发。
- 默认仅向模型提供 **脱敏后的状态结构摘要**（变量名、推断类型、对象键名、数组长度）；仅当用户显式要求「分析/总结这个应用里的数据」时才按需授权读取真实值。

### 2. 轻量可靠的数据演进与安全撤销
- **只增不破契约（Additive-Only Edit Rule）**：`patch_miniapp` 规则约束模型不重命名、不删除已有 `$var` 键名与记录字段；新增字段在表达式层提供默认值兜底。
- **非破坏性实时合并（Live State Merge）**：模型生成新版期间用户仍可继续录入数据；新版校验通过注入时，以 `{ ...v2Defaults, ...currentLiveState }` 合并实时状态，不丢生成期间的新增记录。
- **保留未知键的安全撤销**：因旧字段保持兼容，撤销版本（`v2 → v1`）只需回退 `source` 并完整保留当前实时 `state_json`，确保用户在新版期间产生的数据不丢失。

### 3. 收藏解耦生命周期
- **未收藏小应用**：随所属专题存在；删除专题前明确提示将一并清理。
- **已收藏小应用**：拥有独立生命周期。删除来源专题时仅将 `conversation_id` 置空解除关联，应用源码与用户数据完整保留；后续点「让毕方改一改」可转入主对话或新专题继续记录。
- 严格区分三个独立操作：**「移出收藏」**、**「重置应用数据」**、**「彻底删除」**。

---

## 4. 三级信任隔离与校验架构

| 运行环境 | 权限原则 | 导航与 CSP 边界 |
| --- | --- | --- |
| **官方内置应用** | 仅允许产品预声明白名单能力（如 `builtin-gomoku` 仅可读写 `stats` key 与写入剪贴板） | 内层 `<iframe sandbox="allow-scripts">` + 严格 CSP（`connect-src 'none'`）+ 外层 `allowNavigation={[]}` |
| **OpenUI Lang 生成应用**（P1） | 仅能调用白名单组件与受控宿主动作，敏感写操作需用户显式点击触发 | 同源沙箱加载打包后的 `genui-runtime`，禁止任意外链 |
| **自由 HTML / 游戏沙箱**（P1） | 独立隔离，**默认零原生写入能力**（禁用本地文件、日历、消息、网络请求） | 严格 CSP + `touch-action: none` 防手势冲突 |

- **单一修复决策方**：隐藏探针校验在前端 `<WebView>` 中以 **只读 Dry-run 模式** 运行（拦截并空操作一切写状态/写日历/发消息/触觉请求）；前端只上报结构化校验结果，**由 Rust (`bifang-native`) 唯一持有自动修复配额（≤ 3 轮）、错误去重与修复上下文状态机**。
- **缩略图隐私（P1/P2）**：默认截取无真实私密数据的初始模板首屏作为封面，并提供「隐藏封面预览」开关。

---

## 5. 分平台宿主能力矩阵（诚实状态标注）

状态标记说明：`已有能力`（当前仓库已可运行） · `旧版可迁`（`1.0.0-backup` 有原生实现可参照） · `待新增开发` · `依赖 NSH 鸿蒙后端` · `不支持`

| 能力域 | 协议 / 组件 | iOS (当前主力) | Android | HarmonyOS | Web / 桌面 | 目标阶段 |
| --- | --- | --- | --- | --- | --- | --- |
| **WebView 沙箱 & 双向消息** | NSH `<WebView>` (`html`, `allowNavigation`, `postMessage`) | 已有能力 | 已有能力 | 依赖 NSH 鸿蒙后端 | 已有能力 | **P0** |
| **SQLite 持久化 & 内置 KV** | `miniapps` / `miniapp_kv` 表 | 已有能力 | 已有能力 | 依赖 NSH 鸿蒙后端 | 本地回退存储 | **P0** |
| **OpenUI Lang & Edit Mode** | `genui-runtime` + `HtmlSandboxFrame` | 旧版可迁 | 旧版可迁 | 旧版可迁 | 旧版可迁 | **P1** |
| **应用内回聊** | `@ToAssistant` / `continue_conversation` | 待新增开发 | 待新增开发 | 待新增开发 | 待新增开发 | **P1** |
| **触觉反馈** | `device.haptic` | 已有能力（NSH） | 已有能力（NSH） | 依赖 NSH 鸿蒙后端 | 不支持（静默忽略） | **P1** |
| **系统日历（读 / 创建）** | `ListCalendarEvents` / `CreateCalendarEvent` | 已有能力（[calendar.rs](../../ai-messenger/ext/bifang-native/src/ios/calendar.rs)） | 待新增开发 | 旧版可迁 | 不支持（降级本地/ICS） | **P3** |
| **系统日历（修改 / 删除）** | `UpdateCalendarEvent` / `DeleteCalendarEvent` | 待新增开发 | 待新增开发 | 旧版可迁 | 不支持 | **P3** |
| **搜图代理** | `image.search`（`SearchImage` / `Shelf`） | 待新增开发 | 待新增开发 | 旧版可迁 | 待新增开发 | **P3** |
| **桌面快捷方式** | 主屏图标 / 拖拽放置区 | 待新增开发（URL + 快捷指令） | 旧版可迁（ShortcutManager） | 旧版可迁（AppGalleryKit） | 不支持 | **P3** |
| **横竖屏锁定** | `orientation` | 待新增开发 | 待新增开发 | 旧版可迁 | 不支持 | **P3** |
| **摄像头体感手势** | `GestureTrigger` | 待新增开发（Vision） | 待新增开发（MLKit） | 旧版可迁（CoreVisionKit） | 降级触控按钮 | **P3（分平台）** |
| **附近设备跨端传图** | `CrossDeviceImage` | 待新增开发（Multipeer） | 待新增开发（NSD） | 旧版可迁（分布式协同） | 降级本地相册 | **P3（分平台）** |
| **系统桌面小组件** | 实时桌面卡片 | 待新增开发（WidgetKit） | 待新增开发（AppWidget） | 旧版可迁（FormAbility） | 不支持 | **P3（分平台）** |

---

## 6. P0–P3 实施路线图

| 阶段 | 核心目标 | 关键交付与验收标准 |
| --- | --- | --- |
| **P0 · 运行与安全底座** | 跑通 NSH `<WebView>` 沙箱、主题同步与持久化 | • `MiniAppWebHost`（三层信任隔离、strict CSP、`allowNavigation=[]`）<br>• Rust SQLite `miniapps` / `miniapp_kv` 表与 `MiniApp` 模块<br>• 恢复 `builtin-gomoku`（五子棋）跑通端到端冒烟：Canvas 落子、浅/深色主题跟随、战绩跨重启持久化、重置数据生效<br>• 全出血 `MiniAppRunner`、极简 `MiniAppList`、抽屉「小应用」入口及「此刻」置顶条 |
| **P1 · 核心闭环验证** | 验证「说出需求 → 制作 → 使用 → 保存 → 原地修改」 | • 迁入并打包 `genui-runtime`（OpenUI Lang + `HtmlSandboxFrame` + `mergeStatements`）<br>• `bifang-native` 接入 `create_miniapp` / `patch_miniapp` + 脱敏 Schema 摘要<br>• Rust 主导的 Dry-run 隐藏探针与 ≤3 轮自动修复<br>• 对话内 `MiniAppMessageCard` + 运行页「让毕方改一改」Sheet（Live Merge + 安全撤销）+ 收藏解耦专题删除 |
| **P2 · 管理体验与内置补齐** | 完善高频查找、封面隐私与内置矩阵 | • 完整「小应用」页（最近使用 + 2 列实景网格 + 可选卡片堆叠）+ 隐私封面开关<br>• 迁入 `regex-playground`（正则演练场）与 `divination`（每日一签）<br>• 复用抽离后的 `openMessage` 支持点击精准跳回来源对话消息 |
| **P3 · 分平台原生能力与主动融合** | 按平台释放设备能力与个人助理协同 | • 动态 `HostCapabilityManifest` 注入与跨端降级<br>• iOS 日历改删、搜图代理、快捷指令；Android/鸿蒙原生扩展与拖拽固定<br>• 探索经用户显式授权的本地表达式摘要接入「此刻」 |

## 鸿蒙模拟器复验记录（2026-12-16）

- 本分支的 `nsh-platform-harmonyos 0.9.0` 配合 [NSH v0.9.0 正式版](https://github.com/longbridge/nsh/releases/tag/v0.9.0) 的 macOS arm64 CLI（`nsh --version` 输出 `0.9.0 (24aaed6)`）可冷启动。构建前检查 CLI 的提交号。本机同版本号的 `9c98022` 会生成依赖 `nsh:rt` 的 `clone` 和 `template` 的 bundle，当前鸿蒙运行时缺少 `clone`，会在页面挂载前白屏。
- 在仓库根目录执行 `pnpm run build:genui-runtime`，再在 `src/apps/mobile/ai-messenger` 以匹配的 CLI 运行 `nsh check .`、`nsh build` 和 `nsh package --target harmonyos --no-hap`。覆盖安装历史测试包时，在生成的 DevEco 工程中确认包名与原签名配置一致，并递增 versionCode。此次使用 `com.bitfun.app`、`2.0.12` 和 versionCode 31。签名配置仅保存在本机。
- 主题回归用例覆盖旧页面将 `light` 或 `dark` 当作第三个参数传给 `Page` 的情况。两者在渲染时使用默认蓝色，显示模式由宿主决定。已声明的色彩主题保持原值，其他未知字符串仍应被校验器报告。兼容处理不改写持久化源码和状态。
- 隐藏校验超时、报告无效或缺失合并结果时，保留上一版可用源码及用户数据。检查同一候选版本的迟到回调不能覆盖已结束的校验。

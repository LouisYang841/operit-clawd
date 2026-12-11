# Operit 插件市场上架材料（v1.0.13）

> 发布方式：**引用 GitHub Release 资产**（不走「上传当前本地包」的 OperitForge 托管）。

## 硬性前提（市场侧会校验）

| 校验点 | 要求 | 当前状态 |
|---|---|---|
| Release 作者 | 必须等于市场登录账号的 GitHub ID（`release.author.id == session github_id`，见 Operit `docs/TODO/market_release_author_verification/1_RemoveReleaseProof.md`） | ✅ `v1.0.13` 由个人账号 LouisYang841 创建，CI 仅上传资产（工作流已禁止代建 Release） |
| 资产与本地文件一致 | 市场会比对所选 Release 资产 | ✅ 直接使用 CI 产物，未二次压缩 |
| 仓库可公开访问 | `repositoryUrl` 必填 | ✅ https://github.com/LouisYang841/operit-clawd |
| 协议 | 代码许可需注明 | AGPL-3.0（鲸娘美术素材独立授权，见 `licenses/default-pet/`） |

## 市场表单字段

- **名称**：`ClawdPet · 鲸娘版`
- **一句话简介**（description）：
  > 基于 ClawdPet 修复加固的衍生版：修掉桌宠整只空白与批量静默失败、补齐可诊断的状态字段，新增 DSH Go / Codex 宠物包与内置鲸娘，跟随 Agent 思考 / 工具调用 / 完成状态播放动画。
- **分类**（category）：`桌宠` / `Agent 联动` / `自定义皮肤`（以市场实际分类项为准）
- **版本**：`1.0.13`
- **仓库地址**：`https://github.com/LouisYang841/operit-clawd`
- **支持版本**：Operit ≥ 1.12.2 · Android ≥ 8.0（需悬浮窗权限）
- **作者**：LouisYang841（fork 维护者）· 原作 Mishio & Claude · 上游 watersalt0305
- **是否允许公开更新**：按需（`allowPublicUpdates`）

## 详情页正文（可直接粘贴）

```text
基于 @watersalt0305 的 ClawdPet 二次开发的像素桌宠插件。不只是换皮：上游 v1.0.0 里若干会导致「装了但完全不能用」的问题已经修掉，并补上了宠物包与台词扩展。

【相对上游 ClawdPet v1.0.0 的修复】
- 桌宠整只空白：上游用「能否列出素材目录」判定素材是否存在，沙盒文件工具不可用时 list 抛错被吞，序列帧集合为空，画布永远不显示——悬浮窗在屏上却空着，clawd_status 还报一切正常。现改为素材内联 + 目录列举失败兜底，无 Shizuku 也能正常显示。
- 批量静默失败：写失败/读失败此前全部被吞（设置、素材清单、版本标记都不落盘，每次启动重复释放，用户改动被默认值覆盖）。现在写入失败按路径记录并暴露，读失败不再回写覆盖用户配置。
- 发消息报 Service not connected：Operit 聊天服务未连上时直接失败。现在会先拉起服务再重试一次，仍失败则给出可操作提示。
- Agent 状态跟随：原生 ChatRuntimeHook 不可用时退回工具生命周期事件，并修正了工具竞态导致完成信号丢失、动画调度抖动、WebView 状态不同步等问题。
- 状态诊断：clawd_status 新增素材可用性、设置读写、聊天服务、可用 API 等字段；插件初始化失败时也能读到状态，不再要求「宠物先起来」。

【新增能力】
- 通用宠物包：支持 DSH Go（pack.json）与 Codex V1/V2（pet.json）格式，导入后自动接管；内置 DSH Go 原版鲸娘（22 组像素动画），并保留原版 Clawd 小螃蟹。
- 台词可配置：宠物包可自带轻戳/连戳台词、新建对话标题、自称与标记 emoji，缺失或非法时安全回落到默认值；输入框标题会跟随当前宠物名。
- 数据持久化：设置与养成数据改存应用私有存储，日常使用无需 Shizuku。

【系统要求】
Operit 1.12.2 及以上（依赖 ToolPkg API 1.0.1 的运行态 Hook），Android 8.0 及以上，需悬浮窗权限。低于 1.12.2 会退回兼容层，出现乱闪 / 静息乱动 / 结束不庆祝 / 工具空返回等退化表现，升级 Operit 即可解决。

【授权】
非官方衍生作品，与原作者无隶属关系。代码采用 AGPL-3.0；鲸娘美术素材为 DSH Go 原作者作品，遵循其独立授权与署名要求，许可与来源说明随包分发。

【致谢】
ClawdPet（@watersalt0305 / Mishio & Claude）、DSH-TUI、DSH Go 及鲸娘形象的创作者。

源码与问题反馈：https://github.com/LouisYang841/operit-clawd
```

## 上架前待办

1. **Release 署名**：✅ 已完成。`v1.0.13` 由个人账号 **LouisYang841** 创建（CI 仅上传资产），已转为公开 Release。
2. **素材授权**：✅ 已获得（维护者确认），无需再向素材作者发请求。包内继续保留 `licenses/default-pet/`（`LICENSE.txt` / `NOTICE.md` / `attribution.json` / `pack.json`）以满足署名与许可展示要求。
3. **`toolpkg_id`**：**决定保留 `clawd_pet`**（本 fork 与原版同 ID）。
   - 保留的好处：用户升级零迁移 —— 配置目录 `/sdcard/Download/Operit/plugins/clawd_pet`、私有存储、养成数据全部沿用。
   - 风险：与原版在市场上撞 ID。
   - 结论：先按「衍生作品」提交；仅当市场内部以 `toolpkgId` 去重并拒绝时，再单独做一次带迁移的 ID 变更。
4. **衍生关系**：若原版 ClawdPet 已在市场上架，优先使用市场的二次创作/衍生发布机制，并在详情页保留原仓库与作者署名（上面正文已含）。
5. **manifest 署名**：✅ 已加 `LouisYang841 (fork maintainer)`，`display_name` 已区分（`ClawdPet · 鲸娘版`）。

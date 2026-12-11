# Operit 插件市场上架材料（v1.0.13）

> 发布方式：**引用 GitHub Release 资产**（不走「上传当前本地包」的 OperitForge 托管）。

## 硬性前提（市场侧会校验）

| 校验点 | 要求 | 当前状态 |
|---|---|---|
| Release 作者 | 必须等于市场登录账号的 GitHub ID（`release.author.id == session github_id`，见 Operit `docs/TODO/market_release_author_verification/1_RemoveReleaseProof.md`） | 需**本人账号**创建 Release，CI 只上传资产（v1.0.13 起工作流已强制此流程，不再代建 Release） |
| 资产与本地文件一致 | 市场会比对所选 Release 资产 | 用 CI 产物直接上传，勿二次压缩 |
| 仓库可公开访问 | `repositoryUrl` 必填 | https://github.com/LouisYang841/operit-clawd |
| 协议 | 代码许可需注明 | AGPL-3.0（美术素材独立授权） |

## 市场表单字段

- **名称**：`ClawdPet · 鲸娘版`
- **一句话简介**（description）：`基于 ClawdPet 二次开发的像素悬浮桌宠，默认内置 DSH Go 鲸娘，跟随 Agent 的思考、工具调用、任务完成等状态播放动画。`
- **分类**（category）：`桌宠` / `Agent 联动` / `自定义皮肤`（以市场实际分类项为准）
- **版本**：`1.0.13`
- **仓库地址**：`https://github.com/LouisYang841/operit-clawd`
- **支持版本**：Operit ≥ 1.12.2 · Android ≥ 8.0
- **作者**：LouisYang841（fork 维护者）· 原作 Mishio & Claude · 上游 watersalt0305
- **是否允许公开更新**：按需（`allowPublicUpdates`）

## 详情页正文（可直接粘贴）

```text
基于 @watersalt0305 的 ClawdPet 二次开发的像素桌宠插件。

主要功能：
- 内置 DSH Go 原版鲸娘，22 组像素动画。
- 跟随 Agent 思考、工具调用、任务完成等运行状态。
- 双击桌宠即可聊天，支持分段气泡回复。
- 支持 DSH 和 Codex 格式自定义宠物包。
- 保留原版 Clawd 小螃蟹。
- 默认素材内联，配置与养成数据使用应用私有存储，日常使用无需 Shizuku。
- 支持桌宠互动、亲密度和动作图鉴。

系统要求：Operit 1.12.2 及以上，Android 8.0 及以上，需悬浮窗权限。外部素材导入等功能需要相应文件访问权限。

非官方衍生作品。代码采用 AGPL-3.0 协议，鲸娘美术素材遵循独立授权及署名要求。

感谢 ClawdPet、DSH-TUI、DSH Go 及鲸娘形象的创作者。

源码：https://github.com/LouisYang841/operit-clawd
```

## 上架前待办

1. **Release 署名**：用个人账号建 `v1.0.13` Release（draft 亦可），再 `gh workflow run build-toolpkg.yml -f release_tag=v1.0.13` 让 CI 上传资产。
2. **素材授权**：鲸娘素材为 DSH Go 原作者的 CC BY-NC-SA 4.0，正式上架前最好取得针对本项目的明确授权（草稿见 `docs/dsh-permission-request.md`）。包内已带 `licenses/default-pet/`（`LICENSE.txt` / `NOTICE.md` / `attribution.json` / `pack.json`）。
3. **`toolpkg_id` 冲突**：本 fork 与原版同为 `clawd_pet`。
   - 保留：用户升级无感（配置目录 `/sdcard/Download/Operit/plugins/clawd_pet`、私有存储、养成数据全部沿用）；风险是与原版在市场上撞 ID。
   - 更换：需同时改 `manifest.toolpkg_id`、`CFG_DIR`、私有存储 key、市场 origin 记录，且老用户数据需要迁移，属于破坏性变更。
   - 建议：先按「衍生作品」提交，若市场判定 ID 冲突，再单独做一次带迁移的 ID 变更。
4. **衍生关系**：若原版 ClawdPet 已在市场上架，优先使用市场的二次创作/衍生发布机制，并在详情页保留原仓库与作者署名。
5. **manifest 署名**：已加 `LouisYang841 (fork maintainer)`，`display_name` 已区分（`ClawdPet · 鲸娘版`）。

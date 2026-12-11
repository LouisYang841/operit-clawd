# 素材授权沟通草稿（鲸娘 / DSH Go）

> **状态：不需要发送。** 授权已在项目侧获得（维护者确认），本文仅作为沟通记录保留；如后续需要正式书面依据，可直接用下面这份正文。

用途：向 DSH Go / dsh-attention 的素材作者确认「在 ClawdPet · 鲸娘版」这个 fork 中继续内置鲸娘素材并分发，作为上架 Operit 插件市场的明确授权依据。

- 上游素材仓库：https://github.com/AnLifeX/dsh-attention（`assets/pet/`，固定 commit `79af6b3036af95dc3499217a046c4503f7e3d505`）
- 现用许可：CC BY-NC-SA 4.0（见 `licenses/default-pet/LICENSE.txt`、`NOTICE.md`）
- 我方发布物：https://github.com/LouisYang841/operit-clawd/releases （`clawd_pet.toolpkg`，AGPL-3.0 代码 + 原样内联的鲸娘图集）

---

## 标题

请求确认：在 Operit 桌宠插件（非商业、免费分发）中内置 DSH Go 鲸娘素材

## 正文

你好，

我在做一个 Android 上的像素桌宠插件 **ClawdPet · 鲸娘版**（Operit ToolPkg 插件，代码 AGPL-3.0，免费分发，无任何商业化）：

- 仓库：https://github.com/LouisYang841/operit-clawd
- 发布：https://github.com/LouisYang841/operit-clawd/releases
- 基于 @watersalt0305 的 ClawdPet 二次开发

**当前做法**：从 `AnLifeX/dsh-attention`（固定 commit `79af6b3`）的 `assets/pet/` 取用 `pet.json` 与鲸娘图集，**原始字节不做任何修改**，以内联 base64 方式打进插件包；只重新映射了动画时序与状态绑定（不修改素材本身）。包内保留 `LICENSE.txt`、`NOTICE.md`、`attribution.json`，详情页标注原作者与来源，并声明「非官方衍生作品、与原作者无隶属关系」。

**想确认两点**：

1. 是否允许在该插件中继续内置并随 Release 免费分发这套鲸娘素材？
2. 署名格式是否满足你的要求？当前写法（请指正）：

   ```
   上善无形; ZipZipPipe; QYQCAMIAO; knight-dotcom9
   许可：CC BY-NC-SA 4.0
   来源：https://github.com/AnLifeX/dsh-attention/tree/79af6b3036af95dc3499217a046c4503f7e3d505/assets/pet
   ```

如果许可或署名方式不合适，我可以在下一个版本替换为自有素材或移除内置素材，只保留「自备宠物包」能力。

另外想同步一句使用场景：这个插件只是把鲸娘用作桌宠外观，跟随 Agent 的思考 / 工具调用 / 完成状态播放动画，不会修改、再训练或以你的名义发布。

感谢你的工作，这个形象很好用。

---

## 发送渠道（按优先级）

1. 在 `AnLifeX/dsh-attention` 开新 issue（模板：`Request: permission to bundle whale sprite pack in an Operit desktop-pet plugin`）
2. 若作者更习惯在 DSH / DSH Go 的讨论区沟通，则贴同一份内容并回链 issue
3. 拿到回复后，把结论（截图/链接）记到 `docs/market-listing.md` 的「素材授权」一项，并把回复原文链接加进 `licenses/default-pet/NOTICE.md` 的末尾

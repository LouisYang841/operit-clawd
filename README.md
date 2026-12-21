# 🦀 ClawdPet · operit-clawd

[Operit](https://github.com/AAswordman/Operit) 的像素桌宠插件：默认使用小螃蟹 Clawd，也可切换到内置鲸鱼娘（溟月），并支持导入自定义宠物包。它会贴着屏幕边缘探头，你双击它就能聊天；AI 干活的时候，它会跟着思考、敲键盘、调工具。

![showcase](docs/clawd_showcase.gif)

> **非官方粉丝作品。** Clawd 是 Anthropic 旗下 Claude Code 的吉祥物，形象归 Anthropic 所有。本项目和 Anthropic 没有任何关系。

## 功能

- **悬浮桌宠**：拖动、甩飞、贴边探头、斜靠在墙上。闲着的时候会自己东张西望、看书、散步、打盹。
- **双击聊天**：新用户默认跟随 Operit 最近更新的对话，发送前重新确认。升级时，旧版已绑定对话且没有跟随选项的用户会保留固定绑定，已有的跟随开关设置不变。在「设置 → 绑定对话」手动选择或新建后会固定绑定，可重新开启「跟随最新活跃对话」。没有可用对话时，桌宠会提示绑定，不会自动新建或发送。回复按句子拆成气泡，一条条冒出来。
- **跟随 AI 状态**：思考时托腮；调用工具时，按工具类型换成敲终端、搜索、冲浪、打字等动作；完成时开心，出错时难过。
- **戳戳反馈**：戳一下会疑惑，连戳会生气，长按会害羞。随机冒出的台词会按内容配上对应的情绪动作。
- **`<clawd>` 标签**：AI 在回复里写 `<clawd anim="wave">嗨～</clawd>`，桌面上的 Clawd 就会挥手说这句话。聊天里也会显示一张卡片，点一下可以重播。一条回复最多 3 个标签，会按顺序播放。
- **兼容 moodlet**：`<silent mood="...">` 情绪卡片会自动对应到 Clawd 的动作。
- **小档案和图鉴**：侧边栏可以查看等级和陪伴天数。聊天、被戳、熬夜等会解锁 12 个发呆小动作。

更多动作：

![more](docs/clawd_rest_showcase.gif)

## 系统要求

| 项 | 要求 |
|---|---|
| Operit | **≥ 1.12.2**（需要 ToolPkg API 1.0.1 的运行态 Hook `registerChatRuntimeHook`） |
| Android | 8.0+（minSdk 26），并授予悬浮窗权限 |
| 文件访问 | 默认内置桌宠、配置与养成数据使用内联素材和应用私有存储，无需 Shizuku；外部宠物导入、档案文件导出等仍需文件访问权限 |

低于 1.12.2 时，插件会自动退回 `registerToolLifecycleHook` 兼容层，而该层拿不到 `chatId` / 回合归属 / 完成信号，表现为：**桌面乱闪、静息时乱动、回复结束不庆祝、工具返回空**。这不是插件本身的问题，升级 Operit 即可（背景见 [AAswordman/Operit#1542](https://github.com/AAswordman/Operit/issues/1542)）。

## 安装

1. 下载 [Release](../../releases) 里的 `clawd_pet.toolpkg`，在 Operit 里导入（固定链接：[releases/latest/download/clawd_pet.toolpkg](../../releases/latest/download/clawd_pet.toolpkg)）。
2. 授予悬浮窗权限。
3. 默认素材内联；原版素材仍可尝试释放到 `/sdcard/Download/Operit/plugins/clawd_pet/sprites/`。从 v1.0.12 起，`settings.json` 与 `stats.json` 存在 Operit 应用私有目录 `files/clawd_pet/`，不需要 Shizuku。首次读取各文件时优先使用私有数据，否则尝试从原外部目录或 `com.clawd.desk` 旧目录迁移有效 JSON。旧文件保留不动；若当时无法读取旧数据，会使用私有存储中的新数据，不会在之后自动覆盖已写入的私有数据。建议有旧数据要迁移的用户首次升级前先确保旧目录可读。

> 这是 Operit 插件，不是独立 App，需要先装 [Operit](https://github.com/AAswordman/Operit)。

## Agent 工作状态联动与排障

在设置 → 动作与状态中开启「同步对话状态」。如果希望桌宠跟随普通 Operit 对话，开启「同步所有对话」。

- 优先使用 Operit 的 ChatRuntimeHook；原生钩子注册失败时尝试 ToolLifecycleHook，并利用消息落库事件补充思考/完成动作。
- 兼容模式不是完整的原生 Agent 状态机：消息落库用于近似判断一轮完成；工具事件可能没有 chatId，此时仅在「同步所有对话」模式下使用，不猜测其所属对话。
- 如果桌宠不跟随，调用 `clawd_status`，检查 `runtimeHookStatus`、`toolLifecycleHookStatus`、`runtimeHookAvailable`、`watch.nativeEvents`、`watch.toolEvents`、`watch.fallbackEvents` 和 `watch.last`。这些字段用于区别 API 缺失、注册失败、无事件与监听范围问题。
- 兼容监听不会解析 AI 回复正文中的工具标签来推测真实工具调用。v1.0.4 已有真机日志确认工具生命周期事件到达（原生事件为 0，兼容及工具事件增长）。
- v1.0.5：兼容模式使用正在执行的工具数计算忙碌阈值，遵循最短动作停留时间；观察到用户回合时在工具间隙保持思考，没有观察到回合时短暂保留上一个动作后回待机，不凭超时庆祝。完成消息加 3 秒静默窗口仍为近似判定。短工具可能被合并以避免闪动。
- `watch.transitions` 记录最近工作动作切换，`watch.activeTools` 记录当前并发工具数；`hookRegistrationLocal` 保留本实例注册记录，`observed` 表示实际收到事件。v1.0.5 尚需真机复测。

- v1.0.6：工作态优先于一次性动画，重复推送不会重启动画。原生宿主保存目标状态，每 1.5 秒幂等同步页面并记录异步回执。`clawd_status.pageWorkSync` 提供 `desired`、`page.work`、`page.cur`、`page.expected`、`page.renderStatus`、`pageAt`，用于区分调度、桥接及素材绘制问题。兼容旧 DEX 时无页面回执，建议彻底重启 Operit 后再诊断。

- v1.0.7：DSH Go 动画直接读取 `states`、`tiers`、`timings`、`idlePool` 和完成奖励；兼容模式独立使用 thinking/working/attention，不按工具名或调用数猜测复杂动作。缺少 chatId 的工具仅在全部对话模式且已观察到用户回合时跟随，仍可能混入后台工具。保存完成候选，即使有活动工具；等待结束并进行 1.5 秒防重入确认。有归属的新工具可取消候选，无归属工具只延后确认，不删除已收到的完成信号。没有完成消息时不会凭静默庆祝。结果已返回但缺少 finished 的记录 2 秒后回收；长时间无结果的异常工具 10 分钟后静默回收，无活动工具且无完成的回合 5 分钟后静默回收。兼容完成仍不能保证是真正的 Agent 回合结束。
- `watch.recentEvents` 记录最近 100 条精简事件及忽略原因（不记录正文、参数或结果内容）；`watch.noTurnTools`、`watch.inferredTools`、`watch.resultReaped`、`watch.staleTools`、`watch.unmatchedEnds` 帮助检查误触发与泄漏；`pageWorkSync.page.animation` 显示素材实际动画名。DSH 原始映射参考 [dsh-Go](https://github.com/ccch1mneyyy/dsh-Go/blob/main/app/assets/pets/whale-girl/pack.json) 与 [pet_mood.dart](https://github.com/ccch1mneyyy/dsh-Go/blob/main/app/lib/pets/pet_mood.dart)。真机效果需复测。

- **v1.0.8 IPC 排障修复**：Clawd 工具调用显式定位 main runtime，统一通过 Promise 返回结构化结果；空响应及超时不再静默。`clawd_ping` 独立验证 IPC，不等待桌宠初始化；`clawd_status.init` 暴露初始化阶段及错误，状态查询无需先完成素材和原生宿主加载。普通控制命令在初始化未完成时返回明确错误。保留 v1.0.7 工具跟随和 DSH 状态映射。工具生命周期钩子仍可能参与宿主同步拦截，若 Operit 日志出现拦截异常，应禁用插件并重启排查。尚未真机验证。

## 更换宠物包

### 已安装插件的用户（无需 Fork）

1. 准备 DSH Go schema 1（`pack.json` + PNG）或 Codex V1/V2（`pet.json` + PNG/WebP 图集）宠物包 ZIP。清单和图片须在 ZIP 根目录，或同一个一级子目录中。
2. 将 ZIP 命名为 `pet-import.zip`，放入 `/sdcard/Download/Operit/plugins/clawd_pet/`，在「设置 → 宠物包」点击「加载 ZIP」。也可重启插件自动导入新包。导入成功后会自动选择新宠物。
3. 在「设置 → 宠物包」点选小螃蟹、溟月或已导入的宠物即可切换，选择会自动保存。桌宠隐藏时，下次显示生效。升级时保留已选的自定义包。

也可以继续使用文件切换。在同一目录建立 `pet-select.txt`，写入已导入包的 SHA-256 ID（见 `petpacks/` 子目录名）、`whale`（溟月）或 `clawd`（默认小螃蟹，也可写 `default`），重启插件。成功处理后请求文件会被删除。外部包和文件指令需要文件访问权限；内置宠物不需要 Shizuku 提供素材文件访问。

### Fork 开发者：替换随 ToolPkg 发布的第二只内置宠物（替换溟月）

不必改主控 JS，也不必把鲸娘图集上传到自己的仓库。构建脚本优先读取仓库根目录的 `default-pet/`；不存在该目录时，构建脚本只从固定提交的 DSH Go 仓库下载鲸娘清单、22 张 PNG 图集及原始素材声明，并校验锁定的 Git blob 哈希。

1. Fork 本仓库，使用默认的 `main` 分支即可（也可使用 `feat/universal-petpacks` 开发分支）。
2. 在仓库根目录新建 `default-pet/`，解压自己的素材包至该目录。例如 Codex：

```text
default-pet/
├── pet.json
├── spritesheet.png
├── attribution.json
├── LICENSE.txt
└── NOTICE.md
```

DSH Go 则使用 `pack.json` 和清单中 `animations.*.sheet` 引用的所有 PNG。不要再套一层目录。Codex 也可使用 WebP；文件名应与清单中的 `spritesheetPath` 一致。

| 格式 | 清单及素材要求 |
|---|---|
| DSH Go | `pack.json` schema 1，保留原 canvas、contentBox、animations、states.idle 等字段，引用同目录 PNG；允许 69×66 等非正方形帧 |
| Codex V1 | `pet.json`，标准 8 列 × 9 行、192×208 每帧；自定义 grid 需要对应 frame 和 animations |
| Codex V2 | `pet.json`，spriteVersionNumber=2，标准 8 列 × 11 行、192×208 每帧（1536×2288 图集）；不支持自定义 grid |
| ClawdPet 原生 | 如要改原版默认皮肤，替换 `clawd_pet/sprites/` 中的横排 PNG 和 `sprites.json`，保持原动作名及统一帧大小；非 32×32 时在 `sprites.json` 中增加 `_canvas` 的 width、height，运行 `python3 tools/inline-sprites.py` 同步内联素材 |

#### 发言设定（可选）

宠物包可以自带台词，不必改插件代码。在清单（`pet.json` / `pack.json`）里加一个顶层 `speech` 对象：

```json
{
  "id": "dsh-whale-girl",
  "displayName": "Whale Girl",
  "speech": {
    "poke": ["呀！", "戳我干嘛"],
    "rapid": ["别戳了别戳了！"],
    "chatTitle": "🫧 Whale Girl",
    "self": "小鲸鱼",
    "emoji": "🫧"
  }
}
```

| 字段 | 作用 | 上限 |
|---|---|---|
| `poke` | 轻戳时的台词（随机抽一条，按台词情绪换动作） | 20 条 × 80 字 |
| `rapid` | 连戳时的台词 | 20 条 × 80 字 |
| `chatTitle` | 手动新建对话的默认标题 | 40 字 |
| `self` | 自我介绍用（写进给 AI 的 `<clawd>` 标签说明） | 20 字 |
| `emoji` | 对话里标签卡片、输入菜单的前缀 emoji | 4 字符 |

取值优先级：**用户在设置里改过 > 宠物包 `speech` > 插件默认值**（默认台词与 `😋` 前缀）。字段缺失、类型不对或超限时忽略该字段，并在 `clawd_status.petPack.meta.warnings` 记一条，不会导致导入失败。第二只内置宠物的台词在仓库根的 `default-pet-speech.json`（`default-pet/speech.json` 优先）。

3. 创建 `attribution.json`，填写真实作者、许可和来源（以下仅为占位示例）：

```json
{
  "author": "素材作者",
  "license": "素材的实际许可证",
  "source": "素材原始发布地址"
}
```

将素材的原始许可文件及完整署名/修改说明分别放入 `LICENSE.txt`、`NOTICE.md`。确认有权重新分发；代码 AGPL-3.0 不会自动改变美术素材的许可。构建会将这些说明一起打进安装包。
4. 提交 `default-pet/` 并推送到自己的 Fork。进入 **Actions → Build ToolPkg**（Fork 如提示禁用工作流，请先启用），打开对应构建记录，在 Artifacts 下载 `clawd_pet-toolpkg`，解压得到 `clawd_pet.toolpkg`，在 Operit 导入。构建成功前不会有可下载成品。

如果要引用第三方 Git 仓库而非重复提交素材，可使用 Git 子模块并固定到确切 commit，例如将只含宠物包文件的仓库作为 `default-pet/` 子模块。确保该仓库可被 Actions 读取，并且包含以上清单、图片及三个署名/许可文件。不要在构建中运行素材仓库提供的脚本。

本地构建（JDK 17、Android SDK platform 35 / build-tools 35.0.0、Python 3）：

```bash
python3 -m pip install Pillow==11.3.0
bash tools/build-toolpkg.sh
```

产物位于 `dist/clawd_pet.toolpkg`。溟月素材构建时需要访问 GitHub Raw；素材会被内联，用户安装后无需联网下载；某些格式的非标准扩展行为由 ClawdPet 的状态调度替代。若要恢复默认鲸娘，删除自定义 `default-pet/` 后重新构建即可。更多信息见 [素材来源和构建](docs/whale-assets.md)。

## 可用动作（`anim`）

`happy love shy dizzy annoyed error notify look reading yawn doze bubble coffee headphones sleep think typing juggling ultrathink building debugger wizard outlaw surf toast jelly talk spin walk wave`

## 目录

| 路径 | 内容 |
|---|---|
| `clawd_pet/` | ToolPkg 本体（`main.js` 主控、`assets/` 页面、`ui/` 设置、档案、标签卡片） |
| `clawd_pet/sprites/` | 32×32 横排 PNG 序列帧和 `sprites.json`（fps、hold、loop） |
| `clawd_pet/native-src/` | 悬浮窗宿主 `ClawdHost.java`，`build.sh` 用来编译成 dex |
| `tools/sprite-gen/` | 像素素材生成脚本（Python + Pillow）。所有像素是逐个点画出来的，改脚本开头的颜色常量重新跑一遍，就能换配色 |

`sprite-gen` 会生成完整的素材集，里面包括没有用上的草稿。插件实际用到的素材见 `sprites/sprites.json`。

## 编译原生宿主

```bash
cd clawd_pet/native-src && ./build.sh   # 需要 openjdk-17、android.jar(API 26)、r8.jar
```

## 协议

[AGPL-3.0](LICENSE)。代码与原版 Clawd 像素素材使用此协议；内置 DSH Go 鲸娘素材独立于代码许可，保留上游版权声明与原有授权要求；依据 [作者公开回复](https://github.com/ccch1mneyyy/dsh-Go/issues/886#issuecomment-6825923704) 仅用于非商业开源项目，并标注作者及仓库链接（该回复原针对另一项目，未取得本项目的单独授权）。自定义宠物素材遵守其各自的许可。详见 [素材来源和构建](docs/whale-assets.md)。

作者：[@watersalt0305](https://github.com/watersalt0305)（Mishio）& Claude

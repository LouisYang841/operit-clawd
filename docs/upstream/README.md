# 可回馈上游的补丁

这些是**针对上游 [watersalt0305/operit-clawd](https://github.com/watersalt0305/operit-clawd) v1.0.0 手工重写**的最小补丁（不是从本 fork cherry-pick 的——本 fork 的 `main.js` 已因宠物包改造而分叉，直接 cherry-pick 会冲突）。

| 补丁 | 内容 | 上游状态 |
|---|---|---|
| `agent-status-fallback.patch` | 宿主没有 `registerChatRuntimeHook`（Operit < 1.12.2）时，用观察型工具生命周期 Hook 合成伪事件喂给上游已有的 `onChatRuntime()`；`tool_call_intercept` 永远返回 `allow` | 待确认（[issue #3](https://github.com/watersalt0305/operit-clawd/issues/3)） |

已单独提 PR 的（不需要补丁文件）：

- [#1](https://github.com/watersalt0305/operit-clawd/pull/1) 桌宠整只空白（序列帧内联兜底）+ 写/读失败不再静默
- [#2](https://github.com/watersalt0305/operit-clawd/pull/2) 发消息 `Service not connected` → 先 `start_chat_service` 再重试

## 用法

```bash
git clone https://github.com/watersalt0305/operit-clawd && cd operit-clawd
git checkout -b fix/agent-status-fallback
git apply /path/to/agent-status-fallback.patch
git diff --stat   # clawd_pet/main.js | 77 +++++++++-   （+73/−3）
```

补丁只动 `clawd_pet/main.js`，不涉及原生 dex、素材和构建流程。

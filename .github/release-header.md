## 系统要求

- **Operit ≥ 1.12.2**（依赖 ToolPkg API 1.0.1 的运行态 Hook `registerChatRuntimeHook`）
- Android 8.0+，需授予悬浮窗权限
- 默认桌宠、配置及养成数据使用内联素材与应用私有存储，无需 Shizuku；外部宠物包导入、档案文件导出仍需相应文件访问权限

低于 Operit 1.12.2 会退回 `registerToolLifecycleHook` 兼容层，拿不到 `chatId` / 回合归属 / 完成信号，表现为**桌面乱闪、静息时乱动、回复结束不庆祝、工具返回空**——升级 Operit 即可解决，不是插件问题（背景见 [AAswordman/Operit#1542](https://github.com/AAswordman/Operit/issues/1542)）。

## 安装

下载 `clawd_pet.toolpkg` 并在 Operit 里导入，然后授予悬浮窗权限。固定链接：`releases/latest/download/clawd_pet.toolpkg`

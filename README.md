# Codex Luma

面向 macOS 的 Codex 桌面阅读增强工具，由 [@asf5662004](https://github.com/asf5662004) 独立维护。提供深浅主题、排版、壁纸、回复速度和首字时间统计。非官方项目，与 OpenAI 及上游作者无官方关联。

## 首次使用

本版本适配应用路径为 `/Applications/ChatGPT.app`、标识符为 `com.openai.codex` 且自带 Node.js 的客户端。其他发行版尚未验证。构建需要 Node.js 22 或更高版本和 macOS 命令行开发工具，无需安装 npm 依赖。

```sh
git clone https://github.com/asf5662004/codex-luma.git
cd codex-luma
npm test
node trial.mjs preflight
npm run build:app
```

保存工作并完全退出普通客户端，打开 `dist/Codex Luma.app`。也可以在构建后双击 `启动增强.command`。启动器使用本机临时签名，引用构建时的源码目录。移动或重新克隆后请重新构建。不要同时从两份源码启动增强。

按 Option + Shift + P 打开设置。外观支持跟随系统，工作区提供正文大小、背景不透明度和性能统计。[查看使用指南](theme/README.md)。

## 阅读增强

无需配置 AGENTS.md。按 Option + Shift + P，在「工作区」独立开关阅读排版、语义高亮、自动结论框和表格状态高亮。四项默认开启，只影响助手最终回复的显示。设置保存在本机。

- 普通段落和列表开头的“已完成”“未验证”“执行失败”“建议采用”等短语可以直接着色。明确的彩色圆点配合加粗时优先采用圆点颜色。
- 首段或首个引用块以“核心结论：”“最终结论：”等开头时显示结论框。问句和一般开场白保持普通排版。
- 表格按整格识别“通过”“23/23 通过”“未通过”“待确认”等状态，部分通过和混合说明保持原色。颜色仅提示原文表述，不核验业务结果。
- 检查.command 可查看阅读引擎与标记数量。零标记也可能表示当前回复没有符合条件的内容。

## 控制与隐私

- `检查.command` 检查监测器与回复匹配情况，`恢复.command` 停用增强，`启用.command` 在当前增强会话中恢复。
- 启动时会打开仅绑定到本机回环地址的临时调试端口。具备本机访问权限的其他进程可能接触客户端内容。只在可信设备使用，不要转发端口。停用主题不会关闭端口，完全退出客户端后端口关闭。保存工作后可用 `结束试用.command` 退出并切回普通模式。
- 性能统计从本机 Codex 会话索引和对应日志读取用量和计时。工具不向 GitHub 上传对话、配置或壁纸。用户选择的壁纸和主题参数保存在客户端本地。不要提交本地运行日志、调试端口或会话文件。
- 客户端更新可能改变界面结构，导致增强需要适配。若显示异常，完全退出后从原始应用启动即可。

## 开发与迭代

- `reader.js` 负责助手最终回复的排版和语义高亮。`theme/` 包含设置面板、主题、渲染与性能统计。`launcher/` 是 macOS 启动器源码。
- 修改版本号请编辑 `package.json`。运行 `npm run build` 重建界面，运行 `npm test` 检查构建、目标识别、退避和统计。修改启动器后运行 `npm run build:app`。
- 更新已启动的增强会话时，在同一个源码目录先运行 `恢复.command`，再运行 `启用.command`。无需编辑客户端程序包。

## 许可与来源

项目按 [GPL-3.0-only](LICENSE) 提供。2026-12-15，本项目在 [RecursiveEcho 的移植版](https://github.com/RecursiveEcho/codex-obsidian-prism/tree/d5478c4136249a1424aec89d473384e24bf3f5c7) 基础上修改了面板、壁纸、光效和主题集成。原作 [Obsidian Prism © 2026 RMvdesi](https://github.com/RMvdesi/obsidian-prism)。维护者署名仅代表本衍生项目。详见 [上游声明](theme/NOTICE)、[第三方许可](theme/THIRD_PARTY_NOTICES.md) 和 [监测器组件来源](vendor/来源.md)。

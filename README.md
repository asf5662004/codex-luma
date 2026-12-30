# Codex Luma

**Codex Luma 是一款适用于 macOS 和 Windows x64 的非官方 Codex 桌面增强工具。**

在原有工作区里，你可以突出长回复中的结论和表格状态，比较不同模型的回复速度，查看额度何时重置。主对话支持 ChatGPT 账号和第三方 API，也可以只用阅读增强。

[下载最新正式版](https://github.com/asf5662004/codex-luma/releases/latest) · [快速开始](#快速开始) · [功能一览](#功能一览) · [常见问题](#常见问题) · [从源码运行](#从源码运行)

![阅读增强示例，长回复中的结论、重点短语和测试结果按状态突出显示](docs/screenshots/reading.png)

## 快速开始

### 1. 选择安装包

先安装带有 Codex 工作区的桌面客户端，再到 [GitHub Releases](https://github.com/asf5662004/codex-luma/releases/latest) 下载对应的 Luma 安装包。使用安装版无需另装开发工具。

| 平台 | 客户端要求 | 安装方法 |
| --- | --- | --- |
| macOS | `/Applications/ChatGPT.app`，应用标识为 `com.openai.codex`，内置 Node.js | 打开已签名并公证的 `.dmg`，将 **Codex Luma** 拖入「应用程序」，推出磁盘镜像 |
| Windows x64 | 包含 Codex 的 Microsoft Store 版 ChatGPT，包标识为 `OpenAI.Codex` | 下载以 `-Setup.exe` 结尾的安装器，安装后从开始菜单或桌面打开。另有[免安装版说明](windows/README.md) |

> [!IMPORTANT]
> Windows 安装包未签名，系统可能提示未知发布者。请从本仓库下载，对照同一版本的 `SHA256SUMS.txt` 核验文件。无需关闭系统安全防护。

### 2. 从 Luma 启动 Codex

> [!NOTE]
> **macOS 上已有第三方 API 配置？** 如果命令行或其他工具也依赖 `~/.codex/config.toml`，请在首次启动 Luma 前备份该文件，并先阅读[第三方连接迁移说明](#第三方连接迁移)。

保存工作，完全退出正在运行的桌面客户端，再打开 **Codex Luma**。如果已经有窗口在运行，请先保存草稿，再确认是否重启并加载增强。

在「账号与模型」选择主对话使用的连接。

- **ChatGPT 账号**　使用已登录的账号，或按提示完成登录。主对话消耗该账号的额度。
- **第三方 API**　无需登录 ChatGPT。填写兼容 OpenAI Responses API 的 HTTPS 服务地址和 API Key，点击「获取模型」，选择默认模型后保存。用量由服务商计费。

登录账号、切换用量查询来源都不会自动切换主对话。若面板显示「待重启」，当前会话仍使用启动时的配置。重启后新建对话可验证新配置。

### 3. 打开设置

进入 Codex 工作区后，点击蓝色 **Luma 图标**，或按 macOS `⌥ Option + ⇧ Shift + P`、Windows `Alt + Shift + P`。按 `Esc` 收起面板。

第一次使用，建议先在「工作区」调整对话宽度和正文字号，再打开一条较长的回复查看效果。阅读增强默认开启，无需修改 `AGENTS.md`。

界面语言默认跟随系统，可在「外观 → 界面语言」切换，仅影响 Luma。

**English** · Open **Theme → 界面语言 / Language** and select **English**.

## 功能一览

| 想做什么 | 在哪里打开 | 可以看到或调整什么 |
| --- | --- | --- |
| 让长回复更容易扫读 | 工作区 → 阅读排版增强、语义高亮 | 结论框、重点短语、列表排版和表格状态高亮 |
| 调整阅读空间 | 外观、工作区 | 四种深浅主题、图片或视频壁纸、对话宽度、字体和透明度 |
| 查看这次回复用了多久 | 工作区 → 回复统计 | 生成速度、首字时间、输出 Token 数和总耗时。悬停可看统计依据 |
| 比较不同模型 | 侧栏 → 模型性能 | 生成速率、首字延迟、趋势和调用明细，支持加权平均与中位数 |
| 查看剩余额度和重置时间 | 侧栏底部 → 重置与用量 | 额度窗口、重置日历、用量历史和可用的预测数据 |
| 管理连接和模型 | 账号与模型 | 主对话模式、第三方连接、默认模型和连接测试 |
| 修改草稿或预测下一句 | AI 助手 | 提示词优化、项目背景、角色、上下文范围和预测模型 |

<details>
<summary>查看外观与工作区设置截图</summary>

| 外观 | 工作区 |
| --- | --- |
| ![外观设置中的四种主题和光晕选项](docs/screenshots/appearance.png) | ![工作区中的对话宽度、字号和字体设置](docs/screenshots/workspace.png) |

</details>

<details>
<summary>回复速度中的 ≈、正文和 — 分别是什么意思？</summary>

生成中的速度按最近 3 秒的可见文字估算。回复完成后，页脚优先使用本轮调用记录。两者可能不同，工具执行和等待时间也会影响整轮总耗时。

| 页脚示例 | 含义 |
| --- | --- |
| `速度 85.3 tok/s` | 每秒生成的 Token 数，整轮统计包含推理输出 |
| `速度 ≈ 82.6 tok/s` | 计时经过重建或估算，也可能只有部分调用可用。悬停查看有效调用数和输出覆盖率 |
| `正文 93.2 tok/s` | 仅计算最终正文，不含推理。若正文 Token 数也来自估算，会同时显示 `≈` |
| `速度 —` | 本轮缺少可靠的计时或用量记录 |

「模型性能」从本机历史记录建立索引，不会额外发起测速请求。仅有部分调用或正文速度的回复不参与速率排名。详细计算方法见[性能统计](theme/README.md#性能统计)。

</details>

<details>
<summary>为什么有些连接看不到剩余额度？</summary>

Luma 能统计这台设备上的调用，但要判断账号还剩多少额度，还需要服务提供额度窗口和重置时间。

| 数据来源 | 可用信息 |
| --- | --- |
| ChatGPT 账号或提供基础额度窗口的第三方服务 | 显示服务返回的额度和重置时间，结合本机历史预测用量。样本不足时先显示建议用量 |
| 提供统一预测的第三方服务 | 直接使用服务端预测。共享账号的结果反映所有使用者的合计消耗 |
| 未提供兼容额度接口的第三方服务 | 显示本机可采集的用量。无法确认的剩余额度和重置时间显示 `—` |

预测只供安排使用节奏，实际额度和账单以服务商记录为准。

</details>

### 使用 AI 助手前

**提示词优化**和**第三方预测**可能向你配置的第三方服务发送内容并产生费用。即使主对话使用 ChatGPT 账号，提示词优化也可能使用你保留的第三方连接。

- **优化草稿**　点击输入框旁的优化按钮，核对草稿、项目背景、角色和最近对话，再点击「开始优化」。可编辑、复制、替换或还原，替换后不会自动发送主对话。
- **预测下一句**　在「AI 助手」开启「使用第三方 API 进行预测」并保存。回复完成后按 `Tab` 填入建议，按 `Esc` 忽略。ChatGPT 模式沿用客户端自身的预测设置。

<details>
<summary>查看快捷优化、上下文和预测缓存的行为</summary>

- 项目背景可包含项目名、README 简介、Git 分支、技术栈和 `AGENTS.md` 规则摘录。可选择最近 0～4 轮对话。发送前请检查敏感信息，不需要的内容可移除。
- 单独授权快捷优化后，按住 macOS `Option` 或 Windows `Alt` 点击优化按钮，可直接优化并替换。检测到关键数字、路径或限制变化时会先预览。带格式的草稿转为纯文本后只能还原文字。
- 会话角色保存在本机，只有确认消息关联且整轮成功后才会记忆。可在「AI 助手」清除当前会话角色。
- 第三方预测和「打开会话时补充预测」默认关闭。开启补充预测后，重新打开近期会话也可能产生费用。预测文本和请求状态最多在本机保留 24 小时，覆盖最近 100 个会话。关闭第三方预测并保存可清除缓存。

</details>

## 更新与恢复

安装版会在后台检查正式版，发现新版后由你确认是否安装。也可以在 Luma 设置中点「检查更新」，通过 **ⓘ 查看更新内容** 了解本次改进。

- **macOS**　更新准备就绪后，保存工作并按提示重启。若更新窗口一直等待退出，请用 `⌘ + Q` 完全退出桌面客户端。
- **Windows**　确认更新后，Luma 下载并校验安装器，再打开安装向导。手动覆盖安装前先退出旧版托盘助手。免安装版通过内置更新会转为安装版。
- **切回原版**　若开启了自动加载或登录启动，请先在启动设置中关闭，退出菜单栏或托盘助手，完全退出桌面客户端，再从原应用图标启动。

### 第三方连接迁移

macOS 启动器会检查 `~/.codex/config.toml`，将兼容的第三方 HTTPS 连接迁到 `~/.codex/luma-routes/`。连接、密钥和模型列表回读校验通过后，才会清除全局配置中对应的供应商、模型和地址。缺少密钥或认证方式不兼容时会保留原文件并提示检查。

**迁移会影响共用这份配置的其他工具。** 直接启动的原客户端、命令行和 Skydive 将不再继承已迁移的供应商设置。解除 Luma 绑定不会自动写回 `config.toml`。Windows 连接存储和旧版迁移见 [Windows 使用说明](windows/README.md)。

## 常见问题

<details>
<summary>打开 Codex 后没有 Luma 图标怎么办？</summary>

先确认已进入 Codex 工作区。保存工作，完全退出桌面客户端，再从 Codex Luma 启动。Windows 用户可在启动器中选择「运行诊断」。若刚升级官方客户端，界面结构变化也可能让增强暂时失效。

</details>

<details>
<summary>只想关掉主题，能保留阅读增强吗？</summary>

可以。在「外观」关闭「启用 Luma 外观」即可保留阅读增强和设置入口。结论框和状态颜色只反映回复中的原文，不核验任务是否真的完成。

</details>

<details>
<summary>哪些数据留在本机？</summary>

主题、壁纸和统计索引保存在本机。性能统计读取本地会话记录和日志，Luma 不会把对话、配置或壁纸上传到 GitHub。连接测试会向所选服务发送固定测试文本，可能计费。

增强运行期间会开启仅绑定本机回环地址的临时调试端口。其他本机进程可能借此访问客户端内容。请只在可信设备使用，不要转发端口。关闭主题不会关闭端口，完全退出桌面客户端后端口才会关闭。

</details>

<details>
<summary>如何卸载？</summary>

先按[更新与恢复](#更新与恢复)中的步骤切回原版。macOS 将 Codex Luma 移入废纸篓，Windows 在系统「已安装的应用」中卸载。卸载后可能保留个人设置，请勿删除 Codex 工作区。

</details>

<details>
<summary>查看安装版数据与日志位置</summary>

- macOS 状态目录 `~/Library/Application Support/Codex Luma/`
- macOS 日志目录 `~/Library/Logs/Codex Luma/`
- Windows 数据目录 `%LOCALAPPDATA%\Codex Luma Preview07`

反馈问题时请附上系统、客户端和 Luma 版本及复现步骤。请先移除密钥、对话内容和调试端口等敏感信息。

</details>

## 从源码运行

<details>
<summary>在 macOS 上构建并启动源码版</summary>

以下命令适用于 macOS，需要 Node.js 22 或更高版本和 Xcode 命令行工具。Windows 构建与安装器验证见[双端发布指南](RELEASE.md)。

```sh
git clone https://github.com/asf5662004/codex-luma.git
cd codex-luma
npm test
node trial.mjs preflight
npm run build:app
```

保存工作并完全退出普通客户端，打开 `dist/Codex Luma.app`。源码启动器引用当前仓库，移动目录后需要重新构建。请勿同时启动源码版和安装版。

</details>

<details>
<summary>源码更新、热重载与调试</summary>

- **更新源码版**　在干净的 `main` 分支上，从设置面板点击「升级」。升级器会获取本仓库的正式标签并执行对应构建脚本。完成后完全退出客户端，重新打开 `dist/Codex Luma.app`。本地有改动时请先备份。
- **重载增强**　在同一源码目录运行 `./恢复.command && ./启用.command`。使用 `./检查.command` 查看加载状态，保存工作后使用 `./结束试用.command` 退出并切回普通模式。
- **开发助手**　构建应用后运行 `zsh scripts/build-dev-helper.zsh`，安装 `~/Applications/Codex Luma DEV.app`。再次打开会复用开发版菜单栏助手。
- **代码入口**　`reader.js` 负责阅读排版，`theme/` 包含设置面板和统计逻辑，`launcher/` 与 `windows/` 分别包含两个平台的启动器。双端版本统一取自 `package.json`。

</details>

[使用指南](theme/README.md) · [Windows 说明](windows/README.md) · [界面与验收](docs/UI.md) · [迭代计划](docs/ROADMAP.md) · [构建与发布](RELEASE.md)

## 许可与来源

Codex Luma 由 [@asf5662004](https://github.com/asf5662004) 独立维护，是非官方项目，与 OpenAI 及上游作者无官方关联。项目按 [GPL-3.0-only](LICENSE) 提供。

2026-12-15，本项目基于 [RecursiveEcho 的移植版](https://github.com/RecursiveEcho/codex-obsidian-prism/tree/d5478c4136249a1424aec89d473384e24bf3f5c7) 修改了面板、壁纸、光效和主题集成。原作 [Obsidian Prism © 2026 RMvdesi](https://github.com/RMvdesi/obsidian-prism)。维护者署名仅代表本衍生项目。

[上游声明](theme/NOTICE) · [第三方许可](theme/THIRD_PARTY_NOTICES.md) · [监测器组件来源](vendor/来源.md)

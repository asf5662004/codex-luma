# Codex Luma 双端发布与维护

## 版本分级

规划迭代时先核对[版本迭代计划](docs/ROADMAP.md)。首次进入 `1.0.0` 前，逐项核对双端验收记录和稳定运行记录，再由负责人确认。

macOS 和 Windows 共用 `package.json` 的 `version`。按上次正式发布以来的全部变化定级，混合发布只取最高等级，同一批次只升一次。

| 等级 | 适用变更 | 版本示例 |
|---|---|---|
| 主版本 `X` | 产品正式成熟、重大架构变革、破坏现有兼容性的升级 | `0.9.0 → 1.0.0` |
| 次版本 `Y` | 新增独立模块、重大功能升级、核心交互重构 | `0.6.4 → 0.7.0` |
| 修订版本 `Z` | 缺陷修复、局部界面调整、性能优化 | `0.7.0 → 0.7.1` |

1. 核对最近正式版及远端标签，列出本批次用户可见的变化。按最高等级将对应数字加一，右侧数字归零。`0.x` 阶段也按此分级，首次进入 `1.0.0` 须由负责人确认产品已达到正式成熟的里程碑。
2. 正式版发布后，首次修改下一轮产品代码时，先检查 `package.json` 和本轮已有开发版本。尚未升版时，按上表自动更新双端共用的 `package.json` 并起草 `releases/X.Y.Z.html`，保留已发布版本的说明。常规修订版和次版本号无需另行确认，主版本升级须由负责人确认。仅排查、规划、复测或修改文档不升版。
3. 同一轮追加修复、切换工作树、候选测试和转正式版均沿用本轮版本。若范围扩大跨级，说明理由并从最近正式版重新定级，同步调整未发布的说明草稿。例如 `v0.8.1` 发布后首次修复使用 `v0.8.2 · DEV`，继续修复仍为 `0.8.2`。若本轮增加独立模块，则改为 `0.9.0`。
4. 设置开发版本不触发正式打包或发布。正式交付前仍须评估更新说明、取得发布授权并完成双端验收。预览批次和 `DEV` 标识不参与比较。双端从同一提交构建，核对应用、安装包、更新清单与 `vX.Y.Z` 标签一致。不得覆盖已发布的产物或复用标签。

## 发布前评估更新说明

每次发布都要先在本地写好更新说明，将 GitHub Release 正文和客户端更新说明 `releases/X.Y.Z.html` 的完整草稿一并交给用户评估。两份文案应保持一致，写清相对上一正式版的用户可见变化、双端差异、升级注意事项和已知限制。

用户明确确认本次更新说明后，方可按授权推送发布提交、创建标签或 GitHub 发布草稿、上传附件及公开发布。如果确认后发布范围或更新说明有实质变化，先展示差异并请用户重新确认。

## macOS 构建环境

安装版使用 Codex 客户端自带的 Node.js。开发机还需要 macOS、Xcode、Node.js 22 以上和支持 venv 的 Python 3.11 以上。首次构建从 GitHub 下载固定版本的 Sparkle 并校验摘要，从 PyPI 在 dist 下安装 dmgbuild。

## 本地测试

```sh
npm test
npm run build:dmg
npm run verify:release -- test
```

测试文件位于 `dist/test/`。测试版采用本机临时签名，每次构建生成一次性更新密钥，不接收正式更新。不要把测试文件发布为正式版。单独运行 `npm run build:standalone` 只构建应用，不生成磁盘镜像。

安装版成功启动后由 Sparkle 在后台查询 GitHub 最新正式版的 appcast.xml。用户确认后才安装。发布时请确保更新清单和同版本 ZIP 都能匿名访问。

在已登录的 macOS 图形会话中执行校验。测试包和正式包均须输出 `LUMA_MENU_VERIFIED`。主程序会从 DMG 副本独立启动包内助手，按路径、标识和进程号核对菜单栏按钮、图标、菜单就绪信号和助手退出。检查不监听 Codex，不依赖已运行的助手。未收到信号、启动失败或超时均会中止校验，禁止发布。

验证脚本只读挂载 DMG，对比 ZIP 和 DMG 中的应用，检查启动器双架构、签名、版本和更新包篡改。若开发机已安装兼容客户端，还会在临时用户目录运行预检，不退出正在运行的客户端。宿主缺失时跳过该预检，发布前须另行实机验收。

## 正式构建

1. 按「版本分级」核对 `package.json` 和 `releases/<版本>.html`，确保版本严格递增。
2. 用 `security find-identity -v -p codesigning` 确认 Developer ID Application 身份。将证书指纹设为 `LUMA_SIGN_ID`，把已验证的 notarytool 钥匙串配置名称设为 `LUMA_NOTARY_PROFILE`。
3. 本机 Sparkle 私钥保存在登录钥匙串，账户名为 `io.github.asf5662004.codex-luma`。备份时使用受控的加密存储。不得把私钥、开发者证书或公证凭据提交仓库。切换构建机应迁移同一密钥，重新生成会使原有客户端无法验证更新。
4. 执行 `npm run build:release`，待应用和 DMG 先后通过公证并装订票据，再执行 `npm run verify:release`。仅发布 `dist/release/` 下本次版本对应的 DMG、ZIP、appcast.xml、SHA256SUMS.txt。
5. 在干净的 Mac 上通过浏览器下载 DMG，确认系统允许启动、设置面板可打开、增强效果正常。用前一安装版验证升级、取消、断网重试、保留设置及退出后重启。源码版首次使用 DMG 手工迁移。未验证的平台不宣称支持。

## GitHub Actions

工作流只允许手动选择正式版本标签触发，校验版本后创建草稿。启用前先为 `release` 环境设置标签保护和审核人，限定可信维护者，审核标签所指代码。密钥仅存入受保护的环境 Secrets。未配置时使用本机构建路径即可。

| 名称 | 用途 |
|---|---|
| P12_BASE64、P12_PASSWORD | 含私钥的 Developer ID Application 证书及其密码 |
| APPLE_ID、APPLE_TEAM、APPLE_APP_PASSWORD | 公证账号、团队 ID 和 App 专用密码 |
| LUMA_ED_KEY | 与正式公钥匹配的 Sparkle 私钥，使用 Sparkle 导出格式 |

发布草稿时核对附件与标签对应，确保 GitHub 可下载同标签完整源码及许可证。公开后将该版设为最新正式版，验证 `https://github.com/asf5662004/codex-luma/releases/latest/download/appcast.xml` 及其中 ZIP 地址均可匿名下载。若发现问题，先恢复到上一份已验证的更新清单，已升级用户需要发布更高版本修复。

## 第三方 API

所有用户使用同一份 GitHub 发布包。安装包不预置服务地址、默认模型或 API Key。首次使用时，在「第三方 API」填写兼容 OpenAI Responses API 的 HTTPS 服务地址和 API Key，获取模型并保存。ChatGPT 登录可选，不作为模型调用的备用通道。

## Windows x64 与双端发布

在 Windows x64 安装 .NET 10 SDK、Node.js 24 和 Inno Setup 6。执行 `node windows/build.mjs` 后执行 `./windows/setup.ps1`，生成 `dist/Codex-Luma-Windows-x64-v<版本>-Setup.exe`。默认未签名。推送 `release/windows-*` 分支或手动运行 Windows 工作流，在 GitHub 临时主机用 0.0.1 和目标版本运行 `windows/verify-setup.ps1`，验证首次安装、模拟 preview07 数据与登录启动项迁移、覆盖升级、桌面快捷方式的创建与目标路径、程序自检和卸载移除快捷方式并保留数据。此脚本仅用于一次性主机。另行验证 Windows 桌面实际加载。

从同一提交下载通过验证的安装器，附加版本化的免安装 ZIP 供旧版检查更新使用。将两者的 SHA-256 加入 macOS 校验文件。macOS 工作流仅生成草稿，必须补齐 Windows 文件并核验后才可公开。升级中断时退出托盘助手后重新运行已校验的安装器，保留 `%LOCALAPPDATA%\Codex Luma Preview07`。不要删除原配置或关闭系统防护。

### 双端唤醒补查验收

运行 `zsh scripts/test-update-restart.zsh`（先构建 macOS 测试包）和 `dotnet run --project tests/windows-update`。在隔离环境让低版本 Luma 保持运行，上次原生检查成功超过 30 分钟后睡眠并唤醒，确认约 30 秒后发起检查，有新版时只弹一次。选择稍后提醒后再次唤醒，不应提前弹窗。另测断网唤醒、首次失败后恢复网络，确认 5 分钟后重试一次。

### Windows 更新检查验收

执行 `dotnet run --project tests/windows-update` 检查版本选择、安装器匹配、损坏文件和取消下载。正式发布时核对 GitHub 最新正式版的 Windows 安装器文件名、`size` 和 `digest`。缺少 SHA-256 时客户端将拒绝安装。

在隔离 Windows 环境用支持自动检查的较低版本验证前台和托盘启动、稍后提醒、手动重查、断网重试、取消下载。确认更新后检查旧托盘退出、安装向导启动、完成后仅打开一个新版 Luma、账号模式和配置保持。普通安装不应触发更新专用重启。

## 双语界面发布检查

`npm test` 检查翻译资源和原生界面文案，在具备 Chrome 时执行布局检测，macOS 另做截图比对。正式构建前必须通过 `npm run test:mdss`、`npm run test:layout`、`npm run test:visual`。Windows 工作流另跑布局及语言测试。缺少 Chrome 时通过 `CHROME_BIN` 指定可执行文件。禁止用跳过结果替代成功，原生窗口仍需两端验收。

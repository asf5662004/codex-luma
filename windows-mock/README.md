# Luma Windows x64 · D3 MOCK 隔离测试包

请在 Windows 本地完整解压到新目录，例如 `Downloads\Luma-MOCK-D3`。不要合并到原 05 或通过共享盘直接运行。需要当前用户安装已包含 Codex 的 ChatGPT 商店版。无需管理员权限，不要导入证书、停用安全防护或填写真实资料。程序未签名。

## 先双击 diagnose.cmd

D1 在启动 `debug models --bundled` 时收到 EPERM，尚未发出策略读取。D3 只读取现有官方运行时，按商店包中 `codex.exe`、`codex-code-mode-host.exe`、`codex-windows-sandbox-setup.exe` 和 `codex-command-runner.exe` 的 SHA-256 确定 `%LOCALAPPDATA%\OpenAI\Codex\bin` 下的版本子目录，并逐文件比对。不会创建、更新或删除官方缓存，不尝试其他版本，不提升权限。此检查可能需要数秒。

`diagnose.cmd` 仅执行到策略查询。`DIAG RUNTIME VERIFIED` 表示四个文件匹配，`DIAG CATALOG OK` 表示已越过 D1 故障点，`DIAG SPAWN OK` 表示策略进程已启动。仅在最后出现 `DIAG END VERSION_PRESENT` 时继续下面的后端自检。脚本之间请先按键关闭前一窗口。

若报 `CACHE_MISSING`，本用户缺少与当前版本匹配的完整运行时。`SOURCE`、`CACHE_READ`、`CACHE_UNSAFE`、`CACHE_MISMATCH` 分别表示源文件未能核验、缓存读取失败、目录不符合预期、内容不匹配。若报 EPERM 或策略错误，同样停止，只反馈 DIAG 行。不要手工复制程序或改变安全设置。

## 再检查后端

1. 保存其他工作，正常退出旧版 Luma 和桌面应用（包括托盘）。组织设置窗口可选「退出」关闭程序，不选「退出登录」。不要操作原 05 的连接设置。
2. 双击 `后端自检.cmd`。它运行 `engine\node.exe mock.mjs --check`，临时启动模拟服务，调用已校验的官方 Codex 后端，不打开桌面界面。请等到提示按键再关闭。
3. `CHECK POLICY RPC OK` 表示官方策略读取接口返回了版本，`CHECK POLICY PRINT OK` 表示兼容的启动配置检查返回了有效结构。`CHECK APP SERVER OK` 表示读取到指定的供应商、地址和模型。`RESPONSES 200 LOCAL_OK` 表示模拟服务返回结果，`CHECK LOCAL TURN OK` 表示后端确实完成了测试对话。自检不经过 WinForms、桌面桥接和增强界面。
4. `CHECK FAILED` 后的阶段说明失败位置。策略读取失败时先停下，不要尝试绕过组织策略。启动前直接报 `STOP` 时检查端口占用、商店安装、解压是否完整及目录是否可写。两个脚本请分开运行。

## 最后检查原按钮

1. 双击 `启动模拟服务.cmd`，等同于 `engine\node.exe mock.mjs`。不要单独双击 EXE。控制台应出现 `READY` 和本次 `SESSION`，会自动打开 `Luma D3 MOCK`。保留控制台。
2. 点「启动并启用增强」，地址和虚构密钥只读。点「获取模型」，确认 `MODELS 200 demo-local-test`，再点「保存并启动」。若需选择目录，只选本次 `mock-data\<SESSION>\workspace` 空目录，不打开实际项目。看到已有真实资料、登录页或组织设置提示时停止，不登录、不退出登录、不重置。
3. 只有已看到 Codex 工作区且 Luma 报告增强启用才算界面通过。若只提示阅读增强，则完整主题未通过。只发 `LOCAL_TEST`。对照本次发送时间，在服务窗口确认 `RESPONSES 200 LOCAL_OK`，在该会话看到 `LOCAL_OK`。模型列表、策略进程输出、窗口打开都不能单独证明这一步成功。
4. `TLS ERROR` 表示 TLS 握手未完成，`REJECT 401` 是虚构密钥不符，`403` 是主机不符，`400` 是模型或请求格式不符。若仍弹组织设置错误，仅记录后端自检最后一行、模拟服务状态和 Luma 提示。不要提供配置、请求正文或凭据。

## 与 preview05 的差异及边界

- 锁定 `https://127.0.0.1:18765/v1`、`local-test-only-invalid`、`demo-local-test`。服务仅监听 IPv4 回环，固定回复 `LOCAL_OK`，无外部模型转发。脚本不接受自定义 URL 或凭据。端口占用则停止。
- 每次使用新的 `mock-data\<随机编号>`。测试连接仍经 Windows 当前用户加密保存，独立配置指定文件凭据存储。为 Codex 设置独立 `CODEX_HOME`，为桌面设置 `CODEX_ELECTRON_USER_DATA_PATH` 与 `--user-data-dir`，使用独立工作目录。未提供原生账号启动或切换功能。脚本为子进程只复制必要系统变量。启动器与 05 互斥。
- 每次生成短期证书。仅模型列表请求校验本次回环服务器证书，内置 CLI 测试进程通过 `CODEX_CA_CERTIFICATE` 接收本次 CA，私钥不写入文件。8 小时后请退出并重新运行脚本。不安装证书，不更改系统代理、防火墙或信任。官方桌面自身仍可能访问组织策略等官方服务，测试包不是系统级网络沙箱。若需要与系统账号、企业策略完全物理分离，只在独立干净的 Windows 测试环境中运行桌面阶段。
- 保留 05 的商店清单查找、第三方直启及经验证别名、原按钮、工作区和增强检查。新增对 `--startup-oauth` 和 `--print-startup-config` 携带官方桌面客户端信息的支持。官方程序自行读取策略，未伪造策略结果。策略子进程的输出不写正式服务 PID，不当作工作区成功。不支持 `--startup-sign-out`。`--startup-oauth` 在此用于启动期策略查询，自检只调用 `configRequirements/read`，不发起登录。

## 清理

关闭测试桌面应用，从托盘退出 MOCK，再回控制台按 Ctrl+C，确认服务结束。只删除本次解压目录中的 `mock-data`，或删除整个独立解压目录。若要保留测试资料，可仅移除对应 SESSION 子目录。无需清理原 05、用户 `.codex` 或系统证书库。测试不验证真实第三方服务、既有账号、旧工作区或 Windows 上所有商店版本。

## D3 桌面诊断

沿用 D2 的运行时、策略、模型和原按钮路径。每次桥接按进程单独写入本次目录，模拟服务控制台每半秒显示新增的 `BRIDGE` 行。仅反馈这些行，勿提供整个目录。RPC 和 PRINT 是启动检查，MAIN 是正式服务。FIRST_OUTPUT 表示读到了后端数据，STREAM 表示已完成第一块转发。EMPTY 表示没有读到输出，HELPER 表示准备进程退出，CHILD_EXIT 表示转发完成并取得后端退出码。IO、ACCESS、ERROR 后面是异常编号低 16 位。记录可能因强制终止或文件占用不完整。任何一项都不能单独证明进入工作区。

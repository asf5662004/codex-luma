# 界面质检

适用于 Codex Luma v0.7.0 起的桌面设置抽屉。产品档案版本独立于客户端版本。

## 设计约定

- 面板默认宽度 406px，控件圆角 8px，抽屉圆角 20px。黑曜石、暖炭灰使用深色面板，日光水晶、雪花石膏使用浅色面板。颜色以 `theme/panel.css` 为准。`tokens.json` 记录对应的 HSL 色值。
- 低高度窗口将页脚放入滚动区域。第三方 API 的操作按钮跟随配置区滚动。AI 助手即时保存，测试连接位于优化模型下方。主按钮只用于保存和明确确认。保留键盘焦点、Esc 收起和减少动态效果偏好。
- 工作区只默认展开布局和阅读。切换页签保留滚动位置。关闭优化后仍可独立操作预测设置。
- `generated/check-manifest.json` 登记主题声明及外部来源。新增变量须核对定义。`--cr-card-*` 由 `project-card.js` 注入，光晕和指针位置由 `render.js` 注入。宿主提供 `--spacing`、`--height-toolbar`、`--thread-scroll-padding-bottom`、`--thread-wide-block-inline-shift` 和 `--color-background-secondary`。

## 设置面板视觉回归

四个设置页签、用量浮窗和小窗口使用隔离数据复测。日常测试只读取已确认截图，避免把错误布局记录成新的标准。

| 命令 | 用途 |
|---|---|
| `npm test` | 静态检查、项目测试、macOS Chrome 截图比对。缺少截图环境时明确报告跳过。 |
| `npm run test:mdss` | 在两端检查档案和面板源文件。P0 或 P1 均返回失败。 |
| `npm run test:layout` | 使用隔离 Chrome 检查中英文及加长英文，缺少浏览器时失败。 |
| `npm run test:visual` | 严格复测当前版本的 36 张中英文截图。缺少 macOS 或 Chrome 时失败，可用 `CHROME_BIN` 指定 Chrome。 |
| `npm run capture:mdss` | 仅在临时目录生成候选截图，输出目录由命令打印。 |

`source/snapshots/index.json` 列出外观、工作区、待重启账号、AI 助手、常规用量、订阅到期与重置同日、提前耗尽、未登录用量、矮窗口账号九个场景。每个场景分别采集日光水晶和黑曜石两种主题的中英文界面。中文外观使用 `language/` 下的两张图，保留旧版外观图。英文使用 `en/`。截图使用固定测试时钟、版本文字和虚构账号，仅覆盖面板可见区域。

布局检查使用 320、360、380、406、560 px 面板宽度及 1、1.25、1.5、2 倍浏览器设备像素比。隔离页面按单词加长英文约 40%，保留参数。检查横向溢出、纵向裁切、相邻控件重叠、下拉选项、折叠内容及无障碍标签漏译。浏览器设备像素比不能替代系统文字缩放和原生窗口实测。

设置抽屉由 JavaScript 在 Shadow DOM 中挂载。`mdss/fixture.mjs` 调用实际面板模块，`mdss/visual.mjs` 使用独立 Chrome 配置采集。每个像素任一 RGB 通道相差超过 16 即标记为差异，每张超过 80 个差异像素时失败。这是本项目的初始容差。先核对浏览器版本、字体和缩放，再查看 `*-comparison.png` 的基准、实测、红色差异三栏。若是预期变更，确认后仅替换相应 PNG，更新档案来源、版本与变更记录并重跑验证。

`mdss/vendor/verify-page.cjs` 是 MDSS 的 `scripts/verify-page.js` 原文件，随附 MIT 许可，只改了扩展名。`mdss/verify.mjs` 默认调用随项目保存的副本，也支持 `MDSS_ROOT` 指向其他 MDSS 根目录进行交叉验证。扫描 `theme/` 顶层的 JS、CSS 源文件，排除构建产物 `visual.js`。

# 界面质检

适用于 Codex Luma v0.7.0 起的桌面设置抽屉。产品档案版本独立于客户端版本。

## 设计约定

- 面板默认宽度 406px，控件圆角 8px，抽屉圆角 20px。黑曜石、暖炭灰使用深色面板，日光水晶、雪花石膏使用浅色面板。颜色以 `theme/panel.css` 为准。`tokens.json` 记录对应的 HSL 色值。
- 低高度窗口将页脚放入滚动区域。配置操作栏保持可见。主按钮只用于保存和明确确认。保留键盘焦点、Esc 收起和减少动态效果偏好。
- 工作区只默认展开布局和阅读。切换页签保留滚动位置。关闭优化后仍可独立操作预测设置。
- `generated/check-manifest.json` 登记主题声明及外部来源。新增变量须核对定义。`--cr-card-*` 由 `project-card.js` 注入，光晕和指针位置由 `render.js` 注入。宿主提供 `--spacing`、`--height-toolbar`、`--thread-scroll-padding-bottom`、`--thread-wide-block-inline-shift` 和 `--color-background-secondary`。

## 设置面板视觉回归

五个页签和小窗口使用隔离数据复测。日常测试只读取已确认截图，避免把错误布局记录成新的标准。

| 命令 | 用途 |
|---|---|
| `npm test` | 静态检查、项目测试、macOS Chrome 截图比对。缺少截图环境时明确报告跳过。 |
| `npm run test:mdss` | 在两端检查档案和面板源文件。P0 或 P1 均返回失败。 |
| `npm run test:visual` | 严格复测当前版本的 12 个场景。缺少 macOS 或 Chrome 时失败，可用 `CHROME_BIN` 指定 Chrome。 |
| `npm run capture:mdss` | 仅在临时目录生成候选截图，输出目录由命令打印。 |

`source/snapshots/index.json` 列出外观、工作区、待重启账号、AI 助手、用量与重置、矮窗口账号六个场景。每个场景分别采用日光水晶和黑曜石。带语言选择器的 DEV 使用 `language/` 下的两张外观截图，其余场景共用。共 14 张。截图使用简体中文、固定测试时钟和版本文字，不读取真实配置。仅覆盖面板可见区域，不涵盖原生窗口、滚动后的所有内容和英文布局。

设置抽屉由 JavaScript 在 Shadow DOM 中挂载。`mdss/fixture.mjs` 调用实际面板模块，`mdss/visual.mjs` 使用独立 Chrome 配置采集。每个像素任一 RGB 通道相差超过 16 即标记为差异，每张超过 80 个差异像素时失败。这是本项目的初始容差。先核对浏览器版本、字体和缩放，再查看 `*-comparison.png` 的基准、实测、红色差异三栏。若是预期变更，确认后仅替换相应 PNG，更新档案来源、版本与变更记录并重跑验证。

`mdss/vendor/verify-page.cjs` 是 MDSS 的 `scripts/verify-page.js` 原文件，随附 MIT 许可，只改了扩展名。`mdss/verify.mjs` 默认调用随项目保存的副本，也支持 `MDSS_ROOT` 指向其他 MDSS 根目录进行交叉验证。扫描 `theme/` 顶层的 JS、CSS 源文件，排除构建产物 `visual.js`。

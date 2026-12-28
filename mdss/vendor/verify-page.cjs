#!/usr/bin/env node

/**
 * MDSS Verify Page — 页面级静态与“防 AI 廉价感”自动质检员
 * ============================================================
 * 纯原生 Node.js（零第三方依赖）。
 * 面向 Agent 产出的目标业务页面（TSX / JSX / HTML），动态加载通用底座
 * 与目标产品档案的 check-manifest.json，输出带精准行号与修复建议的报告：
 *   - P0（阻断级）：多 Primary 按钮、AI 廉价双色渐变、Emoji 充当图标、
 *                   假指标/Lorem 占位文案、幽灵 CSS 变量、错版/非法 Tailwind 类名
 *   - P1（建议级）：硬编码原始 Tailwind 色阶、内联裸 Hex 色值、
 *                   数据列表页缺失骨架屏/空状态提示
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..');
const PRIMITIVES_CSS = path.join(REPO_ROOT, '01-primitives', 'primitives.css');
const SEMANTIC_CSS = path.join(REPO_ROOT, '02-semantic', 'semantic.css');

const SLOP_EMOJI_RE = /[✨🚀🎯⚡🔥💡📈🎨🛡️🌟💪🎉👋🙌✅⭐🏆]/u;
const FAKE_COPY_PATTERNS = [
  { re: /\blorem\s+ipsum\b/i, label: 'Lorem ipsum 占位文案' },
  { re: /\bplaceholder\s+text\b/i, label: 'Placeholder text 占位文案' },
  { re: /\bsample\s+content\b/i, label: 'Sample content 占位文案' },
  { re: /\bfeature\s+(one|two|three|1|2|3)\b/i, label: 'Feature one/two/three 模板占位词' },
  { re: /\b(?:10|100)[x×]\s+(?:faster|better|easier)\b/i, label: '编造夸大指标 (10x/100x faster)' },
  { re: /\b99\.9+%\s+uptime\b/i, label: '编造夸大指标 (99.9%+ uptime)' },
];

const SLOP_GRADIENT_RE =
  /bg-gradient-to-[a-z]+\s+[^"'`]*(?:from-(?:purple|violet|indigo)-\d+[^"'`]*to-(?:blue|pink|fuchsia|cyan)-\d+|from-(?:blue|sky)-\d+[^"'`]*to-(?:cyan|teal|indigo|purple)-\d+)|linear-gradient\([^)]*(?:purple|violet|#6366f1|#4f46e5|#8b5cf6|#a855f7)/i;

const INVALID_TW_RE = /\b(py-0\.2|px-0\.2|shadow-2xs|shadow-xs)\b/;

const HARDCODED_TW_COLOR_RE =
  /\b(?:bg|text|border|ring|from|to|via|divide|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b/g;

function loadAllowedTokens(productId = 'moark', repoRoot = REPO_ROOT) {
  const pool = new Set();

  // 1. 加载基元 CSS 变量
  const primPath = path.join(repoRoot, '01-primitives', 'primitives.css');
  if (fs.existsSync(primPath)) {
    const raw = fs.readFileSync(primPath, 'utf8');
    for (const m of raw.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) {
      pool.add(m[1]);
    }
  }

  // 2. 加载指定产品档案的 check-manifest.json（优先）或回退全局 semantic.css
  const checkManifestPath = path.join(repoRoot, 'products', productId, 'generated', 'check-manifest.json');
  if (fs.existsSync(checkManifestPath)) {
    const cm = JSON.parse(fs.readFileSync(checkManifestPath, 'utf8'));
    (cm.allowedSemanticTokens || cm.allowedTokens || []).forEach((t) => pool.add(t));
  } else {
    const semPath = path.join(repoRoot, '02-semantic', 'semantic.css');
    if (fs.existsSync(semPath)) {
      const raw = fs.readFileSync(semPath, 'utf8');
      for (const m of raw.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) {
        pool.add(m[1]);
      }
    }
  }

  return pool;
}

function loadProductDefaultLocale(productId = 'moark', repoRoot = REPO_ROOT) {
  const manifestPath = path.join(repoRoot, 'products', productId, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return manifest && typeof manifest.defaultLocale === 'string' ? manifest.defaultLocale.trim() : null;
  } catch {
    return null;
  }
}

function loadProductInteractionExpectations(productId = 'moark', repoRoot = REPO_ROOT) {
  const empty = {
    hasContainerChildLinkage: false,
    hasTableRowHover: false,
    hasClickStateToggle: false,
    hasInputFocus: false,
  };
  const interactionsPath = path.join(repoRoot, 'products', productId, 'source', 'interactions.json');
  if (!fs.existsSync(interactionsPath)) return empty;
  try {
    const data = JSON.parse(fs.readFileSync(interactionsPath, 'utf8'));
    const sum = data && data.summary ? data.summary : null;
    if (sum) {
      return {
        hasContainerChildLinkage: Boolean(sum.hasContainerChildLinkage),
        hasTableRowHover: Boolean(sum.hasTableRowHover),
        hasClickStateToggle: Boolean(sum.hasClickStateToggle),
        hasInputFocus: Boolean(sum.hasInputFocus),
      };
    }
    // 向后兼容旧版 interactions.json 结构
    const cch = data && data.hoverStates && data.hoverStates.cardCompoundHover;
    return { ...empty, hasContainerChildLinkage: Boolean(cch && cch.hasGroupHoverLinkage) };
  } catch {
    return empty;
  }
}

function stripBlockComments(line, state) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (state.inComment) {
      const end = line.indexOf('*/', i);
      if (end === -1) return out;
      state.inComment = false;
      i = end + 2;
    } else {
      const start = line.indexOf('/*', i);
      const sl = line.indexOf('//', i);
      if (sl !== -1 && (start === -1 || sl < start)) {
        // 避免误伤 https://
        if (sl > 0 && line[sl - 1] === ':') {
          out += line.slice(i, sl + 2);
          i = sl + 2;
          continue;
        }
        out += line.slice(i, sl);
        return out;
      }
      if (start === -1) {
        out += line.slice(i);
        return out;
      }
      out += line.slice(i, start);
      state.inComment = true;
      i = start + 2;
    }
  }
  return out;
}

function extractJsxOpeningTags(content) {
  const tags = [];
  let i = 0;
  const len = content.length;
  let line = 1;
  while (i < len) {
    const ch = content[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    // 跳过单行/多行注释
    if (ch === '/' && content[i + 1] === '/') {
      while (i < len && content[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && content[i + 1] === '*') {
      i += 2;
      while (i < len && !(content[i] === '*' && content[i + 1] === '/')) {
        if (content[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    // 跳过外层字符串/模板字面量，避免文案里的 "<button role='tab'>" 误报
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      i++;
      while (i < len) {
        if (content[i] === '\\') {
          i += 2;
          continue;
        }
        if (content[i] === '\n') line++;
        if (content[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '<' && /[a-zA-Z]/.test(content[i + 1] || '')) {
      // 排除比较运算符（如 a<b、arr[0]<len、fn()<x），其左侧紧邻标识符/数字/右括号
      let prevIdx = i - 1;
      while (prevIdx >= 0 && (content[prevIdx] === ' ' || content[prevIdx] === '\t')) prevIdx--;
      const prevCh = prevIdx >= 0 ? content[prevIdx] : '';
      if (/[a-zA-Z0-9_$)\]]/.test(prevCh)) {
        i++;
        continue;
      }
      const start = i;
      const startLine = line;
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9._-]/.test(content[j])) j++;
      const tagName = content.slice(i + 1, j);
      // 标签名后必须是空白、'/'、'>' 或换行，排除 TypeScript 泛型如 Array<string, number>
      if (j < len && !/[\s/>]/.test(content[j])) {
        i++;
        continue;
      }
      let braceDepth = 0;
      let quote = null;
      let aborted = false;
      let scanLine = line;
      while (j < len) {
        const c = content[j];
        if (c === '\n') scanLine++;
        if (quote) {
          if (c === '\\') {
            j += 2;
            continue;
          }
          if (c === quote) quote = null;
        } else {
          if (c === '"' || c === "'" || c === '`') quote = c;
          else if (c === '{') braceDepth++;
          else if (c === '}') braceDepth = Math.max(0, braceDepth - 1);
          else if (c === ';' && braceDepth === 0) {
            aborted = true;
            break;
          } else if (c === '>' && braceDepth === 0) {
            tags.push({ tagName, raw: content.slice(start, j + 1), line: startLine });
            j++;
            break;
          }
        }
        j++;
      }
      if (aborted) {
        i++;
      } else {
        line = scanLine;
        i = j;
      }
      continue;
    }
    i++;
  }
  return tags;
}

/**
 * 校验单个页面文件内容
 */
function verifyPageContent(content, { filePath = '<inline>', productId = 'moark', allowedTokens = null, interactionExpectations = null, locale = null } = {}) {
  const tokenPool = allowedTokens || loadAllowedTokens(productId);
  const interactionsExp = interactionExpectations || loadProductInteractionExpectations(productId);
  const effectiveLocale = locale || loadProductDefaultLocale(productId);
  const findings = [];
  const lines = content.split(/\r?\n/);
  const commentState = { inComment: false };

  let inSvg = false;
  const primaryButtonLines = [];
  const hardcodedColorHits = [];
  const rawHexHits = [];
  const cjkUiHits = [];

  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    const line = stripBlockComments(rawLine, commentState);
    if (!line.trim()) return;

    if (/<svg\b/i.test(line)) inSvg = true;

    // 收集非注释、非 import/console 行中的中文界面文案，供英文产品档案做 P1 语言一致性校验
    if (!/^\s*import\b/.test(line) && !/\bconsole\.(?:log|warn|error|info)\b/.test(line)) {
      const cjkMatches = line.match(/[\u4e00-\u9fff]+/g);
      if (cjkMatches) {
        const count = cjkMatches.reduce((sum, seg) => sum + seg.length, 0);
        if (count > 0) cjkUiHits.push({ lineNo, count, snippet: rawLine.trim().slice(0, 120) });
      }
    }

    // P0-1: AI 廉价感双色渐变
    const gradMatch = line.match(SLOP_GRADIENT_RE);
    if (gradMatch) {
      findings.push({
        severity: 'P0',
        rule: 'ai-slop-gradient',
        file: filePath,
        line: lineNo,
        message: '检测到典型 AI 廉价感双色渐变（紫蓝/蓝青/靛蓝渐变）',
        fix: '请改用干净的语义底色（bg-background / bg-card / bg-surface-subtle）或单一品牌主色 bg-primary。',
        snippet: rawLine.trim().slice(0, 120),
      });
    }

    // P0-2: Emoji 充当 UI 图标
    if (/<(?:h[1-6]|button|Button|li|span|div)[^>]*>[^<]*[✨🚀🎯⚡🔥💡📈🎨🛡️🌟💪🎉👋🙌✅⭐🏆]/u.test(line) ||
        (SLOP_EMOJI_RE.test(line) && /<(?:h[1-6]|button|Button|li)\b/.test(line))) {
      findings.push({
        severity: 'P0',
        rule: 'ai-slop-emoji-icon',
        file: filePath,
        line: lineNo,
        message: '检测到使用 Emoji 充当界面/按钮/标题图标',
        fix: '请改用 lucide-react 统一线性矢量图标，并携带 shrink-0。',
        snippet: rawLine.trim().slice(0, 120),
      });
    }

    // P0-3: 假指标或 Lorem 占位文案
    for (const pat of FAKE_COPY_PATTERNS) {
      if (pat.re.test(line)) {
        findings.push({
          severity: 'P0',
          rule: 'ai-slop-fake-copy',
          file: filePath,
          line: lineNo,
          message: `检测到占位假文案或编造指标：${pat.label}`,
          fix: `请参考 products/${productId}/domain.md 替换为贴合业务的真实数据或清晰标明的空态说明。`,
          snippet: rawLine.trim().slice(0, 120),
        });
      }
    }

    // P0-4: 幽灵 CSS 变量（引用了 var(--xxx) 但未在基元+产品语义表中定义；放行 Radix 运行时布局变量 --radix-*）
    for (const m of line.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,|\))/g)) {
      const tok = m[1];
      if (!tokenPool.has(tok) && !tok.startsWith('--radix-')) {
        findings.push({
          severity: 'P0',
          rule: 'ghost-css-var',
          file: filePath,
          line: lineNo,
          message: `引用了当前产品档案「${productId}」中不存在的幽灵变量: ${tok}`,
          fix: `请从 products/${productId}/generated/semantic.css 或 01-primitives/primitives.css 中选取已注册变量。`,
          snippet: rawLine.trim().slice(0, 120),
        });
      }
    }

    // P0-5: 错版/非法 Tailwind 类名
    const invMatch = line.match(INVALID_TW_RE);
    if (invMatch) {
      findings.push({
        severity: 'P0',
        rule: 'invalid-tailwind-class',
        file: filePath,
        line: lineNo,
        message: `使用了无效或错版 Tailwind 类名: "${invMatch[1]}"`,
        fix: 'Tailwind v3 请使用 py-0.5 / shadow-sm 等标准类名。',
        snippet: rawLine.trim().slice(0, 120),
      });
    }

    // P0-6 采集：显式 Primary 主按钮计数
    if (/<Button\b[^>]*variant=["']default["']/.test(line) || /<button\b[^>]*bg-primary\b/.test(line)) {
      primaryButtonLines.push({ line: lineNo, snippet: rawLine.trim().slice(0, 120) });
    }

    // P1-1 采集：硬编码原始 Tailwind 色阶
    const twColors = line.match(HARDCODED_TW_COLOR_RE);
    if (twColors) {
      hardcodedColorHits.push({ line: lineNo, tokens: twColors, snippet: rawLine.trim().slice(0, 120) });
    }

    // P1-2 采集：非 SVG 内的裸十六进制颜色
    if (!inSvg && /(?:className|style)\s*=/.test(line)) {
      const hexes = line.match(/#[0-9a-fA-F]{6}\b/g);
      if (hexes) {
        rawHexHits.push({ line: lineNo, hexes, snippet: rawLine.trim().slice(0, 120) });
      }
    }

    if (/<\/svg>/i.test(line)) inSvg = false;
  });

  // 汇总多 Primary 按钮检查（超过 1 个即报 P0）
  if (primaryButtonLines.length > 1) {
    findings.push({
      severity: 'P0',
      rule: 'multi-primary-button',
      file: filePath,
      line: primaryButtonLines[1].line,
      message: `同一页面检测到 ${primaryButtonLines.length} 个显式 Primary 主按钮（位于行 ${primaryButtonLines.map((p) => p.line).join(', ')}），违反「单页唯一 Primary」铁律`,
      fix: '仅保留页面唯一核心动作使用 variant="default"，其余次要/辅助动作降级为 variant="outline" 或 "ghost"。',
      snippet: primaryButtonLines[1].snippet,
    });
  }

  // 汇总硬编码 Tailwind 色阶（P1）
  if (hardcodedColorHits.length > 0) {
    findings.push({
      severity: 'P1',
      rule: 'hardcoded-tailwind-color',
      file: filePath,
      line: hardcodedColorHits[0].line,
      message: `共发现 ${hardcodedColorHits.length} 行硬编码 Tailwind 原始色阶（如 ${hardcodedColorHits[0].tokens.slice(0, 3).join(', ')}），会破坏多产品一键换肤`,
      fix: '请替换为语义类名：bg-background / bg-card / bg-surface-subtle / text-foreground / text-muted-foreground / bg-primary / text-status-*-fg。',
      snippet: hardcodedColorHits[0].snippet,
    });
  }

  // 汇总非 SVG 裸 Hex 色值（P1）
  if (rawHexHits.length > 0) {
    findings.push({
      severity: 'P1',
      rule: 'raw-hex-color',
      file: filePath,
      line: rawHexHits[0].line,
      message: `发现 ${rawHexHits.length} 处内联裸十六进制色值（如 ${rawHexHits[0].hexes[0]}）`,
      fix: '请改用当前产品档案的语义 CSS 变量或 Tailwind 语义类名。',
      snippet: rawHexHits[0].snippet,
    });
  }

  // P0-7 / P0-8 / P1-4 / P1-8 / P1-9：交互活性、浮层定位、裸原生 select 与表单焦点外扩质检
  const jsxTags = extractJsxOpeningTags(content);
  const missingTransitionHits = [];
  const nativeSelectHits = [];
  const formFocusOffsetHits = [];

  for (const tag of jsxTags) {
    const { tagName, raw, line: tagLine } = tag;
    const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 120);

    // P0-7: 静态死交互（任意标签的 role="tab"，或带 aria-selected / aria-pressed / aria-expanded 的 <button> 缺少事件处理）
    const isTabRole = /\brole\s*=\s*(?:["']tab["']|\{\s*["']tab["']\s*\})/.test(raw);
    const isStatefulButton = tagName === 'button' && /\baria-(?:selected|pressed|expanded)\s*=/.test(raw);
    if ((isTabRole || isStatefulButton) && !/\bdisabled\b/.test(raw)) {
      const hasHandler =
        /\bon(?:Click|KeyDown|PointerDown|MouseDown|Change|MouseEnter|Focus)\s*=/.test(raw) ||
        /\{\s*\.\.\./.test(raw);
      if (!hasHandler) {
        findings.push({
          severity: 'P0',
          rule: 'dead-interactive-control',
          file: filePath,
          line: tagLine,
          message: '检测到带有 role="tab" / aria-selected / aria-pressed / aria-expanded 的静态死交互控件（缺少 onClick / onKeyDown 状态切换）',
          fix: '请绑定 React 状态与 onClick（Tab 列表需同时支持左右方向键切换），禁止输出不可点击的假交互控件。',
          snippet,
        });
      }
    }

    // P0-8: 下拉菜单未脱离文档流（role="menu" 缺少 absolute / fixed 定位）
    if (/\brole\s*=\s*(?:["']menu["']|\{\s*["']menu["']\s*\})/.test(raw)) {
      const isFloating =
        /\b(?:absolute|fixed)\b/.test(raw) ||
        /position\s*:\s*["'](?:absolute|fixed)["']/.test(raw);
      if (!isFloating) {
        findings.push({
          severity: 'P0',
          rule: 'non-floating-dropdown-menu',
          file: filePath,
          line: tagLine,
          message: '检测到 role="menu" 下拉菜单未使用 absolute / fixed 脱离文档流，展开时会挤动下方页面内容',
          fix: '请为下拉菜单容器添加 absolute left-0 right-0 top-full z-50（或 fixed），并配合 opacity / translate-y 做平滑过渡。',
          snippet,
        });
      }
    }

    // P1-8: 拦截裸写原生 <select>（样式不可控，弹出操作系统原生菜单）
    if (tagName === 'select' && !/\baria-hidden\s*=\s*(?:["']true["']|\{\s*true\s*\})/.test(raw) && !/\b(?:hidden|sr-only)\b/.test(raw)) {
      nativeSelectHits.push({ line: tagLine, snippet });
    }

    // P1-9: 拦截表单输入/选择控件误用焦点外扩（ring-offset-2 / outline-offset-2）
    const isFormTextOrSelectControl =
      tagName === 'textarea' ||
      tagName === 'select' ||
      tagName === 'ProductTextInput' ||
      tagName === 'ProductTextArea' ||
      tagName === 'ProductSelect' ||
      tagName === 'ProductCombobox' ||
      (tagName === 'input' && !/\btype\s*=\s*["'](?:checkbox|radio|range|hidden|submit|button|reset|file)["']/.test(raw));
    if (
      isFormTextOrSelectControl &&
      /\b(?:(?:focus(?:-visible)?|data-\[[^\]]+\]):)*(?:ring-offset-[1248]|outline-offset-[1248])\b/.test(raw)
    ) {
      formFocusOffsetHits.push({ line: tagLine, snippet });
    }

    // P1-4: 交互式 CTA 按钮/链接或可交互卡片缺失 transition 或 hover 态
    if ((tagName === 'a' || tagName === 'button') && /\bclassName\s*=/.test(raw)) {
      const looksLikeCta =
        /\bbg-primary\b/.test(raw) ||
        (/\brounded-(?:full|control|card|md|lg)\b/.test(raw) && /\b(?:px-|h-\d|h-button|h-control)\b/.test(raw));
      if (looksLikeCta) {
        const hasTransition = /\btransition(?:-[a-z]+)?\b/.test(raw);
        const hasHover = /\b(?:group-)?hover:/.test(raw);
        if (!hasTransition || !hasHover) {
          missingTransitionHits.push({
            line: tagLine,
            missing: [!hasTransition && 'transition-*', !hasHover && 'hover:*'].filter(Boolean).join(' / '),
            snippet,
          });
        }
      }
    } else if (tagName === 'article' && /\bclassName\s*=/.test(raw)) {
      const isInteractiveCard = /\b(?:cursor-pointer|group)\b/.test(raw) || /\bhover:/.test(raw);
      if (isInteractiveCard && !/\btransition(?:-[a-z]+)?\b/.test(raw)) {
        missingTransitionHits.push({
          line: tagLine,
          missing: 'transition-*',
          snippet,
        });
      }
    }
  }

  if (missingTransitionHits.length > 0) {
    findings.push({
      severity: 'P1',
      rule: 'missing-interactive-transition',
      file: filePath,
      line: missingTransitionHits[0].line,
      message: `发现 ${missingTransitionHits.length} 处交互按钮/CTA/卡片缺失过渡动效或悬停反馈（首处缺少 ${missingTransitionHits[0].missing}）`,
      fix: '请补充 transition-colors / transition-all + duration-fast/normal + ease-smooth 与 hover: 反馈态。',
      snippet: missingTransitionHits[0].snippet,
    });
  }

  if (nativeSelectHits.length > 0) {
    findings.push({
      severity: 'P1',
      rule: 'native-select-element',
      file: filePath,
      line: nativeSelectHits[0].line,
      message: `检测到 ${nativeSelectHits.length} 处裸写原生 <select> 元素，操作系统原生下拉菜单样式不可控且与产品设计体系割裂`,
      fix: '请改用组件库基于 @radix-ui/react-select 封装的自绘可控组件 ProductSelect（统一圆角浮层、4px 间距与 hover:bg-surface-hover）。',
      snippet: nativeSelectHits[0].snippet,
    });
  }

  if (formFocusOffsetHits.length > 0) {
    findings.push({
      severity: 'P1',
      rule: 'form-control-focus-offset',
      file: filePath,
      line: formFocusOffsetHits[0].line,
      message: `检测到 ${formFocusOffsetHits.length} 处表单输入/选择控件误用焦点外扩（ring-offset-* / outline-offset-*），会产生白缝“游泳圈”`,
      fix: '表单输入/选择类控件请使用 0 间距紧贴融合焦点环 CONTROL_FOCUS_RING（focus:border-ring focus:ring-2 focus:ring-ring/20 focus:ring-offset-0）。',
      snippet: formFocusOffsetHits[0].snippet,
    });
  }

  // P1-5：通用交互原语门禁（基于 source/interactions.json 的 bySection/summary 实测结果，不限单一标签或区块）
  const hasCompoundLinkage = Boolean(
    interactionsExp && (interactionsExp.hasContainerChildLinkage || interactionsExp.hasCardCompoundHover)
  );
  if (hasCompoundLinkage) {
    const missingCompoundHits = [];
    // 覆盖 <article> 以及显式带 rounded-card 的 <div> / <li> 卡片容器
    const containerRe = /<(article|div|li)\b([^>]*)>([\s\S]*?)<\/\1>/g;
    let cm;
    while ((cm = containerRe.exec(content)) !== null) {
      const tag = cm[1];
      const attrs = cm[2] || '';
      const body = cm[3] || '';
      if (tag !== 'article' && !/\brounded-card\b/.test(attrs)) continue;
      // 跳过包裹多个子卡片的外层容器
      if (/<article\b/.test(body)) continue;
      const hasCtaInside = /<(?:a|button|Button)\b/.test(body);
      if (!hasCtaInside) continue;
      const hasGroup = /\bgroup(?:\/[a-zA-Z0-9_-]+)?\b/.test(attrs);
      const hasContainerHover = /\bhover:(?:border-|ring-|shadow-|outline-|bg-)/.test(attrs);
      const hasGroupHoverChild = /\bgroup-hover(?:\/[a-zA-Z0-9_-]+)?:/.test(body);
      if (!hasGroup || !hasContainerHover || !hasGroupHoverChild) {
        const lineNo = content.slice(0, cm.index).split(/\r?\n/).length;
        const missingParts = [
          !hasGroup && '容器 group',
          !hasContainerHover && '容器 hover: 反馈',
          !hasGroupHoverChild && '子元素 group-hover: 联动',
        ].filter(Boolean);
        missingCompoundHits.push({
          line: lineNo,
          missing: missingParts.join(' / '),
          snippet: `<${tag}${attrs}>`.replace(/\s+/g, ' ').trim().slice(0, 120),
        });
      }
    }
    if (missingCompoundHits.length > 0) {
      findings.push({
        severity: 'P1',
        rule: 'missing-container-compound-hover',
        file: filePath,
        line: missingCompoundHits[0].line,
        message: `源站实测存在容器-子元素复合 Hover 联动，但发现 ${missingCompoundHits.length} 处含 CTA 的卡片/列表容器缺失父子联动（首处缺少 ${missingCompoundHits[0].missing}）`,
        fix: `请参照 products/${productId}/source/interactions.json 的 bySection 实测契约，为容器添加 group + transition-* + hover: 反馈，并为子控件/图标补充 group-hover: 联动与 hover: 态。`,
        snippet: missingCompoundHits[0].snippet,
      });
    }
  }

  // P1-6：当源站实测表格数据行存在 Hover 高亮时，校验 <tbody> 内 <tr> 是否具备 hover: 反馈
  if (interactionsExp && interactionsExp.hasTableRowHover && /<tbody\b/.test(content)) {
    const tbodyBlocks = content.match(/<tbody\b[\s\S]*?<\/tbody>/g) || [];
    const missingRowHoverLine = (() => {
      for (const tb of tbodyBlocks) {
        if (/<tr\b/.test(tb) && !/<tr\b[^>]*hover:/.test(tb)) {
          const idx = content.indexOf(tb);
          return idx >= 0 ? content.slice(0, idx).split(/\r?\n/).length : 1;
        }
      }
      return null;
    })();
    if (missingRowHoverLine !== null) {
      findings.push({
        severity: 'P1',
        rule: 'missing-table-row-hover',
        file: filePath,
        line: missingRowHoverLine,
        message: '源站实测表格数据行存在 Hover 高亮，但检测到 <tbody> 中的 <tr> 缺少 hover: 行反馈',
        fix: '请为数据表格行 <tr> 补充 transition-colors duration-fast hover:bg-surface-subtle。',
        snippet: '<tbody> ... <tr>',
      });
    }
  }

  // P1-7：当源站实测输入控件存在 Focus 态时，校验原生 <input>/<textarea>/<select> 是否具备 focus 反馈
  if (interactionsExp && interactionsExp.hasInputFocus) {
    const missingFocusInput = jsxTags.find(
      (t) =>
        (t.tagName === 'input' || t.tagName === 'textarea' || t.tagName === 'select') &&
        !/type\s*=\s*["']hidden["']/.test(t.raw) &&
        /\bclassName\s*=/.test(t.raw) &&
        !/\bfocus(?:-visible)?:/.test(t.raw)
    );
    if (missingFocusInput) {
      findings.push({
        severity: 'P1',
        rule: 'missing-input-focus-ring',
        file: filePath,
        line: missingFocusInput.line,
        message: `源站实测输入控件存在 Focus 高亮态，但 <${missingFocusInput.tagName}> 缺少 focus:/focus-visible: 反馈`,
        fix: '请为输入控件补充 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus:border-primary。',
        snippet: missingFocusInput.raw.replace(/\s+/g, ' ').trim().slice(0, 120),
      });
    }
  }

  // P1-3：数据列表/表格页四态提醒（检查是否包含 Skeleton 或 Empty）
  const looksLikeDataPage = /<(?:Table|DataTableShell|ExpandableDataTable|GenericExpandableTable)\b/.test(content);
  if (looksLikeDataPage) {
    const hasEmpty = /(?:EmptyStateCard|Empty\b|暂无|无匹配|empty)/i.test(content);
    const hasLoading = /(?:Skeleton|isLoading|loading)/i.test(content);
    if (!hasEmpty || !hasLoading) {
      const missing = [!hasLoading && '加载骨架屏(Skeleton/isLoading)', !hasEmpty && '空状态(Empty)'].filter(Boolean).join('、');
      findings.push({
        severity: 'P1',
        rule: 'missing-async-states',
        file: filePath,
        line: 1,
        message: `检测到数据表格页面可能缺少：${missing}`,
        fix: '请参照 core/craft/async-states.md 补齐 1:1 骨架屏与带次要重置按钮的空状态分支。',
        snippet: '(全文件结构检查)',
      });
    }
  }

  // P1-4：默认语言一致性检查（英文产品档案默认输出英文文案，除非显式传 --locale 覆盖）
  if (effectiveLocale && /^en\b/i.test(effectiveLocale)) {
    const totalCjkChars = cjkUiHits.reduce((sum, h) => sum + h.count, 0);
    if (totalCjkChars >= 6 && cjkUiHits.length > 0) {
      findings.push({
        severity: 'P1',
        rule: 'locale-mismatch',
        file: filePath,
        line: cjkUiHits[0].lineNo,
        message: `产品档案「${productId}」默认语言为 ${effectiveLocale}，但检测到页面包含 ${totalCjkChars} 个中文字符（易与英文壳层产生中英割裂）`,
        fix: '新生成页面默认应跟随源站语言使用英文界面文案；若用户明确指定生成中文页面，可在质检时传入 --locale zh-CN 显式豁免。',
        snippet: cjkUiHits[0].snippet,
      });
    }
  }

  const p0Count = findings.filter((f) => f.severity === 'P0').length;
  const p1Count = findings.filter((f) => f.severity === 'P1').length;

  return {
    file: filePath,
    productId,
    verdict: p0Count > 0 ? 'BLOCKED' : p1Count > 0 ? 'WARN' : 'PASS',
    p0Count,
    p1Count,
    findings,
  };
}

function collectTargetFiles(targetPath) {
  const abs = path.resolve(process.cwd(), targetPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`找不到目标路径: ${targetPath}`);
  }
  const stat = fs.statSync(abs);
  if (stat.isFile()) return [abs];

  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', 'dist', 'storybook-static'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(tsx|jsx|html)$/i.test(entry.name)) files.push(full);
    }
  };
  walk(abs);
  return files.sort();
}

function verifyTarget(targetPath, { productId = 'moark', repoRoot = REPO_ROOT, locale = null } = {}) {
  const files = collectTargetFiles(targetPath);
  const allowedTokens = loadAllowedTokens(productId, repoRoot);
  const interactionExpectations = loadProductInteractionExpectations(productId, repoRoot);
  const effectiveLocale = locale || loadProductDefaultLocale(productId, repoRoot);
  const results = files.map((f) => {
    const content = fs.readFileSync(f, 'utf8');
    return verifyPageContent(content, {
      filePath: path.relative(process.cwd(), f) || f,
      productId,
      allowedTokens,
      interactionExpectations,
      locale: effectiveLocale,
    });
  });

  const totalP0 = results.reduce((s, r) => s + r.p0Count, 0);
  const totalP1 = results.reduce((s, r) => s + r.p1Count, 0);
  return {
    productId,
    filesChecked: results.length,
    verdict: totalP0 > 0 ? 'BLOCKED' : totalP1 > 0 ? 'WARN' : 'PASS',
    totalP0,
    totalP1,
    results,
  };
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
      console.log(`
🛡️ MDSS Verify Page — 页面级自动质检员

用法:
  node scripts/verify-page.js <文件或目录> [--product <id>] [--json] [--strict]

说明:
  - 发现 P0（红牌）阻断项以退出码 1 结束；
  - 加上 --strict 时，存在 P1（黄牌）建议项也以退出码 1 结束。
`);
      process.exit(0);
    }

    let productId = 'moark';
    let localeOverride = null;
    let asJson = false;
    let strict = false;
    let renderCheck = false;
    let snapshotId = null;
    let renderState = 'rest';
    let renderExport = null;
    let target = null;

    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--product' || args[i] === '-p') {
        productId = args[++i];
      } else if (args[i] === '--locale') {
        localeOverride = args[++i];
      } else if (args[i] === '--json') {
        asJson = true;
      } else if (args[i] === '--strict') {
        strict = true;
      } else if (args[i] === '--render') {
        renderCheck = true;
      } else if (args[i] === '--snapshot' || args[i] === '-s') {
        snapshotId = args[++i];
      } else if (args[i] === '--state') {
        renderState = args[++i];
      } else if (args[i] === '--export') {
        renderExport = args[++i];
      } else if (!args[i].startsWith('-')) {
        target = args[i];
      }
    }

    if (!target) {
      throw new Error('请指定待质检的页面文件或目录路径');
    }

    const report = verifyTarget(target, { productId, locale: localeOverride });
    if (asJson && !renderCheck) {
      console.log(JSON.stringify(report, null, 2));
    } else if (!asJson) {
      console.log(`\n🛡️ MDSS 页面质检报告 | 产品档案: ${report.productId} | 扫描文件: ${report.filesChecked}`);
      console.log('====================================================');
      for (const r of report.results) {
        const icon = r.verdict === 'PASS' ? '✅' : r.verdict === 'WARN' ? '⚠️' : '❌';
        console.log(`${icon} [${r.verdict}] ${r.file} (P0: ${r.p0Count}, P1: ${r.p1Count})`);
        for (const f of r.findings) {
          console.log(`   - [${f.severity}:${f.rule}] L${f.line}: ${f.message}`);
          console.log(`     片段: ${f.snippet}`);
          console.log(`     修复: ${f.fix}`);
        }
      }
      console.log('====================================================');
      console.log(`🏁 总评: ${report.verdict} (P0 红牌: ${report.totalP0}, P1 黄牌: ${report.totalP1})\n`);
    }

    let failed = report.totalP0 > 0 || (strict && report.totalP1 > 0);

    if (renderCheck) {
      if (!snapshotId) {
        throw new Error('开启 --render 时必须同时指定 --snapshot <snapshot-id>');
      }
      const { spawnSync } = require('child_process');
      const renderScript = path.join(__dirname, 'verify-render.js');
      const rArgs = [renderScript, target, '--product', productId, '--snapshot', snapshotId, '--state', renderState];
      if (renderExport) rArgs.push('--export', renderExport);
      if (asJson) rArgs.push('--json');
      const rRes = spawnSync(process.execPath, rArgs, { encoding: 'utf8', stdio: asJson ? 'pipe' : 'inherit' });
      if (asJson) {
        let renderReport = null;
        try {
          renderReport = JSON.parse(rRes.stdout || '{}');
        } catch {
          renderReport = { error: rRes.stderr || 'verify-render 输出解析失败' };
        }
        console.log(JSON.stringify({ static: report, render: renderReport }, null, 2));
      }
      if (rRes.status !== 0) failed = true;
    }

    if (failed) {
      process.exit(1);
    }
  } catch (err) {
    console.error(`❌ 质检执行失败: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  loadAllowedTokens,
  verifyPageContent,
  verifyTarget,
};

#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsRoot = path.join(repositoryRoot, 'src/crates/contracts/product-domains/src/miniapp/builtin/assets');
const appearancePath = path.join(
  repositoryRoot,
  'src/crates/contracts/product-domains/src/miniapp/generated/default_appearance_style.html',
);
const themeJsonPath = path.join(
  repositoryRoot,
  'src/apps/mobile/ai-messenger/theme/openbitfun.json',
);
const outputPath = path.join(
  repositoryRoot,
  'src/apps/mobile/ai-messenger/domain/builtin-miniapps.generated.ts',
);

const BUILTIN_DIRS = ['gomoku', 'regex-playground', 'divination'];

const ALLOWED_STORAGE_KEYS = {
  'builtin-gomoku': ['stats'],
  'builtin-regex-playground': ['regex-state'],
  'builtin-daily-divination': ['lastReading'],
};

function escapeInlineScript(script) {
  return script.replace(/<\/script/gi, '<\\/script');
}

function buildAppShimScript() {
  return `<script>
(function () {
  var nextId = 1;
  var pending = new Map();
  var localeListeners = [];
  var currentLocale = typeof window.__miniappLocale === 'string' && window.__miniappLocale
    ? window.__miniappLocale
    : 'zh-CN';

  function callHost(method, params) {
    return new Promise(function (resolve, reject) {
      var id = 'req-' + (nextId++);
      pending.set(id, { resolve: resolve, reject: reject });
      window.parent.postMessage({ jsonrpc: '2.0', id: id, method: method, params: params || {} }, '*');
    });
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'openbitfun:event') {
      if (data.event === 'localeChange' && data.payload && typeof data.payload.locale === 'string') {
        currentLocale = data.payload.locale;
        window.app.locale = currentLocale;
        localeListeners.forEach(function (fn) {
          try { fn(currentLocale); } catch (_e) {}
        });
      }
      return;
    }
    if (data.type === 'openbitfun:theme') {
      if (typeof data.scheme === 'string') {
        document.documentElement.setAttribute('data-openbitfun-appearance-mode', data.scheme);
      }
      if (typeof data.css === 'string') {
        var styleEl = document.getElementById('openbitfun-host-theme');
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = 'openbitfun-host-theme';
          document.head.appendChild(styleEl);
        }
        styleEl.textContent = data.css;
      }
      return;
    }
    if (typeof data.id === 'string' && pending.has(data.id)) {
      var waiter = pending.get(data.id);
      pending.delete(data.id);
      if (data.error && typeof data.error.message === 'string') {
        waiter.reject(new Error(data.error.message));
      } else {
        waiter.resolve(data.result === undefined ? null : data.result);
      }
    }
  });

  window.app = {
    locale: currentLocale,
    onLocaleChange: function (cb) {
      if (typeof cb === 'function') localeListeners.push(cb);
    },
    storage: {
      get: function (key) { return callHost('storage.get', { key: key }); },
      set: function (key, value) { return callHost('storage.set', { key: key, value: value }); }
    },
    clipboard: {
      writeText: function (text) { return callHost('clipboard.writeText', { text: String(text || '') }); }
    }
  };
})();
</script>`;
}

const SAFE_AREA_RULES = {
  gomoku: `
html, body { height: 100%; }
body {
  box-sizing: border-box;
  padding-top: calc(var(--openbitfun-safe-top, 0px) + 52px);
  padding-bottom: var(--openbitfun-safe-bottom, 0px);
  background: var(--openbitfun-bg);
}
.gomoku { height: 100%; }
`,
  'regex-playground': `
html, body { height: 100%; }
.rx {
  min-height: 100%;
  padding-top: calc(var(--openbitfun-safe-top, 0px) + 52px);
  padding-bottom: var(--openbitfun-safe-bottom, 0px);
}
.rx .topbar { top: 0; }
`,
  divination: `
html, body { height: 100%; }
.div-app {
  height: 100%;
  padding-top: calc(var(--openbitfun-safe-top, 0px) + 52px);
  padding-bottom: var(--openbitfun-safe-bottom, 0px);
}
`,
};

function assembleInnerHtml(dirName, appearanceStyle) {
  const dir = path.join(assetsRoot, dirName);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  const rawHtml = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(dir, 'style.css'), 'utf8');
  const uiJs = fs.readFileSync(path.join(dir, 'ui.js'), 'utf8');

  const safeAreaRule = SAFE_AREA_RULES[dirName] ?? `
html, body { height: 100%; }
body {
  box-sizing: border-box;
  padding-top: calc(var(--openbitfun-safe-top, 0px) + 52px);
  padding-bottom: var(--openbitfun-safe-bottom, 0px);
}
`;

  const headInject = `${appearanceStyle}\n<style>\n${styleCss}\n${safeAreaRule}\n</style>`;
  const bodyInject = `${buildAppShimScript()}\n<script>\n${escapeInlineScript(uiJs)}\n</script>`;

  let html = rawHtml;
  if (html.includes('</head>')) {
    html = html.replace('</head>', `${headInject}\n</head>`);
  } else {
    html = `${headInject}\n${html}`;
  }
  if (html.includes('</body>')) {
    html = html.replace('</body>', `${bodyInject}\n</body>`);
  } else {
    html = `${html}\n${bodyInject}`;
  }

  const zh = meta.i18n?.locales?.['zh-CN'] ?? {};
  const en = meta.i18n?.locales?.['en-US'] ?? {};
  return {
    id: meta.id,
    kind: 'builtin',
    name: zh.name || meta.name,
    description: zh.description || meta.description,
    enName: en.name || meta.name,
    enDescription: en.description || meta.description,
    tags: Array.isArray(zh.tags) ? zh.tags : (meta.tags ?? []),
    allowedStorageKeys: ALLOWED_STORAGE_KEYS[meta.id] ?? [],
    html,
  };
}

if (!fs.existsSync(appearancePath)) {
  console.error(`Missing ${path.relative(repositoryRoot, appearancePath)}. Run node scripts/generate-miniapp-appearance-contract.mjs first.`);
  process.exit(1);
}

const appearanceStyle = fs.readFileSync(appearancePath, 'utf8').trim();
const themeConfig = JSON.parse(fs.readFileSync(themeJsonPath, 'utf8'));
const lightVars = themeConfig.cssVars?.light ?? {};
const darkVars = themeConfig.cssVars?.dark ?? {};
const themeStatic = themeConfig.cssVars?.theme ?? {};

function projectMiniAppVars(vars) {
  const get = (k) => vars[k] ?? themeStatic[k] ?? '';
  return {
    bg: get('background'),
    bgSecondary: get('card'),
    bgTertiary: get('secondary'),
    bgElevated: get('popover'),
    text: get('foreground'),
    textSecondary: get('muted-foreground'),
    textMuted: get('muted-foreground'),
    textOnAccent: get('primary-foreground'),
    accent: get('obf-link'),
    accentHover: get('ring'),
    accentSecondary: get('obf-brand-dot'),
    success: get('obf-success'),
    warning: get('obf-warning-ink'),
    error: get('destructive'),
    info: get('obf-link'),
    border: get('border'),
    borderSubtle: get('border'),
    elementBg: get('secondary'),
    elementHover: get('accent'),
    focusRing: get('ring'),
    link: get('obf-link'),
    fieldBg: get('card'),
    fieldBorder: get('input'),
    fieldBorderFocus: get('ring'),
  };
}

const themeTokens = {
  light: projectMiniAppVars(lightVars),
  dark: projectMiniAppVars(darkVars),
};

const entries = BUILTIN_DIRS.map(dir => assembleInnerHtml(dir, appearanceStyle));

const fileContent = `// Generated by scripts/build-miniapps.mjs — do not edit manually.
export interface BuiltinMiniAppBundle {
  id: string;
  kind: "builtin";
  name: string;
  description: string;
  enName: string;
  enDescription: string;
  tags: string[];
  allowedStorageKeys: string[];
  html: string;
}

export interface MiniAppThemePalette {
  bg: string;
  bgSecondary: string;
  bgTertiary: string;
  bgElevated: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  textOnAccent: string;
  accent: string;
  accentHover: string;
  accentSecondary: string;
  success: string;
  warning: string;
  error: string;
  info: string;
  border: string;
  borderSubtle: string;
  elementBg: string;
  elementHover: string;
  focusRing: string;
  link: string;
  fieldBg: string;
  fieldBorder: string;
  fieldBorderFocus: string;
}

export const MINIAPP_THEME_TOKENS: Record<"light" | "dark", MiniAppThemePalette> = ${JSON.stringify(themeTokens, null, 2)};

export const BUILTIN_MINIAPPS: readonly BuiltinMiniAppBundle[] = ${JSON.stringify(entries, null, 2)};
`;

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, fileContent, 'utf8');
console.log(`[build-miniapps] Wrote ${path.relative(repositoryRoot, outputPath)} (${entries.length} built-in app(s)).`);

// tokens.js — 团队面板的设计令牌（design tokens）。
// 参考 ds-bot@0.4.6 的 --bt-* 体系：墨色三级、线条三级、圆角四档、字号六档，
// 全部走 CSS 变量，深浅主题由宿主变量派生，不写死颜色。
//
// 为什么要有这张表（实测本插件改前状态）：
//   字号 11 种（含 10.8px、10.5px 这种随手调的值）、圆角 12 种（含 5/7/9/11/14px 无意义值）、
//   硬编码 hex 24 种。视觉噪音主要来自「四种灰 + 五种小字号」混排，层级出不来。
// 现在：字号 6 档、圆角 4 档、墨色 3 级、线条 3 级。

/** 字号：正文 12，卡片标题 13，面板标题 14；辅助 11，徽标 10，页面级标题 15。 */
export const FS = {
  page: '15px',   // 面板大标题
  head: '14px',   // 分区标题
  title: '13px',  // 成员卡角色名
  body: '12px',   // 正文 / 按钮 / 输入
  sub: '11px',    // 次要信息、说明
  badge: '10px',  // 徽标、角标
};

/** 圆角：胶囊 999 / 卡片 12 / 控件 8 / 小徽标 5。 */
export const RADIUS = {
  pill: '999px',
  card: '12px',
  control: '8px',
  badge: '5px',
};

/** 间距：4 的倍数。 */
export const GAP = { xs: '4px', sm: '6px', md: '8px', lg: '12px', xl: '16px' };

/**
 * 注入 CSS 变量。墨色/线条从宿主 --dsw-alias-* 派生（这样宿主换主题我们跟着变），
 * 语义色（成功/警告/危险）用固定值——宿主没给这几个，自己定一档保证可读。
 * 必须在面板首次渲染前调用一次。
 */
export const TOKEN_CSS = `
.agiep-root, [data-agiep-panel] {
  /* 墨色三级：主 / 次要 / 辅助 —— 卡片里所有灰字只用这三档 */
  --ag-ink: var(--dsw-alias-label-primary, #141414);
  --ag-ink-2: var(--dsw-alias-label-secondary, rgba(20, 20, 20, .6));
  --ag-ink-3: var(--dsw-alias-label-tertiary, rgba(20, 20, 20, .36));
  /* 表面两层 */
  --ag-surface: var(--dsw-alias-bg-layer-2, #fff);
  --ag-surface-2: var(--dsw-alias-bg-layer-1, #f7f7f7);
  /* 线条三级：常规 / 强调 / 弱 */
  --ag-line: color-mix(in srgb, var(--ag-ink) 8%, transparent);
  --ag-line-2: color-mix(in srgb, var(--ag-ink) 15%, transparent);
  --ag-line-weak: color-mix(in srgb, var(--ag-ink) 10%, transparent);
  /* 语义色：宿主没给这几个，固定一档 */
  --ag-accent: var(--dsw-alias-brand-primary, #4d6bfe);
  --ag-green: #00c972;
  --ag-warn: #8a5a00;
  --ag-danger: #e02135;
  /* 字号与圆角 */
  --ag-fs-page: ${FS.page}; --ag-fs-head: ${FS.head}; --ag-fs-title: ${FS.title};
  --ag-fs-body: ${FS.body}; --ag-fs-sub: ${FS.sub}; --ag-fs-badge: ${FS.badge};
  --ag-r-pill: ${RADIUS.pill}; --ag-r-card: ${RADIUS.card};
  --ag-r-control: ${RADIUS.control}; --ag-r-badge: ${RADIUS.badge};
}
`;

/** 只在浏览器注入一次。 */
export function installTokens() {
  try {
    if (typeof document === 'undefined') return;
    if (document.getElementById('agiep-tokens')) return;
    const el = document.createElement('style');
    el.id = 'agiep-tokens';
    el.textContent = TOKEN_CSS;
    document.head.appendChild(el);
  } catch { /* 注入失败不影响功能，只是退回硬编码色 */ }
}

// scope.js — 记忆条目的「归属」：公共 / 团队
// 2026-12-18 晚用户明确：非团队记忆放公共，不按对话区分；memory 只记值得跨项目复用的方法、项目事实与用户偏好，不记隐私。
// 归属只有两种：global（公共，所有会话可见）、team:<id>（只对本团队）。旧数据里的 session:<sid> 一律按公共处理（读取时兼容）。
// 存储不落在向量库 schema 上（改 schema 要重建集合），而是旁边一个 scopes.json：{ map: { "<entryId>": "<scope>" } }。
// map 里没有的条目 = global（历史种子全部按公共处理）。

const RE_SCOPE = /^(global|team:[\w.@-]{1,80}|session:[\w.@-]{1,80})$/;

/** 归一化：空/未知一律当 global；旧 session:<sid> 不再按对话区分，也归 public。 */
export function normScope(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return 'global';
  if (s === '(global)') return 'global';
  if (!RE_SCOPE.test(s)) return 'global';
  if (s.indexOf('session:') === 0) return 'global';
  return s;
}

/** 一个调用者能看见哪些 scope：公共 + 所属团队（多个队都算）。不再按会话隔离，sid 不进入可见范围。 */
export function scopesFor(sid, teamId) {
  const out = ['global'];
  // 同一会话可能同时在多个队（真实数据里负责人同时在两个队）：每个队都要算进可见范围，
  // 否则只按第一个队算，第二个队的记忆永远检索不到。
  for (const one of (Array.isArray(teamId) ? teamId : [teamId])) {
    const t = String(one || '').trim().replace(/^team:/, '');
    if (t && out.indexOf('team:' + t) < 0) out.push('team:' + t);
  }
  return out;
}

export function scopeVisible(scope, allowed) {
  const sc = normScope(scope);
  return Array.isArray(allowed) && allowed.indexOf(sc) >= 0;
}

/** 给条目挂上 scope 并按可见范围过滤（顺序保持）。id 可能是数字，map 的键统一按字符串比。 */
export function filterByScope(items, map, allowed) {
  const m = map || {};
  const out = [];
  for (const it of items || []) {
    if (!it) continue;
    const sc = normScope(m[String(it.id)]);
    if (scopeVisible(sc, allowed)) out.push(Object.assign({}, it, { scope: sc }));
  }
  return out;
}

/** 面板/工具里给人看的短标签。 */
export function scopeLabel(scope) {
  const sc = normScope(scope);
  if (sc === 'global') return '公共';
  if (sc.indexOf('team:') === 0) return '团队';
  return '公共';
}

/** 工具参数 scope（'global' | 'team'；旧 'session' 兼容为公共）→ 具体 scope 串。
 *  不传时：单团队→本团队；普通对话/多团队→公共（不再按会话区分）。 */
export function scopeFromArg(arg, sid, teamId) {
  const a = String(arg == null ? '' : arg).trim();
  const teams = (Array.isArray(teamId) ? teamId : [teamId])
    .map(function (x) { return String(x || '').trim().replace(/^team:/, '') })
    .filter(Boolean);
  if (a === 'global') return 'global';
  if (a === 'session') return 'global';   // 旧参数兼容：不再按对话区分
  if (a === 'team') return teams.length ? 'team:' + teams[0] : 'global';
  if (a) return normScope(a);
  // 未显式传 scope：单团队默认本团队；普通对话/多团队默认公共。
  // 多团队会话要给某个队写记忆，必须显式 scope:'team' + teamId（写在 index.js 校验）。
  if (teams.length === 1) return 'team:' + teams[0];
  return 'global';
}

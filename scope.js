// scope.js — 记忆条目的「归属」：公共 / 项目 / 团队
// 2026-12-31 按调研的成熟记忆插件（sage-mem 的 project 类、dsh-mnemon 的项目档案）补项目层：
// global（公共，真正跨项目通用）、project:<hash>（当前工作目录，只在同项目可见）、team:<id>（只对本团队）。
// 无团队会话默认写当前项目，不再把插件/项目的局部细节写进公共；旧 session:<sid> 一律按公共处理（读取兼容）。
// 存储不落在向量库 schema 上（改 schema 要重建集合），而是旁边一个 scopes.json：{ map: { "<entryId>": "<scope>" } }。
// map 里没有的条目 = global（历史种子全部按公共处理）。

import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const RE_SCOPE = /^(global|project:[\w.-]{1,80}|team:[\w.@-]{1,80}|session:[\w.@-]{1,80})$/;

/** 会话工作目录 → 项目归属。同一路径归一化后稳定（Windows 不区分大小写，盘符/斜杠统一）；不存路径本身。 */
export function projectScopeOf(cwd) {
  let p = String(cwd == null ? '' : cwd).trim();
  if (!p) return '';
  try { p = resolve(p); } catch { /* 非法路径按原串算 */ }
  if (process.platform === 'win32') p = p.replace(/\\/g, '/').toLowerCase();
  return 'project:' + createHash('sha1').update(p).digest('hex').slice(0, 12);
}

/** 归一化：空/未知一律当 global；旧 session:<sid> 不再按对话区分，也归 public。 */
export function normScope(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return 'global';
  if (s === '(global)') return 'global';
  if (!RE_SCOPE.test(s)) return 'global';
  if (s.indexOf('session:') === 0) return 'global';
  return s;
}

/** 一个调用者能看见哪些 scope：公共 + 当前项目 + 所属团队（多个队都算）。 */
export function scopesFor(sid, teamId, projectScope) {
  const out = ['global'];
  const proj = String(projectScope || '').trim();
  if (/^project:[\w.-]{1,80}$/.test(proj)) out.push(proj);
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
  if (sc.indexOf('project:') === 0) return '项目';
  if (sc.indexOf('team:') === 0) return '团队';
  return '公共';
}

/** 工具参数 scope（'global' | 'project' | 'team'；旧 'session' 兼容为公共）→ 具体 scope 串。
 *  不传时：单团队→本团队；其余→当前项目（有工作目录时，只在同项目可见）；没有项目才公共。 */
export function scopeFromArg(arg, sid, teamId, projectScope) {
  const proj = String(projectScope || '').trim();
  const hasProj = /^project:[\w.-]{1,80}$/.test(proj);
  const a = String(arg == null ? '' : arg).trim();
  const teams = (Array.isArray(teamId) ? teamId : [teamId])
    .map(function (x) { return String(x || '').trim().replace(/^team:/, '') })
    .filter(Boolean);
  if (a === 'global') return 'global';
  if (a === 'session') return 'global';   // 旧参数兼容：不再按对话区分
  if (a === 'team') return teams.length ? 'team:' + teams[0] : 'global';
  if (a === 'project' || a === 'workspace') return hasProj ? proj : 'global';
  if (a) return normScope(a);
  // 未显式传 scope：单团队默认本团队；普通对话/多团队默认公共。
  // 多团队会话要给某个队写记忆，必须显式 scope:'team' + teamId（写在 index.js 校验）。
  if (teams.length === 1) return 'team:' + teams[0];
  if (hasProj) return proj;
  return 'global';
}

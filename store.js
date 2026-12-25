// store.js — 本地经验库：一个 JSON 文件 + 关键词打分，零依赖、离线可用
// 用途：没有 Zilliz / 没有 embedding key 的人也能装上就用（vectorMode = 'local'）
// 设计取舍：条目量级在几千以内时，关键词匹配足够；要语义检索再切 cloud。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const dshHome = () => process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
/** 展开路径开头的 ~ / ~/：不同用户 home 目录不同，不能把 "~" 当普通目录名拼进路径。 */
export function expandHome(p) {
  const v = String(p == null ? '' : p).trim();
  if (!v) return '';
  if (v === '~') return os.homedir();
  if (v.startsWith('~/') || v.startsWith('~\\')) return path.join(os.homedir(), v.slice(2));
  return v;
}
/** 数据目录唯一解析：留空统一落 $DSH_HOME/agi-explore；配了则展开 ~ 后转绝对路径。 */
export function resolveDataDir(dataDir) {
  const v = expandHome(dataDir);
  return v ? path.resolve(v) : path.join(dshHome(), 'agi-explore');
}
const fileOf = (dataDir) => path.join(resolveDataDir(dataDir), 'experience.json');

function load(dataDir) {
  const f = fileOf(dataDir);
  let raw;
  try { raw = fs.readFileSync(f, 'utf8'); }
  catch { return { file: f, db: { version: 1, entries: [] } }; }   // 没文件 = 新库
  try { return { file: f, db: JSON.parse(raw) }; }
  catch {
    // 文件在、但解析不了：不能当空库接着跑——下一次 save 会把整库覆盖成只剩新条目。
    // 先把坏文件改名备份（同目录，可人工恢复），再返回空库让写入继续。
    try { fs.renameSync(f, f + '.corrupt-' + Date.now()); } catch { /* 备份失败不挡运行 */ }
    return { file: f, db: { version: 1, entries: [] } };
  }
}

function save(file, db) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 原子写（tmp + rename）：崩溃/断电不会留下半截 JSON；读回坏文件按空库继续时也不会再把整库覆盖掉。
  const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

/** 分词：拉丁按词，中文按二元字组——中文没有空格，整段当一个词会永远匹配不上。 */
const features = (s) => {
  const out = new Set();
  const parts = String(s || '').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9_]+/gu) || [];
  for (const w of parts) {
    if (/^[a-z0-9_]+$/.test(w)) { out.add(w); continue; }
    const chars = [...w];
    if (chars.length === 1) out.add(w);
    for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1]);
  }
  return out;
};

/** 单条文本的关键词得分（0–1）：命中词数/查询词数 + 精确子串加成；cloud 模式的混合打分也用它。 */
export function lexicalScore(query, text) {
  const q = [...features(query)];
  const qs = String(query || '').trim().toLowerCase();
  if (!q.length && !qs) return 0;
  const set = features(String(text || '').toLowerCase());
  let hit = 0;
  for (const t of q) if (set.has(t)) hit++;
  const base = q.length ? hit / q.length : 0;
  const bonus = qs && String(text).toLowerCase().includes(qs) ? 0.5 : 0;
  return Math.min(1, base + bonus);
}

/** 关键词打分：命中词数 / 查询词数，再加一个精确子串加成。 */
export function localSearch(query, k, dataDir) {
  const { db } = load(dataDir);
  const q = [...features(query)];
  const qs = String(query || '').trim().toLowerCase();
  if (!q.length && !qs) return [];
  const scored = db.entries.map((e) => {
    const set = features(e.text + ' ' + (e.tags || ''));
    let hit = 0;
    for (const t of q) if (set.has(t)) hit++;
    const base = q.length ? hit / q.length : 0;
    const bonus = qs && String(e.text).toLowerCase().includes(qs) ? 0.5 : 0;
    return { score: Math.min(1, base + bonus), e };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return scored.slice(0, k).map((x) => ({ text: x.e.text, tags: x.e.tags, at: x.e.at, score: Number(x.score.toFixed(3)) }));
}

/** 全部条目（写入前去重用）。 */
export function localEntries(dataDir) {
  return load(dataDir).db.entries.slice();
}

/** 条目上限：只留最新的 maxEntries 条，返回被删条数。 */
export function localPrune(dataDir, maxEntries) {
  const cap = Number(maxEntries) || 0;
  if (cap <= 0) return 0;
  const { file, db } = load(dataDir);
  if (db.entries.length <= cap) return 0;
  const when = (e) => { const t = Date.parse(String(e.updatedAt || e.at || '')); return Number.isFinite(t) ? t : 0 };
  // 按更新时间升序保留最后 cap 条。不能摊平成 id 集合再过滤：id 重复时集合会抹平条数，
  // 实际留下的可能超过 cap（旧实现：3 条里同 id 的两条写 cap=2，仍剩 3 条）。
  const keep = db.entries.slice().sort((a, b) => when(a) - when(b)).slice(-cap);
  const quota = new Map();
  for (const e of keep) quota.set(e, (quota.get(e) || 0) + 1);
  const left = [];
  for (const e of db.entries) {
    const n = quota.get(e) || 0;
    if (n > 0) { quota.set(e, n - 1); left.push(e); }
  }
  const removed = db.entries.length - left.length;
  db.entries = left;
  save(file, db);
  return removed;
}

let localSeq = 0;
export function localUpsert(text, tags, dataDir, vec) {
  const { file, db } = load(dataDir);
  // 主键不能让同一毫秒的两条写入重号（去重刷新、按 updatedAt 淘汰都按 id 找条目）
  localSeq = (localSeq + 1) % 1000;
  const id = Date.now() * 1000 + localSeq;
  const at = new Date().toISOString();
  const row = { id, text: String(text), tags: tags || '', at, updatedAt: at };
  if (Array.isArray(vec) && vec.length) row.vec = vec;
  db.entries.push(row);
  save(file, db);
  return id;
}

/** 又学到一条与旧条目等价的教训：不新增，只把旧条目的 updatedAt 刷新、复述次数 +1。 */
export function localRefresh(dataDir, id) {
  const { file, db } = load(dataDir);
  const e = db.entries.find((x) => String(x.id) === String(id));
  if (!e) return false;
  e.updatedAt = new Date().toISOString();
  e.relearns = (Number(e.relearns) || 0) + 1;
  save(file, db);
  return true;
}

export function localCount(dataDir) {
  return load(dataDir).db.entries.length;
}

/** 按 id 改一条（text / tags / vec 三样可选）：找不到就返回 null，调用方据此回 404 而不是假装成功。 */
export function localEdit(dataDir, id, patch) {
  const { file, db } = load(dataDir);
  const list = db.entries || (db.entries = []);
  const hit = list.filter((e) => String(e.id) === String(id))[0];
  if (!hit) return null;
  if (patch && typeof patch.text === 'string' && patch.text.trim()) hit.text = patch.text.trim();
  if (patch && typeof patch.tags === 'string') hit.tags = patch.tags.trim();
  if (patch && Array.isArray(patch.vec) && patch.vec.length) hit.vec = patch.vec;
  hit.updatedAt = new Date().toISOString();
  save(file, db);
  return Object.assign({}, hit);
}

/** 按 id 删一条：返回删掉的条数（0 = 本来就没有）。 */
export function localDelete(dataDir, id) {
  const { file, db } = load(dataDir);
  const list = db.entries || [];
  const left = list.filter((e) => String(e.id) !== String(id));
  const n = list.length - left.length;
  if (n) { db.entries = left; save(file, db); }
  return n;
}

// ── 条目归属（scope）：存在 experience.json 旁边的 scopes.json，不动 entries 结构 ──
const scopeFileOf = (dataDir) => path.join(resolveDataDir(dataDir), 'scopes.json');

/** 读 { map: {id: scope} }；文件坏了当空表（缺失 = global，不丢条目）。 */
export function readScopeMap(dataDir) {
  try {
    const j = JSON.parse(fs.readFileSync(scopeFileOf(dataDir), 'utf8'));
    return (j && j.map && typeof j.map === 'object') ? j.map : {};
  } catch { return {}; }
}

function saveScopeMap(dataDir, map) {
  const f = scopeFileOf(dataDir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ version: 1, map: map || {} }, null, 2) + '\n');
}

/** 写一条的归属；scope = global 时从表里删掉（默认即全局，别让表无限长）。 */
export function setScope(dataDir, id, scope) {
  const key = String(id == null ? '' : id);
  if (!key) return false;
  const map = readScopeMap(dataDir);
  if (!scope || scope === 'global') delete map[key];
  else map[key] = String(scope);
  saveScopeMap(dataDir, map);
  return true;
}

/** 删条目时一起删归属。 */
export function dropScope(dataDir, id) {
  const key = String(id == null ? '' : id);
  if (!key) return false;
  const map = readScopeMap(dataDir);
  if (!(key in map)) return false;
  delete map[key];
  saveScopeMap(dataDir, map);
  return true;
}

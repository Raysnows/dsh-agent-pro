// recall.js — 检索侧的纯函数（无 IO，可单测）。
// 参考成熟记忆插件的做法：混合权重（语义 + 关键词）、相似度下限、时间衰减、MMR 去冗余、
// 写入去重、结果打包成有长度上限的记忆块。全部纯函数，方便直接跑 node 验证。
// 最后更新：2026-12-09

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** 混合打分：weight = 语义权重，1-weight = 关键词权重。 */
export function hybridScore(semantic, lexical, weight) {
  const w = Math.min(1, Math.max(0, Number(weight) || 0));
  const s = Math.min(1, Math.max(0, Number(semantic) || 0));
  const l = Math.min(1, Math.max(0, Number(lexical) || 0));
  return w * s + (1 - w) * l;
}

/** 时间衰减：halfLifeDays<=0 表示不衰减；返回 0.5^(ageDays/halfLife)。 */
export function decayFactor(atISO, halfLifeDays, nowMs) {
  const hl = Number(halfLifeDays) || 0;
  if (hl <= 0) return 1;
  const t = Date.parse(String(atISO || ''));
  if (!Number.isFinite(t)) return 1;
  const ageDays = Math.max(0, ((nowMs === undefined ? Date.now() : nowMs) - t) / 86400000);
  return Math.pow(0.5, ageDays / hl);
}

/** 相似度下限：低于 floor 的直接丢掉（floor<=0 不过滤）。 */
export function applyFloor(items, floor) {
  const f = Number(floor) || 0;
  if (f <= 0) return items.slice();
  return items.filter((x) => Number(x.score) >= f);
}

/**
 * MMR 去冗余：在「相关」与「不像已选项」之间折中，避免返回五条同一个意思。
 * items: [{ score, vec?, text? }]；没有 vec 的项目按 text 归属处理（视为互不相似）。
 */
export function mmrSelect(items, lambda, k) {
  // lambda 不传/传了非数字时默认 0.7（与 Config 默认一致）。原来 Number(undefined)=NaN，
  // 每条 MMR 目标值都是 NaN，循环里一次都选不中，最后只返回 1 条——看起来像"只召回了一条"。
  const rawLam = Number(lambda);
  const lam = Math.min(1, Math.max(0, Number.isFinite(rawLam) ? rawLam : 0.7));
  if (lam >= 1 || items.length <= 1) return items.slice(0, k);
  const pool = items.slice();
  const picked = [];
  while (pool.length && picked.length < k) {
    let best = -Infinity, bestIdx = 0, bestScore = 0;
    for (let i = 0; i < pool.length; i++) {
      const it = pool[i];
      let maxSim = 0;
      for (const p of picked) {
        const sim = it.vec && p.vec ? cosine(it.vec, p.vec) : (String(it.text || '') === String(p.text || '') ? 1 : textSimilarity(it.text || '', p.text || ''));
        if (sim > maxSim) maxSim = sim;
      }
      const score = lam * (Number(it.score) || 0) - (1 - lam) * maxSim;
      if (score > best) { best = score; bestIdx = i; bestScore = score; }
    }
    const chosen = pool.splice(bestIdx, 1)[0];
    // 顺序由 MMR 目标决定，不等于相关性 score。把这次选中用的目标值一并带出去（mmr），
    // 否则返回的 score 列看起来是乱的：0.457 / 0.407 / 0.422——0.422 排在 0.407 后面像 bug，
    // 实际是去冗余把它压后了。score 的含义不动，只让顺序可解释。
    picked.push(Object.assign({}, chosen, { mmr: Number(best.toFixed(3)), rank: picked.length + 1 }));
    if (bestScore <= 0 && picked.length >= 1) break;
  }
  return picked;
}

/** 中文二元字组 + 拉丁词的特征集（与 store.js 的分词口径一致）。 */
export function featuresOf(s) {
  const out = new Set();
  const parts = String(s || '').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9_]+/gu) || [];
  for (const w of parts) {
    if (/^[a-z0-9_]+$/.test(w)) { out.add(w); continue; }
    const chars = [...w];
    if (chars.length === 1) out.add(w);
    for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1]);
  }
  return out;
}

/** 文本相似度（Jaccard）：local 模式没有向量，用它做写入去重。 */
export function textSimilarity(a, b) {
  const A = featuresOf(a), B = featuresOf(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

// ---- 字节安全截断（参考 ds-bot@0.4.6 src/host/handoff-budget.js，MIT）----
// 中文一个字占 3 个 UTF-8 字节：按字符数截会劈开多字节序列，输出尾部出现乱码。
// 按 UTF-8 字节截，且不劈 UTF-16 代理对（emoji）。
const nonNegative = (value, fallback = 0) => (
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
);

export function truncateUtf8Bytes(text, maxBytes, suffix = '…') {
  const str = String(text ?? '');
  if (maxBytes === Infinity) return str;
  const limit = Math.floor(nonNegative(maxBytes, 0));
  if (limit === 0 || str === '') return '';
  if (Buffer.byteLength(str, 'utf8') <= limit) return str;
  const tail = String(suffix ?? '');
  const tailBytes = Buffer.byteLength(tail, 'utf8');
  if (limit <= tailBytes) {
    let out = '';
    let used = 0;
    for (const ch of tail) {
      const size = Buffer.byteLength(ch, 'utf8');
      if (used + size > limit) break;
      out += ch;
      used += size;
    }
    return out;
  }
  const bodyBudget = limit - tailBytes;
  const scanEnd = Math.min(str.length, bodyBudget + 1);
  let cut = 0;
  let used = 0;
  while (cut < scanEnd) {
    const code = str.charCodeAt(cut);
    const isSurrogatePair = code >= 0xD800 && code <= 0xDBFF && cut + 1 < str.length
      && str.charCodeAt(cut + 1) >= 0xDC00 && str.charCodeAt(cut + 1) <= 0xDFFF;
    const step = isSurrogatePair ? 2 : 1;
    const charBytes = isSurrogatePair ? 4 : code <= 0x7F ? 1 : code <= 0x7FF ? 2 : 3;
    if (used + charBytes > bodyBudget) break;
    used += charBytes;
    cut += step;
  }
  return str.slice(0, cut) + tail;
}

/** 打包成有长度上限的记忆块：超了就截断，并说明被截了几条。 */
export function packBlock(items, maxChars, header, opts) {
  const opt = opts || {};
  const showScore = opt.showScore !== false;   // 默认保留（旧行为）；工具里关掉
  const showDate = opt.showDate === true;
  const cap = Number(maxChars) || 0;
  const head = header ? header + '\n' : '';
  // 上限是给「整块」的：标题、正文、末尾那句"还有 N 条"都要算进去。
  const budget = cap > 0 ? Math.max(0, cap - head.length) : 0;
  const note = (n) => (n ? '\n（还有 ' + n + ' 条因长度上限未列出）' : '');
  const lines = [];
  let used = 0;
  let dropped = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const tag = it.tags ? '[' + it.tags + '] ' : '';
    const score = !showScore || it.score === undefined ? '' : ' (score ' + Number(it.score).toFixed(3) + ')'
    const when = showDate && it.at ? ' · ' + String(it.at).slice(0, 10) : ''
    let line = (i + 1) + '. ' + tag + String(it.text || '').replace(/\s+/g, ' ') + when + score;
    // 每条都按「放得下 + 末尾还能附上丢弃说明」来判，不靠事后补
    const roomFor = (extra) => budget > 0 && used + line.length + note(extra).length > budget;
    if (roomFor(dropped)) {
      if (!lines.length) {
        // 第一条就超长：按句子边界截，没有边界才硬切，末尾标注「已截断」。
        // 边界必须落在后半段，否则会切在序号 "1." 或小数 "0.900" 上，把整条截成一个点。
        const MARK = '…（已截断）';
        const limit = Math.max(0, budget - MARK.length - note(1).length);
        if (limit <= 0) break;
        const floor = Math.floor(limit * 0.6);
        let cutAt = -1;
        for (const b of ['。', '；']) {
          const idx = line.lastIndexOf(b, limit);
          if (idx >= floor) { cutAt = idx + 1; break; }
        }
        if (cutAt < 0) {
          // 英文句号只在「后面是空格」时才算句子结束（避开 3.14、"1." 这种）
          const k = line.lastIndexOf('. ', limit);
          if (k >= floor) cutAt = k + 1;
        }
        if (cutAt < 0) {
          // 兜底：按 UTF-8 字节安全截（不劈多字节中文/代理对），预算也从字节换成同一口径
          line = truncateUtf8Bytes(line, limit, MARK);
          lines.push(line);
          used += line.length;
          break;
        }
        line = line.slice(0, cutAt).trimEnd() + MARK;
      } else {
        // 这条塞不下：别急着 break，后面可能还有更短的能塞进去
        dropped += 1;
        continue;
      }
    }
    lines.push(line);
    used += line.length + 1;
  }
  let body = lines.join('\n');
  let tail = note(dropped);
  // 收尾复核：真超了就按条从后往前让，让到空为止（上限再窄也不能吐超长块）
  while (cap > 0 && head.length + body.length + tail.length > cap && lines.length > 0) {
    used -= lines.pop().length + 1;
    dropped += 1;
    body = lines.join('\n');
    tail = note(dropped);
  }
  if (cap > 0 && head.length + tail.length > cap) return head.slice(0, Math.max(0, cap));
  return head + body + tail;
}
// ---- BM25：检索打分的主力（替代「命中词数/查询词数」这种覆盖率打分）----
// 中文没有空格：按汉字二元组切；拉丁按词切。覆盖率打分对「长短条目一视同仁」且不区分词稀有度，
// BM25 补上两件事：稀有词权重大（IDF）、长文本做长度归一（b）。k1/b 用 IR 常规默认值（1.2 / 0.75）。
const HAN = /[\p{Script=Han}]+/gu;
function tfOf(text, opts) {
  const o = opts || {};
  const m = new Map();
  const raw = String(text || '').toLowerCase();
  const parts = raw.match(/[\p{Script=Han}]+|[a-z0-9_]+/gu) || [];
  const put = (t, w) => { if (!t) return; m.set(t, (m.get(t) || 0) + (w || 1)); };
  for (const p of parts) {
    if (/^[a-z0-9_]+$/.test(p)) { put(p, 1); continue; }
    const chars = [...p];
    if (!o.uni) {
      if (chars.length === 1) put(p, 1);
      for (let i = 0; i + 1 < chars.length; i++) put(chars[i] + chars[i + 1], 1);
    } else {
      for (const c of chars) put(c, 1);
    }
  }
  return m;
}

/** 建一次语料索引（N / 平均长度 / 每个词出现在多少条里）。docs: [{ text, tags }]。 */
export function bm25Index(docs, opts) {
  const o = opts || {};
  const uni = o.uni === true;
  const tagWeight = Number(o.tagWeight) > 0 ? Number(o.tagWeight) : 2;   // 标签里的词算两遍：标签是人手挑的分类
  const tfs = [];
  const df = new Map();
  let total = 0;
  for (const d of docs || []) {
    const tf = tfOf(d && d.text, { uni });
    const tg = tfOf(d && d.tags, { uni });
    for (const [t, n] of tg) tf.set(t, (tf.get(t) || 0) + n * tagWeight);
    tfs.push(tf);
    let dl = 0;
    for (const [t, n] of tf) { dl += n; if (n > 0) df.set(t, (df.get(t) || 0) + 1); }
    total += dl;
  }
  return { N: (docs || []).length, avgdl: tfs.length ? total / tfs.length : 0, df, tfs, uni };
}

/** 对一个查询给每条文档打分（0–1，按当次最高分归一；全不命中则 0）。 */
export function bm25Rank(index, query, opts) {
  const o = opts || {};
  const k1 = o.k1 === undefined ? 1.2 : Number(o.k1);
  const b = o.b === undefined ? 0.75 : Number(o.b);
  const N = index.N;
  if (!N) return [];
  const q = tfOf(query, { uni: index.uni });
  const terms = [...q.keys()];
  if (!terms.length) return new Array(N).fill(0);
  const avgdl = index.avgdl || 1;
  const idf = new Map();
  for (const t of terms) {
    const df = index.df.get(t) || 0;
    idf.set(t, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
  }
  const raw = new Array(N).fill(0);
  let max = 0;
  for (let i = 0; i < N; i++) {
    const tf = index.tfs[i];
    let dl = 0;
    for (const n of tf.values()) dl += n;
    let s = 0;
    for (const t of terms) {
      const f = tf.get(t) || 0;
      if (!f) continue;
      s += (idf.get(t) || 0) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * (dl / avgdl)));
    }
    raw[i] = s;
    if (s > max) max = s;
  }
  return max > 0 ? raw.map((s) => s / max) : raw;
}

/** 单条文本的 BM25 分（不做语料 IDF：拿去和别的信号比时用，比如写入去重）。 */
export function bm25Single(query, text, opts) {
  const idx = bm25Index([{ text }], opts);
  const r = bm25Rank(idx, query, opts);
  return r[0] || 0;
}

// ---- RRF：两路排序按名次融合（Cormack 2009 的 Reciprocal Rank Fusion，k=60）----
// 好处：不用把「余弦 0.72」和「BM25 3.1」硬掰到同一量纲，名次本身就够稳；
// 两路只有一路有结果时也不塌。返回值归一化到 0–1，后面还要乘时间衰减、过下限。
export function rrfFuse(rankedLists, k) {
  const K = Number(k) > 0 ? Number(k) : 60;
  const score = new Map();
  let max = 0;
  for (const list of rankedLists || []) {
    if (!Array.isArray(list)) continue;
    for (let r = 0; r < list.length; r++) {
      const key = list[r];
      const v = (score.get(key) || 0) + 1 / (K + r + 1);
      score.set(key, v);
      if (v > max) max = v;
    }
  }
  if (max > 0) for (const [key, v] of score) score.set(key, v / max);
  return score;
}

/** 名次数组：按分数降序给出下标（同分保持原序）。 */
export function rankOf(scores) {
  return (scores || []).map((s, i) => [s, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]);
}

/** 候选打分：把「候选集 + 查询向量」算成带 lex / sem / score 的行。
 *  local（本机文件，条目带 vec）与 cloud（Zilliz，条目带 vector）两条路径共用这一份，
 *  别各写一遍——以前两处各写一份融合逻辑，改一处就漂。qvec 为空时退化成纯 BM25。 */
export function rankCandidates({ cand, qvec, query, cfg }) {
  const rowsIn = (cand || []).map((x) => ({
    id: x.id, text: x.text, tags: x.tags,
    at: x.at !== undefined ? x.at : x.updatedAt,
    vec: Array.isArray(x.vector) ? x.vector : (Array.isArray(x.vec) ? x.vec : null),
  }));
  const lex = bm25Rank(bm25Index(rowsIn), query);
  const hasVec = !!qvec && rowsIn.some((x) => Array.isArray(x.vec) && x.vec.length);
  const sem = hasVec ? rowsIn.map((x) => (Array.isArray(x.vec) ? cosine(qvec, x.vec) : 0)) : null;
  let fused;
  if (sem && String((cfg && cfg.fusion) || 'weighted') === 'rrf') {
    const f = rrfFuse([rankOf(sem), rankOf(lex)], 60);
    fused = lex.map((_, i) => f.get(i) || 0);
  } else {
    fused = lex.map((l, i) => (sem ? hybridScore(sem[i], l, cfg && cfg.hybridWeight) : l));
  }
  return rowsIn.map((x, i) => ({
    id: x.id, text: x.text, tags: x.tags, at: x.at, vec: x.vec,
    sem: sem ? sem[i] : 0, lex: lex[i] || 0, score: fused[i] || 0,
  }));
}

/** 标签相关度 0–1：查询里有多少检索单元落在条目的标签上（标签是人手挑的，命中就该加分）。 */
export function tagOverlap(tags, query) {
  const q = tfOf(query);
  if (!q.size) return 0;
  const t = tfOf(tags);
  if (!t.size) return 0;
  let hit = 0;
  for (const x of q.keys()) if (t.has(x)) hit++;
  return hit / q.size;
}

/** 按 U 型重排：最相关的放开头与结尾，次相关的夹中间（Lost in the Middle：中间位置最容易被忽略）。 */
export function edgeOrder(items) {
  const list = (items || []).slice();
  const out = [];
  for (let i = 0; i < list.length; i += 2) out.push(list[i]);
  const tail = [];
  const start = list.length % 2 === 0 ? list.length - 1 : list.length - 2;
  for (let i = start; i > 0; i -= 2) tail.push(list[i]);
  return out.concat(tail);
}

/** 查询归一化：缓存键必须能吃掉空白/大小写/标点差异，别把同一个问题当两个查询。 */
export function normQuery(q) {
  return String(q == null ? '' : q).toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？、；：""''（）()\[\]【】,.!?;:'"`~·]/g, '')
    .trim();
}

/** 会话内召回缓存：按会话分桶、按查询键去重、TTL 过期即弃。纯内存，不改任何文件。 */
export class RecallCache {
  constructor(opts) {
    const o = opts || {};
    this.ttl = Number(o.ttlMs) > 0 ? Number(o.ttlMs) : 600000;
    this.max = Number(o.max) > 0 ? Number(o.max) : 30;
    // 会话桶也要有上限：每个会话一条桶，长期运行（几百个历史会话）只增不减，
    // 每个桶最多 30 条结果缓存，不设上限就是缓慢内存泄漏。超了按 LRU 丢最久没动的那桶。
    this.maxBuckets = Number(o.maxBuckets) > 0 ? Number(o.maxBuckets) : 64;
    this.buckets = new Map();   // sid -> Map(key -> { at, items })
    this.stats = { hit: 0, miss: 0 };
  }
  _bucket(sid) {
    const k = String(sid || '');
    let b = this.buckets.get(k);
    // 命中就把桶挪到末尾（Map 插入序 = LRU 顺序），淘汰时才丢得对
    if (b) { this.buckets.delete(k); this.buckets.set(k, b); return b; }
    b = new Map(); this.buckets.set(k, b);
    while (this.buckets.size > this.maxBuckets) { const first = this.buckets.keys().next().value; this.buckets.delete(first); }
    return b;
  }
  get(sid, key, nowMs) {
    const b = this._bucket(sid);
    const row = b.get(String(key));
    if (!row) { this.stats.miss += 1; return null; }
    const now = Number(nowMs) || Date.now();
    if (now - row.at > this.ttl) { b.delete(String(key)); this.stats.miss += 1; return null; }
    this.stats.hit += 1;
    return row.items;
  }
  set(sid, key, items, nowMs) {
    const b = this._bucket(sid);
    const k = String(key);
    // 先删再插：Map 保持插入序，重复写同一个键若只 b.set 会留在旧位置，
    // 下次淘汰会把它当"最老"删掉（明明刚用过）。删掉重插才等于"刚用过"。
    b.delete(k);
    b.set(k, { at: Number(nowMs) || Date.now(), items: Array.isArray(items) ? items : [] });
    // 只留最近 max 条：Map 是插入序，先删最老的
    while (b.size > this.max) { const first = b.keys().next().value; b.delete(first); }
    return true;
  }
  clear(sid) {
    if (sid === undefined) { this.buckets.clear(); return true; }
    this.buckets.delete(String(sid || ''));
    return true;
  }
  statsOf(sid) {
    const b = this.buckets.get(String(sid || ''));
    return { size: b ? b.size : 0, hit: this.stats.hit, miss: this.stats.miss };
  }
}

/** 多跳/对比类提问：这类长尾最可能靠重排捞回来。 */
const MULTIHOP_RE = /(并且|然后|以及|同时|对比|比较|区别|差异|关系|先后|步骤|流程|为什么|为何|怎么|如何|哪些|还需|还要|再.*再)/;

/** 是否值得过一次 rerank。master = cfg.rerank（'endpoint' 才算启用），trigger = off/conditional/always。 */
export function shouldRerank(input) {
  const i = input || {};
  const cfg = i.cfg || {};
  if (cfg.rerank !== 'endpoint') return { on: false, why: 'rerank 未启用（master=off）' };
  const trigger = String(cfg.rerankTrigger || 'conditional');
  if (trigger === 'always') return { on: true, why: 'always' };
  if (trigger === 'off') return { on: false, why: 'trigger=off' };
  const hits = Number(i.hits) || 0;
  const top1 = (i.top1 === null || i.top1 === undefined) ? null : Number(i.top1);
  const minHits = Number(cfg.rerankMinHits == null ? 3 : cfg.rerankMinHits);
  const cosFloor = Number(cfg.rerankCosTop1 == null ? 0.6 : cfg.rerankCosTop1);
  if (hits < minHits) return { on: true, why: '有效命中 ' + hits + ' < ' + minHits };
  if (top1 !== null && top1 < cosFloor) return { on: true, why: 'top1 余弦 ' + top1.toFixed(3) + ' < ' + cosFloor };
  if (MULTIHOP_RE.test(String(i.query || ''))) return { on: true, why: '多跳/对比类提问' };
  return { on: false, why: '条件都不满足' };
}

/** 最近两轮召回过的条目并进本次候选（按 id / 文本去重，放后面）。 */
export function mergeRecent(current, recent) {
  const out = Array.isArray(current) ? current.slice() : [];
  const seen = new Set(out.map((x) => (x && x.id !== undefined && x.id !== null) ? 'i' + x.id : 't' + String((x && x.text) || '')));
  for (const it of (Array.isArray(recent) ? recent : [])) {
    if (!it) continue;
    const k = (it.id !== undefined && it.id !== null) ? 'i' + it.id : 't' + String(it.text || '');
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(Object.assign({ recent: true }, it));
  }
  return out;
}

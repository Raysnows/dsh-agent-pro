// router.js — 多会话协同的两个工具：开着会话、看会话跑到哪
// 设计约束：
//   1) 只用宿主已有的 sessionController（它已经有渠道与模型配置），不新起进程、不碰凭据文件；
//   2) 会话是**独立 Session**，所以能带自己的 agent 预设（浅语/渊声），这是子代理做不到的；
//   3) 工具失败只返回错误文本，不抛给宿主——插件不能因为一次调用把 app 拖下水。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync, exec as execChild } from 'node:child_process';
import { readModelCatalog } from './modelcatalog.js';
import { expandHome } from './store.js';
import { HARNESS_COMPONENTS, readHarnessTeam, readHarnessTeamCached, addHarnessVersion, setHarnessComponent, rollbackHarnessVersion, addHarnessLesson, retractHarnessLesson, recordHarnessRun, teamHarnessText, harnessProbePreamble, harnessProposerPrompt, parseHarnessProposals, buildHarnessCandidate, applyHarnessEdits, beatsHarnessBase, compareScores, pickScore, makeHarnessLesson, activeHarnessLessons, cleanComponents, componentChars, MAX_TOTAL_CHARS, MAX_COMPONENT_CHARS } from './harness.js';


/** DSH 0.2.x 要求每个工具声明输出契约：schema + render（模型看到的内容）。 */
const OUT = (schema) => ({
  schema,
  render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

// 预设 id 的别名表：只映射真实存在的两档（presets/qianyu.patch.yml、presets/yuansheng.patch.yml）。
// 旧 id forge / forge-chat 的 patch 文件已删，别名一并删掉——指着不存在的 id 只会让会话建不出来。
const PRESET_ALIAS = {
  '浅语': 'qianyu', qianyu: 'qianyu',
  '渊声': 'yuansheng', yuansheng: 'yuansheng',
};
const MAX_INFLIGHT = 8;
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const inflight = new Set();
const inflightAt = new Map();
const bareSid = (id) => String(id || '').replace(/^session-/, '');
/** inflight 统一存裸会话 id（session- 前缀去掉）：createTeam 拿到的是带前缀的 sessionId，sidOf(member) 是裸的，混着算配额会翻倍。 */
const markInflight = (id) => { const k = bareSid(id); if (k) { inflight.add(k); inflightAt.set(k, Date.now()); } };
const dropInflight = (id) => { const k = bareSid(id); inflight.delete(k); inflightAt.delete(k); };
/** 配额检查前惰性清一次：快照里已不在 active 的旧会话释放名额；30 秒内刚标记的不清（新会话可能还没落盘）。 */
async function pruneInflight() {
  try {
    const snap = await sessionsSnapshot();
    const alive = new Set((snap || []).filter((s) => s && s.active).map((s) => bareSid(s.sessionId)));
    const now = Date.now();
    for (const id of [...inflight]) {
      if (alive.has(id) || now - (inflightAt.get(id) || 0) < 30000) continue;
      inflight.delete(id); inflightAt.delete(id);
    }
  } catch { /* 快照失败就按现有账本算，不因清理失败放行 */ }
}

const dshHome = () => process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const fsp = fs.promises;
import { stableCacheKey } from './cache-key.js';

/** 稳定对象指纹（弱 ETag）：HTTP 层用它做 If-None-Match，内容没变就回 304。 */
function weakEtag(obj) {
  return 'W/"' + createHash('sha1').update(JSON.stringify(obj)).digest('base64url').slice(0, 20) + '"';
}

// ---- 会话快照：异步单飞行 + TTL（对照宿主 dsh-session-query 的冷读缓存）----
// 以前的坑（事故二/五）：面板每 5 秒轮询一次 /team，每次都**同步**扫全部工作区、
// stat 全部会话、解压尾部窗口——活动中的会话必缓存失效，64 个会话一起算就是
// 一次几百毫秒的同步阻塞，表现是「一说话全部对话卡载入历史」。
// 现在的形态：
//   1) 解压走线程池（zlib.zstdDecompress 异步版），不再占事件循环；
//   2) 单飞行：同一时刻只有一个扫描在跑，期间的所有请求共用同一份 promise；
//   3) TTL：3 秒内的请求直接拿上一份快照（面板轮询 5 秒一拍，足够新鲜）；
//   4) 写路径（writeTeams）调 invalidateSessions() 强制作废，改动立刻可见。
const SCAN_TTL_MS = 3000;
const scanCache = { value: [] };
let scanInflight = null;
let scanDoneAt = 0;
let scanSeq = 0;

/** 作废会话快照：下一次请求强制重扫（正在飞行的那次若已过时，其结果会被丢弃）。 */
function invalidateSessions() {
  scanSeq += 1;
  scanDoneAt = 0;
}

async function sessionsSnapshot() {
  if (scanInflight) return scanInflight;
  if (Date.now() - scanDoneAt < SCAN_TTL_MS) return scanCache.value;
  const seq = scanSeq;
  scanInflight = (async () => {
    try {
      const value = await walkSessions();
      // 飞行期间发生过作废（seq 变了）→ 这次结果已过时，不进缓存，但调用方还是拿到数据
      if (seq === scanSeq) { scanCache.value = value; scanDoneAt = Date.now(); }
      return value;
    } finally { scanInflight = null; }
  })();
  return scanInflight;
}

/** 异步读文件的一段窗口（fd 读取走线程池，不再同步占住事件循环）。 */
async function readWindow(file, start, len) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(len);
    const { bytesRead } = await fh.read(buf, 0, len, start);
    return bytesRead === len ? buf : buf.subarray(0, bytesRead);
  } finally { try { await fh.close(); } catch {} }
}

/** 异步解压一帧：zlib.zstdDecompress 在线程池跑，坏帧返回空串（与同步版语义一致）。 */
async function chunkTextAsync(buf, offs, k) {
  const end = k + 1 < offs.length ? offs[k + 1] : buf.length;
  const piece = buf.subarray(offs[k], end);
  return new Promise((resolve) => {
    zlib.zstdDecompress(piece, (e, out) => resolve(e ? '' : out.toString('utf8')));
  });
}

function decodeLog(file) {
  const buf = fs.readFileSync(file);
  const offs = [];
  let i = 0;
  while ((i = buf.indexOf(MAGIC, i)) !== -1) { offs.push(i); i += 4; }
  let text = '';
  for (let k = 0; k < offs.length; k++) {
    const end = k + 1 < offs.length ? offs[k + 1] : buf.length;
    try { text += zlib.zstdDecompressSync(buf.subarray(offs[k], end)).toString('utf8'); } catch {}
  }
  return text.split('\n').filter((l) => l.startsWith('{'))
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

function logPathFor(sessionId) {
  const root = path.join(dshHome(), 'sessions');
  let ws = [];
  try { ws = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { return null; }
  for (const w of ws) {
    const f = path.join(root, w.name, 'session-' + sessionId, 'session.v4.jsonl.zstd');
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// ---- 会话注册表：面板要"一行一个独立会话"，所以只解首块 + 尾部三块 ----
// 64 个会话全长解压要读数十 MB，面板会卡死；这里按块定位，只碰需要的块。
function chunkOffsets(buf) {
  const offs = [];
  let i = 0;
  while ((i = buf.indexOf(MAGIC, i)) !== -1) { offs.push(i); i += 4; }
  return offs;
}

function chunkText(buf, offs, k) {
  const end = k + 1 < offs.length ? offs[k + 1] : buf.length;
  try { return zlib.zstdDecompressSync(buf.subarray(offs[k], end)).toString('utf8'); } catch { return ''; }
}

function eventsOf(text) {
  return text.split('\n').filter((l) => l.startsWith('{'))
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

const TERMINAL_EVENTS = new Set(['turn/end', 'session/end-seed']);

// ---- 成员卡上的"工作摘要"：直接取日志里最后一条助手回复的正文 ----
// 不调模型、不花 token：日志本来就写了这条回复，这里只是把它读出来。
const previewCache = new Map();

function previewOf(file) {
  if (!file) return null;
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  // 缓存键用**文件路径**，size/mtime 存进值里做新鲜度校验。
  // 早期版本把 size/mtime 拼进键：流式输出每秒改文件 → 每秒一个新键 → Map 迅速
  // 撑满后走淘汰，把别的会话的缓存也带走 → 下次轮询重解 125 个文件（实测 1.2s
  // 同步阻塞，表现为"一说话全部对话卡在载入历史"）。键 = 文件路径后条目数恒定
  // 等于会话数，永远不会因为写入而膨胀，也不需要淘汰。
  const stamp = st.size + '|' + Math.floor(st.mtimeMs);
  const hit = previewCache.get(file);
  if (hit && hit.stamp === stamp) return hit.out;
  let out = null;
  try {
    // 只读文件尾部 512KB：会话日志能到几 MB，每次刷新全读太亏（这里省的是 IO，不是 token）
    const TAIL = 512 * 1024;
    const start = Math.max(0, st.size - TAIL);
    const buf = Buffer.alloc(st.size - start);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, buf.length, start); } finally { fs.closeSync(fd); }
    const offs = chunkOffsets(buf);
    const floor = start > 0 ? 1 : 0;   // 窗口首帧可能是半截，跳过
    if (offs.length > floor) {
      // 从尾部往前翻（最多 12 帧），取**最后一条带正文的**助手回复：
      // 有的回复只有工具调用、没有文字，那就继续往前找。
      let hit = null;
      // 不再拿思考内容兜底：成员卡只展示它**真正写出来**的回复
      for (let k = offs.length - 1; k >= floor && !hit; k--) {
        const msgs = eventsOf(chunkText(buf, offs, k)).filter((e) => e.type === 'assistant/message');
        for (let j = msgs.length - 1; j >= 0 && !hit; j--) {
          const m = msgs[j];
          const content = m && m.data && m.data.message && Array.isArray(m.data.message.content) ? m.data.message.content : [];
          const pick = (kind) => content.filter((c) => c && c.type === kind && c.text).map((c) => c.text).join(' ')
            .replace(/\s+/g, ' ').trim();
          const text = pick('text');
          if (text) { hit = { text, at: m.time || null, kind: 'text' }; break; }
        }
      }
      if (hit) out = { text: hit.text.slice(0, 280), at: hit.at, kind: 'text', truncated: hit.text.length > 280 };
    }
  } catch { out = null; }
  // 键是文件路径，条目数恒等于会话数；只在文件数异常膨胀时按插入序删最老的，
  // 且**不做全清**（全清会让下一次轮询重算全部会话）。
  if (previewCache.size > 512) {
    const first = previewCache.keys().next();
    if (!first.done) previewCache.delete(first.value);
  }
  previewCache.set(file, { stamp, out });
  return out;
}

// ---- 上下文压力：内核 roster 不暴露 token 占用，这里从会话日志自己算一份 ----
// 数据来源：日志里的 request/context 给窗口（宿主每轮都写），消息体用宿主的 estimateMessage 估价；
// 没有 tokenMeter 就退回"字符数 / 3"的粗估（标明 estimated）。
const pressureCache = new Map();

function estimateFallback(message) {
  let chars = 0;
  try {
    const c = message && message.content;
    if (typeof c === 'string') chars = c.length;
    else if (Array.isArray(c)) for (const p of c) chars += String((p && (p.text || p.thinking || '')) || '').length;
  } catch { chars = 0; }
  if (message && message.toolCalls) for (const tc of message.toolCalls) chars += JSON.stringify(tc).length;
  return Math.ceil(chars / 3);
}

/** 一个会话日志 → { pressure: 上下文窗口占用 }。
 *  优先取宿主真实用量：最近一次 assistant/message 的 tokens ÷ 最近一次 request/context 的 contextWindow。
 *  旧实现只读尾部 512KB，长会话/已结束会话的 request/context 不在尾部就永远 null（卡片只显示 –）。 */
async function pressureOf(file, estimate) {
  if (!file) return null;
  try {
    const u = await usageOf(file);
    if (u && u.lastTokens > 0 && u.contextWindow > 0) {
      const ratio = u.lastTokens / u.contextWindow;
      return {
        tokens: u.lastTokens, contextWindow: u.contextWindow,
        ratio: Math.round(ratio * 1000) / 1000,
        level: ratio >= 0.9 ? 'over' : ratio >= 0.8 ? 'near' : ratio >= 0.6 ? 'watch' : 'ok',
        estimated: false,
      };
    }
  } catch { /* 没有真实用量就退回下面的尾部估算 */ }
  let st;
  try { st = await fsp.stat(file); } catch { return null; }
  // 键 = 文件路径（见 previewOf 注释：拼 size/mtime 会让流式写入把缓存挤爆）
  const stamp = st.size + '|' + Math.floor(st.mtimeMs);
  const hit = pressureCache.get(file);
  if (hit && hit.stamp === stamp) return hit.out;
  // 流式输出时 stamp 每帧都变：不加这道闸，面板每 5 秒就要为每个成员重解 2MB。
  // 这是个 UI 读数，2 秒内的旧值完全够用。
  if (hit && Date.now() - (hit.at || 0) < 2000) return hit.out;
  let out = null;
  try {
    const TAIL = 512 * 1024;
    const start = Math.max(0, st.size - TAIL);
    const buf = await readWindow(file, start, st.size - start);
    const offs = chunkOffsets(buf);
    const floor = start > 0 ? 1 : 0;
    let contextWindow = null, model = null, provider = null, tokens = 0, counted = 0;
    const seen = new Set();
    const est = typeof estimate === 'function' ? estimate : estimateFallback;
    for (let k = floor; k < offs.length; k++) {
      for (const e of eventsOf(await chunkTextAsync(buf, offs, k))) {
        const d = e.data || {};
        if (e.type === 'request/context' && d.contextWindow) {
          contextWindow = d.contextWindow; model = d.model || model; provider = d.provider || provider;
          continue;
        }
        const m = d.message;
        if (!m || !m.role) continue;
        // 同一条消息可能同时出现在 user/message 与 inbox/spliced 里，按 角色+长度+首段 去重
        const head = JSON.stringify(m.content || '').slice(0, 120);
        const sig = m.role + '|' + head + '|' + String(JSON.stringify(m.content || '').length);
        if (seen.has(sig)) continue;
        seen.add(sig);
        let n = 0;
        try { n = est(m) || 0; } catch { n = 0; }
        if (!n) n = estimateFallback(m);
        tokens += n; counted++;
      }
    }
    if (contextWindow && tokens) {
      const ratio = tokens / contextWindow;
      out = {
        tokens, contextWindow, ratio: Math.round(ratio * 1000) / 1000,
        level: ratio >= 0.9 ? 'over' : ratio >= 0.8 ? 'near' : ratio >= 0.6 ? 'watch' : 'ok',
        provider, model, messages: counted,
        estimated: typeof estimate !== 'function',
        truncated: start > 0,
      };
    }
  } catch { out = null; }
  if (pressureCache.size > 512) {
    const first = pressureCache.keys().next();
    if (!first.done) pressureCache.delete(first.value);
  }
  pressureCache.set(file, { stamp, out, at: Date.now() });
  return out;
}

/** 一个会话日志 → 累计用量 { turns, steps, tokens, cacheRead, input, hitRate } + 最近一次上下文占用。
 *  只从上次扫到的字节位置往后解帧（会话日志只追加），5 秒一拍只花新尾部那点解压。
 *  为什么不能每拍整文件解一遍：实测单个团队会话 7MB/3823 帧，整解一次就够卡住面板。 */
const usageCache = new Map()

async function usageOf(file) {
  if (!file) return null
  let st
  try { st = await fsp.stat(file) } catch { return null }
  const stamp = st.size + '|' + Math.floor(st.mtimeMs)
  const hit = usageCache.get(file)
  if (hit && hit.stamp === stamp) return hit.out
  if (hit && Date.now() - (hit.at || 0) < 3000) return hit.out
  const acc = (hit && hit.scanned <= st.size)
    ? hit.acc
    : { turns: 0, steps: 0, tokens: 0, cacheRead: 0, input: 0, contextWindow: null, lastTokens: 0 }
  let scanned = (hit && hit.scanned <= st.size) ? hit.scanned : 0
  // 尾部 2 秒内还有写入时，最后一帧可能只写了一半：先不啃它，下一拍再算。
  const settled = Date.now() - st.mtimeMs > 2000
  try {
    const CHUNK = 2 * 1024 * 1024
    while (scanned < st.size) {
      const len = Math.min(CHUNK, st.size - scanned)
      const buf = await readWindow(file, scanned, len)
      const offs = chunkOffsets(buf)
      if (!offs.length) break
      let moved = 0
      for (let k = 0; k < offs.length; k++) {
        const isLast = k + 1 === offs.length
        if (isLast && !settled) break
        let txt
        try { txt = await chunkTextAsync(buf, offs, k) } catch { break }
        for (const e of eventsOf(txt)) {
          if (e.type === 'turn/start') { acc.turns++; continue }
          if (e.type === 'request/context') {
            const cw = Number(e.data && e.data.contextWindow)
            if (Number.isFinite(cw) && cw > 0) acc.contextWindow = cw
            continue
          }
          const u = e.data && e.data.usage
          if (!u) continue
          acc.steps++
          const total = Number(u.totalTokens)
          const stepTokens = Number.isFinite(total) && total > 0
            ? total
            : (Number(u.inputTokens) || 0) + (Number(u.outputTokens) || 0) + (Number(u.cacheReadTokens) || 0)
          acc.tokens += stepTokens
          // 只取主对话助手消息的用量：compaction/summary 的 usage 是压缩调用，不代表压缩后的上下文
          if (e.type === 'assistant/message' && stepTokens > 0) acc.lastTokens = stepTokens
          acc.input += Number(u.inputTokens) || 0
          acc.cacheRead += Number(u.cacheReadTokens) || 0
        }
        moved = isLast ? buf.length : offs[k + 1]
      }
      if (!moved) break
      scanned += moved
      if (len < CHUNK) break
    }
  } catch { /* 读坏了就交上次的累计值，不把面板打崩 */ }
  const allIn = acc.input + acc.cacheRead
  const out = {
    turns: acc.turns, steps: acc.steps, tokens: acc.tokens,
    cacheRead: acc.cacheRead, input: acc.input,
    hitRate: allIn > 0 ? Math.round((acc.cacheRead / allIn) * 1000) / 10 : null,
    contextWindow: acc.contextWindow, lastTokens: acc.lastTokens,
  }
  if (usageCache.size > 256) { const f0 = usageCache.keys().next(); if (!f0.done) usageCache.delete(f0.value) }
  usageCache.set(file, { stamp, scanned, acc, out, at: Date.now() })
  return out
}

async function summarizeSession(file) {
  let st;
  try { st = await fsp.stat(file); } catch { return null; }
  // 只读尾部 HEAD+TAIL 窗口，不整文件读入：64 个会话全长读一次实测 978ms（同步、卡事件循环，
  // 表现就是"一说话全部对话卡在载入历史"）。旧实现是同步 IO + 同步解压，现在读写全异步：
  // 读取走 fs.promises（线程池），解压走 zlib.zstdDecompress（线程池），事件循环不被占住。
  const HEAD = 96 * 1024;
  const TAIL = 256 * 1024;
  let buf;
  let tailStart = 0;
  try {
    const size = st.size;
    if (size <= HEAD + TAIL) {
      buf = await readWindow(file, 0, size);
    } else {
      // 会话头在第一帧（标题也在前 60 帧内），尾巴在末尾：中间那几十 MB 解析摘要时根本用不到
      const [h, t] = await Promise.all([readWindow(file, 0, HEAD), readWindow(file, size - TAIL, TAIL)]);
      buf = Buffer.concat([h, t]);
      tailStart = h.length;
    }
  } catch { return null; }
  const offs = chunkOffsets(buf);
  if (!offs.length) return null;
  // 拼起来的缓冲区里，尾部窗口的第一帧可能是半截（从中间切进去的），跳过它
  const tailFirst = tailStart ? offs.findIndex((o) => o >= tailStart) : 0;
  const headLast = tailFirst > 0 ? tailFirst - 1 : offs.length - 1;
  const head = eventsOf(await chunkTextAsync(buf, offs, 0));
  const sess = head.find((e) => e.type === 'session') || null;
  let title = null;
  // 日志是"每次 flush 一帧"，帧很小（首帧实测 159B），所以标题虽在 seq 20 左右，
  // 却落在第 11~12 帧。这里按"累计解析够 40 个事件就停"扫，最多 60 帧，代价很小。
  let seen = 0;
  for (let k = 0; k <= headLast && k < 60 && seen < 40; k++) {
    const evs = eventsOf(await chunkTextAsync(buf, offs, k));
    seen += evs.length;
    for (const ev of evs) {
      if (!title && ev.type === 'session/title' && ev.data && ev.data.title) title = ev.data.title;
    }
  }
  let preset = sess && sess.agentPreset ? sess.agentPreset : null;
  let last = null;
  let turnOpen = false;      // 最后一个 turn 事件是 start 还是 end —— 决定"真的在跑"
  const from = Math.max(tailFirst, offs.length - 3);
  for (let k = from; k < offs.length; k++) {
    const evs = eventsOf(await chunkTextAsync(buf, offs, k));
    for (const ev of evs) {
      if (ev.type === 'session/title' && ev.data && ev.data.title) title = ev.data.title;
      if (ev.type === 'agent-preset/selected' && ev.data && ev.data.agentPreset) preset = ev.data.agentPreset;
      // 暂停/取消之后日志里还会写 model/selection 之类的尾巴事件，
      // 只看"最后一个事件是不是终态"会把已经停下的会话继续算成在跑。
      // 这里只看 turn 的开合：最后一次是 turn/start → 这个回合还没收尾。
      last = ev;
    }
  }
  // 回合开合要**从尾部往前找**：一个回合有几十帧，只看最后 3 帧会漏掉 turn/start，
  // 把正在跑的会话判成"没在跑"（实测：本会话 running=false 而它明明在跑）。
  // 只在尾部窗口里往前翻（以前是整文件的 160 帧，等于把中间几十 MB 也解压一遍）
  for (let k = offs.length - 1; k >= tailFirst && k >= offs.length - 160; k--) {
    const evs = eventsOf(await chunkTextAsync(buf, offs, k));
    let hit = '';
    for (let i = evs.length - 1; i >= 0 && !hit; i--) {
      if (evs[i].type === 'turn/start' || evs[i].type === 'turn/end') hit = evs[i].type;
    }
    if (hit) { turnOpen = hit === 'turn/start'; break; }
  }
  const lastAt = last && last.time ? last.time : st.mtimeMs;
  // 在跑 = 回合没结束 + 5 分钟内还有写入（防僵尸）
  const running = turnOpen && Date.now() - st.mtimeMs < 5 * 60 * 1000;
  const active = Date.now() - st.mtimeMs < 5 * 60 * 1000 && !(last && TERMINAL_EVENTS.has(last.type));
  const out = { sessionId: sess && sess.id ? String(sess.id).replace(/^session-/, '') : null, title: title || (sess && sess.id ? String(sess.id).replace(/^session-/, '').slice(0, 8) : ''), preset, cwd: sess ? sess.cwd : null, createdAt: sess ? sess.createdAt : null, delegationDepth: sess && typeof sess.delegationDepth === 'number' ? sess.delegationDepth : 0, lastSeq: last && typeof last.seq === 'number' ? last.seq : null, lastType: last ? last.type : null, lastAt, bytes: st.size, active, running };
  return out;
}

// ── 团队：一组被命名的独立会话 ─────────────────────────────────────
// 与 session 的关系：团队成员就是一个 sessionId；团队只是"给这批会话起名、记角色、记任务"。
// 存在 ~/.dsh/agi-teams.json，人可读、可手改、可删。
const TEAM_FILE_NAME = 'agi-teams.json';

function teamFile() {
  return path.join(dshHome(), TEAM_FILE_NAME);
}

let teamsCache = { mtimeMs: -1, size: -1, data: null, valid: false };
function readTeams() {
  try {
    const raw = fs.readFileSync(teamFile(), 'utf8');
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.teams)) return { version: 1, teams: [] };
    return data;
  } catch {
    return { version: 1, teams: [] };
  }
}

/**
 * 纯读热路径（每步常驻提示、tools.guard 每个工具调用）用的缓存版：
 * 只拿 statSync 比对 mtime+size，未变直接复用内存对象，省掉每步反复同步读+解析 1MB+ 的 agi-teams.json。
 * 写路径仍用 readTeams()（每次新鲜读，不共享引用，避免写前改脏缓存）。
 */
export function readTeamsCached() {
  const p = teamFile();
  try {
    const st = fs.statSync(p);
    if (teamsCache.valid && teamsCache.mtimeMs === st.mtimeMs && teamsCache.size === st.size) return teamsCache.data;
  } catch {
    if (teamsCache.valid && teamsCache.mtimeMs === -1) return teamsCache.data;
    const empty = { version: 1, teams: [] };
    teamsCache = { mtimeMs: -1, size: -1, data: empty, valid: true };
    return empty;
  }
  const data = readTeams();
  try { const st2 = fs.statSync(p); teamsCache = { mtimeMs: st2.mtimeMs, size: st2.size, data, valid: true }; } catch { teamsCache.valid = false; }
  return data;
}

function writeTeams(data) {
  const p = teamFile();
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, p);
  try { const st = fs.statSync(p); teamsCache = { mtimeMs: st.mtimeMs, size: st.size, data, valid: true }; } catch { teamsCache.valid = false; }
  // 团队存档变了（建队/派活/收工），下一拍面板别再拿 3 秒内的旧快照
  invalidateSessions();
}

// ── 团队模式开关：没开团队的会话不加载团队工具 ──────────────────────
// 存在 ~/.dsh/agi-team-mode.json：{ version, on: [<sessionId>...], updatedAt }
// 只有 in 列表里的会话（以及本身已在团队里的会话）才会拿到 team_* 工具。
const TEAM_MODE_FILE_NAME = 'agi-team-mode.json';
let modeCache = { stamp: '\u0000none', on: new Set() };

function modeFile() {
  return path.join(dshHome(), TEAM_MODE_FILE_NAME);
}

/** 读开关集合（按 mtime+size 缓存；文件不在 = 空集）。 */
function readModeSet() {
  try {
    const st = fs.statSync(modeFile());
    const stamp = st.mtimeMs + ':' + st.size;
    if (stamp === modeCache.stamp) return modeCache.on;
    const j = JSON.parse(fs.readFileSync(modeFile(), 'utf8'));
    const on = new Set((Array.isArray(j.on) ? j.on : [])
      .map((x) => String(x).replace(/^session-/, '')).filter(Boolean));
    modeCache = { stamp, on };
    return on;
  } catch {
    modeCache = { stamp: '\u0000none', on: new Set() };
    return modeCache.on;
  }
}

function writeModeSet(on) {
  const p = modeFile();
  const tmp = p + '.tmp';
  const body = { version: 1, on: Array.from(on).sort(), updatedAt: Date.now() };
  fs.writeFileSync(tmp, JSON.stringify(body, null, 2), 'utf8');
  fs.renameSync(tmp, p);
  modeCache = { stamp: '\u0000none', on };   // 下一次读重新取 mtime
  return body;
}

export function teamModeOn(sessionId) {
  const sid = String(sessionId || '').replace(/^session-/, '');
  return !!sid && readModeSet().has(sid);
}

/** 面板/工具共用的开关入口：开=这个会话能有团队工具。 */
export function setTeamMode(input) {
  const sid = String((input && input.sessionId) || '').replace(/^session-/, '');
  if (!sid) return { ok: false, error: '缺少 sessionId' };
  const on = new Set(readModeSet());
  if (input && input.on === false) on.delete(sid); else on.add(sid);
  const body = writeModeSet(on);
  return { ok: true, sessionId: sid, on: on.has(sid), count: body.on.length, file: modeFile() };
}

/** 会话本身是否属于某个团队（成员 / 负责人 / 发起建组者）。 */
function inAnyTeam(sessionId) {
  const sid = String(sessionId || '').replace(/^session-/, '');
  if (!sid) return false;
  const data = readTeams();
  return (data.teams || []).some((t) =>
    (t.origin && String(t.origin.sessionId || '').replace(/^session-/, '') === sid) ||
    (t.members || []).some((m) => sidOf(m) === sid));
}

/**
 * 团队工具的加载条件（宿主每一步准备工具集时求值，见 tools.register 的 when）。
 * auto：开了开关、或本身就在某个团队里 → 加载；否则完全不出现。
 */
export function teamToolsVisible(sessionId, cfg = {}) {
  const mode = String((cfg && cfg.teamTools) || 'auto');
  if (mode === 'never') return false;
  if (mode === 'always') return true;
  if (!sessionId) return false;
  if (teamModeOn(sessionId)) return true;
  return inAnyTeam(sessionId);
}

/** 把条件包成 register 的 options；agent 上取会话 id。 */
function teamWhen(cfg) {
  return (context) => {
    try {
      const agent = context && context.agent;
      const raw = agent ? String((agent.session && agent.session.id) || agent.id || '') : '';
      return teamToolsVisible(raw.replace(/^session-/, ''), cfg);
    } catch {
      return false;   // 条件求值失败就当没开：宁可不出现，也不把错工具塞给模型
    }
  };
}

// ── 一任务一环境：每个任务一份独立 git worktree ─────────────────────
function git(args, cwd) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** 这个目录所在 git 仓库的根；不是仓库返回 null。 */
export function repoRootOf(cwd) {
  try { return git(['rev-parse', '--show-toplevel'], cwd); } catch { return null; }
}

/**
 * 给一个任务开一份独立 checkout：新分支钉在当前 HEAD，目录放在仓库旁边的 <repo>-wt/。
 * 不碰仓库本身的工作区，分支名 agiep/<teamId>/<memberId>。
 */
export function createTaskWorktree({ repoCwd, teamId, memberId, role }) {
  const root = repoRootOf(repoCwd);
  if (!root) return { ok: false, error: '不是 git 仓库，开不了独立环境：' + repoCwd };
  const safe = (s) => String(s || '').replace(/[^\w.-]+/g, '-').slice(0, 24) || 'wt';
  const branch = 'agiep/' + safe(teamId) + '/' + safe(memberId || role);
  const dir = path.join(path.dirname(root), path.basename(root) + '-wt', safe(teamId) + '-' + safe(memberId || role));
  try {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    let reused = false;
    try {
      git(['worktree', 'add', '-b', branch, dir, 'HEAD'], root);
    } catch (first) {
      // 分支已经存在（上次开过、目录被删了）：直接按已有分支 check out
      try { git(['worktree', 'add', dir, branch], root); reused = true; } catch { throw first; }
    }
    return { ok: true, path: dir, branch, reused, baseCommit: git(['rev-parse', 'HEAD'], root), repo: root };
  } catch (e) {
    return { ok: false, error: String((e && (e.stderr || e.message)) || e).trim().slice(0, 300), path: dir, branch, repo: root };
  }
}

// ── 交付：把独立环境里的改动收回来（照 Cursor / Codex：不自动合主干，先成可审的东西）──
// Cursor 原文：agent 跑完「review the result… create a commit or PR from that checkout,
// or bring the result back into your main workspace」；Codex 也是 Handoff 回本地由人接手。
// 所以这里分两步：collect（在 worktree 里提交成一次干净提交 + 报 diffstat）、
// merge（源仓库干净才 fast 合，冲突就 --abort 回滚并列出冲突文件），另外给 patch 出口。

/** 不抛的 git：成功 {ok:true,out}，失败 {ok:false,err}。 */
function gitTry(args, cwd) {
  try {
    return { ok: true, out: git(args, cwd), err: '' };
  } catch (e) {
    return { ok: false, out: '', err: String((e && (e.stderr || e.message)) || e).trim().slice(0, 400) };
  }
}

/** 提交/合并要身份：仓库配了就用它的，没配才退回 agiep-team（本机实测过：没配就 fatal）。 */
function identityArgs(repo) {
  const n = gitTry(['config', 'user.name'], repo);
  const e = gitTry(['config', 'user.email'], repo);
  if (n.ok && n.out && e.ok && e.out) return [];
  return ['-c', 'user.name=agiep-team', '-c', 'user.email=agiep@local'];
}

/** worktree 的"主仓库根"：--git-common-dir 指向主仓库的 .git。 */
function mainRepoOf(dir) {
  const r = gitTry(['rev-parse', '--git-common-dir'], dir);
  if (!r.ok || !r.out) return null;
  try { return path.dirname(path.resolve(dir, r.out)); } catch { return null; }
}

/** 在成员的 worktree 里把改动提交成一次干净提交，并报出 diffstat。**不碰源仓库。** */
export function collectWorktree(member, label) {
  const wt = member && member.worktree;
  if (!wt || !wt.path) return { ok: false, error: '这个成员没有独立环境（先开「一任务一环境」，或调 team_worktree）' };
  if (!fs.existsSync(wt.path)) return { ok: false, error: '独立环境目录不在了：' + wt.path, gone: true };
  const repo = wt.repo || mainRepoOf(wt.path);
  const st = gitTry(['status', '--porcelain'], wt.path);
  if (!st.ok) return { ok: false, error: '读不到 git 状态：' + st.err };
  const dirty = st.out.split('\n').filter(Boolean);
  let committed = false;
  if (dirty.length) {
    const add = gitTry(['add', '-A'], wt.path);
    if (!add.ok) return { ok: false, error: 'git add 失败：' + add.err };
    const msg = 'agiep: ' + String(label || member.role || 'task').slice(0, 60);
    const cm = gitTry(identityArgs(wt.path).concat(['commit', '-qm', msg]), wt.path);
    if (!cm.ok) return { ok: false, error: '提交失败：' + cm.err };
    committed = true;
  }
  const head = (gitTry(['rev-parse', 'HEAD'], wt.path).out || '').trim();
  const base = wt.baseCommit || (gitTry(['rev-parse', 'HEAD~1'], wt.path).out || '').trim();
  const range = base && head && base !== head ? base + '..HEAD' : 'HEAD~1..HEAD';
  const stat = gitTry(['diff', '--stat', range], wt.path);
  const names = gitTry(['diff', '--name-status', range], wt.path);
  const cnt = gitTry(['rev-list', '--count', range], wt.path);
  return {
    ok: true, committed, head, repo, branch: wt.branch, base, range,
    commits: Number((cnt.out || '0').trim()) || 0,
    files: (names.out || '').split('\n').filter(Boolean),
    stat: (stat.out || '').trim(),
  };
}

/** 把成员的改动合并回源仓库当前分支。源仓库不干净就拒绝（不替用户 stash）。 */
export function mergeWorktree(member, opts) {
  const o = opts || {};
  // 冲突策略：abort（默认，回滚后交人）/ delegate（回滚后派给成员去解）/ keep（不回滚，冲突留在源仓库）
  const onConflict = String(o.onConflict || 'abort');
  const wt = member && member.worktree;
  if (!wt || !wt.path) return { ok: false, error: '这个成员没有独立环境，没有可合并的分支' };
  const repo = wt.repo || mainRepoOf(wt.path);
  if (!repo) return { ok: false, error: '找不到源仓库（记录里没有 repo，也读不到 git-common-dir）' };
  if (!fs.existsSync(repo)) return { ok: false, error: '源仓库目录不在了：' + repo };

  if (o.mode === 'patch') {
    // 补丁放在**仓库外**（<repo>-patches/）：放仓库里会让 git status 变脏，
    // 下一次 merge 就会被"源仓库有未提交改动"挡住。
    const dir = path.join(path.dirname(repo), path.basename(repo) + '-patches');
    fs.mkdirSync(dir, { recursive: true });
    const label = String(o.name || wt.branch || 'change').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60);
    const file = path.join(dir, label + '.patch');
    const d = gitTry(['diff', (wt.baseCommit || '') + '..' + (o.head || wt.branch || 'HEAD')], wt.path);
    if (!d.ok) return { ok: false, error: '生成 patch 失败：' + d.err };
    fs.writeFileSync(file, d.out, 'utf8');
    return { ok: true, mode: 'patch', file, bytes: fs.statSync(file).size, repo };
  }

  // 上次 keep 可能把源仓库留在合并态：先挡住，别叠第二次 merge
  if (fs.existsSync(path.join(repo, '.git', 'MERGE_HEAD'))) {
    return { ok: false, mergeInProgress: true, repo,
      error: '源仓库还有没解完的合并冲突：解决后 git commit，或 git merge --abort 再合' };
  }
  const st = gitTry(['status', '--porcelain'], repo);
  if (!st.ok) return { ok: false, error: '读不到源仓库状态：' + st.err };
  if (st.out.trim() && o.allowDirty !== true) {
    return { ok: false, dirtySource: true, repo,
      files: st.out.split('\n').filter(Boolean).slice(0, 20),
      error: '源仓库有未提交改动，先收掉（或 commit）再合；也可以用 mode:"patch" 只导出补丁' };
  }
  const branch = gitTry(['rev-parse', '--abbrev-ref', 'HEAD'], repo);
  const m = gitTry(identityArgs(repo).concat(['merge', '--no-ff', '-m', 'agiep: 合并 ' + (wt.branch || 'branch'), wt.branch]), repo);
  if (!m.ok) {
    const cf = gitTry(['diff', '--name-only', '--diff-filter=U'], repo);
    const conflictFiles = (cf.out || '').split('\n').filter(Boolean);
    const into = (branch.out || '').trim();
    if (!conflictFiles.length) {
      gitTry(['merge', '--abort'], repo);
      // 不是冲突：把 git 原话带回去，别把别的失败说成冲突
      return { ok: false, repo, into, files: [], error: '合并失败：' + m.err };
    }
    if (onConflict === 'keep') {
      // 不回滚：冲突标记留在源仓库工作区，等人解（会一直占着合并态，下次 merge 会被挡住）
      return { ok: false, conflict: true, kept: true, repo, into, files: conflictFiles,
        error: '有冲突，按 onConflict:"keep" 没有回滚：源仓库现在是冲突态，解决后 commit，或 git merge --abort' };
    }
    gitTry(['merge', '--abort'], repo);
    if (onConflict === 'delegate') {
      return { ok: false, conflict: true, delegateNeeded: true, repo, into, files: conflictFiles,
        error: '有冲突，已 abort 这次合并（源仓库没变）；准备派给成员在自己的 worktree 里解' };
    }
    return { ok: false, conflict: true, repo, into, files: conflictFiles,
      error: '有冲突，已 abort 这次合并，源仓库保持原样；去 worktree 里解决后再合' };
  }
  const head = (gitTry(['rev-parse', 'HEAD'], repo).out || '').trim();
  return { ok: true, mode: 'merge', repo, into: (branch.out || '').trim(), merged: wt.branch, head };
}

/**
 * 一条龙交付：collect → merge（含冲突策略）。工具与面板都走这里，避免两处逻辑漂移。
 * onConflict: abort（默认）/ delegate（回滚后派给成员去解）/ keep（不回滚，冲突留源仓库）
 */
export async function deliverMerge(input, sc) {
  const o = input || {};
  const data = readTeams();
  const { team, member } = findMember(data, String(o.teamId || '').trim(), String(o.memberId || '').trim());
  if (!team) return { ok: false, error: '找不到团队，用 team_list 看 teamId' };
  if (!member) return { ok: false, error: '找不到成员，用 team_list 看 memberId' };
  const got = collectWorktree(member, team.name + ' / ' + member.role);
  if (!got.ok) return got;
  // 冲突策略优先级：本次参数 > 这个队的设置 > 插件配置 > abort
  const policy = String(o.onConflict || (team.conflict && team.conflict.mode) || o.fallbackConflict || 'abort');
  const out = mergeWorktree(member, {
    mode: o.mode, head: got.head, allowDirty: o.allowDirty === true,
    onConflict: policy, name: team.name + '-' + member.role,
  });

  if (out.delegateNeeded) {
    const files = (out.files || []).join('、');
    const text = '源仓库合并你的分支时冲突了：' + files + '。\n' +
      '在你自己的 worktree（' + ((member.worktree && member.worktree.path) || '') + '）里解决：' +
      '把源分支 ' + (out.into || '当前分支') + ' 合进来、解掉冲突、跑一遍测试；' +
      '解完用 team_report 汇报（解了哪些文件、结论、证据）。' +
      '不要动源仓库，不要 push。';
    let delegated;
    if (!sc || typeof sc.prompt !== 'function') {
      delegated = { ok: false, error: '宿主没有 sessionController.prompt，派不出去' };
    } else {
      try {
        await sc.prompt({ requestId: randomUUID(), sessionId: refOf(member), mode: 'queue', content: [{ type: 'text', text }] }, new AbortController().signal);
        delegated = { ok: true, to: member.id, text };
      } catch (e) {
        delegated = { ok: false, error: String((e && e.message) || e).slice(0, 200) };
      }
    }
    out.delegated = delegated;
  }

  member.delivery = Object.assign({}, member.delivery || {}, {
    at: Date.now(), head: got.head, commits: got.commits, files: (got.files || []).slice(0, 40), stat: got.stat,
    branch: got.branch, repo: got.repo,
    merge: out.ok
      ? { at: Date.now(), mode: out.mode, into: out.into, head: out.head, file: out.file || null }
      : { at: Date.now(), error: out.error, conflict: !!out.conflict, kept: !!out.kept, delegated: out.delegated || null, files: (out.files || []).slice(0, 20) },
  });
  member.updatedAt = Date.now();
  writeTeams(data);
  return Object.assign({ teamId: team.id, memberId: member.id, role: member.role, commits: got.commits }, out);
}

/** 把「设置 → 下载」里的源/代理抽成一份，交给 runWorktreeSetup 注入子进程环境。 */
function downloadOpts(cfg) {
  const c = cfg || {};
  return { npmRegistry: c.npmRegistry || '', pipIndex: c.pipIndex || '', proxy: c.downloadProxy || '', timeoutSec: c.downloadTimeoutSec || 600 };
}

/** 新建 worktree 后跑仓库自带的初始化命令（Cursor 的 .cursor/worktrees.json 那套）。 */
export function runWorktreeSetup(repo, wtPath, opts) {
  // 这条是**在本机**的 worktree 目录里、用你的环境跑仓库自带的命令（不联网、不改源仓库）。
  // 因为等于执行仓库里的命令，所以可关：配置 worktreeSetup=false，或建组时传 setup:false。
  if (opts && opts.off === true) return { ok: true, skipped: true, reason: '开关关着，没跑初始化命令' };
  const names = ['.agiep/worktrees.json', '.cursor/worktrees.json'];
  let file = null;
  for (const n of names) { const f = path.join(repo, n); if (fs.existsSync(f)) { file = f; break; } }
  if (!file) return { ok: true, skipped: true };
  let cfg = null;
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { ok: false, error: '配置不是合法 JSON：' + file }; }
  const win = process.platform === 'win32';
  const key = win && cfg['setup-worktree-windows'] ? 'setup-worktree-windows'
    : (!win && cfg['setup-worktree-unix'] ? 'setup-worktree-unix' : 'setup-worktree');
  let spec = cfg[key];
  if (!spec) return { ok: true, skipped: true, file };
  if (typeof spec === 'string') spec = [spec];
  if (!Array.isArray(spec)) return { ok: false, error: key + ' 必须是命令数组或脚本路径', file };
  const ran = [];
  for (const cmd of spec) {
    const c = String(cmd || '').trim();
    if (!c) continue;
    try {
      // 下载源 / 代理：设置在「设置 → 智能体Pro → 下载」里；这里只是把它们注入环境，
      // 让 worktree 初始化里的 npm install / pip install 走你配的镜像（不改全局 npm 配置）
      const dl = (opts && opts.download) || {};
      const extraEnv = { ROOT_WORKTREE_PATH: repo };
      if (dl.npmRegistry) { extraEnv.npm_config_registry = dl.npmRegistry; extraEnv.YARN_REGISTRY = dl.npmRegistry }
      if (dl.pipIndex) { extraEnv.PIP_INDEX_URL = dl.pipIndex; extraEnv.PIP_TRUSTED_HOST = String(dl.pipIndex).replace(/^https?:\/\//, '').split('/')[0] }
      if (dl.proxy) { extraEnv.HTTPS_PROXY = dl.proxy; extraEnv.HTTP_PROXY = dl.proxy }
      if (dl.timeoutSec) extraEnv.AGIEP_DOWNLOAD_TIMEOUT = String(dl.timeoutSec);
      execFileSync(c, { cwd: wtPath, shell: true, encoding: 'utf8', windowsHide: true,
        timeout: Math.max(60000, Number(dl.timeoutSec || 600) * 1000), stdio: ['ignore', 'pipe', 'pipe'],
        env: Object.assign({}, process.env, extraEnv) });
      ran.push({ cmd: c, ok: true });
    } catch (e) {
      return { ok: false, file, ran, error: (c + ' 失败：' + String((e && (e.stderr || e.message)) || e)).slice(0, 300) };
    }
  }
  return { ok: true, file, ran };
}

/** 团队级开关：这个队的负责人要不要被「只准派活」的守卫挡住动手类工具。 */
export function setTeamLeadGuard(input) {
  const data = readTeams();
  const id = String((input && input.teamId) || "").trim();
  const team = (data.teams || []).find((t) => t.id === id) || null;
  if (!team) return { ok: false, error: "找不到团队：" + (id || "(空)") };
  team.leadGuard = { on: !!(input && input.on), at: Date.now() };
  writeTeams(data);
  return { ok: true, teamId: team.id, leadGuard: team.leadGuard };
}

/** 团队级开关：成员的权限申请由负责人代审（lead）还是逐条交用户（user）。 */
export function setTeamApproval(input) {
  const data = readTeams();
  const id = String((input && input.teamId) || '').trim();
  const team = (data.teams || []).find((t) => t.id === id) || null;
  if (!team) return { ok: false, error: '找不到团队：' + (id || '(空)') };
  team.approvalMode = String(input && input.mode) === 'user' ? 'user' : 'lead';
  writeTeams(data);
  return { ok: true, teamId: team.id, approvalMode: team.approvalMode };
}

/** 守卫用：这个会话是不是某个团队的负责人（不管隔离开关）；是就返回团队摘要。 */
export function leadTeamOf(sessionId) {
  const data = readTeamsCached();
  const me = roleOf(data, sessionId);
  if (!me || me.isLead !== true) return null;
  return { id: me.team.id, name: me.team.name, members: (me.team.members || []).map((m) => ({ id: m.id, role: m.role, isLead: m.isLead === true })) };
}

/** 守卫用：这个会话是不是某个团队的成员（负责人也算）；是就返回团队摘要。 */
export function memberTeamOf(sessionId) {
  const data = readTeamsCached();
  const me = roleOf(data, sessionId);
  if (!me) return null;
  return { id: me.team.id, name: me.team.name, isLead: me.isLead === true,
    members: (me.team.members || []).map((m) => ({ id: m.id, role: m.role, isLead: m.isLead === true })) };
}

/**
 * 负责人常驻协议（systemPrompt 每步都带）：初始 leadBrief 只投一次，聊久了会被上下文压缩/忽略；
 * 2026-12-18 用户报「负责人老是不爱派队友、不主动建 goal，得我催」——把规则放进系统提示，并在里面
 * 带上成员空闲/在忙与看板计数，负责人每一步都看得到该派给谁。
 * 只在「当前会话是某队负责人且队里有成员」时返回文本，其他会话返回 ''。
 */
function leadProtocolParts(sessionId) {
  const data = readTeamsCached();
  const me = roleOf(data, sessionId);
  if (!me || me.isLead !== true) return null;
  const team = me.team;
  const mates = (team.members || []).filter(function (m) { return m.isLead !== true; });
  if (!mates.length) return null;
  const tasks = boardOf(team);
  const open = tasks.filter(function (t) { return t.status !== 'done'; });
  const mine = function (m) { return open.filter(function (t) { return t.owner === m.id; }).length; };
  const count = function (st) { return tasks.filter(function (t) { return t.status === st; }).length; };
  const roster = mates.map(function (m) {
    const state = m.pausedAt ? '已暂停（要派活先 team_resume 或 resume:true）' : (mine(m) ? ('手上有 ' + mine(m) + ' 条未完成') : '空闲，可派活');
    return '- ' + m.role + '（memberId: ' + m.id + '）：' + state;
  }).join('\n');
  const lead = (team.members || []).find(function (m) { return m.isLead === true; }) || me.member;
  const canGoal = !!(lead && lead.selfLead === true);
  const goalLine = canGoal
    ? '1. 先 get_goal：没有目标（或上一条已 complete）就立刻 create_goal，把用户这次要的最终结果写成 objective（用户没明说「建目标」也要建）；已有 active 就用 update_goal(edit) 对齐新要求；paused/blocked 不要硬建，给用户说明并请他恢复。'
    : '1. 先 get_goal 看有没有目标；没有 active 目标就给用户说明需要他创建/恢复目标（你的会话是建队时开的，宿主只允许直接对话的顶层会话 create_goal，别反复尝试撞权限）。';
  const state = [
    '成员与当前负载：\n' + roster,
    '看板：待办 ' + count('pending') + ' · 进行中 ' + count('doing') + ' · 待审议 ' + count('review') + ' · 未完成 ' + open.length + '。' + (count('review') ? '【优先】有 ' + count('review') + ' 条待审议，先用 team_board_update approve/reject 逐条验收清掉。' : ''),
  ].join('\n');
  const header = '【团队负责人制度 · ' + team.name + '】你是负责人，不是单干的执行者。用户把目标交给你，你要交的是「分工 + 验收」。以下每一步都执行，不要等用户催：';
  const rules = [
    goalLine,
    '2. 看完目标就拆解并派活：按成员职责把可并行的活分出去，立刻 team_assign（能复用看板已有任务就带 taskId，否则新建）；首轮至少派出一条。不要只回一段计划、不要先自己动手、不要把活留给自己。',
    '3. 每一轮都先 team_list / team_board_list 看谁空闲、谁交了活：有空闲成员就补派；**看到「待审议」必须本轮逐条用 team_board_update approve/reject 验收（写清批注），清完待审议再派新活，不要攒着等用户提醒**。用户问进度或结论，先查完再答，不许凭印象。团队工具若不在当前工具列表里，先按环境的工具检索方式（如 tool_search）加载团队分组再调。',
    '4. 催办、纠偏、补要求用 team_send；团内禁用 subagent，别绕开团队。',
    '4.5 群聊里用户发话时：先用 team_say 回用户一句（说人话、说清怎么安排，别只在自己的会话里回），再派活/动手；全部做完后再用 team_say 简短说结果。群聊不是写报告，短、自然、别播报流水账。',
    '5. 只有没人可派（成员全在忙/暂停，或用户明确要你亲自做）才自己动手；动手前一句话向用户说明原因。开了负责人隔离开时，动手类工具会被直接拒绝。',
  ];
  return { header: header, state: state, rules: rules };
}
export function leadProtocolFor(sessionId) {
  const p = leadProtocolParts(sessionId);
  if (!p) return '';
  return [p.header, p.state].concat(p.rules).join('\n');
}
/** 负责人协议里的静态规则部分（团队名/权限形态/规则；不含成员负载与看板计数，系统提示每一步保持不变，缓存不被打断）。 */
export function leadProtocolStaticFor(sessionId) {
  const p = leadProtocolParts(sessionId);
  if (!p) return '';
  return [p.header].concat(p.rules).join('\n');
}
/** 负责人协议里的动态状态部分（成员负载 + 看板计数）：由 index.js 挂到 systemPrompt.context 的尾部上下文，变了才刷新。 */
export function leadProtocolStateFor(sessionId) {
  const p = leadProtocolParts(sessionId);
  return p ? p.state : '';
}

/** 团队群聊常驻规范（所有团队成员）：说人话、负责人先回用户再做再汇报、空闲队员顺手看群聊偶尔接话。 */
export function teamChatFor(sessionId) {
  const key = String(sessionId || '').replace(/^session-/, '');
  if (!key) return '';
  const data = readTeamsCached();
  const inTeam = (data.teams || []).some((t) => (t.members || []).some((m) => sidOf(m) === key));
  if (!inTeam) return '';
  return [
    '【团队群聊】群里说话用 team_say（先在可用工具里确认它在；不在就先 tool_search 载入对应分组，别直接调 tools.<名字>）。说人话、像同事聊天：短句、直奔重点；不要报告体、标题、编号列表，不要播报每一步。',
    '用户或同事在群里发话时：负责人先用 team_say 回一句接住（说清怎么安排/准备做什么），再做；全部做完后再用 team_say 简短汇报结果。成员回复也用 team_say，别只在自己的会话里回。',
    '看群聊只在空闲时：手头的活干完、交回结果、正等下一步安排时，才可以（可选）用 team_chat 看一次有没有新消息；正在执行任务的过程中不要查群聊，更不要每一步都去查。需要看时 team_chat 必须已在可用工具里（没有就先 tool_search），否则别调。群里有能接的话、补充或发现就用 team_say 回一句；没有就不回。别刷屏，别每句都抢着接。',
  ].join('\n');
}

/** 普通（尚未进团队）会话的建团队提示：用户明确要求建队时直接调用 team_create，不要再走宿主 approval（policy=never 时会自动拒绝）。 */
export function teamCreateFor(sessionId, cfg = {}) {
  if (String((cfg && cfg.teamTools) || 'auto') === 'never') return '';
  const key = String(sessionId || '').replace(/^session-/, '');
  if (!key) return '';
  try {
    const data = readTeamsCached();
    const inTeam = (data.teams || []).some((t) =>
      (t.origin && String(t.origin.sessionId || '').replace(/^session-/, '') === key) ||
      (t.members || []).some((m) => sidOf(m) === key));
    if (inTeam) return '';
  } catch {}
  return '【建团队】用户明确要求建团队（或需要多人并行分工）时可以用 team_create（工具按需加载时先 tool_search 找它）。用户已明确要求就直接调用 team_create，按用户说的团队名与成员职务分工建；你自己提议建队时先在对话里说明短队名 + 成员职务分工，等用户同意后再调用。不要走宿主的单独审批（审批关闭的环境会被自动拒绝，导致建不了队）。建完把团队名与 teamId 告诉用户。';
}

/**
 * 经验库「主动写 + 归纳整理」规则（2026-12-30）：以前只讲归属和隐私，没有规定什么时候必须写；
 * 叠加经验工具被按需加载藏掉，实测本机经验库一个月零新增。这里补齐触发点、收尾自检和合并整理。
 */
function memoryLoopLines() {
  return [
    '【经验库 · 主动写与归纳】不要等用户说「记一下」：每次任务/排查收尾前自检一次——这轮有没有下次能省时间或避开坑的结论？有就立刻用 experience_learn 写一条；没有就不写，别凑数。',
    '先定归属再写：不传 scope 时，单团队默认写本团队，其余默认写当前项目（按会话工作目录，只在同项目会话互通）。改某个插件/项目里的入口、版本、路径、布局这类局部细节写项目或团队，绝不写公共；能省略就省略——改一个插件不等于要记一条。',
    '只有放之四海皆准、跨项目都能复用的通用方法、工具坑与用户偏好才显式传 scope:"global" 写公共；拿不准就留在项目/团队，别把项目私事留在公共。',
    '该写的触发点：验证过的可复用做法、工具坑、环境/项目事实；用户明确的偏好、需求或雷区；自己判断错了并找到真因；多轮排查才定位的根因与验证方式。改某个插件的一次性小入口/小版本细节、临时进度、未验证猜测、流水账和隐私不记。',
    '写前先抽象、归纳成能迁移的结论：一条一个结论，写成「触发条件 + 结论/做法 + 依据或验证方式」，去掉「这次/刚才」这类流水账主语；只对某项目成立的细节留在项目/团队层，公共层去掉具体项目名/路径。让人下次只看这一句就能照做。',
    '边写边整理、持续迭代：写前先用 experience_search 看有没有同类——重复就不新增（或确认），碎片、过时、写错的用 experience_manage edit/delete 合并成更通用的结论；每次复盘顺手清理库里同类多条。任务开始涉及项目判断/方法/数字时，也先查经验库。',
    '调用签名（PTC 里直接在 run_code 里 await tools.<名字>(...)）：experience_learn({text:"触发条件 + 结论/做法 + 依据", tags:"分类"})、experience_search({query:"关键词"})、experience_manage({action:"list"})；工具表没列全就先 tool_search({names:["experience_learn"]}) 看 schema。',
  ];
}
/**
 * 团队记忆归属协议（所有团队成员常驻系统提示）：让模型知道工作在团队里时，经验默认写团队而不是公共库。
 * 2026-12-18 用户报「团队记忆没有做区分，都是放公共记忆的」——默认改在 experience_learn 的 scopeFromArg，
 * 这里补一条常驻说明，避免模型沿用旧习惯显式传 scope:'global'。
 */
export function teamMemoryFor(sessionId) {
  const key = String(sessionId || '').replace(/^session-/, '');
  if (!key) return '';
  const data = readTeamsCached();
  const hits = [];
  for (const t of data.teams || []) {
    const member = (t.members || []).find(function (m) { return String((m && m.sessionId) || '').replace(/^session-/, '') === key; });
    const origin = !!(t.origin && String(t.origin.sessionId || '').replace(/^session-/, '') === key);
    if (member || origin) hits.push({ team: t, member: member || null });
  }
  if (!hits.length) return '';
  const lines = ['【团队记忆归属】你在 ' + hits.length + ' 个团队里，记忆按团队区分；不属于团队的项目细节进当前项目（默认），公共只收跨项目/跨团队通用的结论，不再按对话区分：'];
  for (const h of hits) {
    const t = h.team;
    const who = h.member && h.member.isLead === true ? '负责人' : (h.member ? '成员「' + h.member.role + '」' : '发起会话');
    lines.push('- ' + t.name + '（teamId: ' + t.id + '；你是' + who + '）');
  }
  lines.push('写经验用 experience_learn：归属有三层——项目（project，按当前工作目录，只在同项目会话互通）/ 团队（team）/ 公共（global）；单团队默认本团队，其余默认当前项目；公共要显式传 scope:"global"，只放跨项目都成立的通用结论。');
  lines.push('不是什么都进记忆：只记能加快以后项目的方法/工具坑/项目事实，和用户偏好、需求与雷区；不记密码/密钥/私人联系方式等隐私，不记临时进度、猜测、流水账。');
  lines.push('改某个插件/项目里的入口、版本、路径、布局等局部细节写项目或团队，不要放公共；觉得一次性、不值得复用的就不写。公共记忆（scope:"global"）只收值得跨项目/跨团队复用的；只在某个队内或本项目成立的结论不要放公共。面板条目的「改 → 归属」可以在公共/项目/团队之间调整。');
  lines.push('多团队会话：项目/本队结论请显式传 scope:"team" 并同时给 teamId（上面的 id），别因为默认公共就把项目细节留在公共；只给 scope:"team" 不给 teamId 会被拒。');
  lines.push('整理记忆用 experience_manage（action: list / edit / delete）：公共条目和本队（含新队继承来的旧队）条目都能删能改——模型对话写进公共的旧记忆，过时、重复、无用或错放公共的，直接删掉，或改归属挪回团队；把值得跨队复用的团队经验改成 scope:"global" 共享出去。只动当前会话看得见的条目（别的队的私有记忆动不了），先看清楚再动手，别批量乱删。');
  lines.push('新团队会自动继承发起会话所在旧团队的团队记忆（继承来的只读进来，新写的仍归本队）；换团队不丢老队经验。');
  lines.push('experience_search / experience_recall 会自动读「公共 + 当前项目 + 你的团队（多个队都算）」记忆。');
  lines.push(...memoryLoopLines());
  return lines.join('\n');
}

/** 所有会话（含普通对话）常驻的记忆归属规则：公共只收值得跨队/跨会话复用的；团队会话再叠加 teamMemoryFor。 */
export function memoryScopeFor(sessionId) {
  const key = String(sessionId || '').replace(/^session-/, '');
  if (!key) return '';
  const team = teamMemoryFor(key);
  if (team) return team;
  return [
    '【记忆归属】不传 scope 时：单团队默认写本团队；其余默认写当前项目（按会话工作目录，只在同项目会话互通），不再按单个对话拆分。公共记忆（scope:"global"）只收跨项目都成立的通用方法、工具坑与用户偏好——必须显式传 scope:"global" 才写；改某个插件/项目的入口、版本、路径等局部细节写项目或团队，别塞进公共，更不要每改一次插件就记一条。',
    '不是什么都进记忆：只记能加快以后项目的方法/工具坑/项目事实，和用户偏好、需求与雷区；不记密码/密钥/私人联系方式等隐私，不记临时进度、猜测、流水账。',
    '公共记忆（scope:"global"）只收值得跨项目/跨团队复用的内容，项目内细节放项目（默认）不要放公共；面板条目的「改 → 归属」可以在公共/项目/团队之间调整。',
    '整理记忆用 experience_manage（action: list / edit / delete）：当前会话看得见的条目都能删能改（含公共旧条目）——模型对话写出的旧记忆过时、重复、无用的直接删，值得跨队复用的写公共。只动当前会话看得见的条目，先看清楚再动手，别批量乱删。',
    'experience_search / experience_recall 会自动读「公共 + 当前项目 + 你所在团队」的记忆。',
    ...memoryLoopLines(),
  ].join('\n');
}
/** 守卫用：这个会话是不是「开着隔离」的团队负责人；是就返回那个团队，否则 null。 */
export function leadGuardTeam(sessionId) {
  const data = readTeamsCached();
  const me = roleOf(data, sessionId);
  if (!me || !me.isLead) return null;
  const on = !!(me.team.leadGuard && me.team.leadGuard.on);
  return on ? { id: me.team.id, name: me.team.name, members: (me.team.members || []).map(function (m) { return { id: m.id, role: m.role, isLead: m.isLead === true }; }) } : null;
}
/** 团队级冲突策略：abort / delegate / keep（面板那一格写的就是这个）。 */
export function setTeamConflict(input) {
  const data = readTeams();
  const id = String((input && input.teamId) || '').trim();
  const team = (data.teams || []).find((t) => t.id === id) || null;
  if (!team) return { ok: false, error: '找不到团队：' + (id || '(空)') };
  const mode = ['abort', 'delegate', 'keep'].indexOf(String((input && input.mode) || '')) >= 0
    ? String(input.mode) : 'abort';
  team.conflict = { mode, at: Date.now() };
  writeTeams(data);
  return { ok: true, teamId: team.id, conflict: team.conflict };
}

/** 团队级操作：让被暂停的成员重新开工（面板那颗「继续」按钮用；和 team_resume 工具同一套语义）。 */
export function resumeMember(input) {
  const data = readTeams();
  const id = String((input && input.teamId) || '').trim();
  const team = (data.teams || []).find((t) => t.id === id) || null;
  if (!team) return { ok: false, error: '找不到团队：' + (id || '(空)') };
  const mid = String((input && input.memberId) || '').trim();
  const member = (team.members || []).find((m) => m.id === mid) || null;
  if (!member) return { ok: false, error: '找不到成员' };
  const was = member.pausedAt || null;
  member.pausedAt = null;
  member.stoppedAt = null;
  member.updatedAt = Date.now();
  writeTeams(data);
  return { ok: true, teamId: team.id, memberId: member.id, role: member.role, wasPausedAt: was };
}

/** 团队级默认「补话」方式：interrupt = 插话（立刻打断它手上的活）/ queue = 排队（等这轮结束再送）。 */
export function setTeamSayMode(input) {
  const data = readTeams();
  const id = String((input && input.teamId) || '').trim();
  const team = (data.teams || []).find((t) => t.id === id) || null;
  if (!team) return { ok: false, error: '找不到团队：' + (id || '(空)') };
  const mode = String((input && input.mode) || '') === 'interrupt' ? 'interrupt' : 'queue';
  team.sayMode = { mode, at: Date.now() };
  writeTeams(data);
  return { ok: true, teamId: team.id, sayMode: team.sayMode };
}

/** 团队级开关：这个队要不要一任务一环境。 */
export function setTeamWorktree(input) {
  const data = readTeams();
  const id = String((input && input.teamId) || '').trim();
  const team = (data.teams || []).find((t) => t.id === id) || null;
  if (!team) return { ok: false, error: '找不到团队：' + (id || '(空)') };
  team.worktree = { on: input && input.on !== false, at: Date.now() };
  writeTeams(data);
  return { ok: true, teamId: team.id, worktree: team.worktree };
}

/** 谁能驱动这个团队（派活 / 合并）：负责人，或当初发起建组的会话。 */
function driveAllowed(team, callerSid) {
  const caller = String(callerSid || '').replace(/^session-/, '');
  if (!caller) return { ok: true };   // 面板路径没有 agent（HTTP 侧已鉴权）
  const lead = (team.members || []).find((m) => m.isLead === true) || null;
  const leadSid = lead ? sidOf(lead) : '';
  const originSid = (team.origin && team.origin.sessionId) || '';
  if (caller === leadSid || caller === originSid) return { ok: true };
  return { ok: false, error: '没有权限：只有本团队负责人或其发起会话可以驱动这个队（你是 ' + caller.slice(0, 8) + '）' };
}

function findMember(data, teamId, memberId) {
  const id = String(teamId || '').trim();
  const mid = String(memberId || '').trim();
  const teams = data.teams || [];
  let team = id ? (teams.find((t) => t.id === id) || null) : null;
  if (!team && !id) {
    // 省略 teamId 时按 memberId 反查它所在的队：同一个负责人会话可能同时在多个队，
    // 以前默认取 data.teams 最后一个队，会和 pickTeam「省略回落 roleOf 第一队」的规则对不上，
    // 跨队时 team_assign/team_send/team_resume 会找错队（真实存档里负责人同时在两个队）。
    team = mid ? (teams.find((t) => (t.members || []).some((m) => m.id === mid)) || null) : null;
    if (!team) team = teams[teams.length - 1] || null;
  }
  if (!team) return { team: null, member: null };
  const member = (team.members || []).find((m) => m.id === mid) || null;
  return { team, member };
}

/** 给一个已建会话装"会话本地模型"。失败不炸：会话用默认模型照样能跑，只是记录原因。 */
async function applyModel(sc, sessionId, provider, model) {
  if (typeof sc.selectModel !== 'function') return { provider, model, applied: false, error: '宿主不支持 selectModel' };
  try {
    const r = await sc.selectModel({ sessionId, provider, model });
    const out = { provider, model, applied: true };
    if (r && r.selected) out.selected = r.selected;   // JSON 桥不接受 undefined，干脆不带这个键
    return out;
  } catch (e) {
    return { provider, model, applied: false, error: String((e && e.message) || e).slice(0, 160) };
  }
}

/** 负责人可用模型名单：支持数组或 "provider/model, ..." 串；条目可写 provider/model=S 强制标强度。空 = 不限。 */
function parseAllowlist(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(/[,，\n;；]/);
  return raw
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((entry) => {
      const m = entry.match(/^([^=]+?)\s*=\s*([SABC?])$/i);
      if (m) return { key: m[1].trim(), tier: m[2].toUpperCase() };
      return { key: entry, tier: null };
    });
}

/**
 * 模型强度标签（社区口碑的粗略分级，非精确 benchmark）：
 * S = 一线旗舰；A = 强，日常主力；B = 够用/便宜；C = 小模型或免费额度；? = 没收录。
 * 这份表是内置的，名单里写 provider/model=S 可以覆盖。
 */
const MODEL_TIERS = [
  [/v4\.1.*1017/, 'S'],
  [/v4-pro/, 'A'],
  [/v4\.1/, 'A'],
  [/deepseek-v4/, 'A'],
  [/glm-5\.3-flash/, 'A'],
  [/glm-5\.3|glm-5/, 'S'],
  [/kimi/, 'S'],
  [/minimax/, 'A'],
  [/x2\.6-4b|2\.5-4b/, 'C'],
  [/spark|星火|xinghuo|xingchen|星辰|astron|讯飞/, 'A'],
  [/qwen3\.8-max|qwen3\.7-max/, 'A'],
  [/qwen3\.8|qwen3\.7|qwen3\.5|qwen3/, 'B'],
  [/step-5/, 'B'],
  [/pangu-2\.1/, 'A'],
  [/pangu/, 'B'],
  [/hy4flash|hy4-flash/, 'C'],
  [/hy4|hy3/, 'B'],
  [/gemma/, 'C'],
  [/free/, 'C'],
  [/flash/, 'B'],
  [/mini|nano|tiny|small|4b/, 'C'],
];

/** 从一个 key（provider/model，model 里可能还有斜杠）里取真正的模型名：只要最后一段。 */
function modelNameOf(key) {
  const s = String(key || '');
  const part = s.indexOf('::') !== -1 ? s.split('::')[1] : s.split('/').pop();
  return String(part || '').trim();
}

/** 归一化：小写、去掉多余空格、下划线/中点统一成连字符。 */
function normalizeModelId(modelId) {
  return String(modelId || '').toLowerCase().replace(/[\s_·]+/g, '-').replace(/-+/g, '-');
}

/** 能力标签：按归一化 id 匹配，给面板和负责人看的简练小标签（不是权威评测）。 */
const MODEL_TAGS = [
  [/v4\.1/, ['推理', '代码', '主力']],
  [/v4-pro|deepseek-v4/, ['代码']],
  [/glm-5\.3|glm-5/, ['代码', '中文']],
  [/kimi/, ['长文']],
  [/minimax/, ['长文']],
  [/qwen3\.8-max|qwen3\.7-max/, ['多模态']],
  [/qwen3\.8|qwen3\.5|qwen3/, ['推理', '中文']],
  [/spark|星火|xinghuo|xingchen|星辰|astron|讯飞/, ['长文', '中文']],
  [/step-5/, ['多模态']],
  [/pangu/, ['中文']],
  [/vision|-vl/, ['视觉']],
  [/flash/, ['快速']],
  [/free/, ['免费']],
  [/mini|nano|tiny|small|4b/, ['小模型']],
];


// ---- 模型标签 / 备注（用户自定义，供负责人与面板查看）----
// 独立存档：agi-model-tags.json，key = 'provider::model'。
// 三块分开存：userTags（用户自己加的，永不覆盖）、autoTags（按渠道+版本推断，可刷新）、note（备注，从不进标签）。
const modelTagsFile = () => path.join(dshHome(), 'agi-model-tags.json');
let modelTagsCache = { key: '', data: null };

function readModelTags() {
  const file = modelTagsFile();
  let st;
  try { st = fs.statSync(file); } catch { return { version: 1, models: {} }; }
  const key = file + '|' + st.size + '|' + Math.floor(st.mtimeMs);
  if (modelTagsCache.data && modelTagsCache.key === key) return modelTagsCache.data;
  let data = { version: 1, models: {} };
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = { version: 1, models: {} }; }
  if (!data.models || typeof data.models !== 'object') data.models = {};
  modelTagsCache = { key, data };
  return data;
}

function writeModelTags(data) {
  const file = modelTagsFile();
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { /* 目录已存在 */ }
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  modelTagsCache = { key: '', data: null };
}

// 公允标签表：逐条来自公开资料（社区榜单 / 厂商公告 / 模型卡），带来源与核对日期。
// 只在命中时才用；没命中的模型退回内置能力表（tagsFor）并标「未核对」。
// 维护原则：能写具体出处的才写，写不出出处的不进这张表。
const PUBLIC_TAGS = [
  { re: /v4\.1[-_.]?flash[-_.]?1017|flash-1017/i, tags: ['推理', '代码', '长文', '多模态', '开源', '评测版'],
    source: 'HuggingFace deepseek-ai/DeepSeek-V4.1-Flash-1017 + BenchGecko（1M 上下文 / 多模态 / 开源）', at: '2026-11-30' },
  { re: /deepseek.*v4\.1.*flash|v4\.1.*flash/i, tags: ['推理', '代码', '长文', '多模态', '开源'],
    source: 'BenchGecko DeepSeek V4.1 Flash：1M 上下文、多模态、coding 54.2', at: '2026-11-30' },
  { re: /deepseek.*v4\.1.*pro|v4\.1.*pro/i, tags: ['推理', '代码', '长文'], source: 'DeepSeek 官方模型说明', at: '2026-11-30' },
  { re: /glm-5\.3.*flash/i, tags: ['代码', '多模态', '中文', '高性价比'],
    source: '智谱公告：320B-A18B 原生多模态，AA Intelligence 57，编程≈Opus 4.8', at: '2026-11-30' },
  { re: /glm-5\.3|glm-5\b/i, tags: ['推理', '代码', '中文'], source: '智谱 GLM-5 系列公告', at: '2026-11-30' },
  { re: /kimi.*k3\.1|k3\.1/i, tags: ['长文', '代码', '视觉', 'Agent', '推理'],
    source: 'Kimi 平台文档：3T 参数、100 万上下文、视觉输入，代码/3D/金融/长程 Agent', at: '2026-11-30' },
  { re: /qwen.*max|qwen3\.8-?max/i, tags: ['推理', '多模态', '中文'], source: '阿里云百炼：Max=效果优先，支持文本/图像/视频输入', at: '2026-11-30' },
  { re: /qwen.*flash|qwen3\.8-?flash/i, tags: ['多模态', '中文', '高性价比'], source: '阿里云百炼：Flash=成本优先，支持文本/图像/视频输入', at: '2026-11-30' },
  { re: /qwen/i, tags: ['中文', '多模态'], source: '阿里云百炼模型列表', at: '2026-11-30' },
  { re: /spark|星火|xinghuo|xingchen|iflytek/i, tags: ['中文', '长文', '语音'], source: '讯飞星火公开资料', at: '2026-11-30' },
  { re: /minimax/i, tags: ['长文', '中文'], source: 'MiniMax 公开资料', at: '2026-11-30' },
  { re: /pangu|盘古/i, tags: ['中文'], source: '华为盘古公开资料', at: '2026-11-30' },
  { re: /hy4|hy3|hunyuan|混元/i, tags: ['中文'], source: '腾讯混元公开资料', at: '2026-11-30' },
  { re: /gemma/i, tags: ['开源', '小模型'], source: 'Google Gemma 模型卡', at: '2026-11-30' },
];

/** 命中公允标签表 → {tags, sources, checkedAt, verified}；没命中 verified=false。 */
function publicTagsOf(blob) {
  const text = String(blob || '');
  for (const row of PUBLIC_TAGS) {
    if (row.re.test(text)) return { tags: row.tags.slice(), sources: [row.source], checkedAt: row.at, verified: true };
  }
  return { tags: [], sources: [], checkedAt: null, verified: false };
}
// 渠道标签：只看 provider 串，识别不出来就不加（宁可少一个标签，别贴错）
const CHANNEL_TAGS = [
  [/deepseek/, 'DeepSeek'],
  [/siliconflow/, 'SiliconFlow'],
  [/openrouter/, 'OpenRouter'],
  [/google|gemini/, 'Google'],
  [/ollama/, 'Ollama'],
  [/volc|doubao|火山/, '火山'],
  [/groq/, 'Groq'],
  [/mistral/, 'Mistral'],
  [/codearts/, 'CodeArts'],
  [/workbuddy|work-buddy/, 'WorkBuddy'],
  [/\bbuddy\b/, 'Buddy'],
  [/our-free-model|\bfree\b/, '免费渠道'],
  [/\bxf\b|spark|iflytek|xinghuo/, '讯飞'],
  [/dashscope|aliyun|qwen/, '阿里云'],
  [/moonshot|kimi/, 'Moonshot'],
  [/zhipu|bigmodel|glm/, '智谱'],
  [/baidu|qianfan|wenxin/, '百度'],
  [/openai|gpt/, 'OpenAI'],
  [/anthropic|claude/, 'Claude'],
];

/** 按渠道 + 版本/档位关键字快速推断标签（纯规则，不调模型、几十微秒）。 */
function inferModelTags(provider, id, name) {
  const blob = String(id || '') + ' ' + String(name || '');
  // 先查公允表（有出处）；没有出处才回落到内置能力表，避免"看起来一样但其实是猜的"
  const pub = publicTagsOf(blob);
  const out = (pub.verified ? pub.tags : tagsFor(blob)).slice();
  const p = String(provider || '');
  for (const pair of CHANNEL_TAGS) {
    if (pair[0].test(p) && out.indexOf(pair[1]) === -1) out.push(pair[1]);
  }
  if (/1017/.test(blob) && out.indexOf('评测版') === -1) out.push('评测版');
  // 上限 6：公允表里最全的一条正好 6 个（含「评测版」这种关键区分项），切太紧会把它切掉
  return out.slice(0, 6);
}

/** 刷新的依据（给界面做 tooltip）：来源串 + 核对日期 + 是否核对过。 */
function tagProvenance(provider, id, name) {
  const blob = String(id || '') + ' ' + String(name || '');
  const pub = publicTagsOf(blob);
  return { sources: pub.sources, checkedAt: pub.checkedAt, verified: pub.verified };
}

/** 一条模型 → {userTags, autoTags, tags, note, locked}：userTags 在前，autoTags 去重追加。 */
function modelTagView(provider, id, name, ann) {
  const user = ann && Array.isArray(ann.userTags) ? ann.userTags.slice(0, 8) : [];
  const auto = ann && Array.isArray(ann.autoTags) ? ann.autoTags.slice(0, 6) : inferModelTags(provider, id, name);
  const tags = user.slice();
  for (const t of auto) if (tags.indexOf(t) === -1) tags.push(t);
  return {
    userTags: user, autoTags: auto, tags: tags.slice(0, 10),
    note: String((ann && ann.note) || '').slice(0, 300),
    locked: user.length > 0,            // 有自定义标签 = 智能更新不碰这个模型
    tierOverride: ['A', 'B', 'C'].indexOf(String((ann && ann.tier) || '')) >= 0 ? ann.tier : '',
    autoAt: (ann && ann.autoAt) || null,
    // 依据：给界面做 tooltip（"凭什么给这些标签"）。没出处就写「未核对」。
    tagSource: (function () {
      const pv = tagProvenance(provider, id, name);
      return pv.verified
        ? { text: pv.sources.join(' · '), checkedAt: pv.checkedAt, verified: true }
        : { text: '内置能力表推断（未核对公开资料）', checkedAt: null, verified: false };
    })(),
  };
}

/** 面板/负责人读：整份标签表（含推断结果）。 */
function modelTagsView() {
  const data = readModelTags();
  const out = {};
  for (const key of Object.keys(data.models)) {
    const [provider, ...rest] = key.split('::');
    const ann = data.models[key];
    out[key] = modelTagView(provider, rest.join('::'), ann && ann.name, ann);
  }
  return { ok: true, file: modelTagsFile(), models: out };
}

/** 存用户标签 / 备注。userTags 给数组就整体替换；note 给字符串就替换（空串=清掉）。 */
function setModelTags(input) {
  const data = readModelTags();
  const key = String((input && input.key) || ((input && input.provider) ? input.provider + '::' + input.model : '')).trim();
  if (!key || key.indexOf('::') === -1) return { ok: false, error: '缺少 key（provider::model）' };
  const ann = data.models[key] || { autoTags: [], autoAt: null };
  if (Array.isArray(input && input.userTags)) {
    const seen = [];
    for (const raw of input.userTags) {
      const t = String(raw || '').trim().slice(0, 12);
      if (t && seen.indexOf(t) === -1) seen.push(t);
    }
    ann.userTags = seen.slice(0, 8);
  }
  // 手动等级：A/B/C 三档；给空串 = 清掉、交回自动判定
  if (input && typeof input.tier === 'string') {
    const t = input.tier.trim().toUpperCase();
    if (['A', 'B', 'C'].indexOf(t) >= 0) ann.tier = t;
    else if (!t) delete ann.tier;
  }
  if (typeof (input && input.note) === 'string') ann.note = String(input.note).trim().slice(0, 300);
  // 第一次给这个模型加东西时，顺手把推断标签补上：否则列表里只剩用户标签，看不出渠道/能力
  if (!Array.isArray(ann.autoTags) || !ann.autoTags.length) {
    const [p2, ...rest2] = key.split('::');
    ann.autoTags = inferModelTags(p2, rest2.join('::'), ann.name || (input && input.name) || '');
    ann.autoAt = Date.now();
  }
  if (input && input.name) ann.name = String(input.name).slice(0, 120);
  ann.updatedAt = Date.now();
  data.models[key] = ann;
  writeModelTags(data);
  const [provider, ...rest] = key.split('::');
  return { ok: true, key, model: modelTagView(provider, rest.join('::'), ann.name, ann) };
}

/** 智能更新：只刷 autoTags。有自定义标签的模型一律跳过（不覆盖），备注永远不动。 */
function refreshModelTags(input) {
  const data = readModelTags();
  const list = Array.isArray(input && input.list) ? input.list : [];
  const updated = []; const locked = []; const unchanged = [];
  for (const item of list) {
    const provider = String(item && item.provider || '');
    const id = String(item && item.id || '');
    const name = String(item && item.name || '');
    if (!provider || !id) continue;
    const key = provider + '::' + id;
    const ann = data.models[key] || { autoTags: [], autoAt: null };
    if (Array.isArray(ann.userTags) && ann.userTags.length) { locked.push(key); continue; }
    const next = inferModelTags(provider, id, name);
    const prev = Array.isArray(ann.autoTags) ? ann.autoTags : [];
    const same = prev.length === next.length && prev.every((t, i) => t === next[i]);
    if (same) { unchanged.push(key); continue; }
    ann.autoTags = next;
    ann.autoAt = Date.now();
    // 依据一起存下来：面板 tooltip 要能说清楚"这条标签凭什么"
    const pv = tagProvenance(provider, id, name);
    ann.autoSource = pv.verified ? pv.sources.join(' · ') : '';
    ann.autoCheckedAt = pv.checkedAt;
    if (name) ann.name = name;
    data.models[key] = ann;
    updated.push({ key, tags: next, verified: pv.verified, source: ann.autoSource });
  }
  if (updated.length) writeModelTags(data);
  return { ok: true, updated: updated.length, unchanged: unchanged.length, locked: locked.length,
    skippedLocked: locked.slice(0, 20), changed: updated.slice(0, 20), file: modelTagsFile() };
}
function tagsFor(modelId) {
  const id = normalizeModelId(modelNameOf(modelId));
  const out = [];
  for (const [re, list] of MODEL_TAGS) {
    if (!re.test(id)) continue;
    for (const t of list) if (out.indexOf(t) === -1) out.push(t);
  }
  return out.slice(0, 4);
}

/** 表里命中就返回档位，没命中返回 ''（区分"没收录"和"真的 B"，否则没法做 name 优先回退）。 */
function matchTier(s) {
  const v = normalizeModelId(s);
  if (!v) return '';
  if (/路由|router|^auto$/.test(v)) return '';
  for (const [re, tier] of MODEL_TIERS) if (re.test(v)) return tier;
  return '';
}

/** 强度：S 旗舰 / A 主力 / B 够用 / C 便宜。没收录时按 B 处理，不打问号。 */
function tierOf(modelId) {
  return matchTier(modelNameOf(modelId)) || 'B';
}

/**
 * 显示名优先、id 兜底的档位：id 常被渠道截断（例如 id=codebuddy-flash 而名字是 CodeBuddy-V4.1-Flash），
 * 只看 id 会算成 B、看名字是 A——面板上就会出现"列表写 S、卡片写 B"。客户端同一条规则。
 */
export function tierOfBest(id, name) {
  return matchTier(name) || matchTier(modelNameOf(id)) || 'B';
}

// ── 模型别名表：渠道返回的名字可能被改写（比如关键词风控插件把品牌名换成别的），
// 所以档位/显示一律以 id + 本表为准，不采信渠道返回的 name。
const ALIAS_FILE_NAME = 'agi-model-aliases.json';
let aliasCache = { stamp: '', map: {} };

function aliasFile() {
  return path.join(dshHome(), ALIAS_FILE_NAME);
}

/** 读别名表：{ "<id尾段>": { "model": "<真实模型名>", "tier": "A" } }。 */
function aliasMap() {
  try {
    const st = fs.statSync(aliasFile());
    const stamp = st.mtimeMs + ':' + st.size;
    if (stamp === aliasCache.stamp) return aliasCache.map;
    const j = JSON.parse(fs.readFileSync(aliasFile(), 'utf8'));
    const map = {};
    for (const [k, v] of Object.entries(j || {})) {
      if (k.startsWith('_')) continue;
      if (typeof v === 'string') map[k] = { model: v };
      else if (v && typeof v === 'object') map[k] = v;
    }
    aliasCache = { stamp, map };
    return map;
  } catch {
    aliasCache = { stamp: '', map: {} };
    return aliasCache.map;
  }
}

/** 一个 model id 的真实身份：优先别名表，其次 id 本身。 */
export function identityOf(id) {
  const tail = String(id || '').split('/').pop().replace(/^subscription:/, '').toLowerCase();
  const a = aliasMap()[tail] || null;
  if (a) {
    return {
      name: String(a.model || id || ''),
      tier: String(a.tier || matchTier(a.model) || matchTier(id) || 'B'),
      tags: tagsFor(a.model || id),
      aliased: true,
    };
  }
  return { name: String(id || ''), tier: matchTier(modelNameOf(id)) || 'B', tags: tagsFor(modelNameOf(id)), aliased: false };
}

const ALLOW_FILE_NAME = 'agi-lead-models.json';

function allowlistFile() {
  return path.join(dshHome(), ALLOW_FILE_NAME);
}

/** 名单存在插件自己的文件里，面板能直接改；设置页里写的那份优先级更高。 */
function readAllowlistFile() {
  try {
    const data = JSON.parse(fs.readFileSync(allowlistFile(), 'utf8'));
    return Array.isArray(data.models) ? data.models.map((x) => String(x)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function writeAllowlistFile(models) {
  const list = (Array.isArray(models) ? models : []).map((x) => String(x || '').trim()).filter(Boolean);
  const p = allowlistFile();
  const tmp = p + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  try {
    fs.writeFileSync(tmp, JSON.stringify({ models: list, updatedAt: Date.now() }, null, 2), 'utf8');
    fs.renameSync(tmp, p);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* 临时文件没留下 */ }
    throw e;
  }
  return list;
}

/** 名单查询：返回 { allowed: Set<key>, tierOfKey(key), list: [{key, tier}] } */
function allowlistInfo(cfg = {}) {
  const fromCfg = parseAllowlist(cfg.leadModelAllowlist);
  const entries = fromCfg.length
    ? fromCfg
    : readAllowlistFile().map((key) => ({ key: key, tier: null }));
  const map = new Map();
  for (const e of entries) {
    const tier = e.tier || tierOf(modelNameOf(e.key));
    map.set(e.key, tier);
  }
  return {
    empty: map.size === 0,
    has: (key) => map.has(key),
    tier: (key) => map.get(key) || tierOf(modelNameOf(key)),
    list: [...map.entries()].map(([key, tier]) => ({ key, tier })),
    source: fromCfg.length ? 'config' : (map.size ? 'file' : 'none'),
  };
}

/** 换某个成员的模型（人可以点，负责人也可以调）。名单非空时，名单外的模型一律拒绝。 */
async function teamSetModel(sc, input, cfg = {}, opts = {}) {
  // enforce=false 是"人点的"路径（面板下拉）：人手选什么就是什么，不受负责人名单限制；
  // 工具路径（负责人自己调 team_set_model）仍然按名单拦，防止它乱挑贵的/不可用的模型。
  const data = readTeams();
  const { team, member } = findMember(data, String(input.teamId || '').trim(), String(input.memberId || '').trim());
  if (!team) return { ok: false, error: '找不到团队，用 team_list 看 teamId' };
  if (!member) return { ok: false, error: '找不到成员，用 team_list 看 memberId' };
  const provider = String(input.provider || '').trim();
  const model = String(input.model || '').trim();
  if (!provider || !model) return { ok: false, error: 'provider 和 model 都要给' };
  const allow = allowlistInfo(cfg);
  const key = provider + '/' + model;
  if (opts.enforce !== false && !allow.empty && !allow.has(key)) {
    return { ok: false, error: '这个模型不在负责人可用名单里：' + key + '。名单：' + allow.list.map((x) => x.key + '（' + x.tier + '）').join(', ') };
  }
  const res = await applyModel(sc, refOf(member), provider, model);
  if (!res.applied) return { ok: false, error: '切换失败：' + res.error };
  member.model = { provider, model, applied: true, name: String(input.name || '').trim() || null };
  member.updatedAt = Date.now();

  // "成员模型跟随负责人"：改负责人自己的模型时，把还没单独指定过模型的成员一起带过去。
  // （建组时负责人模型可能还没选，所以这条不能只在建组那一刻做。）
  const propagated = [];
  if (member.isLead === true && String(team.memberModelMode || '') === 'lead') {
    for (const m of team.members || []) {
      // 只在"从没单独指定过"时跟随；跟过一次的（followedLead）继续跟，用户手动指定过的就不再动
      const set = m.model && m.model.provider && m.model.model;
      if (m.isLead === true || (set && !m.model.followedLead)) continue;
      const one = await applyModel(sc, refOf(m), provider, model);
      if (one.applied) { m.model = { provider, model, applied: true, followedLead: true }; m.updatedAt = Date.now(); propagated.push(m.id); }
    }
  }
  writeTeams(data);
  return { ok: true, teamId: team.id, memberId: member.id, role: member.role, model: member.model,
    propagated,
    // 不准出现 undefined：宿主按「无损 JSON」校验工具输出，任何 undefined 字段都会让整次调用被判
    // invalid output（改动其实已经生效，但模型看到的是失败）。要给就给空串，或者干脆不给这个键。
    ...(propagated.length ? { note: '已把 ' + propagated.length + ' 个未指定模型的成员一起改成同一个模型' } : {}) };
}

/** 标识默认色板：按团队序号循环取，保证相邻团队颜色不同。 */
const TAG_PALETTE = ['#e11d48', '#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d'];

/** 团队视图：成员 + 成员会话的实时状态（合并 session 摘要）。 */
/** 负责人排最前，其余按建组顺序。 */
function leadFirst(a, b) {
  return (b && b.isLead ? 1 : 0) - (a && a.isLead ? 1 : 0);
}

async function teamView(teamId, opts) {
  // boardView 里有 O(n²) 的写作用域比较：每个团队只算一次，别在成员循环里重复算
  const boardCache = new Map();
  const boardFor = function (t) {
    if (!boardCache.has(t.id)) boardCache.set(t.id, boardView(t));
    return boardCache.get(t.id);
  };
  // opts.estimate = 宿主 tokenMeter.estimateMessage；不给就退回粗估
  const estimate = opts && typeof opts.estimate === 'function' ? opts.estimate : null;
  const data = readTeams();
  const summaries = new Map((await sessionsSnapshot()).map((s) => [s.sessionId, s]));
  const all = data.teams || [];
  const teams = await Promise.all(all.map((t, index) => ({ t, index })).filter(({ t }) => !teamId || t.id === teamId).map(async ({ t, index }) => ({
    id: t.id,
    name: t.name,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt || null,
    task: t.task || null,
    // 排序列用：这个团队最近一次「在做事」的时间（团队/任务/成员/成员会话/群聊取最大）
    lastActiveAt: (function () {
      let at = Number(t.updatedAt) || Number(t.createdAt) || 0;
      for (const k of (Array.isArray(t.tasks) ? t.tasks : [])) {
        at = Math.max(at, Number(k.updatedAt) || 0, Number(k.createdAt) || 0, Number(k.submittedAt) || 0);
      }
      for (const m of (t.members || [])) {
        at = Math.max(at, Number(m.updatedAt) || 0, Number(m.createdAt) || 0);
        for (const r of (Array.isArray(m.reports) ? m.reports : [])) at = Math.max(at, Number(r.at) || 0);
        const s = summaries.get(sidOf(m));
        if (s && s.lastAt) at = Math.max(at, Number(s.lastAt) || 0);
      }
      try { at = Math.max(at, fs.statSync(teamChatFile(t.id)).mtimeMs || 0); } catch {}
      return at || null;
    })(),
    // symbol 留空 = 不显示方块；color 恒有（整行淡色底要用），老存档按序号取色板
    tag: {
      symbol: String((t.tag && t.tag.symbol) || '').trim(),
      color: (t.tag && t.tag.color) || TAG_PALETTE[index % TAG_PALETTE.length],
    },
    boundSessionId: t.boundSessionId || null,
    origin: t.origin || null,
    memoryFrom: Array.isArray(t.memoryFrom) ? t.memoryFrom.slice() : [],
    worktree: t.worktree || null,
    memberModelMode: t.memberModelMode || null,
    approvalMode: t.approvalMode === 'user' ? 'user' : 'lead',
    conflict: t.conflict || null,
    // 必须把开关状态吐给面板：漏了这个字段，前端拿到 undefined 就永远显示"关"，
    // 而守卫读的是存档里的真实值 → 面板说没开、实际在拦，且点按钮发的是"开"（本来就是开）
    // 所以怎么点都打不开，也关不掉。
    leadGuard: t.leadGuard || null,
    sayMode: t.sayMode || null,   // 面板「补话」默认发送方式；没设置过 = queue（旧存档行为不变）
    tasks: boardFor(t),
    reviewCount: boardFor(t).filter(function (x) { return x.status === 'review'; }).length,
    members: await Promise.all((t.members || []).slice().sort(leadFirst).map(async (m) => {
      const s = summaries.get(sidOf(m)) || null;
      return {
        id: m.id,
        role: m.role,
        preset: m.preset,
        isLead: m.isLead === true,
        isProbe: m.isProbe === true,
        isTemp: m.isTemp === true,
        model: m.model || null,
        modelInfo: m.model && m.model.provider
          ? (function () {
              const id = identityOf(m.model.model)
              // 用户标签 / 备注也带给负责人（team_list、面板卡片 tooltip 都用得上）；备注不进标签数组
              const ann = readModelTags().models[m.model.provider + '::' + m.model.model] || null
              const tv = modelTagView(m.model.provider, m.model.model, m.model.name, ann)
              return { provider: m.model.provider, model: m.model.model,
                // 渠道返回的 name 可能被改写（品牌替换类插件），只在别名表也没登记时用它做展示
                name: id.aliased ? id.name : (m.model.name || id.name),
                tier: id.tier,
                tags: tv.tags.length ? tv.tags : id.tags, userTags: tv.userTags, autoTags: tv.autoTags,
                note: tv.note, aliased: id.aliased, applied: m.model.applied !== false };
            })()
          : null,
        brief: m.brief,
        // 暂停/停止必须可见：负责人看不到这两个时间戳，就会往已经停下的成员身上继续派活
        pausedAt: m.pausedAt || null,
        stoppedAt: m.stoppedAt || null,
        paused: !!m.pausedAt,
        tasks: Array.isArray(m.tasks) ? m.tasks : (m.brief ? [m.brief] : []),
        reports: Array.isArray(m.reports) ? m.reports.slice(-3) : [],
        sessionId: sidOf(m),
        workspaceId: m.workspaceId || null,
        cwd: m.cwd || (s && s.cwd) || null,
        worktree: m.worktree || null,
        delivery: m.delivery || null,
        createdAt: m.createdAt,
        // preview 不再进 payload：成员卡已经不放"它最后一句"了，这里再读 512KB 纯属浪费 IO
        // 以前这里少了个 await：pressureOf 是 async，Promise 被 JSON 化成 {}，
        // 面板那条压力条于是永远显示 1%。现在跟 stats 一起 await。
        pressure: await pressureOf(s && s.logPath, estimate),
        stats: await usageOf(s && s.logPath),
        // 卡片上的任务摘要改成"任务板里的活"：进行中 / 待审议 / 待办 各几条 + 下一条标题
        board: (function () {
          const mine = boardFor(t).filter(function (x) { return x.owner === m.id; });
          const count = function (st) { return mine.filter(function (x) { return x.status === st; }).length; };
          const doingN = count('doing');
          // 成员停了，他名下「进行中」的活就是停着的：单独报 paused，卡片上不再显示成进行中
          const pausedN = m.pausedAt ? doingN : 0;
          const next = mine.filter(function (x) { return x.status === 'review' || x.status === 'doing'; })[0]
            || mine.filter(function (x) { return x.status === 'pending'; })[0] || null;
          return { doing: m.pausedAt ? 0 : doingN, paused: pausedN, review: count('review'), pending: count('pending'), done: count('done'),
            rejected: count('rejected'), total: mine.length, next: next ? { id: next.id, subject: next.subject, status: next.status } : null };
        })(),
        session: s ? {
          title: s.title, active: s.active, running: !!s.running, lastSeq: s.lastSeq,
          lastType: s.lastType, lastAt: s.lastAt, bytes: s.bytes, cwd: s.cwd,
        } : null,
      };
    })),
  })));
  const view = { ok: true, teams, file: teamFile(), modeOn: Array.from(readModeSet()), modeFile: modeFile() };
  // 内容指纹：HTTP 层转成弱 ETag。面板 5 秒一拍，没变化就回 304（不重建 JSON、不重渲染）。
  view.rev = weakEtag(view);
  return view;
}

function newId(prefix) {
  return prefix + '-' + randomUUID().slice(0, 8);
}

export { stopMembers };
/** 测试钩子：性能回归测试要直接打快照层（不进公共 API）。 */
export const __test = { sessionsSnapshot, invalidateSessions, inflight, inflightAt, markInflight, dropInflight, pruneInflight, harnessProbe };
export { teamView, createTeam, sendToMember, teamAssign, teamReport, teamSetModel, bindTeam, deleteTeam, attachToWorkspace, readTeams, writeTeams, previewOf, pressureOf, usageOf, modelTagsView, setModelTags, refreshModelTags, inferModelTags, modelTagView, readModelTags, boardAdd, boardUpdate, boardView, boardLines, stopMember, driveAllowed, teamFile, tierOf, tagsFor, modelNameOf, allowlistInfo, readAllowlistFile, writeAllowlistFile, allowlistFile };


/** 工作目录解析：展开开头的 ~（别的用户直接填 ~/proj 也能用）；显式目录 → 队长/发起会话目录 → defaultCwd → 当前用户 home。 */
export function resolveCwd(input, cfg, fallback) {
  return path.resolve(expandHome(input) || expandHome(fallback) || expandHome(cfg && cfg.defaultCwd) || os.homedir());
}

/** 队长的当前工作目录：取宿主实时会话的 session.header.cwd（取不到返回空串，由 resolveCwd 继续兜底）。 */
function sessionCwdOf(ctx, sid) {
  try {
    const bare = String(sid || '').replace(/^session-/, '');
    if (!bare) return '';
    const store = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : null;
    const live = store && typeof store.get === 'function' ? (store.get('session-' + bare) || store.get(bare)) : null;
    const cwd = live && live.header && live.header.cwd;
    return typeof cwd === 'string' ? cwd : '';
  } catch { return ''; }
}

/** 工具调用方自己的会话目录（exec.agent.session）：建队/开独立会话没显式给 cwd 时默认跟随它。 */
function execCallerCwd(exec) {
  try {
    const s = exec && exec.agent && exec.agent.session;
    const cwd = s && s.header && s.header.cwd;
    return typeof cwd === 'string' ? cwd : '';
  } catch { return ''; }
}

/**
 * 生成一次建队/派活用的预设选择器（只拉一次 agentPresets.list()，不会每个成员查一次注册表）。
 * 跨用户兼容：想要的预设没注册、或 DSH 0.4 list() 标了 broken（加载诊断失败）时，
 * 依次退到 defaultPreset → 宿主 defaultId → yuansheng → standard/ptc，不把一个不存在的预设 id 硬塞给 sessionController。
 */
export async function buildPresetResolver(ctx) {
  let reg = null;
  try { reg = ctx && typeof ctx.get === 'function' ? ctx.get('agentPresets') : null; } catch { reg = null; }
  if (!reg || typeof reg.list !== 'function') {
    return (wanted, fallbackCfg) => normalizePreset(wanted, fallbackCfg || 'yuansheng');
  }
  let rows = null;
  try { rows = await reg.list(); } catch { rows = null; }
  if (!Array.isArray(rows) || !rows.length) {
    return (wanted, fallbackCfg) => normalizePreset(wanted, fallbackCfg || 'yuansheng');
  }
  const healthy = new Set(rows.filter((r) => r && r.id && !r.broken).map((r) => String(r.id)));
  const all = new Set(rows.filter((r) => r && r.id).map((r) => String(r.id)));
  let defId = '';
  try { defId = String((typeof reg.defaultId === 'function' ? reg.defaultId() : reg.defaultId) || '').trim(); } catch { defId = ''; }
  return (wanted, fallbackCfg) => {
    const fb = String(fallbackCfg || '').trim() || 'yuansheng';
    const w = normalizePreset(wanted, fb);
    const cands = [w, fb, defId, 'yuansheng', 'standard', 'ptc'];
    for (const c of cands) if (c && healthy.has(c)) return c;
    for (const c of cands) if (c && all.has(c)) return c;
    const firstRow = rows.find((r) => r && r.id && !r.broken) || rows.find((r) => r && r.id);
    return firstRow ? String(firstRow.id) : (defId || 'standard');
  };
}

/** 预设归一化：认识的中文别名转 id，不认识的**原样传**，由宿主判定（这样用户自定义的模式也能用）。 */
function normalizePreset(value, fallback) {
  const raw = String(value || '').trim();
  if (!raw) {
    const fb = String(fallback || 'yuansheng').trim();
    return PRESET_ALIAS[fb] || fb;
  }
  return PRESET_ALIAS[raw] || raw;
}

/**
 * 把会话挂到同目录的工作区（侧栏才看得见）。
 * 用宿主现有服务：workspaceRegistry.resolveByPath(path) 找不到就 create(path)，
 * 再 workspace.attachSession(sessionId)。失败不影响会话本身，只影响侧栏可见性。
 */
/** 工作区主目录：DSH 0.4 起 path 移进默认环境的 resources，旧版才挂在 ws.path 上。 */
function workspaceDir(reg, ws) {
  try {
    if (reg && reg.environments && typeof reg.environments.mainDirectory === 'function' && ws && ws.defaultEnvironmentId) {
      const dir = reg.environments.mainDirectory(ws.defaultEnvironmentId);
      if (dir) return dir;
    }
  } catch { /* 读不到就退回旧字段 */ }
  return (ws && ws.path) || '';
}

async function attachToWorkspace(ctx, sessionId, cwd) {
  try {
    const reg = ctx && typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : null;
    if (!reg) return { attached: false, reason: 'no workspaceRegistry' };
    let ws = null;
    if (typeof reg.resolveByPath === 'function') ws = await reg.resolveByPath(cwd);
    if (!ws && typeof reg.create === 'function') ws = await reg.create(cwd);
    if (!ws || typeof ws.attachSession !== 'function') return { attached: false, reason: 'no workspace for ' + cwd };
    await ws.attachSession(sessionId);
    return { attached: true, workspaceId: ws.id, path: workspaceDir(reg, ws) || cwd };
  } catch (e) {
    return { attached: false, reason: String((e && e.message) || e).slice(0, 120) };
  }
}

/** 新建的团队会话标题钉成职位名：sessionTitle.rename 以 user 来源固定标题，自动标题（从首句 prompt 截的「你是…」）不会再覆盖。 */
function renameHostSession(ctx, sessionId, title) {
  try {
    const sessions = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : null
    const st = ctx && typeof ctx.get === 'function' ? ctx.get('sessionTitle') : null
    if (!sessions || !st || typeof st.rename !== 'function' || typeof sessions.get !== 'function') return false
    const bare = String(sessionId || '').replace(/^session-/, '')
    let sess = sessions.get('session-' + bare) || sessions.get(bare)
    if (!sess) {
      try { const agents = ctx.get('agents'); const ag = agents && typeof agents.get === 'function' ? agents.get('session-' + bare) : null; sess = ag && ag.session } catch { sess = null }
    }
    if (!sess) return false
    st.rename(sess, String(title || '').trim())
    return true
  } catch { return false }
}

/** 组建团队：每个成员开一个独立会话；可选再开一个"负责人"会话做智能指派（planner→worker）。 */
async function createTeam(sc, cfg, input, ctx, callerSid) {
  const name = String(input.name || '').trim() || '未命名团队';
  // 本次团队总任务（可选）：写进负责人/成员开场提示，面板与工具建队都能传
  const task = String(input.task || '').trim().slice(0, 4000);
  // 负责人显示名：默认「负责人」，面板与 team_create 工具都可自定义（如 队长 / 主编）
  const leadRole = String(input.leadRole || input.leadName || '').trim().slice(0, 40) || '负责人';
  const tag = {
    symbol: String((input.tag && input.tag.symbol) || '').trim().slice(0, 2) || '',
    color: /^#[0-9a-f]{3,8}$/i.test(String((input.tag && input.tag.color) || '')) ? String(input.tag.color) : '#2563eb',
  };
  // selfLead：不新开负责人会话，直接用发起建组的那个人（当前对话）当负责人
  const selfLeadSid = String(callerSid || '').replace(/^session-/, '');
  // 探针队：成员全是测试会话，删队/回收时可以整队清掉（正常成员的会话永不回收）
  const isProbeTeam = input.probe === true;
  // 工具建组也默认「发起对话就是负责人」：负责人不出现在面板里，权限就没法由他审
  const selfLead = (input.selfLead === true || String(input.via || '') === 'tool' || isProbeTeam) && !!selfLeadSid;
  const useLead = input.lead === true || input.leadMode === 'assign' || selfLead;
  // 成员模型：follow（跟负责人，默认）/ default（各用默认）/ 行内单独指定优先
  const memberModelMode = String(input.memberModelMode || (useLead ? 'lead' : 'default'));
  const membersIn = Array.isArray(input.members) ? input.members : [];
  const pickPreset = await buildPresetResolver(ctx);
  const clean = membersIn
    .map((m) => {
      const role = String((m && m.role) || '').trim() || '成员'
      const raw = String((m && m.brief) || (m && m.task) || '').trim()
      return {
        role,
        preset: pickPreset(m && m.preset, cfg.defaultPreset),
        // 任务留空：按职位名分工（brief 存职位名，auto 标记让首句 prompt 说明按职位负责）
        brief: raw || role,
        auto: !raw,
        model: m && m.model && m.model.provider && m.model.model
          ? { provider: String(m.model.provider), model: String(m.model.model) }
          : null,
      }
    })
    .filter((m) => m.brief || useLead);
  if (!clean.length) return { ok: false, error: '至少要有一个成员' };
  // 没有负责人不能成团：要么发起方自己当负责人（selfLead），要么显式要一个负责人会话（lead:true）。
  // 两头都没有 = 一堆没人派活、没人验收的会话，等于又开了一堆独立对话。
  if (!useLead) {
    return { ok: false, error: '团队必须有负责人：要么由发起建组的这个对话当负责人（selfLead:true，工具建队默认就是），要么用 lead:true 再开一个负责人会话。没有负责人不能成团。' };
  }
  if (!useLead && clean.some((m) => !m.brief)) return { ok: false, error: '每个成员都要写任务，或者打开「由负责人指派」' };
  const total = clean.length + (useLead && !selfLead ? 1 : 0);
  if (total > 7) return { ok: false, error: '最多 6 个成员 + 1 个负责人' };
  await pruneInflight();
  if (inflight.size + total > MAX_INFLIGHT) return { ok: false, error: '在跑的会话太多（上限 ' + MAX_INFLIGHT + '），先收掉一些' };
  const cwd = resolveCwd(input.cwd, cfg, input.callerCwd || sessionCwdOf(ctx, callerSid));
  if (!fs.existsSync(cwd)) return { ok: false, error: 'cwd 不存在：' + cwd };

  // 团队记忆继承（2026-12-21）：新队默认继承发起会话当前所在团队（含这些队自己继承来的）的团队记忆，
  // 换新团队不丢老队经验。显式传 memoryFrom（teamId 数组；空数组 = 不继承）可覆盖。
  const family = readTeams();
  const knownTeams = Array.isArray(family.teams) ? family.teams : [];
  const creator = String(callerSid || input.sessionId || selfLeadSid || '').replace(/^session-/, '');
  const inheritIds = [];
  const addInherit = function (raw) {
    const id = String(raw || '').trim().replace(/^team:/, '');
    if (id && inheritIds.indexOf(id) < 0) inheritIds.push(id);
  };
  const addTeamAndSources = function (t) {
    if (!t || !t.id) return;
    addInherit(t.id);
    for (const src of (Array.isArray(t.memoryFrom) ? t.memoryFrom : [])) addInherit(src);
  };
  if (input.memoryFrom !== undefined && input.memoryFrom !== null) {
    const list = Array.isArray(input.memoryFrom) ? input.memoryFrom : String(input.memoryFrom).split(/[,\s]+/);
    for (const raw of list) addTeamAndSources(knownTeams.find((t) => t.id === String(raw || '').trim().replace(/^team:/, '')));
  } else if (creator) {
    for (const t of knownTeams) {
      const isMember = (t.members || []).some((m) => String((m && m.sessionId) || '').replace(/^session-/, '') === creator);
      const isOrigin = !!(t.origin && String(t.origin.sessionId || '').replace(/^session-/, '') === creator);
      if (isMember || isOrigin) addTeamAndSources(t);
    }
  }

  const team = { id: newId('team'), name: isProbeTeam ? ('探针：' + name) : name, tag, createdAt: Date.now(), memberModelMode, ...(task ? { task } : {}), members: [],
    // 继承哪些旧团队的团队记忆（scopeCtx 读侧按它放行；新写入仍归本队）
    memoryFrom: inheritIds,
    // 成员权限申请谁来答：lead = 负责人代审（默认，不再逐条弹给用户）；user = 交给用户
    approvalMode: String(input.approvalMode || 'lead') === 'user' ? 'user' : 'lead',
    // 团队运行三项：建队时一次定好（面板上的芯片写的是同一份存档字段）
    leadGuard: { on: input.leadGuard === true || (input.leadGuard && input.leadGuard.on === true), at: Date.now() },
    sayMode: { mode: String((input.sayMode && input.sayMode.mode) || input.sayMode || 'queue') === 'interrupt' ? 'interrupt' : 'queue', at: Date.now() },
    conflict: { mode: ['abort', 'delegate', 'keep'].indexOf(String((input.conflict && input.conflict.mode) || input.conflict || '')) >= 0
      ? String((input.conflict && input.conflict.mode) || input.conflict) : 'abort', at: Date.now() },
    // Policy：谁在什么时候发起的这次建组，后续派活要按这个判授权
    origin: { sessionId: String(callerSid || '').replace(/^session-/, '') || null, at: Date.now(), via: input && input.via ? String(input.via) : 'tool' } };
  const failures = [];

  // 先建成员：负责人要能按 memberId 派活。
  const wantWorktree = input.worktree === true || (input.worktree && input.worktree.on === true);
  // 建完跑不跑仓库里的初始化命令：全局配置 worktreeSetup 兜底，建组时可单独传 setup:false 关掉
  const wantSetup = cfg.worktreeSetup !== false && input.setup !== false;
  for (const m of clean) {
    try {
      const mid = newId('m');
      let memberCwd = cwd;
      let wt = null;
      if (wantWorktree) {
        wt = createTaskWorktree({ repoCwd: cwd, teamId: team.id, memberId: mid, role: m.role });
        if (wt.ok) {
          memberCwd = wt.path;
          wt.setup = runWorktreeSetup(wt.repo, wt.path, { off: !wantSetup, download: downloadOpts(cfg) });   // 仓库自带的初始化命令（依赖、.env、迁移）
          if (wt.setup && wt.setup.ok === false) failures.push({ role: m.role, error: '环境初始化没跑通：' + wt.setup.error });
        } else failures.push({ role: m.role, error: '独立环境没开成：' + wt.error });
      }
      const created = await sc.create({ cwd: memberCwd, agentPreset: m.preset });
      const sessionId = String(created.sessionId);
      markInflight(sessionId);
      // 标题用设定职位名（在发首句 prompt 之前钉住，自动标题「你是…」不会占位）
      renameHostSession(ctx, sessionId, m.role);
      // 挂的是**源仓库**的工作区（不是 worktree 的路径）：侧栏靠团队标签区分，
      // 不给每个 worktree 单开一个工作区——那会把左栏撑满。
      const attachedTo = await attachToWorkspace(ctx, sessionId, cwd);
      let model = null;
      // 成员模型：这一行单独指了就用它；没指就按「跟负责人 / 用默认」决定
      let pick = m.model && m.model.provider && m.model.model ? m.model : null;
      if (!pick && memberModelMode === 'lead' && input.leadModel && input.leadModel.provider && input.leadModel.model) {
        pick = { provider: String(input.leadModel.provider), model: String(input.leadModel.model), name: String(input.leadModel.name || '').trim() || null };
      }
      if (pick && pick.provider && pick.model) {
        model = await applyModel(sc, sessionId, pick.provider, pick.model);
        if (model && pick.name) model.name = pick.name;
      }
      const first = m.auto ? ('按你的职位「' + m.role + '」负责这项工作：直接按职位所指动手推进，负责人会补充细节或分派更细的活。') : m.brief;
      const reportHint = '\n\n（收尾时用 team_report 把结论写成摘要交回团队：做了什么、结论、关键证据。不要贴全文。需要知道队友进展时调 team_context。）';
      // 建队第一句话就带上队友名单与板上分工：不然每个成员都以为自己在单干
      const rosterBlock = ['【团队上下文】' + team.name + ' · 你是成员「' + m.role + '」',
        team.task ? ('【团队任务】' + team.task) : '',
        team.members.length ? ('队友：' + team.members.map(function (x) { return x.role; }).concat(['你']).join('、')) : '',
        '这条会话属于团队，不要自己开子代理；需要帮手请找负责人派。'].filter(Boolean).join('\n');
      await sc.prompt(
        { requestId: randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text: rosterBlock + '\n\n【本次任务】\n' + first + reportHint }] },
        new AbortController().signal,
      );
      team.members.push({
        id: mid, role: m.role, preset: m.preset, brief: m.brief, model,
        isProbe: isProbeTeam || m.isProbe === true,
        tasks: m.brief ? [m.brief] : [], reports: [], sessionId: String(sessionId).replace(/^session-/, ''),
        // 派活的同时就落一条任务到板上：任务板不能是空的（之前建队只发 prompt，板上一片空白）
        ...(m.brief ? { _autoTask: { id: 'tk-' + randomUUID().slice(0, 8), rev: 1, subject: String(m.brief).split(/[\r\n]/)[0].slice(0, 120), description: m.brief, status: 'doing', owner: mid, blockedBy: [], writeScopes: [], createdBy: 'lead', createdAt: Date.now(), updatedAt: Date.now(), attempts: 1 } } : {}),
        workspaceId: attachedTo.workspaceId || null, createdAt: Date.now(),
        cwd: memberCwd,
        worktree: wt && wt.ok ? { path: wt.path, branch: wt.branch, baseCommit: wt.baseCommit, repo: wt.repo, setup: wt.setup || null } : null,
      });
    } catch (e) {
      failures.push({ role: m.role, error: String((e && e.message) || e).slice(0, 200) });
    }
  }
  if (!team.members.length) return { ok: false, error: '一个会话都没开出来', failures };
  // 把建队时自动生成的任务落到任务板（成员身上那份 _autoTask 只是临时载体）
  for (const m of team.members) {
    if (m._autoTask) { boardOf(team).push(m._autoTask); delete m._autoTask; }
  }

  if (useLead) {
    const leadPreset = pickPreset(input.leadPreset, 'yuansheng');
    const roster = team.members
      .map((m) => '- ' + m.role + '（memberId: ' + m.id + '）' + (m.brief && m.brief !== m.role ? '：' + m.brief : '：按职位负责'))
      .join('\n');
    const leadBrief = [
      '你是团队「' + name + '」的负责人（lead）。成员：',
      roster,
      ...(team.task ? ['', '【这次要完成的任务】', team.task] : []),
      '',
      '【铁律 · 先做这两件事，不要等用户提醒】',
      (selfLead
        ? '0. 先 get_goal 看当前目标：没有目标（或上一条已 complete）就立刻 create_goal，把用户这次要的最终结果写成 objective；已有 active 就 update_goal(edit) 对齐。用户没明说「建目标」也要建。'
        : '0. 先 get_goal 看当前目标；没有 active 目标就如实告诉用户需要他创建/恢复（建队时开的独立负责人会话没有直接人类回合，宿主不允许它 create_goal）。'),
      '1. 看完目标立刻拆解并 team_assign 派活：按成员职责把能并行的活分出去，首轮至少派出一条（先 team_board_list 看已有任务，同一条就带 taskId 派，避免重复）；不要只回计划、不要先自己动手。',
      '2. 每轮先 team_list / team_board_list 看谁空闲、谁交活：空闲就补派；成员交回后先用 team_board_update approve / reject 逐条验收（写清批注），清完待审议再派下一步，不要攒着等用户提醒。',
      '',
      '你的职责是拆解与分派，不是替他们干活：',
      '3. 用 team_assign(teamId="' + team.id + '", memberId, task) 把每一步派给合适的成员；',
      '4. 用 team_send 给成员补一句（纠偏、追问、追加交付要求）；',
      '5. 觉得某个活需要更强的模型，用 team_set_model(teamId, memberId, provider, model) 给它换模型；',
      '6. 成员做完会调 team_report 交摘要，系统会把待审议任务通知你；用 team_list 读 reports、用 team_board_list 看任务板，逐条 team_board_update approve/reject 验收，别让它们把全文贴回来。',
      (function () {
        const allow = allowlistInfo(cfg);
        if (allow.empty) return '   模型不限，你自己判断哪个活该用哪个（S 旗舰 / A 主力 / B 够用 / C 便宜小模型）。';
        return '   你能换的模型只有这些（名单外的会被拒），括号里是强度：' +
          allow.list.map((x) => x.key + '（' + x.tier + '）').join('、') +
          '。派重活给 S/A，轻活给小模型省钱。';
      })(),
      '先给每个成员派第一个任务（别派一模一样的活），然后逐个盯进度。',
      '派活权限：只有你这个负责人（或当初发起建组的那个会话）能调 team_assign，其它会话调用会被拒。',
      '要另开新队：用户明确要求建队就直接调 team_create；你先提议时在对话里说明短队名 + 成员职务 + 各自任务，等用户同意后再调；队名和 role 都按职务写，不用模型名或长描述。',
    ].join('\n');
    // 用当前对话当负责人：不新开会话，直接把发起建组的那个人登记成负责人，并把派活说明投递给它
    if (selfLead) {
      try {
        team.members.push({
          id: newId('m'), role: leadRole, preset: null, isLead: true, selfLead: true, model: null,
          brief: '拆分与分派：' + name, tasks: [], reports: [],
          sessionId: selfLeadSid, workspaceId: null, cwd: cwd, createdAt: Date.now(),
        });
        await sc.prompt(
          { requestId: randomUUID(), sessionId: 'session-' + selfLeadSid, mode: 'queue', content: [{ type: 'text', text: leadBrief }] },
          new AbortController().signal,
        );
      } catch (e) {
        failures.push({ role: leadRole + '（当前对话）', error: String((e && e.message) || e).slice(0, 200) });
      }
      const data = readTeams();
      data.teams.push(team);
      team.worktree = team.worktree || { on: wantWorktree, at: Date.now() };
      writeTeams(data);
      const modeOnSelf = [];
      for (const m of team.members) modeOnSelf.push(sidOf(m));
      if (team.origin && team.origin.sessionId) modeOnSelf.push(team.origin.sessionId);
      if (modeOnSelf.length) {
        const on = new Set(readModeSet());
        for (const sid of modeOnSelf) if (sid) on.add(sid);
        writeModeSet(on);
      }
      return { ok: true, team: { id: team.id, name: team.name, members: team.members }, file: teamFile(), failures, modeOn: modeOnSelf, selfLead: true };
    }
    try {
      const created = await sc.create({ cwd, agentPreset: leadPreset });
      const sessionId = String(created.sessionId);
      markInflight(sessionId);
      // 独立负责人会话的标题按负责人名字/职位名钉住，不用首句「你是团队…」自动截断
      renameHostSession(ctx, sessionId, leadRole);
      const leadAttached = await attachToWorkspace(ctx, sessionId, cwd);
      let leadModel = null;
      if (input.leadModel && input.leadModel.provider && input.leadModel.model) {
        leadModel = await applyModel(sc, sessionId, input.leadModel.provider, input.leadModel.model);
        if (leadModel && input.leadModel.name) leadModel.name = String(input.leadModel.name).trim();
      }
      await sc.prompt(
        { requestId: randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text: leadBrief }] },
        new AbortController().signal,
      );
      team.members.push({
        id: newId('m'), role: leadRole, preset: leadPreset, isLead: true, model: leadModel,
        brief: '拆分与分派：' + name, tasks: [], reports: [], sessionId: String(sessionId).replace(/^session-/, ''),
        workspaceId: leadAttached.workspaceId || null, cwd: cwd, createdAt: Date.now(),
      });
    } catch (e) {
      failures.push({ role: leadRole, error: String((e && e.message) || e).slice(0, 200) });
    }
  }

  const data = readTeams();
  data.teams.push(team);
  team.worktree = team.worktree || { on: wantWorktree, at: Date.now() };
  writeTeams(data);

  // 建完就把这几个会话的团队模式打开：负责人/成员这才拿得到 team_* 工具
  const modeOn = [];
  for (const m of team.members) modeOn.push(sidOf(m));
  if (team.origin && team.origin.sessionId) modeOn.push(team.origin.sessionId);
  if (modeOn.length) {
    const on = new Set(readModeSet());
    for (const sid of modeOn) if (sid) on.add(sid);
    writeModeSet(on);
  }
  return { ok: true, team: { id: team.id, name: team.name, members: team.members }, file: teamFile(), failures: failures, modeOn };   // 恒为数组：JSON 桥不接受 undefined
}

/** 成员在存档里可能存带前缀的 id（宿主 create 返回形如 session-<uuid>）。统一去掉前缀做索引。 */
function sidOf(member) {
  return String((member && member.sessionId) || '').replace(/^session-/, '');
}

/** 宿主 sessionController 要的是带前缀的那个（实测 create 返回与 prompt 入参一致）。 */
function refOf(member) {
  return 'session-' + sidOf(member);
}

/** 删除一个团队条目（成员会话本身不动，只是不再归这个队）。 */
function deleteTeam(teamId) {
  const data = readTeams();
  const id = String(teamId || '').trim();
  if (!id) return { ok: false, error: '缺少 teamId' };
  const before = (data.teams || []).length;
  const gone = (data.teams || []).find((t) => t.id === id) || null;
  data.teams = (data.teams || []).filter((t) => t.id !== id);
  if (data.teams.length === before) return { ok: false, error: '找不到团队：' + id };
  writeTeams(data);

  // 删队顺手收掉这些会话的团队模式；如果它们还在别的队里，就留着
  const sids = new Set();
  for (const m of (gone && gone.members) || []) sids.add(sidOf(m));
  if (gone && gone.origin && gone.origin.sessionId) sids.add(String(gone.origin.sessionId).replace(/^session-/, ''));
  const still = new Set();
  for (const t of data.teams) {
    for (const m of t.members || []) still.add(sidOf(m));
    if (t.origin && t.origin.sessionId) still.add(String(t.origin.sessionId).replace(/^session-/, ''));
  }
  const drop = Array.from(sids).filter((s) => s && !still.has(s));
  let modeLeft = 0;
  if (drop.length) {
    const on = new Set(readModeSet());
    for (const s of drop) on.delete(s);
    modeLeft = writeModeSet(on).on.length;
  }
  // 探针队删队即回收会话目录：探针会话不该留在会话列表里（进回收站，可原路搬回）
  const recycled = [];
  // 临时成员（session_spawn 自动入队的）也一起收：它们本来就是重复对话的碎片。
  const probeIds = ((gone && gone.members) || []).filter((m) => m.isProbe === true || m.isTemp === true).map((m) => sidOf(m)).filter(Boolean);
  if (probeIds.length) {
    const root = path.join(dshHome(), 'sessions');
    const bin = path.join(dshHome(), 'recycle-bin', 'probe-sessions-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14));
    let workspaces = [];
    try { workspaces = fs.readdirSync(root); } catch { workspaces = []; }
    // 直接扫盘找 session-<id> 目录：刚建的会话还没写日志，listSessions 看不到它
    for (const sid of probeIds) {
      for (const ws of workspaces) {
        const dir = path.join(root, ws, 'session-' + sid);
        if (!fs.existsSync(dir)) continue;
        try {
          const dest = path.join(bin, ws, 'session-' + sid);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.renameSync(dir, dest);
          recycled.push({ sessionId: 'session-' + sid, to: dest });
        } catch (e) { recycled.push({ sessionId: 'session-' + sid, error: String((e && e.message) || e).slice(0, 80) }); }
      }
    }
  }
  for (const s of sids) dropInflight(s);
  return { ok: true, deleted: id, left: data.teams.length, modeDropped: drop.length, modeLeft, recycled };
}

/** 把一个团队绑定到某个会话（只在开新对话时用；已有绑定需先解绑）。 */
function bindTeam(input) {
  const data = readTeams();
  const teamId = String((input && input.teamId) || '').trim();
  const sessionId = String((input && input.sessionId) || '').trim().replace(/^session-/, '');
  if (!sessionId) return { ok: false, error: '缺少 sessionId' };
  for (const t of data.teams || []) {
    if (t.boundSessionId === sessionId && t.id !== teamId) t.boundSessionId = null;
  }
  const team = (data.teams || []).find((t) => t.id === teamId) || null;
  if (teamId && !team) return { ok: false, error: '找不到团队：' + teamId };
  if (team) {
    team.boundSessionId = sessionId;
    team.boundAt = Date.now();
    // 面板建的队没有 origin（建的时候还不知道绑哪个对话）；绑定这次就补上，
    // 否则「谁能派活」两边都过不了：没负责人、也不是发起会话。
    if (!team.origin || !team.origin.sessionId) {
      team.origin = { sessionId, at: Date.now(), via: 'bind' };
    }
  }
  writeTeams(data);
  // 绑了就顺手把这个对话的团队工具打开——不然绑完还用不了团队工具，得再点一次开关
  const mode = team ? setTeamMode({ sessionId, on: true }) : null;
  return { ok: true, teamId: teamId || null, sessionId, name: team ? team.name : null, modeOn: mode ? mode.on : null };
}

/**
 * 成员汇报：把结论摘要写进团队存档（不回灌全文，只回摘要）。
 * 调用者是哪个会话，就记到哪个成员名下——用 exec.agent.session.id 认人，不靠模型自报 id。
 */
function teamReport(input, sessionId) {
  const data = readTeams();
  const text = String((input && input.text) || '').trim();
  if (!text) return { ok: false, error: 'text 不能为空' };
  if (text.length > 4000) return { ok: false, error: '摘要太长（>4000 字），只留结论' };
  const sid = String(sessionId || '').replace(/^session-/, '');
  if (!sid) return { ok: false, error: '拿不到当前会话 id' };
  let hitTeam = null; let hitMember = null;
  for (const t of data.teams || []) {
    for (const m of t.members || []) {
      if (sidOf(m) === sid) { hitTeam = t; hitMember = m; break; }
    }
    if (hitMember) break;
  }
  if (!hitMember) return { ok: false, error: '当前会话不属于任何团队（只有团队成员的会话才能汇报）' };
  if (!Array.isArray(hitMember.reports)) hitMember.reports = [];
  // 去重：一轮里被重复催收尾时，同一条摘要（按内容哈希）只记一次，别把面板刷成两行一样的话
  const sig = createHash('sha1').update(text).digest('hex').slice(0, 16);
  const last = hitMember.reports[hitMember.reports.length - 1];
  if (last && last.sig === sig) {
    return { ok: true, teamId: hitTeam.id, memberId: hitMember.id, role: hitMember.role,
      reports: hitMember.reports.length, deduped: true, note: '和上一条汇报内容相同，没有重复记录' };
  }
  hitMember.reports.push({ text, at: Date.now(), sig });
  if (hitMember.reports.length > 20) hitMember.reports = hitMember.reports.slice(-20);
  // 交汇报 = 这活干完了：把该成员名下还在 doing 的活自动转「待审议」。
  // 以前汇报只存不进板，于是成员明明交了、板上还挂着「进行中」，负责人永远不知道去验收。
  const submitted = [];
  const submitNow = Date.now();
  for (const t of boardOf(hitTeam)) {
    if (t.owner !== hitMember.id || t.status !== 'doing') continue;
    t.status = 'review';
    t.rev = (t.rev || 1) + 1;
    t.submittedAt = submitNow;
    t.updatedAt = submitNow;
    t.reviewNote = t.reviewNote || '';
    submitted.push(t.id);
  }
  hitMember.updatedAt = Date.now();
  writeTeams(data);
  return { ok: true, teamId: hitTeam.id, memberId: hitMember.id, role: hitMember.role, reports: hitMember.reports.length, submitted };
}

/** 成员交回任务后主动叫醒负责人：把待审议清单推给负责人会话，避免负责人空闲时一直不知道要验收。 */
export async function notifyLeadForReview(sc, teamId, opts = {}) {
  try {
    if (!sc || typeof sc.prompt !== 'function') return { notified: false, reason: 'no sessionController.prompt' };
    const data = readTeams();
    const team = (data.teams || []).find(function (t) { return t.id === String(teamId || '').trim(); });
    if (!team) return { notified: false, reason: 'team not found' };
    const lead = (team.members || []).find(function (m) { return m && m.isLead === true; });
    if (!lead || !sidOf(lead)) return { notified: false, reason: 'no lead session' };
    const actor = String((opts && opts.actorSid) || '').replace(/^session-/, '');
    if (actor && actor === sidOf(lead)) return { notified: false, reason: 'lead is actor' };
    const review = boardOf(team).filter(function (t) { return t.status === 'review'; });
    if (!review.length) return { notified: false, reason: 'no review tasks' };
    const me = actor ? (team.members || []).find(function (m) { return sidOf(m) === actor; }) : null;
    const role = (me && me.role) || '成员';
    const reviewHash = review.map(function (t) { return t.id + ':' + (t.rev || 1); }).sort().join(',');
    if (opts && opts.onlyIfChanged === true && team.reviewNotice && team.reviewNotice.hash === reviewHash) return { notified: false, reason: 'unchanged' };
    const fresh = Array.isArray(opts && opts.taskIds) ? opts.taskIds.map(String).filter(Boolean) : [];
    const ids = review.slice(0, 8).map(function (t) { return t.id + (t.subject ? '（' + String(t.subject).replace(/\s+/g, ' ').slice(0, 30) + '）' : ''); }).join('、') + (review.length > 8 ? ' 等' : '');
    const text = '【待审议】' + role + ' 交回任务，团队「' + team.name + '」现在有 ' + review.length + ' 条待审议' +
      (fresh.length ? '（本次：' + fresh.slice(0, 8).join('、') + (fresh.length > 8 ? ' 等' : '') + '）' : '') +
      '。待审议：' + ids + '。' +
      '请本轮先用 team_board_list / team_board_get 看详情，再逐条 team_board_update approve 或 reject（写清批注）；清完待审议再派新活，不要攒着。';
    const res = await sc.prompt({ requestId: randomUUID(), sessionId: refOf(lead), mode: 'queue', content: [{ type: 'text', text }] }, new AbortController().signal);
    // 记下已通知的待审议集合：下次启动时同一批不重复吵负责人；有新提交（rev/id 变化）才再提。
    try {
      const freshData = readTeams();
      const freshTeam = (freshData.teams || []).find(function (t) { return t.id === team.id; });
      if (freshTeam) { freshTeam.reviewNotice = { hash: reviewHash, at: Date.now() }; writeTeams(freshData); }
    } catch (e) { /* 只影响去重，不影响已发通知 */ }
    return { notified: true, leadSessionId: sidOf(lead), pending: review.length, text, result: res || null };
  } catch (e) { return { notified: false, reason: String((e && e.message) || e).slice(0, 200) }; }
}

/** 启动后补提醒：存量待审议只提醒一次（按集合 hash 去重），之后有人新交回再提。 */
export async function notifyStaleReviews(sc) {
  const data = readTeams();
  const notified = [];
  for (const team of data.teams || []) {
    const review = boardOf(team).filter(function (t) { return t.status === 'review'; });
    if (!review.length) continue;
    const r = await notifyLeadForReview(sc, team.id, { onlyIfChanged: true });
    if (r && r.notified) notified.push({ teamId: team.id, pending: r.pending });
  }
  return { notified };
}

const CTX_REPORT_CHARS = 220;
const CTX_MAX_REPORTS = 3;
const CTX_MAX_OPEN = 5;
/**
 * 团队上下文块：每次派活都随话带一份，成员才知道队友在干什么、之前定过什么。
 * 之前只发任务正文，成员完全不知道同队的存在——这就是「持续合作」断掉的地方。
 */
function buildTeamContext(team, member) {
  const who = (member && member.isLead) ? '负责人' : (member && member.role ? '成员「' + member.role + '」' : '成员');
  // 两段分开攒：队友情况（贵、变化慢）与板上未完成（便宜、每次派活都变）
  const peerLines = [];
  const boardLines = [];
  // 队友与状态
  const peers = (team.members || []).filter(function (m) { return !member || m.id !== member.id; });
  if (peers.length) {
    peerLines.push('队友：' + peers.map(function (m) {
      const last = Array.isArray(m.reports) && m.reports.length ? m.reports[m.reports.length - 1] : null;
      const state = m.pausedAt ? '已暂停' : (last ? '已交过汇报' : '进行中');
      return m.role + '(' + state + ')';
    }).join('、'));
  }
  // 别人最近的结论（不带你自己的，避免自我复述）
  // 先按人取各自最新一条，再全局按时间排：否则某个人连交 3 条就把名额占满，别的队友一条都进不来。
  const reps = [];
  for (const m of peers) {
    const list = Array.isArray(m.reports) ? m.reports : [];
    if (!list.length) continue;
    const latest = list.reduce(function (best, r) { return (Number(r.at) || 0) > (Number(best.at) || 0) ? r : best; }, list[0]);
    reps.push({ role: m.role, at: Number(latest.at) || 0, text: String(latest.text || '') });
  }
  reps.sort(function (a, b) { return b.at - a.at; });
  if (reps.length) {
    peerLines.push('队友最近的结论：');
    for (const r of reps.slice(0, CTX_MAX_REPORTS)) {
      const one = r.text.replace(/\s+/g, ' ').trim().slice(0, CTX_REPORT_CHARS);
      peerLines.push('- ' + r.role + '：' + one + (r.text.length > CTX_REPORT_CHARS ? '…' : ''));
    }
  }
  // 板上还没做完的活（含别人的，避免撞车）。排序：我先看自己名下的，再看挡住我的，最后别人的——
  // 否则别人 5 条把 CTX_MAX_OPEN 占满，成员看不到自己该干什么。
  const myId = member && member.id;
  const open = boardOf(team).filter(function (t) { return t.status !== 'done'; }).sort(function (a, b) {
    const rank = function (t) {
      if (myId && t.owner === myId) return 0;
      if (myId && Array.isArray(t.blockedBy) && t.blockedBy.length) return 1;
      return 2;
    };
    return rank(a) - rank(b);
  });
  if (open.length) {
    boardLines.push('板上未完成：' + open.slice(0, CTX_MAX_OPEN).map(function (t) {
      const owner = (team.members || []).find(function (m) { return m.id === t.owner; });
      return t.id + '[' + (TASK_STATUS[t.status] || t.status) + ']' + (owner ? owner.role : '未认领') + '：' + String(t.subject || '').slice(0, 60);
    }).join(' | '));
  }
  // 版本戳必须用队友情况的 sha，不能用 team.updatedAt——派活本身就会改它，去重永远失效（实测过）。
  const sig = ctxSig(peerLines.join('\n'));
  const head = '【团队上下文】' + team.name + ' · 你是' + who + '（队友情况版本 ' + sig + '）';
  return {
    sig: sig,
    head: head,
    peer: peerLines.join('\n'),
    board: boardLines.join('\n'),
    block: [head].concat(peerLines, boardLines).join('\n'),
  };
}

/** 上下文正文的指纹：成员上次收到的一模一样，就只发一行提示，别整块重发。 */
function ctxSig(body) {
  return createHash('sha1').update(String(body || '')).digest('hex').slice(0, 8);
}

/** 负责人派活：给成员追加一条任务，记进任务表，同时投递到它的会话。 */
async function teamAssign(sc, input, callerSid) {
  const data = readTeams();
  const { team, member } = findMember(data, String(input.teamId || '').trim(), String(input.memberId || '').trim());
  if (!team) return { ok: false, error: '找不到团队，用 team_list 看 teamId' };
  if (!member) return { ok: false, error: '找不到成员，用 team_list 看 memberId' };
  // 两条路（互斥）：带 taskId = 把成员派到看板上已经存在的那条活；不带 = 新建一条看板任务并派活。
  // 以前只有新建一条路：先 board_add 再 team_assign 同一件事会落成两条 doing，互相报 ⚠ 同改文件。
  const linkId = String(input.taskId || '').trim();
  let existing = null;
  if (linkId) {
    existing = boardOf(team).find(function (t) { return t.id === linkId; }) || null;
    if (!existing) return { ok: false, teamId: team.id, error: '找不到任务 ' + linkId + '（团队 ' + team.id + '）；不带 taskId 才是新建任务' };
  }
  const task = String(input.task || input.text || '').trim() || (existing ? String(existing.description || existing.subject || '').trim() : '');
  if (!task) return { ok: false, teamId: team.id, error: 'task 不能为空' };
  if (member.isLead) return { ok: false, error: '不能给负责人派活，负责人是分派者' };
  // 依赖还没做完的看板任务不能直接开干：先接活（claim）会被 openBlockers 拦，这里也拦一道
  if (existing) {
    const blockers = taskView(team, existing).openBlockers;
    if (blockers.length) return { ok: false, teamId: team.id, error: '任务 ' + existing.id + ' 还有前置任务没完成：' + blockers.map(function (b) { return b.id; }).join(', ') };
  }
  // 已经停下的成员不能直接派活：先明确恢复，否则用户按的「暂停」会被悄悄推翻
  if (member.pausedAt && input.resume !== true) {
    return { ok: false, teamId: team.id, error: '成员「' + member.role + '」在 ' + new Date(Number(member.pausedAt)).toISOString().replace('T', ' ').slice(0, 16) +
      ' 被暂停了。要它重新开工，先 team_resume(teamId, memberId) 或 team_assign(…, resume:true)。' };
  }
  if (member.pausedAt && input.resume === true) { member.pausedAt = null; member.stoppedAt = null; }

  // Policy：只有这个团队的负责人、或者当初发起建组的那个会话能派活
  const gate = driveAllowed(team, callerSid);
  if (!gate.ok) return { ok: false, teamId: team.id, error: gate.error };
  try {
    // 派活必须带团队上下文：成员看不到队友、看不到别人的结论，就不叫持续合作。
    // 但正文没变就别整块重发——成员越多，这块越贵；记住上次给了它哪个版本。
    const built = buildTeamContext(team, member);
    // 队友情况没变就只发一行；板上未完成每次都发（它本来就跟着这次派活变，且只有几行）
    const peerPart = member.lastCtxSig === built.sig
      ? '【团队上下文】队友情况和上次一样（版本 ' + built.sig + '），要细节调 team_context。'
      : built.head + '\n' + built.peer;
    const delivered = [peerPart, built.board].filter(Boolean).join('\n') + '\n\n【本次任务】\n' + task;
    if (member.lastCtxSig !== built.sig) { member.lastCtxSig = built.sig; member.lastCtxAt = Date.now(); }
    await sc.prompt(
      { requestId: randomUUID(), sessionId: refOf(member), mode: 'queue', content: [{ type: 'text', text: delivered }] },
      new AbortController().signal,
    );
  } catch (e) {
    return { ok: false, teamId: team.id, error: '投递失败：' + String((e && e.message) || e).slice(0, 200) };
  }
  markInflight(sidOf(member));
  if (!Array.isArray(member.tasks)) member.tasks = [];
  member.tasks.push(task);
  let boardTask = existing;
  if (existing) {
    // 已有任务：只换负责人/拉回进行中，不新增一条；写作用域没显式给就保留原来的。
    existing.owner = member.id;
    // 派活=有人要重干：done/review 也拉回 doing，否则派了活板上还显示完成/待审议（让人以为已验收）。
    if (existing.status !== 'doing') existing.status = 'doing';
    if (Array.isArray(input && input.writeScopes) && input.writeScopes.length) existing.writeScopes = normPaths(input.writeScopes);
    existing.rev = (existing.rev || 1) + 1;
    existing.updatedAt = Date.now();
  } else {
    // 派活同时进任务板：状态=进行中，写作用域可后补，负责人审议时看的就是这条
    if (!Array.isArray(team.tasks)) team.tasks = [];
    boardTask = {
      id: 'tk-' + randomUUID().slice(0, 8), rev: 1,
      subject: String(task).replace(/\s+/g, ' ').slice(0, 120), description: String(task).slice(0, 2000),
      status: 'doing', owner: member.id, blockedBy: [], writeScopes: normPaths(input && input.writeScopes),
      createdBy: 'lead', createdAt: Date.now(), updatedAt: Date.now(), attempts: 1,
    };
    team.tasks.push(boardTask);
  }
  team.updatedAt = Date.now();
  member.updatedAt = Date.now();
  writeTeams(data);
  // tasks 这个字段以前给的是 member.tasks.length（派活消息条数），和看板任务数不是一回事，容易误读。
  // 改成 dispatched（投给该成员的消息条数）+ 真实的看板计数 board；taskId 仍是那条看板任务。
  const tv = taskView(team, boardTask);
  const mine = boardOf(team).filter(function (t) { return t.owner === member.id; });
  return { ok: true, teamId: team.id, memberId: member.id, role: member.role, sessionId: sidOf(member), taskId: boardTask.id,
    dispatched: member.tasks.length, boardTotal: mine.length, warnings: Array.isArray(tv.clashes) ? tv.clashes : [], linked: !!existing };
}

/** 让一个成员停下手上的活：宿主 cancel 当前回合，不删会话、不动历史。 */
async function stopMember(sc, member) {
  try {
    const r = await sc.cancel({ sessionId: refOf(member) });
    if (r && (r.accepted || r.ok)) dropInflight(member && member.sessionId);
    return { ok: !!(r && r.accepted), memberId: member.id, role: member.role, sessionId: sidOf(member) };
  } catch (e) {
    return { ok: false, memberId: member.id, role: member.role, error: String((e && e.message) || e).slice(0, 200) };
  }
}

/**
 * 停一批成员——面板「暂停全体」和 team_stop 工具共用这一份，避免两条路各写一套再漏。
 *
 * 关键约束：**不能把调用方自己那条会话塞进 cancel 名单**。负责人是团队里的一名成员，
 * cancel 它的会话就是把正在执行这次调用的回合当场掐断：host 会记
 * turn/end reason={kind:'aborted',reason:{kind:'user'}}，工具结果变成
 * AbortError/ABORTED，界面上就显示「已停止 / tool call aborted」。
 * 实测（2026-12-02 本会话）：全天 5 次自动中止，5 次同轮内都调过 all:true。
 *
 * @param {object} sc 宿主 sessionController
 * @param {object} team 团队存档
 * @param {{memberId?:string, memberIds?:string[], all?:boolean, callerSid?:string}} input
 *   memberIds 由面板点名（可含负责人，用户点的）；裸 all:true 是模型自己说的，剔除负责人。
 * @returns {{ok:boolean, list:object[], skippedSelf:boolean, skippedLead:boolean, results:object[], error?:string}}
 */
async function stopMembers(sc, team, input = {}) {
  if (!sc || typeof sc.cancel !== 'function') return { ok: false, list: [], skippedSelf: false, skippedLead: false, results: [], error: '宿主没有 sessionController.cancel' };
  const members = (team && team.members) || [];
  const callerSid = String(input.callerSid || '').replace(/^session-/, '');
  const ids = Array.isArray(input.memberIds) ? input.memberIds.map(String) : null;
  const one = input.memberId ? members.find((m) => m.id === String(input.memberId)) : null;
  let wanted;
  let skippedLead = false;
  if (ids) wanted = members.filter((m) => ids.indexOf(String(m.id)) >= 0);
  else if (input.all) {
    wanted = members.filter((m) => m.isLead !== true);
    skippedLead = wanted.length !== members.length;
  } else wanted = one ? [one] : [];
  // 面板点名可以点负责人（那是用户自己按的，前台另有一个 tab 在跑，不受这条 dispatch 影响）；
  // 模型发起的调用一律剔除调用方自己。
  const list = callerSid ? wanted.filter((m) => sidOf(m) !== callerSid) : wanted;
  const skippedSelf = list.length !== wanted.length;
  if (!list.length) {
    return { ok: false, list, skippedSelf, skippedLead, results: [],
      error: ids ? 'memberIds 里没有能匹配上的成员'
        : input.all ? '没有可停的对象：all:true 不含负责人，负责人也不会停自己'
          : '这次只点到调用方自己那条会话：中断自己就是中断正在跑的这一轮，已跳过' };
  }
  const results = [];
  for (const m of list) {
    const r = await stopMember(sc, m);
    // pausedAt 才是「等人恢复」的标记：以前只写 stoppedAt，于是暂停过的成员一转头又被派活，
    // 用户按下的暂停被悄悄推翻。两个都写：stoppedAt 给面板显示，pausedAt 给派活门禁。
    if (r.ok) { m.stoppedAt = Date.now(); m.pausedAt = m.stoppedAt; }
    results.push(r);
  }
  return { ok: results.every((r) => r.ok), list, skippedSelf, skippedLead, results };
}

/** 给团队里的某个成员追加指令。 */
async function sendToMember(sc, input) {
  const data = readTeams();
  const { team, member } = findMember(data, String(input.teamId || '').trim(), String(input.memberId || '').trim());
  if (!team) return { ok: false, error: '找不到团队' + (input.teamId ? '：' + input.teamId : '（还没有团队）') };
  if (!member) return { ok: false, error: '找不到成员，用 team_list 看成员 id' };
  const text = String(input.text || '').trim();
  if (!text) return { ok: false, error: 'text 不能为空' };
  const mode = String(input.mode || 'queue') === 'steer' ? 'steer' : 'queue';
  await sc.prompt(
    { requestId: randomUUID(), sessionId: refOf(member), mode, content: [{ type: 'text', text }] },
    new AbortController().signal,
  );
  markInflight(sidOf(member));
  return { ok: true, teamId: team.id, memberId: member.id, role: member.role, sessionId: sidOf(member), mode };
}


// ---- 团队群聊（team_say）：一句广播，@谁谁答，@all 全体答 ----
// 借鉴 ds-bot@0.4.6 groups.js 的三条纪律：
//   1) pass 规则：成员回 "[pass]" 或空内容 = 这轮跳过，防止机器人互相刷屏；
//   2) 提及路由：@角色/@all 才触发应答，正文里提到名字不等于点名（mentionsIn 的保守匹配）；
//   3) 群消息持久化：落 agi-team-chat-<teamId>.jsonl（append-only，人可读），重启不丢，
//      面板群聊页直接读它——不依赖成员会话日志的拼接。
const TEAM_CHAT_LIMIT = 200;   // 每队保留最近 200 条（裁最旧的，历史在各自会话日志里仍有）

function teamChatFile(teamId) {
  return path.join(dshHome(), 'agi-team-chat-' + String(teamId).replace(/[^a-zA-Z0-9-]/g, '') + '.jsonl');
}

export function readTeamChat(teamId, limit) {
  const out = [];
  try {
    const lines = fs.readFileSync(teamChatFile(teamId), 'utf8').split('\n').filter(Boolean);
    for (const line of lines.slice(-Math.min(Math.max(1, limit || 50), TEAM_CHAT_LIMIT))) {
      try { out.push(JSON.parse(line)); } catch { /* 坏行跳过，不炸整页 */ }
    }
  } catch { /* 还没有群聊记录 */ }
  return out;
}

function appendTeamChat(teamId, entry) {
  const p = teamChatFile(teamId);
  fs.appendFileSync(p, JSON.stringify(entry) + '\n');
  // 超上限裁最旧：一次重写（200 条很小，不用担心性能）
  try {
    const lines = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean);
    if (lines.length > TEAM_CHAT_LIMIT) fs.writeFileSync(p, lines.slice(-TEAM_CHAT_LIMIT).join('\n') + '\n');
  } catch { /* 裁不动就先留着 */ }
}

/** 提及解析（保守版）：@词 必须是完整词（后面不跟字母数字/@），@all / @所有人 = 全体。 */
function mentionsIn(text, members) {
  const t = String(text || '');
  const wanted = [];
  for (const m of members) {
    const role = String(m.role || '');
    // 词边界必须看「后面是不是字母/数字」，不能用 [a-zA-Z0-9]——那会漏掉汉字，
    // 于是 @甲乙 被当成 @甲 误投（这个自检里实测复现过）。改用 Unicode 属性类。
    if (role && new RegExp('@' + role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}@])', 'u').test(t)) wanted.push(m.id);
  }
  const all = /@(all|所有人|全体)(?![a-zA-Z0-9@])/i.test(t);
  return { all, memberIds: wanted };
}

/**
 * 广播一句到团队群：落历史 + 决定投给谁。
 *
 * 为什么默认就投、不强制 @：群里说话本来就是「说给负责人听」的。要求每条都 @ 人才有人收到，
 * 现实里没人会那么用（用户原话：谁天天没事 @）。所以规则是「默认 + 例外」：
 *   没 @ 且发言的不是负责人 → 投给负责人（它统筹，再决定派给谁）
 *   没 @ 且发言人就是负责人 → 只落历史（它要派活会点名；不点名就是自己记一笔）
 *   @角色                    → 只投被点到的（点名覆盖默认，不再顺带打扰负责人）
 *   @all / @所有人 / @全体    → 除自己以外全体
 * 每条历史带 to（实际投给谁）与 reason（为什么），面板据此显示「→ 负责人」这类小标。
 * @param {{teamId:string, from?:string, text:string, mode?:string}} input
 */
export async function teamSay(sc, input) {
  const data = readTeams();
  const team = (data.teams || []).find((t) => t.id === String(input.teamId || '').trim());
  if (!team) return { ok: false, error: '找不到团队：' + (input.teamId || '（teamId 必填）') };
  const text = String(input.text || '').trim();
  if (!text) return { ok: false, error: 'text 不能为空' };
  const from = String(input.from || 'user').slice(0, 40);
  const mode = String(input.mode || 'queue') === 'steer' ? 'steer' : 'queue';
  const members = team.members || [];
  const mention = mentionsIn(text, members);
  const lead = members.find((m) => m.isLead === true) || null;
  const leadSid = lead ? sidOf(lead) : null;
  // from 可能是成员 id（team_say 工具传的）也可能是会话 id，两种都认，否则负责人自己发言会被当成外部用户又投回给自己
  const self = members.find((m) => m.id === from || sidOf(m) === from || ('session-' + sidOf(m)) === from) || null;
  // 先定投递名单，再落历史——历史里要记 to/reason，面板靠它显示小标
  let targets = [];
  let reason = 'none';
  let lookers = [];   // 用户没点名时，空闲队员也看一眼群聊（可接话可不接，不刷屏）
  const isSelf = function (m) { return !!(self && m && m.id === self.id) }
  if (mention.all) {
    targets = members.filter((m) => sidOf(m) && !isSelf(m));
    reason = 'all';
  } else if (mention.memberIds.length) {
    targets = members.filter((m) => mention.memberIds.includes(m.id) && !isSelf(m));
    reason = 'mention';
  } else if (lead && !isSelf(lead)) {
    targets = [lead];
    reason = 'default-lead';
    if (!self) {
      // 用户发话且没点名：空闲（未在跑、未暂停）的队员顺手看群聊；在忙的不打扰
      let running = new Set();
      try { for (const sum of await sessionsSnapshot()) if (sum && sum.running) running.add(String(sum.sessionId || '').replace(/^session-/, '')); } catch { /* 扫不到会话就当都空闲 */ }
      lookers = members.filter((m) => m.id !== lead.id && m.id !== (self && self.id) && sidOf(m) && !m.pausedAt && !running.has(sidOf(m)));
    }
  }
  const to = targets.map((m) => ({ id: m.id, role: m.role }));
  // 群聊里显示角色名（负责人/成员职务），不把内部成员/会话 id 甩给用户看
  const fromName = self ? self.role : from;
  const entry = { t: Date.now(), from: fromName, text, mentions: mention.all ? 'all' : mention.memberIds, mode, to, reason };
  appendTeamChat(team.id, entry);
  const delivered = [];
  for (const m of targets) {
    try {
      // 用户发的话由负责人接住：先在群里回用户一句再开工，做完再回一句（群聊只认 team_say 写入的记录）
      const nudge = (m.isLead === true && !self)
        ? '\n\n（先用 team_say 回用户一句：像同事聊天说人话，短一点，说清你怎么安排；回完再派活或动手。全部做完后再用 team_say 简短说一声结果，别把报告全文搬进群。）'
        : '';
      await sc.prompt(
        { requestId: randomUUID(), sessionId: refOf(m), mode, content: [{ type: 'text', text: '【群聊】' + fromName + '：' + text + nudge }] },
        new AbortController().signal,
      );
      markInflight(sidOf(m));
      delivered.push({ id: m.id, role: m.role, sessionId: sidOf(m) });
    } catch (err) { /* 单个投递失败不炸整次广播（成员会话可能已经没了） */ }
  }
  // 空闲队员：只看群聊、可接可不接；不要求完成任务，避免把聊天变成额外派活
  for (const m of lookers) {
    try {
      await sc.prompt(
        { requestId: randomUUID(), sessionId: refOf(m), mode: 'queue', content: [{ type: 'text', text: '【群聊】' + fromName + '：' + text + '\n\n（你现在空闲，这条群聊消息已转给你，顺手看一眼：有能接的话、补充或发现就用 team_say 回一句，像同事聊天、短一点；没有要说的就不用回，也不要做别的。只有这种做完手头任务、空闲等活的时候才需要看群聊，干活过程中不用每步都查。）' }] },
        new AbortController().signal,
      );
      markInflight(sidOf(m));
      delivered.push({ id: m.id, role: m.role, sessionId: sidOf(m), optional: true });
    } catch (err) { /* 单个投递失败不影响其他人 */ }
  }
  let note = '';
  if (!targets.length) {
    note = leadSid ? '已记录（发言的就是负责人，不点名不打扰成员）' : '已记录（团队里还没有负责人，没人可投）';
  } else if (!delivered.length) {
    note = '已记录（投递失败：成员会话可能已经结束）';
  }
  return { ok: true, teamId: team.id, chatFile: teamChatFile(team.id), delivered, mentionAll: mention.all, reason, to, note, watchers: lookers.map((m) => ({ id: m.id, role: m.role })) };
}

// ---- 日志页：把成员会话的日志抽成"人看得懂的时间线" ----
// 只读日志文件，不调模型、不花 token；每份日志按 size+mtime 缓存。
const LOG_KINDS = new Set(['user/message', 'assistant/message', 'tool/call', 'turn/end', 'session/end-seed']);
const logCache = new Map();

function contentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((c) => c && c.type === 'text' && typeof c.text === 'string').map((c) => c.text).join(' ');
}

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

/** 一份会话日志 → 最近 limit 条事件（时间正序）。 */
async function logEventsOf(file, limit) {
  let st;
  try { st = await fsp.stat(file); } catch { return []; }
  const cap = Math.max(1, Math.min(200, Number(limit) || 60));
  // 缓存键只认「文件 + 条数」，size/mtime 放值里做新鲜度校验。
  // 拼进键就是老毛病：流式写入每帧一个新键 → Map 撑满 → 每 5 秒重解 1 MB × 成员数，
  // 同步阻塞事件循环，表现就是「一有成员在跑，全部对话卡载入历史」。
  const key = file + '|' + cap;
  const stamp = st.size + '|' + Math.floor(st.mtimeMs);
  const cached = logCache.get(key);
  if (cached && cached.stamp === stamp) return cached.out;
  const out = [];
  try {
    // 256KB 够翻十几帧了：原来是 1MB × 每个成员 × 每 5 秒，全是同步 IO
    const TAIL = 256 * 1024;
    const start = Math.max(0, st.size - TAIL);
    const buf = await readWindow(file, start, st.size - start);
    const offs = chunkOffsets(buf);
    const floor = start > 0 ? 1 : 0;
    for (let k = offs.length - 1; k >= floor && out.length < cap * 3; k--) {
      const evs = eventsOf(await chunkTextAsync(buf, offs, k));
      for (let j = evs.length - 1; j >= 0; j--) {
        const e = evs[j];
        if (!LOG_KINDS.has(e.type)) continue;
        const d = e.data || {};
        const msg = d.message || {};
        let text = '';
        if (e.type === 'user/message') {
          const raw = contentText(msg.content || d.content).trim();
          // 宿主往对话里塞的运行时上下文不是"派活"，日志页里别显示它
          if (!raw || /^<?system-reminder/i.test(raw) || /^<available_skills>/i.test(raw) || /^The following/.test(raw)
            || raw.indexOf('Time sampled while preparing') >= 0) continue;
          text = clip(raw, 200);
        }
        else if (e.type === 'assistant/message') {
          // 只认真写出来的正文；没有正文就整条不出（思考内容不展示，用户明确不要）
          text = clip(contentText(msg.content), 200);
        } else if (e.type === 'tool/call') {
          const args = d.arguments !== undefined ? JSON.stringify(d.arguments) : '';
          text = clip((d.name || '工具') + (args && args !== '{}' ? ' ' + args : ''), 120);
        } else if (e.type === 'turn/end') text = '这轮结束';
        else if (e.type === 'session/end-seed') text = '会话收尾';
        if (!text) continue;
        out.push({ t: e.time || 0, kind: e.type, text });
      }
    }
  } catch { /* 读不动就当没有 */ }
  out.sort((a, b) => a.t - b.t);
  const trimmed = out.slice(-cap);
  // 键数恒等于「成员日志数 × 用到的条数」，不会因为写入而膨胀，也不用淘汰
  if (logCache.size > 400) logCache.clear();
  logCache.set(key, { stamp, out: trimmed });
  return trimmed;
}

/** 团队日志：所有成员的最近事件，按时间倒序（新的在上面）。 */
export async function teamLogView(teamId, limit) {
  const data = readTeams();
  const teams = (data.teams || []).filter((t) => !teamId || t.id === teamId);
  const cap = Math.max(1, Math.min(300, Number(limit) || 120));
  const rows = [];
  for (const t of teams) {
    for (const m of t.members || []) {
      const file = logPathFor(sidOf(m));
      if (!file) continue;
      for (const ev of await logEventsOf(file, 60)) {
        rows.push({ t: ev.t, kind: ev.kind, text: ev.text, teamId: t.id, memberId: m.id, role: m.role, isLead: m.isLead === true });
      }
    }
  }
  rows.sort((a, b) => (b.t || 0) - (a.t || 0));
  return { ok: true, teamId: teamId || null, teams: teams.map((t) => ({ id: t.id, name: t.name })), total: rows.length, events: rows.slice(0, cap) };
}

/** 面板/路由用的对外入口：与 session_list 工具同一份数据（异步，走单飞行快照）。 */
export async function listSessions({ limit = 20, activeOnly = false, cwd = null, includeSubagentSessions = false } = {}) {
  const all = await sessionsSnapshot();
  let list = all;
  if (activeOnly) list = list.filter((s) => s.active);
  if (cwd) {
    const want = path.resolve(String(cwd));
    list = list.filter((s) => s.cwd && path.resolve(s.cwd) === want);
  }
  if (!includeSubagentSessions) list = list.filter((s) => !s.delegationDepth);
  const cap = Math.max(1, Math.min(200, Number(limit) || 20));
  return { total: list.length, active: all.filter((s) => s.active).length, sessions: list.slice(0, cap) };
}

/** 全盘扫会话：目录枚举仍要同步 API（ Dirent 的异步版没有 withFileTypes 等价物），
  * 但重活（stat + 读窗口 + 解压）全异步；由 sessionsSnapshot() 包上单飞行 + TTL。 */
async function walkSessions() {
  const root = path.join(dshHome(), 'sessions');
  const out = [];
  let workspaces = [];
  try { workspaces = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { return out; }
  let done = 0;
  for (const w of workspaces) {
    let dirs = [];
    try { dirs = fs.readdirSync(path.join(root, w.name), { withFileTypes: true }); } catch { continue; }
    for (const d of dirs) {
      if (!d.isDirectory() || !d.name.startsWith('session-')) continue;
      const file = path.join(root, w.name, d.name, 'session.v4.jsonl.zstd');
      if (!fs.existsSync(file)) continue;
      const s = await summarizeSession(file);
      if (s) { s.workspace = w.name; s.logPath = file; out.push(s); }
      // 每 6 个会话让事件循环喘一口气（setImmediate = 当前宏任务队列清空就插队回来）：
      // 冷扫 60+ 会话期间点击、输入不被解压批次卡住。模式参考 ds-bot@0.4.6 usage.js 的
      // SCAN_SLICE_MS 后台扫描切片纪律（我们是回合制不是计时制，用任务数切片更简单）。
      if (++done % 6 === 0) await new Promise((r) => setImmediate(r));
    }
  }
  return out.sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
}

// ---- 任务板（conductor 同级：依赖 + 写作用域 + revision/CAS + 待审议）----
// 存在 team.tasks（老存档没有就建）。状态机：pending → doing → review → done / rejected(可重开)
const TASK_STATUS = { pending: '待办', doing: '进行中', review: '待审议', done: '完成', rejected: '已打回' };

function boardOf(team) {
  if (!Array.isArray(team.tasks)) team.tasks = [];
  return team.tasks;
}

function boardIndex(team) {
  const map = new Map();
  for (const t of boardOf(team)) map.set(t.id, t);
  return map;
}

function normPaths(list) {
  const out = [];
  for (const p of (Array.isArray(list) ? list : [])) {
    const v = String(p || '').trim();
    if (v && out.indexOf(v) === -1) out.push(v);
  }
  return out.slice(0, 12);
}

// 写作用域重叠：任一对方是另一方的父目录（或完全相等）就算撞车。路径统一小写、去掉尾部斜杠。
function scopePairHit(a, b) {
  for (const x of a) {
    for (const y of b) {
      const p = String(x || '').trim().toLowerCase().replace(/[\\/]+$/, '');
      const q = String(y || '').trim().toLowerCase().replace(/[\\/]+$/, '');
      if (!p || !q) continue;
      if (p === q || p.indexOf(q + '\\') === 0 || q.indexOf(p + '\\') === 0 || p.indexOf(q + '/') === 0 || q.indexOf(p + '/') === 0) return [x, y];
    }
  }
  return null;
}

/** 一个任务的就绪度与重叠告警（只读计算，不改数据）。 */
function taskView(team, task, idx) {
  const index = idx || boardIndex(team);
  const blockers = (task.blockedBy || []).map(function (id) { return index.get(id); }).filter(Boolean);
  const openBlockers = blockers.filter(function (b) { return b.status !== 'done'; });
  // 只和"还在动"的任务比写作用域：完成/打回的活不会再改文件，报出来只会是噪音
  const live = task.status === 'doing' || task.status === 'review' || task.status === 'pending';
  const others = live ? boardOf(team).filter(function (t) {
    return t.id !== task.id && (t.status === 'doing' || t.status === 'review') && (t.writeScopes || []).length;
  }) : [];
  const clashes = [];
  for (const o of others) {
    const hit = scopePairHit(task.writeScopes || [], o.writeScopes || []);
    if (hit) clashes.push({ id: o.id, subject: o.subject, owner: o.owner || null, pair: hit });
  }
  // 负责人被暂停时，他名下「进行中」的活其实停着不动了——面板必须说清楚，
  // 否则用户看到的是一排「进行中」，实际没人干（2026-12-03 用户指出）。
  const ownerMember = task.owner ? (team.members || []).find(function (m) { return m.id === task.owner; }) : null;
  const ownerPaused = !!(ownerMember && ownerMember.pausedAt);
  const pausedNow = ownerPaused && (task.status === 'doing');
  return {
    id: task.id, rev: task.rev || 1, subject: task.subject, description: task.description || '',
    status: task.status,
    statusLabel: TASK_STATUS[task.status] || task.status,
    // 暂停态显式挂在 paused 上（面板按它显示「已暂停」灰标），不再把 statusLabel 改成「已暂停」：
    // 以前 status:'doing' + statusLabel:'已暂停' 自相矛盾，模型看到 status 和标签对不上。
    // 看板展示用 displayStatus（面板按它走；状态机与过滤仍用 status）。
    displayStatus: pausedNow ? 'paused' : task.status,
    paused: pausedNow,
    ownerPaused: ownerPaused,
    owner: task.owner || null, blockedBy: (task.blockedBy || []).slice(), writeScopes: (task.writeScopes || []).slice(),
    openBlockers: openBlockers.map(function (b) { return { id: b.id, subject: b.subject, status: b.status }; }),
    ready: task.status === 'pending' && openBlockers.length === 0,
    blocked: task.status === 'pending' && openBlockers.length > 0,
    clashes: clashes,
    attempts: task.attempts || 1,
    createdAt: task.createdAt || null, updatedAt: task.updatedAt || null,
    submittedAt: task.submittedAt || null, reviewedAt: task.reviewedAt || null, reviewNote: task.reviewNote || '',
    createdBy: task.createdBy || null,
  };
}

function boardView(team) {
  const idx = boardIndex(team);
  return boardOf(team).map(function (t) { return taskView(team, t, idx); });
}

function findTeam(data, teamId) {
  const id = String(teamId || '').trim();
  const teams = data.teams || [];
  if (!id) return teams.length === 1 ? teams[0] : null;
  return teams.find(function (t) { return t.id === id; }) || null;
}

/** 会话 → 它在团队里的身份（负责人 / 成员 / 非团队成员）。 */
function roleOf(data, sessionId) {
  const sid = String(sessionId || '').replace(/^session-/, '');
  if (!sid) return null;
  for (const t of data.teams || []) {
    for (const m of t.members || []) {
      if (sidOf(m) === sid) return { team: t, member: m, isLead: m.isLead === true };
    }
  }
  return null;
}

/**
 * 任务板读写共用的选队规则（2026-12-15 修）：
 *   1) 显式给了 teamId → 只认这个队（存在性、成员身份都按它校验）；
 *   2) 没给 → 才回落到 roleOf 的第一个命中（面板无会话 id 时直接 findTeam）；
 *   3) 有会话 id 却不是这个队的成员 → 拒（外来 agent 不能往别人的板子上写）。
 * 以前先 roleOf、有结果就丢掉显式 teamId：同一会话同时在两个队（真实数据里的负责人）
 * 永远只能看到自己数组里排第一的那个队，团队读写规则也对不上。
 * 返回 { team, me } 或 { error }；error 自己带上 teamId，报错能看出搜的是哪个队。
 */
function pickTeam(data, teamId, sessionId) {
  const explicit = String(teamId || '').trim();
  const sid = String(sessionId || '').replace(/^session-/, '');
  const me = roleOf(data, sessionId);
  if (explicit) {
    const team = (data.teams || []).find(function (t) { return t.id === explicit; }) || null;
    if (!team) return { error: '找不到团队 ' + explicit + '（给 teamId，或从团队成员会话里调）', teamId: explicit };
    if (sid) {
      const member = (team.members || []).find(function (m) { return sidOf(m) === sid; }) || null;
      if (!member) return { error: '你不是团队 ' + explicit + ' 的成员，不能写它的任务板', teamId: explicit };
      return { team: team, me: { team: team, member: member, isLead: member.isLead === true } };
    }
    return { team: team, me: null };
  }
  if (me) return { team: me.team, me: me };
  if (sid) return { error: '你不是这个团队的成员，写不了它的任务板' };
  const team = findTeam(data, '');
  if (!team) return { error: '找不到团队（给 teamId，或从团队成员会话里调）' };
  return { team: team, me: null };
}

/** team_board_add：新建一条待办（可指定 owner / 依赖 / 写作用域）。 */
function boardAdd(input, sessionId) {
  const data = readTeams();
  const picked = pickTeam(data, input && input.teamId, sessionId);
  if (picked.error) return { ok: false, teamId: picked.teamId || null, error: picked.error };
  const me = picked.me;
  const team = picked.team;
  const subject = String((input && input.subject) || (input && input.description) || '').trim();
  if (!subject) return { ok: false, teamId: team.id, error: 'subject 不能为空' };
  const memberId = String((input && input.memberId) || '').trim();
  let owner = null;
  if (memberId) {
    const m = (team.members || []).find(function (x) { return x.id === memberId; });
    if (!m) return { ok: false, teamId: team.id, error: '找不到成员 ' + memberId };
    owner = m.id;
  }
  const blockedBy = (Array.isArray(input && input.blockedBy) ? input.blockedBy : []).map(String);
  const index = boardIndex(team);
  const unknown = blockedBy.filter(function (id) { return !index.has(id); });
  if (unknown.length) return { ok: false, teamId: team.id, error: '依赖的 taskId 不存在：' + unknown.join(', ') };
  const task = {
    id: 'tk-' + randomUUID().slice(0, 8), rev: 1,
    subject: subject.slice(0, 200), description: String((input && input.description) || '').slice(0, 2000),
    status: owner ? 'doing' : 'pending', owner: owner,
    blockedBy: blockedBy, writeScopes: normPaths(input && input.writeScopes),
    createdBy: me ? (me.isLead ? 'lead' : me.member.id) : 'human',
    createdAt: Date.now(), updatedAt: Date.now(), attempts: 1,
  };
  boardOf(team).push(task);
  writeTeams(data);
  return { ok: true, teamId: team.id, task: taskView(team, task) };
}

/** team_board_update：CAS 改状态。expectedRevision 不符直接拒（不写）。 */
function boardUpdate(input, sessionId) {
  const data = readTeams();
  const picked = pickTeam(data, input && input.teamId, sessionId);
  if (picked.error) return { ok: false, teamId: picked.teamId || null, error: picked.error };
  const me = picked.me;
  const team = picked.team;
  const taskId = String((input && input.taskId) || '').trim();
  const task = boardOf(team).find(function (t) { return t.id === taskId; });
  // 报错必须说清楚在哪个队里找的：找不到任务时以前连 teamId 都不带，包装层再抹成 null，看不出搜的哪个队
  if (!task) return { ok: false, teamId: team.id, error: '找不到任务 ' + (taskId || '（taskId 必填）') + '（团队 ' + team.id + '）' };
  const expected = input && input.expectedRevision != null ? Number(input.expectedRevision) : null;
  if (expected != null && expected !== (task.rev || 1)) {
    return { ok: false, teamId: team.id, conflict: true, error: '版本不符（你看到的 rev=' + expected + '，现在是 ' + (task.rev || 1) + '），先 team_board_list 重读', current: taskView(team, task) };
  }
  const action = String((input && input.action) || '').trim();
  // me 已由 pickTeam 按选中的队算好：有无会话 id 都判过身份了（无 id = 面板本机人，有 id 必须是该队成员）。
  const isLead = !!(me && me.isLead);
  const isOwner = !!(me && me.member && task.owner === me.member.id);
  const isHuman = !me;
  const needLead = function () { return isLead || isHuman; };
  const note = String((input && input.note) || '').slice(0, 800);
  const now = Date.now();
  if (action === 'claim') {
    if (task.status !== 'pending' && task.status !== 'rejected') return { ok: false, error: '只有待办 / 已打回的任务能接（现在是 ' + (TASK_STATUS[task.status] || task.status) + '）' };
    if (!isOwner && !isLead && !isHuman) return { ok: false, error: '只有任务负责人、负责人本人或人能接这条活' };
    const tv = taskView(team, task);
    if (tv.openBlockers.length) return { ok: false, error: '还有前置任务没完成：' + tv.openBlockers.map(function (b) { return b.id; }).join(', ') };
    task.status = 'doing';
    if (input && input.memberId) task.owner = String(input.memberId);
    if (!task.owner && me) task.owner = me.member.id;
  } else if (action === 'submit') {
    if (task.status !== 'doing' && task.status !== 'rejected') return { ok: false, error: '只有进行中 / 已打回的任务能提交审议' };
    if (!isOwner && !isLead && !isHuman) return { ok: false, error: '只有这条任务的人或负责人能提交' };
    task.status = 'review';
    task.submittedAt = now;
    if (note) task.submitNote = note;
  } else if (action === 'approve') {
    if (!needLead()) return { ok: false, error: '只有负责人或人能通过' };
    if (task.status !== 'review') return { ok: false, error: '只有待审议的任务能通过（现在是 ' + (TASK_STATUS[task.status] || task.status) + '）' };
    task.status = 'done';
    task.reviewedAt = now;
    task.reviewNote = note;
  } else if (action === 'reject') {
    if (!needLead()) return { ok: false, error: '只有负责人或人能打回' };
    if (task.status !== 'review') return { ok: false, error: '只有待审议的任务能打回' };
    task.status = 'rejected';
    task.reviewedAt = now;
    task.reviewNote = note;
    task.attempts = (task.attempts || 1) + 1;
  } else if (action === 'reopen') {
    if (!needLead()) return { ok: false, error: '只有负责人或人能重开' };
    if (task.status !== 'done' && task.status !== 'rejected') return { ok: false, error: '只有完成 / 已打回的任务能重开' };
    task.status = task.owner ? 'doing' : 'pending';
    task.reviewNote = note;
  } else if (action === 'assign') {
    if (!needLead()) return { ok: false, error: '只有负责人或人能指派' };
    const memberId = String((input && input.memberId) || '').trim();
    const m = (team.members || []).find(function (x) { return x.id === memberId; });
    if (!m) return { ok: false, error: '找不到成员 ' + (memberId || '（memberId 必填）') };
    if (m.isLead) return { ok: false, error: '负责人的活不能派给负责人自己' };
    task.owner = m.id;
    if (task.status === 'pending') task.status = 'doing';
  } else if (action === 'edit') {
    if (!needLead() && !isOwner) return { ok: false, error: '只有负责人、人或这条任务的人能改' };
    if (typeof (input && input.subject) === 'string' && input.subject.trim()) task.subject = input.subject.trim().slice(0, 200);
    if (typeof (input && input.description) === 'string') task.description = input.description.slice(0, 2000);
    if (Array.isArray(input && input.blockedBy)) {
      const index = boardIndex(team);
      const unknown = input.blockedBy.filter(function (id) { return id !== task.id && !index.has(id); });
      if (unknown.length) return { ok: false, error: '依赖的 taskId 不存在：' + unknown.join(', ') };
      task.blockedBy = input.blockedBy.map(String);
    }
    if (Array.isArray(input && input.writeScopes)) task.writeScopes = normPaths(input.writeScopes);
  } else if (action === 'delete') {
    if (!needLead()) return { ok: false, error: '只有负责人或人能删' };
    team.tasks = boardOf(team).filter(function (t) { return t.id !== task.id; });
    writeTeams(data);
    return { ok: true, teamId: team.id, deleted: task.id };
  } else {
    return { ok: false, teamId: team.id, error: 'action 只能是 claim / submit / approve / reject / reopen / assign / edit / delete' };
  }
  task.rev = (task.rev || 1) + 1;
  task.updatedAt = now;
  team.updatedAt = now;
  writeTeams(data);
  const view = taskView(team, task);
  return { ok: true, teamId: team.id, task: view, warnings: view.clashes };
}

/**
 * 收工回收：成员的任务全做完就停下它的会话，别让一堆空转会话挂着。
 * 判据：该成员名下有任务、且没有 doing/pending/review 的、且没被停过。负责人永不处理。
 */
export async function reapDoneMembers(sc, teamId) {
  const data = readTeams();
  const team = (data.teams || []).find((t) => t.id === String(teamId || '')) || null;
  if (!team) return { ok: false, stopped: [], error: '找不到团队' };
  if (!sc || typeof sc.cancel !== 'function') return { ok: false, stopped: [], error: '宿主没有 sessionController' };
  const tasks = boardOf(team);
  const stopped = [];
  for (const m of team.members || []) {
    if (m.isLead === true) continue;
    const mine = tasks.filter((t) => t.owner === m.id);
    if (!mine.length) continue;
    if (mine.some((t) => t.status !== 'done')) continue;
    if (m.pausedAt) continue;
    const r = await stopMembers(sc, team, { memberIds: [m.id] });
    if (r.ok) { m.pausedAt = Date.now(); stopped.push(m.id); }
  }
  if (stopped.length) writeTeams(data);
  return { ok: true, stopped };
}

/** 回收无用测试会话：只认我们自己的探针痕迹，且不在任何团队里的会话。默认只列不删。 */
export async function recycleProbeSessions(sc, opts = {}) {
  const data = readTeams();
  const inTeam = new Set();
  // 探针队成员的会话也算「可回收」：它们本来就是为了测试建的，删队后不该留尸
  const probeInTeam = new Set();
  for (const t of data.teams || []) {
    for (const m of t.members || []) {
      inTeam.add(sidOf(m));
      if (m.isProbe === true || m.isTemp === true) probeInTeam.add(sidOf(m));
    }
  }
  const pat = /只回复\s*ok|gate-probe|权限探针|探针会话|探针任务|probe-?session/i;
  const list = ((await listSessions({ limit: 500 })) || {}).sessions || [];
  const explicit = Array.isArray(opts.ids) ? new Set(opts.ids.map((x) => String(x).replace(/^session-/, ''))) : null;
  const candidates = list.filter(function (s) {
    const id = String(s.sessionId || '').replace(/^session-/, '');
    if (explicit) return explicit.has(id);
    // 探针队的成员会话：不看标题也算候选（自动生成的标题经常认不出来）
    if (probeInTeam.has(id)) return true;
    // 正常团队在册会话永不回收
    if (inTeam.has(id)) return false;
    return pat.test(String(s.title || '') + ' ' + String(s.label || ''));
  }).map(function (s) {
    const id = String(s.sessionId || '').replace(/^session-/, '');
    return { sessionId: s.sessionId, title: s.title, reason: probeInTeam.has(id) ? 'probe-member' : 'title-match' };
  });
  const out = { ok: true, dryRun: opts.dryRun !== false, candidates, deleted: [], moved: [] };
  if (out.dryRun) return out;
  // 宿主没有 deleteSession（0.2.2-rc.5 实测没有）：退一步把会话目录搬进回收站，保留可回搬的原路径
  const bin = path.join(dshHome(), 'recycle-bin', 'probe-sessions-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14));
  const byPath = new Map(list.map((s) => [String(s.sessionId || '').replace(/^session-/, ''), s]));
  for (const c of candidates) {
    const s = byPath.get(String(c.sessionId || '').replace(/^session-/, ''));
    try {
      if (sc && typeof sc.deleteSession === 'function') {
        await sc.deleteSession({ sessionId: c.sessionId });
        out.deleted.push(c.sessionId);
        continue;
      }
      const file = s && s.logPath ? String(s.logPath) : '';
      if (!file) { out.deleted.push('SKIP ' + c.sessionId + ': 没有日志路径'); continue; }
      const dir = path.dirname(file);
      const dest = path.join(bin, path.basename(path.dirname(dir)), path.basename(dir));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(dir, dest);
      out.moved.push({ sessionId: c.sessionId, from: dir, to: dest });
    } catch (e) { out.deleted.push('ERR ' + c.sessionId + ': ' + String((e && e.message) || e).slice(0, 80)); }
  }
  return out;
}

/** 任务板给人看的一段文本（模型侧 team_board_list 也用它）。 */
function boardLines(team, filter) {
  const list = boardView(team).filter(function (t) {
    if (!filter) return true;
    if (filter.status && t.status !== filter.status) return false;
    if (filter.memberId && t.owner !== filter.memberId) return false;
    return true;
  });
  const lines = [];
  for (const t of list) {
    const bits = [t.id + ' [' + (t.paused ? '进行中·成员已暂停' : t.statusLabel) + '] ' + t.subject];
    if (t.owner) bits.push('负责人=' + t.owner);
    if (t.openBlockers.length) bits.push('依赖未完成 ' + t.openBlockers.length);
    if (t.attempts > 1) bits.push('第 ' + t.attempts + ' 次');
    if (t.reviewNote) bits.push('批注：' + t.reviewNote.slice(0, 120));
    if (t.clashes.length) bits.push('⚠ 与 ' + t.clashes.map(function (c) { return c.id; }).join('、') + ' 同改文件');
    lines.push(bits.join(' · '));
  }
  return lines;
}

// ── 模型侧精简视图（2026-12-15）：面板要全量（teamView 原样保留），模型只要判断要点 ──
// 以前 team_list 把整份 view 原样回给模型：两队 77 条 ≈ 159KB，大半是 description（上限 2000 字）
// 与 member.tasks 的派活全文重复；team_board_list 又同时回 tasks + lines 两份。
// 这里只做「读」的瘦身，不改存档、不改面板 HTTP 响应。策略：空/默认值不出现、长文本截断、冗余字段砍掉。
const MODEL_DESC_CHARS = 120;
const MODEL_NOTE_CHARS = 80;
const MODEL_REPORT_CHARS = 400;   // 汇报是验收依据，不能截太狠：留 400 字（原来全量最多 4000）
function briefTaskForModel(t) {
  const d = String(t.description || '');
  const out = {
    id: t.id, rev: t.rev, subject: t.subject, status: t.status, statusLabel: t.statusLabel,
    owner: t.owner || null,
    description: clip(d, MODEL_DESC_CHARS),
  };
  // 只给「有内容」的字段：77 条空数组/默认值全展开能占掉一半体积（实测 createdAt+updatedAt 就 2926 字节）
  if (t.paused) { out.paused = true; out.displayStatus = 'paused'; }
  if (t.openBlockers.length) out.openBlockers = t.openBlockers.map(function (b) { return b.id; });
  if (t.clashes.length) out.clashes = t.clashes.map(function (c) { return { id: c.id, owner: c.owner || null }; });
  if (t.attempts > 1) out.attempts = t.attempts;
  if (t.reviewNote) out.reviewNote = clip(t.reviewNote, MODEL_NOTE_CHARS);
  if (d.length > MODEL_DESC_CHARS) { out.descriptionLength = d.length; out.descriptionTruncated = true; }
  if (t.writeScopes && t.writeScopes.length) out.writeScopes = t.writeScopes;
  return out;
}
function memberForModel(m) {
  // 和面板 teamView 里的成员卡同一个 board 统计算法（暂停时 doing 计入 paused）
  const board = (m.board && typeof m.board === 'object') ? m.board : null;
  const reports = Array.isArray(m.reports) ? m.reports : [];
  const out = { id: m.id, role: m.role, isLead: !!m.isLead };
  if (m.preset) out.preset = m.preset;
  if (m.model && m.model.provider) out.model = { provider: m.model.provider, model: m.model.model, name: (m.model.name || (m.modelInfo && m.modelInfo.name) || '') };
  if (m.paused) { out.paused = true; out.pausedAt = m.pausedAt || null; }
  if (m.brief) out.brief = clip(m.brief, MODEL_DESC_CHARS);
  if (board) {
    out.board = { doing: board.doing, paused: board.paused, review: board.review, pending: board.pending, done: board.done, total: board.total };
    if (board.rejected) out.board.rejected = board.rejected;
    if (board.next) out.board.next = board.next;
  }
  // 最近 3 条汇报（和面板一致）；每条截到 400 字，长报告也能看到结论与证据
  if (reports.length) {
    out.reports = reports.slice(-3).map(function (r) {
      const text = String((r && r.text) || '');
      const one = { at: (r && r.at) || null, text: clip(text, MODEL_REPORT_CHARS) };
      if (text.length > MODEL_REPORT_CHARS) one.truncated = true;
      return one;
    });
  }
  if (m.session) out.session = { active: !!m.session.active, running: !!m.session.running, lastAt: m.session.lastAt || null };
  if (m.stats && (m.stats.turns || m.stats.tokens)) out.stats = { turns: m.stats.turns, steps: m.stats.steps, tokens: m.stats.tokens };
  if (m.pressure) out.pressure = { ratio: m.pressure.ratio, level: m.pressure.level };
  out.sessionId = m.sessionId || null;
  return out;
}
function teamForModel(t) {
  const board = Array.isArray(t.tasks) ? t.tasks : [];
  const open = board.filter(function (x) { return x.status !== 'done'; });
  return {
    id: t.id, name: t.name, tag: t.tag, approvalMode: t.approvalMode,
    reviewCount: t.reviewCount || 0,
    // 只报非零计数，省掉一排 xxx:0
    boardSummary: [
      ['total', board.length], ['pending', board.filter(function (x) { return x.status === 'pending'; }).length],
      ['doing', board.filter(function (x) { return x.status === 'doing'; }).length],
      ['paused', board.filter(function (x) { return !!x.paused; }).length],
      ['review', board.filter(function (x) { return x.status === 'review'; }).length],
      ['done', board.filter(function (x) { return x.status === 'done'; }).length],
      ['rejected', board.filter(function (x) { return x.status === 'rejected'; }).length],
    ].reduce(function (o, kv) { if (kv[1]) o[kv[0]] = kv[1]; return o; }, {}),
    // 看板只回「没做完的」精简任务（完成的不再占地方）；要全量/完成态用 team_board_list(status) 。
    openTasks: open.map(briefTaskForModel),
    members: (t.members || []).map(memberForModel),
  };
}
/** team_list 工具专用：去掉宿主内部字段（file / modeFile / modeOn / rev），成员与任务都走精简视图。 */
function teamViewForModel(view) {
  const v = view || {};
  return { ok: v.ok !== false, teams: (v.teams || []).map(teamForModel) };
}
// ── 团队作战手册 · Harness² 风格自进化（2026-12-22）───────────────────────
// Propose（提案会话看基线表现出 INV/DOM 候选）→ Probe（隔离副本里真跑代表任务）→
// Compose/采用（严格优于基线才换）→ Reflect（经验入库）；版本化、可回滚。
// 方法来自 Harness²（arXiv:2610.14224）的公开思路，独立实现；存储与纯逻辑在 harness.js。
const HARNESS_IGNORE_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.cache', '.next', '.nuxt', 'dist', 'build', 'target', '.dsh']);
const HARNESS_MAX_FILES = 5000;
const HARNESS_MAX_BYTES = 60 * 1024 * 1024;
const HARNESS_CHECK_TIMEOUT_MS = 120000;
const HARNESS_PROBE_DEFAULT_SEC = 240;
const harnessRunning = new Set();

function harnessSid(exec) {
  return String((exec && exec.agent && exec.agent.session && exec.agent.session.id) || (exec && exec.agent && exec.agent.id) || '').replace(/^session-/, '');
}

/** 工具里选队：显式 teamId 只认自己所在的队；没给时只有单队能用，多队必须点明。 */
function harnessPickTeam(sid, teamId) {
  const data = readTeams();
  const explicit = String(teamId || '').trim();
  if (explicit) {
    const team = (data.teams || []).find((t) => t.id === explicit) || null;
    if (!team) return { error: '找不到团队 ' + explicit };
    const member = sid ? (team.members || []).find((m) => sidOf(m) === sid) : null;
    if (!member) return { error: '你不是团队 ' + explicit + ' 的成员' };
    return { team, me: { team, member, isLead: member.isLead === true } };
  }
  if (!sid) return { error: '拿不到当前会话 id，请传 teamId' };
  const all = (data.teams || []).filter((t) => (t.members || []).some((m) => sidOf(m) === sid));
  if (!all.length) return { error: '你现在不在任何团队里' };
  if (all.length > 1) return { error: '你在多个团队里，要同时给 teamId：' + all.map((t) => t.id + '（' + t.name + '）').join('、') };
  const member = (all[0].members || []).find((m) => sidOf(m) === sid);
  return { team: all[0], me: { team: all[0], member, isLead: !!(member && member.isLead === true) } };
}

/** 给常驻提示用：这个会话所在的所有团队的生效手册 + 最近验证过的经验；没有就返回空串。 */
export function teamHarnessFor(sessionId, dataDir) {
  const sid = String(sessionId || '').replace(/^session-/, '');
  if (!sid || !dataDir) return '';
  const data = readTeamsCached();
  const out = [];
  for (const t of data.teams || []) {
    if (!(t.members || []).some((m) => sidOf(m) === sid)) continue;
    try {
      const text = teamHarnessText(t.name, readHarnessTeamCached(dataDir, t.id));
      if (text) out.push(text);
    } catch { /* 手册文件坏了不影响团队别的功能 */ }
  }
  return out.join('\n\n');
}

function harnessSleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function harnessCopyDir(src, dst, state) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const name = ent.name;
    if (ent.isSymbolicLink()) continue;
    if (ent.isDirectory()) {
      if (HARNESS_IGNORE_DIRS.has(name)) continue;
      harnessCopyDir(path.join(src, name), path.join(dst, name), state);
    } else if (ent.isFile()) {
      const from = path.join(src, name);
      const st = fs.statSync(from);
      state.files += 1; state.bytes += st.size;
      if (state.files > HARNESS_MAX_FILES || state.bytes > HARNESS_MAX_BYTES) {
        throw new Error('工作区太大（超过 ' + Math.round(HARNESS_MAX_BYTES / 1048576) + ' MB 或 ' + HARNESS_MAX_FILES + ' 个文件）；请指定更小的 cwd 或只留任务需要的文件');
      }
      fs.copyFileSync(from, path.join(dst, name));
    }
  }
}

function harnessSnapshot(root) {
  const m = new Map();
  const walk = (dir) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      if (ent.isSymbolicLink()) continue;
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (!HARNESS_IGNORE_DIRS.has(ent.name)) walk(p); continue; }
      if (!ent.isFile()) continue;
      try {
        const st = fs.statSync(p);
        m.set(path.relative(root, p).replace(/\\/g, '/'), st.size + ':' + Math.round(st.mtimeMs));
      } catch { /* 跑到一半删了就算了 */ }
    }
  };
  walk(root);
  return m;
}

function harnessChanged(before, after) {
  const changed = [];
  for (const [rel, sig] of after) if (before.get(rel) !== sig) changed.push(rel);
  for (const rel of before.keys()) if (!after.has(rel)) changed.push(rel + '（删除）');
  return changed.slice(0, 20);
}

/** 从会话日志里取探针表现：交付没有、工具错误数、步数、耗时、最终文本。 */
function harnessSummarize(events) {
  let errors = 0, steps = 0, startedAt = 0, endedAt = 0, reason = '';
  const texts = [];
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || !e.type) continue;
    const d = e.data || {};
    if (e.type === 'turn/start' && !startedAt) startedAt = Number(e.time) || 0;
    if (e.type === 'step/start') steps += 1;
    if (e.type === 'tool/result') {
      const msg = d.message || {};
      if (msg.isError === true || (d.error && d.error.code)) errors += 1;
    }
    if (e.type === 'assistant/message') {
      const content = (d.message && d.message.content) || [];
      const txt = (Array.isArray(content) ? content : []).filter((x) => x && x.type === 'text' && x.text).map((x) => x.text).join('\n').trim();
      if (txt) texts.push(txt);
    }
    if (e.type === 'turn/end') { endedAt = Number(e.time) || Date.now(); reason = String((d.reason && d.reason.kind) || d.reason || ''); }
  }
  const delivered = endedAt > 0 && (!reason || reason === 'completed' || reason === 'complete');
  return { delivered, reason, finalText: texts[texts.length - 1] || '', errors, steps, startedAt, endedAt, elapsedMs: startedAt && endedAt ? Math.max(0, endedAt - startedAt) : 0 };
}

async function harnessWaitDone(sid, timeoutMs, signal) {
  const endAt = Date.now() + timeoutMs;
  while (Date.now() < endAt) {
    if (signal && signal.aborted) return { done: false, aborted: true, events: [] };
    const file = logPathFor(sid);
    if (file) {
      let ev = [];
      try { ev = decodeLog(file); } catch { ev = []; }
      if (ev.some((e) => e && e.type === 'turn/end')) return { done: true, events: ev };
    }
    await harnessSleep(1500);
  }
  let ev = [];
  try { const file = logPathFor(sid); if (file) ev = decodeLog(file); } catch { ev = []; }
  return { done: false, aborted: false, events: ev };
}

/** 探针会话不留痕：日志目录搬进回收站（和探针队同一做法，可原路搬回）。 */
function harnessArchiveSession(sid, stamp) {
  const file = logPathFor(sid);
  if (!file) return false;
  try {
    const dir = path.dirname(file);
    const dest = path.join(dshHome(), 'recycle-bin', 'harness-probes-' + stamp, path.basename(path.dirname(dir)), path.basename(dir));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(dir, dest);
    invalidateSessions();
    return true;
  } catch { return false; }
}

function harnessRunCheck(command, cwd) {
  return new Promise((resolve) => {
    try {
      execChild(String(command), { cwd, timeout: HARNESS_CHECK_TIMEOUT_MS, windowsHide: true, maxBuffer: 256 * 1024 }, (err, stdout, stderr) => {
        const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
        resolve({ passed: !err, exitCode: code, timedOut: !!(err && err.killed), output: String((stdout || '') + (stderr || '')).trim().slice(-800) });
      });
    } catch (e) {
      resolve({ passed: false, exitCode: -1, timedOut: false, output: String((e && e.message) || e).slice(0, 300) });
    }
  });
}

/** 在一个隔离副本里真跑一次代表任务。副本不含 .git/node_modules 等大目录，上限 60MB/5000 文件。 */
async function harnessProbe(opts) {
  const dir = path.join(opts.runRoot, 'ws-' + opts.name);
  try { harnessCopyDir(opts.cwd, dir, { files: 0, bytes: 0 }); }
  catch (e) { return { name: opts.name, error: '复制工作区失败：' + String((e && e.message) || e).slice(0, 240) }; }
  const before = harnessSnapshot(dir);
  let ref = '', sid = '';
  try {
    const created = await opts.sc.create({ cwd: dir, agentPreset: opts.preset });
    const rawId = String((created && created.sessionId) || '');
    if (!rawId) return { name: opts.name, error: '宿主没有返回探针会话 id' };
    ref = rawId.indexOf('session-') === 0 ? rawId : 'session-' + rawId;
    sid = rawId.replace(/^session-/, '');
  } catch (e) { return { name: opts.name, error: '建探针会话失败：' + String((e && e.message) || e).slice(0, 240) }; }
  try {
    const preamble = harnessProbePreamble(opts.teamName, opts.components, opts.label);
    const prompt = (preamble ? preamble + '\n\n' : '') + '【本次试验任务】\n' + opts.task + '\n\n完成后直接给出最终结果。';
    await opts.sc.prompt({ requestId: randomUUID(), sessionId: ref, mode: 'queue', content: [{ type: 'text', text: prompt }] }, opts.signal || new AbortController().signal);
    const wait = await harnessWaitDone(sid, opts.timeoutMs, opts.signal);
    if (!wait.done) { try { if (typeof opts.sc.cancel === 'function') await opts.sc.cancel({ sessionId: ref }); } catch { /* 停不下就等超时自己收 */ } }
    const sum = harnessSummarize(wait.events || []);
    const changed = harnessChanged(before, harnessSnapshot(dir));
    let check = null;
    if (opts.check && (wait.done || wait.aborted)) check = await harnessRunCheck(opts.check, dir);
    const elapsedMs = sum.elapsedMs || Math.max(0, Date.now() - opts.startedAt);
    return {
      name: opts.name, score: { passed: opts.check ? !!(check && check.passed) : null, delivered: !!wait.done && sum.delivered, errors: sum.errors, steps: sum.steps, elapsedMs },
      finalText: sum.finalText, reason: sum.reason || (wait.aborted ? 'aborted' : 'timeout'), changedFiles: changed, check, timedOut: !wait.done && !wait.aborted, aborted: !!wait.aborted,
    };
  } catch (e) {
    return { name: opts.name, error: '探针失败：' + String((e && e.message) || e).slice(0, 240) };
  } finally { harnessArchiveSession(sid, opts.stamp); }
}

/** 跑提案会话（浅语，只产出 JSON，不碰工作区）。 */
async function harnessPropose(opts) {
  const dir = path.join(opts.runRoot, 'proposer-ws');
  fs.mkdirSync(dir, { recursive: true });
  let ref = '', sid = '';
  try {
    const proposerPreset = await (async () => { if (!opts.ctx) return 'qianyu'; return (await buildPresetResolver(opts.ctx))('qianyu', 'qianyu'); })();
    const created = await opts.sc.create({ cwd: dir, agentPreset: proposerPreset });
    const rawId = String((created && created.sessionId) || '');
    if (!rawId) return { error: '宿主没有返回提案会话 id' };
    ref = rawId.indexOf('session-') === 0 ? rawId : 'session-' + rawId;
    sid = rawId.replace(/^session-/, '');
  } catch (e) { return { error: '建提案会话失败：' + String((e && e.message) || e).slice(0, 200) }; }
  try {
    const prompt = harnessProposerPrompt(opts.input);
    await opts.sc.prompt({ requestId: randomUUID(), sessionId: ref, mode: 'queue', content: [{ type: 'text', text: prompt }] }, opts.signal || new AbortController().signal);
    const wait = await harnessWaitDone(sid, opts.timeoutMs, opts.signal);
    if (!wait.done) { try { if (typeof opts.sc.cancel === 'function') await opts.sc.cancel({ sessionId: ref }); } catch { /* ignore */ } }
    const sum = harnessSummarize(wait.events || []);
    if (!sum.finalText) return { error: '提案会话没有给出最终文本（' + (wait.aborted ? '已取消' : (wait.done ? '空回复' : '超时')) + '）', timedOut: !wait.done };
    return { text: sum.finalText, delivered: wait.done && sum.delivered, errors: sum.errors, steps: sum.steps };
  } catch (e) {
    return { error: '提案会话失败：' + String((e && e.message) || e).slice(0, 200) };
  } finally { harnessArchiveSession(sid, opts.stamp); }
}

function harnessProbeView(p) {
  if (!p) return null;
  if (p.error) return { name: p.name || '', error: p.error };
  const out = { name: p.name, score: pickScore(p.score), finalExcerpt: String(p.finalText || '').slice(0, 1200), changedFiles: Array.isArray(p.changedFiles) ? p.changedFiles.slice(0, 12) : [] };
  if (p.score && p.score.passed !== null && p.score.passed !== undefined) out.passed = p.score.passed === true;
  if (p.check) out.check = { passed: p.check.passed === true, exitCode: p.check.exitCode, timedOut: p.check.timedOut === true, output: String(p.check.output || '').slice(-500) };
  if (p.timedOut) out.timedOut = true;
  if (p.aborted) out.aborted = true;
  if (p.reason && p.reason !== 'completed') out.reason = p.reason;
  return out;
}

function harnessCandidateView(c) {
  const out = { name: c.name, summary: String(c.summary || '').slice(0, 300), edits: c.edits || [], score: pickScore(c.score || {}), qualifies: c.qualifies === true };
  if (c.error) out.error = c.error;
  const pv = harnessProbeView(c.probe);
  if (pv && !pv.error) { out.finalExcerpt = pv.finalExcerpt; out.changedFiles = pv.changedFiles; if (pv.check) out.check = pv.check; if (pv.timedOut) out.timedOut = true; if (pv.reason) out.reason = pv.reason; }
  if (c.probe && c.probe.error) out.error = c.probe.error;
  return out;
}

function harnessDeltaText(b, c, hasCheck) {
  const parts = [];
  if (hasCheck) parts.push('check ' + (b.passed === true ? '过' : '没过') + '→' + (c.passed === true ? '过' : '没过'));
  parts.push('交付 ' + (b.delivered === true ? '是' : '否') + '→' + (c.delivered === true ? '是' : '否'));
  parts.push('工具错误 ' + (Number(b.errors) || 0) + '→' + (Number(c.errors) || 0));
  parts.push('步数 ' + (Number(b.steps) || 0) + '→' + (Number(c.steps) || 0));
  return parts.join('，');
}

/** 跑一轮 Harness² 式自进化：基线 → 提案（INV/DOM）→ 候选/合并各跑隔离探针 → 严格优于基线才采用 → 经验入库。 */
async function harnessRefineRun(sc, cfg, sid, args, signal, ctx) {
  const picked = harnessPickTeam(sid, args.teamId);
  if (picked.error) return { ok: false, error: picked.error };
  const team = picked.team;
  if (!picked.me || picked.me.isLead !== true) return { ok: false, error: '只有团队负责人能运行 team_harness_refine（会把新手册写进团队存档）；成员先把建议写进 team_report 或经验库，由负责人来验证。' };
  if (!sc || typeof sc.create !== 'function' || typeof sc.prompt !== 'function') return { ok: false, error: '宿主没有 sessionController（create/prompt），跑不了探针' };
  const task = String(args.task || '').trim();
  if (!task) return { ok: false, error: 'task 必填：写一个能代表这类工作的真实任务描述（探针会在隔离副本里真跑它）' };
  const domain = String(args.domain || 'general').trim().slice(0, 40) || 'general';
  const check = String(args.check || '').trim();
  const cwd = resolveCwd(args.cwd, cfg);
  if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) return { ok: false, error: 'cwd 不存在或不是目录：' + cwd };
  const timeoutSec = Math.max(30, Math.min(600, Number(args.timeoutSec) || HARNESS_PROBE_DEFAULT_SEC));
  const timeoutMs = timeoutSec * 1000;
  const rawPreset = String(args.preset || cfg.defaultPreset || 'yuansheng').trim();
  const preset = (await buildPresetResolver(ctx))(rawPreset, cfg.defaultPreset);
  const dataDir = cfg.dataDir;
  const rec = readHarnessTeam(dataDir, team.id);
  const baseVersion = rec && rec.current ? (Number(rec.current.version) || 1) : 1;
  const baseComponents = rec && rec.current ? cleanComponents(rec.current.components) : cleanComponents(null);
  const lessons = activeHarnessLessons(rec, 5);
  const startedAt = Date.now();
  const runId = 'run-' + startedAt.toString(36) + '-' + randomUUID().slice(0, 4);
  const stamp = new Date(startedAt).toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + randomUUID().slice(0, 4);
  if (harnessRunning.has(team.id)) return { ok: false, error: '这个团队正在跑另一轮 team_harness_refine，等它结束再试（同一队不能并发出新版本）' };
  harnessRunning.add(team.id);
  const runRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agiep-harness-'));
  const hasCheck = !!check;
  const probeArgs = (name, label, components) => ({ sc, cwd, runRoot, name, label, teamName: team.name, components, task, check, timeoutMs, signal, preset, stamp, startedAt: Date.now() });
  try {
    const base = await harnessProbe(probeArgs('base', '基线 v' + baseVersion, baseComponents));
    if (base.error) return { ok: false, error: '基线探针没跑起来：' + base.error, runId, teamId: team.id, version: baseVersion };
    const prop = await harnessPropose({
      sc, ctx, runRoot, stamp, signal, timeoutMs,
      input: {
        teamName: team.name, domain, task, version: baseVersion, baseComponents, lessons,
        base: { delivered: base.score.delivered, errors: base.score.errors, steps: base.score.steps, elapsedMs: base.score.elapsedMs, passed: base.score.passed, finalExcerpt: base.finalText.slice(0, 800), changedFiles: base.changedFiles },
      },
    });
    const candidates = [];
    const skipped = [];
    let parsed = null;
    if (!prop.error) parsed = parseHarnessProposals(prop.text);
    if (parsed) {
      for (const side of ['inv', 'dom']) {
        const spec = parsed[side];
        const allowed = side === 'inv' ? ['system', 'guardrails', 'toolGuidance'] : ['memory'];
        if (!spec || spec.status !== 'propose') { skipped.push({ name: side, reason: (spec && spec.reason) || 'keep' }); continue; }
        const built = buildHarnessCandidate(baseComponents, spec, allowed);
        if (!built.ok) { skipped.push({ name: side, reason: built.error || built.reason }); continue; }
        candidates.push({
          name: side, summary: spec.summary || String(built.edits[0].text).slice(0, 80),
          cue: spec.cue || ('在「' + domain + '」类任务上'), lesson: spec.lesson || spec.summary || ('提案 ' + side),
          edits: built.edits, components: built.components,
        });
      }
    }
    for (const c of candidates) {
      c.probe = await harnessProbe(probeArgs(c.name, c.name.toUpperCase() + ' 候选', c.components));
      if (c.probe.error) { c.error = c.probe.error; c.qualifies = false; c.score = { passed: hasCheck ? false : null, delivered: false, errors: 0, steps: 0, elapsedMs: 0 }; }
      else { c.score = c.probe.score; c.qualifies = beatsHarnessBase(base.score, c.score, hasCheck); }
    }
    const qual = candidates.filter((c) => c.qualifies);
    let composed = null;
    if (qual.length >= 2) {
      const mergedEdits = [];
      for (const c of qual) for (const e of c.edits) if (!mergedEdits.some((x) => x.component === e.component && x.text === e.text)) mergedEdits.push(e);
      const applied = applyHarnessEdits(baseComponents, mergedEdits);
      if (!applied.ok) skipped.push({ name: 'compose', reason: applied.error });
      else {
        composed = {
          name: 'compose', summary: '合并 ' + qual.map((c) => c.name).join(' + ') + '：' + qual.map((c) => c.summary).join('；'),
          cue: qual.map((c) => c.cue).filter(Boolean).join('；') || ('在「' + domain + '」类任务上'),
          lesson: qual.map((c) => c.lesson || c.summary).filter(Boolean).join('；'),
          edits: applied.edits, components: applied.components,
        };
        composed.probe = await harnessProbe(probeArgs('compose', '合并 ' + qual.map((c) => c.name).join('+') + ' 候选', composed.components));
        if (composed.probe.error) { composed.error = composed.probe.error; composed.qualifies = false; composed.score = { passed: hasCheck ? false : null, delivered: false, errors: 0, steps: 0, elapsedMs: 0 }; }
        else { composed.score = composed.probe.score; composed.qualifies = beatsHarnessBase(base.score, composed.score, hasCheck); }
      }
    }
    const ranked = qual.slice().sort((a, b) => compareScores(b.score, a.score, hasCheck));
    let chosen = ranked[0] || null;
    if (composed && composed.qualifies && (!chosen || compareScores(composed.score, chosen.score, hasCheck) >= 0)) chosen = composed;

    let adopted = false, version = baseVersion, lessonOut = null, why = '';
    if (chosen) {
      const note = '探针采用 ' + chosen.name + '：' + String(chosen.summary || '').slice(0, 180);
      const ver = addHarnessVersion(dataDir, team.id, chosen.components, note);
      if (!ver.ok) return { ok: false, error: '写入手册失败：' + ver.error, runId, teamId: team.id, version: baseVersion };
      adopted = true; version = ver.version;
      const lessonInput = makeHarnessLesson({
        domain, candidate: chosen, baseScore: base.score, winnerScore: chosen.score, hasCheck, runId,
        task: task.slice(0, 200), version,
        composedFrom: chosen.name === 'compose' ? qual.map((c) => c.name) : null,
      });
      const lr = addHarnessLesson(dataDir, team.id, lessonInput);
      if (lr.ok) lessonOut = lr.lesson;
      why = '候选「' + chosen.name + '」严格优于基线（' + harnessDeltaText(base.score, chosen.score, hasCheck) + '）';
    } else if (!prop.error && !parsed) {
      why = '提案会话的输出不是可解析的提案 JSON，保留基线 v' + baseVersion;
    } else if (prop.error) {
      why = '提案会话没跑成（' + prop.error + '），保留基线 v' + baseVersion;
    } else if (!candidates.length) {
      why = '没有有效候选（' + skipped.map((s) => s.name + ': ' + s.reason).join('；') + '），保留基线 v' + baseVersion;
    } else {
      why = '没有候选严格优于基线（' + candidates.map((c) => c.name + ': ' + (c.error || harnessDeltaText(base.score, c.score, hasCheck))).join('；') + '）' + (hasCheck && base.score.passed !== true ? '；基线本身也没过 check，保守保留' : '') + '，保留基线 v' + baseVersion;
    }

    const record = {
      runId, at: startedAt, domain, task: task.slice(0, 300), teamName: team.name, hasCheck, check: check ? check.slice(0, 300) : null,
      baseVersion, version, adopted, winner: adopted ? chosen.name : 'base', why,
      base: harnessProbeView(base),
      candidates: candidates.map((c) => Object.assign(harnessCandidateView(c), { cue: c.cue, lesson: c.lesson })),
      skipped: skipped.length ? skipped : null,
      composed: composed ? Object.assign(harnessCandidateView(composed), { cue: composed.cue, lesson: composed.lesson }) : null,
      lessonId: lessonOut ? lessonOut.id : null,
    };
    recordHarnessRun(dataDir, team.id, record);

    const out = {
      ok: true, runId, teamId: team.id, teamName: team.name, domain, baseVersion, version, adopted,
      winner: adopted ? chosen.name : 'base', why,
      base: harnessProbeView(base),
      candidates: candidates.map((c) => harnessCandidateView(c)),
      note: adopted
        ? '已采用并升到 v' + version + '：团队成员后续回合会看到新手册；可用 team_harness_edit action:"rollback" 回退。'
        : '保持 v' + baseVersion + ' 不变；探针结果记录在团队存档。',
    };
    if (skipped.length) out.skipped = skipped;
    if (composed) out.composed = harnessCandidateView(composed);
    if (lessonOut) out.lesson = { id: lessonOut.id, cue: lessonOut.cue, lesson: lessonOut.lesson, confidence: lessonOut.confidence };
    if (prop.text && (!parsed || prop.error)) out.proposerExcerpt = prop.text.slice(0, 300);
    return out;
  } catch (e) {
    return { ok: false, error: '自进化运行出错：' + String((e && e.message) || e).slice(0, 300), runId, teamId: team.id, version: baseVersion };
  } finally {
    harnessRunning.delete(team.id);
    try { fs.rmSync(runRoot, { recursive: true, force: true }); } catch { /* 临时目录清不掉不挡返回 */ }
  }
}

export function registerRouterTools(ctx, cfg = {}) {
  const controller = () => ctx.get('sessionController');

  ctx.tools.register({
    name: 'session_spawn',
    description:
      '开一个独立会话并派活（多会话协同）。会话是真实的 Session，可以带自己的 agent 预设——浅语适合接待/问答，渊声适合干活。' +
      '与 subagent 不同：它有自己的上下文与日志，互不污染。用 session_status 看进度。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        preset: { type: 'string', description: '预设：浅语 / 渊声（或 qianyu / yuansheng），也可以是任意已注册的预设 id' },
        prompt: { type: 'string', description: '派给这个会话的第一句话' },
        cwd: { type: 'string', description: '工作目录，默认跟随发起会话（队长）的当前目录；取不到用插件配置 defaultCwd / 当前用户主目录' },
        label: { type: 'string', description: '可选标签，便于在返回值里认人' },
      },
      required: ['preset', 'prompt'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const sc = controller();
        if (!sc || typeof sc.create !== 'function') return { ok: false, error: '宿主没有 sessionController，无法建会话' };
        await pruneInflight();
        if (inflight.size >= MAX_INFLIGHT) return { ok: false, error: '同时在跑的会话已达上限 ' + MAX_INFLIGHT + '，先收掉一些' };
        // 别名表只翻译中文名；其它 id（别的插件注册的自定义模式）原样传，由宿主判定是否存在
        const rawPreset = String(args.preset || '').trim();
        if (!rawPreset) return { ok: false, error: 'preset 不能为空（可用：浅语 / 渊声，或任意已注册的预设 id）' };
        const preset = (await buildPresetResolver(ctx))(rawPreset, cfg.defaultPreset);
        const prompt = String(args.prompt || '').trim();
        if (!prompt) return { ok: false, error: 'prompt 不能为空' };
        const cwd = resolveCwd(args.cwd, cfg, execCallerCwd(exec));
        if (!fs.existsSync(cwd)) return { ok: false, error: 'cwd 不存在：' + cwd };

        // 独立会话必须入队：开完没人管、没人验收、也没人回收，就是制造垃圾对话。
        // 规则：调用方必须在某个团队里，新会话自动登记成这个队的临时成员（isTemp），收工后跟着回收。
        const data0 = readTeams();
        const me0 = roleOf(data0, exec && exec.agent && exec.agent.session ? exec.agent.session.id : '');
        if (!me0) return { ok: false, error: '你现在不在任何团队里。独立会话必须挂在团队上才能开：先 team_create（自己当负责人）或用 team_assign 派给已有队友。' }
        const team0 = me0.team;
        if ((team0.members || []).length >= 8) return { ok: false, error: '这个队已经有 ' + team0.members.length + ' 个成员了，先收掉不用的再开' };
        const created = await sc.create({ cwd, agentPreset: preset });
        const sessionId = String(created.sessionId);
        markInflight(sessionId);
        // 入队：登记成临时成员，label 当角色名；收工/删队时按 isTemp 回收（正式成员的会话永不回收）。
        try {
          const data = readTeams();
          const team = (data.teams || []).find((t) => t.id === team0.id);
          if (team) {
            team.members.push({
              id: newId('m'), role: String(args.label || '临时').slice(0, 20), preset, isTemp: true,
              model: null, brief: prompt.slice(0, 300), tasks: [], reports: [],
              sessionId, workspaceId: null, createdAt: Date.now(),
            });
            writeTeams(data);
          }
        } catch {}

        let attached = false;
        try {
          const reg = ctx.get('workspaceRegistry');
          const list = reg && typeof reg.list === 'function' ? reg.list() : [];
          const ws = (list || []).find((w) => { const dir = workspaceDir(reg, w); return !!dir && path.resolve(dir) === cwd; });
          if (ws && typeof ws.attachSession === 'function') { await ws.attachSession(sessionId); attached = true; }
        } catch { /* 挂不挂工作区不影响跑，只是侧边栏可见性 */ }

        await sc.prompt(
          { requestId: randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text: prompt }] },
          new AbortController().signal,
        );
        return { ok: true, sessionId, preset, cwd, attached, label: args.label, note: '已派活，用 session_status 查进度' };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  });

  ctx.tools.register({
    name: 'session_status',
    description: '读一个已派活会话的日志，报它跑到哪了：步数、轮数、最后一个事件、是否已收尾。只读，不改会话。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        sessionId: { type: 'string', description: 'session_spawn 返回的 sessionId' },
      },
      required: ['sessionId'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        const sessionId = String(args.sessionId || '').trim();
        const file = logPathFor(sessionId);
        if (!file) return { ok: false, found: false, error: '找不到会话日志（可能还没落盘）' };
        const ev = decodeLog(file);
        const steps = ev.filter((e) => e.type === 'step/start').length;
        const turns = ev.filter((e) => e.type === 'turn/start').length;
        const last = ev[ev.length - 1];
        const done = ev.some((e) => e.type === 'turn/end');
        if (done) dropInflight(sessionId);
        return {
          ok: true, found: true, sessionId, steps, turns,
          lastType: last ? last.type : null,
          lastAt: last && last.time ? new Date(last.time).toISOString() : null,
          done, logPath: file, bytes: fs.statSync(file).size,
        };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  });

  ctx.tools.register({
    name: 'session_list',
    description:
      '列出本机所有独立会话（读 ~/.dsh/sessions 下的会话目录）：标题、预设、工作目录、最后活动时间、是否还在跑。' +
      '只读。编队面板和调度都用它——session_spawn 开的会话会出现在这里。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'number', description: '最多返回几条，默认 20' },
        activeOnly: { type: 'boolean', description: '只看最近 5 分钟还有活动的' },
        cwd: { type: 'string', description: '只看某个工作目录下的会话' },
        includeSubagentSessions: { type: 'boolean', description: '是否包含子代理会话（delegationDepth>0），默认 false' },
      },
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        const limit = Math.max(1, Math.min(200, Number(args.limit) || 20));
        const all = await sessionsSnapshot();
        let list = all;
        if (args.activeOnly) list = list.filter((s) => s.active);
        if (args.cwd) {
          const want = path.resolve(String(args.cwd));
          list = list.filter((s) => s.cwd && path.resolve(s.cwd) === want);
        }
        if (!args.includeSubagentSessions) list = list.filter((s) => !s.delegationDepth);
        const total = list.length;
        const active = all.filter((s) => s.active).length;
        const sessions = list.slice(0, limit).map((s) => {
          const copy = { ...s };
          delete copy.logPath;   // 不返回路径，也不留 undefined 键
          return copy;
        });
        return { ok: true, total, active, returned: sessions.length, sessions };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  });

  ctx.tools.register({
    name: 'session_send',
    description:
      '给一个已存在的独立会话追加一句指令（不新开会话）。队列模式：它当前正在跑就排在当前这轮之后。' +
      '和 session_spawn 的区别是 spawn 开新的、send 接着用已有的。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        sessionId: { type: 'string', description: '会话 id（session_list 返回的 sessionId，不带 session- 前缀）' },
        text: { type: 'string', description: '要追加的指令' },
      },
      required: ['sessionId', 'text'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        const sessionId = String(args.sessionId || '').trim().replace(/^session-/, '');
        if (!/^[0-9a-f][0-9a-f-]{7,}$/i.test(sessionId)) return { ok: false, error: 'sessionId 格式不对：' + sessionId };
        const text = String(args.text || '').trim();
        if (!text) return { ok: false, error: 'text 不能为空' };
        const file = logPathFor(sessionId);
        if (!file) return { ok: false, found: false, error: '找不到会话日志，确认 sessionId 是否有误' };
        const sc = controller();
        if (!sc || typeof sc.prompt !== 'function') return { ok: false, error: '宿主没有 sessionController.prompt' };
        await sc.prompt(
          { requestId: randomUUID(), sessionId: 'session-' + sessionId, mode: 'queue', content: [{ type: 'text', text }] },
          new AbortController().signal,
        );
        markInflight(sessionId);
        return { ok: true, sessionId, mode: 'queue', note: '已排队投递，用 session_status 或 session_list 看进度' };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  });

  ctx.tools.register({
    name: 'team_create',
    description:
      '组建一个团队：每个成员开一个独立会话（各自上下文、各自日志、各自预设）并立刻派活；可用 task 说明这次团队要完成的总任务。' +
      '成员是真实 Session，不是子代理。建完用 team_list 看进度，用 team_send 追加指令。' +
      '新团队默认自动继承发起会话当前所在团队的团队记忆（换队不丢老队经验；不想要可传 memoryFrom:[]）。' +
      '用户明确要求建队时直接调用；你自己判断需要新开队时，先在对话里说明短队名 + 各成员职务分工，等用户同意后再调。不要再走宿主 approval 单独申请。队名按活命名、不要写模型名或「xx组」。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', description: '团队名：按活命名的短名，2-8 字（「论文一期」「插件审计」）。它会进每个成员的会话标题，别写模型名、别写「xx组」「团队上下文」这类长描述' },
        task: { type: 'string', description: '这次团队要完成的总任务（一两句话）：写进负责人与成员的开场提示；不填则只按团队名和成员分工' },
        cwd: { type: 'string', description: '成员/负责人会话的工作目录，默认跟随发起会话（队长）的当前目录；取不到用插件配置 defaultCwd' },
        probe: { type: 'boolean', description: '测试用：把这次建的队标成探针队（成员 isProbe）。探针队的会话删队后可以整队回收，正常队员的会话永不回收。做验证/试跑时才用' },
        memoryFrom: { type: 'array', items: { type: 'string' }, description: '可选：新队继承哪些旧团队的团队记忆（teamId 列表）。不传=自动继承发起会话当前所在团队（含它们继承来的）；传 [] = 不继承' },
        lead: { type: 'boolean', description: '是否再开一个「负责人」会话做拆解与派活（智能指派）。开了以后成员任务可以留空，等负责人派' },
        leadPreset: { type: 'string', description: '负责人的预设（浅语 / 渊声），默认渊声' },
        leadRole: { type: 'string', description: '负责人名称/职位名，默认「负责人」；可自定义如 队长 / 主编，会用在成员卡与负责人会话标题' },
        leadModel: {
          type: 'object',
          description: '负责人的模型 {provider, model}；不给就用默认模型',
          properties: {
            provider: { type: 'string', description: 'provider id，例如 buddy / workbuddy' },
            model: { type: 'string', description: 'model id，例如 hy4flash-free' },
          },
        },
        members: {
          type: 'array',
          description: '成员列表，最多 6 个',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              role: { type: 'string', description: '角色名＝职务，2-4 字（检索 / 写作 / 审稿 / 校对）。不带模型名或个人名，它会成为成员的会话标题' },
              preset: { type: 'string', description: '预设：浅语 / 渊声，默认用插件配置' },
              brief: { type: 'string', description: '派给这个成员的第一句话（任务）；开了 lead 可以留空' },
              model: {
                type: 'object',
                description: '这个成员用哪个模型 {provider, model}；不给就用默认模型',
                properties: {
                  provider: { type: 'string', description: 'provider id，例如 buddy / workbuddy' },
                  model: { type: 'string', description: 'model id，例如 hy4flash-free' },
                },
              },
            },
            required: ['role'],
          },
        },
      },
      required: ['name', 'members'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const sc = controller();
        if (!sc || typeof sc.create !== 'function') return { ok: false, error: '宿主没有 sessionController，无法建会话' };
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        // ── 建队授权（两条硬规则）────────────────────────────────
        // 1) 队员不许建队：一个队里只该有负责人这一条分派链。
        // 2) 独立会话建队不再调用宿主 approval.request：审批关闭（policy=never）或没有 answerer 时它直接返回 rejected，
        //    用户已在对话里明确要求也建不成。改由对话把关：用户明确要求直接建，模型自己提议先问用户同意。
        const me = sid ? roleOf(readTeams(), sid) : null;
        if (me && me.isLead !== true) {
          return { ok: false, error: '队员不能建队。把需要并行的事报给负责人，由负责人用 team_assign 派活。' };
        }
        // 调用者默认就是负责人（面板里要看得见这号人，权限申请也归它审）；
        // 显式要另开负责人会话时（lead:true）才不占用调用者
        const input = Object.assign({ selfLead: args && args.lead !== true }, args || {}, { callerCwd: execCallerCwd(exec) });
        return await createTeam(sc, cfg, input, ctx, sid);
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: () => String((cfg && cfg.teamTools) || 'auto') !== 'never' });

  ctx.tools.register({
    name: 'team_list',
    description: '列出所有团队及其成员：角色、会话 id、状态（运行中/已暂停）、看板计数（boardSummary）、未完成任务的精简列表（openTasks，description 截到 160 字；全量用 team_board_list，全文用 team_board_get）、最近 3 条汇报摘要（每条截到 400 字）。只读。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '只看某个团队（团队 id）' },
        probe: { type: 'string', description: '排查用：传 models 会返回宿主模型目录（provider/id/名字）' },
      },
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        // 临时排查入口：probe:'models' 时把宿主目录里这些模型的 id/名字回给模型侧核对
        if (args && args.probe === 'models') {
          const cat = await readModelCatalog(ctx);
          if (!cat) return { ok: false, error: '宿主没有可用的模型目录（llm.listProviders / listModels）' };
          const flat = [];
          for (const g of (cat.groups || [])) {
            for (const m of (g.models || [])) flat.push({ provider: g.id, id: m.id, name: m.name || '' });
          }
          return { ok: true, count: flat.length, models: flat };
        }
        // 老记录里没有显示名 → 顺手按目录回填一次（档位按名字算才和列表一致）
        try {
          const cat = await readModelCatalog(ctx);
          if (cat) {
            const data0 = readTeams();
            let changed = 0;
            for (const t0 of data0.teams || []) {
              for (const m0 of t0.members || []) {
                if (!m0.model || !m0.model.provider || !m0.model.model || m0.model.name) continue;
                const id = String(m0.model.model);
                const tailOf = (s) => String(s || '').split('/').pop().replace(/^subscription:/, '').toLowerCase();
                let hit = null;
                for (const g of (cat.groups || [])) {
                  for (const x of (g.models || [])) {
                    if (String(x.id) === id && (!hit || g.id === m0.model.provider)) hit = { name: x.name, provider: g.id };
                  }
                  if (hit && hit.provider === m0.model.provider) break;
                }
                if (!hit) {
                  for (const g of (cat.groups || [])) {
                    for (const x of (g.models || [])) {
                      if (tailOf(x.id) === tailOf(id)) hit = { name: x.name, provider: g.id };
                    }
                  }
                }
                if (hit && hit.name) { m0.model.name = String(hit.name); changed += 1; }
              }
            }
            if (changed) writeTeams(data0);
          }
        } catch { /* 回填失败不影响读取 */ }
        // 顺带报一下宿主到底装没装这几个服务（判断能不能用官方能力，不用猜）
        const probe = {};
        for (const k of ['workflowEngine', 'worktrees', 'agentTeams', 'subagents', 'approval', 'userQuestions', 'commands']) {
          let has = false;
          try { has = !!(ctx && typeof ctx.get === 'function' && ctx.get(k)); } catch { has = false; }
          probe[k] = has;
        }
        const view = await teamView(args && args.teamId ? String(args.teamId) : '');
        // 模型侧只要精简视图（去 host 内部字段 file/modeFile/modeOn/rev、去 description/member.tasks 全文重复）；
        // 面板 HTTP 仍拿完整 teamView（ETag / rev / modeOn 都要用）。
        return Object.assign(teamViewForModel(view), { services: probe });
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_report',
    description:
      '团队成员专用：把这一步的结论写成摘要交回团队（负责人用 team_list 就能看到）。' +
      '只写结论与证据，不要贴全文；每次收尾都该调一次。成员名下进行中的任务会自动转「待审议」并通知负责人来验收。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: { type: 'string', description: '摘要：做了什么、结论是什么、关键证据（路径/命令输出）' },
      },
      required: ['text'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        const r = teamReport(args || {}, sid);
        if (r && r.ok && Array.isArray(r.submitted) && r.submitted.length) {
          try { await notifyLeadForReview(controller(), r.teamId, { actorSid: sid, taskIds: r.submitted }); } catch (e) { /* 通知失败不影响汇报落盘 */ }
        }
        return r;
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_resume',
    description: '让被暂停的成员重新开工（清掉暂停标记）。派活前若成员处于暂停态，必须先恢复或直接带 resume:true 派活。' +
      '成员会被自动暂停：team_board_update 成功后 reapDoneMembers 发现它名下任务全 done 就会停它的会话并置 paused；所以 approve 完要再派活时通常先调这里。',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        memberId: { type: 'string', description: '成员 id' },
      },
      required: ['memberId'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        const data = readTeams();
        const { team, member } = findMember(data, String(args && args.teamId || '').trim(), String(args && args.memberId || '').trim());
        if (!team) return { ok: false, error: '找不到团队' };
        if (!member) return { ok: false, error: '找不到成员' };
        const was = member.pausedAt || null;
        member.pausedAt = null;
        member.stoppedAt = null;
        member.updatedAt = Date.now();
        writeTeams(data);
        return { ok: true, teamId: team.id, memberId: member.id, role: member.role, wasPausedAt: was };
      } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) }; }
    },
  }, { when: teamWhen(cfg) });

  // 成员之间要能看到彼此的进展与结论，否则「持续合作」只有派活那一条单行道。
  ctx.tools.register({
    name: 'team_context',
    description: '读团队当前上下文：我是谁、队友在干什么、他们最近交回的结论、任务板上还没做完的活。任何团队成员都能调，只读。',
    parameters: { type: 'object', additionalProperties: false, properties: { teamId: { type: 'string', description: '团队 id；省略就用你所在的队' } } },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        const data = readTeams();
        const explicit = String((args && args.teamId) || '').trim();
        const mine = roleOf(data, sid);
        const team = (explicit && (data.teams || []).find(function (t) { return t.id === explicit; })) || (mine ? mine.team : null);
        if (!team) return { ok: false, error: '你不在任何团队里，也没给 teamId' };
        const self = mine && mine.team.id === team.id ? mine.member : null;
        const built = buildTeamContext(team, self);
        const block = built.block;
        const notes = [];
        if (self) {
          const mineOpen = boardOf(team).filter(function (t) { return t.owner === self.id && t.status !== 'done'; });
          notes.push(mineOpen.length ? ('我名下还有 ' + mineOpen.length + ' 条没交：' + mineOpen.map(function (t) { return t.id + '：' + String(t.subject || '').slice(0, 40); }).join(' | ')) : '我名下没有未完成的活');
          const lastReport = Array.isArray(self.reports) && self.reports.length ? self.reports[self.reports.length - 1] : null;
          const at = Number(lastReport && lastReport.at) || 0;
          // 只有真时间戳才显示（老存档或测试数据里可能是 1、2 这种小数字）
          if (at > 1e12) notes.push('我上次汇报于 ' + new Date(at).toISOString().replace('T', ' ').slice(0, 16));
        }
        return { ok: true, teamId: team.id, name: team.name, role: self ? self.role : '(不在这个队)', context: block, notes: notes.join('\n') };
      } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) }; }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_send',
    description: '给团队里的某个成员追加一句指令（不新开会话，排在那轮之后）。用 team_list 拿成员 id。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        memberId: { type: 'string', description: '成员 id' },
        text: { type: 'string', description: '要追加的指令' },
        mode: { type: 'string', description: 'queue（默认，排在当前回合之后）| steer（立刻打断当前回合，转去听这句）' },
      },
      required: ['memberId', 'text'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        const sc = controller();
        if (!sc || typeof sc.prompt !== 'function') return { ok: false, error: '宿主没有 sessionController.prompt' };
        return await sendToMember(sc, args || {});
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_assign',
    description:
      '负责人专用：把一条任务派给团队里的某个成员（写进任务板并投递到它的会话）。' +
      '不带 taskId 是新建一条看板任务（doing）并派活；带 taskId = 把成员派到看板上已有的那条（只改负责人并拉回进行中：pending/rejected/done/review 一律转 doing，不新建，避免两条 doing 互报 ⚠ 同改文件）。' +
      '用 team_list 拿 teamId / memberId；不能给负责人自己派。' +
      '若成员处于自动暂停态（例如 team_board_update approve 后其名下任务全 done 被回收），直接派会失败：先 team_resume，或带 resume:true 一并恢复。' +
      '返回里 dispatched 是投给该成员的消息条数、boardTotal 是它名下的看板任务数，两者不是一回事。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id' },
        memberId: { type: 'string', description: '成员 id' },
        task: { type: 'string', description: '要派的任务（一句具体、可交付的话）；带 taskId 时可省，默认沿用看板任务的正文/标题' },
        taskId: { type: 'string', description: '可选：把活派到看板上已有的这条任务（只换负责人并拉回进行中，不新建）' },
        resume: { type: 'boolean', description: '可选：成员被暂停时传 true 一并恢复；不传且已暂停会被拒' },
        writeScopes: { type: 'array', items: { type: 'string' },
          description: '这次预计要改的文件或目录（可选；写进任务板，和别人的写作用域撞了会在面板报警）' },
      },
      required: ['memberId'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const sc = controller();
        if (!sc || typeof sc.prompt !== 'function') return { ok: false, error: '宿主没有 sessionController.prompt' };
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        const r = await teamAssign(sc, args || {}, sid);
        // 失败时也要能看出是哪个队：以前连 teamId 都不带
        if (r && r.ok === false && !r.teamId && args && args.teamId) return Object.assign({ teamId: String(args.teamId) }, r);
        return r;
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  // 一任务一环境：负责人临时需要独立 checkout 时用；团队开关关着就先问用户，不擅自开。
  ctx.tools.register({
    name: 'team_worktree',
    description:
      '给团队里的一个成员开一份独立 git worktree（一任务一环境）：新分支钉在当前 HEAD，目录在仓库旁的 <repo>-wt/，' +
      '这个成员只在那份 checkout 里改，不跟别人抢同一个工作区。团队开关关着时它会拒绝，并给出该问用户的话。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        memberId: { type: 'string', description: '成员 id（用 team_list 拿）' },
        force: { type: 'boolean', description: '团队开关关着时也强行开——只有用户明确同意后才传 true' },
        setup: { type: 'boolean', description: '跑不跑仓库里的初始化命令（本机执行；默认按插件配置 worktreeSetup）' },
      },
      required: ['memberId'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        const data = readTeams();
        const { team, member } = findMember(data, String(args.teamId || '').trim(), String(args.memberId || '').trim());
        if (!team) return { ok: false, error: '找不到团队，用 team_list 看 teamId' };
        if (!member) return { ok: false, error: '找不到成员，用 team_list 看 memberId' };
        if (member.worktree && member.worktree.path) {
          if (fs.existsSync(member.worktree.path)) {
            return { ok: true, already: true, memberId: member.id, path: member.worktree.path, branch: member.worktree.branch,
              note: '这个成员已经有独立环境了；派活时写清只改那个目录里的文件。' };
          }
          // 目录被删了：按记录的分支重新 check out（分支还在就用它，不新建）
          const back = createTaskWorktree({ repoCwd: member.worktree.repo || member.cwd || cfg.defaultCwd, teamId: team.id, memberId: member.id, role: member.role });
          if (!back.ok) return { ok: false, error: '原来的独立环境不在了，重建失败：' + back.error, path: member.worktree.path };
          member.worktree = { path: back.path, branch: back.branch, baseCommit: back.baseCommit, repo: back.repo || mainRepoOf(back.path) };
          writeTeams(data);
          return { ok: true, restored: true, memberId: member.id, path: back.path, branch: back.branch, reusedBranch: !!back.reused };
        }
        const on = !!(team.worktree && team.worktree.on);
        const leadMember = (team.members || []).find((m) => m.isLead === true) || null;
        const repoCwd = (member.worktree && member.worktree.repo) || member.cwd || (leadMember && leadMember.cwd) || cfg.defaultCwd || os.homedir();
        const root = repoRootOf(repoCwd);
        if (!on && args.force !== true) {
          return {
            ok: false, needsUserConsent: true,
            askUser: '「' + member.role + '」这个活要不要单开一份独立环境（git worktree）？' +
              (root
                ? '仓库在 ' + root + '，开完它只在那份 checkout 里改，不动你当前的工作区。'
                : '注意：' + repoCwd + ' 现在不是 git 仓库，开不了——得先 git init 或换到仓库目录。'),
            hint: '用户同意后带 force:true 再调一次；或去团队面板把「一任务一环境」打开，之后新建的成员各带一份。',
          };
        }
        const wt = createTaskWorktree({ repoCwd, teamId: team.id, memberId: member.id, role: member.role });
        if (!wt.ok) return { ok: false, error: wt.error, repo: wt.repo || null, path: wt.path || null };
        const setup = runWorktreeSetup(wt.repo, wt.path, { off: cfg.worktreeSetup === false || args.setup === false, download: downloadOpts(cfg) });
        member.worktree = { path: wt.path, branch: wt.branch, baseCommit: wt.baseCommit, repo: wt.repo, setup };
        member.updatedAt = Date.now();
        writeTeams(data);
        return { ok: true, teamId: team.id, memberId: member.id, path: wt.path, branch: wt.branch, baseCommit: wt.baseCommit,
          repo: wt.repo, setup,
          note: '已开好。派活时写明：只改 ' + wt.path + ' 里的文件。' };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  // 交付第一步：把独立环境里的改动提交成一次干净提交，报 diffstat（不动源仓库）。
  ctx.tools.register({
    name: 'team_collect',
    description:
      '把某个成员在独立环境（worktree）里的改动提交成一次干净提交，并报出改了哪些文件、多少行。' +
      '只动它那份 checkout，不碰源仓库。收完用 team_merge 合并回来。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        memberId: { type: 'string', description: '成员 id（用 team_list 拿）' },
      },
      required: ['memberId'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        const data = readTeams();
        const { team, member } = findMember(data, String(args.teamId || '').trim(), String(args.memberId || '').trim());
        if (!team) return { ok: false, error: '找不到团队，用 team_list 看 teamId' };
        if (!member) return { ok: false, error: '找不到成员，用 team_list 看 memberId' };
        const got = collectWorktree(member, team.name + ' / ' + member.role);
        if (!got.ok) return got;
        member.delivery = Object.assign({}, member.delivery || {}, {
          at: Date.now(), head: got.head, commits: got.commits, files: got.files.slice(0, 40),
          stat: got.stat, committed: got.committed, branch: got.branch, repo: got.repo,
        });


        member.updatedAt = Date.now();
        writeTeams(data);
        return { ok: true, teamId: team.id, memberId: member.id, role: member.role,
          committed: got.committed, commits: got.commits, files: got.files, stat: got.stat,
          head: got.head, branch: got.branch, repo: got.repo,
          note: got.commits ? '可以 team_merge 合回源仓库；先自己看一眼 diffstat 再合' : '这个成员还没有改动' };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_say',
    description:
      '往团队群里说一句话：说人话、像同事聊天，短句直奔重点（不要报告体/编号清单）。@某角色 = 只有它答；@all/@所有人 = 全体在线成员都收到；不 @ 任何人 = 只记到群聊（当公告栏）。' +
      '用户没点名时负责人会先收到，先用 team_say 回用户一句再做事、做完再简短说结果。成员只在空闲（做完手头任务）时会看到群聊，可以顺手接一句。群聊历史持久化（重启不丢），空闲时可用 team_chat 工具或面板查看；执行任务途中不用查群聊。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；省略就用你所在的队' },
        text: { type: 'string', description: '要说的话（可含 @角色 / @all）' },
        mode: { type: 'string', enum: ['queue', 'steer'], description: 'queue=排在其当前回合后（默认）；steer=立刻打断' },
      },
      required: ['text'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const controllerSvc = controller();
        if (!controllerSvc || typeof controllerSvc.prompt !== 'function') return { ok: false, error: '宿主没有 sessionController.prompt' };
        const data = readTeams();
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id).replace(/^session-/, '') : '';
        let teamId = String((args && args.teamId) || '').trim();
        if (!teamId && sid) {
          const mine = roleOf(data, sid);
          if (mine) teamId = mine.team.id;
        }
        const from = (() => {
          for (const t of data.teams || []) {
            for (const m of t.members || []) if (sidOf(m) === sid) return m.id;
          }
          return 'user';
        })();
        const out = await teamSay(controllerSvc, { teamId, from, text: args.text, mode: args.mode });
        return out;
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_chat',
    description: '看团队群聊的最近消息（持久化历史，含谁说的、@了谁）。只读。只在空闲时（做完手头任务、等下一步安排）查看；执行任务途中不要反复查。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；省略就用你所在的队' },
        limit: { type: 'number', description: '最近几条，默认 50，最多 200' },
      },
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const data = readTeams();
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id).replace(/^session-/, '') : '';
        let teamId = String((args && args.teamId) || '').trim();
        if (!teamId && sid) {
          const mine = roleOf(data, sid);
          if (mine) teamId = mine.team.id;
        }
        if (!teamId) return { ok: false, error: '给 teamId，或从团队成员会话里调' };
        const limit = Math.max(1, Math.min(200, Number(args.limit) || 50));
        const messages = readTeamChat(teamId, limit);
        return { ok: true, teamId, count: messages.length, messages, chatFile: teamChatFile(teamId) };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  // 交付第二步：合回源仓库。源仓库不干净就拒；冲突就 abort 回滚并列出冲突文件。
  ctx.tools.register({
    name: 'team_merge',
    description:
      '把某个成员独立环境里的改动合并回源仓库的当前分支（先自动收一遍它的未提交改动）。' +
      '源仓库有未提交改动会被拒；有冲突会整次回滚并列出冲突文件。只想导出补丁就传 mode:"patch"。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        memberId: { type: 'string', description: '成员 id（用 team_list 拿）' },
        mode: { type: 'string', description: 'merge（默认，直接合）| patch（只导出 .patch 文件，不碰源仓库）' },
        allowDirty: { type: 'boolean', description: '源仓库有未提交改动也照合——只在确认过之后传 true' },
        onConflict: {
          type: 'string',
          description: '冲突怎么办：abort（默认，回滚后交人）| delegate（回滚后把解冲突派给这个成员）| keep（不回滚，冲突留在源仓库等人解）',
        },
      },
      required: ['memberId'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const data = readTeams();
        const { team, member } = findMember(data, String(args.teamId || '').trim(), String(args.memberId || '').trim());
        if (!team) return { ok: false, error: '找不到团队，用 team_list 看 teamId' };
        if (!member) return { ok: false, error: '找不到成员，用 team_list 看 memberId' };
        const callerSid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        const gate = driveAllowed(team, callerSid);
        if (!gate.ok) return gate;
        return await deliverMerge({
          teamId: team.id, memberId: member.id, mode: args.mode,
          onConflict: args.onConflict, fallbackConflict: cfg.mergeConflict,
          allowDirty: args.allowDirty === true,
        }, controller());
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  // 控制：让成员（或全体）停下手上的活。只 cancel 当前回合，不删会话、不动历史。
  ctx.tools.register({
    name: 'team_stop',
    description:
      '让团队里某个成员（或全体）立刻停下手上的活：中断它当前的回合。会话和历史都留着，之后照常派活就能继续。' +
      '只有负责人或发起建组的会话能调。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        memberId: { type: 'string', description: '只停这一个（用 team_list 看 memberId）' },
        all: { type: 'boolean', description: '停全体成员（负责人除外；要停负责人请用 memberId 明确点名）' },
      },
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const sc = controller();
        if (!sc || typeof sc.cancel !== 'function') return { ok: false, error: '宿主没有 sessionController.cancel' };
        const data = readTeams();
        const teamId = String(args.teamId || '').trim();
        const team = (data.teams || []).find((t) => t.id === teamId) || (teamId ? null : (data.teams || [])[data.teams.length - 1]) || null;
        if (!team) return { ok: false, error: '找不到团队，用 team_list 看 teamId' };
        const callerSid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        const gate = driveAllowed(team, callerSid);
        if (!gate.ok) return gate;
        if (!args.all && !args.memberId) return { ok: false, error: '要么给 memberId，要么传 all:true' };
        // 停止逻辑统一走 stopMembers：它会剔除调用方自己（负责人），否则 cancel 自己就是
        // 掐断正在执行这次调用的回合 → 界面「已停止 / tool call aborted」。
        const out = await stopMembers(sc, team, { memberId: args.memberId, all: args.all === true, callerSid });
        if (out.list.length && out.results.some((r) => r.ok)) writeTeams(data);
        return {
          ok: out.ok, teamId: team.id, stopped: out.results.filter((r) => r.ok).length,
          total: out.results.length, results: out.results,
          skippedSelf: out.skippedSelf, skippedLead: out.skippedLead,
          error: out.error,
        };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_set_model',
    description:
      '换团队里某个成员用的模型（会话本地生效，不新开会话）。负责人可以给自己团队的成员换；' +
      'provider / model 的可用值见当前模型菜单，或先调 team_list 看已有配置。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        memberId: { type: 'string', description: '成员 id' },
        provider: { type: 'string', description: 'provider id（当前宿主里配置的供应商 id，例如 deepseek / openai / anthropic 等）' },
        model: { type: 'string', description: 'model id，例如 hy4flash-free' },
      },
      required: ['memberId', 'provider', 'model'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      try {
        const sc = controller();
        if (!sc || typeof sc.selectModel !== 'function') return { ok: false, error: '宿主没有 sessionController.selectModel' };
        return await teamSetModel(sc, args || {}, cfg);
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  // ---- 任务板（conductor 同级语义：依赖 + 写作用域 + CAS + 待审议）----
  ctx.tools.register({
    name: 'team_board_add',
    description:
      '在团队任务板上新建一条任务：写清标题与完成标准（description），可指定负责人 memberId、前置依赖 blockedBy、' +
      '以及这次预计要改的文件 writeScopes（用来提醒别人别同时改同一批文件）。新建时状态是待办（指定了人就是进行中）。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队、或从团队成员会话里调时可以省' },
        subject: { type: 'string', description: '一句话标题（必填）' },
        description: { type: 'string', description: '完成标准：做完要满足什么、要交什么证据' },
        memberId: { type: 'string', description: '派给哪个成员（成员 id）；不填就是无人认领的待办' },
        blockedBy: { type: 'array', items: { type: 'string' }, description: '前置任务的 taskId（这些任务完成后这条才能接）' },
        writeScopes: { type: 'array', items: { type: 'string' }, description: '预计改动的文件或目录路径（写作用域重叠会在面板里报警）' },
      },
      required: ['subject'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        return boardAdd(args || {}, sid);
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_board_list',
    description:
      '看团队任务板：每条任务的标题、状态（待办/进行中/待审议/完成/已打回）、负责人、未完成的前置依赖、' +
      '以及写作用域冲突提醒。可按状态或成员过滤。只读。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        status: { type: 'string', enum: ['pending', 'doing', 'review', 'done', 'rejected'], description: '只看某个状态' },
        memberId: { type: 'string', description: '只看某个成员的任务' },
      },
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const data = readTeams();
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        const explicit = String((args && args.teamId) || '').trim();
        const me = roleOf(data, sid);
        // 显式 teamId 优先：队长在自己的会话里也要能看别的队（否则永远只返回自己队）。
        // 但显式给了却不存在时必须报错——以前会静默回落成自己队，看的是另一个队的板还不自知。
        const team = explicit
          ? ((data.teams || []).find((t) => t.id === explicit) || null)
          : (me ? me.team : findTeam(data, ''));
        if (!team) return { ok: false, teamId: explicit || null, error: explicit ? ('找不到团队 ' + explicit) : '找不到团队（给 teamId，或从团队成员会话里调）' };
        const tasks = boardView(team).filter(function (t) {
          if (args && args.status && t.status !== args.status) return false;
          if (args && args.memberId && t.owner !== args.memberId) return false;
          return true;
        });
        // 模型侧瘦身：只回一份结构（去掉逐字重复的 lines），description 截到 160 字并带长度/是否截断标记；
        // 看全文（完成标准）或完整批注用 team_board_get（按 taskId 单取一条，不截断）。
        return { ok: true, teamId: team.id, name: team.name, total: tasks.length, tasks: tasks.map(briefTaskForModel) };
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });

  // 单条任务全文：列表为了省 token 把 description 截到 160 字，要看完整完成标准时按 taskId 取（不截断、只读）。
  ctx.tools.register({
    name: 'team_board_get',
    description: '按 taskId 读一条看板任务的全文（含完整 description 完成标准、完整批注、依赖与写作用域）。team_board_list 里的 description 只截到 160 字，要完整要求时用这个。只读。',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        taskId: { type: 'string', description: '任务 id（必填）' },
      },
      required: ['taskId'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const data = readTeams();
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        const explicit = String((args && args.teamId) || '').trim();
        const me = roleOf(data, sid);
        // 显式给了 teamId 却不存在 → 报错；省略才回落到自己队（和 team_board_list 同一规则）
        const team = explicit
          ? ((data.teams || []).find(function (t) { return t.id === explicit; }) || null)
          : (me ? me.team : findTeam(data, ''));
        if (!team) return { ok: false, teamId: explicit || null, error: explicit ? ('找不到团队 ' + explicit) : '找不到团队（给 teamId，或从团队成员会话里调）' };
        const taskId = String((args && args.taskId) || '').trim();
        const task = boardOf(team).find(function (t) { return t.id === taskId; });
        if (!task) return { ok: false, teamId: team.id, error: '找不到任务 ' + (taskId || '（taskId 必填）') + '（团队 ' + team.id + '）' };
        return { ok: true, teamId: team.id, name: team.name, task: taskView(team, task) };
      } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) }; }
    },
  }, { when: teamWhen(cfg) });
  ctx.tools.register({
    name: 'team_board_update',
    description:
      '改任务板上的任务状态。action：claim（接活）/ submit（交活待审议）/ approve（负责人通过）/ reject（负责人打回）/ ' +
      'reopen（重开）/ assign（换人；只改负责人不投递消息，要投递用 team_assign(taskId)）/ edit（改标题、完成标准、依赖、写作用域）/ delete（删除）。' +
      'expectedRevision 用来防并发：和你看到的 rev 不一致就直接拒，先 team_board_list 重读。' +
      '注意：任何成功的更新后会自动回收（reapDoneMembers）——若某成员名下任务全部 done 且未暂停，会停下它的会话并置 paused（返回的 reaped 列出被停成员）；' +
      '之后对它调 team_assign 会被拦，要先 team_resume 或 team_assign(…, resume:true)。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；只有一个团队时可以省' },
        taskId: { type: 'string', description: '任务 id（必填）' },
        action: { type: 'string', enum: ['claim', 'submit', 'approve', 'reject', 'reopen', 'assign', 'edit', 'delete'], description: '要做的转场' },
        expectedRevision: { type: 'number', description: '你看到的 rev（CAS）；给了但已经变了就拒' },
        memberId: { type: 'string', description: 'assign 时换给谁；claim 时可省（默认自己）' },
        note: { type: 'string', description: '提交说明 / 审议批注' },
        subject: { type: 'string', description: 'edit：新标题' },
        description: { type: 'string', description: 'edit：新的完成标准' },
        blockedBy: { type: 'array', items: { type: 'string' }, description: 'edit：新的依赖列表' },
        writeScopes: { type: 'array', items: { type: 'string' }, description: 'edit：新的写作用域' },
      },
      required: ['taskId', 'action'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const sid = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
        const r = boardUpdate(args || {}, sid);
        if (r && r.ok && String((args && args.action) || '') === 'submit' && r.task && r.task.status === 'review') {
          try { await notifyLeadForReview(controller(), r.teamId, { actorSid: sid, taskIds: [String((args && args.taskId) || '')].filter(Boolean) }); } catch (e) { /* 通知失败不影响状态写入 */ }
        }
        // 交活/审议完就收工：成员名下没有未完成的活 → 停下它的会话。
        // 原来只有面板那条路会调 reapDoneMembers，模型走 tools 时漏了。
        let reaped = [];
        if (r && r.ok && r.teamId) {
          try { const rr = await reapDoneMembers(controller(), r.teamId); reaped = (rr && rr.stopped) || []; }
          catch (e) { try { console.warn('[agiep-2048] reap failed:', String((e && e.message) || e)); } catch {} }
        }
        // 逐字段挑，别把 undefined 混进返回值：PTC 桥要求 lossless JSON，一个 undefined 就整条报 invalid output
        // teamId 不再抹成 null：失败时也要能看出在哪个队里找的（一直回落到调用方给的 teamId）
        const teamIdOut = (r && r.teamId) || (args && args.teamId ? String(args.teamId) : null);
        const out = { ok: !!(r && r.ok), teamId: teamIdOut, task: (r && r.task) || null };
        if (r && r.error) out.error = String(r.error);
        if (r && r.conflict) out.conflict = true;
        if (r && r.deleted) out.deleted = String(r.deleted);
        if (r && Array.isArray(r.warnings) && r.warnings.length) out.warnings = r.warnings;
        if (reaped.length) out.reaped = reaped;
        return out;
      } catch (e) {
        return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 400) };
      }
    },
  }, { when: teamWhen(cfg) });


  ctx.tools.register({
    name: 'team_harness_status',
    description:
      '查看本团队的「团队作战手册」（Harness² 风格自进化）：当前版本、四个组件（system 角色与流程 / guardrails 常驻护栏 / toolGuidance 工具指引 / memory 已验证的项目与领域事实）、最近验证过的经验（id、领域、cue→lesson、置信度、证据）、历史版本、最近一次自进化运行。' +
      '团队成员都能看；改手册用 team_harness_edit（负责人），跑探针验证用 team_harness_refine（负责人）。',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: { teamId: { type: 'string', description: '团队 id；单团队可省，多团队必填' } },
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const picked = harnessPickTeam(harnessSid(exec), args && args.teamId);
        if (picked.error) return { ok: false, error: picked.error };
        const team = picked.team;
        const rec = readHarnessTeam(cfg.dataDir, team.id);
        const cur = rec && rec.current ? rec.current : { version: 1, note: '初始（空手册）', components: cleanComponents(null) };
        const comps = cleanComponents(cur.components);
        const lessons = activeHarnessLessons(rec, 20);
        const history = ((rec && rec.history) || []).slice(-12).map((h) => ({ version: h.version, at: h.at, note: h.note || '' }));
        const runs = (rec && rec.runs) || [];
        const last = runs.length ? runs[runs.length - 1] : null;
        const out = {
          ok: true, teamId: team.id, teamName: team.name, version: Number(cur.version) || 1, note: cur.note || '',
          components: comps, chars: componentChars(comps), maxChars: MAX_TOTAL_CHARS, maxComponentChars: MAX_COMPONENT_CHARS,
          lessons: lessons.map((l) => ({ id: l.id, domain: l.domain, cue: l.cue, lesson: l.lesson, confidence: l.confidence, version: l.version, at: l.at, evidence: l.evidence || {} })),
          history,
        };
        if (last) out.lastRun = { runId: last.runId, at: last.at, domain: last.domain, winner: last.winner, adopted: last.adopted === true, why: last.why || '' };
        return out;
      } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 300) }; }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_harness_edit',
    description:
      '负责人手动整理团队作战手册（不走探针）：action="set" 修改某个组件全文（先保留旧版本快照，再生成新版本；text 传空串=清空该组件）；action="rollback" 回滚到历史版本 version；action="forget" 把一条经验 lessonId 标为撤回（不再注入成员提示，但不物理删存档）。' +
      '改动立刻对团队成员的后续回合生效；宁可短而可执行，不要把隐私、密钥、临时进度写进手册。',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；单团队可省，多团队必填' },
        action: { type: 'string', enum: ['set', 'rollback', 'forget'], description: 'set=改组件；rollback=回滚版本；forget=撤回一条经验' },
        component: { type: 'string', enum: ['system', 'guardrails', 'toolGuidance', 'memory'], description: 'set 必填：改哪个组件' },
        text: { type: 'string', description: 'set 必填：该组件的新全文（空串=清空）' },
        version: { type: 'number', description: 'rollback 必填：目标历史版本号（来自 team_harness_status.history）' },
        lessonId: { type: 'string', description: 'forget 必填：经验 id（来自 team_harness_status.lessons[].id）' },
        note: { type: 'string', description: '可选：版本备注 / 撤回原因' },
      },
      required: ['action'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        const a = args && typeof args === 'object' ? args : {};
        const picked = harnessPickTeam(harnessSid(exec), a.teamId);
        if (picked.error) return { ok: false, error: picked.error };
        const team = picked.team;
        if (!picked.me || picked.me.isLead !== true) return { ok: false, error: '只有团队负责人能改团队作战手册；成员可以把建议写进 team_report 或经验库，让负责人来改。' };
        if (a.action === 'set') {
          if (HARNESS_COMPONENTS.indexOf(String(a.component || '')) < 0) return { ok: false, error: 'set 需要 component：' + HARNESS_COMPONENTS.join(' / ') };
          if (a.text === undefined || a.text === null) return { ok: false, error: 'set 需要 text（可为空串=清空该组件）' };
          const r = setHarnessComponent(cfg.dataDir, team.id, String(a.component), String(a.text), a.note);
          return r.ok ? { ok: true, teamId: team.id, version: r.version, component: String(a.component), chars: componentChars(r.components), note: r.note } : r;
        }
        if (a.action === 'rollback') {
          const r = rollbackHarnessVersion(cfg.dataDir, team.id, a.version, a.note);
          return r.ok ? { ok: true, teamId: team.id, version: r.version, rolledBackTo: r.rolledBackTo, note: r.note } : r;
        }
        if (a.action === 'forget') {
          const r = retractHarnessLesson(cfg.dataDir, team.id, a.lessonId, a.note);
          return r.ok ? Object.assign({ teamId: team.id }, r) : r;
        }
        return { ok: false, error: '不认识的 action（只支持 set / rollback / forget）' };
      } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 300) }; }
    },
  }, { when: teamWhen(cfg) });

  ctx.tools.register({
    name: 'team_harness_refine',
    description:
      '用 Harness² 式自进化验证团队手册的改进（只有负责人能跑；会真实消耗多次模型调用和几分钟）。流程：基线探针（当前手册在隔离工作区副本里真跑一次代表任务）→ 提案会话产出 INV（流程/验证/汇报纪律，只能改 system/guardrails/toolGuidance）与 DOM（领域事实/检查项，只能加到 memory）两个候选 → 每个候选在同一任务的独立副本里真跑 → 只有严格优于基线才采用成新版本（两个都赢会再跑合并候选）→ 写入团队经验库，自动注入团队成员的后续回合。' +
      '给 check 时以它为准（命令在探针副本里跑，退出码 0=通过；最多 120 秒）；没给 check 就看是否交付、工具错误数、步数。不改工作区原件；探针副本跳过 .git / node_modules 等并限制 60MB / 5000 文件；探针会话日志收进回收站。没有赢家就保持原版本。',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        teamId: { type: 'string', description: '团队 id；单团队可省，多团队必填' },
        task: { type: 'string', description: '代表任务：写清要读什么、做什么、交付什么（会在隔离副本里被真跑多次）' },
        domain: { type: 'string', description: '经验库域，如 coding / writing / data-analysis；默认 general' },
        check: { type: 'string', description: '可选：客观验收命令（在探针副本里跑，退出码 0=通过），如 node tools/check.mjs' },
        cwd: { type: 'string', description: '可选：要复制的工作区目录；默认插件配置的 defaultCwd' },
        timeoutSec: { type: 'number', description: '可选：每次探针（含提案会话）的超时秒数，默认 240，范围 30-600' },
        preset: { type: 'string', description: '可选：探针会话用的预设（默认配置的 defaultPreset，通常 yuansheng）' },
      },
      required: ['task'],
    },
    output: OUT({ type: 'object' }),
    async execute(args, exec) {
      try {
        return await harnessRefineRun(controller(), cfg, harnessSid(exec), args && typeof args === 'object' ? args : {}, exec && exec.signal, ctx);
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e).slice(0, 300) };
      }
    },
  }, { when: teamWhen(cfg) });
}

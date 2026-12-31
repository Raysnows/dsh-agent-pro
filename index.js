// index.js — dsh-agent-pro 插件：经验库读写 + 方法论检查
// 设计：所有项目特定内容（服务商、集合名、凭据路径）都走配置，不硬编码。
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check as dialecticCheck, verify as dialecticVerify } from './dialectic.js';
import { inspect as jargonInspect } from './jargon.js';
import { memberTeamOf, leadProtocolFor, leadProtocolStaticFor, leadProtocolStateFor, memoryScopeFor, teamHarnessFor, teamChatFor, teamCreateFor, notifyStaleReviews } from './router.js';
import { readTeamChat, teamSay, setTeamSayMode, resumeMember, refreshModelTags, modelTagView, modelTagsView, readModelTags, setModelTags, leadGuardTeam, allowlistFile, allowlistInfo, boardAdd, boardLines, boardUpdate, boardView, collectWorktree, createTeam, deliverMerge, deleteTeam, listSessions, stopMember, stopMembers, readAllowlistFile, readTeams, registerRouterTools, sendToMember, setTeamApproval, setTeamConflict, setTeamLeadGuard, setTeamMode, setTeamWorktree, leadTeamOf, reapDoneMembers, recycleProbeSessions, tagsFor, teamLogView, tierOfBest, teamSetModel, teamView, writeAllowlistFile, writeTeams } from './router.js';
import z from '@deepseek-ai/schemastery';
import { lexicalScore, localEntries, localRefresh, localSearch, localUpsert, localPrune, localEdit, localDelete, readScopeMap, setScope, dropScope, resolveDataDir, expandHome } from './store.js';
import { filterByScope, normScope, projectScopeOf, scopesFor, scopeFromArg, scopeLabel } from './scope.js';
import { MODEL as BUILTIN_MODEL, HF_BASES, embed as embedBuiltin, status as builtinStatus, dirOf as builtinDirOf, pullModelStream, downloadModelFileFromMirrors, installOnnxRuntime } from './localembed.js';
import { applyFloor, bm25Index, bm25Rank, cosine, decayFactor, edgeOrder, mmrSelect, packBlock, textSimilarity, normQuery, rankCandidates, RecallCache, shouldRerank, mergeRecent } from './recall.js';
import { fetchBounded, TIMEOUTS } from './http.js';
import { installStallWatch } from './stallwatch.js';
import { readModelCatalog } from './modelcatalog.js';

export const name = 'dsh-agent-pro';
/** 插件目录（assets/ 在这里下面）。 */
const here = path.dirname(fileURLToPath(import.meta.url));
export const inject = ['tools', 'systemPrompt'];

/**
 * 跨会话编队面板的数据出口。只读：读 ~/.dsh/sessions 下的会话目录，不写任何文件。
 * 客户端面板 fetch('/api/agiep-2048/sessions') 拿数据。
 */
function sendJson(res, status, obj, etag) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (etag) { headers.etag = etag; headers['cache-control'] = 'no-cache'; }
  res.writeHead(status, headers);
  res.end(JSON.stringify(obj));
}

/** 从端点 URL 取 origin：http://127.0.0.1:11434/api/embed -> http://127.0.0.1:11434 */
function originOf(u) { try { return new URL(String(u)).origin; } catch { return String(u).replace(/\/[^/]*$/, ''); } }

async function handleTeamView(ctx, req, res) {
  try {
    const url = new URL(req.url || '/', 'http://local');
    // 宿主自带 token 估价器：面板的"上下文还剩多少"用它算，比自造字符数/3 准
    const meter = ctx && typeof ctx.get === 'function' ? ctx.get('tokenMeter') : null;
    const estimate = meter && typeof meter.estimateMessage === 'function'
      ? (m) => meter.estimateMessage(m)
      : null;
    const view = await teamView(url.searchParams.get('teamId') || '', { estimate });
    // 内容没变就 304：面板 5 秒一拍，绝大多数拍子零拷贝返回，
    // 后端不再为「没变化的轮询」付重建视图 + 全量 JSON 的成本（对照宿主 projection 的 revision 检查）。
    const etag = view && view.rev ? view.rev : null;
    const inm = String((req && req.headers && req.headers['if-none-match']) || '');
    if (etag && inm && inm.indexOf(etag) >= 0) {
      res.writeHead(304, { 'cache-control': 'no-cache', etag });
      res.end();
      return;
    }
    sendJson(res, 200, view, etag);
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}

/** 宿主的 webServer 只发 GET/HEAD，没有 body —— legacy 路由统一从 ?payload=<urlencoded JSON> 读参数。 */
function payloadOf(req) {
  try {
    const url = new URL(req.url || '/', 'http://local');
    const raw = url.searchParams.get('payload') || '{}';
    return JSON.parse(raw);
  } catch { return {}; }
}

/** 插件版本（读自己的 package.json）。 */
function pluginVersion() {
  try {
    return JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version || '';
  } catch { return ''; }
}

/** 前端包指纹：宿主加载的是插件目录里的 client.js。给设置页/排查一个接口证据——「新前端是否随插件一起生效」。
 *  只报指纹与两个结构标记（团队默认页在不在、自动兜底区删没删），不掺内容。缓存 30 秒。 */
let CLIENT_INFO = { mtimeMs: 0, size: 0, val: null };
function clientInfo() {
  try {
    const stat = fs.statSync(new URL('./client.js', import.meta.url));
    if (CLIENT_INFO.val && CLIENT_INFO.mtimeMs === stat.mtimeMs && CLIENT_INFO.size === stat.size) return CLIENT_INFO.val;
    const src = fs.readFileSync(new URL('./client.js', import.meta.url), 'utf8');
    const val = {
      sha1: createHash('sha1').update(src).digest('hex').slice(0, 8),
      bytes: Buffer.byteLength(src),
      hasTeamDefaultsCard: src.indexOf('function TeamDefaultsCard') >= 0,
      settingsHasNoTeamTab: src.indexOf("['team', '团队默认']") < 0,
      autoSectionRemoved: src.indexOf('其他可改字段') < 0,
    };
    CLIENT_INFO = { mtimeMs: stat.mtimeMs, size: stat.size, val };
    return val;
  } catch (e) { return { error: String((e && e.message) || e).slice(0, 160) }; }
}

/** 代码指纹：router.js 内容 sha1 前 6 位，用来确认宿主加载的是哪一版。 */
let BUILD_REV = '';
function buildRev() {
  if (BUILD_REV) return BUILD_REV;
  try {
    const h = createHash('sha1').update(fs.readFileSync(new URL('./router.js', import.meta.url))).digest('hex');
    BUILD_REV = h.slice(0, 6);
  } catch { /* 读不到指纹就留空，下次再试 */ }
  return BUILD_REV;
}

/** 用户全部可选模式（agent preset）：直接问宿主注册表，不写死。 */
async function handlePresets(ctx, req, res) {
  try {
    const reg = ctx.get('agentPresets');
    if (!reg || typeof reg.list !== 'function') { sendJson(res, 200, { ok: true, presets: [] }); return; }
    const list = await reg.list();
    const presets = (list || []).map((p) => ({
      id: String(p.id || p.key || p.name || ''),
      name: String(p.title || p.label || p.name || p.id || ''),
      description: p.description ? String(p.description) : '',
    })).filter((p) => p.id);
    sendJson(res, 200, { ok: true, presets });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}

/** 模型菜单：直接问宿主要目录（provider 分组 + 每个 provider 的模型）。 */
async function handleModels(ctx, cfg, req, res) {
  try {
    // DSH 0.3.0-rc.4 起 sessionController.modelCatalog 已移除；readModelCatalog 会先试旧接口，再用 ctx.llm 现算。
    const catalog = await readModelCatalog(ctx);
    if (!catalog) { sendJson(res, 503, { ok: false, error: '宿主没有可用的模型目录（llm.listProviders / listModels）' }); return; }
    const allow = allowlistInfo(cfg);
    const ann = readModelTags().models || {};
    const groups = (catalog.groups || []).map((g) => ({
      id: g.id,
      name: g.name,
      models: (g.models || []).map((m) => {
        // 用户标签 / 备注 / 推断标签三者分开给（面板要能区分哪些是"我加的"）
        const tv = modelTagView(g.id, m.id, m.name, ann[g.id + '::' + m.id]);
        return {
          id: m.id,
          name: m.name,
          // 名单里显式给了档位就用名单的；否则按"显示名优先、id 兜底"算（和面板同一个函数，不再两边打架）
          // 优先级：你自己设的等级 > 白名单里的 > 按名字/id 自动判
          tier: tv.tierOverride || allow.tier(g.id + '/' + m.id) || tierOfBest(m.id, m.name),
          tierSource: tv.tierOverride ? 'manual' : (allow.tier(g.id + '/' + m.id) ? 'allowlist' : 'auto'),
          tags: tv.tags, userTags: tv.userTags, autoTags: tv.autoTags, note: tv.note, locked: tv.locked,
          // 依据一起带出去：面板 tooltip 要说清楚"这条标签凭什么"（没出处就是未核对）
          tagSource: tv.tagSource || null, autoAt: tv.autoAt || null,
          inAllowlist: allow.empty ? null : allow.has(g.id + '/' + m.id),
        };
      }),
    }));
    sendJson(res, 200, { ok: true, version: pluginVersion(), rev: buildRev(), default: catalog.default || null, groups, allowlist: allow.list });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}

/** 换某个成员的模型（面板里点，或负责人用它自己的工具）。 */
/** 负责人可换的模型名单：GET 读，POST { models: ["provider/model", ...] } 存。 */
async function handleAllowlist(ctx, cfg, req, res) {
  try {
    // 宿主只发 GET/HEAD：写名单走 ?payload={"models":[...]}（面板 act('allowlist') 就是这个）。
    const p = payloadOf(req);
    // 名单是整体覆盖写：只接受数组。以前传字符串会静默不动、还回 ok:true（面板显示已保存，实际没变）
    if (p && 'models' in p && !Array.isArray(p.models)) { sendJson(res, 400, { ok: false, error: 'models 必须是数组（整体覆盖名单；清空传 []）' }); return; }
    if (Array.isArray(p && p.models)) writeAllowlistFile(p.models);
    const allow = allowlistInfo(cfg);
    sendJson(res, 200, { ok: true, list: allow.list, source: allow.source, file: allowlistFile(), saved: readAllowlistFile() });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}

/** 代审流水文件（模块级：/act 路由和插件内部都要用）。 */
function approvalLogPathFor(cfg) {
  const dir = resolveDataDir(cfg && cfg.dataDir);
  return path.join(dir, 'approvals.jsonl');
}

/**
 * 写操作入口。宿主的 webServer 只给 GET/HEAD（其它方法 405，见 dsh-host-webserver），
 * 所以写请求统一走 GET + query：/api/agiep-2048/act?op=create&payload=<urlencoded JSON>。
 */
// 提示词段的预设判定是否真的拿到过会话预设（/prompttext 自检回它；供设置页如实显示）
let toneScopeSeen = false

/** 宿主已登记的工作区（只读，给建队表单的「选择工作区」用）：取 workspaceRegistry 的标题与主目录；拿不到就返回空数组（表单仍可留空跟随当前对话）。 */
function listHostWorkspaces(ctx) {
  const out = []
  try {
    const reg = ctx && typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : null
    if (!reg || typeof reg.list !== 'function') return out
    for (const w of reg.list() || []) {
      if (!w) continue
      let dir = ''
      try {
        if (reg.environments && typeof reg.environments.mainDirectory === 'function' && w.defaultEnvironmentId) {
          dir = String(reg.environments.mainDirectory(w.defaultEnvironmentId) || '')
        }
      } catch { dir = '' }
      if (!dir) {
        try {
          const env = reg.environments && typeof reg.environments.get === 'function' ? reg.environments.get(w.defaultEnvironmentId) : null
          const res = env && Array.isArray(env.resources) ? env.resources : []
          dir = String((res.find((r) => r && typeof r.path === 'string') || {}).path || '')
        } catch { dir = '' }
      }
      if (dir && !out.some((x) => x.path === dir)) out.push({ id: String(w.id || ''), title: String(w.title || ''), path: dir })
    }
  } catch { /* 宿主没有这个服务时返回空表 */ }
  return out
}

/** 单向联动入口：读独立扩展通过 ctx.provide('dshOndemandTools') 暴露的服务；主插件从不自己启动门控。 */
function toolgateExtension(ctx) {
  try { return ctx && typeof ctx.get === 'function' ? (ctx.get('dshOndemandTools') || null) : null; } catch { return null; }
}

async function handleAct(ctx, cfg, req, res, mem) {
  // mem = apply() 里的记忆相关助手（embed / 凭据读写）；不传就只报错不崩
  const M = mem || {};
  try {
    const url = new URL(req.url || '/', 'http://local');
    const op = String(url.searchParams.get('op') || '');
    const raw = url.searchParams.get('payload') || '{}';
    let payload = {};
    try { payload = JSON.parse(raw); } catch { sendJson(res, 400, { ok: false, error: 'payload 不是合法 JSON' }); return; }
    const sc = ctx.get('sessionController');

    if (op === 'workspaces') {
      sendJson(res, 200, { ok: true, workspaces: listHostWorkspaces(ctx) });
      return;
    }
    if (op === 'create') {
      if (!sc || typeof sc.create !== 'function') { sendJson(res, 503, { ok: false, error: '宿主没有 sessionController' }); return; }
      sendJson(res, 200, await createTeam(sc, cfg, Object.assign({ via: 'panel' }, payload || {}), ctx, (payload && payload.sessionId) || null));
      return;
    }
    if (op === 'send') {
      if (!sc || typeof sc.prompt !== 'function') { sendJson(res, 503, { ok: false, error: '宿主没有 sessionController.prompt' }); return; }
      sendJson(res, 200, await sendToMember(sc, payload));
      return;
    }
    if (op === 'model') {
      if (!sc || typeof sc.selectModel !== 'function') { sendJson(res, 503, { ok: false, error: '宿主没有 selectModel' }); return; }
      sendJson(res, 200, await teamSetModel(sc, payload, cfg, { enforce: false }));
      return;
    }
    if (op === 'delete') {
      sendJson(res, 200, deleteTeam(payload && payload.teamId));
      return;
    }
    if (op === 'mode') {
      sendJson(res, 200, setTeamMode(payload || {}));
      return;
    }
    if (op === 'worktree') {
      sendJson(res, 200, setTeamWorktree(payload || {}));
      return;
    }
    if (op === 'conflict') {
      sendJson(res, 200, setTeamConflict(payload || {}));
      return;
    }
    // 任务板：面板点「通过 / 打回 / 重开 / 接活」走这里（人 = 无会话身份，权限最大）
    if (op === 'board') {
      const r = boardUpdate(payload || {}, '');
      // 收工就回收：这次改完状态，成员名下没有未完成的活 → 停下它的会话
      if (r && r.ok && r.teamId) { try { await reapDoneMembers(sc, r.teamId); } catch { /* 回收失败不影响状态变更 */ } }
      sendJson(res, 200, r);
      return;
    }
    if (op === 'recycleprobe') {
      sendJson(res, 200, await recycleProbeSessions(sc, { dryRun: (payload && payload.dryRun) !== false }));
      return;
    }
    if (op === 'boardadd') {
      sendJson(res, 200, boardAdd(payload || {}, ''));
      return;
    }
    if (op === 'approvalmode') {
      sendJson(res, 200, setTeamApproval(payload || {}));
      return;
    }
    if (op === 'approvals') {
      // 负责人代审的流水：最近 N 条，只读
      try {
        const p = approvalLogPathFor(cfg);
        const n = Math.max(1, Math.min(200, Number((payload && payload.limit) || 20)));
        let lines = [];
        if (fs.existsSync(p)) lines = fs.readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean);
        const rows = lines.slice(-n).map(function (s) { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean).reverse();
        sendJson(res, 200, { ok: true, path: p, total: lines.length, rows: rows });
      } catch (e) { sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) }); }
      return;
    }
    if (op === 'leaguard') {
      sendJson(res, 200, setTeamLeadGuard(payload || {}));
      return;
    }
    if (op === 'saymode') {
      sendJson(res, 200, setTeamSayMode(payload || {}));
      return;
    }
    if (op === 'resume') {
      sendJson(res, 200, resumeMember(payload || {}));
      return;
    }
    // 本机 embedding 服务：列出已装模型 + 可下载目录
    if (op === 'locals') {
      const base = originOf(cfg.localEmbeddingEndpoint);
      try {
        const r = await fetch(base + '/api/tags', { signal: AbortSignal.timeout(4000) });
        const j = await r.json().catch(() => null);
        const installed = ((j && j.models) || []).map((m) => ({ name: m.name, sizeBytes: m.size, modified: m.modified_at }));
        sendJson(res, 200, { ok: true, base, installed, catalog: LOCAL_EMBED_CATALOG });
      } catch (e) {
        sendJson(res, 200, { ok: false, base, installed: [], catalog: LOCAL_EMBED_CATALOG, error: '连不上本机服务：' + String((e && e.message) || e).slice(0, 120) });
      }
      return;
    }
    // 下载一个本机模型：后台流式拉，进度进 pulls，前端轮询 pullstatus
    if (op === 'pull') {
      const model = String((payload && payload.model) || '').trim();
      if (!model || !/^[A-Za-z0-9._:\/-]{1,64}$/.test(model)) { sendJson(res, 200, { ok: false, error: '模型名不合法' }); return; }
      const cur = pulls.get(model);
      if (cur && cur.state === 'pulling') { sendJson(res, 200, { ok: true, already: true, model, pct: cur.pct }); return; }
      const base = originOf(cfg.localEmbeddingEndpoint);
      pulls.set(model, { model, state: 'pulling', pct: 0, status: '准备下载', startedAt: Date.now() });
      // 有界重试：服务中途静默（断流）时，chunkTimeoutMs 判死、totalTimeoutMs 兜总时限，
      // 重试按 backoff 排期，耗尽才写 failed——老实现是 reader.read() 永远挂着、状态永远 pulling
      (async () => {
        try {
          await pullModelStream({ base, model, pulls });
        } catch (e) {
          const st = pulls.get(model) || { model, pct: 0 };
          pulls.set(model, { model, state: 'failed', pct: st.pct || 0, status: '下载失败', error: String((e && e.message) || e).slice(0, 200) });
        }
      })();
      sendJson(res, 200, { ok: true, started: true, model, base });
      return;
    }
    if (op === 'pullstatus') {
      sendJson(res, 200, { ok: true, pulls: Array.from(pulls.values()) });
      return;
    }
    // 表达口径自检：回当前档位对应的提示词正文（纯文本，无密钥）
    if (op === 'prompttext') {
      sendJson(res, 200, { ok: true, mode: cfg.toneMode, level: cfg.jargonLevel, length: cfg.toneLength,
        presets: Array.isArray(cfg.tonePresets) ? cfg.tonePresets : [], scopeSeen: toneScopeSeen,
        text: cfg.toneMode === 'plugin' ? jargonPrompt(cfg.jargonLevel, cfg.toneLength) : '' });
      return;
    }
    // 云端凭据：直接写插件自己的凭据文件（不进 profile patch，不往仓库里放 token）
    if (op === 'cloudset') {
      try {
        const uri = String((payload && payload.uri) || '').trim();
        const token = String((payload && payload.token) || '').trim();
        if (uri && !/^https?:\/\//.test(uri)) { sendJson(res, 200, { ok: false, error: '云端地址要以 http(s):// 开头' }); return; }
        if (typeof M.writeCloudCreds !== 'function') { sendJson(res, 503, { ok: false, error: '这个版本没有凭据写入能力' }); return; }
        const w = M.writeCloudCreds(uri, token);
        sendJson(res, 200, { ok: true, path: w.path, uri: w.uri, tokenSet: w.tokenSet });
      } catch (e) { sendJson(res, 200, { ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
      return;
    }
    // 维度体检：集合要多宽的向量 / 当前模型出多宽 / 匹配否 + 常见模型对照
    if (op === 'dims') {
      try {
        if (typeof M.collectionDim !== 'function' || typeof M.embed !== 'function') { sendJson(res, 503, { ok: false, error: '这个版本没有维度检测能力' }); return; }
        const cd = await M.collectionDim(true);
        const out = { vectorMode: cfg.vectorMode,
          collection: { name: cfg.collection, dim: cd.dim, metric: cd.metric, known: !!cd.known, why: cd.why || '' },
          model: null, match: null };
        try {
          const v = await M.embed('维度检测：这句话只为拿一条向量', 'query');
          out.model = { ok: true, provider: cfg.embeddingProvider, dim: v.length };
        } catch (e) { out.model = { ok: false, provider: cfg.embeddingProvider, error: String((e && e.message) || e).slice(0, 200) }; }
        if (out.collection.known && out.model && out.model.ok) out.match = out.collection.dim === out.model.dim;
        out.catalog = [
          { name: 'bge-m3（SiliconFlow 云端 / Ollama）', dim: 1024 },
          { name: 'bge-small-zh-v1.5（插件自带）', dim: 512 },
          { name: 'qwen3-embedding:0.6b（Ollama）', dim: 1024 },
          { name: 'nomic-embed-text（Ollama）', dim: 768 },
          { name: 'all-minilm（Ollama）', dim: 384 },
          { name: 'text-embedding-3-small（OpenAI）', dim: 1536 },
          { name: 'text-embedding-3-large（OpenAI）', dim: 3072 },
        ];
        sendJson(res, 200, out);
      } catch (e) { sendJson(res, 200, { ok: false, error: String((e && e.message) || e).slice(0, 240) }); }
      return;
    }
    // embedding 服务的 API Key：写进同一个凭据文件（不进 profile patch）
    if (op === 'apikeyset') {
      try {
        if (typeof M.writeApiKey !== 'function') { sendJson(res, 503, { ok: false, error: '这个版本没有 key 写入能力' }); return; }
        const w = M.writeApiKey((payload && payload.key) || '');
        // 只回「有没有配」，不回长度/内容：这类元信息对排查没用，对想猜 key 的人有用
        sendJson(res, 200, { ok: true, keySet: w.keySet });
      } catch (e) { sendJson(res, 200, { ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
      return;
    }
    // 云端连通性：真打一次 collections/list
    if (op === 'cloudtest') {
      const t0 = Date.now();
      try {
        if (typeof M.requireZilliz !== 'function') { sendJson(res, 503, { ok: false, error: '这个版本没有云端连接能力' }); return; }
        const s = M.requireZilliz();
        const r = await fetchBounded(s.zilliz.uri + '/v2/vectordb/collections/list', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + s.zilliz.token, 'content-type': 'application/json', accept: 'application/json' },
          body: '{}',
        }, TIMEOUTS.probe, 'zilliz collections/list');
        const txt = await r.text();
        let cols = [];
        try { const j = JSON.parse(txt); if (j && j.code === 0 && Array.isArray(j.data)) cols = j.data; } catch { /* 非 JSON */ }
        sendJson(res, 200, { ok: r.ok && cols !== null, status: r.status, collections: cols, ms: Date.now() - t0, note: r.ok ? '' : txt.slice(0, 200) });
      } catch (e) { sendJson(res, 200, { ok: false, error: String((e && e.message) || e).slice(0, 240), ms: Date.now() - t0 }); }
      return;
    }
    // 自带模型：装没装、缺什么、体积
    if (op === 'builtin') {
      try { sendJson(res, 200, Object.assign({ ok: true }, builtinStatus(cfg.builtinDir), { source: HF_BASES.join(' / '), modelId: BUILTIN_MODEL.id, dim: BUILTIN_MODEL.dim })); }
      catch (e) { sendJson(res, 200, { ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
      return;
    }
    // 自带模型：下载（HF 镜像，边下边记进度；已有文件跳过）
    if (op === 'builtinpull') {
      if (builtinJobs.state === 'downloading') { sendJson(res, 200, { ok: true, already: true, ...builtinJobs }); return; }
      try {
        builtinJobs.state = 'downloading'; builtinJobs.file = ''; builtinJobs.got = 0; builtinJobs.total = 0; builtinJobs.error = '';
        downloadBuiltin(cfg.builtinDir, Math.max(60, Number(cfg.downloadTimeoutSec || 600)) * 1000, cfg, { autoInstallOrt: true }).then(() => { builtinJobs.state = 'done'; }).catch((e) => { builtinJobs.state = 'failed'; builtinJobs.error = String((e && e.message) || e).slice(0, 200); });
        sendJson(res, 200, { ok: true, started: true, dir: builtinDirOf(cfg.builtinDir), modelId: BUILTIN_MODEL.id });
      } catch (e) { builtinJobs.state = 'failed'; sendJson(res, 200, { ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
      return;
    }
    if (op === 'builtinstatus') { sendJson(res, 200, Object.assign({ ok: true }, builtinStatus(cfg.builtinDir), builtinJobs)); return; }
    // embedding 自检：按当前 provider 真算一条，回维度与耗时（不落库）
    if (op === 'embedtest') {
      const t0 = Date.now();
      try {
        if (typeof M.embed !== 'function') { sendJson(res, 503, { ok: false, error: '这个版本没有 embedding 能力' }); return; }
        const v = await M.embed('连通性自检：这句话只是为了拿一条向量', 'query');
        sendJson(res, 200, { ok: true, provider: cfg.embeddingProvider, dim: v.length, ms: Date.now() - t0 });
      } catch (e) { sendJson(res, 200, { ok: false, provider: cfg.embeddingProvider, error: String((e && e.message) || e).slice(0, 240), ms: Date.now() - t0 }); }
      return;
    }
    // 本机 embedding 服务探活：Ollama / LM Studio 常见端口 + 模型列表
    if (op === 'localprobe') {
      const cands = [
        ['ollama', 'http://127.0.0.1:11434/api/tags'],
        ['lmstudio', 'http://127.0.0.1:1234/v1/models'],
        ['llamacpp', 'http://127.0.0.1:8080/v1/models'],
      ];
      const out = [];
      for (const [name, url] of cands) {
        const t = Date.now();
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(2500) });
          const j = await r.json().catch(() => null);
          const models = name === 'ollama'
            ? ((j && j.models || []).map((m) => m.name).slice(0, 8))
            : ((j && j.data || []).map((m) => m.id).slice(0, 8));
          out.push({ name, url, ok: r.ok, models, ms: Date.now() - t });
        } catch (e) { out.push({ name, url, ok: false, error: String((e && e.message) || e).slice(0, 80), ms: Date.now() - t }); }
      }
      sendJson(res, 200, { ok: out.some((x) => x.ok), services: out, hint: 'Ollama：装好后 ollama pull bge-m3；LM Studio：开发者模式里开本地服务器' });
      return;
    }
    // 设置页保存：写进 profile 的 patch（宿主的 configEditor 负责校验 + 落盘 + 重载）
    if (op === 'cfgset') {
      const ce = ctx.get('configEditor');
      if (!ce || typeof ce.edit !== 'function') { sendJson(res, 503, { ok: false, error: '宿主没有 configEditor' }); return; }
      const patch = Object.assign({}, (payload && payload.config) || {});
      // 设置页只管这些：记忆/向量库 + 下载（团队相关在团队面板里改，不在这里）
      const allowed = PAGE_EDITABLE
      const next = {};
      for (const k of allowed) if (k in patch) next[k] = patch[k];
      // 显示开关是布尔：只认 true / 'true'，字符串 'false' / 0 一律当关，别把开关写反
      for (const k of ['floatBall', 'teamTab']) {
        if (k in next) next[k] = next[k] === true || next[k] === 'true';
      }
      if (!Object.keys(next).length) { sendJson(res, 200, { ok: false, error: '没有可写的字段' }); return; }
      // 类型兜底：枚举/布尔/字符串各按 schema 收一下，别把脏值写进 patch
      if ('vectorMode' in next && ['cloud', 'local'].indexOf(String(next.vectorMode)) < 0) delete next.vectorMode;
      for (const k of ['dataDir', 'collection', 'embeddingModel', 'embeddingEndpoint', 'npmRegistry', 'pipIndex', 'downloadProxy']) {
        if (!(k in next)) continue;
        next[k] = String(next[k] == null ? '' : next[k]).trim();
        if (k === 'npmRegistry' || k === 'pipIndex' || k === 'downloadProxy') {
          if (next[k] && !/^https?:\/\//.test(next[k])) delete next[k];
        }
        if (k === 'collection' && !next[k]) delete next.collection;
      }
      // rerankMinHits / rerankPool 是重排的候选门槛与池大小：正整数；以前在白名单里却完全没兜底
      for (const k of ['topK', 'downloadTimeoutSec', 'rerankMinHits', 'rerankPool']) {
        if (!(k in next)) continue;
        const n = Number(next[k]);
        if (!Number.isFinite(n) || n <= 0) delete next[k];
        else next[k] = Math.round(n);
      }
      // 0–1 的比例类字段：夹到区间，非法就丢掉
      for (const k of ['scoreFloor', 'hybridWeight', 'mmrLambda', 'dedupeThreshold']) {
        if (!(k in next)) continue;
        const n = Number(next[k]);
        if (!Number.isFinite(n)) { delete next[k]; continue; }
        next[k] = Math.min(1, Math.max(0, Math.round(n * 1000) / 1000));
      }
      for (const k of ['decayHalfLifeDays', 'maxEntries', 'recallMaxChars']) {
        if (!(k in next)) continue;
        const n = Number(next[k]);
        if (!Number.isFinite(n) || n < 0) delete next[k];
        else next[k] = Math.round(n);
      }
      // 团队默认值：以前只在 profile patch 里，面板上是一整页只读（用户问「不能改加个设置干嘛」）——现在真的可写
      if ('defaultPreset' in next) { next.defaultPreset = String(next.defaultPreset || '').trim(); if (!/^[A-Za-z0-9_-]{1,64}$/.test(next.defaultPreset)) delete next.defaultPreset; }
      if ('mergeConflict' in next && ['abort', 'delegate', 'keep'].indexOf(String(next.mergeConflict)) < 0) delete next.mergeConflict;
      if ('worktreeSetup' in next) next.worktreeSetup = next.worktreeSetup === true || String(next.worktreeSetup) === 'true';
      if ('maxInflight' in next) {
        const n = Number(next.maxInflight);
        if (!Number.isFinite(n) || n < 1) delete next.maxInflight;
        else next.maxInflight = Math.min(64, Math.round(n));
      }
      for (const k of ['defaultCwd', 'leadModelAllowlist', 'secretsPath']) {
        if (!(k in next)) continue;
        next[k] = String(next[k] == null ? '' : next[k]).trim();
        // defaultCwd / leadModelAllowlist 允许留空恢复默认（空 = 系统默认目录 / 不限名单）；凭据路径不给裸文件名
        if (!next[k] && k === 'secretsPath') delete next[k];
        if (k === 'secretsPath' && next[k] && !/[\\/]/.test(next[k])) delete next[k];
      }
      if ('rerank' in next && ['off', 'endpoint'].indexOf(String(next.rerank)) < 0) delete next.rerank;
      if ('fusion' in next && ['weighted', 'rrf'].indexOf(String(next.fusion)) < 0) delete next.fusion;
      if ('jargonLevel' in next && ['plain', 'balanced', 'expert'].indexOf(String(next.jargonLevel)) < 0) delete next.jargonLevel;
      if ('toneMode' in next && ['host', 'plugin'].indexOf(String(next.toneMode)) < 0) delete next.toneMode;
      if ('toneLength' in next && ['short', 'normal', 'detailed'].indexOf(String(next.toneLength)) < 0) delete next.toneLength;
      if ('tonePresets' in next) {
        const reg = ctx.get('agentPresets');
        const known = [];
        try {
          // reg.list() 是 async（handlePresets 里也是 await 的）；同步调会拿到 Promise 再 .map 直接炸
          const list = (reg && typeof reg.list === 'function') ? await reg.list() : [];
          for (const one of (Array.isArray(list) ? list : [])) {
            const id = String((one && (one.id || one.key)) || '').trim();
            if (id && known.indexOf(id) < 0) known.push(id);
          }
        } catch (e) { /* 注册表问不到就不做白名单，照收 */ }
        const raw = Array.isArray(next.tonePresets) ? next.tonePresets : [];
        const ids = [];
        for (const one of raw) {
          const id = String(one == null ? '' : one).trim();
          if (!id) continue;
          if (known.length && known.indexOf(id) < 0) continue;   // 注册表里没有的 id 不写进 patch
          if (ids.indexOf(id) < 0) ids.push(id);
        }
        next.tonePresets = ids;
      }
      for (const k of ['memoryRecall', 'memoryEnabled']) {
        if (k in next) next[k] = next[k] === true || String(next[k]) === 'true';
      }
      if ('teamTools' in next && ['auto', 'always', 'never'].indexOf(String(next.teamTools)) < 0) delete next.teamTools;
      if ('embeddingProvider' in next && ['none', 'local', 'api', 'builtin'].indexOf(String(next.embeddingProvider)) < 0) delete next.embeddingProvider;
      if ('builtinDir' in next) next.builtinDir = String(next.builtinDir == null ? '' : next.builtinDir).trim();
      for (const k of ['localEmbeddingEndpoint']) {
        if (!(k in next)) continue;
        next[k] = String(next[k] == null ? '' : next[k]).trim();
        if (next[k] && !/^https?:\/\//.test(next[k])) delete next[k];
      }
      if ('localEmbeddingModel' in next) {
        next.localEmbeddingModel = String(next.localEmbeddingModel == null ? '' : next.localEmbeddingModel).trim();
        if (!next.localEmbeddingModel) delete next.localEmbeddingModel;
      }
      // 布尔：只认 true / 'true'。以前漏了 recallCache —— 设置页发字符串 'false' 时
      // `recallCache !== false` 判成真，用户明明关了缓存却还在命中，写进 patch 的也是字符串。
      for (const k of ['recallLog', 'recallCache']) {
        if (k in next) next[k] = next[k] === true || String(next[k]) === 'true';
      }
      // rerankTrigger 是 z.union 三档枚举；rerankCosTop1 是 0–1 的比例；recallCacheTtlSec 是秒数。
      // 这三个以前都在白名单里却没做兜底：脏值直接进 patch，下次加载 schema 校验就会炸或按默认值静默失效。
      if ('rerankTrigger' in next && ['off', 'conditional', 'always'].indexOf(String(next.rerankTrigger)) < 0) delete next.rerankTrigger;
      if ('rerankCosTop1' in next) {
        const n = Number(next.rerankCosTop1);
        if (!Number.isFinite(n)) delete next.rerankCosTop1;
        else next.rerankCosTop1 = Math.min(1, Math.max(0, Math.round(n * 1000) / 1000));
      }
      if ('recallCacheTtlSec' in next) {
        const n = Number(next.recallCacheTtlSec);
        if (!Number.isFinite(n) || n <= 0) delete next.recallCacheTtlSec;
        else next.recallCacheTtlSec = Math.max(30, Math.round(n));   // 和 retrieval 侧 Math.max(30, …) 对齐
      }
      for (const k of ['rerankModel', 'rerankEndpoint']) {
        if (!(k in next)) continue;
        next[k] = String(next[k] == null ? '' : next[k]).trim();
        if (k === 'rerankEndpoint' && next[k] && !/^https?:\/\//.test(next[k])) delete next[k];
        if (k === 'rerankModel' && !next[k]) delete next[k];
      }
      const entries = ce.entries() || [];
      const mine = entries.find((e) => String(e.name || '') === name) || entries.find((e) => String(e.id || '').indexOf(name) !== -1 || String(e.patchId || '') === name);
      if (!mine) { sendJson(res, 404, { ok: false, error: '在 profile 的配置行里找不到 ' + name }); return; }
      await ce.edit(mine, (current) => Object.assign({}, current, next));
      sendJson(res, 200, { ok: true, written: next, entry: { id: mine.id, patchId: mine.patchId, name: mine.name } });
      return;
    }
    // 模型标签 / 备注：tagset 存用户标签与备注；tagupdate 智能刷新推断标签（不动用户标签、不动备注）
    if (op === 'tagset') {
      sendJson(res, 200, setModelTags(payload || {}));
      return;
    }
    if (op === 'tagupdate') {
      sendJson(res, 200, refreshModelTags(payload || {}));
      return;
    }
    if (op === 'collect') {
      const data = readTeams();
      const team = (data.teams || []).find((t) => t.id === String((payload && payload.teamId) || '')) || null;
      const member = team ? (team.members || []).find((m) => m.id === String((payload && payload.memberId) || '')) : null;
      if (!team || !member) { sendJson(res, 200, { ok: false, error: '找不到团队或成员' }); return; }
      const got = collectWorktree(member, team.name + ' / ' + member.role);
      if (got.ok) { member.delivery = Object.assign({}, member.delivery || {}, { at: Date.now(), head: got.head, commits: got.commits, files: got.files.slice(0, 40), stat: got.stat, branch: got.branch, repo: got.repo }); member.updatedAt = Date.now(); writeTeams(data); }
      sendJson(res, 200, got);
      return;
    }
    if (op === 'merge') {
      sendJson(res, 200, await deliverMerge(payload || {}, sc));
      return;
    }
    if (op === 'stop') {
      const data = readTeams();
      const team = (data.teams || []).find((t) => t.id === String((payload && payload.teamId) || '')) || null;
      if (!team) { sendJson(res, 200, { ok: false, error: '找不到团队' }); return; }
      if (!sc || typeof sc.cancel !== 'function') { sendJson(res, 503, { ok: false, error: '宿主没有 sessionController.cancel' }); return; }
      // 和 team_stop 工具共用 stopMembers：面板点名传 memberIds（用户自己按的，可含负责人）；
      // 裸 all:true 视为模型发起，剔除负责人——否则会 cancel 掉正在执行这次请求的那条会话，
      // 表现为 AbortError + 界面「已停止 / tool call aborted」。
      const out = await stopMembers(sc, team, Object.assign({}, payload || {}, { callerSid: '' }));
      if (out.results.some((r) => r.ok)) writeTeams(data);
      sendJson(res, 200, { ok: out.ok, stopped: out.results.filter((r) => r.ok).length,
        total: out.results.length, results: out.results, skippedLead: out.skippedLead, error: out.error });
      return;
    }
    if (op === 'allowlist') {
      const saved = writeAllowlistFile(payload && payload.models);
      const allow = allowlistInfo(cfg);
      sendJson(res, 200, { ok: true, saved, list: allow.list, source: allow.source });
      return;
    }
    // ── 工具按需加载单向联动：主插件不再内置门控，只代理给独立扩展 dsh-ondemand-tools 暴露的服务 ──
    if (op === 'toolstate') {
      const ext = toolgateExtension(ctx);
      if (!ext || typeof ext.panelState !== 'function') {
        sendJson(res, 200, { ok: true, extensionMissing: true, extensionName: 'dsh-ondemand-tools', error: '未安装工具按需加载独立扩展（dsh-ondemand-tools）' });
        return;
      }
      try {
        const ps = (typeof ext.refresh === 'function' ? ext.refresh() : ext.panelState()) || {};
        sendJson(res, 200, ps.ok === false ? ps : Object.assign({}, ps, { ok: true, source: 'extension', extensionVersion: ext.version || '' }));
      } catch (e) { sendJson(res, 200, { ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
      return;
    }
    if (op === 'toolgroup' || op === 'toolset') {
      const ext = toolgateExtension(ctx);
      if (!ext || typeof ext.setGroup !== 'function' || typeof ext.setConfig !== 'function') {
        sendJson(res, 200, { ok: false, extensionMissing: true, error: '未安装工具按需加载独立扩展（dsh-ondemand-tools），请先在本页安装扩展' });
        return;
      }
      try {
        const r = op === 'toolgroup' ? ext.setGroup(String(payload.id || ''), payload.activated === true) : ext.setConfig(payload || {});
        sendJson(res, 200, Object.assign({}, (r && typeof r === 'object') ? r : {}, { ok: true, source: 'extension' }));
      } catch (e) { sendJson(res, 200, { ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
      return;
    }
    if (op === 'gateinstall') {
      const spec = String((payload && payload.spec) || '').trim() || 'dsh-ondemand-tools';
      // 不拼 shell：spec 直接作为参数传给宿主 pluginManager.installBundle；仍拒绝 '- 参数注入' 与控制字符
      if (spec.length > 300 || spec.charAt(0) === '-' || /[\x00-\x1f]/.test(spec)) {
        sendJson(res, 400, { ok: false, error: '安装源格式不合法（不能以 - 开头或含控制字符）：' + spec.slice(0, 80) });
        return;
      }
      let pm = null;
      try { pm = ctx.get('pluginManager'); } catch { pm = null; }
      if (!pm || typeof pm.installBundle !== 'function') {
        sendJson(res, 200, { ok: false, error: '当前宿主未挂载插件管理服务（pluginManager）。请在「设置 → 插件管理」手动安装 dsh-ondemand-tools，或执行 dsh plugin 安装' });
        return;
      }
      try {
        const opts = { enabled: true };
        if (payload && typeof payload.registry === 'string' && /^https?:\/\//.test(payload.registry)) opts.registry = payload.registry;
        const r = await pm.installBundle(spec, opts);
        sendJson(res, 200, { ok: true, spec, result: {
          target: (r && (r.target || r.bundle)) || '',
          stage: (r && r.stage) || '',
          application: (r && r.application) || '',
          enabled: (r && r.enabled) !== false,
        } });
      } catch (e) {
        sendJson(res, 200, { ok: false, error: '安装没成功：' + String((e && e.message) || e).slice(0, 600) });
      }
      return;
    }
    sendJson(res, 400, { ok: false, error: '未知 op：' + op });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
  }
}

async function handleSessions(req, res) {
  try {
    const url = new URL(req.url || '/', 'http://local');
    const limit = Number(url.searchParams.get('limit')) || 40;
    const activeOnly = url.searchParams.get('active') === '1';
    const data = await listSessions({ limit, activeOnly });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, ...data }));
  } catch (e) {
    try {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: String((e && e.message) || e).slice(0, 300) }));
    } catch { /* 连接已断，忽略 */ }
  }
}

/**
 * 插件配置：普通 schemastery 字段即可，宿主会按 schema 在「设置 → 插件」里自动生成表单。
 * （曾经给每个字段加 .volatile()，实测本机所有第三方插件都没这么写，反而让那次配置没出现在设置页；已去掉。）
 * 改完即写入 profile 的 cordis patch，并在下次会话/热更后生效。
 */
const JARGON_TEXT = {
  plain: '表达口径（通俗）：结论先说，过程后说。能用具体动作、文件名、数字讲清的，就不写抽象名词；术语只在对方也在用时才用，必须用时紧跟一句白话解释。' +
    '并且把「普遍规律」和「本机特例」分开说：先讲通用做法，再讲这台机器/这个仓库的例外——不要拿一次特例当通用结论。',
  balanced: '表达口径（适中）：结论先说，再给证据（命令输出 / 文件路径 / 数字）。允许必要术语，但第一次出现要用一句话交代它指什么。' +
    '把「普遍做法」（别人也这么干、有依据的通用路线）和「本项目的特殊性」（这台机器、这个仓库、这一次的例外）分开写：既不要把特例当结论，也不要用通用方案糊掉具体约束。',
  expert: '表达口径（专业）：可以直接使用行业术语与缩写（CAS、TDZ、MMR、ONNX、P99 之类），但首次出现仍给半行定义；精确优先于通俗。' +
    '写判断时必须标注适用范围——这是通用结论还是本环境观察；通用结论给依据来源，环境观察给可复核的路径或命令。',
};

const LENGTH_TEXT = {
  short: ' 长度：简练——先给结论，再给最必要的证据（一条命令、一个路径、一个数字）；能一句讲清就不写第二句；简练不等于不分层：多个要点/步骤照常用小标题、短列表、加粗和代码格式，别为了短把内容挤成一段。',
  normal: ' 长度：适中——结论 + 2 到 4 句依据；该分点时用短列表，有多个方面时按内容分节；不解释常识、不复述问题。',
  detailed: ' 长度：精细——结论、依据、边界条件、还没验证的点都写出来；该分节就分节、该对比就用表格；可以长，但每句都要带信息，不许注水。',
};

/** 交给模型的表达口径（设置页「术语程度」+「说话长度」）。 */
function jargonPrompt(level, length) {
  const base = JARGON_TEXT[level] || JARGON_TEXT.balanced;
  return base + (LENGTH_TEXT[length] || LENGTH_TEXT.normal) +
    ' 无论哪一档，事实都要分层：已验证（附证据）与初步判断（明写「这条没验证」）不许混着说。' +
    ' 也不许套话：不写「你说得对」「好的我明白了」「作为 AI」这类填充句；不复述用户的问题、不预告「我接下来要…」；' +
    '每段话都得从眼前这件事长出来，删掉任何一句不影响意思的句子。' +
    ' 排版（Markdown）必须做出层次：只有一两句能说完才用普通自然段；回答有 2 个及以上主题/部分时必须用 ## 或 ### 小标题分节，不要只用粗体行代替标题；每个部分下有多条要点/步骤时用短列表，对比信息用表格；关键结论和数字用 **加粗**，命令、代码、文件路径、字段名用行内代码或代码块。禁止把多个主题挤成一团同字号同长度的纯段落，也不要每次套相同的小标题模板或排比句式。' +
    ' 本段只补清晰度与长度：各预设/模式原有的口吻、用词和人格优先保留，不要把不同模式写成同一个腔调。';
}

/** 运行时默认值：Config schema 的 .default() 全部引用这份，apply 的缺省回落也用它。唯一真相。 */
const DEFAULTS = {
  floatBall: true,
  teamTab: true,
  jargonLevel: 'balanced',
  toneMode: 'host',
  toneLength: 'normal',
  tonePresets: [],
  memoryEnabled: false,
  memoryRecall: true,
  embeddingProvider: 'none',
  builtinDir: '',
  localEmbeddingEndpoint: 'http://127.0.0.1:11434/api/embed',
  localEmbeddingModel: 'bge-m3',
  collection: 'agi_experience',
  embeddingModel: 'BAAI/bge-m3',
  embeddingEndpoint: 'https://api.siliconflow.cn/v1/embeddings',
  topK: 3,
  secretsPath: '',
  vectorMode: 'local',
  dataDir: '',
  maxInflight: 8,
  stallAbortSec: 240,
  defaultCwd: '',
  defaultPreset: 'yuansheng',
  leadModelAllowlist: '',
  teamTools: 'auto',
  worktreeSetup: true,
  mergeConflict: 'abort',
  npmRegistry: '',
  pipIndex: '',
  downloadProxy: '',
  downloadTimeoutSec: 600,
  scoreFloor: 0.15,
  fusion: 'weighted',
  hybridWeight: 0.65,
  mmrLambda: 0.7,
  decayHalfLifeDays: 0,
  dedupeThreshold: 0.9,
  maxEntries: 5000,
  rerank: 'off',
  rerankTrigger: 'conditional',
  rerankCosTop1: 0.6,
  rerankMinHits: 3,
  rerankPool: 20,
  recallCache: true,
  recallCacheTtlSec: 600,
  rerankModel: 'BAAI/bge-reranker-v2-m3',
  rerankEndpoint: 'https://api.siliconflow.cn/v1/rerank',
  recallMaxChars: 800,
  recallLog: false,
};

export const Config = z.object({
  vectorMode: z.union(['cloud', 'local']).default(DEFAULTS.vectorMode)
    .description('经验库存哪：local = 本机 JSON 文件（零配置，默认）；cloud = Zilliz/Milvus 云'),
  dataDir: z.string().default(DEFAULTS.dataDir)
    .description('local 模式的数据目录；留空 = $DSH_HOME/agi-explore'),
  collection: z.string().default(DEFAULTS.collection)
    .description('经验库集合名'),
  embeddingProvider: z.union(['none', 'local', 'api', 'builtin']).default(DEFAULTS.embeddingProvider)
    .description('向量从哪来：none = 只用关键词（零依赖，默认）；local = 本机 embedding 服务（Ollama / LM Studio / llama.cpp）；api = 云端 OpenAI 兼容端点（如 SiliconFlow）'),
  builtinDir: z.string().default(DEFAULTS.builtinDir)
    .description('自带模型目录（进程内 ONNX）：留空 = $DSH_HOME/embed；模型与词表下到这里，不需要任何外部服务'),
  localEmbeddingEndpoint: z.string().default(DEFAULTS.localEmbeddingEndpoint)
    .description('本机 embedding 端点：Ollama 用 /api/embed，LM Studio 用 /v1/embeddings'),
  localEmbeddingModel: z.string().default(DEFAULTS.localEmbeddingModel)
    .description('本机 embedding 模型名（ollama pull bge-m3 之后就是这个名字）'),
  embeddingModel: z.string().default(DEFAULTS.embeddingModel)
    .description('embedding 模型（如 BAAI/bge-m3）'),
  embeddingEndpoint: z.string().default(DEFAULTS.embeddingEndpoint)
    .description('embedding 服务端点'),
  secretsPath: z.string().default(DEFAULTS.secretsPath)
    .description('凭据文件路径（内含 endpoint / token），只读，不在仓库里；留空 = $DSH_HOME/agi-explore/secrets.json'),
  jargonLevel: z.union(['plain', 'balanced', 'expert']).default(DEFAULTS.jargonLevel)
    .description('渊声的表达口径：plain = 全白话、几乎不用术语；balanced = 术语首次出现用一句白话带过（默认）；expert = 允许行业缩写，精确优先'),
  toneMode: z.union(['host', 'plugin']).default(DEFAULTS.toneMode)
    .description('说话风格的作用模式：host = 跟随宿主（插件不插话，宿主 / 预设的口风原样生效）；plugin = 插件接管（术语程度 + 说话长度真的进提示词）'),
  toneLength: z.union(['short', 'normal', 'detailed']).default(DEFAULTS.toneLength)
    .description('说话长度：short = 简练（结论 + 最必要的证据）；normal = 适中（默认）；detailed = 精细（依据、边界、未验证点都写出来）'),
  tonePresets: z.array(z.string()).default(DEFAULTS.tonePresets)
    .description('说话风格作用于哪些预设模式：空 = 全部；否则只在这些预设 id 的会话里注入口径（id 来自宿主注册表）'),
  memoryEnabled: z.boolean().default(DEFAULTS.memoryEnabled)
    .description('记忆功能总开关：首次安装默认关闭（避免与其他记忆插件冲突）。开启后注册 experience_* 记忆工具并注入记忆归属提示词；关闭则不注册、不注入，已有记忆数据保留；保存后插件重载生效'),
  memoryRecall: z.boolean().default(DEFAULTS.memoryRecall)
    .description('记忆检索开关（记忆功能开启时生效）：关掉后 experience_search / experience_recall 直接返回「已关闭」，不查库、不花 embedding 钱'),
  topK: z.number().default(DEFAULTS.topK)
    .description('默认检索条数（1–8）'),
  // ── 检索与排序（对齐成熟记忆插件的可调项；每一项都在 search() 里真用） ──
  scoreFloor: z.number().default(DEFAULTS.scoreFloor)
    .description('相似度下限 0–1：低于它的结果直接丢掉；0 = 不过滤'),
  fusion: z.union(['weighted', 'rrf']).default(DEFAULTS.fusion)
    .description('两路合并方式：weighted = 语义×权重 + 关键词（默认）；rrf = 按名次融合（只认排名，免调权重，需要向量；没有向量时等同纯 BM25）'),
  hybridWeight: z.number().default(DEFAULTS.hybridWeight)
    .description('语义权重 0–1：0.65 = 语义 65% + 关键词 35%（cloud 模式按向量算语义，local 模式全是关键词）'),
  mmrLambda: z.number().default(DEFAULTS.mmrLambda)
    .description('MMR 去冗余强度 0–1：越小越追求「不重复」，1 = 不做 MMR'),
  decayHalfLifeDays: z.number().default(DEFAULTS.decayHalfLifeDays)
    .description('记忆半衰期（天）：30 = 30 天前的条目打分打五折；0 = 不衰减'),
  dedupeThreshold: z.number().default(DEFAULTS.dedupeThreshold)
    .description('写入去重阈值 0–1：新条目与已有条目相似度 ≥ 它就不写；0 = 不去重'),
  maxEntries: z.number().default(DEFAULTS.maxEntries)
    .description('条目上限：只对 local 模式生效，超了删最旧的；0 = 不限'),
  rerank: z.union(['off', 'endpoint']).default(DEFAULTS.rerank)
    .description('重排：off = 关；endpoint = 调 rerankEndpoint（Cohere / SiliconFlow 兼容）对候选重排，需要凭据里的 apiKey'),
  rerankTrigger: z.union(['off', 'conditional', 'always']).default(DEFAULTS.rerankTrigger)
    .description('endpoint 打开后怎么触发：conditional = 低分 / 命中少 / 多跳才重排（默认）；always = 每次都排；off = 不排'),
  rerankCosTop1: z.number().default(DEFAULTS.rerankCosTop1)
    .description('conditional：top1 余弦低于它就重排'),
  rerankMinHits: z.number().default(DEFAULTS.rerankMinHits)
    .description('conditional：有效命中少于它就重排'),
  rerankPool: z.number().default(DEFAULTS.rerankPool)
    .description('重排候选池（条）'),
  recallCache: z.boolean().default(DEFAULTS.recallCache)
    .description('会话内召回缓存：同一会话里的重复查询直接命中，省掉 embed + search 两次远程'),
  recallCacheTtlSec: z.number().default(DEFAULTS.recallCacheTtlSec)
    .description('召回缓存 TTL（秒，默认 10 分钟）'),
  rerankModel: z.string().default(DEFAULTS.rerankModel)
    .description('重排模型名（rerank = endpoint 时用）'),
  rerankEndpoint: z.string().default(DEFAULTS.rerankEndpoint)
    .description('重排服务端点'),
  recallMaxChars: z.number().default(DEFAULTS.recallMaxChars)
    .description('experience_recall 打包输出的字符上限（0 = 不限）'),
  recallLog: z.boolean().default(DEFAULTS.recallLog)
    .description('把每次检索（查询、命中条数、耗时）追加到 <数据目录>/recall.jsonl，排查用'),
  // ── 下载（真正被用起来的地方：worktree 初始化里的 npm/pip 会继承这些） ──
  npmRegistry: z.string().default(DEFAULTS.npmRegistry)
    .description('npm 源：留空＝系统默认；国内可用 https://registry.npmmirror.com'),
  pipIndex: z.string().default(DEFAULTS.pipIndex)
    .description('pip 源：留空＝系统默认；国内可用 https://pypi.tuna.tsinghua.edu.cn/simple'),
  downloadProxy: z.string().default(DEFAULTS.downloadProxy)
    .description('下载代理（HTTPS_PROXY）：留空＝不走代理，例如 http://127.0.0.1:7890'),
  downloadTimeoutSec: z.number().default(DEFAULTS.downloadTimeoutSec)
    .description('单条下载/安装命令的超时秒数（worktree 初始化）'),
  maxInflight: z.number().default(DEFAULTS.maxInflight)
    .description('多会话并行上限'),
  stallAbortSec: z.number().default(DEFAULTS.stallAbortSec)
    .description('卡死自愈：一步开始后多少秒还没等到首个 token，就替用户取消这一轮（0 = 关；默认 240）。模型请求本身没有超时，卡住时只能重启，这个开关就是补这个口子'),
  defaultCwd: z.string().default(DEFAULTS.defaultCwd)
    .description('建队 / 成员会话的兜底工作目录：默认先跟随队长（发起会话）的当前目录；留空 = 当前用户主目录'),
  defaultPreset: z.string().default(DEFAULTS.defaultPreset)
    .description('session_spawn / 建队成员不指定预设时默认用哪个预设 id（默认 yuansheng；也可填 standard / ptc 或任意已注册的预设 id；不存在时自动回退到宿主可用预设）'),
  leadModelAllowlist: z.string().default(DEFAULTS.leadModelAllowlist)
    .description('允许「负责人」给成员换的模型名单，写成 provider/model，逗号分隔；留空 = 不限'),
  teamTools: z.union(['auto', 'always', 'never']).default(DEFAULTS.teamTools)
    .description('团队工具（team_*）什么时候加载：auto = 只在开了团队模式的会话里加载（默认）；always = 每个会话都加载；never = 从不加载'),
  worktreeSetup: z.boolean().default(DEFAULTS.worktreeSetup)
    .description('建 worktree 后跑仓库里的初始化命令（.agiep/worktrees.json 或 .cursor/worktrees.json）。等于执行仓库里的命令，不想跑就关'),
  mergeConflict: z.union(['abort', 'delegate', 'keep']).default(DEFAULTS.mergeConflict)
    .description('合并冲突怎么办：abort = 回滚后交人（默认）；delegate = 回滚后派给成员在自己 worktree 里解；keep = 不回滚，冲突留在源仓库'),
  floatBall: z.boolean().default(DEFAULTS.floatBall)
    .description('会话右上角那颗悬浮气泡：开着随时点开团队面板；关掉就只留顶部「团队」栏目（默认开）'),
  teamTab: z.boolean().default(DEFAULTS.teamTab)
    .description('对话顶部的「团队」栏目：关掉后团队只走悬浮气泡，上方不再占一格（默认开）'),
});


/** DSH 0.2.x 要求每个工具声明输出契约：schema + render（模型看到的内容）。 */
const OUT = (schema) => ({
  schema,
  render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});


/** 本机 embedding 模型目录（维度/大小来自 Qdrant 官方 Ollama 文档 + ollama library，2026-12 核对）。 */
const LOCAL_EMBED_CATALOG = [
  { id: 'all-minilm', dim: 384, size: '≈46 MB', tier: '极速', note: '最小最快，英文为主；机器弱或只要关键词增强时用' },
  { id: 'nomic-embed-text', dim: 768, size: '≈274 MB', tier: '轻量', note: '早期常用，英文好、中文一般' },
  { id: 'embeddinggemma-2:270m', dim: 768, size: '304 MB', tier: '轻量多语', note: '多语，支持 512/256/128 维（可截断）' },
  { id: 'bge-m3', dim: 1024, size: '1.2 GB', tier: '多语推荐', note: '中文/多语都稳，8k 上下文；默认值就是它' },
  { id: 'qwen3-embedding:0.6b', dim: 1024, size: '639 MB', tier: '高质量', note: '32k 上下文，可降到 32 维；性价比高' },
  { id: 'qwen3-embedding:4b', dim: 2560, size: '2.5 GB', tier: '更强', note: '质量明显更好，需要 ~8GB 内存' },
  { id: 'qwen3-embedding:8b', dim: 4096, size: '4.7 GB', tier: '最强', note: '最吃内存，一般本地检索用不上' },
  { id: 'mxbai-embed-large', dim: 1024, size: '≈670 MB', tier: '早期', note: '英文检索老牌模型' },
];
/** 正在下载的本机模型：model -> {state,pct,status,error,...} */
const pulls = new Map();

/** 自带模型下载进度（模块级，前端 1.5 秒轮询）。 */
const builtinJobs = { state: 'idle', file: '', got: 0, total: 0, error: '' };

/** 从 HuggingFace 官方站 / 镜像（支持 HF_ENDPOINT）把缺的模型文件与 onnxruntime-node 运行库下到模型目录。 */
async function downloadBuiltin(builtinDir, timeoutMs, cfg, opts = {}) {
  const root = builtinDirOf(builtinDir);
  const target = path.join(root, BUILTIN_MODEL.id);
  fs.mkdirSync(target, { recursive: true });
  for (const name of Object.keys(BUILTIN_MODEL.files)) {
    const rel = BUILTIN_MODEL.files[name];
    const dest = path.join(target, name);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) continue;
    builtinJobs.file = name; builtinJobs.got = 0; builtinJobs.total = 0;
    await downloadModelFileFromMirrors(rel, dest, {
      bases: HF_BASES, timeoutMs, connectTimeoutMs: 12000, stallTimeoutMs: 45000,
      onProgress: (p) => { builtinJobs.got = p.got; builtinJobs.total = p.total; builtinJobs.base = p.base; },
    });
  }
  // 运行库 onnxruntime-node 不随插件强装（省约 100MB 默认体积）：生产「下载内置模型」首次自动装进模型目录；装失败不丢已下好的权重，附明确提示
  let runtimeNote = '';
  if (opts.autoInstallOrt) {
    builtinJobs.file = 'onnxruntime-node（运行库）'; builtinJobs.got = 0; builtinJobs.total = 0;
    const ort = await installOnnxRuntime(root, {
      timeoutMs: Math.max(timeoutMs, 600000),
      npmRegistry: cfg && cfg.npmRegistry,
      downloadProxy: cfg && cfg.downloadProxy,
      execFileImpl: opts.execFileImpl,
    });
    if (!ort.ok) runtimeNote = ort.error;
  }
  builtinJobs.file = ''; builtinJobs.got = 0; builtinJobs.total = 0;
  builtinJobs.note = runtimeNote;
  return Object.assign({}, builtinStatus(builtinDir), { runtimeNote });
}
/** 设置页可写字段：cfgset 白名单与 /config 的 editable 清单共用这一份，别处再抄一遍就会漂。 */
/** 可改字段 = Config 里除 stallAbortSec 外的全部字段；cfgset 白名单与 /config editable 共用这一份。 */
export const PAGE_EDITABLE = Object.freeze(Object.keys(Config.dict).filter((k) => k !== 'stallAbortSec'));

/** 会话级记忆开关的账本：~/.dsh/agi-memory-mode.json（临时文件 + 原子改名，跟 teams 那套一致）。 */
/**
 * 检索结果的「配置指纹」：凡是会影响召回内容的配置都要进缓存 key。
 * 由来（2026-12-16）：cacheKey 原来只含 vectorMode/collection/fusion/tags/k/query，
 * 于是设置页把 mmrLambda / scoreFloor / decayHalfLifeDays / rerankTrigger 改掉之后，
 * 同一个会话里同一个问题 10 分钟内还是命中旧结果——用户看到的就是「改了像没改」。
 * vectorMode/collection 之外，embedding 与重排参数也会改变结果，一并算进来。
 */
export function retrievalSig(cfg) {
  const c = cfg || {};
  const keys = [
    'vectorMode', 'collection', 'dataDir', 'embeddingProvider', 'embeddingModel', 'embeddingEndpoint',
    'fusion', 'hybridWeight', 'scoreFloor', 'mmrLambda', 'decayHalfLifeDays', 'dedupeThreshold', 'maxEntries',
    'rerank', 'rerankTrigger', 'rerankModel', 'rerankEndpoint', 'rerankCosTop1', 'rerankMinHits', 'rerankPool',
  ];
  const body = keys.map((k) => k + '=' + candidate(c[k])).join('&');
  return createHash('sha1').update(body).digest('hex').slice(0, 12);
}
function candidate(v) { return v === undefined || v === null ? '' : String(v); }

function memModeFilePath() {
  return path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'agi-memory-mode.json');
}
function readMemMode() {
  try {
    const j = JSON.parse(fs.readFileSync(memModeFilePath(), 'utf8'));
    if (j && typeof j === 'object' && j.sessions && typeof j.sessions === 'object') return j;
  } catch (e) { /* 没这个文件就是全默认开 */ }
  return { version: 1, sessions: {} };
}
function writeMemMode(j) {
  const p = memModeFilePath();
  const tmp = p + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(j || { version: 1, sessions: {} }), 'utf8');
    fs.renameSync(tmp, p);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (e2) { /* 临时文件也没了 */ }
    throw e;
  }
}
/** 这个会话的记忆开没开：没有记录 = 跟随全局默认（开）。 */
function memModeOn(sid) {
  const k = String(sid || '').replace(/^session-/, '');
  if (!k) return true;
  const s = readMemMode().sessions[k];
  return !(s && s.on === false);
}
// 按 sid 分键缓存（2026-12-18 晚修）：以前是单个对象，先来一个无 sid 的请求就把「全部条数」缓存 60 秒，
// 之后带 sid 的面板也读到旧数字（截图里 145 / 已加载 42 就是这么来的）。
const MEM_STAT_CACHE = new Map();
const MEM_MODE_MAX = 500;
function setMemModeOn(sid, on) {
  const k = String(sid || '').replace(/^session-/, '');
  const j = readMemMode();
  if (!k) { j.def = on !== false; }
  else { j.sessions[k] = { on: on !== false, at: new Date().toISOString() }; }
  // 会话开关账本只留最近 500 个会话：它是本机偏好，不是审计日志，不裁会无限增长。
  const entries = Object.entries(j.sessions);
  if (entries.length > MEM_MODE_MAX) {
    entries.sort((a, b) => String((b[1] && b[1].at) || '').localeCompare(String((a[1] && a[1].at) || '')));
    j.sessions = Object.fromEntries(entries.slice(0, MEM_MODE_MAX));
  }
  writeMemMode(j);
  return j;
}

export function apply(ctx, config = {}) {
  // volatile 字段在宿主里是访问器（.get()），统一解包；缺省回落 DEFAULTS
  const unwrap = (v) => (v && typeof v === 'object' && typeof v.get === 'function' ? v.get() : v);
  const cfg = { ...DEFAULTS };
  for (const k of Object.keys(cfg)) {
    const v = unwrap(config[k]);
    if (v !== undefined && v !== null) cfg[k] = v;
  }
  let cached = null;
  let seq = 0;

  // 工具按需加载已拆分为独立插件 dsh-ondemand-tools：主插件这里不挂载任何门控钩子；
  // 用户安装扩展后，本插件的「设置 → 工具加载」页经 ctx.get('dshOndemandTools') 单向联动它的配置与状态。
  // 卡死自愈：模型请求没有超时，provider 卡住时界面会一直「正在加载」且暂停无效。
  // 这里按 step/start → 首个 assistant 事件的时间差判断，超时就替用户取消这一轮。
  if (Number(cfg.stallAbortSec) > 0) {
    try {
      const watchDir = resolveDataDir(cfg.dataDir);
      ctx.effect(() => installStallWatch(ctx, {
        thresholdSec: Number(cfg.stallAbortSec) || 240,
        logFile: path.join(watchDir, 'stall-watch.jsonl'),
        warn: (m) => console.warn('[agiep-2048] ' + m),
      }), 'agiep-2048: 卡死自愈');
    } catch (e) { console.warn('[agiep-2048] 卡死自愈未挂上:', String((e && e.message) || e)); }
  }

  /** 凭据文件：只读解析，具体用哪一块由调用方按需校验（本地 embedding 时不需要 zilliz）。 */
  function secrets() {
    if (cached) return cached;
    // 绝对路径不能走 path.join（Windows 上会拼成 E:\Agi\E:\Agi\...），必须 resolve
    const p = secretsPathResolved();
    if (!fs.existsSync(p)) {
      throw new Error('缺少凭据文件 ' + p + '：先在设置页填「云端地址 / Token」，或放到这个路径');
    }
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    cached = j;
    return cached;
  }
  function secretsPathResolved() {
    const raw = String(cfg.secretsPath || '').trim();
    if (raw) return path.resolve(expandHome(raw));
    return path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'agi-explore', 'secrets.json');
  }
  /** 写入云端凭据（只改 uri/token，其它字段原样保留）；文件不在就新建。 */
  function writeCloudCreds(uri, token) {
    const p = secretsPathResolved();
    let j = {};
    try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { j = {}; }
    j.zilliz = Object.assign({}, j.zilliz || {});
    if (uri) j.zilliz.uri = String(uri).trim();
    if (token) j.zilliz.token = String(token).trim();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
    cached = j;
    return { path: p, uri: j.zilliz.uri || '', tokenSet: !!j.zilliz.token };
  }
  /** 写入 embedding 服务的 API key（只动 siliconflow.apiKey，其余凭据原样保留）。 */
  function writeApiKey(key) {
    const p = secretsPathResolved();
    let j = {};
    try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { j = {}; }
    j.siliconflow = Object.assign({}, j.siliconflow || {});
    const v = String(key || '').trim();
    if (v) j.siliconflow.apiKey = v;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
    cached = j;
    const cur = j.siliconflow.apiKey || '';
    return { path: p, keySet: !!cur, len: cur.length };
  }
  function requireZilliz() {
    const s = secrets();
    if (!s.zilliz?.token || !s.zilliz?.uri) throw new Error('云端凭据不全：在设置页填「云端地址」和「Token」');
    return s;
  }
  function requireApi() {
    const s = secrets();
    if (!s.siliconflow?.apiKey) throw new Error('凭据缺少 siliconflow.apiKey（云端 embedding 用）');
    return s;
  }

  /** 取一条文本的向量：provider = none（纯关键词）/ local（本机 embedding 服务）/ api（云端 OpenAI 兼容端点）。 */
  async function embed(text, kind) {
    const provider = String(cfg.embeddingProvider || 'none');
    if (provider === 'none') throw new Error('未启用向量：embeddingProvider = none（检索走关键词）');
    // 2026-12-16：PTC 运行时不会替工具校验 required。experience_learn 被用错参数名（lesson 而不是 text）时
    // args.text 是 undefined → JSON.stringify 把 [undefined] 写成 [null] → SiliconFlow 回 400
    // 「embed failed: 400（api）」，看起来像服务挂了。在这里兜底，把错误说清楚。
    if (typeof text !== 'string' || !text.trim()) throw new Error('embed: 文本为空（检查调用参数名与必填项，没有发出请求）');
    if (provider === 'builtin') {
      const r = await embedBuiltin(text, cfg.builtinDir);
      return r.vec;
    }
    let url, headers, model;
    if (provider === 'local') {
      url = cfg.localEmbeddingEndpoint;
      headers = { 'content-type': 'application/json' };
      model = cfg.localEmbeddingModel;
    } else {
      const s = requireApi();
      url = cfg.embeddingEndpoint;
      headers = { authorization: 'Bearer ' + s.siliconflow.apiKey, 'content-type': 'application/json' };
      model = cfg.embeddingModel;
    }
    const r = await fetchBounded(url, { method: 'POST', headers, body: JSON.stringify({ model, input: [text], prompt_name: kind }) }, TIMEOUTS.search, 'embed(' + provider + ')');
    if (!r.ok) throw new Error('embed failed: ' + r.status + '（' + provider + '）');
    const j = await r.json();
    // Ollama /api/embed 回 { embeddings: [[...]] }；OpenAI 兼容回 { data: [{ embedding: [...] }] }
    const v = (j.data && j.data[0] && j.data[0].embedding) || (j.embeddings && j.embeddings[0]) || j.embedding;
    if (!Array.isArray(v) || !v.length) throw new Error('embed 返回里没有向量（' + provider + '）');
    return v;
  }

  async function callZilliz(p, body) {
    const s = requireZilliz();
    const r = await fetchBounded(s.zilliz.uri + p, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + s.zilliz.token,
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    }, TIMEOUTS.write, 'zilliz ' + p);
    const j = await r.json();
    if (j.code !== 0) throw new Error('zilliz ' + p + ' failed: ' + (j.message ?? ''));
    return j.data ?? {};
  }

  /** 检索日志：只记查询本身与命中数，不记内容（内容可能含项目私事）。 */
  function logRecall(entry) {
    if (!cfg.recallLog) return;
    try {
      const dir = resolveDataDir(cfg.dataDir);
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, 'recall.jsonl'), JSON.stringify(Object.assign({ at: new Date().toISOString() }, entry)) + '\n');
    } catch { /* 日志写不进去不影响检索 */ }
  }

  /** 重排：Cohere / SiliconFlow 兼容的 /rerank。拿不到凭据或失败就保持原序，不抛。 */
  async function rerankRows(query, rows, k) {
    if (cfg.rerank !== 'endpoint' || rows.length <= 1) return { rows, reranked: false };
    try {
      const s = secrets();
      if (!s.siliconflow?.apiKey) return { rows, reranked: false, note: 'rerank 需要凭据里的 apiKey' };
      const r = await fetchBounded(cfg.rerankEndpoint, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + s.siliconflow.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ model: cfg.rerankModel, query, documents: rows.map((x) => String(x.text || '')), top_n: k }),
      }, TIMEOUTS.search, 'rerank');
      if (!r.ok) return { rows, reranked: false, note: 'rerank HTTP ' + r.status };
      const j = await r.json();
      const list = Array.isArray(j.results) ? j.results : [];
      if (!list.length) return { rows, reranked: false, note: 'rerank 返回空' };
      const max = Math.max(...list.map((x) => Number(x.relevance_score) || 0)) || 1;
      const out = list
        .filter((x) => rows[x.index] !== undefined)
        .map((x) => Object.assign({}, rows[x.index], { score: Math.max(0, Math.min(1, (Number(x.relevance_score) || 0) / max)) }));
      return { rows: out, reranked: true };
    } catch (e) {
      return { rows, reranked: false, note: 'rerank 失败：' + String((e && e.message) || e).slice(0, 120) };
    }
  }

  /** 云端集合的向量维度（describe 一次，按集合名缓存 5 分钟）。读不到就回 null，不阻断调用。 */
  let dimCache = { at: 0, name: '', dim: null, metric: null };
  async function collectionDim(force) {
    if (cfg.vectorMode !== 'cloud') return { dim: null, metric: null, known: false, why: 'local 模式不锁维度' };
    if (!force && dimCache.name === cfg.collection && Date.now() - dimCache.at < 300000) {
      return { dim: dimCache.dim, metric: dimCache.metric, known: dimCache.dim !== null };
    }
    try {
      const d = await callZilliz('/v2/vectordb/collections/describe', { collectionName: cfg.collection });
      const f = (d.fields || []).find((x) => x.name === 'vector');
      const p = f && (f.params || []).find((x) => x.key === 'dim');
      const dim = p ? Number(p.value) : null;
      const metric = ((d.indexes || [])[0] || {}).metricType || null;
      dimCache = { at: Date.now(), name: cfg.collection, dim, metric };
      return { dim, metric, known: dim !== null };
    } catch (e) {
      return { dim: null, metric: null, known: false, why: String((e && e.message) || e).slice(0, 160) };
    }
  }

  // 会话内召回缓存 + 「最近两轮召回过的条目」：都是纯内存，不改盘
  const recallCache = new RecallCache({ ttlMs: 600000, max: 30 });
  const recallRecent = new Map();   // sid -> [上一轮 items, 上上轮 items]
  function recentOf(sid) {
    const a = recallRecent.get(String(sid || '')) || [];
    const last = a[a.length - 1] || [];
    const prev = a.length > 1 ? a[a.length - 2] : [];
    return last.concat(prev);
  }
  function rememberRound(sid, items) {
    const k = String(sid || '');
    if (!recallRecent.has(k) && recallRecent.size >= 200) recallRecent.delete(recallRecent.keys().next().value);
    const arr = (recallRecent.get(k) || []).slice(-1);
    arr.push((items || []).map((x) => ({ id: x.id, text: x.text, tags: x.tags, score: x.score, at: x.at })));
    recallRecent.set(k, arr.slice(-2));
  }

  async function search(query, k, opts) {
    const t0 = Date.now();
    const wantK = Math.max(1, Number(k) || 1);
    const pool = Math.min(32, Math.max(wantK * 3, wantK));
    const tagFilter = String((opts && opts.tags) || '').trim().toLowerCase();
    const sidKey = String((opts && opts.sessionId) || '').replace(/^session-/, '');
    // 归属过滤要在排序/截断之前做：否则别的队的/别的会话的条目占满 topK，本队记忆即使相关也会被挤掉。
    const allowedScopes = opts && Array.isArray(opts.allowed) ? opts.allowed : null;
    const scopeMap = (opts && opts.scopeMap) || null;
    const cacheOn = cfg.recallCache !== false && !!sidKey;
  // 配置指纹进 key：改了排序/重排/embedding 参数就是另一条缓存，不会继续喂 10 分钟前的旧结果
  const scopeSig = allowedScopes ? allowedScopes.slice().sort().join(',') : '*';
  const cacheKey = [retrievalSig(cfg), tagFilter, String(wantK), scopeSig, normQuery(query)].join('|');
    recallCache.ttl = Math.max(30, Number(cfg.recallCacheTtlSec) || 600) * 1000;
    if (cacheOn) {
      const hit = recallCache.get(sidKey, cacheKey);
      if (hit) {
        logRecall({ query: String(query).slice(0, 200), mode: cfg.vectorMode, cached: true, kept: hit.length, ms: Date.now() - t0 });
        return { items: hit.map((x) => Object.assign({}, x)), note: '会话缓存命中（0 次远程调用）', cached: true, ms: Date.now() - t0 };
      }
    }
    let rows = [];
    let note = '';
    if (cfg.vectorMode === 'local') {
      const provider = String(cfg.embeddingProvider || 'none');
      let stored = localEntries(cfg.dataDir);
      if (allowedScopes) stored = filterByScope(stored, scopeMap || {}, allowedScopes);
      if (tagFilter) stored = stored.filter((e) => String(e.tags || '').toLowerCase().indexOf(tagFilter) >= 0);
      // 词法用 BM25（IDF + 长度归一）：以前是「命中词数 / 查询词数」，长条目捎带提一句就能压过短结论
      let qvec = null;
      if (provider !== 'none' && stored.some((e) => Array.isArray(e.vec) && e.vec.length)) {
        try { qvec = await embed(query, 'query') } catch (e) {
          note = '向量化失败，退回关键词：' + String((e && e.message) || e).slice(0, 120);
        }
      }
      rows = rankCandidates({ cand: stored, qvec: qvec, query: query, cfg: cfg })
        .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, pool);
      if (!note && provider === 'none') note = '关键词 BM25 打分（embeddingProvider = none）';
    } else {
      const prov = String(cfg.embeddingProvider || 'api');
      if (prov === 'none') {
        throw new Error('cloud 模式必须有向量模型：把「向量模型」改成云端 API 或本机服务，或把「向量库」切回 local');
      }
      const cd = await collectionDim();
      if (prov === 'builtin') {
        throw new Error('「自带（进程内）」出 512 维向量，云端集合「' + cfg.collection + '」要 ' + (cd.dim || '?') + ' 维：维度不一致写不进去。把「向量模型」改成云端 API，或把「向量库」切回 local');
      }
      const vec = await embed(query, 'query');
      if (cd.dim && vec.length !== cd.dim) {
        throw new Error('当前模型出 ' + vec.length + ' 维向量，云端集合「' + cfg.collection + '」要 ' + cd.dim + ' 维：换一个同维度的模型，或重建集合');
      }
      let d;
      // 云端先多取一些候选再按归属筛：集合里只有 id/text/tags/at 与本地 scopes.json，
      // 不能把归属塞进向量库 filter；取 200 条对当前量级（154 条）足够覆盖全部。
      const fetchLimit = allowedScopes ? Math.min(500, Math.max(pool, 200)) : pool;
      try {
        d = await callZilliz('/v2/vectordb/entities/search', { collectionName: cfg.collection, annsField: 'vector', data: [vec], limit: fetchLimit, outputFields: ['text', 'tags', 'vector'] });
      } catch {
        d = await callZilliz('/v2/vectordb/entities/search', { collectionName: cfg.collection, annsField: 'vector', data: [vec], limit: fetchLimit, outputFields: ['text', 'tags'] });
        note = '集合没有 vector 字段：跳过混合打分与 MMR';
      }
      let cand = d || [];
      if (allowedScopes) cand = filterByScope(cand, scopeMap || {}, allowedScopes);
      const filtered = tagFilter ? cand.filter((x) => String(x.tags || '').toLowerCase().indexOf(tagFilter) >= 0) : cand;
      // 候选打分同样走 rankCandidates：BM25 只在候选集里算（量小、够用），有 vector 才混语义
      rows = rankCandidates({ cand: filtered, qvec: vec, query: query, cfg: cfg });
    }
    const before = rows.length;
    if (cfg.decayHalfLifeDays > 0) rows = rows.map((x) => Object.assign({}, x, { score: x.score * decayFactor(x.at, cfg.decayHalfLifeDays) }));
    rows = applyFloor(rows, cfg.scoreFloor);
    // 重排按条件触发：低分 / 命中少 / 多跳才排（乙b）；master 是 cfg.rerank，默认仍是 off
    const top1 = rows.length ? rows.reduce((m, x) => (Number.isFinite(x.sem) && x.sem > m ? x.sem : m), 0) : null;
    const trig = shouldRerank({ query: query, top1: top1, hits: rows.length, cfg: cfg });
    let rr = { rows: rows, reranked: false };
    if (trig.on) {
      const poolN = Math.max(wantK, Math.min(32, Number(cfg.rerankPool) || 20));
      rr = await rerankRows(query, rows.slice(0, poolN), wantK);
      note = (note ? note + '；' : '') + '重排触发：' + trig.why;
    }
    rows = rr.rows;
    if (rr.note) note = note ? note + '；' + rr.note : rr.note;
    // 去冗余只在有向量时默认生效（关键词-only 时文本相似度认不出「换个说法」，贸然 MMR 会压掉真正相关但用词相近的条目）；
    // 有向量的条目按余弦，同批里没向量的条目退回文本相似度兜底。
    const mmrOn = rows.some((x) => x.vec) && rows.length > wantK && Number(cfg.mmrLambda) < 1;
    if (mmrOn) rows = mmrSelect(rows, cfg.mmrLambda, wantK);
    else rows = rows.slice(0, wantK);
    const items = rows.map((x) => ({ ...(x.id === undefined ? {} : { id: x.id }), text: x.text, tags: x.tags, score: Number(Number(x.score).toFixed(3)), ...(x.mmr === undefined ? {} : { mmr: x.mmr, rank: x.rank }), ...(x.at ? { at: x.at } : {}) }));
    if (mmrOn) note = note ? note + '；已按去冗余重排（score 仍是相关性原分）' : '已按去冗余重排（score 仍是相关性原分）';
    logRecall({ query: String(query).slice(0, 200), mode: cfg.vectorMode, fusion: String(cfg.fusion), tags: tagFilter || undefined, candidates: before, kept: items.length, ms: Date.now() - t0, reranked: rr.reranked, floor: cfg.scoreFloor, mmr: mmrOn });
    if (cacheOn) recallCache.set(sidKey, cacheKey, items);
    return { items, note, ...(cacheOn ? { cached: false } : {}), ms: Date.now() - t0 };
  }

  async function upsert(text, tags, scope) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('经验写入缺少 text：需要一个非空字符串（参数名 text，不是 lesson）');
    // 写入后条数/分类会变：列表与面板的 60 秒缓存先作废，避免刚写完看不到。
    MEM_STAT_CACHE.clear();
    try { CAT_CACHE = { at: 0, val: null }; } catch { /* 声明在后面但不影响调用期 */ }
    if (cfg.vectorMode === 'local') {
      const th = Number(cfg.dedupeThreshold) || 0;
      let vec = null;
      if (String(cfg.embeddingProvider || 'none') !== 'none') {
        try { vec = await embed(text, 'docs') } catch { vec = null; }
      }
      // 写入去重：有向量就比余弦（能抓「换个说法的同一条」），没向量退回文本 Jaccard
      if (th > 0) {
        let best = { sim: 0, id: null };
        // 去重只跟同一条归属里的条目比：跨队/跨会话去重会把 A 队的条目刷新成「已存在」，
        // 而当前队根本看不见它 —— 新教训等于被吞了。
        const localScopes = readScopeMap(cfg.dataDir);
        const wantScope = normScope(scope);
        for (const e of localEntries(cfg.dataDir)) {
          if (normScope(localScopes[String(e.id)]) !== wantScope) continue;
          const sim = vec && Array.isArray(e.vec) ? cosine(vec, e.vec) : textSimilarity(text, e.text);
          if (sim > best.sim) best = { sim, id: e.id };
        }
        if (best.sim >= th) {
          // 不新增：刷新旧条目的 updatedAt（时间衰减从「最近一次确认」算），并记一次复述次数
          localRefresh(cfg.dataDir, best.id);
          return { id: best.id, deduped: true, similarity: Number(best.sim.toFixed(3)), refreshed: true };
        }
      }
      const id = localUpsert(text, tags, cfg.dataDir, vec);
      try { setScope(cfg.dataDir, id, scope); } catch { /* 归属写失败不挡写入 */ }
      const pruned = localPrune(cfg.dataDir, cfg.maxEntries);
      return { id, ...(pruned ? { pruned } : {}) };
    }
    const vec = await embed(text, 'docs');
    const th = Number(cfg.dedupeThreshold) || 0;
    if (th > 0) {
      try {
        // 云端去重同样只认同一归属：先取一小批候选，再按本地 scopes.json 筛出同 scope 的
        const near = await callZilliz('/v2/vectordb/entities/search', { collectionName: cfg.collection, annsField: 'vector', data: [vec], limit: 20, outputFields: ['text', 'tags', 'vector'] });
        const cloudScopes = readScopeMap(cfg.dataDir);
        const wantScope = normScope(scope);
        const top = (near || []).find(function (x) { return normScope(cloudScopes[String(x.id)]) === wantScope; });
        const sim = top && Array.isArray(top.vector) ? cosine(vec, top.vector) : 0;
        if (sim >= th) {
          // 命中去重也要刷「更新时间」：upsert 是整条覆盖，tags 必须带上，否则动态字段会被清掉
          try {
            await callZilliz('/v2/vectordb/entities/upsert', {
              collectionName: cfg.collection,
              data: [{ id: top.id, vector: top.vector, text: String(top.text || ''), tags: String(top.tags || ''), at: new Date().toISOString() }],
            });
          } catch { /* 刷新时间失败不影响“不重复写”这个结论 */ }
          return { id: top.id ?? null, deduped: true, similarity: Number(sim.toFixed(3)) };
        }
      } catch { /* 查不到就去重不了，照写 */ }
    }
    // 主键只用「秒」会让同一秒的两条写入互相覆盖（真发生过）；毫秒 × 1000 + 进程内序号
    seq = (seq + 1) % 1000;
    const id = Date.now() * 1000 + seq;
    await callZilliz('/v2/vectordb/entities/upsert', {
      collectionName: cfg.collection,
      data: [{ id, vector: vec, text, tags: tags ?? '', at: new Date().toISOString() }],
    });
    try { setScope(cfg.dataDir, id, scope); } catch { /* 归属写失败不挡写入 */ }
    return { id };
  }
  registerRouterTools(ctx, cfg);
  // 启动后给负责人补一条待审议提醒（存量积压只提醒一次；新提交走 team_report / team_board_update 的即时通知）。
  try {
    ctx.inject(['sessionController'], (scCtx) => ctx.effect(() => {
      const sc = scCtx.get('sessionController');
      if (!sc || typeof sc.prompt !== 'function') return () => {};
      const timer = setTimeout(() => { try { notifyStaleReviews(sc); } catch {} }, 4000);
      try { timer.unref && timer.unref(); } catch {}
      return () => { try { clearTimeout(timer); } catch {} };
    }, 'agiep-2048: 待审议启动提醒'));
  } catch (e) { console.warn('[agiep-2048] review reminder unavailable:', String((e && e.message) || e)); }

  // 成员写 scratch 不再每次弹权限：会话建出来时就把 scratch 根注册成它的可写区，
  // 之后 write/edit 直接写不再走 approval。Windows 子进程（pwsh/bash）不认这个授权——
  // dsh-bash-sandbox / dsh-pwsh-sandbox 里没有 writableRoot 逻辑，ACL 沙箱只围 workspace，
  // 所以子进程写 scratch 仍会弹（照实记录，不绕过）。
  try {
    const scratchRoot = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'cache', 'scratch');
    const scratchDisposes = new Map();
    ctx.on('agent/created', ({ agent }) => {
      try {
        const session = agent && agent.session;
        const sid = session ? String(session.id || '') : '';
        if (!sid || !memberTeamOf(sid)) return;   // 只给团队成员（含负责人）
        if (!fs.existsSync(scratchRoot)) { try { fs.mkdirSync(scratchRoot, { recursive: true }); } catch {} }
        if (!fs.existsSync(scratchRoot)) return;
        const sp = ctx.get('sandboxPolicy');
        if (!sp || typeof sp.registerWritableRoot !== 'function') return;
        const dispose = sp.registerWritableRoot(session, scratchRoot);
        scratchDisposes.set(sid, dispose);
      } catch {}
    });
    // 注销必须按会话圈定作用域：宿主的 agent/disposed 对每个销毁的 agent 都触发
    // （见 dsh-api-session-controller/lib/index.js:1727，载荷 { agent }）。
    // 以前在 created 里逐会话再挂一个不过滤的 disposed 监听——任何一个会话销毁
    // 都会把**所有**团队的 scratch 可写区一起注销，第二个成员起会话又弹权限。
    ctx.on('agent/disposed', ({ agent }) => {
      const sid = agent && agent.session ? String(agent.session.id || '') : '';
      const dispose = scratchDisposes.get(sid);
      if (!dispose) return;
      scratchDisposes.delete(sid);
      try { dispose(); } catch {}
    });
  } catch (e) { console.warn('[agiep-2048] scratch root hook unavailable:', String((e && e.message) || e)); }

  /** 宿主实时会话的工作目录 → 项目归属；取不到返回空串。 */
  function projectScopeOfSession(sid) {
    const bare = String(sid || '').replace(/^session-/, '');
    if (!bare) return '';
    try {
      const sv = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : null;
      let sess = sv && typeof sv.get === 'function' ? (sv.get('session-' + bare) || sv.get(bare)) : null;
      if (!sess) {
        const ag = ctx && typeof ctx.get === 'function' ? ctx.get('agents') : null;
        const a = ag && typeof ag.get === 'function' ? ag.get('session-' + bare) : null;
        sess = a && a.session;
      }
      const cwd = sess && sess.header && sess.header.cwd;
      return typeof cwd === 'string' && cwd ? projectScopeOf(cwd) : '';
    } catch { return ''; }
  }
  /** 工具调用方的会话目录 → 项目归属（exec.agent.session.header.cwd）；取不到返回空串。 */
  function projectScopeOfExec(exec) {
    try {
      const cwd = exec && exec.agent && exec.agent.session && exec.agent.session.header && exec.agent.session.header.cwd;
      return typeof cwd === 'string' && cwd ? projectScopeOf(cwd) : '';
    } catch { return ''; }
  }
  /** viewTeamId：团队页「只看不绑」正在看的队；给了就把该队加入可见/可归属范围，
   *  这样记忆不跟当前对话所属走，团队页看哪个队就显示哪个队的团队记忆。不传时只有公共 + 本会话所属团队。
   *  团队记忆继承（2026-12-21）：teamIds 是「自己的队」（可写、可改归属），
   *  readTeamIds = teamIds + 它们 memoryFrom 里挂的旧团队（只读放行；新队自动继承旧队记忆）。 */
  function scopeCtx(sid, viewTeamId, projectScope) {
    const key = String(sid || '').replace(/^session-/, '');
    const extra = String(viewTeamId || '').trim().replace(/^team:/, '');
    // 项目归属：会话的工作目录（同项目会话互通，换目录看不到），不存路径本身。
    const proj = /^project:[\w.-]{1,80}$/.test(String(projectScope || '')) ? String(projectScope) : projectScopeOfSession(key);
    // 一个会话可能在多个队（同一负责人会话带两个队）：把每个所属团队都加入可见范围。
    // 可见范围 = 公共 + 当前项目 + 所属团队（非团队的项目细节走项目，公共只放通用）。
    const teamIds = [];
    const teamNames = {};
    const all = [];
    try {
      const data = readTeams() || {};
      for (const t of data.teams || []) {
        if (!t || !t.id) continue;
        all.push(t);
        if (t.id === extra && teamIds.indexOf(t.id) < 0) {
          teamIds.push(t.id);
          teamNames[t.id] = String(t.name || t.id);
          continue;
        }
        const isMember = (t.members || []).some(function (m) { return String((m && m.sessionId) || '').replace(/^session-/, '') === key; });
        const isOrigin = !!(t.origin && String(t.origin.sessionId || '').replace(/^session-/, '') === key);
        if ((isMember || isOrigin) && teamIds.indexOf(t.id) < 0) {
          teamIds.push(t.id);
          teamNames[t.id] = String(t.name || t.id);
        }
      }
    } catch { /* 团队存档读不到就只按公共 */ }
    const readTeamIds = teamIds.slice();
    for (let i = 0; i < readTeamIds.length; i++) {
      const t = all.find(function (x) { return x.id === readTeamIds[i]; });
      const srcs = t && Array.isArray(t.memoryFrom) ? t.memoryFrom : [];
      for (const raw of srcs) {
        const id = String(raw || '').trim().replace(/^team:/, '');
        if (!id || readTeamIds.indexOf(id) >= 0) continue;
        readTeamIds.push(id);
        if (!teamNames[id]) {
          const st = all.find(function (x) { return x.id === id; });
          teamNames[id] = st ? String(st.name || id) : id;
        }
      }
    }
    return { allowed: scopesFor(key, readTeamIds, proj), map: readScopeMap(cfg.dataDir), teamId: teamIds[0] || '', teamIds: teamIds, readTeamIds: readTeamIds, teamNames: teamNames, project: proj };
  }

  /** 面板改归属：公共 / 项目（仅当前项目）/ 团队（仅自己的队）。返回 { scope } 或 { error }。
   *  防越权：不能把条目挪进自己不在的队或别的项目；旧 session 参数兼容为公共。 */
  function targetScope(raw, sid, scx) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return { error: '缺少归属 scope' };
    if (s === 'global' || s === 'session' || s.indexOf('session:') === 0) return { scope: 'global' };
    if (s === 'project' || s === 'workspace') {
      if (!scx.project) return { error: '当前会话没有工作目录，不能设为项目记忆' };
      return { scope: scx.project };
    }
    if (s.indexOf('project:') === 0) {
      if (!scx.project || s !== scx.project) return { error: '不能把记忆放进别的项目（只能放当前工作目录对应的项目）' };
      return { scope: s };
    }
    if (s === 'team') {
      if (!scx.teamIds.length) return { error: '当前对话不在任何团队里，不能设为团队记忆' };
      if (scx.teamIds.length > 1) return { error: '你在多个团队里，要指定 teamId 才知道放哪个队' };
      return { scope: 'team:' + scx.teamIds[0] };
    }
    if (s.indexOf('team:') === 0) {
      const tid = s.slice(5);
      if (scx.teamIds.indexOf(tid) < 0) return { error: '不能把记忆放进你不在的团队：' + tid };
      return { scope: s };
    }
    return { error: '不认识的归属：' + s.slice(0, 80) };
  }

  /** 按 id 读一条记忆（云端/本地统一形状），找不到返回 null。改/删/列表工具都走这里。 */
  async function memRow(rawId) {
    const nid = Number(rawId);
    if (!Number.isFinite(nid)) return null;
    if (cfg.vectorMode === 'cloud') {
      const rows = await callZilliz('/v2/vectordb/entities/query', { collectionName: cfg.collection, filter: 'id in [' + nid + ']', limit: 1, outputFields: ['text', 'tags', 'at'] });
      const x = Array.isArray(rows) ? rows[0] : null;
      if (!x) return null;
      return { id: x.id, text: String(x.text || ''), tags: String(x.tags || ''), at: atOf(x) };
    }
    const e = localEntries(cfg.dataDir).find((x) => String(x.id) === String(rawId));
    if (!e) return null;
    return { id: e.id, text: e.text, tags: e.tags || '', at: e.updatedAt || e.at || null };
  }
  /** 读一条并挂上它当前的归属（归一化后的 scope）。 */
  async function memExisting(rawId, map) {
    const r = await memRow(rawId);
    if (!r) return null;
    return Object.assign({}, r, { scope: normScope((map || {})[String(r.id)]) });
  }
  /** 改/删/改归属后：条数缓存、分类计数、会话召回缓存一起作废，免得面板与检索继续吃旧数据。 */
  function memCachesDrop() {
    MEM_STAT_CACHE.clear();
    CAT_CACHE = { at: 0, val: null };
    try { recallCache.clear(); } catch { /* 缓存还没建起来也无所谓 */ }
  }
  /** 编辑一条记忆（面板 HTTP 与 experience_manage 工具共用同一条写入路径）：只改 scope 不重算向量。 */
  async function memApplyEdit(old, next) {
    const oldText = String(old.text || '');
    const oldTags = String(old.tags || '');
    const wantText = next.text === undefined ? oldText : String(next.text).trim();
    const wantTags = next.tags === undefined ? oldTags : String(next.tags == null ? '' : next.tags);
    const nextScope = next.scope || old.scope;
    if (wantText !== oldText.trim() || wantTags !== oldTags) {
      if (cfg.vectorMode === 'cloud') {
        const vec = await embed(wantText, 'docs');
        await callZilliz('/v2/vectordb/entities/upsert', { collectionName: cfg.collection, data: [{ id: Number(old.id), vector: vec, text: wantText, tags: wantTags, at: new Date().toISOString() }] });
      } else {
        const patch = { text: wantText, tags: wantTags };
        // 本地模式也会存向量（builtin / local / api）：改了正文必须用同一个写入 prompt（'docs'）重算，否则 MMR/去重还按旧语义。
        if (wantText !== oldText.trim() && String(cfg.embeddingProvider || 'none') !== 'none') patch.vec = await embed(wantText, 'docs');
        if (!localEdit(cfg.dataDir, old.id, patch)) return false;
      }
    }
    if (nextScope !== old.scope) setScope(cfg.dataDir, old.id, nextScope);
    memCachesDrop();
    return true;
  }
  /** 删除一条记忆（云端/本地），同时清掉归属映射。 */
  async function memApplyDelete(old) {
    if (cfg.vectorMode === 'cloud') {
      await callZilliz('/v2/vectordb/entities/delete', { collectionName: cfg.collection, filter: 'id in [' + Number(old.id) + ']' });
    } else if (localDelete(cfg.dataDir, Number(old.id)) === 0) return false;
    try { dropScope(cfg.dataDir, old.id); } catch { /* 归属表坏了不影响删条目 */ }
    memCachesDrop();
    return true;
  }
  /** 条目的更新时间：优先 at / updatedAt；云端历史条目没有这两个字段，
   *  但主键是 Date.now()*1000 + 序号（见 upsert），能反推写入毫秒——别在界面上把它们显示成空白。 */
  function atOf(e) {
    const a = (e && (e.at || e.updatedAt)) || null;
    if (a) return a;
    const id = Number(e && e.id);
    if (Number.isFinite(id) && id > 1e12) {
      try { return new Date(Math.floor(id / 1000)).toISOString(); } catch { return null; }
    }
    return null;
  }
  /** 分类计数（tags 按 , 和 / 切开）：面板的「分类」下拉与条数用它，整体算一次缓存 60 秒。 */
  let CAT_CACHE = { at: 0, val: null };
  async function memCats() {
    const now = Date.now();
    if (CAT_CACHE.val && now - CAT_CACHE.at < 60000) return CAT_CACHE.val;
    let all = [];
    try {
      if (cfg.vectorMode === 'cloud') {
        const rows = await callZilliz('/v2/vectordb/entities/query', { collectionName: cfg.collection, filter: 'id > 0', limit: 2000, outputFields: ['tags'] });
        all = Array.isArray(rows) ? rows : [];
      } else all = localEntries(cfg.dataDir);
    } catch { all = []; }
    const m = new Map();
    for (const e of all) {
      for (const t of String((e && e.tags) || '').split(/[,\/]/).map((s) => s.trim()).filter(Boolean)) m.set(t, (m.get(t) || 0) + 1);
    }
    const val = { total: all.length, cats: Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })) };
    CAT_CACHE = { at: now, val };
    return val;
  }

  /** 工具第二参数 exec 里的会话 id（不信模型自报）。 */
  function sidOfExec(exec) {
    try { return String((exec && exec.agent && exec.agent.session && exec.agent.session.id) || '').replace(/^session-/, ''); } catch { return ''; }
  }

  // 「说话风格作用于哪些预设」：提示词回调里拿得到会话预设就照它判；拿不到就按旧口径全部生效，并在自检端点里如实说
  const presetIdsOf = function (sub) {
    const ids = [];
    const push = function (v) { const s = String(v == null ? '' : v).trim(); if (s && ids.indexOf(s) < 0) ids.push(s) };
    // 宿主 assembleContextFor(agent) 传的是 { agent, session: agent.session, scope: agent }，
    // 预设落在 session.header.agentPreset（dsh-session 头部字段）上，不在 session 顶层；
    // 以前只看顶层，真实宿主里永远拿不到预设 id（scopeSeen 恒 false）。
    const fromHeader = function (o) {
      const h = o && typeof o === 'object' ? o.header : null;
      if (!h || typeof h !== 'object') return;
      for (const kk of ['agentPreset', 'preset', 'presetId']) push(h[kk]);
    };
    const visit = function (o, depth) {
      if (!o || typeof o !== 'object' || depth > 6) return;
      for (const k of ['agentPreset', 'preset', 'presetId']) push(o[k]);
      fromHeader(o);
      for (const k of ['session', 'agent']) {
        const inner = o[k];
        if (!inner || typeof inner !== 'object') continue;
        for (const kk of ['agentPreset', 'preset', 'presetId']) push(inner[kk]);
        fromHeader(inner);
        if (inner.session && typeof inner.session === 'object') { for (const kk of ['agentPreset', 'preset', 'presetId']) push(inner.session[kk]); fromHeader(inner.session); }
      }
      for (const k of ['scope', 'scoped', 'layers', 'ctx']) if (o[k] && typeof o[k] === 'object') visit(o[k], depth + 1);
    };
    visit(sub, 0);
    return ids;
  };
  const toneApplies = function (sub) {
    const want = Array.isArray(cfg.tonePresets) ? cfg.tonePresets.map((v) => String(v || '')).filter(Boolean) : [];
    if (!want.length) return true;
    const got = presetIdsOf(sub);
    if (!got.length) return true;                 // 宿主没交会话预设：照旧全部生效（自检端点会标 scopeSeen=false）
    toneScopeSeen = true;
    return got.some((id) => want.indexOf(id) >= 0);
  };

  // 表达口径：设置页「术语程度」+「说话长度」→ 一段随配置变化的提示词段（写在工具说明之后，不动住 preset 文本）
  // 作用模式是 host 时整段不注册：插件不插话，宿主 / 预设的口风原样生效。改这一项要插件重载一次。
  if (cfg.toneMode === 'plugin') {
    ctx.effect(() => {
      try {
        return ctx.systemPrompt.section({
          name: 'agiep-2048:jargon',
          order: 900,
          text: (sub) => (toneApplies(sub) ? jargonPrompt(cfg.jargonLevel, cfg.toneLength) : ''),
        });
      } catch (e) {
        console.warn('[agiep-2048] jargon section unavailable:', String((e && e.message) || e));
        return;
      }
    }, 'agiep-2048: 表达口径（术语程度 / 长度 / 预设）');
  }

  // 负责人常驻协议（2026-12-18；2026-12-31 拆动态）：静态规则留在系统提示（每一步不变，命中前缀缓存），
  // 成员负载/看板计数改由 ctx.systemPrompt.context 挂到尾部上下文，内容变了才发一条替换快照，
  // 不会因为派活/验收把整段 system prompt 改写。只对「负责人且队里有成员」生效，其他会话返回空串不占上下文。
  let leadStateViaContext = false;
  const leadSidOf = (sub) => {
    const a = sub && sub.agent;
    const raw = (a && a.session && a.session.id) || (a && a.id) || (sub && sub.sessionId) || '';
    return String(raw).replace(/^session-/, '');
  };
  ctx.effect(() => {
    try {
      return ctx.systemPrompt.section({
        name: 'agiep-2048:team-lead',
        order: 880,
        text: (sub) => {
          try {
            const sid = leadSidOf(sub);
            return leadStateViaContext ? leadProtocolStaticFor(sid) : leadProtocolFor(sid);
          } catch (e) { return ''; }
        },
      });
    } catch (e) {
      console.warn('[agiep-2048] lead protocol section unavailable:', String((e && e.message) || e));
      return;
    }
  }, 'agiep-2048: 负责人常驻协议（静态规则，先建目标、先派活）');
  // 负责人动态状态（成员负载/看板计数）：官方尾部上下文，内容不变时宿主不会追加新消息，变了才替换，旧缓存前缀不受影响。
  if (ctx.systemPrompt && typeof ctx.systemPrompt.context === 'function') {
    ctx.effect(() => {
      try {
        const base = typeof ctx.systemPrompt.getContextOrder === 'function' ? ctx.systemPrompt.getContextOrder('PLUGIN_CLIS') : NaN;
        const order = Number.isFinite(base) ? base + 1 : 221;
        const dispose = ctx.systemPrompt.context({
          name: 'agiep-2048:team-lead-state',
          order,
          interpolate: false,
          text: (sub) => {
            try { return leadProtocolStateFor(leadSidOf(sub)); } catch (e) { return ''; }
          },
        });
        leadStateViaContext = true;
        return dispose;
      } catch (e) {
        console.warn('[agiep-2048] lead protocol context unavailable:', String((e && e.message) || e));
        return;
      }
    }, 'agiep-2048: 负责人动态状态（尾部上下文，不破坏系统提示缓存）');
  }

  // 团队群聊常驻规范（2026-12-29）：说人话、负责人先回用户再做再汇报、空闲队员顺手看群聊偶尔接话。
  ctx.effect(() => {
    try {
      return ctx.systemPrompt.section({
        name: 'agiep-2048:team-chat',
        order: 875,
        text: (sub) => {
          try {
            const a = sub && sub.agent;
            const raw = (a && a.session && a.session.id) || (a && a.id) || (sub && sub.sessionId) || '';
            return teamChatFor(String(raw).replace(/^session-/, ''));
          } catch (e) { return ''; }
        },
      });
    } catch (e) {
      console.warn('[agiep-2048] team chat section unavailable:', String((e && e.message) || e));
      return;
    }
  }, 'agiep-2048: 团队群聊规范（说人话、先回复再做事、空闲队员可接话）');

  // 建团队提示（所有会话；已进团队/配置 teamTools=never 时返回空串）：普通对话也要知道用户要求建队可以直接调 team_create。
  ctx.effect(() => {
    try {
      return ctx.systemPrompt.section({
        name: 'agiep-2048:team-create',
        order: 878,
        text: (sub) => {
          try {
            const a = sub && sub.agent;
            const raw = (a && a.session && a.session.id) || (a && a.id) || (sub && sub.sessionId) || '';
            return teamCreateFor(String(raw).replace(/^session-/, ''), cfg);
          } catch (e) { return ''; }
        },
      });
    } catch (e) {
      console.warn('[agiep-2048] team create section unavailable:', String((e && e.message) || e));
      return;
    }
  }, 'agiep-2048: 建团队提示（用户要求建队直接调 team_create，不走宿主审批）');

  // 记忆归属提示（所有会话）：归属分公共/项目/团队；普通会话默认当前项目，单团队默认团队；公共要显式且只收通用；只记值得的、不记隐私。
  // 只在「记忆功能」总开关打开时注册：关掉后一个字都不往提示词里插，免得跟别的记忆插件规则打架。
  if (cfg.memoryEnabled === true) {
    ctx.effect(() => {
      try {
        return ctx.systemPrompt.section({
          name: 'agiep-2048:team-memory',
          order: 870,
          text: (sub) => {
            try {
              const a = sub && sub.agent;
              const raw = (a && a.session && a.session.id) || (a && a.id) || (sub && sub.sessionId) || '';
              return memoryScopeFor(String(raw).replace(/^session-/, ''));
            } catch (e) { return ''; }
          },
        });
      } catch (e) {
        console.warn('[agiep-2048] team memory section unavailable:', String((e && e.message) || e));
        return;
      }
    }, 'agiep-2048: 团队记忆归属（非团队进公共；团队要 teamId；只记值得的，不记隐私）');
  }

  // 团队作战手册（2026-12-22）：Harness² 式自进化沉淀的规则/事实与经验。只有该队手册或经验非空时才出现；
  // 改了手册（探针采用或手动编辑/回滚）从下一个模型步开始生效，所有成员都看到。
  ctx.effect(() => {
    try {
      return ctx.systemPrompt.section({
        name: 'agiep-2048:team-harness',
        order: 865,
        text: (sub) => {
          try {
            const a = sub && sub.agent;
            const raw = (a && a.session && a.session.id) || (a && a.id) || (sub && sub.sessionId) || '';
            return teamHarnessFor(String(raw).replace(/^session-/, ''), cfg.dataDir);
          } catch (e) { return ''; }
        },
      });
    } catch (e) {
      console.warn('[agiep-2048] team harness section unavailable:', String((e && e.message) || e));
      return;
    }
  }, 'agiep-2048: 团队作战手册（探针验证过的规则与经验）');

  // 工具用法与失败恢复（2026-12-25）：近 14 天 160 个会话里，失败大头不是插件坏了，而是
  // run_code 写法/超时、参数名记错（web_search 的 queries、job_output 的 job_id）、pwsh 输出不可序列化、
  // edit old_string 不匹配、grep 正则/拿 asar 虚拟路径去搜。
  // 修订（2026-12-25）：改为无条件对**所有预设**注入 —— 官方 standard/ptc、渊声/浅语、第三方与自定义预设、
  // 子代理会话一律生效，不再按 presetId 过滤；单一来源在本段，原复制在渊声/浅语 persona 里的同一份规则已移除，避免重复。
  const TOOL_RECOVERY_TEXT = [
    '工具用法与失败恢复（按会话里真实踩过的坑整理，照做省一轮重试）：',
    '- 参数名以 schema 为准，拿不准先用 tool_search 查：web_search 传 queries 数组（不是 query）；job_output 传 job_id（不是 jobId），要等就传 wait_ms（不是 wait / timeoutMs）；报 missing required property 按报错补正，别原样重试。工具名以当前可用为准，别调已不存在的旧工具（如 pwsh7_*、ops_*、test_drive）。',
    '- 工具返回值要能无损 JSON 序列化：别传 Buffer、原始二进制或没清理的外部程序输出。pwsh 调 git、pnpm、pip 等外部程序时先设 [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8，长输出另存文件再 read；报 tool result must be losslessly JSON-serializable 就改写 Out-String / ConvertTo-Json，或落盘后用 read 读。',
    '- run_code 是 JS 模块环境，没有 require（用 await import(' + String.fromCharCode(39) + 'node:fs' + String.fromCharCode(39) + ')）；一次只写一小段并检查括号、引号、逗号再跑；大文件/长循环/全目录扫描会超过 120 秒上限，分批做或交给后台任务。',
    '- read 的 limit 不超过 2000、offset 从 0 起，只读需要的片段。改文件前先 read 原文：edit 的 old_string 要逐字一致且不能等于 new_string；找不到或匹配多处就重新读再改。apply_patch 被拒按报错修上下文行。',
    '- grep/glob 的 pattern 是正则（圆括号、点号、+ 要转义）；只搜相关目录，别直接 grep app.asar 虚拟路径（rg 读不了）。',
  ].join('\n');
  ctx.effect(() => {
    try {
      return ctx.systemPrompt.section({
        name: 'agiep-2048:tool-recovery',
        order: 860,
        // 对所有预设无条件生效：不按 presetId 过滤，第三方 / 自定义预设和子代理也都拿到
        text: () => TOOL_RECOVERY_TEXT,
      });
    } catch (e) {
      console.warn('[agiep-2048] tool recovery section unavailable:', String((e && e.message) || e));
      return;
    }
  }, 'agiep-2048: 工具用法与失败恢复（全部预设通用）');

// 负责人隔离（团队级开关，面板一键切换）：开着的时候，负责人的「动手类」工具在 harness 边界被拒 ——
// 这是 tools.guard 的硬拒绝，不是 prompt 商量。只挡动手类，读文件/查日志/派活/审议全放行。
// run_code 不在名单里：PTC 模式下所有工具都从 run_code 进来，拦它等于把负责人彻底关死
// （实测：负责人被锁到连 team_board_add 都调不动）。
const HANDS_ON = new Set(['write', 'edit', 'pwsh', 'job_kill']);
const HANDS_ON_PREFIX = ['document_', 'office_', 'diagram_', 'motion_', 'audio_', 'android_', 'schedule_create', 'schedule_edit'];
try {
  ctx.effect(() => ctx.tools.guard((exec) => {
    try {
      const name = String((exec && exec.name) || '');
      if (!name) return;
      const sid0 = exec.agent && exec.agent.session ? String(exec.agent.session.id) : '';
      if (!sid0) return;
      // 全局「记忆功能」总开关：关着时四个 experience_* 一律拒（插件重载瞬间旧注册还没卸干净时也拦得住）。
      if ((name === 'experience_search' || name === 'experience_recall' || name === 'experience_learn' || name === 'experience_manage') && cfg.memoryEnabled !== true) {
        return { reason: '本插件的记忆功能未开启（设置页 → 基础与记忆 → 记忆功能总开关）。如需记忆请使用你已有的记忆插件；不要调用本插件的 experience_* 工具。', info: { name, code: 'AGIEP_MEMORY_DISABLED' } };
      }
      // 会话级记忆开关：关掉的会话，记忆工具一律不放行（面板顶部的「记忆」开关就是执行端）。
      if ((name === 'experience_search' || name === 'experience_recall') && !memModeOn(sid0)) {
        return { reason: '本会话的记忆已关闭（气泡面板顶部的「记忆」开关）。需要查记忆时先打开它；现在请直接依据上下文回答，不要编造记忆内容。', info: { name, code: 'AGIEP_MEMORY_OFF' } };
      }
      // 团队成员（含负责人）一律禁用子代理：团建的意义就是靠队友协作，
      // 队员自己再开子代理 = 绕开派活、绕开审议，产出也没人验收。
      if (name === 'subagent' || name === 'subagent_fork' || name === 'spawn_teammate') {
        const team = memberTeamOf(sid0);
        if (team) {
          const others = team.members.filter((m) => m.role).map((m) => m.role).join('、') || '队友'
          return {
            reason: '你在团队「' + team.name + '」里（' + (team.isLead ? '负责人' : '成员') + '），不能用子代理。' +
              '活要走团队：' + (team.isLead
                ? 'team_assign 派给 ' + team.members.filter((m) => !m.isLead).map((m) => m.role).join('、') + '，收活走 team_board_update 审议。'
                : 'team_report 交摘要给负责人，需要帮手就请负责人派（其它队友：' + others + '）。') +
              '不在团队里的会话不受这条限制。',
            info: { name: name, code: 'AGIEP_NO_SUBAGENT_IN_TEAM' },
          };
        }
      }
      if (!HANDS_ON.has(name) && !HANDS_ON_PREFIX.some((p) => name.indexOf(p) === 0)) return;
      const sid = sid0;
      const team = leadGuardTeam(sid);
      if (!team) return;
      const others = team.members.filter((m) => !m.isLead).map((m) => m.role).join('、') || '（还没有成员）';
      return {
        reason: '「' + name + '」是动手类工具，团队「' + team.name + '」开着负责人隔离（面板上那个开关可以关）。' +
          '负责人只派活与审议：用 team_board_add 把活拆给 ' + others + '，它们交活后用 team_board_update approve / reject。',
        info: { name: name, code: 'AGIEP_LEAD_GUARD' },
      };
    } catch (e) {
      // 静默吞异常会让守卫悄悄失效（memberTeamOf 那次漏 import 就是这样漏掉的）：至少留一行日志
      try { console.warn('[agiep-2048] team guard error:', String((e && e.message) || e)); } catch {}
      return;
    }
  }));
} catch (e) {
  // 拿不到 tools.guard（宿主版本差异）就静默降级：面板上那个开关照样能切，只是不生效
  console.warn('[agiep-2048] lead guard unavailable:', String((e && e.message) || e));
}

  // ── 成员权限申请由负责人代审 ─────────────────────────────────────────
  // 宿主把一次性权限决定挂在 approval/request 瀑布上（fail-closed：没人答就拒）。
  // 团队成员的申请默认在这里放行并记账，不再一条条弹给用户；负责人自己的申请照旧走用户。
  const approvalLogPath = () => approvalLogPathFor(cfg);
  function appendApproval(rec) {
    try { const p = approvalLogPath(); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.appendFileSync(p, JSON.stringify(rec) + String.fromCharCode(10)); } catch {}
  }
  // hook 本身出错时也要留痕：以前 catch 里什么都不做，失效和"没匹配上"在日志里长得一模一样
  function noteHookMiss(kind, detail) {
    appendApproval({ at: new Date().toISOString(), kind: kind, detail: String(detail || '').slice(0, 300) });
  }
  function teamMemberBySession(sid) {
    const key = String(sid || '').replace(/^session-/, '');
    if (!key) return null;
    let data = {};
    try { data = readTeams() || {}; } catch { return null; }
    for (const t of data.teams || []) {
      for (const m of t.members || []) {
        if (String(m.sessionId || '').replace(/^session-/, '') === key) return { team: t, member: m };
      }
    }
    return null;
  }
  try {
    ctx.on('approval/request', (request, next) => {
      try {
        const agent = request && request.agent;
        const sid = agent && agent.session ? String(agent.session.id) : '';
        const hit = teamMemberBySession(sid);
        const toolName = request && request.toolName ? String(request.toolName) : '';
        const reason = request && request.reason ? String(request.reason) : '';
        const callId = request && request.callId ? String(request.callId) : null;
        if (!hit) { noteHookMiss('unmatched', 'sid=' + sid + ' tool=' + toolName); return next(); }
        if (hit.team.approvalMode === 'user') return next();
        if (hit.member && hit.member.isLead === true) return next();
        // 沙箱升级（danger-full-access 那种）不是成员在动手干活，是宿主在问要不要放宽权限。
        // 代审的语义是「成员的日常操作不必吵用户」，盲目放行沙箱升级等于把成员的权限一路放开到整套文件系统，
        // 所以这类请求仍然交给用户点。想全自动就显式配 autoEscalate:true。
        const isEscalation = reason.indexOf('escalate sandbox') === 0;
        if (isEscalation && hit.team.autoEscalate !== true) {
          appendApproval({
            at: new Date().toISOString(), teamId: hit.team.id, team: hit.team.name,
            member: hit.member && hit.member.role, callId: callId, toolName: toolName,
            decision: 'to-user', by: 'lead', note: '沙箱升级交给用户点', reason: reason.slice(0, 200),
          });
          return next();
        }
        appendApproval({
          at: new Date().toISOString(), teamId: hit.team.id, team: hit.team.name,
          member: hit.member && hit.member.role, callId: callId, toolName: toolName,
          decision: 'allowed-once', by: 'lead', reason: reason.slice(0, 200) || undefined,
        });
        return Promise.resolve('allowed-once');
      } catch (e) { noteHookMiss('hook-error', String((e && e.message) || e)); return next(); }
    });
  } catch (e) { console.warn('[agiep-2048] approval hook unavailable:', String((e && e.message) || e)); }

  // 面板要数据，走宿主已有的 webServer：headless profile 没有这个服务，ctx.inject 保证不因此加载失败。
  ctx.inject(['webServer'], (webCtx) =>
    webCtx.effect(() => {
      const server = webCtx.get('webServer');
      if (!server || typeof server.register !== 'function') return () => {};
      const disposers = [
        server.register({ kind: 'exact', path: '/api/agiep-2048/sessions', handler: handleSessions }),
        server.register({ kind: 'exact', path: '/api/agiep-2048/team', handler: (req, res) => handleTeamView(ctx, req, res) }),
        server.register({ kind: 'exact', path: '/api/agiep-2048/models', handler: (req, res) => handleModels(ctx, cfg, req, res) }),
      server.register({ kind: 'exact', path: '/api/agiep-2048/allowlist', handler: (req, res) => handleAllowlist(ctx, cfg, req, res) }),
      server.register({ kind: 'exact', path: '/api/agiep-2048/log', handler: async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://local');
          sendJson(res, 200, await teamLogView(url.searchParams.get('teamId') || '', Number(url.searchParams.get('limit')) || 120));
        } catch (e) {
          sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
        }
      } }),
        server.register({ kind: 'exact', path: '/api/agiep-2048/team/chat', handler: async (req, res) => {
          try {
            const url = new URL(req.url || '/', 'http://local');
            const op = url.searchParams.get('op') || 'history';
            if (op === 'history') {
              sendJson(res, 200, { ok: true, messages: readTeamChat(url.searchParams.get('teamId') || '', Number(url.searchParams.get('limit')) || 50) });
              return;
            }
            // say：面板发一句（from=user）
            const sc = ctx.get('sessionController');
            const payload = payloadOf(req);
            if (!sc) { sendJson(res, 503, { ok: false, error: '宿主没有 sessionController' }); return; }
            const out = await teamSay(sc, { teamId: payload.teamId, from: 'user', text: payload.text, mode: payload.mode });
            sendJson(res, 200, out);
          } catch (e) {
            sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
          }
        } }),
      server.register({ kind: 'exact', path: '/api/agiep-2048/act', handler: (req, res) => handleAct(ctx, cfg, req, res, { collectionDim, embed, requireZilliz, writeApiKey, writeCloudCreds }) }),
      server.register({ kind: 'exact', path: '/api/agiep-2048/memstat', handler: async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://local');
          const payload = (() => { try { return JSON.parse(url.searchParams.get('payload') || '') || {}; } catch (e) { return {}; } })();
          const sid = String(payload.sessionId || url.searchParams.get('sessionId') || '').replace(/^session-/, '');
          const viewTeamId = String(url.searchParams.get('teamId') || payload.teamId || '').trim().replace(/^team:/, '');
          if (payload.on === true || payload.on === false) {
            setMemModeOn(sid, payload.on);
            MEM_STAT_CACHE.clear();   // 开关状态变了，缓存的 on 不能继续用
            sendJson(res, 200, { ok: true, on: payload.on });
            return;
          }
          const now = Date.now();
          const cacheKey = (sid || '(public)') + '|' + viewTeamId;
          const cached = MEM_STAT_CACHE.get(cacheKey);
          if (cached && now - cached.at < 60000) { sendJson(res, 200, cached.val); return; }
          const out = { ok: true, on: memModeOn(sid), count: null, dim: null, model: '', match: null, items: [], statError: '' };
          const provider = String(cfg.embeddingProvider || 'none');
          if (provider !== 'none') out.model = String(cfg.embeddingModel || '');
          let statFailed = false;
          try {
            let all = [];
            if (cfg.vectorMode === 'cloud') {
              const cd = await collectionDim(true);
              if (cd && cd.dim) out.dim = cd.dim;
              const cnt = await callZilliz('/v2/vectordb/entities/query', { collectionName: cfg.collection, filter: '', outputFields: ['count(*)'] });
              const n = Array.isArray(cnt) && cnt[0] ? Number(cnt[0]['count(*)']) : NaN;
              if (Number.isFinite(n)) out.total = n;
              const rows = await callZilliz('/v2/vectordb/entities/query', { collectionName: cfg.collection, filter: 'id > 0', limit: 1000, outputFields: ['text', 'tags', 'at'] });
              all = (Array.isArray(rows) ? rows : []).map((x) => ({ id: x.id, text: String(x.text || ''), tags: String(x.tags || ''), at: atOf(x) }));
            } else {
              all = localEntries(cfg.dataDir).map((e) => ({ id: e.id, text: e.text, tags: e.tags || '', at: e.updatedAt || e.at || null }));
              out.total = all.length;
            }
            // 可见条数永远按「公共 + 所属团队」算；没有 sid 时只剩公共。与 /mem?op=list 用同一套口径，数字不再打架。
            const sc = scopeCtx(sid, viewTeamId);
            const vis = filterByScope(all, sc.map, sc.allowed);
            out.count = vis.length;
            out.items = vis.slice(-3).reverse().map((x) => ({ text: x.text, tags: x.tags || '', at: x.at || null }));
            if (out.model && out.dim) {
              try { const v = await embed('维度检测：这句话只为拿一条向量', 'query'); out.match = v.length === out.dim; } catch (e) { out.match = null; }
            }
          } catch (e) {
            // 查询失败时必须把原因回传且不缓存，否则 60 秒内面板一直显示「可见 ?」查不出为什么
            statFailed = true;
            out.statError = String((e && e.message) || e).slice(0, 200);
          }
          if (!statFailed) {
            if (!MEM_STAT_CACHE.has(cacheKey) && MEM_STAT_CACHE.size >= 200) MEM_STAT_CACHE.delete(MEM_STAT_CACHE.keys().next().value);
            MEM_STAT_CACHE.set(cacheKey, { at: now, val: out });
          }
          sendJson(res, 200, out);
        } catch (e) {
          sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
        }
      } }),
      server.register({ kind: 'exact', path: '/api/agiep-2048/mem', handler: async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://local');
          const op = String(url.searchParams.get('op') || 'list');
          const payload = (() => { try { return JSON.parse(url.searchParams.get('payload') || '') || {}; } catch (e) { return {}; } })();
          const cloud = cfg.vectorMode === 'cloud';
          const listSid = String(url.searchParams.get('sessionId') || payload.sessionId || '').replace(/^session-/, '');
          const viewTeamId = String(url.searchParams.get('teamId') || payload.teamId || '').trim().replace(/^team:/, '');
          const sc = scopeCtx(listSid, viewTeamId);
          // 改/删/调归属前先读到原条目并核对该会话确实看得见，避免凭 id 动别人团队的记忆。
          const existing = async (rawId) => memExisting(rawId, sc.map);
          if (op === 'edit') {
            const id = payload.id;
            const text = String(payload.text || '').trim();
            if (!id || !text) { sendJson(res, 400, { ok: false, error: '缺 id 或 text' }); return; }
            const old = await existing(id);
            if (!old) { sendJson(res, 404, { ok: false, error: '没有这条' }); return; }
            if (sc.allowed.indexOf(old.scope) < 0) { sendJson(res, 403, { ok: false, error: '这条记忆不在你当前可见范围，不能改' }); return; }
            let nextScope = old.scope;
            if (payload.scope !== undefined && String(payload.scope) !== old.scope) {
              const tg = targetScope(payload.scope, listSid, sc);
              if (tg.error) { sendJson(res, 400, { ok: false, error: tg.error }); return; }
              nextScope = tg.scope;
            }
            if (!await memApplyEdit(old, { text, tags: String(payload.tags || ''), scope: nextScope })) {
              sendJson(res, 404, { ok: false, error: '没有这条' });
              return;
            }
            sendJson(res, 200, { ok: true, scope: scopeLabel(nextScope), rawScope: nextScope, scopeChanged: nextScope !== old.scope });
            return;
          }
          if (op === 'scope') {
            const id = payload.id;
            if (!id) { sendJson(res, 400, { ok: false, error: '缺 id' }); return; }
            const old = await existing(id);
            if (!old) { sendJson(res, 404, { ok: false, error: '没有这条' }); return; }
            if (sc.allowed.indexOf(old.scope) < 0) { sendJson(res, 403, { ok: false, error: '这条记忆不在你当前可见范围，不能改归属' }); return; }
            const tg = targetScope(payload.scope, listSid, sc);
            if (tg.error) { sendJson(res, 400, { ok: false, error: tg.error }); return; }
            setScope(cfg.dataDir, id, tg.scope);
            memCachesDrop();
            sendJson(res, 200, { ok: true, scope: scopeLabel(tg.scope), rawScope: tg.scope, changed: tg.scope !== old.scope });
            return;
          }
          if (op === 'del') {
            const id = payload.id;
            if (!id) { sendJson(res, 400, { ok: false, error: '缺 id' }); return; }
            // id 必须是数字：以前不校验，'abc' 会变成 filter `id in [NaN]`（云端直接报错）或本地删 0 条，
            // 而两条路都回 ok:true —— 用户以为删掉了，刷新一看还在。
            const nid = Number(id);
            if (!Number.isFinite(nid)) { sendJson(res, 400, { ok: false, error: 'id 必须是数字：' + String(id).slice(0, 40) }); return; }
            const old = await existing(id);
            // 本地模式删 0 条 = 这条本来就不在：必须说实话，不能回 ok:true
            if (!old) { sendJson(res, 404, { ok: false, error: '没有这条：' + nid }); return; }
            if (sc.allowed.indexOf(old.scope) < 0) { sendJson(res, 403, { ok: false, error: '这条记忆不在你当前可见范围，不能删' }); return; }
            if (!await memApplyDelete(old)) { sendJson(res, 404, { ok: false, error: '没有这条：' + nid }); return; }
            sendJson(res, 200, { ok: true });
            return;
          }
          const q = String(url.searchParams.get('q') || payload.q || '').trim();
          const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || payload.limit) || 20));
          const offset = Math.max(0, Number(url.searchParams.get('offset') || payload.offset) || 0);
          let items = [];
          if (cloud) {
            if (q) {
              const vec = await embed(q, 'query');
              const rows = await callZilliz('/v2/vectordb/entities/search', { collectionName: cfg.collection, annsField: 'vector', data: [vec], limit, outputFields: ['text', 'tags', 'at'] });
              items = (Array.isArray(rows) ? rows : []).map((x) => ({ id: x.id, text: String(x.text || ''), tags: String(x.tags || ''), at: atOf(x), distance: (x.distance == null ? null : Number(x.distance)) }));
            } else {
              const rows = await callZilliz('/v2/vectordb/entities/query', { collectionName: cfg.collection, filter: 'id > 0', limit, offset, outputFields: ['text', 'tags', 'at'] });
              items = (Array.isArray(rows) ? rows : []).map((x) => ({ id: x.id, text: String(x.text || ''), tags: String(x.tags || ''), at: atOf(x) }));
            }
          } else {
            let all = localEntries(cfg.dataDir);
            if (q) all = all.filter((e) => String(e.text || '').toLowerCase().indexOf(q.toLowerCase()) >= 0);
            items = all.slice().reverse().slice(offset, offset + limit).map((e) => ({ id: e.id, text: e.text, tags: e.tags || '', at: e.updatedAt || e.at || null }));
          }
          // 归属过滤：只给这个会话看得见的（全局 + 它的团队 + 它自己）；没带 sessionId 时只有全局
          items = filterByScope(items, sc.map, sc.allowed);
          let cats = []; let totalAll = null;
          try { const cx = await memCats(); cats = cx.cats; totalAll = cx.total; } catch { /* 分类算不出来不影响列表 */ }
          // 归属选项：自己的队 + 继承来的旧队（继承的标 inherited，面板上能区分；改归属仍只允许自己的队）
          const teams = listSid ? sc.readTeamIds.map((id) => ({ id, name: sc.teamNames[id] || id, inherited: sc.teamIds.indexOf(id) < 0 })) : [];
          sendJson(res, 200, { ok: true, items, offset, limit, q, cats, totalAll, teams, hasProject: !!sc.project, sessionId: listSid || null, scopeFiltered: !!listSid });
        } catch (e) {
          sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) });
        }
      } }),
      server.register({ kind: 'exact', path: '/api/agiep-2048/presets', handler: (req, res) => handlePresets(ctx, req, res) }),
      // 设置页展示用：只回安全字段（不碰 secrets / 不做写）
      server.register({ kind: 'exact', path: '/api/agiep-2048/config', handler: (req, res) => {
        sendJson(res, 200, {
          ok: true,
          name: name,
          version: pluginVersion(),
          rev: buildRev(),
          client: clientInfo(),
          // 全部安全字段（凭据文件路径只读展示；token/endpoint 内容从不下发）
          config: (function () {
            const out = {};
            for (const k of Object.keys(DEFAULTS)) out[k] = cfg[k];
            return out;
          })(),
          // 可改清单来自服务端同一份白名单：页面按它分「可改 / 只读」，以后加字段不用再改前端
          editable: PAGE_EDITABLE.slice(),
        });
      } }),

      // 图标：定稿后只留一版，仍按名字+尺寸从 assets/icons 现取（白名单校验，防路径穿越）
      server.register({ kind: 'exact', path: '/api/agiep-2048/icon', handler: (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://local');
          const name = String(url.searchParams.get('name') || '').trim();
          const size = String(url.searchParams.get('size') || '64').trim();
          const ALLOWED = ['L-team-nodes'];
          const SIZES = ['32', '48', '64', '128', '256', '512'];
          if (ALLOWED.indexOf(name) < 0 || SIZES.indexOf(size) < 0) { sendJson(res, 404, { ok: false, error: '没有这个图标' }); return; }
          const file = path.join(here, 'assets', 'icons', name + '-' + size + '.png');
          if (!fs.existsSync(file)) { sendJson(res, 404, { ok: false, error: '图标文件缺失' }); return; }
          const buf = fs.readFileSync(file);
          res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
          res.end(buf);
        } catch (e) {
          try { sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 200) }); } catch {}
        }
      } }),
      server.register({ kind: 'exact', path: '/api/agiep-2048/tags', handler: (req, res) => {
        try { sendJson(res, 200, modelTagsView()); } catch (e) { sendJson(res, 500, { ok: false, error: String((e && e.message) || e).slice(0, 300) }); }
      } }),
      // 体检用的 /diag（档位样本）已删：实测该路径请求恒为 400/401（不是被别的插件占用，是本插件这条 handler 没跑起来），
      // 而它给的样本在 `team_list probe:"models"` 里已经有了，留一条永远 400 的路由只会误导。
      ];
      return () => { for (const d of disposers) { try { d && d(); } catch { /* 卸载失败无所谓 */ } } };
    }),
  );


  // 记忆工具：只在「记忆功能」总开关打开时注册。默认关闭，免得跟别的记忆插件撞工具名 / 抢记忆规则。
  if (cfg.memoryEnabled === true) {
    ctx.tools.register({
      name: 'experience_search',
      description:
        '从项目经验库里检索已经验证过的结论。涉及项目判断、数字、方法时先查一次；查不到就直说没有，不要编造。只在决策点查，不要每步都查。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', description: '要查的问题或关键词' },
          k: { type: 'number', description: '返回条数，默认 3，最多 8' },
          tags: { type: 'string', description: '只看带这个标签的条目（子串匹配，如 cache / 环境）' },
        },
        required: ['query'],
      },
      output: OUT({ type: 'object' }),
      async execute(args, exec) {
        if (cfg.memoryRecall === false) return { query: args.query, mode: cfg.vectorMode, count: 0, items: [], note: '记忆检索已关闭（设置页「记忆检索」开关）' };
        const k = Math.min(8, Math.max(1, Number(args.k ?? cfg.topK)));
        const sidS = sidOfExec(exec);
        const scS = scopeCtx(sidS, undefined, projectScopeOfExec(exec) || projectScopeOfSession(sidS));
        const r = await search(args.query, k, { tags: args.tags, sessionId: sidS, allowed: scS.allowed, scopeMap: scS.map });
        // 只给这个会话看得见的（公共 + 当前项目 + 所属团队）；拿不到会话就只剩公共
        const items = filterByScope(r.items, scS.map, scS.allowed);
        return {
          query: args.query,
          mode: cfg.vectorMode,
          count: items.length,
          items,
          cached: r.cached === true,
          ...(r.ms === undefined ? {} : { ms: r.ms }),
          ...(r.note ? { note: r.note } : {}),
          ...(items.length ? {} : { note: '经验库里没有相关条目，不要编造。' }),
        };
      },
    });

    ctx.tools.register({
      name: 'experience_recall',
      description:
        '把经验库里最相关的几条打包成一段可直接放进上下文的记忆块（有字数上限、自动去冗余）。开工前想一次性把「以前踩过的结论」铺进脑子时用它；只想看结构化结果用 experience_search。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', description: '任务或问题的描述' },
          k: { type: 'number', description: '最多几条，默认与检索条数一致，最多 8' },
          maxChars: { type: 'number', description: '字数上限，默认取配置 recallMaxChars' },
          tags: { type: 'string', description: '只看带这个标签的条目（子串匹配）' },
        },
        required: ['query'],
      },
      output: OUT({ type: 'object' }),
      async execute(args, exec) {
        if (cfg.memoryRecall === false) return { query: args.query, count: 0, chars: 0, block: '【经验库回忆】记忆检索已关闭（设置页「记忆检索」开关）。', note: 'memoryRecall=false' };
        const k = Math.min(8, Math.max(1, Number(args.k ?? cfg.topK)));
        const cap = Number(args.maxChars ?? cfg.recallMaxChars) || 0;
        const sidS = sidOfExec(exec);
        const scS = scopeCtx(sidS, undefined, projectScopeOfExec(exec) || projectScopeOfSession(sidS));
        const r = await search(args.query, k, { tags: args.tags, sessionId: sidS, allowed: scS.allowed, scopeMap: scS.map });
        // 打包：不给模型看浮点分（噪声），带上条目日期；最相关的放开头与结尾（Lost in the Middle）
        const sideR = sidOfExec(exec);
        const vis = filterByScope(r.items, scS.map, scS.allowed);
        // 最近两轮召回过、这次没进候选的条目直接补进块（省一次重复检索的延迟）
        const merged = mergeRecent(vis, recentOf(sideR));
        rememberRound(sideR, vis);
        const block = merged.length
          ? packBlock(edgeOrder(merged), cap, '【经验库回忆 · ' + merged.length + ' 条】', { showScore: false, showDate: true })
          : '【经验库回忆】没有相关条目，不要编造。';
        return { query: args.query, mode: cfg.vectorMode, count: merged.length, chars: block.length, block, cached: r.cached === true, ...(r.ms === undefined ? {} : { ms: r.ms }), ...(r.note ? { note: r.note } : {}) };
      },
    });

    ctx.tools.register({
      name: 'experience_learn',
      description:
        '主动记录，不等用户说「记一下」：每次任务/排查收尾前自检，踩坑、被纠正、验证出可复用做法/项目事实/用户偏好时调用。' +
        '把教训归纳成一句话：写「触发条件 + 结论/做法 + 依据」，别写「这次/刚才」的流水账；写前先 experience_search 查有无同类，碎片、过时、写错的用 experience_manage 合并整理、持续迭代。写之前先确认这条教训成立（有证据），不写猜测。' +
        '归属分三层（学 sage-mem 的 project 类 / dsh-mnemon 的项目档案）：项目（project，默认）/ 团队（team）/ 公共（global）。' +
        '不传 scope 时：单团队默认本团队；其余默认当前项目（按会话工作目录，只在同项目会话可见），不再把普通对话的插件/项目细节塞进公共。' +
        '只有放之四海皆准、跨项目/跨团队都成立的通用方法、工具坑与用户偏好才显式传 scope:"global"；改某个插件/项目里的入口、版本、路径、布局等局部细节写项目，别写公共，也不算通用经验可省略不记。' +
        '记忆只记值得留下的：能加快以后项目的方法、工具坑、环境/项目事实、用户偏好与需求；不记密码/密钥/私人联系方式等隐私，也不记临时进度、待确认猜测、一查就忘的流水账。' +
        '多团队会话要写团队记忆时同时给 scope="team" 和 teamId。' +
        '写错或过期的条目用 experience_manage 改/删；值得跨队共享的用 experience_manage 把 scope 改成 "global"。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string', description: '教训本身，一句话，带适用条件' },
          tags: { type: 'string', description: '分类标签，如 cache / persona / evidence' },
          scope: { type: 'string', enum: ['project', 'team', 'global'], description: '这条给谁看：不传=默认（单团队→本团队；其余→当前项目）/ project=当前项目（只与同工作目录的会话互通，插件/项目局部细节放这里）/ team=本团队（多团队会话需同时给 teamId）/ global=公共，所有对话都能检索，只放跨项目通用的方法、工具坑、用户偏好（隐私与流水账不要放；插件/项目的局部细节别放这里）' },
          teamId: { type: 'string', description: '可选：scope=team 时指定写进哪个团队；多团队会话必须给，单团队可省' },
        },
        required: ['text'],
      },
      output: OUT({ type: 'object' }),
      async execute(args, exec) {
        const a = args && typeof args === 'object' ? args : {};
        // 模型偶尔把参数写成 lesson（描述里写的是「教训」）。schema 仍只声明 text；lesson 仅作兼容别名。
        const text = typeof a.text === 'string' ? a.text : (typeof a.lesson === 'string' ? a.lesson : '');
        if (!text.trim()) return { ok: false, error: 'text 必填（非空字符串）。参数名是 text；lesson 只是兼容别名。本次未写入，也没调用 embedding。' };
        const sid = sidOfExec(exec);
        const scx = scopeCtx(sid, undefined, projectScopeOfExec(exec) || projectScopeOfSession(sid));
        // 归属解析（2026-12-31）：项目（默认，当前工作目录）/ 团队（默认，单团队）/ 公共（显式才写）。
        // 多团队会话（同一负责人同时在两个队）无法猜写哪个队：显式 scope=team 时必须有 teamId，否则报错让模型补。
        const wantTeam = String(a.teamId || '').trim().replace(/^team:/, '');
        const scopeArg = String(a.scope == null ? '' : a.scope).trim();
        let scope;
        if (wantTeam) {
          if (scx.teamIds.indexOf(wantTeam) < 0) return { ok: false, error: 'teamId ' + wantTeam + ' 不是你所在的团队（你在：' + (scx.teamIds.join('、') || '无') + '）。本次未写入。' };
          scope = 'team:' + wantTeam;
        } else if (a.scope === 'team' && scx.teamIds.length > 1) {
          return { ok: false, error: '你在多个团队里（' + scx.teamIds.join('、') + '），scope=team 要同时给 teamId 才知道写哪个队。本次未写入。' };
        } else if (a.scope === 'team' && !scx.teamIds.length) {
          return { ok: false, error: '你不在任何团队里，不能写团队记忆；请用 scope:"global" 或省略 scope 写公共。本次未写入。' };
        } else if (scopeArg === 'project' || scopeArg === 'workspace') {
          if (!scx.project) return { ok: false, error: '当前会话没有工作目录，不能写项目记忆；请用 scope:"global"（仅限跨项目通用）或 scope:"team" + teamId。本次未写入。' };
          scope = scx.project;
        } else if (scopeArg.indexOf('project:') === 0) {
          if (!scx.project || scopeArg !== scx.project) return { ok: false, error: '不能写别的项目的记忆（只能写当前会话工作目录对应的项目）。本次未写入。' };
          scope = scopeArg;
        } else if (scopeArg && ['global', 'team', 'session'].indexOf(scopeArg) < 0 && scopeArg.indexOf('team:') !== 0) {
          return { ok: false, error: '不认识的归属 scope：' + scopeArg.slice(0, 30) + '（只支持 project / team / global）。本次未写入。' };
        } else {
          scope = scopeFromArg(a.scope, sid, scx.teamIds, scx.project);
        }
        const w = await upsert(text, a.tags, scope);
        return {
          id: w.id,
          text,
          tags: a.tags ?? '',
          mode: cfg.vectorMode,
          scope: scopeLabel(scope),
          ...(!a.scope && !a.teamId ? { defaulted: true } : {}),
          deduped: w.deduped === true,
          ...(w.similarity !== undefined ? { similarity: w.similarity } : {}),
          ...(w.pruned ? { pruned: w.pruned } : {}),
          note: w.deduped ? '与已有条目等价，没有重复写；已刷新那条的时间（dedupeThreshold）' : '已写入经验库',
        };
      },
    });

    ctx.tools.register({
      name: 'experience_manage',
      description:
        '整理记忆：list 列出当前会话看得见的条目（公共 + 当前项目 + 你的团队 + 新队继承来的旧队记忆）；edit 改正文/标签/归属；delete 删条目。' +
        '公共、项目和本队条目都能删改：模型对话写进公共的旧记忆，过时、重复、无用或错放公共的项目细节，直接 delete，或 edit 改归属挪回项目/团队；公共是共享的，任何会话看得见的公共条目都能动。' +
        'id 从 list 或 experience_search 的结果里拿。用于清理过期、重复、无用的记忆，把值得跨项目泛化的改成 scope:"global"，或纠正写错的条目。' +
        '只能动自己看得见的条目（别的队/别的项目的私有记忆看不到也动不了）；先看清楚再动手，删前确认确实是没用的，别批量乱删；留下的必须是值得的通用方法/工具坑/项目事实/用户偏好，不记隐私与流水账。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['list', 'edit', 'delete'], description: 'list=列可见条目；edit=改正文/标签/归属；delete=删除指定 id' },
          id: { type: 'number', description: 'edit/delete 必填：条目 id（来自 list 或 experience_search）' },
          text: { type: 'string', description: 'edit 可选：新的完整正文（不传=不改）' },
          tags: { type: 'string', description: 'edit 可选：新标签（逗号分隔；不传=不改）' },
          scope: { type: 'string', enum: ['project', 'team', 'global'], description: 'edit 可选：新归属。project=当前项目；team=团队（多团队会话要同时给 teamId）；global=公共（只放跨项目通用的）。不传=不改归属' },
          teamId: { type: 'string', description: 'edit 且 scope=team 时指定团队；单团队可省，多团队必填' },
          limit: { type: 'number', description: 'list 可选：最多列几条，默认 50，最多 200' },
        },
        required: ['action'],
      },
      output: OUT({ type: 'object' }),
      async execute(args, exec) {
        const a = args && typeof args === 'object' ? args : {};
        const action = String(a.action || '').trim();
        const sid = sidOfExec(exec);
        const scx = scopeCtx(sid, undefined, projectScopeOfExec(exec) || projectScopeOfSession(sid));
        if (action === 'list') {
          const limit = Math.min(200, Math.max(1, Number(a.limit) || 50));
          let all = [];
          try {
            if (cfg.vectorMode === 'cloud') {
              const rows = await callZilliz('/v2/vectordb/entities/query', { collectionName: cfg.collection, filter: 'id > 0', limit: 1000, outputFields: ['text', 'tags', 'at'] });
              all = (Array.isArray(rows) ? rows : []).map((x) => ({ id: x.id, text: String(x.text || ''), tags: String(x.tags || ''), at: atOf(x) }));
            } else {
              all = localEntries(cfg.dataDir).map((e) => ({ id: e.id, text: e.text, tags: e.tags || '', at: e.updatedAt || e.at || null }));
            }
          } catch (e) {
            return { ok: false, error: '读记忆库失败：' + String((e && e.message) || e).slice(0, 160) };
          }
          const vis = filterByScope(all, scx.map, scx.allowed).sort((x, y) => Number(y.id) - Number(x.id));
          const items = vis.slice(0, limit).map((x) => ({ id: x.id, text: x.text, tags: x.tags || '', scope: scopeLabel(x.scope), scopeRaw: x.scope, at: x.at || null }));
          return {
            ok: true,
            count: items.length,
            total: vis.length,
            items,
            ...(vis.length > items.length ? { note: '按 id 新→旧只列了前 ' + items.length + ' 条；要更多传更大的 limit（最多 200）。' } : {}),
          };
        }
        const nid = Number(a.id);
        if (!Number.isFinite(nid)) return { ok: false, error: 'id 必须是数字（从 list 或 experience_search 的 items[].id 拿）：' + String(a.id == null ? '' : a.id).slice(0, 40) };
        const old = await memExisting(nid, scx.map);
        if (!old) return { ok: false, error: '没有这条：' + nid + '（先用 action:"list" 看当前可见条目的 id）' };
        if (scx.allowed.indexOf(old.scope) < 0) return { ok: false, error: '这条记忆不在你当前可见范围（' + scx.allowed.join('、') + '），不能动' };
        if (action === 'delete') {
          if (!await memApplyDelete(old)) return { ok: false, error: '没有这条：' + nid };
          return { ok: true, deleted: true, id: old.id, scope: scopeLabel(old.scope), text: String(old.text || '').slice(0, 120) };
        }
        if (action === 'edit') {
          let want = String(a.scope == null ? '' : a.scope).trim();
          const wantTeam = String(a.teamId || '').trim().replace(/^team:/, '');
          if ((!want || want === 'team') && wantTeam) want = 'team:' + wantTeam;
          let nextScope = old.scope;
          if (want && want !== old.scope) {
            const tg = targetScope(want, sid, scx);
            if (tg.error) return { ok: false, error: tg.error };
            nextScope = tg.scope;
          }
          if (a.text === undefined && a.tags === undefined && nextScope === old.scope) return { ok: false, error: '没有要改的内容：text / tags / scope 至少给一个（scope 本来就是 ' + old.scope + '）' };
          const newText = a.text === undefined ? old.text : String(a.text).trim();
          if (!newText) return { ok: false, error: 'text 不能为空（要删条目用 action:"delete"）' };
          if (!await memApplyEdit(old, { text: newText, tags: a.tags === undefined ? old.tags : String(a.tags), scope: nextScope })) return { ok: false, error: '要更新的这条不存在了：' + nid };
          const after = await memExisting(nid, scx.map);
          return {
            ok: true, edited: true, id: old.id,
            text: after ? after.text : newText,
            tags: after ? after.tags : String(a.tags === undefined ? old.tags : a.tags),
            scope: scopeLabel(nextScope), scopeRaw: nextScope, scopeChanged: nextScope !== old.scope,
          };
        }
        return { ok: false, error: '不认识的 action：' + action.slice(0, 20) + '（只支持 list / edit / delete）' };
      },
    });
  }

  ctx.tools.register({
    name: 'dialectic_check',
    description:
      '复杂判断前的方法论检查板。返回六问（主要矛盾/主要方面/量变质变/具体分析/可证伪/否定之否定），填完再调 dialectic_verify。',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: OUT({ type: 'object' }),
    async execute() {
      return dialecticCheck();
    },
  });

  ctx.tools.register({
    name: 'dialectic_verify',
    description:
      '审一份方法论分析是否空洞。逐项判：空、太短、只写方法论名词、没有可验证锚点、锚点文件不存在。返回不合格项。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fields: {
          type: 'object',
          description: '六项：primary, aspect, stage, concrete, falsify, spiral',
          properties: {
            primary: { type: 'string' }, aspect: { type: 'string' }, stage: { type: 'string' },
            concrete: { type: 'string' }, falsify: { type: 'string' }, spiral: { type: 'string' },
          },
        },
      },
      required: ['fields'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      return dialecticVerify(args.fields ?? {});
    },
  });

  ctx.tools.register({
    name: 'jargon_check',
    description:
      '检查一段话的黑话密度，判的是「用户读不读得懂」，不是对错。返回黑话词、抽象名词、长定语链。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { text: { type: 'string', description: '要检查的一段话' } },
      required: ['text'],
    },
    output: OUT({ type: 'object' }),
    async execute(args) {
      return jargonInspect(args.text ?? '');
    },
  });

  console.log('[dsh-agent-pro] 已注册：' + (cfg.memoryEnabled === true ? 'experience_search / experience_recall / experience_learn / experience_manage / ' : '') + 'dialectic_check / dialectic_verify / jargon_check' + (cfg.memoryEnabled === true ? '' : '（记忆功能总开关关闭，未注册 experience_*）'));
}

// 宿主取配置 schema 时读的是运行时的 Config（entry.fiber.runtime.Config）。
// 有的加载路径给的是模块命名空间，有的给的是 apply 函数本身——两边都挂一份。
apply.Config = Config;

/** 仅测试用：隔离验证内置模型下载的半截失败与恢复，不注册成工具。 */
export const __test = { downloadBuiltin };

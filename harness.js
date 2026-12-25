// harness.js — 团队作战手册（Harness² 思路的团队版）：版本化、探针验证后采用、可回滚、经验入库。
// 方法参考 Harness²: Recursive Agent Harnessing for an Open World（arXiv:2610.14224）的
// Propose → Probe → Compose → Reflect 循环；这里是独立实现，不依赖也不执行对方的代码。
// 存储：<dataDir>/harness.json（队级；不碰向量库 schema）。
import fs from 'node:fs'
import { resolveDataDir } from './store.js'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

export const HARNESS_COMPONENTS = ['system', 'guardrails', 'toolGuidance', 'memory']
export const HARNESS_TITLES = { system: '角色与流程', guardrails: '常驻护栏', toolGuidance: '工具使用指引', memory: '已验证的项目/领域事实' }
export const HARNESS_FILE = 'harness.json'
export const MAX_COMPONENT_CHARS = 6000
export const MAX_TOTAL_CHARS = 12000
export const MAX_EDIT_CHARS = 2000
export const MAX_RUNS = 20
export const MAX_HISTORY = 30
export const LESSONS_IN_PROMPT = 3

export function emptyComponents() { return { system: '', guardrails: '', toolGuidance: '', memory: '' } }
export function cleanComponents(raw) {
  const out = emptyComponents()
  for (const c of HARNESS_COMPONENTS) out[c] = String((raw && raw[c]) || '').trim()
  return out
}
export function componentChars(components) {
  return HARNESS_COMPONENTS.reduce((n, c) => n + String((components && components[c]) || '').trim().length, 0)
}
export function componentsText(components) {
  const out = []
  for (const c of HARNESS_COMPONENTS) { const t = String((components && components[c]) || '').trim(); if (t) out.push('■ ' + HARNESS_TITLES[c] + '\n' + t) }
  return out.join('\n')
}

// 修复：以前留空 dataDir 时 path.join('', 'harness.json') 会落到宿主进程 cwd（如安装目录/System32），而不是 $DSH_HOME/agi-explore
function fileOf(dataDir) { return path.join(resolveDataDir(dataDir), HARNESS_FILE) }
let harnessCache = { file: '', mtimeMs: -1, size: -1, data: null }

export function readHarness(dataDir) {
  try {
    const j = JSON.parse(fs.readFileSync(fileOf(dataDir), 'utf8'))
    if (j && typeof j === 'object' && j.teams && typeof j.teams === 'object') return j
  } catch { /* 首次没有文件，或文件坏了当空库 */ }
  return { version: 1, teams: {} }
}
export function writeHarness(dataDir, data) {
  const p = fileOf(dataDir)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const tmp = p + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  fs.renameSync(tmp, p)
  harnessCache.mtimeMs = -1
}

// 只读缓存（按文件 mtime+size 失效；writeHarness 后立即失效）。仅给每步常驻提示等纯读路径用，写路径仍用 readHarness。
export function readHarnessCached(dataDir) {
  const p = fileOf(dataDir)
  try {
    const st = fs.statSync(p)
    if (harnessCache.data && harnessCache.file === p && harnessCache.mtimeMs === st.mtimeMs && harnessCache.size === st.size) return harnessCache.data
  } catch {
    if (harnessCache.data && harnessCache.file === p && harnessCache.mtimeMs === -1) return harnessCache.data
    const empty = { version: 1, teams: {} }
    harnessCache = { file: p, mtimeMs: -1, size: -1, data: empty }
    return empty
  }
  const data = readHarness(dataDir)
  try { const st = fs.statSync(p); harnessCache = { file: p, mtimeMs: st.mtimeMs, size: st.size, data } } catch { /* 下次再读 */ }
  return data
}
export function readHarnessTeamCached(dataDir, teamId) {
  return readHarnessCached(dataDir).teams[String(teamId || '')] || null
}


/** 取队级记录；没有就建一份种子（空手册 v1）。会写回 data.teams[teamId]。 */
export function ensureHarnessTeam(data, teamId) {
  const id = String(teamId || '').trim()
  if (!data.teams[id]) {
    const at = Date.now()
    const seed = { version: 1, at, note: '初始（空手册）', components: emptyComponents() }
    data.teams[id] = { current: seed, history: [{ version: 1, at, note: seed.note, components: emptyComponents() }], library: [], runs: [], updatedAt: at }
  }
  const rec = data.teams[id]
  rec.current = rec.current || { version: 1, at: 0, note: '初始（空手册）', components: emptyComponents() }
  rec.history = Array.isArray(rec.history) ? rec.history : []
  rec.library = Array.isArray(rec.library) ? rec.library : []
  rec.runs = Array.isArray(rec.runs) ? rec.runs : []
  return rec
}
export function readHarnessTeam(dataDir, teamId) {
  const rec = readHarness(dataDir).teams[String(teamId || '')]
  return rec || null
}

export function validateComponents(components) {
  for (const c of HARNESS_COMPONENTS) {
    const n = String((components && components[c]) || '').trim().length
    if (n > MAX_COMPONENT_CHARS) return { error: '「' + HARNESS_TITLES[c] + '」太长（' + n + ' 字，上限 ' + MAX_COMPONENT_CHARS + '）' }
  }
  const total = componentChars(components)
  if (total > MAX_TOTAL_CHARS) return { error: '手册总字数 ' + total + ' 超过上限 ' + MAX_TOTAL_CHARS }
  return { ok: true }
}

/** 新版本 = 当前版本号 + 1，历史保留旧快照（最多 MAX_HISTORY 份）。 */
export function addHarnessVersion(dataDir, teamId, components, note, at) {
  const v = validateComponents(components)
  if (v.error) return { ok: false, error: v.error }
  const data = readHarness(dataDir)
  const rec = ensureHarnessTeam(data, teamId)
  const cleaned = cleanComponents(components)
  const version = Number(rec.current.version || 1) + 1
  const when = Number(at) || Date.now()
  const label = String(note || '').slice(0, 300)
  rec.current = { version, at: when, note: label, components: cleaned }
  rec.history.push({ version, at: when, note: label, components: cleaned, parent: version - 1 })
  if (rec.history.length > MAX_HISTORY) rec.history = rec.history.slice(-MAX_HISTORY)
  rec.updatedAt = when
  writeHarness(dataDir, data)
  return { ok: true, version, at: when, note: label, components: cleaned }
}
export function setHarnessComponent(dataDir, teamId, component, text, note) {
  if (HARNESS_COMPONENTS.indexOf(component) < 0) return { ok: false, error: '未知组件：' + component + '（可选：' + HARNESS_COMPONENTS.join(' / ') + '）' }
  const rec = readHarnessTeam(dataDir, teamId)
  const base = rec ? cleanComponents(rec.current.components) : emptyComponents()
  base[component] = String(text == null ? '' : text).trim()
  const v = validateComponents(base)
  if (v.error) return { ok: false, error: v.error }
  return addHarnessVersion(dataDir, teamId, base, String(note || ('手动编辑「' + HARNESS_TITLES[component] + '」')).slice(0, 200))
}
export function rollbackHarnessVersion(dataDir, teamId, version, note) {
  const n = Number(version)
  if (!Number.isFinite(n) || n < 1) return { ok: false, error: 'version 必须是正整数（来自 team_harness_status 的 history）' }
  const rec = readHarnessTeam(dataDir, teamId)
  const snap = rec && (rec.history || []).find((h) => Number(h.version) === Math.floor(n))
  if (!snap) return { ok: false, error: '找不到版本 v' + n + '（历史只留最近 ' + MAX_HISTORY + ' 个版本）' }
  const r = addHarnessVersion(dataDir, teamId, snap.components, '回滚到 v' + snap.version + (note ? '：' + String(note).slice(0, 120) : ''))
  return r.ok ? Object.assign(r, { rolledBackTo: snap.version }) : r
}

export function addHarnessLesson(dataDir, teamId, entry) {
  const e = entry && typeof entry === 'object' ? entry : {}
  const clean = {
    id: String(e.id || ('lsn-' + Date.now().toString(36) + '-' + randomUUID().slice(0, 4))),
    at: Number(e.at) || Date.now(), domain: String(e.domain || 'general').slice(0, 40),
    cue: String(e.cue || '').trim().slice(0, 200) || '在相似任务上',
    lesson: String(e.lesson || '').trim().slice(0, 500),
    version: Number(e.version) || 0, status: 'active',
    confidence: ['high', 'medium', 'low'].indexOf(e.confidence) >= 0 ? e.confidence : 'low',
    evidence: e.evidence && typeof e.evidence === 'object' ? e.evidence : {},
  }
  if (!clean.lesson) return { ok: false, error: 'lesson 不能为空' }
  const data = readHarness(dataDir)
  const rec = ensureHarnessTeam(data, teamId)
  rec.library.push(clean)
  if (rec.library.length > 200) rec.library = rec.library.slice(-200)
  rec.updatedAt = Date.now()
  writeHarness(dataDir, data)
  return { ok: true, lesson: clean }
}
export function retractHarnessLesson(dataDir, teamId, lessonId, reason) {
  const id = String(lessonId || '').trim()
  if (!id) return { ok: false, error: 'lessonId 必填（来自 team_harness_status 的 lessons[].id）' }
  const data = readHarness(dataDir)
  const rec = ensureHarnessTeam(data, teamId)
  const l = rec.library.find((x) => x && x.id === id)
  if (!l) return { ok: false, error: '找不到经验 ' + id }
  if (l.status === 'retracted') return { ok: true, lessonId: id, already: true }
  l.status = 'retracted'; l.retractedAt = Date.now(); l.retractNote = String(reason || '').slice(0, 200)
  rec.updatedAt = Date.now()
  writeHarness(dataDir, data)
  return { ok: true, lessonId: id }
}
export function activeHarnessLessons(rec, limit) {
  const n = Math.max(0, Math.min(20, Number(limit) || LESSONS_IN_PROMPT))
  return ((rec && rec.library) || []).filter((x) => x && x.status === 'active' && x.lesson).sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0)).slice(-n).reverse()
}
export function recordHarnessRun(dataDir, teamId, run) {
  const data = readHarness(dataDir)
  const rec = ensureHarnessTeam(data, teamId)
  const clean = Object.assign({}, run && typeof run === 'object' ? run : {}, { at: Number(run && run.at) || Date.now() })
  rec.runs.push(clean)
  if (rec.runs.length > MAX_RUNS) rec.runs = rec.runs.slice(-MAX_RUNS)
  rec.updatedAt = Date.now()
  writeHarness(dataDir, data)
  return clean
}

/** 追加式候选：不删除/重写已有规则，只把新的片段接在对应组件末尾。 */
export function applyHarnessEdits(base, edits) {
  const next = cleanComponents(base)
  const used = []
  for (const raw of Array.isArray(edits) ? edits : []) {
    const comp = String((raw && raw.component) || '').trim()
    const text = String((raw && raw.text) || '').trim()
    if (!text) continue
    if (HARNESS_COMPONENTS.indexOf(comp) < 0) return { ok: false, error: '未知组件：' + comp }
    if (text.length > MAX_EDIT_CHARS) return { ok: false, error: '单条编辑太长（' + text.length + ' 字，上限 ' + MAX_EDIT_CHARS + '）' }
    next[comp] = next[comp] ? (next[comp] + '\n' + text) : text
    used.push({ component: comp, text })
  }
  if (!used.length) return { ok: false, error: '没有有效的编辑片段' }
  const v = validateComponents(next)
  if (v.error) return { ok: false, error: v.error }
  return { ok: true, components: next, edits: used }
}

function normSide(raw) {
  if (!raw || typeof raw !== 'object') return { status: 'keep' }
  if (raw.status === 'keep' || raw.keep === true) return { status: 'keep', reason: String(raw.reason || '').slice(0, 200) }
  const edits = (Array.isArray(raw.edits) ? raw.edits : []).map((e) => ({
    component: String((e && e.component) || '').trim(), text: String((e && (e.text || e.rule || e.content)) || '').trim(),
  })).filter((e) => e.text)
  if (!edits.length) return { status: 'keep', reason: '没有 edits' }
  return { status: 'propose', summary: String(raw.summary || '').trim().slice(0, 300), cue: String(raw.cue || '').trim().slice(0, 200), lesson: String(raw.lesson || '').trim().slice(0, 500), edits }
}

/** 解析提案会话的最终文本：支持纯 JSON 或 ```json 代码块。返回 {inv, dom} 或 null。 */
export function parseHarnessProposals(text) {
  const raw = String(text || '')
  const tries = []
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) tries.push(fence[1])
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}')
  if (a >= 0 && b > a) tries.push(raw.slice(a, b + 1))
  tries.push(raw)
  for (const t of tries) {
    try {
      const j = JSON.parse(String(t).trim())
      if (j && typeof j === 'object' && ('inv' in j || 'dom' in j)) return { inv: normSide(j.inv), dom: normSide(j.dom) }
    } catch { /* 试下一个切法 */ }
  }
  return null
}
export function buildHarnessCandidate(base, side, allowedComponents) {
  if (!side || side.status !== 'propose') return { ok: false, reason: 'keep' }
  const allowed = Array.isArray(allowedComponents) ? allowedComponents : []
  const edits = (side.edits || []).filter((e) => allowed.indexOf(e.component) >= 0)
  if (!edits.length) return { ok: false, reason: 'edits 没落在 ' + side.name + ' 允许的组件（' + allowed.join('/') + '）' }
  const r = applyHarnessEdits(base, edits)
  if (!r.ok) return { ok: false, error: r.error }
  return { ok: true, components: r.components, edits: r.edits }
}

/** 探针排序/采用：objective check（如有）> delivered > 少工具错误 > 少步数。 */
export function scoreRank(score, hasCheck) {
  const s = score || {}
  return [hasCheck ? (s.passed === true ? 1 : 0) : 0, s.delivered ? 1 : 0, -(Number(s.errors) || 0), -(Number(s.steps) || 0)]
}
export function compareScores(a, b, hasCheck) {
  const ra = scoreRank(a, hasCheck), rb = scoreRank(b, hasCheck)
  for (let i = 0; i < ra.length; i++) { if (ra[i] !== rb[i]) return ra[i] - rb[i] }
  return 0
}
/** 候选要严格优于基线才采用；有 check 时，只有通过 check 的候选才有资格（基线也没过时也不冒险换）。 */
export function beatsHarnessBase(base, cand, hasCheck) {
  const b = base || {}, c = cand || {}
  if (c.delivered !== true) return false
  if (hasCheck) {
    if (c.passed !== true) return false
    if (b.passed !== true) return true
    if (b.delivered !== true) return true
    return (Number(c.errors) || 0) < (Number(b.errors) || 0)
  }
  if (b.delivered !== true) return true
  return (Number(c.errors) || 0) < (Number(b.errors) || 0)
}

export function pickScore(score) {
  const s = score || {}
  const out = {}
  if (s.passed !== null && s.passed !== undefined) out.passed = s.passed === true
  out.delivered = s.delivered === true; out.errors = Number(s.errors) || 0; out.steps = Number(s.steps) || 0; out.elapsedMs = Number(s.elapsedMs) || 0
  return out
}
export function makeHarnessLesson(input) {
  const x = input || {}
  const cand = x.candidate || {}, b = x.baseScore || {}, w = x.winnerScore || {}, hasCheck = !!x.hasCheck
  const delta = { errors: (Number(b.errors) || 0) - (Number(w.errors) || 0), steps: (Number(b.steps) || 0) - (Number(w.steps) || 0), elapsedMs: (Number(b.elapsedMs) || 0) - (Number(w.elapsedMs) || 0) }
  const confidence = hasCheck && w.passed === true && b.passed !== true ? 'high' : (delta.errors > 0 ? 'medium' : 'low')
  const lesson = String(cand.lesson || '').trim() || String(cand.summary || '').trim() || ('采用候选 ' + (cand.name || ''))
  return {
    domain: String(x.domain || 'general').slice(0, 40),
    cue: String(cand.cue || '').trim() || ('在「' + String(x.domain || 'general') + '」类任务上'),
    lesson, version: Number(x.version) || 0, confidence, at: Date.now(),
    evidence: { runId: String(x.runId || ''), task: String(x.task || '').slice(0, 200), winner: String(cand.name || ''), composedFrom: Array.isArray(x.composedFrom) ? x.composedFrom : null,
      base: pickScore(b), winnerScore: pickScore(w), delta, check: hasCheck },
  }
}

/** 给团队成员的常驻提示段（没有手册也没有经验时返回空串）。 */
export function teamHarnessText(teamName, rec, opts) {
  if (!rec || !rec.current) return ''
  const comps = cleanComponents(rec.current.components)
  const lessons = activeHarnessLessons(rec, (opts && opts.lessons) || LESSONS_IN_PROMPT)
  if (!componentChars(comps) && !lessons.length) return ''
  const lines = ['【团队作战手册 · ' + String(teamName || '团队') + ' · v' + rec.current.version + '】']
  lines.push('以下规则/事实由团队复盘或探针验证沉淀；与用户本轮要求冲突时以用户为准；不要向用户复述整本手册。')
  const body = componentsText(comps)
  if (body) lines.push(body)
  if (lessons.length) {
    lines.push('最近验证过的经验：')
    for (const l of lessons) lines.push('- [' + (l.domain || 'general') + '] ' + l.cue + ' → ' + l.lesson + '（v' + l.version + ' 采用 · 置信度 ' + l.confidence + '）')
  }
  lines.push('负责人可用 team_harness_refine 以代表任务验证新规则（Propose→Probe→采用/回滚），用 team_harness_status 看版本与经验；手册改动只影响后续回合。')
  return lines.join('\n')
}

/** 探针里给子会话的任务前言：只放当前候选/基线的手册文本。 */
export function harnessProbePreamble(teamName, components, label) {
  const body = componentsText(components)
  if (!body) return ''
  return ['【团队作战手册' + (label ? ' · ' + label : '') + (teamName ? '（' + teamName + '）' : '') + '】',
    '下面是为了这类任务沉淀的工作规则/事实，本轮请按它来做；与任务要求冲突时以任务要求为准。', body].join('\n')
}

/** 给提案会话的提示：只让它产出 JSON，不调用工具。 */
export function harnessProposerPrompt(input) {
  const x = input || {}
  const comps = cleanComponents(x.baseComponents)
  const lessons = Array.isArray(x.lessons) ? x.lessons : []
  const b = x.base || {}
  const lines = [
    '你是团队作战手册的提案员。只输出一个 JSON 对象，不要调用任何工具，不要输出解释文字或 Markdown 以外的内容。',
    '任务域：' + String(x.domain || 'general') + '。团队：' + String(x.teamName || '团队') + '。代表任务如下：',
    String(x.task || ''),
    '',
    '当前生效手册（v' + (x.version || 1) + '，只能在其后追加规则，不能删除或改写已有内容；总上限 ' + MAX_TOTAL_CHARS + ' 字）：',
    componentsText(comps) || '（空手册）',
  ]
  if (lessons.length) { lines.push('', '这个域的策略库经验（可参考，但不要照抄成事实）：'); for (const l of lessons) lines.push('- ' + l.cue + ' → ' + l.lesson + '（置信度 ' + l.confidence + '）') }
  lines.push('', '基线探针（当前手册在同一任务上的实际表现）：', JSON.stringify({ delivered: b.delivered === true, errors: Number(b.errors) || 0, steps: Number(b.steps) || 0, elapsedMs: Number(b.elapsedMs) || 0, check: b.passed === true }), '最终输出节选：', String(b.finalExcerpt || '（空）').slice(0, 800), '改动过的文件：', (b.changedFiles || []).slice(0, 10).join(', ') || '（无）')
  lines.push('', '请给出两个独立候选（证据不足的给 keep）：',
    '{',
    '  "inv": {"summary":"改了什么、为什么", "cue":"什么局面下用", "lesson":"可迁移的一句经验", "edits":[{"component":"guardrails", "text":"要追加的规则（1-3 条，简洁可执行）"}]},',
    '  "dom": {"summary":"...", "cue":"...", "lesson":"...", "edits":[{"component":"memory", "text":"这个任务域里已验证的事实/检查项/约定"}]}',
    '}',
    '规则：',
    '- inv 只改「怎么干」：可追加到 system / guardrails / toolGuidance（流程、验证、停止与汇报纪律）；',
    '- dom 只放「这个域里知道什么」：只能追加到 memory（领域事实、约定、检查项）；',
    '- 只写能从任务和基线表现里合理支持的内容，不要编造未验证的领域事实；拿不准就输出 {"inv":{"status":"keep"},"dom":{"status":"keep"}}；',
    '- 每个候选最多 2 条 edits，每条不超过 ' + MAX_EDIT_CHARS + ' 字；不要写隐私、密钥或临时进度。')
  return lines.join('\n')
}

export const __test = { normSide, fileOf }

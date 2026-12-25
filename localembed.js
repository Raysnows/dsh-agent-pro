// localembed.js — 插件自带的本地 embedding：进程内跑 ONNX（bge-small-zh），不需要 Ollama / 任何外部服务。
// 依赖只有 onnxruntime-node（二进制），模型权重与词表按需下载到本地目录。
// 最后更新：2026-12-01
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { expandHome } from './store.js';

/** 模型文件清单：改这里就等于换模型（同样要改 pooling 与维度）。 */
export const MODEL = {
  id: 'bge-small-zh-v1.5',
  dim: 512,
  pooling: 'cls',
  files: {
    'model_quantized.onnx': 'onnx/model_quantized.onnx',
    'vocab.txt': 'vocab.txt',
    'config.json': 'config.json',
  },
};
const HF_MODEL_PATH = 'Xenova/bge-small-zh-v1.5/resolve/main';
const trimSlash = (u) => String(u || '').replace(/\/+$/, '');
// 跨地区可用：尊重标准 HF_ENDPOINT 环境变量；默认官方站 + 镜像双源按序回退（建连快超时，不再死磕单一镜像）。
export const HF_BASES = [...new Set([
  process.env.HF_ENDPOINT ? trimSlash(process.env.HF_ENDPOINT) + '/' + HF_MODEL_PATH : '',
  'https://huggingface.co/' + HF_MODEL_PATH,
  'https://hf-mirror.com/' + HF_MODEL_PATH,
].filter(Boolean))];
export const HF_BASE = HF_BASES[0];

const loaded = new Map(); // dir -> { session, vocab }

/** 模型目录：优先配置的 builtinDir，否则 $DSH_HOME/embed。 */
export function dirOf(builtinDir) {
  if (builtinDir && String(builtinDir).trim()) return path.resolve(expandHome(String(builtinDir).trim()));
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  return path.join(home, 'embed');
}

/** 解析 onnxruntime-node：先找模型目录下自装的，再找插件自身 node_modules 里随包装好的。 */
export function resolveOrt(dir) {
  const root = dirOf(dir);
  try { return createRequire(path.join(root, 'noop.js'))('onnxruntime-node'); } catch { /* 继续 */ }
  try { return createRequire(import.meta.url)('onnxruntime-node'); } catch { /* 继续 */ }
  return null;
}

/** 装没装齐：缺哪个文件列出来。 */
export function status(dir) {
  const root = dirOf(dir);
  const missing = [];
  const sizes = {};
  for (const name of Object.keys(MODEL.files)) {
    const p = path.join(root, MODEL.id, name);
    if (!fs.existsSync(p)) { missing.push(name); continue; }
    sizes[name] = fs.statSync(p).size;
  }
  const ort = !!resolveOrt(root);
  return { dir: root, model: MODEL.id, dim: MODEL.dim, installed: missing.length === 0 && ort, missing, sizes, ort };
}

/** BERT WordPiece 分词（中文按字切，英文按词 + ## 续接）。够 bge 用，不引 tokenizer 依赖。 */
function tokenize(text, vocab, maxLen) {
  const unk = vocab.get('[UNK]') ?? 100;
  const lower = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const words = [];
  let buf = '';
  const isCjk = (ch) => /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/.test(ch);
  for (const ch of lower) {
    if (isCjk(ch)) { if (buf) { words.push(buf); buf = ''; } words.push(ch); }
    else if (/\s/.test(ch)) { if (buf) { words.push(buf); buf = ''; } }
    else buf += ch;
  }
  if (buf) words.push(buf);
  const ids = [vocab.get('[CLS]') ?? 101];
  for (const w of words) {
    let start = 0, pieces = [];
    while (start < w.length && pieces.length < 32) {
      let end = w.length, found = null;
      while (start < end) {
        const sub = (start === 0 ? '' : '##') + w.slice(start, end);
        if (vocab.has(sub)) { found = sub; break; }
        end -= 1;
      }
      if (found === null) { pieces = null; break; }
      pieces.push(vocab.get(found));
      start = end;
    }
    if (pieces === null) ids.push(unk);
    else for (const id of pieces) ids.push(id);
    if (ids.length >= maxLen - 1) break;
  }
  ids.push(vocab.get('[SEP]') ?? 102);
  return ids.slice(0, maxLen);
}

async function load(dir) {
  const root = dirOf(dir);
  const key = root;
  if (loaded.has(key)) return loaded.get(key);
  const st = status(root);
  if (!st.installed) throw new Error('内置模型没装齐：缺 ' + (st.missing.join('、') || 'onnxruntime-node 运行库') + '（在设置页点「下载内置模型」会自动下载模型与运行库）');
  const ort = resolveOrt(root);
  const modelPath = path.join(root, MODEL.id, 'model_quantized.onnx');
  const session = await ort.InferenceSession.create(modelPath, { executionProviders: ['cpu'] });
  const vocabText = fs.readFileSync(path.join(root, MODEL.id, 'vocab.txt'), 'utf8');
  const vocab = new Map();
  vocabText.split(/\r?\n/).forEach((w, i) => { if (w) vocab.set(w, i); });
  const entry = { ort, session, vocab };
  loaded.set(key, entry);
  return entry;
}

/** 一条文本 → 单位向量（CLS 池化 + L2 归一化，与 bge 官方一致）。 */
/** 拉模型流的默认超时/重试参数（测试与生产都走这一组，可被 opts 覆盖）。 */
export const PULL_DEFAULTS = {
  totalTimeoutMs: 900000,   // 整次拉取（含重试）的总时限：15 分钟
  chunkTimeoutMs: 30000,   // 多久没有新数据算「断流」：30 秒
  maxRetries: 2,           // 断流/超时后最多重试 2 次（第 3 次才判死）
  backoffMs: [2000, 5000], // 每次重试前的等待
};

/** 一次流式读取：chunkTimeoutMs 内没有新数据就抛「断流」。 */
async function readChunk(reader, ms) {
  let timer;
  try {
    return await Promise.race([
      reader.read(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('断流：' + ms + 'ms 无新数据')), ms); }),
    ]);
  } finally { clearTimeout(timer); }
}

/**
 * 从本机 embedding 服务流式拉一个模型，带界重试。
 * 隐患：服务收下请求后中途静默（不断开、不发数据），reader.read() 会永远挂着，
 * pulls 里的状态永远停在 pulling，前端轮询永远等下去。这里加两道闸：
 * chunkTimeoutMs 判「断流」、totalTimeoutMs 判总时限；断流/超时按 backoff 重试，
 * 重试耗尽或协议错误（服务端明说 error、JSON 坏）才写 failed。
 * @param {{ base: string, model: string, pulls?: Map, totalTimeoutMs?: number,
 *          chunkTimeoutMs?: number, maxRetries?: number, backoffMs?: number[] }} opts
 * @returns {{ ok: boolean, attempts: number, ms: number, error?: string }}
 */
export async function pullModelStream(opts) {
  const d = Object.assign({}, PULL_DEFAULTS, opts || {});
  const fetchImpl = d.fetchImpl || fetch;
  const sleep = d.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = d.now || (() => Date.now());
  const startedAt = now();
  const deadline = startedAt + d.totalTimeoutMs;
  let attempt = 0;
  let lastErr = null;
  let ac = null;
  while (attempt <= d.maxRetries) {
    attempt++;
    if (now() >= deadline) { lastErr = new Error('总时限 ' + d.totalTimeoutMs + 'ms 已到'); break; }
    try {
      ac = new AbortController();
      const remain = Math.max(1000, deadline - now());
      const r = await fetchImpl(d.base + '/api/pull', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: d.model, stream: true }),
        signal: AbortSignal.timeout(remain),
      });
      if (!r.ok || !r.body) throw new Error('pull HTTP ' + r.status);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        if (now() >= deadline) throw new Error('总时限 ' + d.totalTimeoutMs + 'ms 已到');
        const chunk = await readChunk(reader, Math.min(d.chunkTimeoutMs, deadline - now()));
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const j = JSON.parse(line);
          const st = d.pulls && d.pulls.get(d.model);
          if (j.error) throw new Error(j.error); // 服务端明说错了：不重试
          if (j.total && j.completed && st) st.pct = Math.min(99, Math.round((j.completed / j.total) * 100));
          if (j.status && st) st.status = j.status;
        }
      }
      if (d.pulls) d.pulls.set(d.model, { model: d.model, state: 'done', pct: 100, status: '已下载', finishedAt: now() });
      return { ok: true, attempts: attempt, ms: now() - startedAt };
    } catch (e) {
      lastErr = e;
      try { ac?.abort(); } catch {}
      const msg = String((e && e.message) || e);
      const retryable = msg.indexOf('断流') === 0 || /timeout|abort|fetch|HTTP|网络|ECONN/i.test(msg);
      if (retryable && attempt <= d.maxRetries) {
        if (d.pulls) {
          const st = d.pulls.get(d.model);
          if (st) { st.status = '断流重试 ' + attempt + '/' + d.maxRetries; d.pulls.set(d.model, st); }
        }
        const wait = d.backoffMs[Math.min(attempt - 1, d.backoffMs.length - 1)] ?? 0;
        await sleep(wait);
        continue;
      }
      break; // 协议错误或重试耗尽 → 失败
    }
  }
  if (d.pulls) {
    const st = d.pulls.get(d.model) || { model: d.model, pct: 0 };
    d.pulls.set(d.model, {
      model: d.model, state: 'failed', pct: st.pct || 0, status: '下载失败',
      error: String((lastErr && lastErr.message) || lastErr).slice(0, 200) + (attempt > 1 ? '（已重试 ' + (attempt - 1) + ' 次）' : ''),
    });
  }
  return { ok: false, attempts: attempt, ms: now() - startedAt, error: String((lastErr && lastErr.message) || lastErr) };
}

export async function embed(text, builtinDir) {
  const t0 = Date.now();
  const { ort, session, vocab } = await load(builtinDir);
  const ids = tokenize(text, vocab, 512);
  const n = ids.length;
  const feeds = {
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map((x) => BigInt(x))), [1, n]),
    attention_mask: new ort.Tensor('int64', BigInt64Array.from(Array(n).fill(1n)), [1, n]),
    token_type_ids: new ort.Tensor('int64', BigInt64Array.from(Array(n).fill(0n)), [1, n]),
  };
  const out = await session.run(feeds);
  const key = Object.keys(out)[0];
  const data = out[key].data;
  const dim = out[key].dims[2];
  const vec = new Array(dim);
  let norm = 0;
  for (let i = 0; i < dim; i++) { const v = data[i]; vec[i] = v; norm += v * v; }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < dim; i++) vec[i] = vec[i] / norm;
  return { vec, dim, tokens: n, ms: Date.now() - t0 };
}

/**
 * 从多个源按顺序下载一个模型文件到 dest：建连超时（默认 12s）与断流超时（默认 45s）快失败并自动换下一个源；
 * 先写 .part 再原子改名，核对 content-length（有的话）。opts 里可传 fetchImpl / bases 便于测试。
 */
export async function downloadModelFileFromMirrors(relPath, dest, opts = {}) {
  const bases = Array.isArray(opts.bases) && opts.bases.length ? opts.bases : HF_BASES;
  const fetchImpl = opts.fetchImpl || ((u, init) => fetch(u, init));
  const connectMs = Number(opts.connectTimeoutMs) > 0 ? Number(opts.connectTimeoutMs) : 12000;
  const stallMs = Number(opts.stallTimeoutMs) > 0 ? Number(opts.stallTimeoutMs) : 45000;
  const totalMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 900000;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let lastErr = null;
  for (const base of bases) {
    const url = trimSlash(base) + '/' + relPath;
    const t0 = Date.now();
    const part = dest + '.part';
    const ac = new AbortController();
    let connectTimer = setTimeout(() => ac.abort(new Error('建连超时 ' + connectMs + 'ms')), connectMs);
    let resp = null;
    try {
      resp = await fetchImpl(url, { signal: ac.signal });
    } catch (e) {
      clearTimeout(connectTimer); connectTimer = null;
      lastErr = new Error((base + ' 连接失败：' + String((e && e.message) || e)).slice(0, 200));
      continue;
    }
    clearTimeout(connectTimer); connectTimer = null;
    if (!resp || !resp.ok || !resp.body) {
      lastErr = new Error(base + ' HTTP ' + (resp ? resp.status : '?'));
      continue;
    }
    const expected = Number(resp.headers && typeof resp.headers.get === 'function' ? (resp.headers.get('content-length') || 0) : 0) || 0;
    let got = 0;
    let fh = null;
    try {
      fh = fs.openSync(part, 'w');
      // 兼容两种响应体：Web ReadableStream（真 fetch）与 AsyncIterable（测试夹具/部分 polyfill）
      let pullOne;
      if (typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        pullOne = () => readChunk(reader, stallMs);
      } else if (typeof resp.body[Symbol.asyncIterator] === 'function' || typeof resp.body[Symbol.iterator] === 'function') {
        const it = resp.body[Symbol.asyncIterator] ? resp.body[Symbol.asyncIterator]() : resp.body[Symbol.iterator]();
        pullOne = () => Promise.race([it.next(), new Promise((_, rej) => { const tm = setTimeout(() => rej(new Error('断流：' + stallMs + 'ms 无新数据')), stallMs); if (tm.unref) tm.unref(); })]);
      } else throw new Error('响应体不可流式读取');
      for (;;) {
        const step = await pullOne();
        if (!step || step.done) break;
        const value = step.value;
        if (value && value.byteLength !== undefined) {
          const bufChunk = Buffer.isBuffer(value) ? value : Buffer.from(value.buffer || value, value.byteOffset || 0, value.byteLength);
          fs.writeSync(fh, bufChunk);
          got += value.byteLength;
          if (typeof opts.onProgress === 'function') opts.onProgress({ base: trimSlash(base), got, total: expected });
          if (Date.now() - t0 > totalMs) throw new Error('下载总时长超限 ' + totalMs + 'ms');
        }
      }
      fs.closeSync(fh); fh = null;
      if (expected && got !== expected) throw new Error('下载不完整：期望 ' + expected + ' 字节，实收 ' + got + ' 字节');
      fs.renameSync(part, dest);
      return { ok: true, base: trimSlash(base), bytes: got, ms: Date.now() - t0 };
    } catch (e) {
      if (fh !== null) { try { fs.closeSync(fh); } catch {} }
      try { if (fs.existsSync(part)) fs.unlinkSync(part); } catch {}
      lastErr = new Error((base + ' 下载失败：' + String((e && e.message) || e)).slice(0, 200));
    }
  }
  throw lastErr || new Error(relPath + ' 下载失败：所有源均不可用');
}

/**
 * 确保 onnxruntime-node 运行库可用：模型目录没有就装进模型目录（不动用户全局 npm 配置）。
 * opts: { timeoutMs, npmRegistry, downloadProxy, execFileImpl }
 */
export function installOnnxRuntime(rootDir, opts = {}) {
  const root = path.resolve(rootDir);
  const existing = resolveOrt(root);
  if (existing) return Promise.resolve({ ok: true, already: true });
  fs.mkdirSync(root, { recursive: true });
  const run = opts.execFileImpl || execFile;
  const isWin = process.platform === 'win32';
  const bin = isWin ? 'npm.cmd' : 'npm';
  const env = Object.assign({}, process.env);
  if (opts.npmRegistry && /^https?:\/\//.test(String(opts.npmRegistry))) env.npm_config_registry = String(opts.npmRegistry);
  if (opts.downloadProxy && /^https?:\/\//.test(String(opts.downloadProxy))) {
    env.HTTPS_PROXY = String(opts.downloadProxy); env.HTTP_PROXY = String(opts.downloadProxy);
  }
  return new Promise((resolve) => {
    run(bin, ['install', 'onnxruntime-node', '--no-save', '--no-audit', '--no-fund'], {
      cwd: root, shell: isWin, windowsHide: true,
      timeout: Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 600000,
      maxBuffer: 8 * 1024 * 1024, env,
    }, (err, _stdout, stderr) => {
      if (err) {
        const detail = String((stderr || err.message) || err).trim().slice(-400);
        resolve({ ok: false, error: 'onnxruntime-node 运行库自动安装失败：' + detail + '。可手动在 ' + root + ' 目录执行 npm install onnxruntime-node，或改用云端 API / 本机 Ollama 向量。' });
        return;
      }
      const after = resolveOrt(root);
      resolve(after ? { ok: true, already: false } : { ok: false, error: 'npm 已跑完但没找到 onnxruntime-node（目录：' + root + '）' });
    });
  });
}

// http.js — 插件对外 HTTP 的统一有界出口（tk-493aa8b5）。
// 病灶：插件里多处直接 fetch() 不带 signal，远端不响应时整回合挂死
//（实测：weknora_search "fetch failed" 挂住、Zilliz cloudtest 转圈）。
// 规矩：所有出站调用必须带 AbortSignal.timeout，按用途分档；错误一律转成
// 带用途标签的可读字符串（宿主按无损 JSON 校验工具输出，裸 Error/undefined 会判 invalid output）。

/** 超时分档（毫秒）。数值理由：
 *  - search 8000：召回/重排/向量搜索是回合内的阻塞步骤，超过 8s 用户已经感知卡顿；
 *  - write 15000：Zilliz DML（upsert/search 混用同一封装）要容忍云端慢写；
 *  - probe 2500-5000：连通性探测，慢 = 不通，快速失败才有意义；
 *  - download：模型文件下载按分钟计，走配置 downloadTimeoutSec（默认 600s），不能用短档。 */
export const TIMEOUTS = { search: 8000, write: 15000, probe: 5000 };

/** 重试等待阶梯（移植自 ds-bot@0.4.6 im/platforms/retry.js 的 RETRY_DELAYS_MS 思路）：
 * 首次短等待让瞬时抖动快速恢复，随后增长到上限并按上限匀速重试——长时间故障
 * 也不会变成密集请求循环。 */
export const RETRY_DELAYS_MS = [250, 500, 1000, 2000, 5000, 15000, 30000];
export const retryDelay = (attempt) => RETRY_DELAYS_MS[Math.min(Math.max(attempt, 0), RETRY_DELAYS_MS.length - 1)];

/**
 * 有界 fetch：超时或网络错误都抛「带标签的可读 Error」。
 * @param {string} url
 * @param {object} [init] fetch init；自带 signal 时不覆盖（调用方自己管超时）
 * @param {number} ms 超时毫秒
 * @param {string} label 用途标签，进错误消息（如 'zilliz /v2/vectordb/search'）
 */
export async function fetchBounded(url, init = {}, ms = TIMEOUTS.search, label = 'HTTP') {
  const signal = init.signal || AbortSignal.timeout(ms);
  try {
    return await fetch(url, { ...init, signal });
  } catch (e) {
    throw new Error(humanizeError(e, label, ms));
  }
}

/** 错误说人话（模式参考 ds-bot@0.4.6 src/host/turns.js 的 failureLine：错误规范化成
 *  「代码 + 可读句」，用户一眼分清凭据缺失/配额/网络，而不是裸 "fetch failed"）。
 *  凭据类只说「凭据有问题」，绝不回显密钥内容。 */
export function humanizeError(e, label = 'HTTP', ms = 0) {
  const raw = String((e && e.message) || e);
  const codeOf = (e && e.code) || '';
  const name = (e && e.name) || '';
  if (name === 'TimeoutError' || /abort|timeout/i.test(raw) || codeOf === 'ABORT_ERR') {
    return label + ' 超时（' + ms + 'ms 无响应）';
  }
  if (codeOf === 'ECONNREFUSED' || /ECONNREFUSED|连接被拒/i.test(raw)) return label + ' 失败：目标服务没在跑（连接被拒）——先确认服务已启动、端口对得上';
  if (codeOf === 'ENOTFOUND' || /ENOTFOUND|getaddrinfo/i.test(raw)) return label + ' 失败：域名解析不了——检查端点拼写和网络';
  if (codeOf === 'ECONNRESET' || /ECONNRESET|socket hang up/i.test(raw)) return label + ' 失败：连接被对端中途掐断（网络抖动或服务崩了），可重试';
  if (codeOf === 'EACCES' || /EACCES|permission/i.test(raw)) return label + ' 失败：权限不够（端口或文件被系统挡了）';
  if (/401|unauthorized|invalid api key|authentication/i.test(raw)) return label + ' 失败：凭据无效或过期（API key 错了/没填）';
  if (/402|insufficient|quota|余额|配额/i.test(raw)) return label + ' 失败：额度/配额用完了';
  if (/403|forbidden/i.test(raw)) return label + ' 失败：没权限访问这个资源（403）';
  if (/429|rate.?limit|too many/i.test(raw)) return label + ' 失败：请求太频繁被限流（429），稍等再试';
  if (/fetch failed/i.test(raw)) return label + ' 失败：网络不通（服务没起、域名错或防火墙挡了）';
  return label + ' 失败: ' + raw.slice(0, 180);
}

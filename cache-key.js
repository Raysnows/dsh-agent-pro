// cache-key.js — 稳定缓存键（移植自 ds-bot@0.4.6 src/host/cache-key.js，MIT）。
// 为什么：我们的缓存键踩过两次同类的坑（previewOf/logCache 把 size/mtime 拼进键，
// 流式写入每秒生成新键 → Map 撑满 → 全量重解，"一说话全部对话卡载入历史"）。
// ds-bot 的做法：键 = 命名空间标签 + 内容摘要，定长、防膨胀、且原始 id 不外泄。
import { createHash } from 'node:crypto';

const CACHE_KEY_MAX = 64;

/**
 * 命名空间 + 部件 → 定长稳定键。
 * @param {string} namespace 键族名（如 'agiep.preview'）；非空字符串必填
 * @param {...string} parts 参与摘要的部件（如文件路径、条数）
 * @returns {string|undefined} 形如 'agiep.preview:3f9a…'；入参不合法返回 undefined
 */
export function stableCacheKey(namespace, ...parts) {
  if (typeof namespace !== 'string' || namespace === '' || parts.some((p) => typeof p !== 'string')) return undefined;
  const encoded = JSON.stringify([namespace, ...parts]);
  const label = namespace.replace(/[^\x21-\x7E]/g, '').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'cache';
  const prefix = label + ':';
  const digest = createHash('sha256').update(encoded).digest('hex').slice(0, CACHE_KEY_MAX - prefix.length - 1);
  return prefix + digest;
}

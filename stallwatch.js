// stallwatch.js — 卡死自愈：回合开着、但模型一个 token 都没吐回来时，到点替用户按「停止」。
//
// 为什么需要（2026-12-11 实测）：
//   宿主的模型请求没有超时。provider 卡住时 turn 一直开着，界面永远「正在加载」，
//   点暂停也没用 —— 取消要等流开始吐数据才有落点。用户只能强杀重启。
//   证据：会话投影里 openStep.firstTokenTime 一直是 null，llmRetry 为空，
//   同一时刻别的会话还能正常写 turn/end，说明宿主没被堵，是请求挂在服务端。
//
// 判定方式：订阅 session/event，记下每次 step/start 的时间；同一步里出现
//   assistant/attempt 或 assistant/message 就算「已经吐字」，不再管。
//   超过阈值仍没吐字 → sessionController.cancel({ sessionId })。
//
// 边界：
//   - 工具跑得久不算卡死：工具调用之前一定先有 assistant/message（带 tool-call），
//     那一步已经标记为「吐过字」，所以不会误杀 npm install 这类长任务。
//   - 每一步只尝试取消一次；下一次 step/start 会重置。
//   - 阈值默认 240 秒（实测正常首 token 中位 11 秒、最慢 108 秒）。

import fs from 'node:fs';
import path from 'node:path';

export function installStallWatch(ctx, opts = {}) {
  // thresholdMs / tickMs 是给单测用的直给通道；生产只走 thresholdSec / tickSec。
  const thresholdMs = Number(opts.thresholdMs) > 0
    ? Number(opts.thresholdMs)
    : Math.max(60, Number(opts.thresholdSec) || 240) * 1000;
  const tickMs = Number(opts.tickMs) > 0
    ? Number(opts.tickMs)
    : Math.max(5000, Number(opts.tickSec) || 10000);
  const logFile = String(opts.logFile || '');
  const warn = typeof opts.warn === 'function' ? opts.warn : (m) => console.warn('[agiep-2048] ' + m);
  const getController = typeof opts.getController === 'function'
    ? opts.getController
    : () => { try { return ctx.get('sessionController'); } catch { return null; } };

  /** sid -> { at, sawToken, turn, step } */
  const open = new Map();
  const tried = new Set();

  function note(entry) {
    if (!logFile) return;
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.appendFileSync(logFile, JSON.stringify(Object.assign({ at: new Date().toISOString() }, entry)) + '\n');
    } catch { /* 记不上不影响主流程 */ }
  }

  const off = ctx.on('session/event', (session, event) => {
    try {
      if (!event) return;
      const raw = String((session && session.header && session.header.id) || (session && session.id) || '');
      if (!raw) return;
      // 宿主的 cancel 认「session-<id>」这种引用；事件里的 id 有没有前缀两种都见过，统一补齐。
      const sid = raw.indexOf('session-') === 0 ? raw : 'session-' + raw;
      const type = String(event.type || '');
      if (type === 'step/start') {
        open.set(sid, {
          at: Date.now(),
          sawToken: false,
          turn: event.turn,
          step: event.step,
        });
        tried.delete(sid);
        return;
      }
      if (type === 'assistant/attempt' || type === 'assistant/message') {
        const rec = open.get(sid);
        if (rec) rec.sawToken = true;
        return;
      }
      if (type === 'step/end' || type === 'turn/end' || type === 'session/end-seed') {
        open.delete(sid);
      }
    } catch { /* 事件处理不许影响宿主 */ }
  });

  const timer = setInterval(async () => {
    if (!open.size) return;
    const now = Date.now();
    for (const [sid, rec] of open) {
      if (rec.sawToken || tried.has(sid)) continue;
      if (now - rec.at < thresholdMs) continue;
      const sc = getController();
      if (!sc || typeof sc.cancel !== 'function') return;
      tried.add(sid);
      const waited = now - rec.at;
      try {
        const r = await sc.cancel({ sessionId: sid });
        const accepted = !!(r && r.accepted);
        note({
          kind: 'stall-abort', sessionId: sid, waitedMs: waited,
          turn: rec.turn, step: rec.step, accepted,
        });
        warn('卡死自愈：' + sid + ' 等了 ' + Math.round(waited / 1000) + ' 秒没有首个 token，' +
          (accepted ? '已请求取消' : '宿主未受理取消'));
      } catch (e) {
        tried.delete(sid);
        note({ kind: 'stall-abort-error', sessionId: sid, waitedMs: waited, error: String((e && e.message) || e).slice(0, 300) });
      }
    }
  }, tickMs);
  if (typeof timer.unref === 'function') timer.unref();

  return () => {
    try { off && off(); } catch { /* 已经卸了 */ }
    try { clearInterval(timer); } catch { /* 已经清了 */ }
  };
}

// dialectic.js — 方法论检查器：不生成答案，只审分析是否空洞
// 设计原则：输出的是"哪一项不合格"，不是"应该怎么辩证地看"

const QUESTIONS = [
  { key: 'primary', q: '主要矛盾是什么？次要矛盾是什么？', hint: '必须点名两个以上的具体矛盾' },
  { key: 'aspect', q: '矛盾的主要方面在哪一侧？', hint: '说清哪一侧占主导、为什么' },
  { key: 'stage', q: '现在是量变还是质变阶段？判据是什么？', hint: '给一个可观察的判据（阈值/拐点）' },
  { key: 'concrete', q: '这条分析具体用在哪？', hint: '不能只写"具体问题具体分析"，要指出具体对象' },
  { key: 'falsify', q: '什么观察能推翻这个结论？', hint: '必须给出可检验的推翻条件' },
  { key: 'spiral', q: '处在否定之否定的哪一步？', hint: '正 / 反 / 合，并说清上一轮被否定了什么' },
];

// 空话特征：只有方法论名词，没有落到对象和证据
const EMPTY_PHRASES = [
  '具体问题具体分析', '辩证地看', '要全面', '实事求是', '一分为二',
  '矛盾具有普遍性', '既要又要', '统筹兼顾', '有机结合', '辩证统一',
];

// 可验证锚点：数字、文件、命令、可检验预测
const ANCHOR = /\d|%.*\.md|\.mjs|\bif\b|如果|假如|测试|验证|命令|日志|diff|阈值|拐点/;

export function check() {
  return {
    worksheet: QUESTIONS.map(({ key, q, hint }) => ({ field: key, question: q, hint })),
    usage: '把每项填成具体内容再调 dialectic_verify；只填方法论名词会被判不合格。',
  };
}

import nodeFs from 'node:fs';
import nodePath from 'node:path';

const PATH_TOKEN = /(?:[A-Za-z]:[\\/])?[\w\-.\\/]+\.(?:md|mjs|js|json|ya?ml|ps1|txt|jsonl)\b/g;

function checkPaths(val, cwd) {
  const tokens = [...val.matchAll(PATH_TOKEN)].map((m) => m[0]);
  if (!tokens.length) return { ok: true, missing: [] };
  const missing = tokens.filter((t) => {
    try {
      const p = t.includes(':') || t.startsWith('/') ? t : nodePath.join(cwd, t);
      return !nodeFs.existsSync(p);
    } catch { return true; }
  });
  return { ok: missing.length === 0, missing };
}

export function verify(fields = {}, options = {}) {
  const results = [];
  for (const { key, q } of QUESTIONS) {
    const val = String(fields[key] ?? '').trim();
    const problems = [];
    if (!val) problems.push('空');
    else {
      if (val.length < 8) problems.push('太短，没展开');
      const hit = EMPTY_PHRASES.filter((p) => val.includes(p));
      if (hit.length) problems.push('只写了方法论名词：' + hit.join('、'));
      if (!ANCHOR.test(val)) problems.push('没有可验证锚点（数字/文件/命令/可检验预测）');
      else if (options.checkPaths !== false) {
        const cp = checkPaths(val, options.cwd ?? process.cwd());
        if (!cp.ok) problems.push('锚点引用了不存在的文件：' + cp.missing.join('、'));
      }
    }
    results.push({ field: key, question: q, ok: problems.length === 0, problems });
  }
  const failed = results.filter((r) => !r.ok);
  return {
    total: results.length,
    passed: results.length - failed.length,
    verdict: failed.length === 0 ? '通过' : '不合格',
    failed: failed.map((r) => ({ field: r.field, problems: r.problems })),
    note: failed.length ? '把不合格的项补成具体内容再验一次，不要补方法论名词。' : '六项齐全，可以据此下判断。',
  };
}

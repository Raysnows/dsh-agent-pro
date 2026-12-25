// jargon.js — 黑话检测：不是判对错，是判"用户读不读得懂"
// 判据三类：企业黑话词、抽象名词堆叠（化/性/度/力/层）、长定语链（A的B的C的D）

const JARGON = [
  '赋能', '抓手', '闭环', '沉淀', '对齐', '拉通', '颗粒度', '组合拳', '顶层设计',
  '生态位', '护城河', '底层逻辑', '方法论', '范式', '迭代演进', '高内聚低耦合',
  '架构重构', '配置迁移', '方案评估', '实质性分化', '可插拔', '配置化解耦', '统一内核',
  '链路', '中台', '体系化', '结构化', '闭环管理', '价值交付', '协同增效', '降本增效',
  '打通', '串联', '形成合力', '抽象层', '治理层', '能力矩阵', '资源编排',
];

const NOMINAL_SUFFIX = /[\u4e00-\u9fa5]{2,}(?:化|性|度|力|层|机制|体系|链路|矩阵|编排)/g;
// 长定语链：连续 3 个以上"的"分隔的名词块
const LONG_CHAIN = /(?:[\u4e00-\u9fa5]{2,}的){2,}[\u4e00-\u9fa5]{2,}/g;

export function inspect(text) {
  const t = String(text ?? '');
  const hits = [];
  for (const w of JARGON) if (t.includes(w)) hits.push(w);
  const nominal = [...t.matchAll(NOMINAL_SUFFIX)].map((m) => m[0]);
  const chains = [...t.matchAll(LONG_CHAIN)].map((m) => m[0]);

  // 计分：黑话词每个 1 分，抽象名词每个 0.5，长定语链每个 1.5
  const score = hits.length + nominal.length * 0.5 + chains.length * 1.5;
  const verdict = score >= 4 ? '黑话过重' : score >= 2 ? '偏术语' : '说人话';

  return {
    verdict,
    score: Number(score.toFixed(1)),
    jargonWords: [...new Set(hits)],
    nominalizations: [...new Set(nominal)].slice(0, 8),
    longChains: [...new Set(chains)].slice(0, 3),
    note: verdict === '说人话'
      ? undefined
      : '把术语换成具体动作或对象：不说「配置化解耦」，说「把这段人设挪到一个配置里，不用改代码」。',
  };
}

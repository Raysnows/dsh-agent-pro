// modelcatalog.js — 读宿主的模型目录（provider 分组 + 每组模型）。
// DSH 0.3.0-rc.4 起 sessionController.modelCatalog() 没了（旧接口只在 rc.1 及以前），
// 现在宿主自己在 dsh-api-settings-controller 里用 ctx.llm 现算目录：
//   llm.listProviders() → [{id,name}]
//   llm.listModels(provider.id) → [{id,name,...}]
//   agentDefaultModel.currentSelection() → 默认 provider/model
// 插件只能拿 ctx.get(...) 的服务；这里是 index.js（/models）与 router.js（team_list 回填）共用的一份。
export async function readModelCatalog(ctx) {
  const get = (k) => { try { return ctx && typeof ctx.get === 'function' ? ctx.get(k) : null; } catch { return null; } };
  // 旧宿主兼容：rc.1 及以前 sessionController 自带 modelCatalog
  const sc = get('sessionController');
  if (sc && typeof sc.modelCatalog === 'function') {
    try { return await sc.modelCatalog(); } catch { /* 旧接口挂了就试新路 */ }
  }
  const llm = get('llm');
  if (!llm || typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') return null;
  let providers = [];
  try { providers = await llm.listProviders(); } catch { providers = []; }
  if (!Array.isArray(providers)) providers = [];
  const groups = [];
  for (const p of providers) {
    if (!p || !p.id) continue;
    try {
      const models = await llm.listModels(p.id);
      const entries = [];
      for (const m of (Array.isArray(models) ? models : [])) {
        if (!m || !m.id) continue;
        entries.push({ id: String(m.id), name: String(m.name || m.id) });
      }
      // 和宿主同一个口径：没有任何模型的 provider 不进目录（否则菜单里只有空分组）
      if (entries.length) groups.push({ id: String(p.id), name: String(p.name || p.id), models: entries });
    } catch { /* 单个 provider 发现失败，不拖垮整个目录 */ }
  }
  let def = null;
  try {
    const dm = get('agentDefaultModel');
    if (dm && typeof dm.currentSelection === 'function') def = dm.currentSelection();
  } catch { /* 默认选择拿不到不影响目录 */ }
  return { default: def || null, groups };
}
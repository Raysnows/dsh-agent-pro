
/**
 * client.js — dsh-agent-pro 的浏览器半边（工作区里唯一的前端文件，约 5 千行）。
 * 挂载点：设置 →「智能体Pro」独立分区（settings.section，自己渲染设置页）、
 * 会话顶部「团队」tab（conversation.view）、侧栏会话行团队标识（sidebar.session.row.leading）、
 * 以及右上角悬浮球/浮窗（记忆页 + 团队面板，自挂载）。
 * 不注册 plugins.row.config：插件的 Config 表单由宿主按 schema 自动生成，自定义设置页走 settings.section。
 */
window.__ModuleLoader__.load({
  id: `dsh-agent-pro`,
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const react = require('react')
    const h = react.createElement
    let reactDom = null
    try { reactDom = require('react-dom') } catch (e) { reactDom = null }
    // React 19 的 react-dom 主入口不再导出 createRoot（实测 0.3 的 client.react-dom.js 里
    // 一次 createRoot 都没有），要建根必须走 'react-dom/client'。createPortal 仍在主入口。
    let reactDomClient = null
    try { reactDomClient = require('react-dom/client') } catch (e) { reactDomClient = null }
    /** 官方 slot 文档要求：fixed 弹层必须 portal 到 document.body，否则会被 composer 的
     *  transform/clip 改坐标系——表现为「弹层位置偏下、被裁」。 */
    function Portal(props) {
      if (!reactDom || typeof reactDom.createPortal !== 'function') return props.children
      return reactDom.createPortal(props.children, document.body)
    }


    // ── 团队（会话页 tab） ──────────────────────────────────────────────
    // 编队（dsh-context）看的是子代理树；这里是真会话：成员有角色、有任务、有负责人。
    const TEAM_TAB = 'dsh-agiep-2048-team'
    const TEAM_LEFT = 'dsh-agiep-2048-team-left'

    const S = {
      // 全部用"阴影环"代替描边：亮/暗主题下都由底色对比出边，不靠一条硬边线（暗色下白描边特别脏）
      // 宽度必须钉死：root 是 slot 内容根，只给 height 不给 width 时，子元素（nowrap 文本、输入行）
      // 会把它的 min-content 撑到比窗口还宽，整个面板就被窗口裁掉了（非最大化窗口下必现）。
      root: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px 12px', fontSize: '12px',
        width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box',
        height: '100%', minHeight: 0, overflowY: 'auto', overflowX: 'hidden' },
      head: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
      hname: { fontSize: '14px', fontWeight: 600, color: 'var(--dsw-alias-label-primary, #111)' },
      chip: { fontSize: '11px', lineHeight: '18px', padding: '0 8px', borderRadius: '999px',
        appearance: 'none', WebkitAppearance: 'none', border: 'none', outline: 'none', fontFamily: 'inherit',
        background: 'transparent', color: 'var(--dsw-alias-label-secondary, #6b7280)',
        boxShadow: '0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary, #111) 12%, transparent)' },
      // 选中/开启：亮色毛玻璃 + 边缘阴影（不用硬描边，暗色下也不会糊）
      // 半透明亮底 + 背后模糊 + 一圈柔和投影 + 内侧 1px 高光，读起来像压在纸面下的玻璃片。
      chipLive: { fontSize: '11px', lineHeight: '18px', padding: '0 8px', borderRadius: '999px',
        appearance: 'none', WebkitAppearance: 'none', border: 'none', outline: 'none', fontFamily: 'inherit',
        // 开启态：团队色淡毛玻璃。底色混品牌色，才和"透明的关闭态"分得开；
        // 边缘全靠阴影（外投影 + 内侧高光 + 品牌色环），不用 border。
        background: 'linear-gradient(180deg,'
          + ' color-mix(in srgb, var(--agiep-accent, #2563eb) 20%, var(--dsw-alias-bg-layer-2, #fff)) 0%,'
          + ' color-mix(in srgb, var(--agiep-accent, #2563eb) 12%, var(--dsw-alias-bg-layer-1, #f7f8fa)) 100%)',
        backdropFilter: 'blur(8px) saturate(140%)', WebkitBackdropFilter: 'blur(8px) saturate(140%)',
        color: 'color-mix(in srgb, var(--agiep-accent, #2563eb) 65%, var(--dsw-alias-label-primary, #111))',
        fontWeight: 600,
        boxShadow: '0 1px 2px rgba(0,0,0,.10), 0 6px 14px color-mix(in srgb, var(--agiep-accent, #2563eb) 26%, transparent),'
          + ' inset 0 0 0 1px color-mix(in srgb, var(--agiep-accent, #2563eb) 50%, transparent),'
          + ' inset 0 1px 0 rgba(255,255,255,.55)' },
      card: { borderRadius: '10px', padding: '8px 10px', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box',
        background: 'var(--dsw-alias-bg-layer-2, #fff)', display: 'flex', flexDirection: 'column', gap: '6px',
        boxShadow: '0 1px 2px rgba(0,0,0,.06), 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary, #111) 8%, transparent)' },
      cardLead: { boxShadow: 'inset 3px 0 0 #6366f1, 0 1px 2px rgba(0,0,0,.06), 0 0 0 1px color-mix(in srgb, #6366f1 30%, transparent)' },
      rowHead: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      role: { fontSize: '13px', fontWeight: 600, color: 'var(--dsw-alias-label-primary, #111)' },
      meta: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, #9ca3af)', display: 'flex', gap: '10px', flexWrap: 'wrap' },
      dot: { width: '7px', height: '7px', borderRadius: '50%', display: 'inline-block' },
      tasks: { margin: 0, paddingLeft: '16px', fontSize: '11px', lineHeight: '1.6', color: 'var(--dsw-alias-label-secondary, #4b5563)' },
      inputRow: { display: 'flex', gap: '8px', rowGap: '6px', flexWrap: 'wrap', alignItems: 'center', minWidth: 0 },
      input: { flex: '1 1 140px', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', padding: '4px 10px', fontSize: '12px', borderRadius: '8px', outline: 'none', border: 'none',
        background: 'var(--dsw-alias-bg-layer-1, #f7f8fa)', color: 'var(--dsw-alias-label-primary, #111)',
        boxShadow: '0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary, #111) 10%, transparent)' },
      btn: { padding: '4px 12px', fontSize: '12px', borderRadius: '8px', cursor: 'pointer', border: 'none',
        background: 'var(--dsw-alias-bg-layer-2, #fff)', color: 'var(--dsw-alias-label-primary, #111)',
        boxShadow: '0 1px 2px rgba(0,0,0,.06), 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary, #111) 12%, transparent)' },
      btnPri: { padding: '4px 14px', fontSize: '12px', borderRadius: '8px', cursor: 'pointer', border: 'none',
        background: 'var(--dsw-alias-brand-primary, #2563eb)', color: '#fff',
        boxShadow: '0 2px 6px color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 35%, transparent)' },
      btnGhost: { padding: '2px 8px', fontSize: '11px', borderRadius: '6px', cursor: 'pointer', border: 'none',
        background: 'transparent', color: 'var(--dsw-alias-label-secondary, #8b90a0)' },
      note: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #6b7280)' },
      err: { fontSize: '11px', color: '#dc2626' },
      empty: { textAlign: 'center', color: 'var(--dsw-alias-label-tertiary, #9ca3af)', padding: '16px 0' },
      memberRow: { display: 'flex', gap: '8px', alignItems: 'center' },
      roleInput: { width: '88px', padding: '4px 10px', fontSize: '12px', borderRadius: '8px', border: 'none',
        background: 'var(--dsw-alias-bg-layer-1, #f7f8fa)', color: 'var(--dsw-alias-label-primary, #111)',
        boxShadow: '0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary, #111) 10%, transparent)' },
      check: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary, #4b5563)' },
      badge: { fontSize: '10px', lineHeight: '16px', padding: '0 6px', borderRadius: '5px', fontWeight: 600,
        display: 'inline-block', marginRight: '4px' },
      tag: { fontSize: '10px', lineHeight: '16px', padding: '0 6px', borderRadius: '5px', display: 'inline-block',
        marginRight: '4px', background: 'var(--dsw-alias-bg-layer-1, #f3f4f6)', color: 'var(--dsw-alias-label-secondary, #6b7280)' },
    }


    // 轻量非阻塞提示（替代 36 处原生 alert）：一个共用容器，点一下收起，数秒后自动消失。
    let toastTimer = null
    function agiepToast(text, kind) {
      const msg = String(text == null ? '' : text).trim() || '操作没有成功'
      if (typeof document === 'undefined' || !document.body) return
      let el = document.getElementById('agiep-toast')
      if (!el) {
        el = document.createElement('div')
        el.id = 'agiep-toast'
        el.setAttribute('role', 'status')
        el.setAttribute('aria-live', 'polite')
        document.body.appendChild(el)
      }
      el.setAttribute('data-kind', kind || 'info')
      el.textContent = msg
      el.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483000;'
        + 'max-width:min(520px,calc(100vw - 32px));max-height:40vh;overflow:auto;box-sizing:border-box;'
        + 'padding:8px 12px;border-radius:10px;font-size:12px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;'
        + 'cursor:pointer;pointer-events:auto;background:var(--dsw-alias-bg-layer-2,#fff);'
        + 'color:var(--dsw-alias-label-primary,#111);box-shadow:0 10px 28px rgba(0,0,0,.18),0 0 0 1px color-mix(in srgb,currentColor 14%,transparent);'
        + 'border-left:3px solid ' + (kind === 'error' ? '#dc2626' : (kind === 'ok' ? '#059669' : '#2563eb')) + ';'
      el.hidden = false
      if (toastTimer) clearTimeout(toastTimer)
      toastTimer = setTimeout(function () { if (el) el.hidden = true }, Math.min(12000, 3200 + msg.length * 12))
      el.onclick = function () { el.hidden = true }
    }
    function errorSummary(err) {
      const full = String((err && err.stack) || (err && err.message) || err || '未知错误')
      return { full: full, line: full.split('\n')[0].slice(0, 180) }
    }
    function ErrorNotice(props) {
      const [copied, setCopied] = react.useState(false)
      const info = errorSummary(props.err)
      const copy = function () {
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(info.full).then(function () { setCopied(true) }, function () { agiepToast('复制失败：展开下方详情手动复制', 'error') })
          } else agiepToast('当前环境不能自动复制：展开下方详情手动复制', 'error')
        } catch (e) { agiepToast('复制失败：展开下方详情手动复制', 'error') }
      }
      return h('div', { role: 'alert', style: { padding: '12px', fontSize: '12px', color: '#dc2626', lineHeight: '1.6' } },
        h('div', { style: { fontWeight: 600 } }, props.title || '这里渲染出错了'),
        h('div', { style: { marginTop: '2px', color: 'var(--dsw-alias-label-secondary, #4b5563)', overflowWrap: 'anywhere' } }, info.line),
        h('details', { style: { marginTop: '6px' } },
          h('summary', { style: { cursor: 'pointer', fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #6b7280)' } }, '错误详情'),
          h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #4b5563)', maxHeight: '180px', overflow: 'auto', margin: '4px 0 0' } }, info.full.slice(0, 4000))),
        h('button', { type: 'button', style: Object.assign({}, S.btnGhost, { marginTop: '6px' }), onClick: copy }, copied ? '已复制' : '复制错误详情'))
    }
    const TIER_COLOR = { S: '#7c3aed', A: '#2563eb', B: '#059669', C: '#9ca3af', '?': '#d1d5db' }

    const LOCAL_TIERS = [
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
    ]

    /** key 可能是 "provider/model" 或 "provider/subscription:a/b/模型"，档位只看最后一段。 */
    function modelNameOf(key) {
      const s = String(key || '')
      const part = s.indexOf('::') !== -1 ? s.split('::')[1] : s.split('/').pop()
      return String(part || '').trim()
    }

    const LOCAL_TAGS = [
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
    ]


    function tierFrom(s) {
      const v = String(s || '').toLowerCase().replace(/[\s_·]+/g, '-')
      if (!v) return ''
      if (/路由|router|^auto$/.test(v)) return ''
      for (let i = 0; i < LOCAL_TIERS.length; i++) {
        if (LOCAL_TIERS[i][0].test(v)) return LOCAL_TIERS[i][1]
      }
      return ''
    }

    /**
     * 档位解析：**先看显示名，再看 id**。
     * 之前列表用 name、卡片用 id，两个输入对不上就会出现"同一个模型列表写 S、卡片写 B"。
     * 现在两边都走这一个函数。
     */
    function tierOfLocal(id, name) {
      return tierFrom(name) || tierFrom(modelNameOf(id)) || ''
    }


    function tagsOfLocalPair(id, name) {
      const a = tagsFrom(name)
      const b = tagsFrom(modelNameOf(id))
      const out = a.slice()
      for (const t of b) if (out.indexOf(t) === -1) out.push(t)
      return out.slice(0, 4)
    }

    function tagsFrom(s) {
      const v = String(s || '').toLowerCase().replace(/[\s_·]+/g, '-')
      const out = []
      if (!v) return out
      for (let i = 0; i < LOCAL_TAGS.length; i++) {
        if (!LOCAL_TAGS[i][0].test(v)) continue
        for (const t of LOCAL_TAGS[i][1]) if (out.indexOf(t) === -1) out.push(t)
      }
      return out.slice(0, 4)
    }

    // 档位就写字母（S/A/B/C），含义放悬停里，省得占宽度
    const TIER_HINT = { S: 'S：旗舰大模型', A: 'A：主力，干活够用', B: 'B：便宜能跑', C: 'C：小模型' }

    function TierBadge(props) {
      const t = props.tier
      if (!t) return null
      const solid = t === 'S' || t === 'A'
      return h('span', {
        style: Object.assign({}, S.badge, solid
          ? { background: TIER_COLOR[t], color: '#fff' }
          : { background: 'transparent', color: TIER_COLOR[t], border: '1px solid ' + TIER_COLOR[t] }),
        title: TIER_HINT[t] || t,
      }, t)
    }

    function TagChips(props) {
      const dim = props.dim === true
      return h('span', { style: { whiteSpace: 'nowrap', flexShrink: 0 } }, (props.tags || []).map(function (t, i) {
        return h('span', {
          key: i,
          style: dim
            ? Object.assign({}, S.tag, { opacity: 0.62, boxShadow: 'none',
                background: 'color-mix(in srgb, currentColor 6%, transparent)' })
            : S.tag,
          title: props.title || null,
        }, t)
      }))
    }

    function ago(ms) {
      if (!ms) return '—'
      const d = Date.now() - ms
      if (d < 60000) return Math.max(1, Math.round(d / 1000)) + ' 秒前'
      if (d < 3600000) return Math.round(d / 60000) + ' 分前'
      if (d < 86400000) return Math.round(d / 3600000) + ' 小时前'
      return Math.round(d / 86400000) + ' 天前'
    }

    // 宿主的 webServer 只接受 GET/HEAD（其它方法 405），所以写操作也走 GET，
    // 参数塞进 query：/api/agiep-2048/act?op=xxx&payload=<urlencoded JSON>。
    async function act(op, payload) {
      const url = '/api/agiep-2048/act?op=' + encodeURIComponent(op) +
        '&payload=' + encodeURIComponent(JSON.stringify(payload || {}))
      const res = await fetch(url, { headers: { accept: 'application/json' } })
      const json = await res.json().catch(function () { return {} })
      if (!res.ok) throw new Error((json && json.error) || ('HTTP ' + res.status))
      if (json && json.ok === false) {
        const err = new Error(json.error || '操作失败')
        err.payload = json          // 冲突时要看 files / conflict，别只剩一句错误
        throw err
      }
      return json
    }

    // 自绘下拉：原生 option 只能放文字，而这里要的是有色小贴纸，所以整块自己画。
    /** 预设标签：常用的先给出来，点一下就勾上，不用手打。数量控制在 15 个以内，方便一眼扫完。 */
    const PRESET_TAGS = ['代码', '推理', '长文', '多模态', '视觉', '语音', 'Agent', '中文',
      '快速', '高性价比', '免费', '开源', '主力', '小模型', '评测版']
    // ── 设置页（settings.section）：鲸鱼娘图标 + 插件身份 + 团队/标签概况 + 只读配置 ──
    const SECTION_ID = 'agi-exp2048'
    /** 插件图标：定稿一版（按设计库「霓虹暗黑」重画的编队节点 v2，原创，不含第三方图形）。
     *  图片走 GET /api/agiep-2048/icon?name=<变体>&size=<px>，从 assets/icons 现取，
     *  不把 base64 焊进 bundle；换图标只改 localStorage 的一个名字。 */
    /** 图标内容改了但名字没变时，靠这个版本号让浏览器重新取图（/icon 路由允许浏览器缓存 24h）。 */
    const ICON_REV = '20261201b'
    const ICON_NAME = 'L-team-nodes'   // 定稿唯一一版（编队节点 v2，原创；接口/资产只认它）
    const iconUrl = function (name, size) {
      const px = size >= 128 ? 256 : (size >= 64 ? 64 : 48)
      return '/api/agiep-2048/icon?name=' + encodeURIComponent(name || ICON_NAME) + '&size=' + px + '&v=' + ICON_REV
    }
    function WhaleIcon(props) {
      const s = (props && props.size) || 20
      return h('img', {
        src: iconUrl(ICON_NAME, s), width: s, height: s, alt: '', 'aria-hidden': 'true', draggable: false,
        style: { display: 'block', borderRadius: Math.max(3, Math.round(s * 0.22)) + 'px', objectFit: 'cover' },
      })
    }

    /** 本机 embedding 模型目录（维度/大小/定位取自 Qdrant 官方「Ollama as embedding server」的模型表）。
     *  放在客户端是为了「后端连不上本机服务」时列表照样显示 —— 先能看见有哪些模型，再去启动服务。 */
    const LOCAL_MODELS = [
      { id: 'all-minilm', dim: 384, size: '≈46 MB', tier: '极速', note: '最小最快，英文为主；机器弱或只要关键词增强时用' },
      { id: 'nomic-embed-text', dim: 768, size: '≈274 MB', tier: '轻量', note: '早期常用，英文好、中文一般' },
      { id: 'embeddinggemma-2:270m', dim: 768, size: '304 MB', tier: '轻量多语', note: '多语，支持 512/256/128 维（可截断）' },
      { id: 'bge-m3', dim: 1024, size: '1.2 GB', tier: '多语推荐', note: '中文/多语都稳，8k 上下文；插件默认值' },
      { id: 'qwen3-embedding:0.6b', dim: 1024, size: '639 MB', tier: '高质量', note: '32k 上下文，可降到 32 维；性价比高' },
      { id: 'qwen3-embedding:4b', dim: 2560, size: '2.5 GB', tier: '更强', note: '质量明显更好，需要约 8GB 内存' },
      { id: 'qwen3-embedding:8b', dim: 4096, size: '4.7 GB', tier: '最强', note: '一般本地检索用不上，除非机器很强' },
      { id: 'mxbai-embed-large', dim: 1024, size: '≈670 MB', tier: '早期', note: '英文老牌，中文别用' },
    ]
    /** 设置页：只管经验库（记忆）/ 检索 / 下载。团队在会话顶部「团队」tab，不在这页。 */
    function AgiepSettingsPage(props) {
      const [info, setInfo] = react.useState(null)
      const [msg, setMsg] = react.useState('')
      const [form, setForm] = react.useState(null)
      // 「已保存」的基线：/config 回的原始值；保存成功后就前移，脏不脏只看 form 和它
      const [base, setBase] = react.useState(null)
      const [saving, setSaving] = react.useState(false)
      // 保存状态三态：idle 无改动 / saving 正在保存 / saved 已保存（2 秒后淡回 idle）
      const [saveState, setSaveState] = react.useState('idle')
      // 云端凭据：只存在于本次页面状态，点了「保存凭据」才写进插件自己的凭据文件
      const [cloudUri, setCloudUri] = react.useState('')
      const [cloudToken, setCloudToken] = react.useState('')
      // embedding 服务的 API Key：同样只存在于页面状态，点保存才写凭据文件
      const [embKey, setEmbKey] = react.useState('')
      // 自检结果：云端连通 / embedding 维度 / 本机服务探活，共用一条状态行（切页签清空，不把上个分区的提示带过去）
      const [probe, setProbe] = react.useState(null)
      // 页面内的轮询定时器（本机模型下载、内置模型下载）必须在卸载时清掉，否则切走设置页后还会每 1.5 秒请求 + setState。
      const pollTimers = react.useRef([])
      react.useEffect(function () {
        return function () {
          for (const id of pollTimers.current) { try { clearInterval(id) } catch { /* 已停 */ } }
          pollTimers.current = []
          try { if (window.__agiepPullPoll) { clearInterval(window.__agiepPullPoll); window.__agiepPullPoll = null } } catch { /* 老宿主 */ }
        }
      }, [])
      // 维度体检结果：集合要多宽的向量 / 当前模型出多宽
      const [dims, setDims] = react.useState(null)
      // 本机模型：已装列表 + 可下载目录 + 下载进度
      const [locals, setLocals] = react.useState(null)
      const [pullMap, setPullMap] = react.useState({})
      // 模型列表默认只露推荐，点「展开」才看全部
      const [showAllModels, setShowAllModels] = react.useState(false)
      // 配置分页签：一屏只放一类，避免长列表看花眼
      const [tab, setTabState] = react.useState(function () { return resolveSetTab(readSetTab()) })
      const setTab = function (v) { setProbe(null); setTabState(v); writeSetTab(v) }
      // 「基础与记忆」子块：各自独立折叠（同时开多个方便对照，不做手风琴），展开状态记在本机 localStorage
      const [openSubs, setOpenSubs] = react.useState(function () {
        const init = normalizeSetOpen(readSetOpenLs())
        const legacy = SET_LEGACY_SUB[readSetTab()] || ''
        if (legacy) init[legacy] = true
        return init
      })
      const [activeSub, setActiveSub] = react.useState('basic')
      const [jumpTarget, setJumpTarget] = react.useState(null)
      const subRefs = react.useRef({})
      const headerWrapRef = react.useRef(null)
      const [headerH, setHeaderH] = react.useState(124)
      const scrollBoxRef = react.useRef(null)
      const activeSubRef = react.useRef('basic')
      const spyComputeRef = react.useRef(null)
      const spacerRef = react.useRef(null)
      const layoutEffect = react.useLayoutEffect || react.useEffect
      // 动态找真正在滚的那一层：不能只信挂载时缓存的 scrollBoxRef（展开子块后滚动高度会变，宿主也可能换滚动层）
      const findScrollBox = function () {
        const de = document.scrollingElement || document.documentElement
        let el = setRootRef.current ? setRootRef.current.parentElement : null
        let firstAuto = null
        while (el && el !== document.body && el !== document.documentElement) {
          let oy = ''
          try { oy = window.getComputedStyle(el).overflowY || '' } catch (e) { oy = '' }
          if (/^(auto|scroll)$/.test(oy)) {
            if (!firstAuto) firstAuto = el
            if (el.scrollHeight > el.clientHeight + 1) return el
          }
          el = el.parentElement
        }
        if (de && de.scrollHeight > de.clientHeight + 1) return de
        return firstAuto || scrollBoxRef.current || de
      }
      // 底部补白：给最后一块补足「能滚到吸顶页头下方」的滚动空间，避免最后一块太矮滚不到顶导致点了不高亮
      const syncBottomSpacer = function () {
        const sp = spacerRef.current
        if (!sp) return
        const box = findScrollBox()
        const lastEl = subRefs.current[SET_SUB_DEFS[SET_SUB_DEFS.length - 1][0]]
        if (!box || !lastEl) return
        const listenOnWindow = box === document.documentElement || box === document.body || box === window
        const ch = listenOnWindow ? (window.innerHeight || box.clientHeight) : box.clientHeight
        const topOffset = (headerWrapRef.current ? headerWrapRef.current.offsetHeight : 124) + 12
        const lastH = lastEl.offsetHeight || 44
        // 右栏容器有 10px gap，补白本身高度减掉这 10px
        const pad = Math.max(0, Math.ceil(ch - lastH - topOffset + 8 - 10))
        if (sp.style.height !== pad + 'px') sp.style.height = pad + 'px'
      }
      react.useEffect(function () {
        const onResize = function () { syncBottomSpacer(); if (spyComputeRef.current) spyComputeRef.current() }
        window.addEventListener('resize', onResize)
        return function () { window.removeEventListener('resize', onResize) }
      }, [tab, openSubs])
      // 页签滑块白框：量目标按钮的 offsetLeft/offsetWidth，切换时滑过去（和团队面板同一套做法）
      const setTabRefs = react.useRef([])
      const [tabInk, setTabInk] = react.useState({ left: 0, width: 0 })
      const setRootRef = react.useRef(null)
      react.useEffect(function () {
        const measure = function () {
          const idx = SET_TAB_DEFS.findIndex(function (t) { return t[0] === tab })
          const el = setTabRefs.current[idx < 0 ? 0 : idx]
          if (!el) return
          setTabInk({ left: el.offsetLeft, width: el.offsetWidth })
        }
        const raf = window.requestAnimationFrame(measure)
        window.addEventListener('resize', measure)
        return function () { window.cancelAnimationFrame(raf); window.removeEventListener('resize', measure) }
      }, [tab, form])
      // 设置页在「有/无滑动条」之间切换时内容宽度会跟着跳（页面看着在变大变小）。
      // 找到我们这个区块最近的滚动祖先，给它留一条固定槽位（scrollbar-gutter: stable），
      // 没滚动条时也占着，内容宽度就恒定；卸载时还原，别影响宿主的其它页面。
      react.useEffect(function () {
        let el = setRootRef.current
        let firstAuto = null
        let target = null
        while (el && el !== document.body && el !== document.documentElement) {
          let oy = ''
          try { oy = window.getComputedStyle(el).overflowY || '' } catch (e) { oy = '' }
          if (/^(auto|scroll)$/.test(oy)) {
            if (!firstAuto) firstAuto = el
            // 优先挑「真的在滚」的那一层：往里还套了一层 overflow:auto 的空壳时，别把槽位留给空壳
            if (el.scrollHeight > el.clientHeight + 1) { target = el; break }
          }
          el = el.parentElement
        }
        if (!target) target = firstAuto
        if (!target) {
          const de = document.documentElement
          if (de && de.scrollHeight > de.clientHeight + 1) target = de
        }
        if (!target) return undefined
        scrollBoxRef.current = target
        const prev = target.style.scrollbarGutter
        const prevAnchor = target.style.overflowAnchor
        target.style.scrollbarGutter = 'stable'
        // 关掉浏览器滚动锚定：展开/收起上方子块时浏览器不再擅自改 scrollTop 抢位置（点了上下横跳的主因之一）
        target.style.overflowAnchor = 'none'
        return function () { scrollBoxRef.current = null; try { target.style.scrollbarGutter = prev; target.style.overflowAnchor = prevAnchor } catch (e) { /* 拿不到就算了 */ } }
      }, [])
      // 页头 + 页签栏吸顶锁定：量它的真实高度，给左侧索引的 sticky top 和跳转/高亮偏移用
      react.useEffect(function () {
        const measureH = function () {
          const el = headerWrapRef.current
          if (!el || !el.offsetHeight) return
          setHeaderH(function (prev) { return Math.abs(prev - el.offsetHeight) > 0.5 ? el.offsetHeight : prev })
        }
        measureH()
        const raf = window.requestAnimationFrame(measureH)
        window.addEventListener('resize', measureH)
        let ro = null
        try {
          if (typeof ResizeObserver === 'function' && headerWrapRef.current) { ro = new ResizeObserver(measureH); ro.observe(headerWrapRef.current) }
        } catch (e) { /* 拿不到就只用手动重算 */ }
        return function () {
          window.cancelAnimationFrame(raf)
          window.removeEventListener('resize', measureH)
          try { if (ro) ro.disconnect() } catch (e) { /* 已断 */ }
        }
      }, [tab, msg])
      const updateOpenSubs = function (next) { setOpenSubs(next); writeSetOpenLs(next) }
      const toggleSub = function (id) { updateOpenSubs(Object.assign({}, openSubs, { [id]: !openSubs[id] })) }
      const setAllSubs = function (open) {
        const next = {}
        for (const pair of SET_SUB_DEFS) next[pair[0]] = !!open
        updateOpenSubs(next)
      }
      // 按设计库「锚点目录」：当前章节 = 最后一个 secTop <= scrollTop + 吸顶高 + 余量 的子块；只在下标变化时 setState
      react.useEffect(function () {
        if (tab !== 'general') return undefined
        const listenTarget = window
        let ticking = false
        const compute = function () {
          ticking = false
          const box = findScrollBox()
          if (!box) return
          const ids = SET_SUB_DEFS.map(function (p) { return p[0] })
          const listenOnWindow = box === document.documentElement || box === document.body || box === window
          const boxTop = listenOnWindow ? 0 : box.getBoundingClientRect().top + (box.clientTop || 0)
          const scrollTop = listenOnWindow ? (window.scrollY || window.pageYOffset || 0) : box.scrollTop
          const lineY = (headerWrapRef.current ? headerWrapRef.current.offsetHeight : 124) + 40
          const tops = ids.map(function (id) {
            const el = subRefs.current[id]
            return el ? (el.getBoundingClientRect().top - boxTop + scrollTop) : null
          })
          syncBottomSpacer()
          const cur = pickActiveSub(tops, scrollTop, lineY, ids)
          if (cur && cur !== activeSubRef.current) { activeSubRef.current = cur; setActiveSub(cur) }
        }
        spyComputeRef.current = compute
        // capture:true 能接到内部任意一层 div 的 scroll（scroll 事件本身不冒泡）
        const onScroll = function () { if (!ticking) { ticking = true; window.requestAnimationFrame(compute) } }
        listenTarget.addEventListener('scroll', onScroll, { passive: true, capture: true })
        compute()
        return function () { spyComputeRef.current = null; listenTarget.removeEventListener('scroll', onScroll, { capture: true }) }
      }, [tab, openSubs])
      react.useEffect(function () { activeSubRef.current = activeSub }, [activeSub])
      layoutEffect(function () { if (tab === 'general') syncBottomSpacer() }, [tab, openSubs, headerH])
      // 旧页签刷新回来的定位：store/model/search/down/ui 已并进「基础与记忆」，刷新后自动展开并滚到那一块
      react.useEffect(function () {
        const legacy = SET_LEGACY_SUB[readSetTab()] || ''
        if (legacy && tab === 'general') {
          const raf = window.requestAnimationFrame(function () { setJumpTarget({ id: legacy, nonce: Date.now() }) })
          return function () { window.cancelAnimationFrame(raf) }
        }
        return undefined
      }, [])
      // 快速索引点击：展开目标子块后同步（绘制前）一次到位改 scrollTop，零动画、不等帧，不调用 scrollIntoView 带动外层
      layoutEffect(function () {
        if (!jumpTarget || tab !== 'general') return undefined
        const id = jumpTarget.id
        syncBottomSpacer()
        const box = findScrollBox()
        const el = subRefs.current[id]
        if (!box || !el) return undefined
        const listenOnWindow = box === document.documentElement || box === document.body || box === window
        const startTop = listenOnWindow ? (window.scrollY || window.pageYOffset || 0) : box.scrollTop
        const boxTop = listenOnWindow ? 0 : box.getBoundingClientRect().top + (box.clientTop || 0)
        const topOffset = (headerWrapRef.current ? headerWrapRef.current.offsetHeight : 124) + 12
        const destTop = Math.max(0, Math.round(el.getBoundingClientRect().top - boxTop + startTop - topOffset))
        activeSubRef.current = id
        setActiveSub(id)
        if (Math.abs(destTop - startTop) >= 1) {
          if (listenOnWindow) window.scrollTo(0, destTop); else box.scrollTop = destTop
        }
        // 同帧立刻算一次高亮（含「已到底部选最后一块」规则），不等异步 scroll 事件，避免闪烁/横跳
        if (spyComputeRef.current) spyComputeRef.current()
        return undefined
      }, [jumpTarget, tab])
      const goSub = function (id) {
        if (!openSubs[id]) updateOpenSubs(Object.assign({}, openSubs, { [id]: true }))
        activeSubRef.current = id
        setActiveSub(id)
        setJumpTarget({ id: id, nonce: Date.now() })
      }
      // 注意：这里按「普通函数直接调用」返回 div，不用 h(CollapseSection) 包成组件——否则每次输入重渲染子块 identity 变化会把输入框重挂载丢焦点
      const SubBlock = function (id, title, summary) {
        const kids = Array.prototype.slice.call(arguments, 3)
        const open = !!openSubs[id]
        return h('div', { key: 'sub-' + id, ref: function (el) { subRefs.current[id] = el }, 'data-agiep-sub': id,
          style: { width: '100%', boxSizing: 'border-box', border: '1px solid ' + (open ? 'color-mix(in srgb, ' + brand + ' 22%, transparent)' : line), borderRadius: '12px', overflow: 'hidden',
            background: 'var(--dsw-alias-bg-layer-2, #fff)', boxShadow: open ? '0 2px 10px rgba(15,23,42,.035)' : 'none', transition: 'border-color .2s ease, box-shadow .2s ease' } },
          h('button', { type: 'button', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'agiep-sub-body-' + id,
            onClick: function () { toggleSub(id) },
            style: { width: '100%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '9px', padding: '10px 13px',
              background: open ? 'color-mix(in srgb, ' + brand + ' 4%, transparent)' : 'transparent',
              border: 'none', borderBottom: open ? '1px solid color-mix(in srgb, ' + brand + ' 12%, transparent)' : 'none',
              cursor: 'pointer', fontFamily: 'inherit', color: 'inherit', textAlign: 'left' } },
            h('span', { 'aria-hidden': true, style: { width: '3px', height: '14px', borderRadius: '2px', background: brand, opacity: open ? 1 : 0.45, flex: '0 0 auto' } }),
            h('span', { style: { fontSize: '12.5px', fontWeight: 600, color: 'inherit', flex: '0 0 auto' } }, title),
            summary ? h('span', { title: summary, style: { fontSize: '10.5px', color: dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1 1 auto', minWidth: 0, marginLeft: '2px' } }, summary) : null,
            h('span', { 'aria-hidden': true, style: { width: '22px', height: '22px', borderRadius: '7px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                flex: '0 0 auto', marginLeft: summary ? '0' : 'auto', background: open ? 'color-mix(in srgb, ' + brand + ' 10%, transparent)' : 'color-mix(in srgb, currentColor 5%, transparent)' } },
              h('svg', { width: 11, height: 11, viewBox: '0 0 12 12',
                style: { transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .2s ease', color: open ? brand : dim } },
                h('path', { d: 'M4.6 3 L7.4 6 L4.6 9', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' })))),
          open ? h.apply(null, ['div', { id: 'agiep-sub-body-' + id, style: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 14px 14px' } }].concat(kids)) : null)
      }
      // 左侧竖排快速索引（锚点目录式）：吸附在锁定的页头下方，滚动自动高亮，点一下展开并平滑滚过去
      const SubIndex = function () {
        return h('nav', { 'aria-label': '快速索引', className: 'agiep-set-toc',
          style: { position: 'sticky', top: (headerH + 10) + 'px', zIndex: 10, width: '126px', flex: '0 0 126px', boxSizing: 'border-box',
            display: 'flex', flexDirection: 'column', gap: '2px', padding: '8px 7px 7px',
            maxHeight: 'calc(100vh - ' + (headerH + 40) + 'px)', overflowY: 'auto', scrollbarWidth: 'none',
            background: 'var(--dsw-alias-bg-layer-2, #fff)', border: '1px solid ' + line, borderRadius: '12px', boxShadow: '0 1px 3px rgba(15,23,42,.03)' } },
          h('div', { style: { fontSize: '10px', fontWeight: 600, letterSpacing: '.06em', color: dim, padding: '2px 8px 5px' } }, '快速索引'),
          SET_SUB_DEFS.map(function (pair) {
            const id = pair[0], on = activeSub === id, open = !!openSubs[id]
            return h('button', { key: 'idx-' + id, type: 'button', className: 'agiep-set-toc-item', 'aria-current': on ? 'true' : undefined,
              title: '跳到「' + pair[1] + '」（当前' + (open ? '已展开' : '已收起，点一下会自动展开') + '）',
              onMouseDown: function (e) { e.preventDefault() },
              onClick: function () { goSub(id) },
              style: { position: 'relative', display: 'flex', alignItems: 'center', gap: '6px', width: '100%', boxSizing: 'border-box',
                padding: '7px 8px 7px 11px', borderRadius: '8px', border: '1px solid transparent', cursor: 'pointer', fontFamily: 'inherit', fontSize: '11.5px',
                fontWeight: on ? 600 : 500, color: on ? brand : soft,
                background: on ? 'color-mix(in srgb, ' + brand + ' 10%, transparent)' : 'transparent', whiteSpace: 'nowrap', textAlign: 'left',
                transition: 'background .18s ease, color .18s ease' } },
              h('span', { 'aria-hidden': true, style: { position: 'absolute', left: '1px', top: '8px', bottom: '8px', width: '3px', borderRadius: '2px',
                background: on ? brand : 'transparent' } }),
              h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, pair[1]),
              h('span', { 'aria-hidden': true, style: { width: '5px', height: '5px', borderRadius: '50%', boxSizing: 'border-box', flex: '0 0 auto',
                border: open ? 'none' : '1px solid ' + dim, background: open ? (on ? brand : success) : 'transparent' } }))
          }),
          h('div', { 'aria-hidden': true, style: { height: '1px', background: line, margin: '6px 5px 5px' } }),
          h('div', { style: { display: 'flex', gap: '4px', padding: '0 2px' } },
            h('button', { type: 'button', className: 'agiep-set-toc-all', onMouseDown: function (e) { e.preventDefault() }, onClick: function () { setAllSubs(true) },
              style: { flex: '1 1 0', minWidth: 0, padding: '4px 2px', fontSize: '10px', borderRadius: '7px', border: '1px solid ' + line,
                background: 'transparent', color: soft, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' } }, '全部展开'),
            h('button', { type: 'button', className: 'agiep-set-toc-all', onMouseDown: function (e) { e.preventDefault() }, onClick: function () { setAllSubs(false) },
              style: { flex: '1 1 0', minWidth: 0, padding: '4px 2px', fontSize: '10px', borderRadius: '7px', border: '1px solid ' + line,
                background: 'transparent', color: soft, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' } }, '全部收起')))
      }
      // 页头那个 ⓘ：hover / 点击才展开说明，默认不占版面
      const [showHelp, setShowHelp] = react.useState(false)
      // 工具按需加载（独立扩展 dsh-ondemand-tools）：主插件只通过 /act 代理联动扩展状态；未安装时本页提供手动下载安装入口
      const TG_SPEC_LS = 'agiep-ondemand-tools-spec'
        const DEFAULT_TG_SPEC = 'https://github.com/Raysnows/dsh-ondemand-tools/releases/download/v1.3.0/dsh-ondemand-tools-1.3.0.tgz'
        const [tgSpec, setTgSpecState] = react.useState(function () { try { var saved = window.localStorage.getItem(TG_SPEC_LS); return (!saved || saved === 'dsh-ondemand-tools') ? DEFAULT_TG_SPEC : saved } catch (e) { return DEFAULT_TG_SPEC } })
      const [tgInstalling, setTgInstalling] = react.useState(false)
      const [tgInstallMsg, setTgInstallMsg] = react.useState('')
      const [tg, setTg] = react.useState(null)
      const [tgErr, setTgErr] = react.useState('')
      // 自带模型（进程内 ONNX）的安装状态与下载进度
      const [builtin, setBuiltin] = react.useState(null)
      // 说话风格：预设列表来自宿主注册表；自检回「预设判定到底有没有拿到会话预设」
      const [presetList, setPresetList] = react.useState(null)
      const [toneProbe, setToneProbe] = react.useState(null)
      const setField = function (k, v) { setForm(function (prev) { return Object.assign({}, prev || {}, { [k]: v }) }) }
      const load = function () {
        fetch('/api/agiep-2048/config', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) {
            if (!j || !j.ok) return
            setInfo(j)
            const cf = Object.assign({}, j.config || {})
            const saved = readUiLs() || {}
            // 老后端还没这两项时用本机缓存兜底；已有的话不以 profile 覆盖本机选择（优先级就是本机优先）
            for (const k of ['floatBall', 'teamTab']) {
              if (cf[k] === undefined && (saved[k] === true || saved[k] === false)) cf[k] = saved[k]
            }
            setForm(function (prev) { return prev || cf })
            setBase(function (prev) { return prev || Object.assign({}, cf) })
          }).catch(function () {})
      }
      react.useEffect(function () { load() }, [])
      const loadGate = function () {
        act('toolstate', {}).then(function (j) {
          if (j && j.ok === false) { setTgErr(String(j.error || '读不到工具加载状态')); setTg(null); return }
          setTgErr(''); setTg(j)
        }).catch(function (e) { setTgErr(String((e && e.message) || e)); setTg(null) })
      }
      const setTgSpec = function (v) { setTgSpecState(v); try { window.localStorage.setItem(TG_SPEC_LS, v) } catch (e) { /* 存不上不影响本次安装 */ } }
      const installToolgate = function () {
        const spec = String(tgSpec || '').trim() || DEFAULT_TG_SPEC
        setTgInstalling(true); setTgErr('')
        setTgInstallMsg('正在通过宿主插件管理器下载并安装 ' + spec + ' …')
        act('gateinstall', { spec: spec })
          .then(function (j) {
            setTgInstalling(false)
            const info = (j && j.result) || {}
            const app = String(info.application || '')
            setTgInstallMsg('安装请求已完成' + (info.target ? '（' + info.target + '）' : '') +
              (app && app !== 'applied' ? ' · 宿主返回：' + app + (app === 'restart-required' ? '（需要重启桌面端后扩展才会挂载）' : '') : '') +
              '。正在重新检测扩展状态…')
            loadGate()
          })
          .catch(function (e) {
            setTgInstalling(false)
            setTgInstallMsg('没装上：' + String((e && e.message) || e))
          })
      }
      const updateGate = function (patch) {
        act('toolset', patch).then(function (j) { setTg(j || null) })
          .catch(function (e) { setTgErr(String((e && e.message) || e)) })
      }
      const toggleGateGroup = function (id, on) {
        act('toolgroup', { id: id, activated: !!on }).then(function (j) { setTg(j || null) })
          .catch(function (e) { setTgErr(String((e && e.message) || e)) })
      }
      react.useEffect(function () { if (tab === 'tools') loadGate() }, [tab])
      const loadTone = function () {
        fetch('/api/agiep-2048/presets', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) { setPresetList(j && j.ok && Array.isArray(j.presets) ? j.presets : []) })
          .catch(function () { setPresetList([]) })
        act('prompttext', {}).then(function (j) { setToneProbe(j && j.ok !== false ? j : { ok: false }) })
          .catch(function () { setToneProbe({ ok: false }) })
      }
      react.useEffect(function () { if (tab === 'tone') loadTone() }, [tab])
      const loadLocals = function () {
        act('locals', {}).then(function (j) { setLocals(j || { ok: false }) })
          .catch(function (e) { setLocals({ ok: false, error: String((e && e.message) || e) }) })
      }
      // 下载进度：拉起来之后每 1.5 秒问一次；全部结束时停表并刷新已装列表
      const startPoll = function () {
        if (window.__agiepPullPoll) return
        window.__agiepPullPoll = window.setInterval(function () {
          act('pullstatus', {}).then(function (j) {
            const map = {}
            let pulling = false
            for (const p of ((j && j.pulls) || [])) { map[p.model] = p; if (p.state === 'pulling') pulling = true }
            setPullMap(map)
            if (!pulling) {
              window.clearInterval(window.__agiepPullPoll)
              window.__agiepPullPoll = null
              loadLocals()
            }
          }).catch(function () {})
        }, 1500)
      }

      // 可改字段清单：以服务端 /config 回的 editable 为准（与 cfgset 白名单同一份），拿不到才退回本页兜底名单。
      // 只用于「客户端与服务端清单是否漂移」的契约检查（tests/source-contract/settings-contract.mjs）；页面控件已经全部手写，不再有自动兜底区。
      const SETTINGS_EDITABLE = (info && Array.isArray(info.editable) && info.editable.length) ? info.editable :
        ['jargonLevel', 'memoryEnabled', 'memoryRecall', 'teamTools', 'vectorMode', 'dataDir', 'collection', 'embeddingProvider', 'embeddingModel', 'embeddingEndpoint', 'localEmbeddingEndpoint', 'localEmbeddingModel', 'builtinDir', 'topK', 'scoreFloor', 'fusion', 'hybridWeight', 'mmrLambda', 'decayHalfLifeDays', 'dedupeThreshold', 'maxEntries', 'rerank', 'rerankModel', 'rerankEndpoint', 'recallMaxChars', 'recallLog', 'npmRegistry', 'pipIndex', 'downloadProxy', 'downloadTimeoutSec', 'floatBall', 'teamTab', 'toneMode', 'toneLength', 'tonePresets', 'recallCache', 'recallCacheTtlSec', 'rerankTrigger', 'rerankCosTop1', 'rerankMinHits', 'rerankPool', 'secretsPath', 'defaultPreset', 'defaultCwd', 'leadModelAllowlist', 'worktreeSetup', 'mergeConflict', 'maxInflight']   // 与 index.js 的 PAGE_EDITABLE 必须逐项一致（tests/source-contract/settings-contract.mjs 会查）
      const dim = 'var(--dsw-alias-label-tertiary, #6b7280)'
      const soft = 'var(--dsw-alias-label-secondary, #4b5563)'
      const brand = 'var(--agiep-accent, #2563eb)'
      const success = 'var(--dsw-alias-state-success-primary, #16a34a)'
      const warn = 'var(--dsw-alias-state-warn-primary, #b45309)'
      const line = 'var(--dsw-alias-border-l2, rgba(0,0,0,.10))'
      const input = { padding: '5px 8px', fontSize: '12px', borderRadius: '7px', border: '1px solid ' + line,
        background: 'var(--dsw-alias-bg-layer-2, #fff)', color: 'inherit', outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' }

      const mode = String((form && form.vectorMode) || 'local')
      const cloud = mode === 'cloud'
      const rerankOn = String((form && form.rerank) || 'off') === 'endpoint'
      const embProvider = String((form && form.embeddingProvider) || 'none')
      // 目录：优先用后端回的（含实际可拉取的标记），拿不到就退回客户端常量 —— 列表永远能看见
      const catalog = (locals && locals.catalog && locals.catalog.length) ? locals.catalog : LOCAL_MODELS
      const serviceDown = !!(locals && locals.ok === false)
      react.useEffect(function () { if (embProvider === 'local') loadLocals() }, [embProvider])
      const flag = function (k) { return form && (form[k] === true || String(form[k]) === 'true') }
      const val = function (k) { return form && form[k] != null ? form[k] : '' }
      // 试算结果里报「实际用的是哪条来源」——以前写死「进程内」，云端算出来的 1024 维也标成进程内
      const provLabel = function (p) { return p === 'builtin' ? '自带（进程内）' : (p === 'local' ? '本机服务' : (p === 'api' ? '云端 API' : String(p || ''))) }

      /** 一条配置：标题 + 控件 + 一行说明（说明直接排出来，不用 hover 才知道）。 */
      // 说明默认只挂 title（悬浮看）；以 ! 开头的才常显 —— 用户嫌每格下面都有灰字太密
      const Field = function (key, label, control, hint, badge) {
        const show = typeof hint === 'string' && hint.charAt(0) === '!'
        const text = show ? hint.slice(1) : hint
        return h('div', { key: 'f-' + key, title: text || '', style: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 } },
          h('span', { style: { fontSize: '12px', fontWeight: 500, color: 'inherit', display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', maxWidth: '100%' } }, label, badge || null),
          control,
          show ? h('span', { style: { fontSize: '10.5px', lineHeight: 1.55, color: dim } }, text) : null)
      }
      /** 「只在本机凭据文件」标识：贴在每一个要填 Token / API Key 的字段旁边——密钥去哪，不用滚回页头看。 */
      const KeyBadge = function () {
        const text = '只在本机凭据文件'
        return h('span', { role: 'note', 'aria-label': text,
          title: 'API Key / Token 只写进插件自己的凭据文件（<数据目录>/secrets.json）：不进 profile patch、不进仓库，从不下发到页面、提示词或工具输出；中转站模型只能看到你让它处理的内容本身。',
          style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '9.8px', lineHeight: '15px',
            fontWeight: 500, padding: '0 6px', borderRadius: '999px', whiteSpace: 'nowrap',
            color: 'color-mix(in srgb, #16a34a 72%, var(--dsw-alias-label-primary, #111))',
            background: 'color-mix(in srgb, #16a34a 10%, transparent)',
            boxShadow: 'inset 0 0 0 1px color-mix(in srgb, #16a34a 28%, transparent)' } },
          h('svg', { width: 9.5, height: 9.5, viewBox: '0 0 24 24', 'aria-hidden': true, style: { flex: '0 0 auto' } },
            h('path', { d: 'M8 10.5V8a4 4 0 0 1 8 0v2.5', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' }),
            h('path', { d: 'M5.5 10.5h13V20h-13z', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinejoin: 'round' }),
            h('path', { d: 'M12 14v3', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' })),
          text)
      }
      const Text = function (key, placeholder, w) {
        return h('input', { style: Object.assign({}, input, { width: w || '100%' }), value: val(key), placeholder: placeholder || '',
          onChange: function (e) { setField(key, e.target.value) } })
      }
      const Num = function (key, min, max, w) {
        return h('input', { type: 'number', min: String(min), max: String(max), style: Object.assign({}, input, { width: w || '110px' }),
          value: val(key), onChange: function (e) { setField(key, e.target.value) } })
      }
      /** 单选卡片组（按设计库同名设计）：整卡单选，选中卡描边主色 + 右上角对勾徽标。 */
      const RadioCards = function (key, options, label) {
        const cur = String(val(key))
        const pick = function (v) { setField(key, v) }
        const keys = function (e) {
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0)
          if (!dir) return
          e.preventDefault()
          const i = options.findIndex(function (o) { return o[0] === cur })
          const next = options[(i + dir + options.length) % options.length][0]
          pick(next)
          setMsg('')
        }
        return h('div', { role: 'radiogroup', 'aria-label': label || key, onKeyDown: keys,
          style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '8px' } },
          options.map(function (o) {
            const on = o[0] === cur
            return h('button', { key: 'rc-' + o[0], type: 'button', role: 'radio', 'aria-checked': on, tabIndex: on ? 0 : -1,
              onClick: function () { pick(o[0]) },
              style: { position: 'relative', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer', color: 'inherit',
                display: 'flex', flexDirection: 'column', gap: '3px', padding: '9px 10px 8px', borderRadius: '10px',
                border: '1px solid ' + (on ? brand : line),
                background: on ? 'color-mix(in srgb, ' + brand + ' 9%, transparent)' : 'transparent',
                boxShadow: on ? '0 0 0 1px color-mix(in srgb, ' + brand + ' 55%, transparent) inset' : 'none' } },
              on ? h('span', { 'aria-hidden': true, style: { position: 'absolute', top: '-6px', right: '-6px', width: '17px', height: '17px',
                borderRadius: '50%', background: brand, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '11px', lineHeight: 1 } }, '✓') : null,
              h('span', { style: { fontSize: '11.5px', fontWeight: 600 } }, o[1]),
              h('span', { style: { fontSize: '10px', color: dim, lineHeight: 1.5 } }, o[2]))
          }))
      }
      /** 紧凑分段单选：只有两个短选项时用它（卡片组太占地方）。 */
      const Seg = function (key, options) {
        const cur = String(val(key))
        return h('div', { role: 'radiogroup', 'aria-label': key,
          style: { display: 'inline-flex', gap: '2px', padding: '2px', borderRadius: '8px', border: '1px solid ' + line } },
          options.map(function (o) {
            const on = o[0] === cur
            return h('button', { key: 'sg-' + o[0], type: 'button', role: 'radio', 'aria-checked': on,
              onClick: function () { setField(key, o[0]) },
              style: { fontFamily: 'inherit', fontSize: '11.5px', padding: '3px 10px', borderRadius: '6px', cursor: 'pointer',
                border: '1px solid ' + (on ? brand : 'transparent'), color: 'inherit',
                background: on ? 'color-mix(in srgb, ' + brand + ' 12%, transparent)' : 'transparent' } }, o[1])
          }))
      }
      /** 开关（按设计库「开关切换」）：role=switch，点一下立刻反映在 aria-checked 与文案上。 */
      const Toggle = function (key, onText, offText, opts) {
        const on = (opts && opts.get) ? !!opts.get() : flag(key)
        return h('button', { type: 'button', role: 'switch', 'aria-checked': on,
          onClick: function () { if (opts && opts.set) opts.set(!on); else setField(key, !on) },
          style: { display: 'flex', alignItems: 'center', gap: '8px', background: 'transparent', border: 'none',
            padding: 0, fontFamily: 'inherit', fontSize: '11.5px', color: on ? 'inherit' : soft, cursor: 'pointer' } },
          h('span', { 'aria-hidden': true, style: { width: '30px', height: '17px', borderRadius: '999px', position: 'relative',
            background: on ? brand : 'color-mix(in srgb, currentColor 18%, transparent)', transition: 'background .18s' } },
            h('span', { style: { position: 'absolute', top: '2px', left: '2px', width: '13px', height: '13px', borderRadius: '50%',
              background: '#fff', transform: on ? 'translateX(13px)' : 'none', transition: 'transform .18s cubic-bezier(.34,1.4,.64,1)' } })),
          h('span', null, on ? onText : offText))
      }
      /** 提示块（按设计库「提示块」）：淡底 + 1px 语义边 + 彩色 SVG 图标，不要左侧色条。 */
      const Callout = function (kind, title, text, onClose) {
        const tone = kind === 'warn' ? 'var(--dsw-alias-state-warn-label, #b45309)' : brand
        return h('div', { role: 'status', style: { display: 'flex', gap: '8px', alignItems: 'flex-start', padding: '9px 10px',
          borderRadius: '10px', border: '1px solid color-mix(in srgb, ' + tone + ' 22%, transparent)',
          background: 'color-mix(in srgb, ' + tone + ' 8%, transparent)' } },
          h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', 'aria-hidden': true, style: { flex: '0 0 auto', marginTop: '1px', color: tone } },
            h('circle', { cx: 12, cy: 12, r: 9, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 }),
            h('path', { d: 'M12 8.2v.2M12 11v5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' })),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 220px' } },
            h('span', { style: { fontSize: '11.5px', fontWeight: 600 } }, title),
            h('span', { style: { fontSize: '10.5px', lineHeight: 1.6, color: soft } }, text)),
          onClose ? h('button', { type: 'button', onClick: onClose, 'aria-label': '关闭提示',
            style: { marginLeft: 'auto', background: 'transparent', border: 'none', color: dim, cursor: 'pointer', fontFamily: 'inherit', fontSize: '13px', lineHeight: 1 } }, '×') : null)
      }
      /** 保存状态（按设计库同名设计）：三态互斥，saved 时必须把转圈藏掉。 */
      const SaveState = function () {
        const wrap = { display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: saveState === 'saving' ? brand : (saveState === 'saved' ? success : (formDirty() ? warn : dim)) }
        if (saveState === 'saving') {
          return h('span', { role: 'status', 'aria-live': 'polite', style: wrap },
            h('span', { 'aria-hidden': true, style: { width: '10px', height: '10px', borderRadius: '50%',
              border: '2px solid color-mix(in srgb, ' + brand + ' 25%, transparent)', borderTopColor: brand, animation: 'agiep-spin .8s linear infinite' } }),
            '正在保存…')
        }
        if (saveState === 'saved' && !formDirty()) {
          return h('span', { role: 'status', 'aria-live': 'polite', style: wrap },
            h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', 'aria-hidden': true },
              h('path', { d: 'M5.5 12.5l4.2 4.1 8.8-9.6', fill: 'none', stroke: 'currentColor', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' })),
            '已保存')
        }
        return h('span', { role: 'status', 'aria-live': 'polite', style: wrap },
          h('span', { 'aria-hidden': true, style: { width: '6px', height: '6px', borderRadius: '50%', background: 'currentColor' } }), formDirty() ? '有未保存的改动' : '无改动')
      }
      const TONE_HINT = {
        plain: '全白话，几乎不用缩写；先讲通用做法，再讲这台机器的例外',
        balanced: '术语首次出现用一句白话带过；「普遍做法」与「本项目特殊性」分开写（默认）',
        expert: '允许 CAS / TDZ / ONNX 这类缩写，精确优先；每条判断都标适用范围',
      }
      const LENGTH_HINT = {
        short: '结论 + 最必要的证据，能一句讲清就不写第二句（简练）',
        normal: '结论 + 2 到 4 句依据；该分点时用短列表（适中，默认）',
        detailed: '依据、边界条件、还没验证的点都写出来；可以长，但不许注水（精细）',
      }
      /** 说话风格那一段的现状行：作用模式决定下面两档是不是真的进提示词。 */
      /** 说话风格作用于哪些预设：空列表 = 全部（缺省）；点一下开/关一个。 */
      const toneList = function () { return Array.isArray(form && form.tonePresets) ? form.tonePresets : [] }
      const toneAll = function () { return toneList().length === 0 }
      const toneOn = function (id) { return toneAll() || toneList().indexOf(id) >= 0 }
      const toneToggle = function (id) {
        const all = (presetList || []).map(function (p) { return p.id })
        const cur = toneAll() ? all.slice() : toneList().slice()
        const next = cur.indexOf(id) >= 0 ? cur.filter(function (x) { return x !== id }) : cur.concat([id])
        if (!next.length) { setMsg('至少要留一个预设；想全部生效点「全部」'); return }
        setField('tonePresets', (all.length && next.length === all.length) ? [] : next)
      }
      const toneStatusText = function () {
        if (String(val('toneMode') || 'host') !== 'plugin') return '当前：跟随宿主 —— 插件不插话，宿主 / 预设的口风原样生效；要让下面两档生效，把「作用模式」拨到开启再保存。'
        return '当前：插件接管 —— 术语程度与说话长度都进提示词，作用于 ' + (toneAll() ? '全部预设' : (toneList().length + ' 个预设：' + toneList().map(function (id) { return presetLabel(id) }).join('、'))) + '；保存后插件重载一次生效。'
      }
      const Section = function (key, title, intro, children) {
        const edge = 'color-mix(in srgb, currentColor 13%, transparent)'
        const headBg = 'color-mix(in srgb, currentColor 6%, transparent)'
        const divLine = 'color-mix(in srgb, currentColor 10%, transparent)'
        return h('div', { key: 'sec-' + key, style: { width: '100%', boxSizing: 'border-box', border: '1px solid ' + edge, borderRadius: '14px',
            padding: '0 0 13px', overflow: 'hidden', display: 'flex', flexDirection: 'column',
            background: 'color-mix(in srgb, currentColor 4%, transparent)' } },
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px', padding: '11px 14px 10px',
              background: headBg, borderBottom: '1px solid ' + divLine } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
              h('span', { 'aria-hidden': true, style: { width: '3px', height: '13px', borderRadius: '2px', background: brand, flex: '0 0 auto' } }),
              h('span', { style: { fontSize: '13px', fontWeight: 600 } }, title)),
            intro ? h('span', { style: { fontSize: '10.8px', lineHeight: 1.65, color: dim, paddingLeft: '10px' } }, intro) : null),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px', padding: '12px 14px 0' } }, children))
      }
      const Grid = function (children) {
        return h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px 14px' } }, children)
      }
      /** 显示开关「应该」是什么：表单（= profile）优先，缺失退回本机缓存，再退回默认开。 */
      /** 显示开关「应该」是什么：和 apply 同一套顺序 —— 本机显式选择 > profile > 默认开。 */
      const dispFlag = function (k) {
        const saved = readUiLs() || {}
        if (saved[k] === true || saved[k] === false) return saved[k]
        if (form && form[k] !== undefined && form[k] !== null) return !!form[k]
        return true
      }
      /** 拨开关就立刻落盘：本机缓存先写（apply 靠它），profile patch 异步写（重启后靠它）。 */
      const persistUiFlag = function (k, v) {
        const on = !!v
        writeUiLs(Object.assign({}, readUiLs() || {}, { [k]: on }))
        act('cfgset', { config: { [k]: on } })
          .then(function (j) { if (j && j.ok === false) setMsg('显示开关没写进 profile：' + (j.error || '未知')) })
          .catch(function (e) { setMsg('显示开关没写进 profile：' + String((e && e.message) || e)) })
      }
      /** 当前界面已经挂上的是什么（apply 跑完写在 window 上的）。 */
      const appliedUi = function () { return (typeof window !== 'undefined' && window.__agiepUi) || null }
      const uiNeedsRefresh = function () {
        const live = appliedUi()
        return !!live && live.teamTab !== dispFlag('teamTab')
      }
      const uiStatusText = function () {
        const live = appliedUi()
        const wantF = dispFlag('floatBall'), wantT = dispFlag('teamTab')
        if (!live) return '还没读到插件当前的挂载状态（插件没加载完就是这句）。'
        const parts = []
        if (live.floatBall !== wantF) parts.push('气泡：当前界面还是' + (live.floatBall ? '挂着' : '收着'))
        if (live.teamTab !== wantT) parts.push('栏目：当前界面还是' + (live.teamTab ? '显示' : '收起') + '，刷新页面后才' + (wantT ? '出现' : '消失'))
        return parts.length ? ('已保存。' + parts.join('；')) : '两个开关与当前界面一致。'
      }
      const save = function () {
        setSaving(true); setMsg(''); setSaveState('saving')
        act('cfgset', { config: form })
          .then(function (j) {
            if (j && j.ok === false) { setSaveState('idle'); setMsg('没保存成：' + (j.error || '未知')); return }
            const w = (j && j.written) || {}
            // 存成功就把基线前移：否则「有未保存的改动」永远消不掉，刷新也一直被拦
            if (form) {
              const nextBase = Object.assign({}, base || {})
              const keys = Object.keys(w).length ? Object.keys(w) : Object.keys(form)
              for (const kk of keys) if (form[kk] !== undefined && form[kk] !== null) nextBase[kk] = form[kk]
              setBase(nextBase)
            }
            // 显示开关抄一份到本机（只抄表单里真有的值，别把缺省当 true 写反）
            if (form) {
              const uiNow = {}
              for (const k of ['floatBall', 'teamTab']) if (form[k] !== undefined && form[k] !== null) uiNow[k] = !!form[k]
              if (Object.keys(uiNow).length) writeUiLs(Object.assign({}, readUiLs() || {}, uiNow))
            }
            setTimeout(function () { setSaveState('idle') }, 2000)
            setMsg('已写入 ' + Object.keys(w).length + ' 个字段（' + Object.keys(w).join(', ') + '）· 插件重载后生效'
              + (uiNeedsRefresh() ? ' · 栏目开关已存，刷新页面后才真的收掉/出现' : ''))
          })
          .catch(function (e) { setSaveState('idle'); setMsg(String((e && e.message) || e)) })
          .then(function () { setSaving(false) })
      }
      /** 表单里有没有还没写进 profile 的改动：有的话刷新会把这些改动一起丢掉，得先拦一道。 */
      /** 值归一：输入框给的是字符串，配置给的是数字/布尔，别因为类型不同就判成「改过」。 */
      const normVal = function (v) {
        if (v === undefined || v === null || v === '') return ''
        if (typeof v === 'boolean') return v ? 'true' : 'false'
        // 数组按集合比（tonePresets 这类 id 列表与顺序无关）；对象按键名排序后比
        if (Array.isArray(v)) return '[' + v.map(function (x) { return normVal(x) }).sort().join('\u0001') + ']'
        if (typeof v === 'object') {
          const ks = Object.keys(v).sort()
          return '{' + ks.map(function (k) { return k + ':' + normVal(v[k]) }).join('\u0001') + '}'
        }
        const s = String(v).trim()
        if (s === '') return ''
        const n = Number(s)
        return Number.isFinite(n) ? String(n) : s
      }
      const formDirty = function () {
        if (!form || !base) return false
        for (const k of Object.keys(base)) {
          if (k === 'floatBall' || k === 'teamTab') continue  // 这两个拨一下就即时落盘，不算未保存
          if (form[k] === undefined || form[k] === null) continue
          if (normVal(form[k]) !== normVal(base[k])) return true
        }
        return false
      }
      /** 刷新页面：先把表单里的两个显示开关抄进本机（刷新后 apply 读的就是它），并记住当前这一页。 */
      const refreshPage = function () {
        try {
          const uiNow = {}
          if (form) for (const k of ['floatBall', 'teamTab']) if (form[k] !== undefined && form[k] !== null) uiNow[k] = !!form[k]
          if (Object.keys(uiNow).length) writeUiLs(Object.assign({}, readUiLs() || {}, uiNow))
        } catch (e) { /* 抄不上就按已经存好的本机缓存 */ }
        if (formDirty()) { setMsg('有未保存的改动：先点「保存配置」再刷新，否则刷新会把这些改动丢掉（两个显示开关已经即时存下了，不受影响）'); return }
        writeSetTab(tab)
        try { window.location.reload() } catch (e) { setMsg('这台宿主不让页面自刷，请手动刷新窗口') }
      }

      return h('div', { ref: setRootRef, style: { width: '100%', boxSizing: 'border-box', padding: '2px 2px 4px', display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '12px', fontSize: '12px' } },
        // ── 吸顶锁定的页头 + 页签栏：往下滚时始终留在顶部，底色与宿主面板一致（--dsw-alias-bg-layer-2）不透字 ──
        h('div', { ref: headerWrapRef, className: 'agiep-set-lockhead',
          style: { position: 'sticky', top: '0', zIndex: 20, width: '100%', boxSizing: 'border-box',
            display: 'flex', flexDirection: 'column', gap: '9px', padding: '2px 0 8px',
            background: 'var(--dsw-alias-bg-layer-2, #fff)' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
          h('div', { style: { width: '40px', height: '40px', borderRadius: '11px', display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: '1px solid ' + line, flex: '0 0 auto' } }, h(WhaleIcon, { size: 30 })),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
              h('span', { style: { fontSize: '14px', fontWeight: 600 } }, '智能体Pro'),
              h('span', { style: { position: 'relative', display: 'inline-flex' } },
                h('button', { type: 'button', 'aria-label': '这一页管什么', 'aria-expanded': showHelp ? 'true' : 'false',
                  onMouseEnter: function () { setShowHelp(true) },
                  onMouseLeave: function () { setShowHelp(false) },
                  onFocus: function () { setShowHelp(true) },
                  onClick: function () { setShowHelp(!showHelp) },
                  style: { width: '15px', height: '15px', lineHeight: '13px', borderRadius: '50%', padding: 0, cursor: 'help',
                    fontSize: '10px', fontFamily: 'inherit', color: showHelp ? brand : dim,
                    border: '1px solid ' + (showHelp ? brand : line), background: 'transparent' } }, 'i'),
                showHelp ? h('div', { style: { position: 'absolute', top: '20px', left: '-8px', zIndex: 30, width: '300px',
                    padding: '8px 10px', fontSize: '10.5px', lineHeight: 1.65, color: soft, fontWeight: 400,
                    background: 'var(--dsw-alias-bg-layer-2, #fff)', border: '1px solid ' + line, borderRadius: '9px',
                    boxShadow: '0 10px 26px rgba(0,0,0,.16)' } },
                  '这一页三组：「基础与记忆」把基础设置（悬浮气泡 / 顶部栏目显示）、检索与记忆、向量库、向量模型、下载与网络合成一块——每块可单独折叠，左侧「快速索引」竖排一键跳转、展开/收起全部，往下滚时页头与页签栏锁定不动；另外两组是「说话风格」「工具加载」。记忆功能总开关首次安装默认关闭，开启并保存重载后才注册 experience_* 工具、注入记忆规则。团队默认值在气泡的团队面板里改；改完点「保存配置」，插件重载后生效，显示开关即时生效。') : null)),
            h('div', { style: { fontSize: '10.5px', color: dim } },
              (info ? ('dsh-agent-pro v' + (info.version || '?') + ' · ' + (info.rev || '')) : '读取中…'))),
          h('div', { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            SaveState(),
            // 页头这颗「刷新页面」：栏目开关在插件挂载时注册，改完必须刷一次；放在页头就不必滚到「显示」区最底下找
            h('button', { type: 'button', 'aria-label': '刷新页面', onClick: refreshPage,
              title: uiNeedsRefresh()
                ? '顶部「团队」栏目的开关已经存进本机与 profile：栏目是插件挂载时注册的，刷新一次页面才真的收掉/出现；刷新后会回到当前这一页'
                : '重载一次这个页面；刷新后会回到当前这一页',
              style: Object.assign({}, input, { padding: '5px 12px', cursor: 'pointer', fontWeight: 500,
                color: uiNeedsRefresh() ? warn : soft,
                border: '1px solid ' + (uiNeedsRefresh() ? warn : line),
                background: uiNeedsRefresh() ? 'color-mix(in srgb, ' + warn + ' 12%, transparent)' : 'transparent' }) },
              uiNeedsRefresh()
                ? h('span', null,
                  h('span', { 'aria-hidden': true, style: { display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: warn, marginRight: '5px' } }),
                  '刷新页面 · 生效栏目')
                : '刷新页面'),
            h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 12px', cursor: 'pointer',
                background: brand, color: '#fff', border: '1px solid ' + brand, fontWeight: 500, opacity: saving ? .6 : 1 }),
              disabled: saving, onClick: save }, saving ? '保存中…' : '保存配置'))),
        form ? h('div', { role: 'tablist', 'aria-label': '配置分类', className: 'agiep-set-tabs',
          style: { position: 'relative', width: '100%', boxSizing: 'border-box', display: 'flex', gap: '2px', padding: '2px',
            border: '1px solid ' + line, borderRadius: '10px', overflowX: 'auto', scrollbarWidth: 'none' } },
          // 滑块白框：和团队面板同一套做法——按同一份顺序表取目标按钮、量 offsetLeft/offsetWidth，0.3s 滑过去
          tabInk.width
            ? h('span', { className: 'agiep-set-ink', 'aria-hidden': true, style: { position: 'absolute', top: '2px', height: 'calc(100% - 4px)',
                left: tabInk.left + 'px', width: tabInk.width + 'px', borderRadius: '8px',
                background: 'color-mix(in srgb, ' + brand + ' 14%, var(--dsw-alias-bg-layer-2, #fff))',
                boxShadow: 'inset 0 0 0 1px ' + brand,
                transition: 'left .3s cubic-bezier(.2,.8,.25,1), width .3s cubic-bezier(.2,.8,.25,1)' } })
            : null,
          SET_TAB_DEFS.map(function (t, i) {
            const on = tab === t[0]
            return h('button', { key: 'tab-' + t[0], type: 'button', role: 'tab', 'aria-selected': on,
              ref: function (el) { setTabRefs.current[i] = el },
              onClick: function () { setTab(t[0]) },
              style: { position: 'relative', zIndex: 1, flex: '1 0 auto', padding: '5px 10px', fontSize: '11.5px', fontFamily: 'inherit', cursor: 'pointer',
                borderRadius: '8px', border: '1px solid transparent', background: 'transparent',
                color: on ? brand : 'inherit', fontWeight: on ? 600 : 400, whiteSpace: 'nowrap',
                transition: 'color .2s ease' } }, t[1])
          })) : null),
        msg ? h('div', { style: { fontSize: '11px', color: soft, padding: '0 2px' } }, msg) : null,
        form ? tab === 'tone' ? Section('tone', 'AI 说话风格',
          '决定我平时说话多专业、堆不堆术语、写多长。默认跟随宿主（插件不插话）；要把本页的档位交给插件，把「作用模式」拨到开启。',
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
            Field('toneMode', '作用模式', Toggle('toneMode', '插件接管', '跟随宿主', {
              get: function () { return String(val('toneMode') || 'host') === 'plugin' },
              set: function (v) { setField('toneMode', v ? 'plugin' : 'host') },
            }), '!关闭 = 跟随宿主：插件一个字的提示词都不往里插，宿主 / 预设的口风原样生效；开启 = 插件接管，下面两档才真的进提示词'),
            Field('jargonLevel', '术语程度',
              Seg('jargonLevel', [['plain', '通俗'], ['balanced', '适中'], ['expert', '专业']]),
              TONE_HINT[String(val('jargonLevel') || 'balanced')] || TONE_HINT.balanced),
            Field('toneLength', '说话长度',
              Seg('toneLength', [['short', '简练'], ['normal', '适中'], ['detailed', '精细']]),
              LENGTH_HINT[String(val('toneLength') || 'normal')] || LENGTH_HINT.normal),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '5px' } },
              h('span', { style: { fontSize: '12px', fontWeight: 500 } }, '作用于哪些预设模式'),
              h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
                !presetList ? h('span', { style: { fontSize: '10.5px', color: dim } }, '读预设名单…') : null,
                presetList && !presetList.length ? h('span', { style: { fontSize: '10.5px', color: dim } }, '宿主没报名单（那就按全部生效）') : null,
                presetList && presetList.length ? h('button', { type: 'button', role: 'switch', 'aria-checked': toneAll() ? 'true' : 'false',
                  onClick: function () { setField('tonePresets', []) },
                  style: Object.assign({}, input, { padding: '2px 10px', fontSize: '11px', cursor: 'pointer',
                    background: toneAll() ? 'color-mix(in srgb, ' + brand + ' 14%, transparent)' : 'transparent',
                    border: '1px solid ' + (toneAll() ? brand : line), color: toneAll() ? brand : soft }) }, '全部') : null,
                (presetList || []).map(function (pr) {
                  const on = toneOn(pr.id)
                  return h('button', { key: 'tp-' + pr.id, type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false', title: pr.id,
                    onClick: function () { toneToggle(pr.id) },
                    style: Object.assign({}, input, { padding: '2px 10px', fontSize: '11px', cursor: 'pointer',
                      background: on ? 'color-mix(in srgb, ' + brand + ' 14%, transparent)' : 'transparent',
                      border: '1px solid ' + (on ? brand : line), color: on ? brand : soft }) }, presetLabel(pr.id, pr.name))
                })),
              h('span', { style: { fontSize: '10.5px', lineHeight: 1.6, color: dim } }, '点一下就开 / 关；名单来自宿主注册表，空 = 全部。只对「插件接管」生效'),
              toneProbe && toneProbe.ok
                ? h('span', { style: { fontSize: '10.5px', lineHeight: 1.6, color: (String(toneProbe.mode || 'host') === 'plugin' && !toneProbe.scopeSeen) ? warn : dim } },
                  String(toneProbe.mode || 'host') !== 'plugin'
                    ? '现在跟随宿主：插件不注册提示词段，也就没有「按预设判定」这回事；要按预设收窄，先把「作用模式」拨到开启并保存。'
                    : (toneProbe.scopeSeen
                      ? '按预设判定：已在生效（宿主把会话预设交给了提示词段）'
                      : '按预设判定：还没启用到——宿主这一版没把会话预设交给提示词段，所以现在等于全部生效；名单已存进 profile，宿主补上就直接生效。'))
                : null),
            h('div', { role: 'status', 'aria-live': 'polite', style: { fontSize: '10.5px', lineHeight: 1.65, color: dim } },
              toneStatusText()))) : null : null,
        form ? tab === 'tools' ? Section('tools', '工具加载',
          '核心工具常驻，其余按需用 tool_search 检索；门控由独立扩展提供。',
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            tgErr ? Callout('warn', '提示', tgErr) : null,
            (tg && tg.note && !tg.extensionMissing) ? h('div', { style: { fontSize: '11px', color: warn } }, tg.note) : null,
            (function () {
              if (!tg) return h('div', { style: { fontSize: '11px', color: dim } }, '读取中…')
              if (tg.extensionMissing) {
                return h('div', { 'data-tg-install-card': '1', style: { display: 'flex', flexDirection: 'column', gap: '9px' } },
                  h('div', { style: { fontSize: '11.5px', color: soft } }, '「工具按需加载」是可选扩展，安装后这一页直接管理它的配置。'),
                  h('input', { 'aria-label': '扩展安装源', value: tgSpec, placeholder: 'GitHub Release .tgz 地址、npm 包名或本地路径', style: Object.assign({}, input, { width: '100%' }), onChange: function (e) { setTgSpec(e.target.value) } }),
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                    h('button', { type: 'button', disabled: tgInstalling, onClick: installToolgate, style: Object.assign({}, input, { padding: '5px 13px', cursor: tgInstalling ? 'wait' : 'pointer', background: brand, color: '#fff', border: '1px solid ' + brand, fontWeight: 500 }) }, tgInstalling ? '安装中…' : '下载 / 安装扩展'),
                    h('button', { type: 'button', onClick: function () { setTgInstallMsg(''); loadGate() }, style: Object.assign({}, input, { padding: '5px 11px', cursor: 'pointer' }) }, '重新检测')),
                  tgInstallMsg ? h('div', { role: 'status', 'aria-live': 'polite', style: { fontSize: '11px', lineHeight: 1.6, color: soft } }, tgInstallMsg) : null,
                  h('div', { style: { fontSize: '10.5px', lineHeight: 1.6, color: dim } }, '默认从 GitHub Release 预打包安装（也可改填 npm 包名或本地路径）；安装后如提示 restart-required，重启桌面端生效。'))
              }
              return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
                  Toggle('toolGateEnabled', '已启用', '已关闭', { get: function () { return !!tg.enabled }, set: function (v) { updateGate({ enabled: !!v }) } }),
                  h('span', { style: { fontSize: '11px', color: tg.deferred ? warn : dim } }, tg.deferred ? '让位中' : ('已连接扩展 v' + (tg.extensionVersion || '?'))),
                  h('button', { type: 'button', onClick: loadGate, style: Object.assign({}, input, { marginLeft: 'auto', padding: '3px 10px', cursor: 'pointer', fontSize: '11px' }) }, '刷新')),
                tg.deferred ? h('div', { style: { fontSize: '11px', lineHeight: 1.6, color: warn } }, '当前让位给另一份按需加载（tool_search 已被占用），重启桌面端后接管，所以暂未收起工具。') : null,
                h('div', { style: { fontSize: '11.5px', color: soft } }, '下发 ' + (tg.visible || 0) + ' 个 · 收起 ' + (tg.hidden || 0) + ' 个 · ' + ((tg.groups || []).length) + ' 组（加载 ' + ((tg.groups || []).filter(function (g) { return g.resident || g.activated }).length) + '）'),
                h('div', { style: { display: 'flex', flexDirection: 'column' } },
                  (tg.groups || []).length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(96px, 1fr) 40px minmax(96px, 130px) 82px', gap: '8px', padding: '4px 2px', borderBottom: '1px solid ' + line, fontSize: '10px', color: dim } }, h('span', null, '分组'), h('span', { style: { textAlign: 'right' } }, '工具'), h('span', null, '来源'), h('span', { style: { textAlign: 'right' } }, '状态')) : null,
                  (tg.groups || []).map(function (g) {
                    return h('div', { key: 'tg-g-' + g.id, title: (g.sample || []).join(' '), style: { display: 'grid', gridTemplateColumns: 'minmax(96px, 1fr) 40px minmax(96px, 130px) 82px', alignItems: 'center', gap: '8px', padding: '5px 2px', borderTop: '1px solid color-mix(in srgb, currentColor 8%, transparent)' } },
                      h('span', { style: { fontSize: '11.5px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, g.label),
                      h('span', { style: { fontSize: '10px', color: dim, textAlign: 'right' } }, g.size),
                      h('span', { style: { fontSize: '10px', color: dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, (g.source && g.source.pkg) || '内置'),
                      h('span', { style: { marginLeft: 'auto' } }, g.resident ? h('span', { style: { fontSize: '10.5px', color: dim } }, '常驻') : h('button', { type: 'button', onClick: function () { toggleGateGroup(g.id, !g.activated) }, style: Object.assign({}, input, { padding: '2px 8px', cursor: 'pointer', fontSize: '10px', minWidth: '54px', borderRadius: '999px', textAlign: 'center', color: g.activated ? brand : soft, borderColor: g.activated ? brand : line }) }, g.activated ? '已加载' : '加载'))
                      )
                  }),
                h('div', { title: '核心保护名单：' + (tg.protect || []).join(' '), style: { fontSize: '10.5px', color: dim, cursor: 'help' } }, '核心保护 ' + ((tg.protect || []).length) + ' 个' + (tg.path ? ' · ' + tg.path : '')),
            ))})())) : null : null,
        form ? tab === 'general' ? h('div', { style: { width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'row', alignItems: 'flex-start', gap: '14px' } },
          SubIndex(),
          h('div', { style: { flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px' } },
          SubBlock('basic', '基础设置', '悬浮气泡' + (dispFlag('floatBall') ? '显示' : '隐藏') + ' · 顶部团队栏目' + (dispFlag('teamTab') ? '显示' : '隐藏'),
            h('div', { style: { fontSize: '10.5px', lineHeight: 1.65, color: dim } }, '显示与入口：这两个开关拨一下就生效；「栏目」是挂载时注册的，刷新一次页面后彻底生效。'),
             h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                          Field('floatBall', '悬浮气泡', Toggle('floatBall', '显示', '隐藏', {
                            get: function () { return dispFlag('floatBall') },
                            set: function (v) {
                              setField('floatBall', !!v)
                              persistUiFlag('floatBall', !!v)
                              try { window.__agiepUiSetFloat(!!v); if (window.__agiepUi) window.__agiepUi.floatBall = !!v } catch (e) { /* 没挂上就算了 */ }
                            },
                          }), '右上角那颗气泡：点开就是团队面板，可拖动；拨一下就即时收掉/挂上，并直接写进 profile'),
                          Field('teamTab', '顶部「团队」栏目', Toggle('teamTab', '显示', '隐藏', {
                            get: function () { return dispFlag('teamTab') },
                            set: function (v) { setField('teamTab', !!v); persistUiFlag('teamTab', !!v) },
                          }), '对话顶部的团队 tab；拨一下就存进本机与 profile，但「栏目」是插件挂载时注册的，要刷新一次页面才真的收掉/出现（页面顶部也有「刷新页面」）'),
                          h('div', { role: 'status', 'aria-live': 'polite', style: { fontSize: '10.5px', lineHeight: 1.65, color: uiNeedsRefresh() ? '#b45309' : dim } },
                            uiStatusText()),
                          h('button', { type: 'button', onClick: refreshPage,
                            style: Object.assign({}, input, { cursor: 'pointer', alignSelf: 'flex-start' }) }, '刷新页面'))
          ),
          SubBlock('memory', '检索与记忆', '总开关 ' + (flag('memoryEnabled') ? '已开启' : '已关闭') + ' · 检索' + (flag('memoryRecall') ? '开启' : '关闭') + ' · 每次 ' + (val('topK') || 3) + ' 条' + (rerankOn ? ' · 重排开' : ''),
            h('div', { key: 'mem-master', style: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px 12px', borderRadius: '10px',
              border: '1px solid ' + (flag('memoryEnabled') ? brand : line),
              background: flag('memoryEnabled') ? 'color-mix(in srgb, ' + brand + ' 6%, transparent)' : 'transparent' } },
              Field('memoryEnabled', '记忆功能（总开关）', Toggle('memoryEnabled', '已开启', '已关闭'),
                '!开启后注册 experience_search / experience_recall / experience_learn / experience_manage 并注入【记忆归属】提示词；关闭（首次安装默认）则不注册、不注入，不会跟其他记忆插件抢规则或撞工具。保存配置并插件重载后生效，旧记忆文件保留不删'),
              flag('memoryEnabled') ? null : Callout('info', '记忆功能当前关闭', '保存并重载后：本插件不提供 experience_* 工具、不写【记忆归属】提示词。已经在用别的记忆插件的话，保持关闭就行；以后想用再打开。气泡里的记忆面板仍可查看/清理以前存的条目。')),
             h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
                          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                            Grid([
                            Field('topK', '检索条数', Num('topK', 1, 8, '90px'), '默认返回几条（1–8）；条数越大越占上下文'),
                            Field('scoreFloor', '相似度下限', Num('scoreFloor', 0, 1, '90px'), '0.15 起步；噪声多调高，查不到调低'),
                            Field('fusion', '融合方式', Seg('fusion', [['weighted', '加权'], ['rrf', 'RRF 名次融合']]), '加权 = 语义×权重 + BM25；RRF 只按名次融合两路，免调权重（需要向量，无向量时等同纯 BM25）'),
                            Field('hybridWeight', '语义权重', Num('hybridWeight', 0, 1, '90px'), '仅 weighted 用：0.65 = 语义 65% + BM25 35%（没有向量时就是纯 BM25）'),
                            Field('mmrLambda', '去冗余 MMR', Num('mmrLambda', 0, 1, '90px'), '越小越防「五条一个意思」；1 = 关'),
                            Field('recallMaxChars', '回忆字数上限', Num('recallMaxChars', 0, 20000, '110px'), 'experience_recall 打包块的字符上限；0 = 不限'),
                            Field('rerank', '重排', Seg('rerank', [['off', 'off 不外调'], ['endpoint', 'endpoint 调接口']]), 'endpoint 会多一次外部请求（约 0.3 秒），需要凭据文件里的 API key'),
                            ]),
                            rerankOn ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                              Grid([
                                Field('rerankModel', '重排模型', Text('rerankModel', 'BAAI/bge-reranker-v2-m3'), '例如 bge-reranker-v2-m3'),
                                Field('rerankEndpoint', '重排端点', Text('rerankEndpoint', 'https://api.siliconflow.cn/v1/rerank'), 'Cohere / SiliconFlow 兼容的 /rerank'),
                                Field('rerankTrigger', SET_FIELD_META.rerankTrigger[0], Seg('rerankTrigger', [['conditional', '拿不准时才排'], ['always', '每次都排'], ['off', '不排']]), '!默认「拿不准时才排」：命中少、分数低、或问题要跨条对比才值得多花一次远程'),
                              ]),
                              Grid([
                                Field('rerankCosTop1', SET_FIELD_META.rerankCosTop1[0], Num('rerankCosTop1', 0, 1, '90px'), '!' + SET_FIELD_META.rerankCosTop1[1]),
                                Field('rerankMinHits', SET_FIELD_META.rerankMinHits[0], Num('rerankMinHits', 0, 64, '90px'), '!' + SET_FIELD_META.rerankMinHits[1]),
                                Field('rerankPool', SET_FIELD_META.rerankPool[0], Num('rerankPool', 1, 64, '110px'), '!' + SET_FIELD_META.rerankPool[1]),
                              ])) : null),
                          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px', paddingTop: '11px', borderTop: '1px dashed color-mix(in srgb, currentColor 12%, transparent)' } },
                            h('div', { style: { fontSize: '11px', fontWeight: 500, color: soft } }, '省重复查询'),
                            Grid([
                              Field('recallCache', SET_FIELD_META.recallCache[0], Toggle('recallCache', '已开启', '已关闭'), '!' + SET_FIELD_META.recallCache[1]),
                              Field('recallCacheTtlSec', SET_FIELD_META.recallCacheTtlSec[0], Num('recallCacheTtlSec', 30, 86400, '110px'), '!' + SET_FIELD_META.recallCacheTtlSec[1]),
                            ])),
                          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px', paddingTop: '11px', borderTop: '1px dashed color-mix(in srgb, currentColor 12%, transparent)' } },
                        Field('memoryRecall', '记忆检索', Toggle('memoryRecall', '已开启', '已关闭'),
                          '!「记忆功能」总开关打开时生效：关掉后 experience_search / experience_recall 不查库、不花 embedding 钱，但写入与整理仍可用'),
                            Grid([
                          Field('dedupeThreshold', '写入去重', Num('dedupeThreshold', 0, 1, '90px'), '0.9 = 与已有条目像到 90% 就不重复写；0 = 关'),
                          Field('decayHalfLifeDays', '半衰期（天）', Num('decayHalfLifeDays', 0, 3650, '110px'), '30 = 30 天前的条目打分打五折；仅 local 模式有写入时间'),
                          Field('maxEntries', '条目上限', Num('maxEntries', 0, 1000000, '110px'), 'local 模式超了删最旧；0 = 不限'),
                          Field('recallLog', '检索日志', Toggle('recallLog', '已开启', '已关闭'), '把查询 / 命中数 / 耗时写进 <数据目录>/recall.jsonl'),
                            ])))
          ),
          SubBlock('vector-store', '向量库', (cloud ? '云端 Zilliz / Milvus' : '本机 JSON') + ' · 集合 ' + (val('collection') || 'agi_experience'),
             h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                          h('div', { style: { fontSize: '11px', fontWeight: 500, color: soft } }, '向量库'),
                          RadioCards('vectorMode', [
                            ['local', 'local（本机 JSON）', '存在本机文件里；配了 embedding 也能做语义检索'],
                            ['cloud', 'cloud（Zilliz / Milvus）', '向量在云端集合里；地址与 Token 就在下面填'],
                          ]),
                          // ── 云端：地址 / Token / 集合，加一次真连通性测试 ──
                          cloud ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px', paddingTop: '2px' } },
                            Grid([
                              Field('cloudUri', '云端地址', h('input', { style: Object.assign({}, input, { width: '100%' }), value: cloudUri,
                                placeholder: 'https://in03-xxxx.serverless.ali-cn-hangzhou.cloud.zilliz.com.cn',
                                onChange: function (e) { setCloudUri(e.target.value) } }), 'Zilliz / Milvus 的 REST 地址（带 https://）'),
                              Field('cloudToken', 'Token', h('input', { type: 'password', style: Object.assign({}, input, { width: '100%' }), value: cloudToken,
                                placeholder: '粘贴 token；留空 = 保持原值', autoComplete: 'off',
                                onChange: function (e) { setCloudToken(e.target.value) } }), '!点下面「保存凭据」才落盘；不进 profile patch、不进仓库', KeyBadge()),
                            ]),
                            h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
                              h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                setProbe({ busy: true, text: '正在写入…' })
                                act('cloudset', { uri: cloudUri, token: cloudToken }).then(function (j) {
                                  if (j && j.ok === false) { setProbe({ text: '没写成：' + (j.error || '未知') }); return }
                                  setCloudToken('')
                                  setProbe({ ok: true, text: '凭据已写入 ' + (j.path || '') })
                                }).catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                              } }, '保存凭据'),
                              h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                setProbe({ busy: true, text: '正在连云端…' })
                                act('cloudtest', {}).then(function (j) {
                                  if (j && j.ok) setProbe({ ok: true, text: '连上了（' + j.ms + 'ms）· 集合：' + ((j.collections || []).join('、') || '（空）') })
                                  else setProbe({ text: '连不上：' + (j && (j.error || j.note) || '未知') })
                                }).catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                              } }, '测试连接'),
                              probe ? h('span', { style: { fontSize: '10.5px', color: probe.ok ? success : (probe.busy ? brand : '#b45309') } }, probe.text) : null),
                            Grid([
                              Field('collection', '集合名', Text('collection', 'agi_experience'), '!云端要先有同名集合；换模型等于换维度，得重建'),
                              Field('dataDir', '数据目录', Text('dataDir', '留空 = $DSH_HOME/agi-explore'), '存 scopes / harness / 日志（支持 ~ 开头）；local 模式还存 experience.json'),
                              Field('secretsPath', '凭据文件（本机）', Text('secretsPath', '留空 = $DSH_HOME/agi-explore/secrets.json'), '!云端地址 / Token 与 embedding API Key 都存在这个文件里：不进 profile patch、不进仓库；换位置就改这里'),
                            ])) : Grid([
                            Field('dataDir', '数据目录', Text('dataDir', '留空 = $DSH_HOME/agi-explore'), 'local 模式把经验存这个目录下的 experience.json'),
                            Field('collection', '集合名（切 cloud 才用）', Text('collection', 'agi_experience'), 'local 模式不碰它'),
                          ]),
            )
          ),
          SubBlock('vector-model', '向量模型', (embProvider === 'none' ? '不用向量（关键词检索）' : embProvider === 'builtin' ? '自带进程内模型' : embProvider === 'local' ? '本机服务' : '云端 API') + (embProvider === 'local' && val('localEmbeddingModel') ? ' · ' + val('localEmbeddingModel') : embProvider === 'api' && val('embeddingModel') ? ' · ' + val('embeddingModel') : ''),
            h('div', { style: { fontSize: '10.5px', lineHeight: 1.6, color: dim } }, '把文字变成向量用哪个模型；内置模型下载、本机 Ollama 模型下载都在这一块里。'),
             h('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px' } },
                          Field('embeddingSwitch', '向量嵌入', Toggle('embeddingProvider', '已开启', '已关闭', {
                            get: function () { return embProvider !== 'none' },
                            set: function (v) { setField('embeddingProvider', v ? (embProvider === 'none' ? 'api' : embProvider) : 'none') },
                          }), '总开关：关 = 只用关键词检索；开 = 用下面的向量来源'),
                            // 向量模型：与上面「向量库」**互不影响**——存哪、用哪个模型的向量，是两件事。
                            // 维度不匹配（例如云端集合 1024 维 + 自带 512 维）只提示、不隐藏选项，后端也会硬拦。
                            Field('embeddingProvider', '向量模型',
                              Seg('embeddingProvider', [['none', '不用（关键词）'], ['builtin', '自带（进程内）'], ['api', '云端 API'], ['local', '本机服务']]),
                              embProvider === 'none'
                                ? '零依赖，靠关键词打分；配了向量才能做语义检索'
                                : (embProvider === 'builtin'
                                  ? '插件自己跑模型（ONNX + bge-small-zh 512 维），装一次权重就断网可用，不用装 Ollama / 任何服务'
                                  : (embProvider === 'local'
                                    ? '本机跑 embedding 服务（Ollama / LM Studio / llama.cpp），不花钱、断网也能用'
                                    : '云端 OpenAI 兼容的 /embeddings；需要凭据里的 API key'))),
                            // 维度体检：不写死"1024"，现问集合要多宽，再对照当前模型
                            h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
                              h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                setDims({ busy: true })
                                act('dims', {}).then(function (j) { setDims(j || {}) }).catch(function (e) { setDims({ error: String((e && e.message) || e) }) })
                              } }, '检测维度'),
                              dims && dims.busy ? h('span', { style: { fontSize: '10.5px', color: brand } }, '正在问…') : null,
                              (function () {
                                if (!dims || dims.busy || dims.error) return dims && dims.error ? h('span', { style: { fontSize: '10.5px', color: '#b45309' } }, dims.error) : null
                                const col = dims.collection || {}
                                const mod = dims.model || {}
                                const head = col.known
                                  ? ('集合「' + (col.name || '') + '」要 ' + col.dim + ' 维' + (col.metric ? '（' + col.metric + '）' : ''))
                                  : ('集合维度取不到：' + (col.why || '未知'))
                                const tail = mod.ok ? (' · 当前模型「' + (mod.provider || '') + '」出 ' + mod.dim + ' 维') : (' · 当前模型取不到向量：' + (mod.error || '未知'))
                                const ok = dims.match === true
                                const hint = ok ? ' · ✅ 一致' : (dims.match === false ? (' · ⚠ 不一致：要 ' + col.dim + ' 维的模型') : '')
                                const cands = (!ok && col.known && Array.isArray(dims.catalog))
                                  ? dims.catalog.filter(function (m) { return m.dim === col.dim }).map(function (m) { return m.name })
                                  : []
                                return h('span', { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '10.5px', lineHeight: 1.55,
                                    color: ok ? success : (dims.match === false ? '#b45309' : soft) } },
                                  h('span', null, head + tail + hint),
                                  cands.length ? h('span', { style: { color: dim } }, '这个维度可选的模型：' + cands.join('、')) : null)
                              })()),
                            // 维度是否匹配不靠写死的常量：交给下面「检测维度」（现问集合 describe）来判断，
                            // 这里只在"已经测出来不一致"时给一行提示 + 一键纠正
                            (dims && dims.match === false && dims.collection && dims.model)
                              ? h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '10.5px', color: '#b45309' } },
                                  '集合要 ' + dims.collection.dim + ' 维，当前模型出 ' + dims.model.dim + ' 维，写不进去。',
                                  h('button', { type: 'button', style: { background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                                      color: brand, fontFamily: 'inherit', fontSize: '10.5px', textDecoration: 'underline' },
                                    onClick: function () { setField('embeddingProvider', 'api') } }, '改成云端 API'))
                              : null,
                            embProvider === 'builtin' ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px' } },
                              h('div', { style: { fontSize: '10.5px', color: soft, lineHeight: 1.6 } },
                                '插件自带的本地模型：bge-small-zh-v1.5（512 维，量化 ONNX ≈ 23 MB）。首次点下方「下载内置模型」会一并下载权重与 onnxruntime-node 运行库（HF 官方站与镜像自动切换；自建源可用环境变量 HF_ENDPOINT 指定），装一次就断网可用，不需要 Ollama。'),
                              h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px 14px' } },
                                Field('builtinDir', SET_FIELD_META.builtinDir[0], Text('builtinDir', '留空 = $DSH_HOME/embed'), '!' + SET_FIELD_META.builtinDir[1])),
                              (function () {
                                const st = builtin
                                const line = st
                                  ? (st.installed
                                    ? ('模型权重已下载：' + st.dir + '/' + st.modelId + '（' + Object.keys(st.sizes || {}).length + ' 个文件）' + (st.ort ? '，运行库就绪' : '，但 onnxruntime-node 运行库未就绪：点下方「下载内置模型」自动安装'))
                                    : ('还没装齐：缺 ' + ((st.missing || []).map(function (x) { return x === 'model_quantized.onnx' ? '模型权重' : x }).join('、') || 'onnxruntime-node 运行库') + '（点右边「下载内置模型」会自动装齐）'))
                                  : '点「检查」看装没装'
                                return h('div', { style: { fontSize: '10.5px', color: st && st.installed ? success : dim } }, line)
                              })(),
                              h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
                                h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                  setProbe({ busy: true, text: '正在检查…' })
                                  act('builtin', {}).then(function (j) { setBuiltin(j); setProbe({ ok: !!(j && j.installed), text: j && j.installed ? '自带模型已就绪' : '还没装齐，点右边下载' }) })
                                    .catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                                } }, '检查'),
                                h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                  setProbe({ busy: true, text: '开始下载（≈23 MB，HF 镜像，约 2–3 分钟）…' })
                                  act('builtinpull', {}).then(function (j) {
                                    if (j && j.ok === false) { setProbe({ text: '没开始：' + (j.error || '未知') }); return }
                                    const tick = setInterval(function () {
                                      act('builtinstatus', {}).then(function (s) {
                                        if (!s) return
                                        setBuiltin(s)
                                        if (s.state === 'downloading') setProbe({ busy: true, text: '下载 ' + (s.file || '') + ' ' + (s.total ? Math.round(s.got / s.total * 100) + '%' : (Math.round(s.got / 1024) + ' KB')) })
                                        else if (s.state === 'done') { clearInterval(tick); setProbe({ ok: true, text: '下载完成，模型已就绪' }) }
                                        else if (s.state === 'failed') { clearInterval(tick); setProbe({ text: '下载失败：' + (s.error || '') }) }
                                      }).catch(function () {})
                                    }, 1500)
                                    pollTimers.current.push(tick)
                                  }).catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                                } }, '下载内置模型'),
                                h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                  setProbe({ busy: true, text: '正在算一条向量…' })
                                  act('embedtest', {}).then(function (j) {
                                    if (j && j.ok) setProbe({ ok: true, text: '通了：' + provLabel(j.provider) + ' · 维度 ' + j.dim + ' · ' + j.ms + 'ms' })
                                    else setProbe({ text: '失败：' + ((j && j.error) || '未知') })
                                  }).catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                                } }, '试算一条'),
                                probe ? h('span', { style: { fontSize: '10.5px', color: probe.ok ? success : (probe.busy ? brand : '#b45309') } }, probe.text) : null)) : null,
                            embProvider === 'local' ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px' } },
                              Grid([
                                Field('localEmbeddingEndpoint', '本机端点', Text('localEmbeddingEndpoint', 'http://127.0.0.1:11434/api/embed'), 'Ollama 用 /api/embed；LM Studio 用 /v1/embeddings'),
                                Field('localEmbeddingModel', '本机模型名', Text('localEmbeddingModel', 'bge-m3'), 'ollama pull bge-m3 之后就是这个名字'),
                              ]),
                              h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
                                h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                  setProbe({ busy: true, text: '正在找本机服务…' })
                                  act('localprobe', {}).then(function (j) {
                                    const hit = ((j && j.services) || []).filter(function (s) { return s.ok })[0]
                                    if (hit) setProbe({ ok: true, text: '找到 ' + hit.name + '（模型：' + ((hit.models || []).join('、') || '（空）') + '）' })
                                    else setProbe({ text: '没找到本机 embedding 服务（试了 Ollama 11434 / LM Studio 1234 / llama.cpp 8080）。装了 Ollama 后：ollama pull bge-m3' })
                                  }).catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                                } }, '检测本机服务'),
                                h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                  setProbe({ busy: true, text: '正在算一条向量…' })
                                  act('embedtest', {}).then(function (j) {
                                    if (j && j.ok) setProbe({ ok: true, text: '通了：维度 ' + j.dim + ' · ' + j.ms + 'ms' })
                                    else setProbe({ text: '失败：' + ((j && j.error) || '未知') })
                                  }).catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                                } }, '试算一条'),
                                probe ? h('span', { style: { fontSize: '10.5px', color: probe.ok ? success : (probe.busy ? brand : '#b45309') } }, probe.text) : null),
                              // ── 模型：已装的点一下就选用；没装的直接下载（后台流式，进度 1.5 秒刷一次）──
                              h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                                h('div', { style: { fontSize: '11px', color: soft } }, '已安装模型（点一下填进上面的「本机模型名」）'),
                                (locals && locals.installed && locals.installed.length)
                                  ? h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                                      locals.installed.map(function (m) {
                                        const on = String(val('localEmbeddingModel')) === m.name
                                        return h('button', { key: 'inst-' + m.name, type: 'button',
                                          onClick: function () { setField('localEmbeddingModel', m.name); setMsg('已选用 ' + m.name) },
                                          style: Object.assign({}, input, { padding: '3px 9px', cursor: 'pointer', borderRadius: '999px',
                                            border: '1px solid ' + (on ? brand : line) }) }, m.name)
                                      }))
                                  : h('div', { style: { fontSize: '10.5px', color: serviceDown ? '#b45309' : dim } },
                                      serviceDown ? ('本机服务没在跑（' + (locals.error || '连不上') + '）—— 先从下面下载一个模型，或在 Ollama / LM Studio 里开服务') : '还没有已安装的模型，下面选一个下载'),
                                h('div', { style: { fontSize: '10.5px', color: dim, marginTop: '2px' } },
                                  '推荐：中文/多语用 bge-m3（1024 维 · 1.2 GB）；机器弱先上 all-minilm（384 维 · 46 MB）'),
                                h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '2px' } },
                                  (showAllModels ? catalog : catalog.filter(function (m) { return m.id === 'bge-m3' || m.id === 'all-minilm' })).map(function (m) {
                                    const st = pullMap[m.id]
                                    const installed = ((locals && locals.installed) || []).some(function (x) { return x.name === m.id || x.name.indexOf(m.id + ':') === 0 })
                                    return h('div', { key: 'cat-' + m.id, style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap',
                                        padding: '5px 8px', border: '1px solid ' + line, borderRadius: '9px' } },
                                      h('span', { style: { fontSize: '11px', fontWeight: 600, minWidth: '168px' } }, m.id),
                                      h('span', { style: { fontSize: '10px', color: dim, minWidth: '128px' } }, m.tier + ' · ' + m.dim + ' 维 · ' + m.size),
                                      h('span', { style: { fontSize: '10.5px', color: soft, flex: '1 1 150px' } }, m.note),
                                      st && st.state === 'pulling'
                                        ? h('span', { style: { fontSize: '10.5px', color: brand } }, st.pct + '% · ' + (st.status || '下载中'))
                                        : (st && st.state === 'failed'
                                          ? h('span', { title: st.error || '', style: { fontSize: '10.5px', color: '#b45309' } }, '下载失败')
                                          : h('button', { type: 'button', style: Object.assign({}, input, { padding: '3px 10px', cursor: 'pointer' }),
                                              onClick: function () {
                                                if (installed) { setField('localEmbeddingModel', m.id); setMsg('已选用 ' + m.id); return }
                                                if (serviceDown) { setMsg('本机服务没在跑：先启动 Ollama（默认 11434），再点下载'); return }
                                                setMsg('开始下载 ' + m.id + '…')
                                                act('pull', { model: m.id }).then(function (j) {
                                                  if (j && j.ok === false) { setMsg('下载没开始：' + (j.error || '未知')); return }
                                                  startPoll()
                                                }).catch(function (e) { setMsg(String((e && e.message) || e)) })
                                              } }, installed ? '选用' : '下载'))
                                    )
                                  }),
                                  h('button', { type: 'button', style: Object.assign({}, input, { padding: '3px 10px', cursor: 'pointer', alignSelf: 'flex-start' }),
                                    onClick: function () { setShowAllModels(!showAllModels) } },
                                    showAllModels ? '收起（只看推荐）' : ('展开全部 ' + catalog.length + ' 个模型'))
                                )
                              )
                            ) : null,
                            embProvider === 'api' ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '9px' } },
                              Grid([
                                Field('embeddingModel', 'Embedding 模型', Text('embeddingModel', 'BAAI/bge-m3'), '例如 BAAI/bge-m3（维度 1024）'),
                                Field('embeddingEndpoint', 'Embedding 端点', Text('embeddingEndpoint', 'https://api.siliconflow.cn/v1/embeddings'), '任何 OpenAI 兼容的 /embeddings 地址'),
                                Field('embeddingKey', 'API Key', h('input', { type: 'password', style: Object.assign({}, input, { width: '100%' }), value: embKey,
                                  placeholder: '粘贴 key；留空 = 保持原值', autoComplete: 'off', onChange: function (e) { setEmbKey(e.target.value) } }),
                                  '!与云端 Token 同一份凭据文件；点「保存 Key」才落盘，不进 profile patch、不进仓库', KeyBadge()),
                              ]),
                              h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
                                h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                  setProbe({ busy: true, text: '正在写入 key…' })
                                  act('apikeyset', { key: embKey }).then(function (j) {
                                    if (j && j.ok === false) { setProbe({ text: '没写成：' + (j.error || '未知') }); return }
                                    setEmbKey('')
                                    setProbe({ ok: true, text: j.keySet ? ('API Key 已写入（' + (j.len || 0) + ' 字符）') : 'API Key 已清空' })
                                  }).catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                                } }, '保存 Key'),
                                h('button', { type: 'button', style: Object.assign({}, input, { padding: '5px 10px', cursor: 'pointer' }), onClick: function () {
                                  setProbe({ busy: true, text: '正在算一条向量…' })
                                  act('embedtest', {}).then(function (j) {
                                    if (j && j.ok) setProbe({ ok: true, text: '通了：维度 ' + j.dim + ' · ' + j.ms + 'ms · ' + (j.provider || '') })
                                    else setProbe({ text: '失败：' + ((j && j.error) || '未知') })
                                  }).catch(function (e) { setProbe({ text: String((e && e.message) || e) }) })
                                } }, '试算一条'),
                                probe ? h('span', { style: { fontSize: '10.5px', color: probe.ok ? success : (probe.busy ? brand : '#b45309') } }, probe.text) : null)) : null)
          ),
          SubBlock('download', '下载与网络', (val('npmRegistry') ? 'npm 自定义源' : 'npm 默认源') + ' · ' + (val('downloadProxy') ? '走代理' : '不走代理'),
            h('div', { style: { fontSize: '10.5px', lineHeight: 1.6, color: dim } }, 'worktree 初始化时注入子进程环境，不改全局 npm / pip；向量模型本身的下载请到上面「向量模型」子块。'),
             Grid([
                          Field('npmRegistry', 'npm 源', Text('npmRegistry', 'https://registry.npmmirror.com（留空 = 系统默认）'), '注入 npm_config_registry'),
                          Field('pipIndex', 'pip 源', Text('pipIndex', 'https://pypi.tuna.tsinghua.edu.cn/simple（留空 = 系统默认）'), '注入 PIP_INDEX_URL'),
                          Field('downloadProxy', '下载代理', Text('downloadProxy', 'http://127.0.0.1:7890（留空 = 不走代理）'), '注入 HTTPS_PROXY / HTTP_PROXY'),
                          Field('downloadTimeoutSec', '单条超时（秒）', Num('downloadTimeoutSec', 60, 7200, '110px'), '每条下载/安装命令最多跑多久'),
                        ])
          ),
          h('div', { ref: spacerRef, 'aria-hidden': true, style: { flex: '0 0 auto', width: '1px', height: 0 } })
        )) : null : h('div', { style: { fontSize: '11px', color: dim } }, '读取配置中…'))
    }
    /** 设置页兜底：真 class 错误边界，只卸设置子树；短标题 + 折叠详情 + 复制，完整栈在 console。 */
    class AgiepSettingsPageSafe extends react.Component {
      constructor(props) { super(props); this.state = { err: null } }
      static getDerivedStateFromError(err) { return { err: String((err && err.stack) || (err && err.message) || err) } }
      componentDidCatch(err) {
        try { console.error('[agiep-2048] 设置页渲染出错（已拦住，没让整块白屏）', err) } catch (e) { /* 控制台不能写就算了 */ }
      }
      render() {
        if (this.state.err) return h(ErrorNotice, { title: '设置页渲染出错（已拦住，没让整块白屏）', err: this.state.err })
        return h(AgiepSettingsPage, this.props)
      }
    }
    const modelMenuStyle = {
      trigger: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap', overflow: 'hidden', whiteSpace: 'nowrap',
        minWidth: 0, maxWidth: '100%', boxSizing: 'border-box',
        padding: '4px 10px', fontSize: '12px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #d1d5db)',
        background: 'var(--dsw-alias-bg-layer-2, #fff)', color: 'var(--dsw-alias-label-primary, #111)' },
      caret: { marginLeft: 'auto', fontSize: '10px', color: 'var(--dsw-alias-label-tertiary, #9ca3af)' },
      menu: { position: 'absolute', zIndex: 40, top: '100%', left: 0, marginTop: '4px', width: 'min(440px, calc(100vw - 48px))',
        background: 'var(--dsw-alias-bg-layer-2, #fff)', border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)',
        borderRadius: '10px',
        boxShadow: '0 16px 40px rgba(0,0,0,.22), 0 4px 12px rgba(0,0,0,.14), 0 0 0 1px var(--dsw-alias-border-l2, rgba(0,0,0,.06))',
        padding: '6px', display: 'flex',
        flexDirection: 'column', gap: '4px' },
      search: { padding: '4px 8px', fontSize: '11px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)',
        outline: 'none', width: '100%', boxSizing: 'border-box' },
      list: { maxHeight: '300px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: '1px' },
      group: { fontSize: '12px', fontWeight: 700, letterSpacing: '0.2px', color: 'var(--dsw-alias-label-primary, #111827)',
        padding: '8px 6px 3px', borderTop: '1px solid var(--dsw-alias-border-l2, #f1f1f1)', marginTop: '2px' },
      item: { display: 'flex', alignItems: 'center', gap: '6px', padding: '5px 6px', borderRadius: '6px', cursor: 'pointer',
        fontSize: '12.5px', color: 'var(--dsw-alias-label-primary, #111)' },
      itemOn: { background: 'var(--dsw-alias-bg-layer-1, #f3f4f6)' },
      name: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    }

    function ModelLabel(props) {
      const mi = props.info
      if (!mi) return h('span', { style: { color: 'var(--dsw-alias-label-tertiary, #9ca3af)' } }, props.fallback || '默认模型')
      return h('span', null,
        h('span', { style: { marginRight: '6px' } }, mi.name || mi.model),
        h(TierBadge, { tier: mi.tier || tierOfLocal(mi.model || mi.key, mi.name) }),
        h(TagChips, { tags: mi.tags }))
    }

    function ModelSelect(props) {
      const [open, setOpen] = react.useState(!!props.autoOpen)
      const [query, setQuery] = react.useState('')
      const [menuPos, setMenuPos] = react.useState(props.menuPos || null)
      // 每个模型的自定义标签 / 备注：编辑中的 key 与两个草稿
      const [editKey, setEditKey] = react.useState(null)
      const [editTags, setEditTags] = react.useState('')
      const [editNote, setEditNote] = react.useState('')
      const [editTier, setEditTier] = react.useState('')   // A/B/C；空 = 交回自动判定
      const [busyTag, setBusyTag] = react.useState(false)
      const box = react.useRef(null)
      const menuRef = react.useRef(null)
      const value = props.value && props.value.provider ? props.value.provider + '::' + props.value.model : ''
      const closeMenu = function () { setOpen(false); if (props.onClose) props.onClose() }

      react.useEffect(function () {
        if (open && (!props.models || !props.models.length) && props.onRefresh) props.onRefresh()
      }, [open])

      react.useEffect(function () {
        if (!open) return
        const onDown = function (e) {
          if (box.current && box.current.contains(e.target)) return
          if (menuRef.current && menuRef.current.contains(e.target)) return
          closeMenu()
        }
        document.addEventListener('mousedown', onDown)
        return function () { document.removeEventListener('mousedown', onDown) }
      }, [open])

      const all = []
      for (const g of (props.models || [])) {
        for (const m of (g.models || [])) {
          all.push({ provider: g.id, group: g.name, id: m.id, name: m.name, tier: m.tier, tags: m.tags,
            userTags: m.userTags || [], autoTags: m.autoTags || [], note: m.note || '' })
        }
      }
      const current = all.filter(function (x) { return x.provider + '::' + x.id === value })[0] ||
        (props.value && props.value.provider && props.value.model
          ? { provider: props.value.provider, id: props.value.model, name: props.value.name || props.value.model,
              tier: props.value.tier || tierOfLocal(props.value.model, props.value.name),
          tags: props.value.tags || [] }
          : null)
      const q = query.trim().toLowerCase()
      const shown = q ? all.filter(function (x) { return (x.name + ' ' + x.id).toLowerCase().indexOf(q) !== -1 }) : all
      const picked = props.onChange || function () {}
      const multi = !!props.multi
      const selectedKeys = props.selected || []

      const rows = []
      let lastGroup = null
      const groupsAll = props.models || []
      for (const x of shown) {
        if (x.group !== lastGroup) {
          lastGroup = x.group
          rows.push(h('div', { key: 'g-' + x.group, style: modelMenuStyle.group }, x.group))
        }
        const key = x.provider + '::' + x.id
        const mkey = x.provider + '/' + x.id
        const on = multi ? selectedKeys.indexOf(mkey) !== -1 : value === key
        const editing = editKey === key
        const saveTags = function () {
          if (busyTag) return
          setBusyTag(true)
          const userTags = editTags.split(/[,，]/).map(function (t) { return t.trim() }).filter(Boolean)
          act('tagset', { key: key, provider: x.provider, model: x.id, name: x.name, userTags: userTags, note: editNote, tier: editTier })
            .then(function (j) {
              if (j && j.ok === false) { agiepToast('没存成：' + (j.error || '未知')); return }
              setEditKey(null)
              props.onRefresh && props.onRefresh()
            })
            .catch(function (e) { agiepToast(String((e && e.message) || e)) })
            .then(function () { setBusyTag(false) })
        }
        rows.push(h('div', { key: key, style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
          h('div', {
            style: on ? Object.assign({}, modelMenuStyle.item, modelMenuStyle.itemOn) : modelMenuStyle.item,
            onMouseEnter: function (e) { e.currentTarget.style.background = 'var(--dsw-alias-bg-layer-1, #f3f4f6)' },
            onMouseLeave: function (e) { e.currentTarget.style.background = value === key ? 'var(--dsw-alias-bg-layer-1, #f3f4f6)' : 'transparent' },
            onClick: function () {
              if (multi) { props.onToggle && props.onToggle(mkey); return }
              picked({ provider: x.provider, model: x.id, name: x.name })
              closeMenu()
              setQuery('')
            },
          },
            multi ? h('span', { style: { width: '14px', color: on ? '#2563eb' : 'transparent' } }, '✓') : null,
            h('span', { style: modelMenuStyle.name, title: x.provider + '/' + x.id + (x.note ? '\n备注：' + x.note : '') }, x.name),
            h('span', { title: x.tierSource === 'manual' ? '等级是你手动标的（编辑里再点一次可交回自动判定）' : '等级按名字/id 自动判定' },
              h(TierBadge, { tier: x.tier || tierOfLocal(x.id, x.name) })),
            x.userTags && x.userTags.length
              ? h(TagChips, { tags: x.userTags, title: '你自己加的标签' })
              : null,
            h(TagChips, {
              tags: (x.autoTags && x.autoTags.length) ? x.autoTags : tagsOfLocalPair(x.id, x.name),
              dim: true,
              title: x.tagSource
                ? ('依据：' + x.tagSource.text + (x.tagSource.checkedAt ? '（' + x.tagSource.checkedAt + ' 核对）' : ''))
                  + '\n用「智能翻新标签」可重算；有自定义标签的模型不会被它改动'
                : '按渠道 + 版本推断（用「智能翻新标签」可查公开资料重算）',
            }),
            h('button', {
              type: 'button',
              title: '自定义这个模型的标签与备注（备注只给你和负责人看，不进标签）',
              style: { flex: '0 0 auto', marginLeft: 'auto', border: 'none', background: 'transparent', cursor: 'pointer',
                padding: '0 2px', fontSize: '11px', color: editing ? 'var(--dsw-alias-label-primary, #111)' : '#9ca3af' },
              onClick: function (e) {
                e.stopPropagation()
                if (editing) { setEditKey(null); return }
                setEditKey(key)
                setEditTags((x.userTags || []).join(','))
                setEditNote(x.note || '')
                setEditTier(x.tierSource === 'manual' ? String(x.tier || '') : '')
              },
            }, '✎')),
          x.note && !editing
            ? h('div', { style: { fontSize: '10.5px', lineHeight: '1.5', color: 'var(--dsw-alias-label-tertiary, #9ca3af)',
                padding: '0 6px 4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                title: '备注：' + x.note }, '备注：' + x.note)
            : null,
          editing
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '6px', margin: '2px 4px 4px',
                borderRadius: '8px', background: 'color-mix(in srgb, currentColor 5%, transparent)' } },
                // 等级：A / B / C 三个钮，再点一次取消（取消 = 交回自动判定）。只允许字母，这是之前定的规矩。
                h('div', { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } },
                  h('span', { style: { fontSize: '10px', color: '#9ca3af', flex: '0 0 auto' } }, '等级'),
                  ['A', 'B', 'C'].map(function (t) {
                    const on = editTier === t
                    return h('button', {
                      key: 'tier-' + t, type: 'button',
                      title: '手动标成 ' + t + ' 级' + (on ? '（再点一次取消，交回自动判定）' : ''),
                      style: { minWidth: '22px', padding: '1px 6px', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer',
                        borderRadius: '6px', fontFamily: 'inherit', lineHeight: '16px',
                        border: on ? '1px solid transparent' : '1px solid color-mix(in srgb, currentColor 18%, transparent)',
                        background: on ? 'var(--dsw-alias-label-primary, #111)' : 'transparent',
                        color: on ? 'var(--dsw-alias-bg-layer-2, #fff)' : 'var(--dsw-alias-label-secondary, #6b7280)' },
                      onClick: function (e) { e.stopPropagation(); setEditTier(on ? '' : t) },
                    }, t)
                  })),
                // 预设标签：点一下勾上/取消；勾中的用实底，没勾的只有淡描边
                h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', maxHeight: '92px', overflow: 'auto' } },
                  PRESET_TAGS.map(function (t) {
                    const on = editTags.split(/[,，]/).map(function (s) { return s.trim() }).indexOf(t) !== -1
                    return h('button', { key: 'pt-' + t, type: 'button',
                      style: { padding: '0 6px', fontSize: '10.5px', lineHeight: '17px', borderRadius: '999px', cursor: 'pointer',
                        fontFamily: 'inherit', border: 'none',
                        background: on ? 'color-mix(in srgb, var(--agiep-accent, #2563eb) 20%, transparent)' : 'color-mix(in srgb, currentColor 6%, transparent)',
                        color: on ? 'color-mix(in srgb, var(--agiep-accent, #2563eb) 80%, var(--dsw-alias-label-primary, #111))' : 'var(--dsw-alias-label-secondary, #6b7280)',
                        boxShadow: on ? 'inset 0 0 0 1px color-mix(in srgb, var(--agiep-accent, #2563eb) 45%, transparent)' : 'none' },
                      onClick: function (e) {
                        e.stopPropagation()
                        const list = editTags.split(/[,，]/).map(function (s) { return s.trim() }).filter(Boolean)
                        const at = list.indexOf(t)
                        if (at >= 0) list.splice(at, 1)
                        else list.push(t)
                        setEditTags(list.join(','))
                      } }, t)
                  })),
                h('input', { style: modelMenuStyle.search, placeholder: '再补自定义标签（逗号分隔，可留空）',
                  value: editTags, onClick: function (e) { e.stopPropagation() },
                  onChange: function (e) { setEditTags(e.target.value) },
                  onKeyDown: function (e) { if (e.key === 'Enter') { e.stopPropagation(); saveTags() } } }),
                h('input', { style: modelMenuStyle.search, placeholder: '备注（各种信息都行；只给负责人和你自己看，不进标签）',
                  value: editNote, onClick: function (e) { e.stopPropagation() },
                  onChange: function (e) { setEditNote(e.target.value) },
                  onKeyDown: function (e) { if (e.key === 'Enter') { e.stopPropagation(); saveTags() } } }),
                h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
                  h('button', { type: 'button', style: S.btn, disabled: busyTag, onClick: function (e) { e.stopPropagation(); saveTags() } }, busyTag ? '…' : '保存'),
                  h('button', { type: 'button', style: S.btnGhost, onClick: function (e) { e.stopPropagation(); setEditKey(null) } }, '取消'),
                  h('span', { style: { fontSize: '10px', color: '#9ca3af' } }, '标签会显示在列表里；备注不进标签')))
            : null))
      }

      // 某个渠道一个模型都没返回时，留一行说明，别让整组凭空消失
      const emptyGroups = groupsAll.filter(function (g) { return !(g.models || []).length }).map(function (g) { return g.name })
      for (const name of emptyGroups) {
        rows.push(h('div', { key: 'e-' + name, style: modelMenuStyle.group }, name))
        rows.push(h('div', { key: 'e2-' + name, style: { fontSize: '11px', color: '#9ca3af', padding: '2px 6px 6px' } },
          '这个渠道暂时没返回模型（它在刷新自己的目录，过一会儿再打开）'))
      }

      return h('div', { ref: box, style: { position: 'relative' } },
        h('button', {
          type: 'button',
          style: props.hideTrigger ? Object.assign({}, modelMenuStyle.trigger, { display: 'none' }) : modelMenuStyle.trigger,
          title: current ? current.provider + '/' + current.id : '默认模型',
          onClick: function () {
            if (open) { closeMenu(); return }
            if (props.menuPos) { setMenuPos(props.menuPos); setOpen(true); return }
            if (box.current) {
              const r = box.current.getBoundingClientRect()
              const W = Math.min(440, window.innerWidth - 16)
              let left = r.left - W - 8
              if (left < 8) left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8))
              const H = Math.max(220, Math.min(360, window.innerHeight - 24))
              const top = Math.max(8, Math.min(r.top + r.height / 2 - H / 2, window.innerHeight - H - 8))
              setMenuPos({ left: left, top: top, width: W, maxHeight: H })
            }
            setOpen(true)
          },
        },
          h(ModelLabel, { info: current, fallback: '默认模型' }),
          h('span', { style: modelMenuStyle.caret }, '▾')),
        open
          ? h(Portal, null, h('div', {
              ref: menuRef,
              id: 'agiep-model-menu',
              className: 'agiep-model-menu',
              style: Object.assign({}, modelMenuStyle.menu, menuPos ? {
                position: 'fixed', top: menuPos.top + 'px', left: menuPos.left + 'px',
                width: menuPos.width + 'px', maxWidth: 'calc(100vw - 16px)',
                maxHeight: menuPos.maxHeight + 'px', overflow: 'auto', zIndex: 2147483003,
              } : { position: 'fixed', zIndex: 2147483003 }),
            },
              h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
                h('input', {
                  style: modelMenuStyle.search,
                  placeholder: '搜模型…',
                  value: query,
                  autoFocus: true,
                  onChange: function (e) { setQuery(e.target.value) },
                }),
                h('button', {
                  type: 'button',
                  title: '重新拉取模型目录（打开菜单不会自动重拉，用这个）',
                  style: {
                    padding: '3px 6px', flex: '0 0 auto', display: 'inline-flex', alignItems: 'center',
                    border: 'none', outline: 'none', background: 'transparent', cursor: 'pointer', borderRadius: '6px',
                    color: 'var(--dsw-alias-label-secondary, #6b7280)',
                  },
                  onMouseEnter: function (e) { e.currentTarget.style.background = 'var(--dsw-alias-bg-layer-1, #f2f3f5)' },
                  onMouseLeave: function (e) { e.currentTarget.style.background = 'transparent' },
                  onClick: function (e) { e.stopPropagation(); props.onRefresh && props.onRefresh() },
                },
                  h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
                    h('path', {
                      d: 'M13.2 8a5.2 5.2 0 1 1-1.6-3.7',
                      fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round',
                    }),
                    h('path', {
                      d: 'M13.4 2.4v3.1h-3.1',
                      fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
                    })))),
                h('button', {
                  type: 'button',
                  title: '智能翻新标签：按「渠道（DeepSeek / OpenAI / Claude / 阿里云 / 智谱 / OpenRouter / SiliconFlow…）+ 模型版本」' +
                    '查公开资料（厂商公告、模型卡、社区榜单）重算能力标签；没查到出处的模型退回内置表并标「未核对」。' +
                    '你自己加过的标签（有自定义标签的模型整条跳过）与所有备注都不会被覆盖。',
                  style: { padding: '3px 8px', flex: '0 0 auto', border: 'none', outline: 'none', cursor: 'pointer',
                    borderRadius: '6px', fontSize: '11px', fontFamily: 'inherit',
                    background: 'color-mix(in srgb, currentColor 6%, transparent)',
                    color: 'var(--dsw-alias-label-secondary, #6b7280)' },
                  onClick: function (e) {
                    e.stopPropagation()
                    const list = all.map(function (x) { return { provider: x.provider, id: x.id, name: x.name } })
                    act('tagupdate', { list: list })
                      .then(function (j) {
                        if (!j || j.ok === false) { agiepToast('没更新成：' + ((j && j.error) || '未知')); return }
                        const verified = (j.changed || []).filter(function (x) { return x && x.verified }).length
                        agiepToast('标签已按渠道 + 版本翻新：\n更新 ' + j.updated + ' 个（其中有公开出处的 ' + verified + ' 个）· ' +
                          '没变 ' + j.unchanged + ' 个 · 有自定义标签跳过 ' + j.locked + ' 个\n备注一个都没动。' +
                          ((j.changed || []).length ? '\n\n出处示例：' + String(j.changed[0].source || '（内置表推断）').slice(0, 120) : ''))
                        props.onRefresh && props.onRefresh()
                      })
                      .catch(function (err) { agiepToast(String((err && err.message) || err)) })
                  },
                }, '智能翻新标签'),
              multi ? null : h('div', { style: modelMenuStyle.item, onClick: function () { picked(null); closeMenu(); setQuery('') } },
                h('span', { style: { color: 'var(--dsw-alias-label-tertiary, #9ca3af)' } }, '默认模型（不指定）')),
              h('div', { style: modelMenuStyle.list }, rows.length ? rows : h('div', { style: { fontSize: '11px', lineHeight: '1.6', color: 'var(--dsw-alias-label-tertiary, #9ca3af)', padding: '8px 6px' } }, '模型目录是空的：点上面的刷新按钮重试；还不行就检查宿主「设置 → 模型」是否配了模型。'))))
          : null)
    }
    /** 面板的渲染兜底：必须是**真正的 class 错误边界**（React 才会只卸子树、保住同根的球）。
     *  上一版是「把 TeamPanel 当函数调用 + try/catch」：hooks 全记在兜底组件这一个 fiber 上，
     *  面板中途抛错后 hook 数量就和上一次对不上了，React 下一次渲染会把整棵浮空树一起卸掉 ——
     *  表现就是「点了新建团队，气泡和面板一起消失，刷新前再也不回来」。
     *  现在 TeamPanel 自己有 fiber，抛错只让面板显示错因，球照旧在。 */
    class PanelBoundary extends react.Component {
      constructor(props) { super(props); this.state = { err: null } }
      static getDerivedStateFromError(err) { return { err: String((err && err.stack) || (err && err.message) || err) } }
      componentDidCatch(err) {
        try { console.error('[agiep-2048] 团队面板渲染出错（只坏面板，气泡保留）', err) } catch (e) { /* 控制台不能写就算了 */ }
      }
      render() {
        if (this.state.err) {
          return h(ErrorNotice, { title: '团队面板渲染出错（已拦住，气泡没跟着没）', err: this.state.err })
        }
        return h(TeamPanel, this.props)
      }
    }
    function TeamPanelSafe(props) { return h(PanelBoundary, props) }

    // ── 悬浮球 + 浮窗：团队面板的第二个入口（不占主区域，能随手拖到任意位置）──
    const FLOAT_POS_KEY = 'agiep-float-pos'
    const FLOAT_WIN_KEY = 'agiep-float-win'
    const FLOAT_PERCH_KEY = 'agiep-float-perch'

    function readFloatLS(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key)
        if (!raw) return fallback
        const v = JSON.parse(raw)
        return v && typeof v === 'object' ? v : fallback
      } catch (e) { return fallback }
    }
    function writeFloatLS(key, value) {
      try { window.localStorage.setItem(key, JSON.stringify(value)) } catch (e) { /* 隐私模式写不了就算了 */ }
    }
    /** 把球夹在视口里：拖动、改窗口大小、恢复上次位置都要过这一道，否则会拖出屏幕再也点不到。 */
    function clampFloatPos(x, y, w, h) {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const bw = Number.isFinite(Number(w)) && Number(w) > 0 ? Number(w) : 90
      const bh = Number.isFinite(Number(h)) && Number(h) > 0 ? Number(h) : 44
      const nx = Number.isFinite(Number(x)) ? Number(x) : vw - bw - 18
      const ny = Number.isFinite(Number(y)) ? Number(y) : vh - bh - 60
      return {
        x: Math.max(6, Math.min(nx, vw - bw - 6)),
        y: Math.max(6, Math.min(ny, vh - bh - 6)),
      }
    }
    /** 当前可见的对话输入框卡片（宿主 [data-composer-card]）；设置页等没有输入框的界面返回 null。 */
    function findComposerCard() {
      try {
        const list = document.querySelectorAll('[data-composer-card]')
        for (let i = list.length - 1; i >= 0; i--) {
          const el = list[i]
          const r = el.getBoundingClientRect()
          if (r.width > 0 && r.height > 0) return el
        }
      } catch (e) { /* 没有 DOM 就当没有输入框 */ }
      return null
    }
    /** 趴在输入框上沿的位置：球的底边压住卡片顶边 8px；ratio 0..1 是沿卡片宽度的落点。 */
    function perchPos(rect, w, h, ratio) {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const bw = Number(w) > 0 ? Number(w) : 44
      const bh = Number(h) > 0 ? Number(h) : 36
      if (!rect) return null
      const lo = Math.max(6, Math.min(rect.left, vw - bw - 6))
      const hi = Math.max(lo, Math.min(rect.right - bw, vw - bw - 6))
      const r = Math.max(0, Math.min(1, Number.isFinite(Number(ratio)) ? Number(ratio) : 0.86))
      return {
        x: Math.round(lo + (hi - lo) * r),
        y: Math.round(Math.max(6, Math.min(rect.top - bh + 2, vh - bh - 6))),
      }
    }
    /** 松手时判断要不要趴上去：横向上在卡片 ±32px 内，底边离卡片顶边 -56..+36px。返回落点比例或 null。 */
    function perchRatioAt(ballRect, rect) {
      if (!ballRect || !rect) return null
      const cx = ballRect.left + ballRect.width / 2
      if (cx < rect.left - 32 || cx > rect.right + 32) return null
      const gap = ballRect.bottom - rect.top
      if (gap < -56 || gap > 36) return null
      return Math.max(0, Math.min(1, (cx - rect.left) / Math.max(1, rect.width)))
    }
    /** 浮窗盖住气泡时：把气泡挪到浮窗上沿、底边压住窗口顶边 8px；x 坐标保持原样。 */
    function panelPerchPos(rect, x, w, h) {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const bw = Number(w) > 0 ? Number(w) : 44
      const bh = Number(h) > 0 ? Number(h) : 36
      if (!rect) return null
      return {
        x: Math.round(Math.max(6, Math.min(Number(x) || 0, vw - bw - 6))),
        y: Math.round(Math.max(6, Math.min(rect.top - bh + 2, vh - bh - 6))),
      }
    }
    /** 首次打开（用户还没拖过窗口）时把浮窗锚定在球上方，不再孤零零居中、离球十万八千里。 */
    function floatAnchorPos(ballPos, width, height, vw, vh) {
      const W = Number(vw) > 0 ? Number(vw) : 1200, H = Number(vh) > 0 ? Number(vh) : 800
      const w = Math.min(Math.max(320, Number(width) || 440), W - 12)
      const h = Math.min(Math.max(300, Number(height) || 560), H - 12)
      const bx = ballPos && Number.isFinite(Number(ballPos.x)) ? Number(ballPos.x) : W - 62
      const by = ballPos && Number.isFinite(Number(ballPos.y)) ? Number(ballPos.y) : H - 96
      const left = Math.max(6, Math.min(Math.round(bx + 22 - w), W - w - 6))
      const above = Math.round(by - h - 10)
      const top = above >= 6 ? Math.min(above, H - h - 6) : Math.max(6, Math.min(Math.round(by + 48), H - h - 6))
      return { x: left, y: top }
    }
    function floatWinGeom(saved, pref, ballPos) {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const width = Math.min(vw - 12, (pref && pref.width) ? pref.width : Math.min(880, Math.max(380, Math.round(vw * 0.72))))
      const height = Math.min(vh - 12, (pref && pref.height) ? pref.height : Math.min(680, Math.max(300, Math.round(vh * 0.78))))
      const hasSaved = !!(saved && Number.isFinite(Number(saved.x)) && Number.isFinite(Number(saved.y)))
      const anchor = !hasSaved ? floatAnchorPos(ballPos, width, height, vw, vh) : null
      const sx = hasSaved ? Number(saved.x) : anchor.x
      const sy = hasSaved ? Number(saved.y) : anchor.y
      return {
        left: Math.max(6, Math.min(sx, vw - width - 6)) + 'px',
        top: Math.max(6, Math.min(sy, vh - height - 6)) + 'px',
        width: width + 'px',
        height: height + 'px',
      }
    }

    /** 宿主设置壳（dsh-client-ui-settings-general）把 openSection(id) 挂在 sidebar.settings 条目的 shell store 上；
     *  不抢 settings.notice 单槽，只读它的 store 调 openSection。宿主版本/字段变化时返回 false，由调用方提示。 */
    function openHostSettingsSection(slots, sectionId) {
      try {
        if (!slots || typeof slots.entriesOfSlot !== 'function') return false
        const entries = slots.entriesOfSlot('sidebar.settings') || []
        let store = null
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i]
          if (!entry || !entry.store) continue
          try {
            if (typeof slots.hostFace === 'function') {
              const host = slots.hostFace()
              if (host && typeof host.storeOf === 'function') store = host.storeOf(entry, undefined) || null
            }
          } catch (e) { store = null }
          if (!store) {
            try {
              if (typeof slots.resolveStore === 'function') store = slots.resolveStore(entry.store, undefined) || null
            } catch (e) { store = null }
          }
          if (store) break
        }
        const actions = store && store.actions
        if (actions && typeof actions.openSection === 'function') {
          actions.openSection(sectionId || SECTION_ID)
          return true
        }
        return false
      } catch (e) { return false }
    }

    /** 记忆列表本地筛选 + 排序（纯函数，组件与回归测试共用同一份逻辑）。 */
    function filterMemoryItems(items, f) {
      const opts = f || {}
      const cat = opts.cat || '', scopeF = opts.scopeF || '', range = opts.range || 'all', sort = opts.sort || 'auto', q = opts.q || ''
      const nowMs = Number(opts.nowMs) || Date.now()
      const timeOf = function (it) {
        const raw = it && it.at
        const t = typeof raw === 'number' ? raw : Date.parse(String(raw || ''))
        return Number.isFinite(t) ? t : null
      }
      return (Array.isArray(items) ? items : []).filter(function (it) {
        if (cat && String(it.tags || '').split(/[,\/]/).map(function (t) { return t.trim() }).indexOf(cat) < 0) return false
        if (scopeF && String(it.scope || 'global').split(':')[0] !== scopeF) return false
        if (range !== 'all') {
          const t = timeOf(it)
          if (range === 'unknown') { if (t !== null) return false }
          else {
            if (t === null) return false
            const days = (nowMs - t) / 86400000
            if (range === '7d' && days > 7) return false
            if (range === '30d' && days > 30) return false
            if (range === 'older' && days <= 30) return false
          }
        }
        return true
      }).slice().sort(function (a, b) {
        const mode = sort === 'auto' ? (q ? 'relevance' : 'time_desc') : sort
        if (mode === 'relevance') return 0
        const ta = timeOf(a), tb = timeOf(b)
        if (ta !== null && tb !== null && ta !== tb) return mode === 'time_asc' ? ta - tb : tb - ta
        if (ta !== null && tb === null) return -1
        if (ta === null && tb !== null) return 1
        const ia = Number(a.id), ib = Number(b.id)
        if (Number.isFinite(ia) && Number.isFinite(ib) && ia !== ib) return mode === 'time_asc' ? ia - ib : ib - ia
        return 0
      })
    }

    /** 胶囊分段控件（设计库「分段控件」）：滑动指示块 0.32s、aria-pressed、←/→ 方向键切换。 */
    function SegControl(props) {
      const opts = props.options || []
      const val = props.value
      const btnRefs = react.useRef([])
      const [ink, setInk] = react.useState({ left: 0, width: 0, ready: false })
      const sig = opts.map(function (o) { return o.value }).join('|')
      react.useEffect(function () {
        const measure = function () {
          const idx = opts.findIndex(function (o) { return o.value === val })
          const el = btnRefs.current[idx < 0 ? 0 : idx]
          if (!el || !el.offsetWidth) return
          setInk({ left: el.offsetLeft, width: el.offsetWidth, ready: true })
        }
        const raf = window.requestAnimationFrame(measure)
        window.addEventListener('resize', measure)
        return function () { window.cancelAnimationFrame(raf); window.removeEventListener('resize', measure) }
      }, [val, sig])
      const onKeyDown = function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
        e.preventDefault()
        const idx = opts.findIndex(function (o) { return o.value === val })
        const next = (idx + (e.key === 'ArrowRight' ? 1 : -1) + opts.length) % opts.length
        props.onChange(opts[next].value)
        const el = btnRefs.current[next]
        if (el && el.focus) el.focus()
      }
      return h('div', { className: 'agiep-seg', role: 'group', 'aria-label': props.label || '筛选', onKeyDown: onKeyDown },
        ink.ready ? h('span', { className: 'agiep-seg-ind', 'aria-hidden': 'true', style: { left: ink.left + 'px', width: ink.width + 'px' } }) : null,
        opts.map(function (o, i) {
          const on = o.value === val
          return h('button', {
            key: String(o.value), type: 'button',
            ref: function (el) { btnRefs.current[i] = el },
            className: 'agiep-seg-opt' + (on ? ' on' : ''),
            'aria-pressed': on ? 'true' : 'false',
            onClick: function () { props.onChange(o.value) },
          }, o.label)
        }))
    }

    /** 气泡眼睛的眨眼方式：每个周期按概率随机抽一种（同步 60% / 只眨左 20% / 只眨右 20%）。 */
    const BLINK_P = { sync: 0.6, left: 0.2, right: 0.2 }
    function blinkModeFor(r) {
      return r < BLINK_P.sync ? 'sync'
        : r < BLINK_P.sync + BLINK_P.left ? 'left' : 'right'
    }
    /** 眨一次：sync = 两只一起闭合；left / right = 只闭那一只。reduced-motion 由调用方先挡掉。 */
    function blinkOnce(eyes, mode) {
      const list = mode === 'sync' ? [eyes.l, eyes.r] : mode === 'left' ? [eyes.l] : [eyes.r]
      for (const el of list) {
        if (!el || typeof el.animate !== 'function') continue
        el.animate(
          [{ transform: 'scaleY(1)' }, { transform: 'scaleY(.12)', offset: 0.5 }, { transform: 'scaleY(1)' }],
          { duration: 260, easing: 'ease-in-out' },
        )
      }
    }

    /** 每种情绪的嘴形（viewBox 16×10），让表情不止眼睛在变。 */
    const MOUTH_PATH = {
      idle: 'M4.5 4 Q8 6.8 11.5 4',
      live: 'M4.5 5.2 Q8 4.6 11.5 5.2',
      doing: 'M5 5.5 H11',
      review: 'M8 3.2 A2.1 2.3 0 1 1 7.99 3.2',
      rejected: 'M4.5 7 Q8 4 11.5 7',
      open: 'M4 3.8 H12 Q11.2 8.2 8 8.2 Q4.8 8.2 4 3.8 Z',
      drag: 'M3.5 5.5 Q5.5 3.6 8 5.5 T12.5 5.5',
      hover: 'M4.5 5.2 Q8 6.2 11.5 4',
      perch: 'M5.5 5.4 Q8 6.6 10.5 5.4',
      pat: 'M3.5 4.4 Q5.7 7 8 4.7 Q10.3 7 12.5 4.4',
      cheer: 'M5 5.5 H11',
    }

    /** 常驻会话桥：挂在每轮对话的输入区（conversation.input.dock，session 作用域，宿主自动注入 sessionId）。
     *  浮窗是自挂载根拿不到 props.session；以前只有打开「团队」栏才会把 sid 写进 window.
     *  用户新开对话直接点气泡看记忆 → sid 为空 → 列表只回公共、团队筛不出来、条数还拿全库数。这里把 sid 补上。 */
    function SessionReporter(props) {
      const sid = String((props && (props.sessionId || (props.session && props.session.id))) || '').replace(/^session-/, '')
      react.useEffect(function () {
        if (!sid) return
        try {
          window.__agiepSid = sid
          window.dispatchEvent(new CustomEvent('agiep-sid-known', { detail: { sid: sid } }))
        } catch (e) { /* 老宿主 */ }
      }, [sid])
      return null
    }

    function TeamFloat() {
      const [teams, setTeams] = react.useState(null)
      const [open, setOpen] = react.useState(false)
      const [pos, setPos] = react.useState(function () {
        const saved = readFloatLS(FLOAT_POS_KEY, null)
        return saved ? clampFloatPos(saved.x, saved.y) : clampFloatPos()
      })
      const [win, setWin] = react.useState(function () { return readFloatLS(FLOAT_WIN_KEY, null) })
      // 趴在对话输入框上：记住是否趴着，以及沿输入框宽度的落点比例（0..1）
      const [perch, setPerch] = react.useState(function () {
        const v = readFloatLS(FLOAT_PERCH_KEY, null)
        return { on: !!(v && v.on === true), ratio: (v && Number.isFinite(Number(v.ratio))) ? Math.max(0, Math.min(1, Number(v.ratio))) : 0.86 }
      })
      const [nearPerch, setNearPerch] = react.useState(false)
      const [panelPerch, setPanelPerch] = react.useState(null)   // {x,y}：浮窗盖住球时临时趴在浮窗上沿（不改逻辑 pos）
      const [reaction, setReaction] = react.useState(null)   // pat=被摸摸，cheer=看它打字
      // 记忆面板的尺寸：用户拖过就记住，下次沿用；最小 360×300，防止拖成一条缝把内容压塌
      const FLOAT_SIZE_KEY = 'agiep-float-size'
      const [size, setSize] = react.useState(function () {
        const s = readFloatLS(FLOAT_SIZE_KEY, null)
        return (s && Number(s.w) >= 360 && Number(s.h) >= 300) ? { w: Math.round(Number(s.w)), h: Math.round(Number(s.h)) } : null
      })
      const sizeDrag = react.useRef(null)
      const [hover, setHover] = react.useState(false)   // 停留：更透明 + 更小
      const [dragging, setDragging] = react.useState(false)   // 按住 / 拖动中：眼睛被挤扁，松手回弹
      const [askClose, setAskClose] = react.useState(null)   // {x,y}：外面有没发出去的补话时的关闭确认
      const [sid, setSid] = react.useState(sidFromPage)
      // 这里不用 useMemMode 的返回元组：panel-lint 只认 react.useState 声明的 setter，
      // 元组解构出来的 setMemOn 会被判成「用了没声明」，那正是白屏那一类问题。
      const [memOn, setMemOn] = react.useState(function () { const v = memReadLocal(sidFromPage()); return v === null ? true : v })
      const [memInfo, setMemInfo] = react.useState(null)     // {count}：只给头部那行「记忆 · N 条」用
      // 气泡默认就是「记忆」页；团队是记忆页里的一个区块（去团队面板 = 展开完整团队面板），不再用「有团队就盖掉记忆页」的 auto。
      const [view, setView] = react.useState('memory')   // memory | team（auto 旧值兼容为 memory）
      // 首用提示：不抢默认页，只提示一次团队入口在哪；点「知道了」记在本机，之后不再出现。
      const [hintSeen, setHintSeen] = react.useState(function () { return readFloatLS('agiep-mem-guide-seen', false) === true })
      const dismissHint = function () { setHintSeen(true); writeFloatLS('agiep-mem-guide-seen', true) }
      // 浮窗头部要跟着「正在看的团队」走，而不是永远 teams[0]（用户报：点进 cpm推进组，左上角还写着 cpm 教师组）。
      // TeamPanel 每次切换查看对象都会回调这里；mode: team | list | none。
      const [shown, setShown] = react.useState({ mode: '', id: '', name: '' })
      const onTeamView = react.useCallback(function (info, mode) {
        setShown(function (prev) {
          const next = { mode: mode || 'none', id: (info && info.id) ? String(info.id) : '', name: (info && info.name) ? String(info.name) : '' }
          if (prev && prev.mode === next.mode && prev.id === next.id && prev.name === next.name) return prev
          return next
        })
      }, [])
      const [createTick, setCreateTick] = react.useState(0)   // +1 就让 TeamPanel 直接进建队表单
      const ballDrag = react.useRef(null)
      const headDrag = react.useRef(null)
      const eyeL = react.useRef(null)   // 眨眼直接点 DOM 动画，不走 state：否则每 4 秒把浮窗（含打开着的面板）重渲染一遍
      const eyeR = react.useRef(null)
      const eyeWrap = react.useRef(null)   // 视线只移动这一层：眼睛自己的眨眼/扫视动画还在眼睛元素上，两层 transform 不互相顶掉
      const ballRef = react.useRef(null)   // 表情动画作用在球本身上（缩放/位移），不用 CSS transform（悬停那个 scale 还要用）
      const patTimer = react.useRef(0)
      const reactionTimer = react.useRef(0)
      const perchRef = react.useRef(perch)
      perchRef.current = perch
      const perched = perch.on === true
      const resting = perched || !!panelPerch

      react.useEffect(function () {
        return function () {
          if (patTimer.current) window.clearTimeout(patTimer.current)
          if (reactionTimer.current) window.clearTimeout(reactionTimer.current)
        }
      }, [])

      // 只拿"有没有团队 / 几个成员 / 几个在跑"这三件事给球用：15 秒一拉，拉不到就保持上一次，不闪。
      // 存档是「临时文件 + 原子改名」写的，但建队进行中 / 插件重挂时仍可能读到一次空表 ——
      // 空表不能立刻收球：那一瞬间球和它上面的面板会一起消失（用户报的「点新建团队后气泡和面板都没了」），
      // 所以空表先记一次、1.2 秒后复取，连续两次都空才是真的没有团队。
      react.useEffect(function () {
        let alive = true
        let emptyHits = 0
        const applyTeams = function (list) {
          const arr = Array.isArray(list) ? list : []
          if (arr.length) { emptyHits = 0; setTeams(arr); return }
          emptyHits += 1
          if (emptyHits === 1) {
            window.setTimeout(function () { if (alive) load() }, 1200)
            return
          }
          emptyHits = 0
          setTeams([])
        }
        const load = function () {
          fetch('/api/agiep-2048/team', { headers: { accept: 'application/json' } })
            .then(function (r) { return r.json() })
            .then(function (j) { if (alive && j && j.ok) applyTeams(j.teams) })
            .catch(function () { /* 网络抖一下不处理 */ })
        }
        load()
        const timer = setInterval(load, 15000)
        // 建队 / 删队成功后后端会广播：立刻重取，球不用等下一拍 15 秒才回来
        const onTeamChange = function () { if (alive) load() }
        window.addEventListener(TEAM_EVT, onTeamChange)
        const onResize = function () { setPos(function (v) { return clampFloatPos(v.x, v.y) }) }
        window.addEventListener('resize', onResize)
        return function () {
          alive = false
          clearInterval(timer)
          window.removeEventListener(TEAM_EVT, onTeamChange)
          window.removeEventListener('resize', onResize)
        }
      }, [])

      // 会话 id：常驻的 SessionReporter / TeamPanel 会广播；这里再定时读一次兜底（两个根挂载顺序不定，事件可能错过）。
      react.useEffect(function () {
        const sync = function () {
          const v = sidFromPage()
          if (!v) return
          setSid(function (prev) { return prev === v ? prev : v })
        }
        const onSid = function (e) { const d = (e && e.detail) || {}; if (d.sid) setSid(String(d.sid).replace(/^session-/, '')) }
        window.addEventListener('agiep-sid-known', onSid)
        sync()
        const timer = setInterval(sync, 1500)
        return function () { window.removeEventListener('agiep-sid-known', onSid); clearInterval(timer) }
      }, [])

      // 记忆开关：本地值先顶上（首帧就有状态），后端值随后覆盖；改的时候三处一起写。
      react.useEffect(function () {
        let alive = true
        fetch(memUrl(sid), { headers: { accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : null })
          .then(function (j) { if (alive && j && j.ok && typeof j.on === 'boolean') setMemOn(j.on) })
          .catch(function () { /* 没接上就用本地值 */ })
        const onEvt = function (e) { const d = (e && e.detail) || {}; if (!d.sid || d.sid === sid) setMemOn(d.on === true) }
        window.addEventListener(MEM_EVT, onEvt)
        return function () { alive = false; window.removeEventListener(MEM_EVT, onEvt) }
      }, [sid])

      const toggleMem = function () {
        const v = !memOn
        setMemOn(v); memWriteLocal(sid, v); memPost(sid, v)
        try { window.dispatchEvent(new CustomEvent(MEM_EVT, { detail: { sid: sid, on: v } })) } catch (e) { /* 老宿主 */ }
      }

      // 头部那行「记忆 · N 条」：只在没团队时用，拿不到就不写数字，不编。
      react.useEffect(function () {
        let alive = true
        fetch(memUrl(sid), { headers: { accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : null })
          .then(function (j) { if (alive && j && j.ok) setMemInfo({ count: (j.count == null ? null : j.count) }) })
          .catch(function () { /* 拿不到就当没有 */ })
        return function () { alive = false }
      }, [sid])

      // 别在 teams 轮询更新时把用户正在看的记忆页顶回团队页：旧代码在这里 setView('auto')，
      // 15 秒一拍的 teams 新数组每次都触发它，用户点记忆后最多 15 秒就被强行跳走（2026-12-18 用户报）。


      // 开面板时：Esc 收起；点面板外面也收起（点球不算外面——球自己负责开/收）
      // 面板里有没发出去的补话草稿时，不直接关：在鼠标位置弹一张确认卡，默认停在「继续编辑」。
      const hasDraft = function () {
        try {
          const nodes = document.querySelectorAll('.agiep-saypop textarea, .agiep-saypop input')
          for (let i = 0; i < nodes.length; i++) if (String(nodes[i].value || '').trim()) return true
        } catch (e) { /* 查不到就当没有草稿 */ }
        return false
      }
      react.useEffect(function () {
        if (!open) return undefined
        const onKey = function (e) {
          if (e.key !== 'Escape') return
          if (askClose) { setAskClose(null); return }   // Esc 先关确认卡，等于「继续编辑」
          setOpen(false)
        }
        // 用捕获阶段：面板里任何一层 stopPropagation 都拦不住这道（否则点在某些控件上关不掉）
        const onDown = function (e) {
          const t = e.target
          if (!t || typeof t.closest !== 'function') return
          if (t.closest('.agiep-float-win')) return          // 面板本体
          if (t.closest('.agiep-float-ball')) return         // 球：开/收交给它自己
          if (t.closest('.agiep-pop')) return                // 成员卡上的浮层（portal 到 body，DOM 上在面板外）
          if (t.closest('.agiep-pc')) return                 // 删除记忆确认浮层（portal 到 body）：点它会先把面板关了，删不掉
          if (t.closest('.agiep-tip')) return                // 悬停提示卡
          if (t.closest('.agiep-confirm')) return            // 关闭确认卡自己
          if (t.closest('.agiep-model-menu')) return          // 模型列表（portal 到 body，比浮窗高一层）
          if (hasDraft()) { setAskClose({ x: e.clientX, y: e.clientY }); return }
          setOpen(false)
        }
        document.addEventListener('keydown', onKey)
        document.addEventListener('pointerdown', onDown, true)
        return function () {
          document.removeEventListener('keydown', onKey)
          document.removeEventListener('pointerdown', onDown, true)
        }
      }, [open, askClose])

      // 球的状态/红点按「本对话所属团队」算；不属于任何团队时才退回第一个队（旧行为）。
      // 头部标题另外用 shown（当前正在看的队），两者不能混。
      const mineTeams = (teams || []).filter(function (t) { return !!(sid && (t.members || []).some(function (m) { return String((m && m.sessionId) || '').replace(/^session-/, '') === sid })) })
      const boundTeam = mineTeams[0] || null
      const team = boundTeam || (teams && teams.length ? teams[0] : null)
      const members = (team && team.members) || []
      const live = members.filter(function (m) { return m.session && m.session.running }).length
      // 气泡默认是单栏记忆页；头部「记忆 / 团队」分段切换进双栏团队面板（没团队时顶部只保留新建入口）
      const noTeam = !teams || !teams.length
      const shownView = view === 'auto' ? 'memory' : view
      const memView = shownView === 'memory'
      // 头部显示「正在看的团队」：全部团队页 / 还没有回调时用中性标题，不能拿第一个队顶上。
      const viewTeam = (shown && shown.id && teams) ? (teams.filter(function (t) { return t.id === shown.id })[0] || null) : null
      const viewMembers = (viewTeam && viewTeam.members) || []
      const viewLive = viewMembers.filter(function (m) { return m.session && m.session.running }).length
      const headTitle = memView ? '记忆'
        : (shown && shown.mode === 'list' ? '全部团队'
          : (viewTeam ? viewTeam.name : (noTeam ? '本会话' : '团队')))
      const headMeta = memView
        ? (memOn ? (memInfo && memInfo.count !== null && memInfo.count !== undefined ? '共 ' + memInfo.count + ' 条' : '') : '已暂停')
        : (shown && shown.mode === 'list'
          ? (teams && teams.length ? teams.length + ' 个团队' : '')
          : (viewTeam ? (viewMembers.length ? (viewMembers.length + ' 人' + (viewLive ? ' · ' + viewLive + ' 在跑' : '')) : '') : ''))
      const headColor = (viewTeam && viewTeam.tag && viewTeam.tag.color) || '#2563eb'
      const boardRows = (team && team.tasks) || []
      const countSt = function (st) { return boardRows.filter(function (x) { return x && x.status === st }).length }
      // 气泡上只挂一个点：按「最该被处理」的顺序挑一个（打回 > 待审议 > 进行中 > 在跑），
      // 里面不写数字、不留文字，颜色就是全部信息，具体几条放 title 里。
      const statCandidates = [
        { k: 'rejected', n: countSt('rejected'), c: '#dc2626', label: '打回' },
        { k: 'review', n: (team && team.reviewCount) || countSt('review'), c: '#d97706', label: '待审议' },
        { k: 'doing', n: countSt('doing'), c: '#2563eb', label: '进行中' },
        { k: 'live', n: live, c: '#22c55e', label: '在跑' },
      ]
      const topDot = statCandidates.filter(function (x) { return x.n > 0 })[0] || null

      // 红点只是「有新活等你处理」的提示：打开面板就记为看过，关掉后只有新的打回/待审议/进行中才会再冒出来。
      // 「在跑」不算待办，不进签名——否则成员每一次开工都会把红点顶回来，变成噪音。
      const dotSig = statCandidates.slice(0, 3).map(function (x) { return x.k + x.n }).join('.') + '|' + members.length
      const [seenMap, setSeenMap] = react.useState(function () {
        const v = readFloatLS('agiep-float-seen', null)
        return v && typeof v === 'object' ? v : {}
      })
      const seenSig = (team && seenMap[team.id]) || ''
      const showPin = !!topDot && !open && seenSig !== dotSig
      react.useEffect(function () {
        if (!open || !team) return
        if (seenMap[team.id] === dotSig) return
        const next = Object.assign({}, seenMap)
        next[team.id] = dotSig
        writeFloatLS('agiep-float-seen', next)
        setSeenMap(next)
      }, [open, team && team.id, dotSig])

      // ── 表情 ──
      // 挑一种情绪：拖拽 > 面板打开 > 待处理的状态点（打回 / 待审议 / 进行中 / 在跑）> 鼠标停留 > 待命。
      // 形状交给 CSS 类（reduced-motion 下也看得出状态），节奏用 WAAPI 只点 DOM、不 setState ——
      // 否则每几秒就把打开着的浮窗整体重渲染一遍（以前眨眼就踩过这个坑）。
      // 状态表情只看「还没点开看过的那颗点」：点进面板看一眼（seenMap 记过）后就回待机，
      // 不然被打回 / 待审议那种表情会一直挂在球上，变成噪声。「在跑」不算待办，保留成常驻的呼吸状态。
      const urgentDot = topDot && topDot.k !== 'live' && !open && seenSig !== dotSig ? topDot : null
      const mood = reaction === 'pat' ? 'pat' : dragging ? 'drag' : (reaction ? reaction : (urgentDot ? urgentDot.k : (live > 0 ? 'live' : (hover ? 'hover' : (resting ? 'perch' : 'idle')))))
      const MOOD_TEXT = { idle: '待命', live: '在跑', doing: '干活中', review: '有待审议', rejected: '有被退回的活', open: '面板已打开', drag: '被拖着', hover: '在张望', perch: '趴着', pat: '被摸摸', cheer: '看它打字' }
      react.useEffect(function () {
        const ball = ballRef.current
        const eyes = { l: eyeL.current, r: eyeR.current }
        const list = [eyes.l, eyes.r].filter(Boolean)
        if (!ball || !list.length || typeof ball.animate !== 'function') return undefined
        const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (reduce) return undefined     // 不要动效时就只剩 CSS 的静态形状，状态照样看得出
        let alive = true
        const anims = []
        const timers = []
        const later = function (fn, ms) { const id = window.setTimeout(function () { if (alive) fn() }, ms); timers.push(id); return id }
        const play = function (frames, opts) { for (const el of list) { try { anims.push(el.animate(frames, opts)) } catch (e) { /* 老宿主没有 WAAPI */ } } }
        const bplay = function (frames, opts) { try { anims.push(ball.animate(frames, opts)) } catch (e) { /* 同上 */ } }
        if (mood === 'idle') {
          // 待命：偶尔左右张望一下，其余时间正常眨眼
          const loopBlink = function () { if (!alive) return; blinkOnce(eyes, blinkModeFor(Math.random())); later(loopBlink, 4200 + Math.round((Math.random() - 0.5) * 1200)) }
          const loopLook = function () {
            if (!alive) return
            const d = Math.random() < 0.5 ? -1 : 1
            play([{ transform: 'translateX(0)' }, { transform: 'translateX(' + d * 1.6 + 'px)' }, { transform: 'translateX(0)' }], { duration: 1600, easing: 'ease-in-out' })
            later(loopLook, 6200 + Math.round(Math.random() * 4000))
          }
          later(loopBlink, 3600)
          later(loopLook, 5200)
        } else if (mood === 'live') {
          // 在跑：眼睛压窄成专注状，球轻微起伏（像在呼吸）；眯眼态不眨眼
          bplay([{ translate: '0 0' }, { translate: '0 -1px' }, { translate: '0 0' }], { duration: 2100, iterations: Infinity, easing: 'ease-in-out' })
        } else if (mood === 'doing') {
          // 干活中：眼睛快速左右扫（读代码那种节奏）；眼睛是眯着的，不眨眼
          play([{ transform: 'translateY(2px) translateX(-1.6px)' }, { transform: 'translateY(2px) translateX(1.6px)' }], { duration: 900, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' })
        } else if (mood === 'review') {
          // 有待审议：眼睛睁大抬起来「等你」，每轮连眨两下，隔一会儿轻轻一蹦
          const loop = function () {
            if (!alive) return
            blinkOnce(eyes, 'sync')
            later(function () { if (alive) blinkOnce(eyes, 'sync') }, 220)
            later(loop, 2600 + Math.round(Math.random() * 800))
          }
          const hop = function () { if (!alive) return; bplay([{ translate: '0 0' }, { translate: '0 -2px' }, { translate: '0 0' }], { duration: 520, easing: 'ease-out' }); later(hop, 3200) }
          later(loop, 1500)
          later(hop, 2400)
        } else if (mood === 'rejected') {
          // 有被退回的活：眼睛压成一条缝、向下看，隔几秒球抖一下（不满意）
          const shake = function () {
            if (!alive) return
            bplay([{ translate: '0 0' }, { translate: '-1.5px 0' }, { translate: '1.5px 0' }, { translate: '-1px 0' }, { translate: '0 0' }], { duration: 420, easing: 'ease-in-out' })
            play([{ transform: 'translateY(1.5px)' }, { transform: 'translateY(2.2px)' }, { transform: 'translateY(1.5px)' }], { duration: 420, easing: 'ease-in-out' })
            later(shake, 3600 + Math.round(Math.random() * 1400))
          }
          later(shake, 1400)
        } else if (mood === 'open') {
          // 面板开着：弯眼笑 + 张嘴笑，偶尔眨一下
          const loop = function () { if (!alive) return; blinkOnce(eyes, 'sync'); later(loop, 4800 + Math.round(Math.random() * 1600)) }
          later(loop, 3600)
        } else if (mood === 'drag') {
          // 拖着：球被捏扁一点，眼睛同时挤扁（形状由 CSS 给），松手在 onBallUp 里回弹
          bplay([{ scale: '1' }, { scale: '1.05 .95' }], { duration: 140, fill: 'forwards', easing: 'ease-out' })
        } else if (mood === 'hover') {
          // 鼠标靠近/停在球上时的「看」交给下面的视线跟随（球心 110px 内），这里不再各挂一份 mousemove
        } else if (mood === 'perch') {
          // 趴在输入框/浮窗上：半睁眼，身体跟着呼吸轻轻起伏；眯眼态不再叠加眨眼
          bplay([{ translate: '0 0' }, { translate: '0 1px' }, { translate: '0 0' }], { duration: 3400, iterations: Infinity, easing: 'ease-in-out' })
        } else if (mood === 'pat') {
          // 被摸摸：开心地往上蹦一下，再落回来
          bplay([{ translate: '0 0' }, { translate: '0 -3px' }, { translate: '0 0' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.25,1)' })
        } else if (mood === 'cheer') {
          // 在输入框里打字：球身不动（用户明确不要晃动），只睁大眼睛亮出高光、轻轻眨眼看着你写
          const loop = function () { if (!alive) return; blinkOnce(eyes, 'sync'); later(loop, 2600 + Math.round(Math.random() * 600)) }
          later(loop, 1700)
        }
        return function () {
          alive = false
          for (const t of timers) window.clearTimeout(t)
          for (const a of anims) { try { a.cancel() } catch (e) { /* 已经停了 */ } }
        }
      }, [mood])

      // 趴在输入框上：位置跟着输入框卡片走（卡片变高/窗口改宽/切对话都能跟上），落点比例存本机。
      react.useEffect(function () {
        if (!perch.on) return undefined
        let alive = true
        let observed = null
        let ro = null
        const apply = function () {
          if (!alive) return
          const ball = ballRef.current
          const card = findComposerCard()
          if (!ball || !card) return
          const cr = card.getBoundingClientRect()
          if (!(cr.width > 0 && cr.height > 0)) return
          const next = perchPos(cr, ball.offsetWidth || 44, ball.offsetHeight || 36, perch.ratio)
          if (!next) return
          setPos(function (prev) { return prev.x === next.x && prev.y === next.y ? prev : next })
        }
        const attach = function () {
          const card = findComposerCard()
          if (!ro || !card || card === observed) return
          observed = card
          ro.disconnect()
          ro.observe(card)
          const conv = typeof card.closest === 'function' ? card.closest('[data-conversation-region="chat"]') : null
          if (conv) ro.observe(conv)
        }
        if (typeof ResizeObserver === 'function') ro = new ResizeObserver(apply)
        attach()
        apply()
        const watch = window.setInterval(function () { attach(); apply() }, 500)
        window.addEventListener('resize', apply)
        return function () {
          alive = false
          window.clearInterval(watch)
          window.removeEventListener('resize', apply)
          if (ro) ro.disconnect()
        }
      }, [perch.on, perch.ratio])

      // 趴在输入框上时：在对话框里打字 → 它睁大眼睛轻轻弹（cheer）；850ms 没再打字就回到趴着/状态表情。
      react.useEffect(function () {
        if (!perch.on) return undefined
        const onType = function (e) {
          const t = e.target
          if (!t || typeof t.closest !== 'function' || !t.closest('[data-composer-card]')) return
          setReaction('cheer')
          if (reactionTimer.current) window.clearTimeout(reactionTimer.current)
          reactionTimer.current = window.setTimeout(function () { setReaction(null); reactionTimer.current = 0 }, 850)
        }
        document.addEventListener('input', onType, true)
        return function () { document.removeEventListener('input', onType, true) }
      }, [perch.on])

      // 浮窗打开后如果盖住了气泡：把气泡挪到浮窗上沿（x 取原坐标），窗口移开/关闭后再回原位置。
      react.useEffect(function () {
        if (!open) { setPanelPerch(function (p) { return p ? null : p }); return undefined }
        if (dragging) return undefined
        const sync = function () {
          const ball = ballRef.current
          const panel = document.querySelector('.agiep-float-win')
          if (!ball || !panel) { setPanelPerch(function (p) { return p ? null : p }); return }
          const pr = panel.getBoundingClientRect()
          if (!(pr.width > 0 && pr.height > 0)) return
          const bw = ball.offsetWidth || 44
          const bh = ball.offsetHeight || 36
          const covers = pos.x < pr.right && pos.x + bw > pr.left && pos.y < pr.bottom && pos.y + bh > pr.top
          if (!covers) { setPanelPerch(function (p) { return p ? null : p }); return }
          const next = panelPerchPos(pr, pos.x, bw, bh)
          if (!next) return
          setPanelPerch(function (p) { return p && p.x === next.x && p.y === next.y ? p : next })
        }
        sync()
        window.addEventListener('resize', sync)
        return function () { window.removeEventListener('resize', sync) }
      }, [open, dragging, pos.x, pos.y, win, size, view])

      // ── 视线跟随：球周围一小圈 ──
      // 鼠标进到球心 110px 以内，眼睛就转过去看，不必踩在球上；出圈（或正压在球心、方向没意义）就回正。
      // 省算力三条：整个窗口只挂一个 passive mousemove；用 rAF 合并成每帧最多算一次（鼠标狂动也只写一次 DOM）；
      // 球的位置缓存 400ms 才重测一次（fixed 定位，滚动页面它也不动），位移取整到 0.1px、值没变就不碰 DOM。
      // 也只动眼睛这一层：不 setState、不改 hover / 聚焦、不挂任何点击 —— 靠近只是「看」，不会变成「点」。
      const EYE_ZONE = 110      // 认「在看」的半径：球心到指针
      const EYE_RAMP = 34       // 最外这一段渐入，跨进圈时不会突然跳一下
      react.useEffect(function () {
        const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
        if (mq && mq.matches) return undefined     // 不要动效时不跟，球和眼睛的静态形状照旧
        let alive = true
        let pending = false
        let raf = 0
        let rect = null
        let rectAt = 0
        let last = ''
        let px = -1e9
        let py = -1e9
        const write = function (tx, ty) {
          const v = tx + 'px,' + ty + 'px'
          if (v === last) return
          const w = eyeWrap.current
          if (!w) { last = ''; return }   // 球还没挂上 / 刚被拆掉：等下一次移动再写
          last = v
          w.style.transform = 'translate(' + v + ')'
        }
        const paint = function () {
          pending = false
          const ball = ballRef.current
          if (!alive || !ball) return
          const now = Date.now()
          if (!rect || now - rectAt > 400) { rectAt = now; rect = ball.getBoundingClientRect() }
          const dx = px - (rect.left + rect.width / 2)
          const dy = py - (rect.top + rect.height / 2)
          const d = Math.sqrt(dx * dx + dy * dy)
          if (!(d <= EYE_ZONE) || d < 6) { write(0, 0); return }
          const ramp = Math.min(1, (EYE_ZONE - d) / EYE_RAMP)
          write(Math.round((dx / d) * 3 * ramp * 10) / 10, Math.round((dy / d) * 2 * ramp * 10) / 10)
        }
        const onMove = function (e) {
          px = e.clientX
          py = e.clientY
          if (pending) return      // 本帧已经排过一次：合并掉，别每像素算一遍
          pending = true
          raf = window.requestAnimationFrame(paint)
        }
        const reset = function () { px = -1e9; py = -1e9; pending = false; write(0, 0) }
        window.addEventListener('mousemove', onMove, { passive: true })
        document.addEventListener('mouseleave', reset)
        window.addEventListener('blur', reset)
        return function () {
          alive = false
          if (raf) window.cancelAnimationFrame(raf)
          window.removeEventListener('mousemove', onMove)
          document.removeEventListener('mouseleave', reset)
          window.removeEventListener('blur', reset)
        }
      }, [])

      // 拖动球：位移不到 4px 当点击（开/收面板），超过才移动；按住 420ms 不动 = 摸摸。
      const onBallDown = function (e) {
        setDragging(true)
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* 老浏览器没有指针捕获 */ }
        const box = e.currentTarget.getBoundingClientRect()
        ballDrag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: (panelPerch || pos).x, oy: (panelPerch || pos).y, w: box.width, h: box.height, moved: false, pat: false }
        if (patTimer.current) window.clearTimeout(patTimer.current)
        patTimer.current = window.setTimeout(function () {
          patTimer.current = 0
          const d = ballDrag.current
          if (!d || d.id !== e.pointerId || d.moved) return
          d.pat = true
          setReaction('pat')
          if (reactionTimer.current) window.clearTimeout(reactionTimer.current)
          reactionTimer.current = window.setTimeout(function () { setReaction(null); reactionTimer.current = 0 }, 1400)
        }, 420)
      }
      const onBallMove = function (e) {
        const d = ballDrag.current
        if (!d || d.id !== e.pointerId) return
        const dx = e.clientX - d.sx, dy = e.clientY - d.sy
        if (!d.moved && Math.abs(dx) + Math.abs(dy) > 4) {
          d.moved = true
          if (patTimer.current) { window.clearTimeout(patTimer.current); patTimer.current = 0 }
          if (reactionTimer.current) { window.clearTimeout(reactionTimer.current); reactionTimer.current = 0 }
          setReaction(null)
          setPanelPerch(null)
          if (perchRef.current.on) setPerch(function (p) { return p.on ? { on: false, ratio: p.ratio } : p })
        }
        if (d.moved) {
          const next = clampFloatPos(d.ox + dx, d.oy + dy, d.w, d.h)
          setPos(next)
          const card = findComposerCard()
          const cr = card && card.getBoundingClientRect()
          const ball = ballRef.current
          const bw = (ball && ball.offsetWidth) || 44
          const bh = (ball && ball.offsetHeight) || 36
          const br = { left: next.x, top: next.y, right: next.x + bw, bottom: next.y + bh, width: bw, height: bh }
          const near = !!(cr && cr.width > 0 && perchRatioAt(br, cr) !== null)
          setNearPerch(function (prev) { return prev === near ? prev : near })
        }
      }
      const onBallUp = function (e) {
        setDragging(false)
        setNearPerch(false)
        if (patTimer.current) { window.clearTimeout(patTimer.current); patTimer.current = 0 }
        const d = ballDrag.current
        ballDrag.current = null
        if (!d) return
        if (!d.moved) {
          if (d.pat) return   // 刚摸摸过：别再当成点击把面板打开
          setOpen(function (v) { return !v }); return
        }
        const dx = e.clientX - d.sx, dy = e.clientY - d.sy
        const finalPos = clampFloatPos(d.ox + dx, d.oy + dy, d.w, d.h)
        const ball = ballRef.current
        const bw = (ball && ball.offsetWidth) || 44
        const bh = (ball && ball.offsetHeight) || 36
        const card = findComposerCard()
        const cr = card && card.getBoundingClientRect()
        const br = { left: finalPos.x, top: finalPos.y, right: finalPos.x + bw, bottom: finalPos.y + bh, width: bw, height: bh }
        const ratio = cr && cr.width > 0 ? perchRatioAt(br, cr) : null
        if (ratio !== null) {
          const rr = Math.round(ratio * 1000) / 1000
          const nextPerch = { on: true, ratio: rr }
          perchRef.current = nextPerch
          setPerch(nextPerch)
          writeFloatLS(FLOAT_PERCH_KEY, nextPerch)
          setPos(perchPos(cr, bw, bh, rr) || finalPos)
        } else {
          const offPerch = { on: false, ratio: perchRef.current.ratio }
          perchRef.current = offPerch
          setPerch(offPerch)
          writeFloatLS(FLOAT_PERCH_KEY, offPerch)
          setPos(finalPos)
          writeFloatLS(FLOAT_POS_KEY, finalPos)
        }
        // 松手回弹：捏扁 → 弹回原样（用 CSS scale 属性，不跟悬停那个 transform 抢）
        try { const b = ballRef.current; if (b && typeof b.animate === 'function') b.animate([{ scale: '1.07 .94' }, { scale: '1' }], { duration: 340, easing: 'cubic-bezier(.2,.8,.25,1)' }) } catch (err) { /* 没有 WAAPI 就算了 */ }
      }
      // 拖动窗口只动窗口，不动球
      const onHeadDown = function (e) {
        if (e.target && e.target.closest && e.target.closest('.agiep-float-x, .agiep-mem, .agiep-float-set, .agiep-float-seg')) return
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* 忽略 */ }
        const el = e.currentTarget.parentElement
        const r = el ? el.getBoundingClientRect() : { left: 0, top: 0, width: 380, height: 300 }
        headDrag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, w: r.width || 380, h: r.height || 300 }
      }
      const onHeadMove = function (e) {
        const d = headDrag.current
        if (!d || d.id !== e.pointerId) return
        const vw = window.innerWidth || 1200, vh = window.innerHeight || 800
        const nx = Math.max(6, Math.min(d.ox + (e.clientX - d.sx), vw - (d.w || 380) - 6))
        const ny = Math.max(6, Math.min(d.oy + (e.clientY - d.sy), vh - (d.h || 300) - 6))
        setWin({ x: nx, y: ny })
      }
      const onHeadUp = function () {
        if (!headDrag.current) return
        headDrag.current = null
        setWin(function (v) { if (v) writeFloatLS(FLOAT_WIN_KEY, v); return v })
      }
      // ── 右下角拖拽改尺寸 ──
      const onRsDown = function (e) {
        e.preventDefault(); e.stopPropagation()
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* 老宿主 */ }
        const el = e.currentTarget.parentElement
        const box = el ? el.getBoundingClientRect() : null
        sizeDrag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, w: box ? box.width : 424, h: box ? box.height : 452, left: box ? box.left : 0, top: box ? box.top : 0 }
      }
      const onRsMove = function (e) {
        const d = sizeDrag.current
        if (!d || d.id !== e.pointerId) return
        const vw = window.innerWidth || 1200, vh = window.innerHeight || 800
        const w = Math.max(360, Math.min(vw - d.left - 6, Math.round(d.w + (e.clientX - d.sx))))
        const h = Math.max(300, Math.min(vh - d.top - 6, Math.round(d.h + (e.clientY - d.sy))))
        setSize({ w: w, h: h })
      }
      const onRsUp = function () {
        if (!sizeDrag.current) return
        sizeDrag.current = null
        setSize(function (v) { if (v) writeFloatLS(FLOAT_SIZE_KEY, v); return v })
      }

      // 团队页低频设置（冲突 / 隔离 / 补话 / 权限 / 全局工具 / 代审 / 暂停 / 删除）收进「⋯」菜单：
      // TeamPanel 传一个「返回当前最新菜单项」的函数上来，菜单点开时现算，避免陈旧闭包。
      const [teamMenu, setTeamMenu] = react.useState(null)
      const [teamActionsFn, setTeamActionsFn] = react.useState(null)
      const onTeamActions = react.useCallback(function (fn) {
        setTeamActionsFn(function () { return typeof fn === 'function' ? fn : null })
      }, [])
      react.useEffect(function () {
        if (!teamMenu) return undefined
        const onDown = function (e) {
          const t = e.target
          if (t && typeof t.closest === 'function' && t.closest('.agiep-team-menu, .agiep-team-menu-btn')) return
          setTeamMenu(null)
        }
        const onKey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); setTeamMenu(null) } }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        return function () {
          document.removeEventListener('pointerdown', onDown, true)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [teamMenu])
      const openTeamMenu = function (e) {
        e.stopPropagation()
        if (teamMenu) { setTeamMenu(null); return }
        const pos = popPos(e.currentTarget, 260)
        setTeamMenu({ left: Math.max(8, Math.min(pos.x - 196, window.innerWidth - 272)), top: Math.max(8, Math.min(pos.y, window.innerHeight - 350)) })
      }
      const switchView = function (next) { setView(next); setTeamMenu(null) }

      // 齿轮：宿主 0.3 的 settings.notice 是单槽，常被内置账号通知占用；同优先级注册会让整个插件同步失败。
      // 不抢槽：通过 sidebar.settings 的 shell store 调 openSection 直达「智能体Pro」；
      // 宿主不提供这条内部路径时才退回指路提示。
      const openHostSettings = function (e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
        setOpen(false)
        if (window.__agiepOpenHostSettings && window.__agiepOpenHostSettings(SECTION_ID)) return
        agiepToast('请从宿主左下角入口打开「设置」→「智能体Pro」')
      }

      // 球是常驻入口：一个团队都没有也挂着 —— 点开就是「还没有团队 + 新建团队」那张卡。
      // 以前「没团队就不占屏幕」把球收掉，用户既看不见入口，也分不清是设计还是坏了。
      // 顺带：根里始终有球，自愈守护不会把「没团队」误判成「树被卸掉了」。
      const shownPos = panelPerch || pos
      return h('div', { className: 'agiep-float' },
        h('button', {
          type: 'button',
          ref: ballRef,
          className: 'agiep-float-ball' + (hover ? ' is-hover' : '') + (open ? ' is-open' : '') + (resting ? ' is-perched' : '') + (nearPerch ? ' will-perch' : '') + ' mood-' + mood,
          style: { left: shownPos.x + 'px', top: shownPos.y + 'px' },
          'aria-label': (team ? ('团队：' + team.name + '，' + members.length + ' 人' + (live ? '，' + live + ' 在跑' : '')) : '还没有团队，点开可以新建') + '；点开团队面板，可拖动，拖到输入框上沿会趴着，按住可摸摸；表情：' + (MOOD_TEXT[mood] || '待命'),
          onMouseEnter: function () { setHover(true) },
          onMouseLeave: function () { setHover(false) },
          onPointerDown: onBallDown,
          onPointerMove: onBallMove,
          onPointerUp: onBallUp,
          onPointerCancel: onBallUp,
          onKeyDown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(function (v) { return !v }) } },
        },
          h('span', { ref: eyeWrap, className: 'agiep-eyes', 'aria-hidden': 'true' },
            h('span', { ref: eyeL, className: 'agiep-eye agiep-eye-l' }),
            h('span', { ref: eyeR, className: 'agiep-eye agiep-eye-r' }),
            // 嘴/腮红跟眼睛放在同一层：视线跟随只动这个容器，脸是一起转的；幅度仍由下面的 ±3/±2px 夹住
            h('span', { className: 'agiep-face', 'aria-hidden': 'true' },
              h('span', { className: 'agiep-blush agiep-blush-l' }),
              h('span', { className: 'agiep-blush agiep-blush-r' }),
              h('svg', { className: 'agiep-mouth', viewBox: '0 0 16 10', width: 14, height: 9 },
                h('path', { d: MOUTH_PATH[mood] || MOUTH_PATH.idle,
                  fill: mood === 'open' ? 'var(--agiep-mouth)' : 'none',
                  stroke: 'var(--agiep-mouth)', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' })))),
          showPin
            ? h('span', { className: 'agiep-float-pin', title: topDot.label + ' ' + topDot.n + ' 条', style: { background: topDot.c } })
            : null),
        open
          ? h('div', { className: 'agiep-float-win', style: floatWinGeom(win, memView
                  ? (size ? { width: size.w, height: size.h } : { width: 440, height: 560 })
                  : (size && size.w >= 640 ? { width: Math.min(880, size.w), height: Math.max(480, size.h) } : { width: 880, height: 640 }), pos), role: 'dialog', 'aria-modal': 'false', 'aria-label': memView ? '记忆面板' : '团队面板' },
              h('div', { className: 'agiep-float-head', onPointerDown: onHeadDown, onPointerMove: onHeadMove, onPointerUp: onHeadUp, onPointerCancel: onHeadUp },
                h('div', { className: 'agiep-float-seg' },
                  h('span', { className: 'agiep-seg agiep-seg-head', role: 'group', 'aria-label': '面板视图' },
                    h('span', { className: 'agiep-seg-ind', 'aria-hidden': 'true',
                      style: memView ? { left: '3px', width: 'calc(50% - 3px)' } : { left: '50%', width: 'calc(50% - 3px)' } }),
                    h('button', { type: 'button', className: 'agiep-seg-opt' + (memView ? ' on' : ''), 'aria-pressed': memView ? 'true' : 'false',
                      onClick: function (e) { e.stopPropagation(); switchView('memory') } }, '记忆'),
                    h('button', { type: 'button', className: 'agiep-seg-opt' + (!memView ? ' on' : ''), 'aria-pressed': !memView ? 'true' : 'false',
                      onClick: function (e) { e.stopPropagation(); switchView('team') } }, '团队'))),
                memView ? null : h('span', { className: 'agiep-float-title' }, headTitle),
                h('span', { className: 'agiep-float-meta' }, headMeta),
                memView
                  ? h('div', { className: 'agiep-mem' + (memOn ? '' : ' off'), role: 'switch', tabIndex: 0,
                      'aria-checked': memOn ? 'true' : 'false', 'aria-label': '本会话记忆召回：' + (memOn ? '开' : '关'),
                      title: '本会话记忆召回：' + (memOn ? '开（点击暂停）' : '关（点击开启）'),
                      onClick: function (e) { e.stopPropagation(); toggleMem() },
                      onKeyDown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleMem() } } },
                      h('span', { className: 'agiep-mem-label' }, '召回'),
                      h('span', { className: 'agiep-mem-sw' }))
                  : h('span', { className: 'agiep-mem-state-pill' + (memOn ? '' : ' off'), role: 'switch', tabIndex: 0,
                      'aria-checked': memOn ? 'true' : 'false', 'aria-label': '本会话记忆召回：' + (memOn ? '开' : '关'),
                      title: '本会话记忆召回：' + (memOn ? '开（点击暂停）' : '关（点击开启）'),
                      onClick: function (e) { e.stopPropagation(); toggleMem() },
                      onKeyDown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleMem() } } },
                      h('i', { className: 'agiep-mem-led' + (memOn ? '' : ' off'), 'aria-hidden': 'true' }), '记忆 ' + (memOn ? '开' : '关')),
                (!memView && teamActionsFn)
                  ? h('button', { type: 'button', className: 'agiep-float-set agiep-team-menu-btn' + (teamMenu ? ' is-on' : ''), title: '团队设置与操作', 'aria-label': '团队设置与操作',
                      'aria-haspopup': 'menu', 'aria-expanded': teamMenu ? 'true' : 'false',
                      onClick: openTeamMenu }, '⋯')
                  : null,
                h('button', { type: 'button', className: 'agiep-float-set', title: '打开插件设置页（设置 → 智能体Pro）', 'aria-label': '打开插件设置页',
                  onClick: openHostSettings }, ICON_SLIDERS),
                h('button', { type: 'button', className: 'agiep-float-x', title: '收起（Esc）', 'aria-label': memView ? '收起记忆面板' : '收起团队面板',
                  onClick: function () { setOpen(false) } }, '✕')),
              h('div', { className: 'agiep-float-body' + (memView ? ' agiep-float-body-mem' : '') },
                memView
                  ? h('div', { className: 'agiep-mem-wrap' },
                      // 有团队时头部「团队」分段就是入口，这里不再重复一行队名/去团队面板；没团队时保留新建入口
                      noTeam
                        ? h('div', { className: 'agiep-mem-topbar' },
                            h('span', { className: 'agiep-mem-topbar-t' }, '本机还没有团队'),
                            h('button', { type: 'button', className: 'agiep-mem-new', title: '新建团队',
                              onClick: function () { setCreateTick(function (v) { return v + 1 }); switchView('team') } },
                              h('span', { className: 'agiep-mem-new-plus', 'aria-hidden': 'true' }, '+'), '新建团队'))
                        : null,
                      !hintSeen ? h('div', { className: 'agiep-mem-guide', role: 'note' },
                        h('span', null, '上方可切到「团队」页，「召回」开关只管本对话。'),
                        h('button', { type: 'button', onClick: dismissHint, 'aria-label': '知道了，不再提示' }, '知道了')) : null,
                      h('div', { className: 'agiep-mem-scroll' }, h(MemoryPane, { sid: sid, inFloat: true })))
                  : h(TeamPanelSafe, { embedded: true, createTick: createTick, onTeamView: onTeamView, onTeamActions: onTeamActions })),
              h('div', { className: 'agiep-float-rs', role: 'separator', 'aria-label': '拖动右下角调整面板大小',
                  onPointerDown: onRsDown, onPointerMove: onRsMove, onPointerUp: onRsUp, onPointerCancel: onRsUp }))
          : null,
        teamMenu && teamActionsFn
          ? h(Portal, null, h('div', { className: 'agiep-pop agiep-team-menu', role: 'menu', 'aria-label': '团队设置与操作',
              style: { left: teamMenu.left + 'px', top: teamMenu.top + 'px' } },
              teamActionsFn().map(function (a, i) {
                if (a.sep) return h('div', { key: 'sep' + i, className: 'agiep-team-menu-sep', role: 'separator' })
                return h('button', { key: a.label || i, type: 'button', role: 'menuitem',
                  className: 'agiep-team-menu-item' + (a.danger ? ' danger' : '') + (a.active ? ' is-on' : ''),
                  onClick: function () { setTeamMenu(null); if (typeof a.run === 'function') a.run() } },
                  h('span', { className: 'agiep-team-menu-l' }, a.label),
                  a.value ? h('span', { className: 'agiep-team-menu-v' }, a.value) : null)
              })))
          : null,
        // 关闭确认卡：贴着点击位置弹出，右（默认）按钮是「继续编辑」，所以 Enter / Esc 都不会丢掉草稿。
        askClose
          ? h('div', { className: 'agiep-confirm', role: 'alertdialog', 'aria-label': '关闭团队面板确认',
              style: (function () {
                const cw = 268, ch = 104
                const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
                const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
                return { left: Math.max(8, Math.min(askClose.x - 16, vw - cw - 8)) + 'px',
                  top: Math.max(8, Math.min(askClose.y + 12, vh - ch - 8)) + 'px' }
              })() },
              h('div', { className: 'agiep-confirm-t' }, '面板里还有没发出去的补话，收起来就没了。'),
              h('div', { className: 'agiep-confirm-b' },
                h('button', { type: 'button', className: 'agiep-confirm-danger',
                  onClick: function () { setAskClose(null); setOpen(false) } }, '丢弃并关闭'),
                h('button', { type: 'button', className: 'agiep-confirm-primary', autoFocus: true,
                  ref: function (el) { if (el) { try { el.focus() } catch (e) { /* 老浏览器 */ } } },
                  onClick: function () { setAskClose(null) } }, '继续编辑')))
          : null)
    }

    const UI_LS = 'agiep-ui'
    /** 设置页保存时把两个显示开关抄一份到本机：HMR 重载会重跑 apply，那时 config 还是旧值，靠这份对得上。 */
    function readUiLs() {
      try { const raw = window.localStorage.getItem(UI_LS); return raw ? JSON.parse(raw) : null } catch (e) { return null }
    }
    function writeUiLs(v) {
      try { window.localStorage.setItem(UI_LS, JSON.stringify(v)) } catch (e) { /* 存不上就只按 config */ }
    }
    const SETTAB_LS = 'agiep-set-tab'
    // 设置页页签：顺序与中文标签只留这一份；滑块白框与按钮渲染都按同一份表，别在两处各写一套
    const SET_TAB_DEFS = [['general', '基础与记忆'], ['tone', '说话风格'], ['tools', '工具加载']]
    const SET_TABS = SET_TAB_DEFS.map(function (x) { return x[0] })
    // 「基础与记忆」里的可折叠子块（顺序 = 快速索引顺序 = 页内从上到下的顺序）
    const SET_SUB_DEFS = [['basic', '基础设置'], ['memory', '检索与记忆'], ['vector-store', '向量库'], ['vector-model', '向量模型'], ['download', '下载与网络']]
    const SET_LEGACY_TAB = { store: 'general', model: 'general', search: 'general', down: 'general', ui: 'general', tone: 'tone', tools: 'tools' }
    const SET_LEGACY_SUB = { store: 'vector-store', model: 'vector-model', search: 'memory', down: 'download', ui: 'basic' }
    const SET_OPEN_LS = 'agiep-set-open'
    /** 旧页签（向量库 / 向量模型 / 检索与记忆 / 下载 / 显示）统一映射到合并后的「基础与记忆」，已合法的 id 原样返回。 */
    function resolveSetTab(saved) {
      const raw = String(saved || '')
      const mapped = SET_LEGACY_TAB[raw] || raw
      return SET_TABS.indexOf(mapped) >= 0 ? mapped : 'general'
    }
    function setSubDefaults() {
      return { basic: true, memory: true, 'vector-store': false, 'vector-model': false, download: false }
    }
    /** 只收白名单子块键、布尔归一：脏的 localStorage 不会把子块全弄没或弄成字符串 'false' 真值。 */
    function normalizeSetOpen(raw) {
      const out = setSubDefaults()
      if (!raw || typeof raw !== 'object') return out
      for (const k of Object.keys(out)) {
        if (Object.prototype.hasOwnProperty.call(raw, k)) out[k] = raw[k] === true || raw[k] === 'true'
      }
      return out
    }
    /**
     * 当前高亮子块：最后一个顶部越过触发线（吸顶页头下方 lineY 处）的子块。
     * 最后一块滚不到顶的问题不靠这里硬改结果，而由底部补白把可滚高度补足——所见位置与高亮永远一致。
     */
    function pickActiveSub(tops, scrollTop, lineY, ids) {
      if (!ids || !ids.length) return ''
      let cur = ids[0]
      for (let i = 0; i < ids.length; i++) {
        if (tops[i] != null && tops[i] <= scrollTop + lineY) cur = ids[i]
      }
      return cur
    }
    function readSetOpenLs() {
      try { const raw = window.localStorage.getItem(SET_OPEN_LS); return raw ? JSON.parse(raw) : null } catch (e) { return null }
    }
    function writeSetOpenLs(v) {
      try { window.localStorage.setItem(SET_OPEN_LS, JSON.stringify(v)) } catch (e) { /* 记不住就只在本页生效 */ }
    }
    // 字段说明表：中文名 + 一句人话。设置页不再裸列英文键名；分组口径按语义分——
    //   「存/模型」（向量库、向量模型）、「查什么+留什么」（检索与记忆）；团队建队默认值不在这里，在气泡团队面板。
    // 这里只登记「设置页上要露出来」的字段；团队相关的那几个在气泡的「建队默认值」卡里，不占设置页页签。
    const SET_FIELD_META = {
      builtinDir: ['自带模型目录', '「自带（进程内）」时的模型文件放在哪（onnx 与词表都在里面）；换模型改这里，改完点「检查」确认装齐'],
      recallCache: ['重复查询缓存', '同一会话里同一个问题再问一次，直接复用上次结果：embed 与向量搜索两次远程都省掉'],
      recallCacheTtlSec: ['缓存保留多久（秒）', '超过这个时间就重新查一次；600 = 10 分钟'],
      rerankTrigger: ['什么时候触发重排', '拿不准 = 命中少、分数低、或问题要跨条对比；always = 每次查完都排一遍'],
      rerankCosTop1: ['分数低于多少算拿不准', '最相关那条的余弦低于它就触发重排；0.6 起步'],
      rerankMinHits: ['有效命中少于几条算拿不准', '过滤后剩下的候选不足这个数才重排；3 = 三条以下'],
      rerankPool: ['送进重排的条数', '最多拿多少条候选去重排；越大越慢也越贵，20 条以内够用'],
    };
    /** 刷新页面后回到原来那一页：不然改完栏目开关一点刷新就被踢回「向量库」，还得再点回来。 */
    function readSetTab() {
      try { return window.localStorage.getItem(SETTAB_LS) || '' } catch (e) { return '' }
    }
    function writeSetTab(v) {
      try { window.localStorage.setItem(SETTAB_LS, String(v || '')) } catch (e) { /* 记不住就回第一页 */ }
    }
    /** 取值顺序：本机显式选择 > profile 配置 > 默认开。volatile 字段在宿主里是访问器，先解包。 */
    function resolveUiFlags(config) {
      const unwrap = function (v) { return (v && typeof v === 'object' && typeof v.get === 'function') ? v.get() : v }
      const saved = readUiLs() || {}
      const pick = function (k) {
        if (saved[k] === true || saved[k] === false) return saved[k]
        const c = (config && typeof config === 'object') ? unwrap(config[k]) : undefined
        return c === false ? false : true
      }
      return { floatBall: pick('floatBall'), teamTab: pick('teamTab') }
    }

    /** 把悬浮球挂到 body 上：它不属于任何 slot，所以要自己建一个 React 根。 */
    function mountTeamFloat() {
      if (window.__agiepFloatMounted) return
      const createRoot = (reactDomClient && reactDomClient.createRoot) || (reactDom && reactDom.createRoot)
      if (typeof createRoot !== 'function') return
      const el = document.createElement('div')
      el.id = 'agiep-float-root'
      el.setAttribute('data-agiep-float', 'root')
      document.body.appendChild(el)
      try {
        const root = createRoot(el)
        root.render(h(FloatTreeBoundary, null, h(TeamFloat)))
        window.__agiepFloatRoot = root
        window.__agiepFloatMounted = true
        // 自愈守护：根被宿主重渲染 / 异常卸掉后自己重建，别让球永久消失
        if (!window.__agiepFloatWatch) {
          window.__agiepFloatWatch = setInterval(function () { try { ensureFloatRoot() } catch (e) { /* 下一拍再试 */ } }, 3000)
        }
      } catch (e) { /* 挂不上就不挂，面板里还有原入口 */ }
    }
    /** 收掉悬浮球（设置里关掉「悬浮气泡」时用）。 */
    function unmountTeamFloat() {
      try { if (window.__agiepFloatRoot) window.__agiepFloatRoot.unmount() } catch (e) { /* 已经没了 */ }
      window.__agiepFloatRoot = null
      try {
        const el = document.querySelector('[data-agiep-float="root"]')
        if (el) el.remove()
      } catch (e) { /* 拿不到就当没挂 */ }
      window.__agiepFloatMounted = false
    }
    /** 设置页翻开关时即时生效，不用等刷新。 */
    window.__agiepUiSetFloat = function (on) {
      if (window.__agiepUi) window.__agiepUi.floatBall = !!on
      if (on) mountTeamFloat(); else unmountTeamFloat()
    }
    /** 浮空树的最外层兜底：球本身的渲染万一抛错，也不能让整棵根被 React 卸掉 —— 那样球和面板就永久没了。 */
    class FloatTreeBoundary extends react.Component {
      constructor(props) { super(props); this.state = { err: null } }
      static getDerivedStateFromError(err) { return { err: String((err && err.message) || err) } }
      componentDidCatch(err) {
        try { console.error('[agiep-2048] 悬浮球渲染出错（已拦住，球还在）', err) } catch (e) { /* 控制台不能写就算了 */ }
      }
      render() {
        if (!this.state.err) return this.props.children || null
        const brief = String(this.state.err).split('\n')[0].slice(0, 120)
        const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
        const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
        return h('div', { className: 'agiep-float' },
          h('button', { type: 'button', className: 'agiep-float-ball mood-idle',
            style: { left: Math.max(6, vw - 60) + 'px', top: Math.max(6, vh - 90) + 'px' },
            title: '气泡渲染出错：' + brief,
            'aria-label': '气泡渲染出错：' + brief },
            h('span', { className: 'agiep-eye agiep-eye-l', 'aria-hidden': 'true' }),
            h('span', { className: 'agiep-eye agiep-eye-r', 'aria-hidden': 'true' })))
      }
    }
    /** 自愈：宿主重渲染 / React 卸树 / 根节点被删 —— 标志位还立着的话球就再也回不来。
     *  每 3 秒核对一次根还在不在、里面还有没有内容，不对就原地重建（设置里关掉气泡时不重建）。 */
    function ensureFloatRoot() {
      const ui = window.__agiepUi
      if (ui && ui.floatBall === false) return
      if (!window.__agiepFloatMounted) { mountTeamFloat(); return }
      const el = document.getElementById('agiep-float-root')
      if (el && el.firstChild) return
      try { if (window.__agiepFloatRoot) window.__agiepFloatRoot.unmount() } catch (e) { /* 已经没了 */ }
      if (el) { try { el.remove() } catch (e) { /* 忽略 */ } }
      window.__agiepFloatRoot = null
      window.__agiepFloatMounted = false
      mountTeamFloat()
    }

    /** 记录「用户自己点了团队 tab」——宿主默认落在团队页时没有这次点击，两者要区分开。
     *  用 window 上的单例锁，HMR 重新求值也不会重复挂。 */
    function installTeamTabClickWatch(showFloat) {
      // 悬浮球：挂在 body 上常驻，点开就是团队面板（不占主区域）；关掉就不挂
      if (showFloat !== false) mountTeamFloat()
      if (window.__agiepTabClickWatch) return
      window.__agiepTabClickWatch = true
      document.addEventListener('click', function (e) {
        try {
          const el = e.target && e.target.closest ? e.target.closest('[role="tab"], button, li, a') : null
          if (!el) return
          const t = (el.textContent || '').trim()
          if (t === '团队' || t.indexOf('团队') === 0) window.__agiepTeamTabClickAt = Date.now()
        } catch { /* 拿不到就别记 */ }
      }, true)
    }

    /** 团队标签：有符号就画彩色方块+字，没符号就画纯色小方块。侧栏用同一套 tag，颜色对得上。 */
    function TeamTag(props) {
      const sym = String((props.tag && props.tag.symbol) || '').trim()
      const color = (props.tag && props.tag.color) || '#2563eb'
      const size = props.size || 18
      const title = sym ? ('团队标签「' + sym + '」· ' + color) : ('团队颜色 · ' + color)
      if (sym) {
        return h('span', {
          title: title,
          style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: size + 'px', height: size + 'px',
            padding: '0 4px', borderRadius: '5px', background: color, color: '#fff',
            fontSize: Math.max(9, size - 7) + 'px', fontWeight: 700, lineHeight: '1', flex: '0 0 auto' },
        }, sym)
      }
      return h('span', {
        title: title,
        style: { width: (size - 4) + 'px', height: (size - 4) + 'px', borderRadius: '4px', background: color,
          display: 'inline-block', flex: '0 0 auto' },
      })
    }


    // ── 成员卡（ds-bot 式密度：两行文字 + 右侧三个 28px 圆钮，不再一层层堆块）──

    function fmtK(n) {
      const v = Number(n) || 0
      return v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : String(Math.round(v))
    }

    /** 模型缩写：家族首字母 + 版本首位数字（deepseek-v4.1 → D4，glm-5.3 → G5，kimi-k3 → K3）。 */
    function modelAbbrev(modelInfo, fallback) {
      const name = String((modelInfo && (modelInfo.model || modelInfo.name)) || fallback || '').trim()
      if (!name) return '—'
      const core = name.split('/').pop().toLowerCase()
      const letter = (core.match(/[a-z]/) || [])[0]
      if (!letter) return '—'
      const digit = (core.match(/\d/) || [])[0]
      if (digit) return letter.toUpperCase() + digit
      const second = (core.match(/[a-z]/g) || [])[1] || ''
      return (letter + second).toUpperCase()
    }

    /** 浮层落点：贴按钮下沿，右侧不越窗口。 */
    function popPos(el, width) {
      let r = { left: 12, bottom: 12 }
      try { r = el.getBoundingClientRect() } catch (e) { /* 拿不到就贴左上 */ }
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      const left = Math.max(8, Math.min(r.left, vw - (width || 220) - 10))
      return { x: Math.round(left), y: Math.round(r.bottom + 6) }
    }

    /** 28px 圆钮外壳：三个按钮共用尺寸、悬停与无障碍标签。 */
    // 注意：压力环有自己的样式化浮层，不能再挂原生 title——否则鼠标停久会同时冒出
    // 「自绘白卡」+「系统灰提示」，就是用户看到的两种悬浮窗。
    function RoundBtn(props) {
      return h('button', {
        type: 'button',
        className: 'agiep-mbtn' + (props.className ? ' ' + props.className : ''),
        title: props.title || undefined,
        'aria-label': props.label || props.title,
        'aria-expanded': props.expanded ? 'true' : undefined,
        onClick: props.onClick,
        onMouseEnter: props.onMouseEnter,
        onMouseLeave: props.onMouseLeave,
        onFocus: props.onMouseEnter,
        onBlur: props.onMouseLeave,
      }, props.children)
    }

    /** 上下文窗口占用环：弧长和环心两位整数都按占用比例来（无数据则显示 –）。 */
    function ContextRing(props) {
      const p = props.pressure
      const pct = props.percent
      const C = 2 * Math.PI * 11.5
      const has = pct !== null && pct !== undefined
      const color = !has ? 'var(--dsw-alias-label-tertiary, #9ca3af)'
        : p.level === 'over' ? '#dc2626' : p.level === 'near' ? '#ea580c'
          : p.level === 'watch' ? '#d97706' : 'var(--agiep-accent, #2563eb)'
      const label = has
        ? ('上下文窗口占用 ' + pct + '%：' + fmtK(p.tokens) + ' / ' + fmtK(p.contextWindow) + ' tokens'
          + (p.estimated ? '（按字符粗估）' : ''))
        : '还没有上下文占用数据（会话还没产生用量记录）'
      // 只给 aria-label：视觉提示已由自绘浮层承担，原生 title 会变出第二个悬浮窗
      return h(RoundBtn, { label: label, onClick: props.onClick, onMouseEnter: props.onEnter, onMouseLeave: props.onLeave },
        h('svg', { width: 28, height: 28, viewBox: '0 0 28 28', 'aria-hidden': 'true',
          style: { display: 'block', transform: 'rotate(-90deg)' } },
          h('circle', { cx: 14, cy: 14, r: 11.5, fill: 'none', stroke: 'color-mix(in srgb, currentColor 16%, transparent)', strokeWidth: 2.5 }),
          h('circle', { cx: 14, cy: 14, r: 11.5, fill: 'none', stroke: color, strokeWidth: 2.5, strokeLinecap: 'round',
            strokeDasharray: (((has ? pct : 0) / 100) * C).toFixed(2) + ' ' + C.toFixed(2),
            style: { transition: 'stroke-dasharray .45s cubic-bezier(.2,.8,.25,1)' } })),
        h('span', { className: 'agiep-mbtn-num', style: { color: color } }, has ? String(pct).padStart(2, '0') : '–'))
    }

    const SAY_ICON = h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true', style: { display: 'block' } },
      h('path', { d: 'M2 3.3C2 2.58 2.58 2 3.3 2h9.4c.72 0 1.3.58 1.3 1.3v5.9c0 .72-.58 1.3-1.3 1.3H6.6l-2.8 2.5c-.4.36-1.1.08-1.1-.46V3.3Z', fill: 'currentColor' }))

    /** 用量浮层：只放累计 token / 缓存命中 / 轮数·步数，外加一行小字上下文。 */
    function StatsTip(props) {
      const rows = props.rows || []
      if (!rows.length) return null
      return h(Portal, null, h('div', { className: 'agiep-tip', role: 'tooltip',
        style: { left: props.x + 'px', top: props.y + 'px' } },
        rows.map(function (r, i) {
          return h('div', { key: 'r' + i, className: 'agiep-tip-row' + (r[2] === 'dim' ? ' is-dim' : '') },
            h('span', { className: 'agiep-tip-k' }, r[0]),
            h('span', { className: 'agiep-tip-v' }, r[1]))
        })))
    }

    function MemberCard(props) {
      const m = props.member
      const s = m.session || {}
      const stats = m.stats || null
      /** 环心只放取整后的两位整数（0–100）；没有占用比例返回 null，由环显示 –。 */
      const contextPercent = function (p) {
        if (!p || p.ratio === null || p.ratio === undefined) return null
        const r = Number(p.ratio)
        if (!Number.isFinite(r)) return null
        return Math.max(0, Math.min(100, Math.round(r * 100)))
      }
      const lead = m.isLead === true
      const accent = props.teamColor || '#6366f1'
      const [tip, setTip] = react.useState(null)
      const [say, setSay] = react.useState(null)
      const [menu, setMenu] = react.useState(null)
      const [pickModel, setPickModel] = react.useState(null)

      const role = String(m.role || '?')
      const running = !!s.running
      const paused = !!m.paused
      const stateText = paused ? '已暂停' : running ? '在跑' : '空闲'
      const when = s.lastAt ? ago(s.lastAt) : ''

      react.useEffect(function () {
        if (!say && !menu && !pickModel) return
        const onDown = function (e) {
          const t = e.target
          if (t && t.closest && (t.closest('.agiep-pop') || t.closest('.agiep-mbtn'))) return
          if (document.querySelector && document.querySelector('.agiep-confirm')) return   // 关闭确认还开着：别先把补话浮层收掉，草稿会丢
          setSay(null); setMenu(null); setPickModel(null)
        }
        const onKey = function (e) { if (e.key === 'Escape') { setSay(null); setMenu(null); setPickModel(null) } }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return function () { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
      }, [say, menu, pickModel])

      const board = m.board || null
      const badges = []
      if (paused) badges.push({ k: 'paused', label: '已暂停', n: (board && board.paused) || 0, color: '#6b7280' })
      if (board) {
        if (board.doing) badges.push({ k: 'doing', label: '进行中', n: board.doing, color: '#2563eb' })
        if (board.review) badges.push({ k: 'review', label: '待审议', n: board.review, color: '#d97706' })
        if (board.rejected) badges.push({ k: 'rejected', label: '打回', n: board.rejected, color: '#dc2626' })
        if (board.pending) badges.push({ k: 'pending', label: '待办', n: board.pending, color: '#6b7280' })
      }
      const shown = badges.slice(0, 3)
      const rest = badges.slice(3)

      const metaRows = function () {
        const rows = []
        if (m.preset) rows.push(['预设', m.preset])
        if (s.cwd) rows.push(['目录', s.cwd])
        rows.push(['最后事件', s.lastType || '还没开始'])
        const bb = m.board
        if (bb && bb.total) {
          rows.push(['任务', '做 ' + (bb.doing || 0) + ' · 审 ' + (bb.review || 0) + ' · 办 ' + (bb.pending || 0) + ' · 回 ' + (bb.rejected || 0), 'dim'])
        }
        return rows
      }
      const statsRows = function () {
        const rows = []
        if (stats) {
          rows.push(['累计 token', fmtK(stats.tokens)])
          rows.push(['缓存命中', stats.hitRate === null || stats.hitRate === undefined ? '—' : (Math.round(stats.hitRate * 10) / 10) + '%'])
          rows.push(['轮数 · 步数', stats.turns + ' · ' + stats.steps])
        } else {
          rows.push(['累计 token', '还没读到'])
        }
        const pr = m.pressure
        const pp = contextPercent(pr)
        if (pp !== null) rows.push(['上下文窗口', pp + '% · ' + fmtK(pr.tokens) + ' / ' + fmtK(pr.contextWindow), 'dim'])
        return rows
      }
      const showTip = function (e, rows) {
        const pos = popPos(e.currentTarget, 208)
        setTip({ x: pos.x, y: pos.y, rows: rows })
      }

      const stopMember = function () {
        if (running && !window.confirm('让「' + role + '」停下手上的活？它这一轮会被取消。')) return
        setMenu(null)
        act('stop', { teamId: props.teamId, memberId: m.id })
          .then(function (r) {
            if (r && r.ok === false) { agiepToast(r.error || '停止失败'); return }
            props.onStopped && props.onStopped([m.id])
            props.onSent && props.onSent()
          })
          .catch(function (e) { agiepToast(String((e && e.message) || e)) })
      }
      const changeModel = function (mo) {
        if (!mo) return
        act('model', { teamId: props.teamId, memberId: m.id, provider: mo.provider, model: mo.model, name: mo.name })
          .then(function () { setPickModel(null); props.onSent && props.onSent() })
          .catch(function (e) { agiepToast('换模型失败：' + String((e && e.message) || e)) })
      }
      const unpauseMember = function () {
        act('resume', { teamId: props.teamId, memberId: m.id })
          .then(function (r) {
            if (r && r.ok === false) { agiepToast(r.error || '恢复失败'); return }
            props.onSent && props.onSent()
          })
          .catch(function (e) { agiepToast(String((e && e.message) || e)) })
      }
      const collect = function () {
        setMenu(null)
        act('collect', { teamId: props.teamId, memberId: m.id })
          .then(function () { props.onSent && props.onSent() })
          .catch(function (e) { agiepToast(String((e && e.message) || e)) })
      }
      const mergeBack = function () {
        setMenu(null)
        if (!window.confirm('把「' + role + '」的改动合并回源仓库？源仓库有未提交改动会被拒。')) return
        const done = function () { props.onSent && props.onSent() }
        act('merge', { teamId: props.teamId, memberId: m.id })
          .then(done)
          .catch(function (e) {
            const pl = e && e.payload
            if (pl && pl.conflict) {
              const files = (pl.files || []).join('、') || '(看 git status)'
              if (window.confirm('有冲突：' + files + '\n\n本次合并已回滚，源仓库没变。\n要让它自己解吗？')) {
                act('merge', { teamId: props.teamId, memberId: m.id, onConflict: 'delegate' }).then(done)
                  .catch(function (e2) { agiepToast(String((e2 && e2.message) || e2)) })
                return
              }
              agiepToast('没派：冲突留着，源仓库没变。')
              return
            }
            agiepToast(String((e && e.message) || e))
          })
      }

      return h('div', {
        className: 'agiep-mcard' + (lead ? ' is-lead' : '') + (running ? ' is-run' : ''),
        'data-member': m.id,
        style: { '--agiep-mcard-accent': accent },
      },
        h('div', { className: 'agiep-mav' },
          h('span', { className: 'agiep-mav-t' }, role.slice(0, 1)),
          h('span', { className: 'agiep-mav-dot', style: { background: running ? '#22c55e' : paused ? '#9ca3af' : '#d1d5db' } })),
        h('div', { className: 'agiep-mmain' },
          h('div', { className: 'agiep-mname' },
            h('span', { className: 'agiep-mname-t' }, role),
            lead ? h('span', { className: 'agiep-mlead' }, '负责人') : null,
            m.worktree ? h('span', { className: 'agiep-mwt', role: 'button', tabIndex: 0, 'aria-label': 'worktree 操作：收集改动 / 合并回源仓库', style: { cursor: 'pointer' }, onKeyDown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMenu(menu ? null : popPos(e.currentTarget, 190)) } }, onMouseEnter: function (e) { const rows = [['独立 worktree', m.worktree.branch], ['路径', m.worktree.path]]; if (m.delivery && m.delivery.commits) rows.push(['已收集', m.delivery.commits + ' 提交 · ' + ((m.delivery.files || []).length) + ' 文件']); if (m.delivery && m.delivery.merge) rows.push(['合并', m.delivery.merge.error ? ('上次失败：' + String(m.delivery.merge.error).slice(0, 40)) : ('已合进 ' + (m.delivery.merge.into || '源仓库'))]); rows.push(['点一下', '收集改动 / 合并回源仓库']); showTip(e, rows) }, onMouseLeave: function () { setTip(null) }, onClick: function (e) { setTip(null); setMenu(menu ? null : popPos(e.currentTarget, 190)) } }, '⎇') : null,
            shown.map(function (x) {
              const short = { doing: '做', review: '审', rejected: '退', pending: '待', paused: '停' }[x.k] || x.label
              return h('span', { key: x.k, className: 'agiep-mbadge', title: x.label + ' ' + (x.n || 0) + ' 条', style: { color: x.color, background: 'color-mix(in srgb, ' + x.color + ' 11%, transparent)' } },
                short + ((x.n || 0) > 0 ? ' ' + x.n : ''))
            }),
            rest.length
              ? h('span', { key: 'rest', className: 'agiep-mbadge', title: rest.map(function (x) { return x.label + ' ' + (x.n || 0) }).join('、'), style: { color: 'var(--dsw-alias-label-tertiary, #9ca3af)' } }, '+' + rest.length)
              : null),
          h('div', { className: 'agiep-mstate', onMouseEnter: function (e) { showTip(e, metaRows()) }, onMouseLeave: function () { setTip(null) } },
            h('span', { className: 'agiep-mstate-main' }, stateText),
            when ? h('span', { className: 'agiep-mstate-dim' }, ' · ' + when) : null)),
        h('div', { className: 'agiep-mbtns' },
          h(ContextRing, {
            pressure: m.pressure,
            percent: contextPercent(m.pressure),
            onClick: function (e) { if (tip) { setTip(null); return } showTip(e, statsRows()) },
            onEnter: function (e) { showTip(e, statsRows()) },
            onLeave: function () { setTip(null) },
          }),
          h(RoundBtn, {
            label: '换模型',
            onMouseEnter: function (e) { showTip(e, [['模型', (m.modelInfo ? (m.modelInfo.name || m.modelInfo.model) : '默认')], ['换模型', '点一下从列表里挑']]) },
            onMouseLeave: function () { setTip(null) },
            onClick: function (e) {
              setTip(null)
              if (pickModel) { setPickModel(null); return }
              const r = e.currentTarget.getBoundingClientRect()
              const W = Math.min(440, window.innerWidth - 16)
              let left = r.left - W - 8
              if (left < 8) left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8))
              const H = Math.max(220, Math.min(360, window.innerHeight - 24))
              setPickModel({ left: left, top: Math.max(8, Math.min(r.top + r.height / 2 - H / 2, window.innerHeight - H - 8)), width: W, maxHeight: H })
            },
          }, h('span', { className: 'agiep-mabbr' }, modelAbbrev(m.modelInfo, m.model && m.model.model))),
          h(RoundBtn, {
            label: '补一句话',
            onMouseEnter: function (e) { showTip(e, [['补话', '给「' + role + '」补一句'], ['默认', props.sayMode === 'interrupt' ? '插话（立刻打断）' : '排队（等这轮结束）'], ['浮层里', '可以临时改这一条的发送方式']]) },
            onMouseLeave: function () { setTip(null) },
            onClick: function (e) { setTip(null); setSay(say ? null : popPos(e.currentTarget, 300)) },
          }, SAY_ICON),
          h(RoundBtn, {
            label: paused ? '继续（清掉暂停标记）' : '暂停它',
            onMouseEnter: function (e) {
              showTip(e, paused
                ? [['继续', '清掉暂停标记，之后可以继续派活'], ['谁按的', '面板按钮 = 你本人，不受负责人隔离限制']]
                : [['暂停', running ? '会取消它手上这一轮' : '拦住后续派活'], ['恢复', '再点一下同一个按钮']])
            },
            onMouseLeave: function () { setTip(null) },
            onClick: function () { setTip(null); if (paused) unpauseMember(); else stopMember() },
          }, paused
            ? h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true', style: { display: 'block' } },
                h('path', { d: 'M5.2 3.4v9.2l7.4-4.6z', fill: 'currentColor' }))
            : h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true', style: { display: 'block' } },
                h('rect', { x: 4.2, y: 3.2, width: 2.9, height: 9.6, rx: 1, fill: 'currentColor' }),
                h('rect', { x: 8.9, y: 3.2, width: 2.9, height: 9.6, rx: 1, fill: 'currentColor' })))),
        tip ? h(StatsTip, { x: tip.x, y: tip.y, rows: tip.rows }) : null,
        say
          ? h(Portal, null, h('div', { className: 'agiep-pop agiep-saypop', style: { left: say.x + 'px', top: say.y + 'px' } },
              h('div', { className: 'agiep-pop-h' }, '给「' + role + '」补一句'),
              h(AssignBox, { teamId: props.teamId, memberId: m.id, sayMode: props.sayMode, onSent: props.onSent })))
          : null,
        pickModel
          ? h(Portal, null, h(ModelSelect, {
              autoOpen: true,
              hideTrigger: true,
              menuPos: pickModel,
              models: props.models,
              value: m.model ? Object.assign({}, m.model, { tier: m.modelInfo && m.modelInfo.tier }) : m.model,
              onRefresh: props.onRefresh,
              onChange: changeModel,
              onClose: function () { setPickModel(null) },
            }))
          : null,
        menu
          ? h(Portal, null, h('div', { className: 'agiep-pop agiep-menu', style: { left: menu.x + 'px', top: menu.y + 'px' } },
              // 暂停/继续已经直接摆在卡片按钮上，这个菜单现在只装 worktree 的动作
              m.worktree ? h('button', { type: 'button', className: 'agiep-menu-item', onClick: collect }, '收集改动') : null,
              m.worktree ? h('button', { type: 'button', className: 'agiep-menu-item', onClick: mergeBack }, '合并回源仓库') : null,
              m.delivery && m.delivery.commits
                ? h('div', { className: 'agiep-menu-note' }, m.delivery.commits + ' 提交 · ' + ((m.delivery.files || []).length) + ' 文件')
                : null,
              m.delivery && m.delivery.merge
                ? h('div', { className: 'agiep-menu-note' }, m.delivery.merge.error ? '上次合并失败' : ('已合进 ' + (m.delivery.merge.into || '源仓库')))
                : null))
          : null)
    }
    function AssignBox(props) {
      const [text, setText] = react.useState('')
      const [busy, setBusy] = react.useState(false)
      const [err, setErr] = react.useState(null)
      const [steer, setSteer] = react.useState(props.sayMode === 'interrupt')   // 默认值来自团队设置，单条还能改
      const send = async function () {
        const t = text.trim()
        if (!t || busy) return
        setBusy(true)
        setErr(null)
        try {
          await act('send', { teamId: props.teamId, memberId: props.memberId, text: t, mode: steer ? 'steer' : 'queue' })
          setText('')
          props.onSent && props.onSent()
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }
      return h('div', null,
        h('div', { style: S.inputRow },
          props.leading || null,
          h('input', {
            style: S.input,
            placeholder: '补一句（回车发送）',
            value: text,
            onChange: function (e) { setText(e.target.value) },
            onKeyDown: function (e) { if (e.key === 'Enter') send() },
          }),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '11px', whiteSpace: 'nowrap',
              color: steer ? 'var(--dsw-alias-label-primary, #1f2329)' : 'var(--dsw-alias-label-tertiary, #9ca3af)' },
            title: '勾上 = 立刻打断它手上的活，转去听这句（不勾 = 排在当前回合之后）' },
            h('input', { type: 'checkbox', checked: steer, onChange: function (e) { setSteer(e.target.checked) } }),
            '打断'),
          h('button', { type: 'button', style: S.btn, disabled: busy || !text.trim(), onClick: send }, busy ? '…' : '发送')),
        err ? h('div', { style: S.err }, err) : null)
    }

    /** 任务板「+ 任务」：人也能手动加一条（原来只有模型侧 team_board_add，面板没有入口）。 */
    function BoardAdd(props) {
      const [open, setOpen] = react.useState(false)
      const [subject, setSubject] = react.useState('')
      const [memberId, setMemberId] = react.useState('')
      const [busy, setBusy] = react.useState(false)
      const submit = function () {
        const s = subject.trim()
        if (!s || busy) return
        setBusy(true)
        act('boardadd', { teamId: props.teamId, subject: s, description: s, memberId: memberId || undefined })
          .then(function (j) {
            if (j && j.ok === false) { agiepToast('没加成：' + (j.error || '未知')); return }
            setSubject(''); setMemberId(''); setOpen(false)
            props.onDone && props.onDone()
          })
          .catch(function (e) { agiepToast(String((e && e.message) || e)) })
          .then(function () { setBusy(false) })
      }
      if (!open) {
        return h('button', { type: 'button', style: Object.assign({}, S.chip, { cursor: 'pointer' }),
          title: '手动加一条任务（和负责人用 team_board_add 加的是同一张板）',
          onClick: function () { setOpen(true) } }, '+ 任务')
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '6px', borderRadius: '8px',
          background: 'color-mix(in srgb, currentColor 5%, transparent)', minWidth: 0 } },
        h('input', { style: S.input, placeholder: '任务标题（一句话说清要什么）', value: subject,
          autoFocus: true,
          onChange: function (e) { setSubject(e.target.value) },
          onKeyDown: function (e) { if (e.key === 'Enter') submit() } }),
        h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center', minWidth: 0 } },
          h('select', { style: Object.assign({}, S.input, { flex: '1 1 110px' }), value: memberId,
            onChange: function (e) { setMemberId(e.target.value) } },
            [h('option', { key: '__none', value: '' }, '不指派（待办）')].concat((props.members || []).filter(function (m) { return !m.isLead })
              .map(function (m) { return h('option', { key: m.id, value: m.id }, m.role) }))),
          h('button', { type: 'button', style: S.btn, disabled: busy || !subject.trim(), onClick: submit }, busy ? '…' : '加'),
          h('button', { type: 'button', style: S.btnGhost, onClick: function () { setOpen(false); setSubject('') } }, '取消')))
    }
    /** 负责人可换的模型名单：小贴纸 + 叉，改完直接存（POST /allowlist）。空 = 不限。 */
    function AllowlistEditor(props) {
      const [list, setList] = react.useState([])
      const [models, setModels] = react.useState([])
      const [open, setOpen] = react.useState(false)
      const [err, setErr] = react.useState(null)
      const [busy, setBusy] = react.useState(false)
      const [pick, setPick] = react.useState(null)   // 勾选面板定位（点开直出列表）

      react.useEffect(function () {
        let alive = true
        fetch('/api/agiep-2048/allowlist', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) { if (alive && j && j.ok) setList(j.list || []) })
          .catch(function () {})
        fetch('/api/agiep-2048/models', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) { if (alive && j && j.ok) setModels(j.groups || []) })
          .catch(function () {})
        return function () { alive = false }
      }, [])

      const save = function (next, keepOpen) {
        setBusy(true)
        setErr(null)
        act('allowlist', { models: next.map(function (x) { return x.key }) })
          .then(function (j) {
            setList((j && j.list) || next)
            if (!keepOpen) setOpen(false)
          })
          .catch(function (e) { setErr(String((e && e.message) || e)) })
          .then(function () { setBusy(false) })
      }

      const nameByKey = {}
      for (const g of (models || [])) {
        for (const m of (g.models || [])) nameByKey[g.id + '/' + m.id] = m.name || m.id
      }

      // 同一 provider/model 可能被写进名单两次（历史上真出现过 spark-x2.6 ×2）：渲染和计数都去重
      const uniq = []
      const seenKey = {}
      for (const x of list) { if (!x || !x.key || seenKey[x.key]) continue; seenKey[x.key] = 1; uniq.push(x) }
      const chips = uniq.map(function (x) {
        // 只有目录里的名字和这条 key 的尾段对得上时才用目录名，避免把别的模型名贴上来
        const tail = String(modelNameOf(x.key)).toLowerCase()
        const disp = nameByKey[x.key]
        const label = (disp && String(disp).toLowerCase().indexOf(tail) !== -1) ? disp : modelNameOf(x.key)
        return h('span', {
          key: x.key,
          title: x.key,
          style: Object.assign({}, S.tag, { padding: '2px 6px', marginRight: '6px', marginBottom: '4px',
            maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'middle' }),
        },
          h(TierBadge, { tier: tierOfLocal(x.key, label) }),
          h('span', { style: { margin: '0 4px' } }, label),
          h('span', {
            style: { cursor: 'pointer', color: '#9ca3af' },
            onClick: function () { save(list.filter(function (y) { return y.key !== x.key })) },
          }, '×'))
      })

      // props.flat：塞进别的卡片里时不要再套一层白卡（浏览页用），否则会出现卡片套卡片的两道描边
      const box = (props && props.flat)
        ? { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box' }
        : Object.assign({}, S.card, { gap: '6px' })
      return h('div', { style: box },
        h('div', { style: S.rowHead },
          h('span', { style: S.role }, '负责人可换的模型'),
          h('span', { style: S.note, title: '只约束负责人自己挑模型；你在下拉里选什么都可以' }, uniq.length
            ? ('（' + uniq.length + ' 个）')
            : '（空 = 不限）')),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center' } },
          chips,
          h('button', { type: 'button', style: S.btnGhost, disabled: busy, onClick: function (e) {
            if (open) { setOpen(false); return }
            // 一步到位：点开就是模型列表，不再先弹一个「默认模型 ▾」的按钮让人再点一次
            const r = e.currentTarget.getBoundingClientRect()
            const W = Math.min(420, window.innerWidth - 16)
            let left = r.left - W - 8
            if (left < 8) left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8))
            const H = Math.max(220, Math.min(340, window.innerHeight - 24))
            setPick({ left: left, top: Math.max(8, Math.min(r.bottom + 6, window.innerHeight - H - 8)), width: W, maxHeight: H })
            setOpen(true)
          } }, open ? '收起' : '+ 勾选模型'),
          open ? h(ModelSelect, {
            models: models,
            value: null,
            autoOpen: true,
            hideTrigger: true,
            menuPos: pick,
            onClose: function () { setOpen(false) },
            onRefresh: function () {
              fetch('/api/agiep-2048/models', { headers: { accept: 'application/json' } })
                .then(function (r) { return r.json() })
                .then(function (j) { if (j && j.ok) setModels(j.groups || []) })
                .catch(function () {})
            },
            multi: true,
            selected: list.map(function (x) { return x.key }),
            onToggle: function (key) {
              const has = list.some(function (x) { return x.key === key })
              const next = has
                ? list.filter(function (x) { return x.key !== key })
                : list.concat([{ key: key, tier: tierOfLocal(key) || null }])
              save(next, true)
            },
          }) : null),
        err ? h('div', { style: S.err }, err) : null)
    }

    /** 建队默认值：气泡里直接改（写的是和设置页同一份 cfgset）。只影响以后新建的队，不动已经在跑的。 */
    function TeamDefaultsCard() {
      const KEYS = ['defaultPreset', 'defaultCwd', 'maxInflight', 'worktreeSetup', 'mergeConflict']
      const [form, setForm] = react.useState(null)
      const [busy, setBusy] = react.useState(false)
      const [msg, setMsg] = react.useState('')
      const [err, setErr] = react.useState(null)
      const allPresetOpts = usePresets()
      react.useEffect(function () {
        let alive = true
        fetch('/api/agiep-2048/config', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) {
            if (!alive || !j) return
            const cfg = j.config || j
            const pick = {}
            for (const k of KEYS) pick[k] = cfg[k]
            setForm(pick)
          })
          .catch(function (e) { if (alive) setErr(String((e && e.message) || e)) })
        return function () { alive = false }
      }, [])
      const put = function (k, v) { setForm(function (f) { return Object.assign({}, f, { [k]: v }) }) }
      const save = function () {
        setBusy(true); setErr(null); setMsg('')
        act('cfgset', { config: form })
          .then(function (j) {
            if (j && j.ok === false) { setErr('没保存成：' + (j.error || '未知')); return }
            setMsg('已保存（插件重载后生效）')
          })
          .catch(function (e) { setErr(String((e && e.message) || e)) })
          .then(function () { setBusy(false) })
      }
      if (!form) return h('div', { style: S.note }, err || '读取建队默认值…')
      const row = function (label, ctl, hint) {
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 } },
          h('span', { style: { fontSize: '11px', fontWeight: 500 } }, label),
          ctl,
          hint ? h('span', { style: { fontSize: '10px', lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary, #9ca3af)' } }, hint) : null)
      }
      const sel = function (v, opts, onChange, w) {
        return h('select', { style: Object.assign({}, S.input, { flex: '0 0 auto', width: w || '132px' }), value: v,
          onChange: function (e) { onChange(e.target.value) } },
          opts.map(function (o) { return h('option', { key: o[0], value: o[0] }, o[1]) }))
      }
      // 常展开：这几项就是「不建团队也能先配好」的东西，藏在折叠条里等于没有（用户原话：两排还放不下吗）
      return h('div', { style: { marginTop: '6px', paddingTop: '8px', borderTop: '1px dashed color-mix(in srgb, currentColor 12%, transparent)',
          display: 'flex', flexDirection: 'column', gap: '8px' } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' } },
          h('span', { style: { fontSize: '11.5px', fontWeight: 600 } }, '建队默认值'),
          h('span', { style: { fontSize: '10px', color: 'var(--dsw-alias-label-tertiary, #9ca3af)' }, title: '只影响以后新建的团队；已经在跑的队不受影响' },
            '只影响以后新建的队')),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '9px 12px', marginTop: '8px' } },
          row('新建成员的默认预设', sel(form.defaultPreset || 'yuansheng', (function () { const base = allPresetOpts.filter(function (p) { return !!p[0] }); if (form.defaultPreset && !base.some(function (p) { return p[0] === form.defaultPreset })) base.unshift([form.defaultPreset, form.defaultPreset]); return base })(), function (v) { put('defaultPreset', v) }), '建队时成员会话用哪个模式（来自宿主预设注册表）'),
          row('成员默认工作目录', h('input', { style: Object.assign({}, S.input, { flex: '0 0 auto', width: '100%' }), value: form.defaultCwd || '',
            onChange: function (e) { put('defaultCwd', e.target.value) } }), '留空 = 跟随队长（当前会话）的工作目录；取不到用当前用户主目录（支持 ~ 开头）'),
          row('同时进行的成员任务上限', h('input', { type: 'number', min: 1, max: 64, style: Object.assign({}, S.input, { flex: '0 0 auto', width: '92px' }),
            value: form.maxInflight == null ? '' : form.maxInflight,
            onChange: function (e) { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 1 && n <= 64) put('maxInflight', n) } }), '超过就排队，防止一起抢资源'),
          row('建队时初始化 worktree', sel(form.worktreeSetup ? 'on' : 'off', [['on', '开'], ['off', '关']], function (v) { put('worktreeSetup', v === 'on') }, '110px'), '开 = 顺手跑仓库初始化命令（会慢一会）'),
          row('冲突处理策略', sel(form.mergeConflict || 'abort', [['abort', '回滚交人'], ['delegate', '派给成员解'], ['keep', '留在仓库']], function (v) { put('mergeConflict', v) }, '132px'), '合并成员改动撞车时怎么办')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap' } },
          h('button', { type: 'button', style: S.btnGhost, disabled: busy, onClick: save }, busy ? '保存中…' : '保存默认值'),
          msg ? h('span', { style: { fontSize: '10.5px', color: '#16a34a' } }, msg) : null,
          err ? h('span', { style: { fontSize: '10.5px', color: '#dc2626' } }, err) : null))
    }

    const PRESET_FALLBACK = [['', '跟随默认'], ['yuansheng', '渊声'], ['qianyu', '浅语']]
    // 宿主内置模式在本机已有中文名（标准模式 / PTC 模式 / 极简模式 / 创造模式），这里跟着用，别自造译名
    const PRESET_LABEL = { standard: '标准模式', ptc: 'PTC 模式', minimal: '极简模式', cordis: '创造模式', yuansheng: '渊声', qianyu: '浅语' }
    const presetLabel = function (id, name) { return PRESET_LABEL[id] || name || id }

    function PresetSelect(props) {
      const opts = props.options && props.options.length ? props.options : PRESET_FALLBACK
      return h('select', {
        style: Object.assign({}, S.input, { flex: '0 0 auto', width: '132px' }, props.style || null),
        value: props.value || '',
        title: '这个会话用哪个模式（agent preset）——列表来自宿主注册表',
        onChange: function (e) { props.onChange(e.target.value) },
      }, opts.map(function (p) { return h('option', { key: p[0], value: p[0] }, p[1]) }))
    }

    /** 用户全部模式：问宿主要，拉不到就用内置三条兜底。 */
    function usePresets() {
      const [options, setOptions] = react.useState(PRESET_FALLBACK)
      react.useEffect(function () {
        let alive = true
        fetch('/api/agiep-2048/presets', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) {
            if (!alive || !j || !j.ok || !(j.presets || []).length) return
            setOptions([['', '跟随默认']].concat(j.presets.map(function (p) { return [p.id, presetLabel(p.id, p.name)] })))
          })
          .catch(function () {})
        return function () { alive = false }
      }, [])
      return options
    }

    // 会话标记的预设色：暗色下也够亮；「自定义」走原生取色器
    const TAG_COLORS = ['#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed', '#0891b2']

    /**
     * 新建团队表单。
     * 布局分三层：头部（标题）固定、中间 .agiep-cf-body 自己滚、底部操作条固定 ——
     * 以前整张表单跟着内容长，面板高度不够时底部「负责人可换的模型」那排被裁掉，滚也滚不到。
     */
    function CreateForm(props) {
      const [name, setName] = react.useState('')
      // 本次团队总任务（可选）：写进负责人/成员开场提示，后端存 team.task
      const [task, setTask] = react.useState('')
      // 工作区选择：'' = 跟随当前对话的工作区（默认）；选了具体目录则作为本次建队的显式 cwd
      const [cwd, setCwd] = react.useState('')
      const [wsList, setWsList] = react.useState([])
      react.useEffect(function () {
        let alive = true
        fetch('/api/agiep-2048/act?op=workspaces', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : null })
          .then(function (j) { if (alive && j && j.ok && Array.isArray(j.workspaces)) setWsList(j.workspaces) })
          .catch(function () { /* 拿不到就只留「跟随当前对话」 */ })
        return function () { alive = false }
      }, [])
      const [rows, setRows] = react.useState([
        { role: '检索下载', brief: '', model: null, preset: '' },
        { role: '代码', brief: '', model: null, preset: '' },
      ])
      const [leadModel, setLeadModel] = react.useState(null)
      const [memberModelMode, setMemberModelMode] = react.useState('lead')   // lead=跟负责人 / default=各用默认
      const [leadPreset, setLeadPreset] = react.useState('yuansheng')
      // 负责人显示名（默认「负责人」，可自定义如 队长 / 主编）
      const [leadRole, setLeadRole] = react.useState('')
      // 用当前对话当负责人：不再新开负责人会话（要求：在某会话里新建时可以把当前会话当负责人）
      // 负责人是必有的：在对话里建队时默认就是「本对话当负责人」；从「全部团队」页建队（没有当前对话）才落到新开负责人会话。
      const [selfLead, setSelfLead] = react.useState(!!props.sessionId)
      // 团队运行三项：建队时就定，建完在团队页是同样的芯片（两处同源）
      const [leadGuardOn, setLeadGuardOn] = react.useState(false)      // 负责人只派活不动手（边界拒绝，不是提示词）
      const [approvalMode, setApprovalMode] = react.useState('lead')    // 成员权限：负责人代审 / 我自己审
      const [sayMode, setSayMode] = react.useState('queue')             // 补话：排队 / 插话
      const [conflictMode, setConflictMode] = react.useState('abort')   // 合并撞车：回滚交人 / 派给成员 / 留在仓库
      // 会话标记：样式是「显式选的」，不再靠「留空」推断要不要画方块。
      // 以前留空 = 输入框后面冒出一小块边缘色，含义说不清；现在两档写清楚，下面还有真效果预览。
      const [tagStyle, setTagStyle] = react.useState('color')   // color=只用颜色 / label=颜色+短标识
      const [tagSymbol, setTagSymbol] = react.useState('')
      const [tagColor, setTagColor] = react.useState(TAG_COLORS[0])
      const [setup, setSetup] = react.useState(true)
      const [wt, setWt] = react.useState(false)
      const presetOptions = usePresets()
      const [busy, setBusy] = react.useState(false)
      const [err, setErr] = react.useState(null)
      const setRow = function (i, key, value) {
        const next = rows.slice()
        next[i] = Object.assign({}, next[i], {}); next[i][key] = value
        setRows(next)
      }
      const symbol = tagSymbol.trim().slice(0, 2)
      const submit = async function () {
        if (busy) return
        setBusy(true)
        setErr(null)
        try {
          const created = await act('create', {
            sessionId: props.sessionId || null,
            cwd: cwd || undefined,
            name: name.trim() || '未命名团队',
            task: task.trim() || undefined,
            // 标识是可选的：只用颜色时 symbol 传空串，颜色照样要带上（否则会话行上什么标记都没有）
            tag: { symbol: tagStyle === 'label' ? symbol : '', color: tagColor },
            lead: true,
            selfLead: !!(selfLead && props.sessionId),
            leadModel: selfLead ? null : leadModel,
            leadPreset: leadPreset,
            leadRole: leadRole.trim() || undefined,
            // 团队运行：建队时一次写进团队存档，免得建完再补三下、还可能是错的
            leadGuard: { on: !!leadGuardOn },
            approvalMode: approvalMode,
            sayMode: { mode: sayMode },
            conflict: { mode: conflictMode },
            memberModelMode: selfLead ? 'default' : memberModelMode,
            worktree: wt,
            setup: setup,
            members: rows.map(function (r) { return { role: r.role, brief: r.brief, model: r.model, preset: r.preset || undefined } }),
          })
          if (created && created.failures && created.failures.length) {
            setErr('部分成员没起来：' + created.failures.map(function (f) { return f.role + '（' + f.error + '）' }).join('；'))
          }
          notifyTeamsChanged()          // 侧栏标签与气泡立刻按新团队重取，不用等 15 秒那一拍
          props.onCreated && props.onCreated()
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }
      // 小工具：区块 / 勾选项 / 分段键
      const sec = function (title, note, kids) {
        return h('div', { className: 'agiep-cf-sec' },
          h('div', { className: 'agiep-cf-sec-t' },
            h('b', null, title),
            note ? h('span', null, note) : null),
          kids)
      }
      const opt = function (checked, onPick, label, hint, title) {
        return h('label', { className: 'agiep-cf-opt', title: title || null },
          h('input', { type: 'checkbox', checked: checked, onChange: function (e) { onPick(e.target.checked) } }),
          h('span', null, label, hint ? h('em', null, hint) : null))
      }
      const seg = function (value, opts, onPick) {
        return h('div', { className: 'agiep-cf-seg' }, opts.map(function (o) {
          return h('button', {
            key: o[0], type: 'button', className: 'agiep-cf-seg-b' + (value === o[0] ? ' on' : ''),
            'aria-pressed': value === o[0] ? 'true' : 'false',
            onClick: function () { onPick(o[0]) },
          }, o[1])
        }))
      }
      const leadName = String(leadRole || '').trim() || '负责人'
      const summary = rows.length + ' 名成员 · ' + leadName + (selfLead
        ? ' = 本对话'
        : ('（' + presetLabel(leadPreset) + '）')) + ' · ' + (leadGuardOn ? '负责人只派活' : '负责人可动手')
      return h('div', { className: 'agiep-cf', style: Object.assign({}, S.card, { gap: '9px', minHeight: 0 }) },
        h('div', { className: 'agiep-cf-head' },
          h('span', { className: 'agiep-cf-title' }, '新建团队'),
          h('span', { className: 'agiep-cf-sub' }, '成员任务可留空（按职位名分工）· 自动继承本对话所在团队的团队记忆')),
        h('div', { className: 'agiep-cf-body' },
          h('div', { className: 'agiep-cf-cols' },
            // ── 左列：团队名 / 会话标记 / 成员 ──
            h('div', { className: 'agiep-cf-col' },
              sec('团队名', '短名 · 2-8 字 · 会进成员会话标题 · 建完也能改', h('div', { className: 'agiep-cf-stack' },
                h('input', { className: 'agiep-cf-in', placeholder: '「论文一期」', value: name,
                  onChange: function (e) { setName(e.target.value) } }))),
              sec('本次任务', '整个团队这次要完成什么；会写进负责人与成员的开场提示', h('div', { className: 'agiep-cf-stack' },
                h('textarea', { className: 'agiep-cf-in', rows: 2, placeholder: '例：给 V2 发布做回归测试，修掉登录与支付问题', 'aria-label': '本次任务',
                  style: { minHeight: '50px', resize: 'vertical', lineHeight: '1.5' }, value: task,
                  onChange: function (e) { setTask(e.target.value) } }))),
              sec('工作区', '成员会话建在哪个目录；默认跟随当前对话', h('div', { className: 'agiep-cf-stack' },
                h('select', { className: 'agiep-cf-in', 'aria-label': '成员工作区', title: '选择成员会话的工作区目录', value: cwd,
                  onChange: function (e) { setCwd(e.target.value) } },
                  h('option', { value: '' }, '跟随当前对话的工作区（默认）'),
                  wsList.map(function (w) {
                    return h('option', { key: w.id || w.path, value: w.path }, (w.title || w.path) + ((w.title && w.title !== w.path) ? ' · ' + w.path : ''))
                  })))),
              // ① 会话标记
              sec('会话标记', '会话行上怎么认出这个队', h('div', { className: 'agiep-cf-stack' },
                h('div', { className: 'agiep-cf-line' },
                  h('span', { className: 'agiep-cf-lab' }, '样式'),
                  seg(tagStyle, [['color', '只用颜色'], ['label', '颜色 + 短标识']], setTagStyle)),
                h('div', { className: 'agiep-cf-line' },
                  h('span', { className: 'agiep-cf-lab' }, '颜色'),
                  h('div', { className: 'agiep-cf-swatches' },
                    TAG_COLORS.map(function (c) {
                      return h('button', {
                        key: c, type: 'button', title: c, 'aria-label': '颜色 ' + c,
                        className: 'agiep-cf-sw' + (String(tagColor).toLowerCase() === c ? ' on' : ''),
                        style: { background: c }, onClick: function () { setTagColor(c) },
                      })
                    }),
                    h('label', { className: 'agiep-cf-cust', title: '自己取一个颜色' },
                      h('input', { type: 'color', value: tagColor, onChange: function (e) { setTagColor(e.target.value) } }),
                      '自定义'))),
                tagStyle === 'label'
                  ? h('div', { className: 'agiep-cf-line' },
                      h('span', { className: 'agiep-cf-lab' }, '短标识'),
                      h('input', { className: 'agiep-cf-sym', placeholder: '1 个字，如 A', maxLength: 2,
                        value: tagSymbol, onChange: function (e) { setTagSymbol(e.target.value) } }),
                      h('span', { className: 'agiep-cf-hint' }, '不填 = 只显示颜色'))
                  : null,
                h('div', { className: 'agiep-cf-prevs' },
                  h('div', { className: 'agiep-cf-prev' },
                    h('span', { className: 'agiep-cf-prev-bar', style: { background: tagColor } }),
                    h('span', { className: 'agiep-cf-prev-n' }, '检索下载'),
                    h('span', { className: 'agiep-cf-prev-hint' }, '只用颜色：左侧一条色条')),
                  h('div', { className: 'agiep-cf-prev' },
                    h('span', { className: 'agiep-cf-prev-bar', style: { background: tagColor } }),
                    h('span', { className: 'agiep-cf-prev-sq', style: { background: tagColor } }, symbol || '·'),
                    h('span', { className: 'agiep-cf-prev-n' }, '检索下载'),
                    h('span', { className: 'agiep-cf-prev-hint' }, '颜色 + 短标识：再加一个方块'))))),
              // ② 成员
              sec('成员', '最多 6 名 · 任务留空按职位名分工', h('div', { className: 'agiep-cf-stack' },
                rows.map(function (r, i) {
                  return h('div', { key: i, className: 'agiep-cf-mrow' },
                    h('div', { className: 'agiep-cf-mline' },
                      h('input', { className: 'agiep-cf-role', placeholder: '角色', title: '角色＝职务，2-4 字（检索 / 写作 / 审稿）。它会成为这个成员的会话标题：别写模型名、别写长描述',
                        value: r.role, onChange: function (e) { setRow(i, 'role', e.target.value) } }),
                      h('input', { className: 'agiep-cf-in',
                        placeholder: '任务（可留空）',
                        value: r.brief, onChange: function (e) { setRow(i, 'brief', e.target.value) } })),
                    h('div', { className: 'agiep-cf-mline' },
                      h(PresetSelect, { value: r.preset || '', onChange: function (v) { setRow(i, 'preset', v) },
                        options: presetOptions, style: { flex: '0 0 auto', width: '104px' } }),
                      h('div', { className: 'agiep-cf-grow' },
                        h(ModelSelect, { models: props.models, value: r.model,
                          onChange: function (mo) { setRow(i, 'model', mo) }, onRefresh: props.onRefresh })),
                      h('button', { type: 'button', className: 'agiep-cf-del', title: '删掉这个成员',
                        onClick: function () { setRows(rows.filter(function (_, k) { return k !== i })) } }, '×')))
                }),
                h('button', { type: 'button', className: 'agiep-cf-add', disabled: rows.length >= 6,
                  onClick: function () { setRows(rows.concat([{ role: '成员', brief: '', model: null, preset: '' }])) } },
                  '+ 加成员（' + rows.length + '/6）'))),
              // ③ 高级
              sec('高级：环境与合并', '不建独立环境也能先定冲突策略', h('div', { className: 'agiep-cf-stack' },
                h('div', { className: 'agiep-cf-grid2' },
                  opt(setup, setSetup, '建完跑初始化命令', '只在开了独立环境时生效', '跑到的是仓库里 .agiep/worktrees.json 或 .cursor/worktrees.json 定义的本机命令'),
                  opt(wt, setWt, '一任务一环境（worktree）', '每位成员一份独立检出')),
                h('div', { className: 'agiep-cf-line' },
                  h('span', { className: 'agiep-cf-lab' }, '合并冲突'),
                  seg(conflictMode, [['abort', '回滚交人'], ['delegate', '派给成员解'], ['keep', '留在仓库']], setConflictMode)),
                h('span', { className: 'agiep-cf-hint' }, '成员改动合回主干撞车时：回滚交人最安全；派给成员解最省事；留在仓库等你手动处理。')))),
            // ── 右列：负责人 / 团队运行 ──
            h('div', { className: 'agiep-cf-col' },
              // ④ 负责人（必有，两档）
              sec('负责人', '拆任务、派活、审议', h('div', { className: 'agiep-cf-stack' },
                h('div', { className: 'agiep-cf-line' },
                  h('span', { className: 'agiep-cf-lab' }, '谁当'),
                  seg(selfLead ? 'self' : 'new', [['self', '本对话当负责人'], ['new', '新开负责人会话']], function (v) { setSelfLead(v === 'self') })),
                h('div', { className: 'agiep-cf-line' },
                  h('span', { className: 'agiep-cf-lab' }, '名字'),
                  h('input', { className: 'agiep-cf-in', style: { flex: '1 1 auto', minWidth: 0, width: 'auto' }, placeholder: '负责人（可自定义，如 队长 / 主编）', 'aria-label': '负责人名字', maxLength: 20, value: leadRole, onChange: function (e) { setLeadRole(e.target.value) } })),
                !props.sessionId
                  ? h('div', { className: 'agiep-cf-hint', style: { color: '#b45309' } }, '这个入口拿不到当前对话 id（浮窗直接打开时会这样）：选「本对话」也只会新开一个负责人会话。想要本对话当负责人，先在对话里通过「团队」栏打开面板再建。')
                  : null,
                h('span', { className: 'agiep-cf-hint' }, selfLead
                  ? '负责人 = 这个对话：沿用它的预设与模型；成员任务可留空（按职位名分工），建完它会先拆一遍再派。'
                  : '新开一个负责人会话：由它拆任务、派活、审议；成员任务可留空（按职位名分工）。'),
                !selfLead
                  ? h('div', { className: 'agiep-cf-line' },
                      h('span', { className: 'agiep-cf-lab' }, '预设与模型'),
                      h(PresetSelect, { value: leadPreset, onChange: setLeadPreset, options: presetOptions,
                        style: { flex: '0 0 auto', width: '112px' } }),
                      h('div', { className: 'agiep-cf-grow' },
                        h(ModelSelect, { models: props.models, value: leadModel, onChange: setLeadModel })))
                  : null,
                !selfLead
                  ? opt(memberModelMode === 'lead', function (v) { setMemberModelMode(v ? 'lead' : 'default') },
                      '成员模型跟随负责人', '不勾 = 各用默认；单行单独指定的优先')
                  : null)),
              // ⑤ 团队运行
              sec('团队运行', '建队时定，之后在团队页是同样的芯片', h('div', { className: 'agiep-cf-stack' },
                h('div', { className: 'agiep-cf-line' },
                  h('span', { className: 'agiep-cf-lab' }, '负责人动手'),
                  seg(leadGuardOn ? 'off' : 'on', [['on', '允许自己写代码'], ['off', '只派活不动手']], function (v) { setLeadGuardOn(v === 'off') })),
                h('span', { className: 'agiep-cf-hint' }, '只派活 = 负责人的改文件 / 跑命令 / 写工具在边界直接被拒（不是靠提示词）；允许 = 它也能自己动手。'),
                h('div', { className: 'agiep-cf-line' },
                  h('span', { className: 'agiep-cf-lab' }, '成员权限'),
                  seg(approvalMode, [['lead', '负责人代审'], ['user', '我自己审']], setApprovalMode)),
                h('div', { className: 'agiep-cf-line' },
                  h('span', { className: 'agiep-cf-lab' }, '补话方式'),
                  seg(sayMode, [['queue', '排队'], ['interrupt', '插话']], setSayMode)),
                h('span', { className: 'agiep-cf-hint' }, '排队 = 成员在跑时你的消息等它这一轮完；插话 = 立刻打断当前回合。'))))),
          // 负责人可换的模型（全局设置）
          props.allowlist
            ? h('div', { className: 'agiep-cf-sec agiep-cf-sec-flat' }, props.allowlist)
            : null,
          err ? h('div', { style: S.err }, err) : null),
        h('div', { className: 'agiep-cf-foot' },
          h('span', { className: 'agiep-cf-sum' }, summary),
          props.onCancel
            ? h('button', { type: 'button', className: 'agiep-cf-btn', disabled: busy, onClick: props.onCancel }, '取消')
            : null,
          h('button', { type: 'button', className: 'agiep-cf-btn pri', disabled: busy, onClick: submit },
            busy ? '正在建…' : '组建并派活')))
    }

    // ── 记忆（会话级）────────────────────────────────────────────
    // 浮窗是自挂载的 React 根，拿不到宿主的 session prop；面板挂进 slot 时会把 sid 发布到这里
    // （见 TeamPanel 里那段 publishSid）。真拿不到时退回 localStorage 的 'default' 桶，至少不炸。
    const MEM_EVT = 'agiep-memory-changed'
    function sidFromPage() {
      try { return String(window.__agiepSid || '').replace(/^session-/, '') } catch (e) { return '' }
    }
    function memLsKey(sid) { return 'agiep-mem-on:' + (sid || 'default') }
    function memReadLocal(sid) {
      try { const v = window.localStorage.getItem(memLsKey(sid)); return v === '0' ? false : (v === '1' ? true : null) } catch (e) { return null }
    }
    function memWriteLocal(sid, on) { try { window.localStorage.setItem(memLsKey(sid), on ? '1' : '0') } catch (e) { /* 隐私模式写不进去 */ } }
    function memUrl(sid, teamId) {
      const p = []
      if (sid) p.push('sessionId=' + encodeURIComponent(sid))
      if (teamId) p.push('teamId=' + encodeURIComponent(String(teamId).replace(/^team:/, '')))
      return '/api/agiep-2048/memstat' + (p.length ? '?' + p.join('&') : '')
    }
    // 统一读 JSON：后端出错时返回 {ok:false,error} 或非 JSON 响应，别一律吞成「列表没取到」。
    function memFetch(url) {
      return fetch(url, { headers: { accept: 'application/json' } }).then(function (r) {
        return r.text().then(function (t) {
          let j = null
          try { j = t ? JSON.parse(t) : null } catch (e) { /* 非 JSON 响应 */ }
          if (r.ok && j) return j
          return { ok: false, error: (j && j.error) || ('接口暂时不可用（HTTP ' + r.status + '）') }
        })
      }, function (e) {
        return { ok: false, error: '网络或服务暂时不可用：' + String((e && e.message) || e).slice(0, 120) }
      })
    }
    function memPost(sid, on) {
      // 宿主的 webServer 只收 GET/HEAD：写走 ?payload=<urlencoded JSON>（和 act 同一套约定）
      try {
        const u = '/api/agiep-2048/memstat?payload=' + encodeURIComponent(JSON.stringify({ sessionId: sid, on: on === true }))
        fetch(u, { headers: { accept: 'application/json' } }).catch(function () { /* 后端还没重载时静默 */ })
      } catch (e) { /* 同上 */ }
    }
    /** 会话级记忆开关：先读本地值（首帧就有状态），再被后端值覆盖；改的时候三处一起写。 */
    function useMemMode(sid) {
      const [on, setOn] = react.useState(function () { const v = memReadLocal(sid); return v === null ? true : v })
      react.useEffect(function () {
        let alive = true
        fetch(memUrl(sid), { headers: { accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : null })
          .then(function (j) { if (alive && j && j.ok && typeof j.on === 'boolean') setOn(j.on) })
          .catch(function () { /* 没接上就用本地值 */ })
        const onEvt = function (e) { const d = (e && e.detail) || {}; if (!d.sid || d.sid === sid) setOn(d.on === true) }
        window.addEventListener(MEM_EVT, onEvt)
        return function () { alive = false; window.removeEventListener(MEM_EVT, onEvt) }
      }, [sid])
      const set = function (v) {
        setOn(v); memWriteLocal(sid, v); memPost(sid, v)
        try { window.dispatchEvent(new CustomEvent(MEM_EVT, { detail: { sid: sid, on: v } })) } catch (e) { /* 老宿主 */ }
      }
      return [on, set]
    }

    const ICON_BOOK = h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
      h('path', { d: 'M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.2L5 21V4.5a1 1 0 0 1 1-1z' }))
    const ICON_BOOK_OFF = h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
      h('path', { d: 'M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.2L5 21V4.5a1 1 0 0 1 1-1z' }),
      h('path', { d: 'M3.4 3.4l17.2 17.2', strokeWidth: 2.3 }))
    // 空状态用的小图标：两个节点 + 一条弧（团队/协作），比纯文字好认
    const ICON_TEAM = h('svg', { width: 26, height: 26, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', 'aria-hidden': 'true' },
      h('circle', { cx: 9, cy: 8, r: 3 }),
      h('circle', { cx: 17.2, cy: 10.6, r: 2.3 }),
      h('path', { d: 'M3.6 19.6c0-3 2.4-5 5.4-5s5.4 2 5.4 5' }),
      h('path', { d: 'M15.6 15.4c2.5.2 4.4 2.1 4.4 4.6' }))
    const ICON_SLIDERS = h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': 'true' },
      h('path', { d: 'M3 6h4M11 6h10M3 12h10M17 12h4M3 18h4M11 18h10' }),
      h('circle', { cx: 9, cy: 6, r: 2.1 }), h('circle', { cx: 15, cy: 12, r: 2.1 }), h('circle', { cx: 9, cy: 18, r: 2.1 }))

    /** 记忆面板：一行状态条 + 搜索/分段筛选 + 紧凑条目列表（点长正文展开、键盘可达的改/删、气泡确认删除）。 */
    function MemoryPane(props) {
      const sid = String((props && props.sid) || '')
      const teamId = String((props && props.teamId) || '').replace(/^team:/, '')
      const inFloat = !!(props && props.inFloat)
      const [memOn] = useMemMode(sid)
      const [q, setQ] = react.useState('')
      const [cat, setCat] = react.useState('')
      const [range, setRange] = react.useState('all')
      const [scopeF, setScopeF] = react.useState('')
      const [sort, setSort] = react.useState('auto')
      const [list, setList] = react.useState({ loading: true, items: [], err: null, cats: [], totalAll: null, teams: [] })
      const [editing, setEditing] = react.useState(null)
      const [busy, setBusy] = react.useState(false)
      const [confirmDel, setConfirmDel] = react.useState(null)
      const [confirmPos, setConfirmPos] = react.useState(null)
      react.useEffect(function () {
        if (!confirmDel) return undefined
        const close = function () { setConfirmDel(null); setConfirmPos(null) }
        const onDown = function (e) {
          const t = e.target
          if (t && typeof t.closest === 'function' && (t.closest('.agiep-pc') || t.closest('.agiep-mem-btn.del'))) return
          close()
        }
        const onKey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close() } }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        return function () { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true) }
      }, [confirmDel])
      const [expanded, setExpanded] = react.useState({})
      const searchRef = react.useRef(null)
      const load = function (query) {
        const kw = (query === undefined ? q : query) || ''
        setList(function (v) { return Object.assign({}, v, { loading: true, err: null }) })
        memFetch('/api/agiep-2048/mem?op=list&limit=200' + (sid ? '&sessionId=' + encodeURIComponent(sid) : '') + (teamId ? '&teamId=' + encodeURIComponent(teamId) : '') + (kw ? '&q=' + encodeURIComponent(kw) : ''))
          .then(function (j) {
            if (j && j.ok && Array.isArray(j.items)) setList({ loading: false, items: j.items, err: null, cats: Array.isArray(j.cats) ? j.cats : [], totalAll: j.totalAll == null ? null : j.totalAll, teams: Array.isArray(j.teams) ? j.teams : [] })
            else setList(function (v) { return Object.assign({}, v, { loading: false, err: (j && j.error) || '列表没取到，请点重试' }) })
          })
      }
      react.useEffect(function () { load('') }, [sid, teamId])
      // 搜索防抖 280ms：输入停一下自动搜；回车立即搜（跳过首帧，避免与上面 mount 请求重复）
      const firstKw = react.useRef(true)
      react.useEffect(function () {
        if (firstKw.current) { firstKw.current = false; return undefined }
        const t = window.setTimeout(function () { load(q) }, 280)
        return function () { window.clearTimeout(t) }
      }, [q])
      react.useEffect(function () {
        if (!confirmDel) return undefined
        const onDown = function (e) {
          const t = e.target
          if (t && typeof t.closest === 'function' && t.closest('.agiep-pc, .agiep-mem-btn.del')) return
          setConfirmDel(null)
        }
        const onKey = function (e) { if (e.key === 'Escape') setConfirmDel(null) }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('keydown', onKey)
        return function () { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey) }
      }, [confirmDel])
      const save = function () {
        if (!editing) return
        setBusy(true)
        fetch('/api/agiep-2048/mem?op=edit&sessionId=' + encodeURIComponent(sid) + (teamId ? '&teamId=' + encodeURIComponent(teamId) : '') + '&payload=' + encodeURIComponent(JSON.stringify({ id: editing.id, text: editing.text, tags: editing.tags, scope: editing.scope })), { headers: { accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : null })
          .then(function (j) {
            setBusy(false)
            if (j && j.ok) { setEditing(null); load(q) }
            else setList(function (v) { return Object.assign({}, v, { err: (j && j.error) || '保存失败' }) })
          })
          .catch(function () { setBusy(false); setList(function (v) { return Object.assign({}, v, { err: '保存失败' }) }) })
      }
      const del = function (id) {
        setBusy(true); setConfirmDel(null); setConfirmPos(null)
        memFetch('/api/agiep-2048/mem?op=del' + (sid ? '&sessionId=' + encodeURIComponent(sid) : '') + (teamId ? '&teamId=' + encodeURIComponent(teamId) : '') + '&payload=' + encodeURIComponent(JSON.stringify({ id: id })))
          .then(function (j) {
            setBusy(false)
            if (j && j.ok) {
              // 先在本地移除再刷新；刷新失败时保留剩余条目，绝不能把整个列表清空成「还没有记忆」
              setList(function (v) { return Object.assign({}, v, { items: (v.items || []).filter(function (x) { return String(x.id) !== String(id) }), err: null }) })
              load(q)
            } else setList(function (v) { return Object.assign({}, v, { err: (j && j.error) || '删除失败' }) })
          })
      }
      const [stat, setStat] = react.useState({ ready: false, count: null, model: '', dim: null, match: null, items: [], err: '' })
      const [statTick, setStatTick] = react.useState(0)
      react.useEffect(function () {
        let alive = true
        memFetch(memUrl(sid, teamId)).then(function (j) {
          if (!alive) return
          if (j && j.ok) setStat({ ready: true, count: (j.count == null ? null : j.count), model: j.model || '', dim: j.dim || null, match: (typeof j.match === 'boolean' ? j.match : null), items: Array.isArray(j.items) ? j.items : [], err: j.statError || '' })
          else {
            setStat(function (v) { return Object.assign({}, v, { ready: true, err: (j && j.error) || '库统计读取失败' }) })
            memFetch('/api/agiep-2048/act?op=dims').then(function (j2) {
              if (!alive || !j2 || !j2.ok) return
              setStat(function (v) { return Object.assign({}, v, { dim: (j2.collection && j2.collection.dim) || v.dim, match: (typeof j2.match === 'boolean' ? j2.match : v.match) }) })
            })
          }
        })
        return function () { alive = false }
      }, [sid, teamId, statTick])
      const cats = (list.cats || []).filter(function (c) { return c && c.n >= 2 })
      const filtering = !!(cat || scopeF || range !== 'all')
      const activeFilter = !!(filtering || q || sort !== 'auto')
      const shown = filterMemoryItems(list.items, { cat: cat, scopeF: scopeF, range: range, sort: sort, q: q })
      const resetFilters = function () {
        setQ(''); setCat(''); setRange('all'); setScopeF(''); setSort('auto'); setConfirmDel(null)
        load('')
        if (searchRef.current) { try { searchRef.current.focus() } catch (e) { /* 忽略 */ } }
      }
      // 归属选项：公共 + 当前项目 + 所在团队；改归属由后端再校验一次。
      const scopeOptions = (function () {
        const out = [{ value: 'global', label: '公共（所有对话可见，只放跨项目通用）' }]
        const seen = { global: 1 }
        if (list.hasProject) { out.push({ value: 'project', label: '项目（当前工作区，仅同项目可见）' }); seen.project = 1 }
        for (const t of (list.teams || [])) {
          const v = 'team:' + t.id
          if (seen[v]) continue
          seen[v] = 1
          out.push({ value: v, label: '团队 · ' + (t.name || t.id) + (t.inherited ? '（继承来的）' : '') })
        }
        if (editing && editing.scope && /^project:/.test(editing.scope) && !seen.project) {
          seen.project = 1
          out.push({ value: editing.scope, label: '项目（当前）' })
        }
        if (editing && editing.scope && /^team:/.test(editing.scope) && !seen[editing.scope]) {
          seen[editing.scope] = 1
          out.push({ value: editing.scope, label: '团队（当前）' })
        }
        return out
      })()
      const scopeSegOpts = [{ value: '', label: '全部' }, { value: 'global', label: '公共' }].concat(list.hasProject ? [{ value: 'project', label: '项目' }] : []).concat((list.teams || []).length ? [{ value: 'team', label: '团队' }] : [])
      const metaBits = []
      if (stat.model) metaBits.push(stat.model)
      if (stat.dim) metaBits.push(stat.dim + ' 维')
      const fmtShortTime = function (raw) {
        if (!raw) return '时间未知'
        const d = new Date(typeof raw === 'number' ? raw : String(raw))
        if (isNaN(d.getTime())) return String(raw).slice(0, 10)
        const p = function (n) { return (n < 10 ? '0' : '') + n }
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
      }
      return h('div', { className: 'agiep-mem-pane' + (inFloat ? ' is-float' : '') },
        h('div', { className: 'agiep-mem-status' },
          h('span', { className: 'agiep-mem-led' + (memOn ? '' : ' off'), 'aria-hidden': 'true' }),
          h('span', { className: 'agiep-mem-status-t' },
            memOn ? (metaBits.length ? metaBits.join(' · ') : (stat.ready ? '库状态待读取' : '读取中')) : '本会话暂停召回'),
          h('span', { className: 'agiep-mem-count' }, list.loading && !list.items.length ? '…' : (filtering
            ? ('命中 ' + shown.length + ' / 已加载 ' + list.items.length)
            : ('已加载 ' + list.items.length + ' / 可见 ' + (stat.count == null ? '?' : stat.count))))),
        stat.match === false ? h('div', { className: 'agiep-mem-warn agiep-mem-warnline' }, '集合维度与模型对不上：请到设置页把「向量模型」调一致') : null,
        h('div', { className: 'agiep-mem-tools' },
          h('input', {
            ref: searchRef,
            className: 'agiep-mem-search', type: 'search', value: q, placeholder: '搜索记忆…', 'aria-label': '搜索记忆',
            onChange: function (e) { setQ(e.target.value) },
            onKeyDown: function (e) { if (e.key === 'Enter') load(e.currentTarget.value) },
          }),
          activeFilter ? h('button', { type: 'button', className: 'agiep-mem-reset', title: '清空搜索与筛选排序', onClick: resetFilters }, '重置') : null),
        h('div', { className: 'agiep-mem-filterbar' },
          h(SegControl, { label: '按归属筛选', value: scopeF, options: scopeSegOpts, onChange: setScopeF }),
          h('div', { className: 'agiep-mem-selects' },
            cats.length
              ? h('select', {
                  className: 'agiep-mem-cat', value: cat, 'aria-label': '按分类筛选记忆',
                  onChange: function (e) { setCat(e.target.value) },
                },
                  h('option', { value: '' }, '全部分类'),
                  cats.map(function (c) { return h('option', { key: c.name, value: c.name }, c.name + ' · ' + c.n) }))
              : null,
            h('select', {
              className: 'agiep-mem-cat', value: range, 'aria-label': '按更新时间筛选记忆',
              onChange: function (e) { setRange(e.target.value) },
            },
              h('option', { value: 'all' }, '全部时间'),
              h('option', { value: '7d' }, '最近 7 天'),
              h('option', { value: '30d' }, '最近 30 天'),
              h('option', { value: 'older' }, '30 天前'),
              h('option', { value: 'unknown' }, '时间未知')),
            h('select', {
              className: 'agiep-mem-cat', value: sort, 'aria-label': '记忆排序方式',
              onChange: function (e) { setSort(e.target.value) },
            },
              h('option', { value: 'auto' }, sort === 'auto' && q ? '相关度优先' : '最新优先'),
              h('option', { value: 'time_desc' }, '最新更新优先'),
              h('option', { value: 'time_asc' }, '最早更新优先'),
              h('option', { value: 'relevance' }, '相关度优先')))),
        list.err || stat.err ? h('div', { className: 'agiep-mem-hint agiep-mem-warn' },
          (list.err || '') + (stat.err ? ((list.err ? '；' : '') + '库统计：' + stat.err) : ''),
          h('button', { type: 'button', className: 'agiep-mem-btn', style: { marginLeft: '6px' }, onClick: function () { load(q); setStatTick(function (n) { return n + 1 }) } }, '重试')) : null,
        h('div', { className: 'agiep-mem-list' + (!memOn ? ' agiep-mem-list-off' : '') },
          list.loading && !list.items.length
            ? h('div', { className: 'agiep-mem-skeletons', 'aria-label': '记忆加载中' },
                [0, 1, 2].map(function (i) { return h('div', { key: i, className: 'agiep-mem-skel' }, h('i'), h('i'), h('i')) }))
            : (shown.length
                ? shown.map(function (it) {
                    const id = String(it.id)
                    if (editing && String(editing.id) === id) {
                      return h('div', { key: id, className: 'agiep-mem-item agiep-mem-editing' },
                        h('textarea', {
                          className: 'agiep-mem-edit', value: editing.text, rows: 4, 'aria-label': '修改记忆内容',
                          onChange: function (e) { const v = e.target.value; setEditing(function (x) { return Object.assign({}, x, { text: v }) }) },
                        }),
                        h('input', {
                          className: 'agiep-mem-edit-tags', value: editing.tags, placeholder: 'tags（逗号分隔）', 'aria-label': '修改标签',
                          onChange: function (e) { const v = e.target.value; setEditing(function (x) { return Object.assign({}, x, { tags: v }) }) },
                        }),
                        h('select', {
                          className: 'agiep-mem-edit-scope', value: editing.scope || 'global', 'aria-label': '修改归属',
                          onChange: function (e) { const v = e.target.value; setEditing(function (x) { return Object.assign({}, x, { scope: v }) }) },
                        }, scopeOptions.map(function (o) { return h('option', { key: o.value, value: o.value }, o.label) })),
                        h('div', { className: 'agiep-mem-hint' }, '归属：公共只放跨项目通用（所有对话可见）；项目只给同工作区；团队只给本队。不记密码/密钥/隐私。'),
                        h('div', { className: 'agiep-mem-edit-foot' },
                          h('button', { type: 'button', className: 'agiep-mem-btn pri', disabled: busy, onClick: save }, busy ? '保存中…' : '保存'),
                          h('button', { type: 'button', className: 'agiep-mem-btn', onClick: function () { setEditing(null) } }, '取消')))
                    }
                    const tags = String(it.tags || '').split(',').map(function (t) { return t.trim() }).filter(Boolean).slice(0, 3)
                    const isOpen = !!expanded[id]
                    const fullText = String(it.text || '')
                    const isLong = fullText.length > 110
                    const toggleText = function () { setExpanded(function (prev) { const n = Object.assign({}, prev); n[id] = !n[id]; return n }) }
                    return h('div', { key: id, className: 'agiep-mem-item' + (isOpen ? ' is-open' : '') },
                      h('p', {
                        className: 'agiep-mem-text' + (isOpen ? ' is-open' : '') + (isLong && !isOpen ? ' is-clamp' : ''),
                        title: isLong ? (isOpen ? '点击收起全文' : '点击展开全文') : undefined,
                        role: isLong ? 'button' : undefined, tabIndex: isLong ? 0 : undefined,
                        'aria-expanded': isLong ? (isOpen ? 'true' : 'false') : undefined,
                        onClick: isLong ? toggleText : undefined,
                        onKeyDown: isLong ? function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleText() } } : undefined,
                      }, fullText),
                      h('div', { className: 'agiep-mem-item-foot' },
                        h('div', { className: 'agiep-mem-meta' },
                          h('span', { key: 'sc', className: 'agiep-mem-tag agiep-mem-scope' + ((!it.scope || it.scope === 'global') ? ' is-global' : ''), title: String(it.scope || 'global') },
                            (!it.scope || it.scope === 'global' || String(it.scope).indexOf('session:') === 0) ? '公共' : (String(it.scope).indexOf('project:') === 0 ? '项目' : '团队')),
                          tags.map(function (t, k) { return h('span', { key: k, className: 'agiep-mem-tag' }, t) })),
                        h('div', { className: 'agiep-mem-foot-right' },
                          h('span', { className: 'agiep-mem-time', title: it.at ? ('更新于 ' + fmtShortTime(it.at)) : '时间未知' }, fmtShortTime(it.at)),
                          h('span', { className: 'agiep-mem-rowbtns' },
                            h('button', { type: 'button', className: 'agiep-mem-btn', 'aria-label': '编辑这条记忆',
                              onClick: function () { setConfirmDel(null); setConfirmPos(null); setEditing({ id: it.id, text: String(it.text || ''), tags: String(it.tags || ''), scope: (/^project:/.test(String(it.scope || '')) ? 'project' : (/^team:/.test(String(it.scope || '')) ? String(it.scope) : 'global')) }) } }, '改'),
                            h('button', { type: 'button', className: 'agiep-mem-btn danger del', 'aria-label': '删除这条记忆',
                                'aria-haspopup': 'dialog', 'aria-expanded': confirmDel === id ? 'true' : 'false',
                                onClick: function (e) {
                                  if (confirmDel === id) { setConfirmDel(null); setConfirmPos(null); return }
                                  const r = e.currentTarget.getBoundingClientRect()
                                  setConfirmDel(id)
                                  setConfirmPos({ left: Math.max(10, Math.min(Math.round(r.right - 186), window.innerWidth - 196)), top: Math.max(10, Math.round(r.top - 74)) })
                                } }, '删')))))
                  })
                : h('div', { className: 'agiep-empty agiep-mem-emptybox', 'aria-live': 'polite' },
                    h('span', { className: 'agiep-empty-ico', 'aria-hidden': 'true' }, ICON_BOOK),
                    h('h3', null, activeFilter ? '没有匹配的记忆' : '还没有记忆'),
                    h('p', null, activeFilter
                      ? (q ? '没有包含「' + q.slice(0, 20) + '」且符合当前筛选的条目' : (scopeF === 'team' ? '这个范围还没有团队专属记忆' : (scopeF === 'project' ? '当前项目还没有专属记忆' : '当前筛选条件下没有条目')))
                      : (memOn ? '值得留下的经验会自动收进来；归属与收录规则见下方说明' : '本会话记忆开关已关，打开后才会读取列表')),
                    activeFilter
                      ? h('button', { type: 'button', className: 'agiep-empty-btn', onClick: resetFilters }, '清空筛选')
                      : null))),
        h('details', { className: 'agiep-mem-notes' },
          h('summary', null, '归属与收录规则'),
          h('div', { className: 'agiep-mem-hint' }, '记忆按归属分三类：当前可见 ' +
            (stat.count === null || stat.count === undefined ? '若干' : stat.count) + ' 条 = 公共 + 当前项目 + 你所在的团队（多个队都算）。不按单个对话拆分（同项目互通）；开关只管这个会话召不召回。'),
          h('div', { className: 'agiep-mem-hint' }, '不传 scope 时单团队默认写本团队，其余默认写当前项目（不按单个对话区分）；公共只放跨项目通用结论，改插件/项目的局部细节放项目或团队。只记值得留下的方法、工具坑与偏好，不记密码/密钥/隐私。归属可在「改」里调整。')),
        confirmDel && confirmPos
          ? h(Portal, null, h('div', { className: 'agiep-pc', role: 'dialog', 'aria-label': '删除确认',
              style: { position: 'fixed', left: confirmPos.left + 'px', top: confirmPos.top + 'px', right: 'auto', bottom: 'auto' },
              onPointerDown: function (e) { e.stopPropagation() } },
              h('div', { className: 'agiep-pc-q' }, '确定删掉这条记忆？'),
              h('div', { className: 'agiep-pc-b' },
                h('button', { type: 'button', className: 'agiep-pc-cancel', onClick: function () { setConfirmDel(null); setConfirmPos(null) } }, '取消'),
                h('button', { type: 'button', className: 'agiep-pc-ok', disabled: busy, onClick: function () { const id = confirmDel; setConfirmPos(null); del(id) } }, '删除'))))
          : null)
    }

    function TeamPanel(props) {
      const [view, setView] = react.useState({ loading: true, data: null, error: null })
      const [activeId, setActiveId] = react.useState(null)
      const [browse, setBrowse] = react.useState(null)   // 只看不绑：非团队对话也能翻看任意团队
      const savedTeamRef = react.useRef(null)
      if (savedTeamRef.current === null) {
        try { savedTeamRef.current = window.localStorage.getItem('agiep-last-team') || '' } catch (e) { savedTeamRef.current = '' }
      }
      const [restoredTeam, setRestoredTeam] = react.useState(false)
      // 点了"暂停"之后，日志里可能还没写 turn/end，先本地把它从"在跑"里摘掉，60 秒后失效
      const [stoppedAt, setStoppedAt] = react.useState({})
      const [showModels, setShowModels] = react.useState(false)   // 建组后也能改「负责人可换的模型」名单
      // 全局 teamTools：团队工具什么时候下发（auto 只在成员/负责人会话 / always 每个会话 / never 从不）。
      // 它不属于某一个队，所以放团队页顶部当一枚「全局」芯片，不塞进建队表单。
      const [ttMode, setTtMode] = react.useState(null)
      react.useEffect(function () {
        let alive = true
        fetch('/api/agiep-2048/config', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : null })
          .then(function (j) { if (alive && j && j.config && typeof j.config.teamTools === 'string') setTtMode(j.config.teamTools) })
          .catch(function () { /* 拿不到就按默认显示 */ })
        return function () { alive = false }
      }, [])
      // 模式：team_* 工具什么时候加载（auto 只在开了团队的对话 / always 每个对话 / never 从不）。
      // 以前只存在于 profile patch，面板里改不了 —— 加进面板，和团队工具开关放一排。


      // 右栏默认页签：群聊。切换会话时的复位也读它 —— 单一真源，别再各写一个字面量（12-07 加页签后
      // 复位那句还停在旧的 'board'，于是首帧就被 effect 顶成任务板，「默认群聊」名存实亡）
      const PANE_DEFAULT = 'chat'
      const [logData, setLogData] = react.useState({ loading: false, events: [], error: null })
      // 右栏三个视图：群聊 / 任务板 / 工作日志（设计库「滑块标签页」）。默认群聊 —— 天天说的话比待审议的活更常用
      const [paneTab, setPaneTab] = react.useState(PANE_DEFAULT)
      // 群聊页：历史消息 + 输入草稿 + 发送中（数据来自后端 /team/chat）
      const [chatData, setChatData] = react.useState({ loading: false, messages: [], error: null })
      const [chatDraft, setChatDraft] = react.useState('')
      const [chatSending, setChatSending] = react.useState(false)
      // @ 点名：输入框打 @ 就弹候选（全体 / 负责人 / 每个成员），↑↓ 选、Enter 或 Tab 落词、Esc 收起；弹出期间群聊列表冻结不跟着滚
      const [mention, setMention] = react.useState(null)   // { start, end, q, hi, items }
      const mentionTa = react.useRef(null)
      const mentionFrozen = react.useRef(null)            // 弹出那一刻的列表滚动位置
      const mentionTargets = function () {
        const items = [{ key: 'all', label: '全体', note: 'all', insert: '@全体' }]
        const ms = (team && team.members) || []
        const lead = ms.find(function (m) { return m.isLead === true }) || null
        if (lead && lead.role) items.push({ key: lead.id, label: lead.role, note: '负责人', insert: '@' + lead.role })
        for (const m of ms) {
          if (!m || m === lead || !m.role) continue
          items.push({ key: m.id, label: m.role, note: m.paused ? '已暂停' : '', insert: '@' + m.role })
        }
        // 同名角色（两个成员都叫「检索」）只留一条：后端按角色名匹配，一条就够，重名时标人数
        const seen = {}
        const out = []
        for (const it of items) {
          const prev = seen[it.insert]
          if (prev) { prev.dupes = (prev.dupes || 1) + 1; prev.note = prev.dupes + ' 人'; continue }
          it.dupes = 1
          seen[it.insert] = it
          out.push(it)
        }
        return out
      }
      const mentionSync = function (value, caret) {
        const before = String(value || '').slice(0, caret)
        const m = /@([^\s@]*)$/.exec(before)
        if (!m) { setMention(null); return }
        const start = caret - m[0].length
        if (start > 0 && /[A-Za-z0-9_.+@-]/.test(before.charAt(start - 1))) { setMention(null); return }  // 只挡词内 @（邮箱 / a@b / 昵称中间），汉字、全角标点、空格都放行
        const q = m[1]
        const items = mentionTargets().filter(function (it) {
          return !q || it.insert.slice(1).indexOf(q) === 0 || String(it.label || '').indexOf(q) >= 0
        })
        setMention(items.length ? { start: start, end: caret, q: q, hi: 0, items: items } : null)
      }
      const mentionPick = function (it) {
        if (!it) { setMention(null); return }
        const cur = String(chatDraft || '')
        const start = mention ? mention.start : cur.length
        const end = mention ? mention.end : cur.length
        const next = cur.slice(0, start) + it.insert + ' ' + cur.slice(end)
        setChatDraft(next)
        setMention(null)
        const caret = start + it.insert.length + 1
        window.setTimeout(function () {
          const el = mentionTa.current
          if (!el) return
          try { el.focus(); el.setSelectionRange(caret, caret) } catch (e) { /* 老宿主没有 setSelectionRange 就算了 */ }
        }, 0)
      }
    const tabRefs = react.useRef([])
    // 三个页签的顺序只留这一份：滑块白框按同一份表取下标。上一版量框时手写 board→0 / log→1 / chat→2，
    // 而渲染顺序是 chat/board/log，于是白框永远套在别的页签上，看着像「框错了」。
    const PANE_TABS = [["chat", "群聊"], ["board", "任务板"], ["log", "日志"], ["memory", "记忆"]]
    const [ink, setInk] = react.useState({ left: 0, width: 0 })
    // 左侧成员栏折叠（设计库「侧边栏折叠」）：文字先淡出，宽度再收成图标条。
    // 关键：展开宽度只依赖**外层容器**宽度，绝不读左栏自己的宽度 —— 上一版读了，
    // 折叠后再展开就把它自己的 56px 当成目标宽度，于是"得切面板才能完全展开"。
    const splitRef = react.useRef(null)
    const [splitW, setSplitW] = react.useState(0)
    const [rail, setRail] = react.useState(function () {
      try { return window.localStorage.getItem('agiep-rail') === '1' } catch { return false }
    })
    // 从图标条点进来的那个成员：展开后滚到它。**这个 useState 上一版漏了声明**（那次 edit 失败），
    // 结果 focusMember 直接 ReferenceError，整个团队面板白屏 —— 交付前必须跑"引用未声明"扫描，见 doc §自审。
    const [focusMember, setFocusMember] = react.useState(null)
    react.useEffect(function () {
      const el = splitRef.current
      if (!el) return
      const apply = function (w) { if (w > 0) setSplitW(w) }
      apply(el.getBoundingClientRect().width)
      if (typeof window.ResizeObserver !== 'function') {
        const onResize = function () { apply(el.getBoundingClientRect().width) }
        window.addEventListener('resize', onResize)
        return function () { window.removeEventListener('resize', onResize) }
      }
      const ro = new window.ResizeObserver(function (entries) {
        const w = entries[0] && entries[0].contentRect ? entries[0].contentRect.width : 0
        apply(w)
      })
      ro.observe(el)
      return function () { ro.disconnect() }
    }, [view.data])
    const toggleRail = function () {
      const next = !rail
      setRail(next)
      setFocusMember(null)
      try { window.localStorage.setItem('agiep-rail', next ? '1' : '0') } catch {}
    }
    // 从图标条点进来：展开 + 记住是谁，展开后把那张卡拉进视野
    const expandTo = function (memberId) {
      setFocusMember(memberId)
      if (!rail) { scrollToMember(memberId); return }
      setRail(false)
      try { window.localStorage.setItem('agiep-rail', '0') } catch {}
    }
    const scrollToMember = function (memberId) {
      window.setTimeout(function () {
        const hosts = document.querySelectorAll('[data-agiep-team]')
        const host = hosts.length ? hosts[hosts.length - 1] : null   // 后挂载的那个才是当前面板
        const el = host && host.querySelector('[data-member="' + memberId + '"]')
        if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }, 340)   // 等展开过渡（.14s 延迟 + .3s 时长）走完再滚
    }
    react.useEffect(function () {
      if (!focusMember || rail) return
      scrollToMember(focusMember)
      const timer = window.setTimeout(function () { setFocusMember(null) }, 1400)
      return function () { window.clearTimeout(timer) }
    }, [focusMember, rail])
    // 展开宽度 = 外层宽度的 46%（px，和折叠的 56px 同单位，过渡才平滑）
    const openW = splitW ? Math.max(200, Math.round(splitW * 0.46)) : 0
    react.useEffect(function () {
      const measure = function () {
        const idx = PANE_TABS.findIndex(function (q) { return q[0] === paneTab })
        const el = tabRefs.current[idx < 0 ? 0 : idx]
        if (!el) return
        setInk({ left: el.offsetLeft, width: el.offsetWidth })
      }
      const raf = window.requestAnimationFrame(measure)
      window.addEventListener('resize', measure)
      return function () { window.cancelAnimationFrame(raf); window.removeEventListener('resize', measure) }
    }, [paneTab, view.data])
      const [tick, setTick] = react.useState(0)
      const [models, setModels] = react.useState([])
      const [ver, setVer] = react.useState(null)
      const hostRef = react.useRef(null)

      function loadModels(attempt) {
        const n = attempt || 0
        return fetch('/api/agiep-2048/models', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) {
            if (!j || !j.ok) return
            const groups = j.groups || []
            setModels(groups)
            setVer({ v: j.version || '', rev: j.rev || '' })
            if (!groups.length && n < 3) return new Promise(function (res) { setTimeout(res, 1500 * (n + 1)) }).then(function () { return loadModels(n + 1) })
          })
          .catch(function () { /* 拿不到就只显示「默认模型」 */ })
      }
      const refreshModels = react.useCallback(function () { return loadModels(0) }, [])

      react.useEffect(function () { refreshModels() }, [refreshModels])
      // 浮窗顶部那个「新建团队」直接落到建队表单上：不再先给一张空状态让人再点一次。
      // 依赖里带 view.data：首帧数据还没到，等团队表读回来再判断，否则会被上面的「换会话清状态」effect 抹掉。
      const doneCreateTick = react.useRef(0)
      react.useEffect(function () {
        const tick = (props && props.createTick) || 0
        if (!tick || tick === doneCreateTick.current) return
        if (!view.data) return
        if ((view.data.teams || []).length) { doneCreateTick.current = tick; return }
        doneCreateTick.current = tick
        try { refreshModels() } catch (e) { /* 模型列表拿不到也能建，只是下拉空着 */ }
        setActiveId('__new__')
      }, [props && props.createTick, view.data])

      react.useEffect(function () {
        let alive = true
        const load = async function () {
          try {
            const res = await fetch('/api/agiep-2048/team', { headers: { accept: 'application/json' } })
            if (!res.ok) throw new Error('HTTP ' + res.status)
            const json = await res.json()
            if (alive) setView({ loading: false, data: json, error: json && json.ok === false ? String(json.error) : null })
          } catch (e) {
            if (alive) setView(function (v) { return { loading: false, data: v.data, error: String((e && e.message) || e) } })
          }
        }
        load()

        // 只在「页面可见 + 面板在视口内」时轮询；内容没变就不 setState，避免无谓重渲染。
        let timer = null
        let lastSig = ''
        let lastEtag = ''
        const poll = async function () {
          if (document.hidden) return
          if (hostRef.current && !hostRef.current.isConnected) return
          try {
            // If-None-Match：内容没变服务端回 304（零拷贝），省一条全量 JSON 的解析与重渲染
            const res = await fetch('/api/agiep-2048/team', { headers: { accept: 'application/json', 'if-none-match': lastEtag } })
            if (res.status === 304) return
            if (!res.ok) return
            const et = res.headers.get('etag')
            if (et) lastEtag = et
            const json = await res.json()
            const sig = json && json.rev ? json.rev : JSON.stringify((json && json.teams) || [])
            if (!alive || sig === lastSig) return
            lastSig = sig
            setView({ loading: false, data: json, error: json && json.ok === false ? String(json.error) : null })
          } catch (e) { /* 网络抖动忽略，下一拍再试 */ }
        }
        const start = function () { if (!timer) timer = setInterval(poll, 5000) }
        const stop = function () { if (timer) { clearInterval(timer); timer = null } }
        const onVis = function () { if (document.hidden) stop(); else { poll(); start() } }
        const io = typeof IntersectionObserver === 'function' && hostRef.current
          ? new IntersectionObserver(function (es) { if (es[0] && es[0].isIntersecting) { poll(); start() } else stop() })
          : null
        if (io) io.observe(hostRef.current); else start()
        document.addEventListener('visibilitychange', onVis)
        return function () {
          alive = false
          stop()
          if (io) io.disconnect()
          document.removeEventListener('visibilitychange', onVis)
        }
      }, [tick])

      // 浮窗（自挂载根）拿不到宿主的 session prop：退回下面 publish 到 window 的那个值，否则「本对话当负责人」会整档消失
      const sid = String((props && (props.sessionId || (props.session && props.session.id))) || sidFromPage() || '').replace(/^session-/, '')
      // 切换对话（会话 id 变了）就把「翻看哪个团队 / 展开哪个团队 / 右栏在哪个 tab / 聚焦谁」全部复位。
      // 必须写在 sid 声明之后：写在前面时依赖数组 [sid] 在渲染期求值 → TDZ ReferenceError → 整块白屏。
      react.useEffect(function () {
        setBrowse(null)
        setActiveId(null)
        setShowModels(false)
        setPaneTab(PANE_DEFAULT)
        setFocusMember(null)
      }, [sid])
      // 把 sid 发布给自挂载的浮窗（浮窗没有 props.session）：会话级记忆开关要用它。
      react.useEffect(function () {
        if (!sid) return
        try {
          window.__agiepSid = sid
          window.dispatchEvent(new CustomEvent('agiep-sid-known', { detail: { sid: sid } }))
        } catch (e) { /* 老宿主 */ }
      }, [sid])
      const allTeams = ((view.data && view.data.teams) || []).slice().sort(function (a, b) {
        const atOf = function (t) { return Number(t && (t.lastActiveAt || t.updatedAt)) || Number(t && t.createdAt) || 0 }
        return atOf(b) - atOf(a) || (Number(b && b.createdAt) || 0) - (Number(a && a.createdAt) || 0)
      })
      // 「这个对话属于哪个团队」= 它自己是其中某个成员的会话（不再用"绑定"这套）
      const mine = sid ? allTeams.filter(function (t) { return (t.members || []).some(function (m) { return m.sessionId === sid }) }) : []
      const bound = mine[0] || null
      const teams = allTeams
      const showList = browse === '__list__'
      // 没绑团队的对话也直接给一个"预览对象"（最近活跃的那个队），不用先点一下才看得见内容
      const defaultPreview = !bound && teams.length ? teams[0] : null
      const previewTeam = showList ? null
        : (browse ? teams.filter(function (t) { return t.id === browse })[0] || null : defaultPreview)
      const team = showList ? null : (previewTeam || bound || teams.filter(function (t) { return t.id === activeId })[0] || (sid ? null : teams[0]) || null)
      // 记住上次打开的团队：数据到位后如果本机记着且该队还在，就恢复查看它；否则清理死记录
      react.useEffect(function () {
        if (restoredTeam || view.loading || !view.data) return
        const saved = savedTeamRef.current || ''
        if (saved && allTeams.some(function (t) { return t.id === saved })) { setBrowse(saved); setActiveId(null) }
        else if (saved) { try { window.localStorage.removeItem('agiep-last-team') } catch (e) {} }
        setRestoredTeam(true)
      }, [restoredTeam, view.loading, view.data])
      // 当前显示的团队记下来；在「全部团队」页或建队表单时不清空上次打开的团队
      react.useEffect(function () {
        if (!restoredTeam || view.loading || !view.data) return
        if (showList || activeId === '__new__') return
        if (!team || !team.id) return
        try { window.localStorage.setItem('agiep-last-team', team.id) } catch (e) {}
      }, [restoredTeam, view.loading, view.data, showList, activeId, team ? team.id : ''])
      // 把「正在看哪个队 / 是否在全部团队页」告诉浮窗头部；头部不能再凭 teams[0] 猜。
      react.useEffect(function () {
        if (typeof props.onTeamView !== 'function') return
        if (view.loading || !view.data) return
        if (team) props.onTeamView({ id: team.id, name: team.name }, 'team')
        else if (showList) props.onTeamView(null, 'list')
        else props.onTeamView(null, 'none')
      }, [props.onTeamView, team ? team.id : '', team ? team.name : '', showList, view.loading, view.data])
      // 非团队对话不该停在团队页：宿主默认选中了我们的视图（插件改不了宿主的默认选择），
      // 于是在「确认这个对话没有团队」之后自己点回「对话」tab。三条硬约束（上一版缺的就是第 1 条，结果有团队也被弹出去）：
      //   1) 数据没加载完不判断（首帧 allTeams=[] ⇒ bound=null，会误判成"没团队"）；
      //   2) 500ms 后再复核一次（加载完才发现有团队 → 不点）；
      //   3) 只在确实点成功后才记住"这个会话已处理过"，失败不落锁。
      // 逃生开关：localStorage.agiep-noreturn='1'
      const autoBack = react.useRef('')
      const boundRef = react.useRef(null)
      boundRef.current = bound
      react.useEffect(function () {
        if (!sid || browse) return
        if (view.loading || !view.data) return          // 1) 还在加载，别急着判断
        if (bound) return
        if (autoBack.current === sid) return
        try { if (window.localStorage.getItem('agiep-noreturn') === '1') return } catch {}
        // 0) 用户自己点的团队 tab → 一律尊重（弹回去是最烦的那种"聪明"）
        if (Date.now() - (window.__agiepTeamTabClickAt || 0) < 6000) return
        const timer = window.setTimeout(function () {
          if (boundRef.current) return                   // 2) 这 500ms 里加载出了团队就别弹
          try {
            const lists = document.querySelectorAll('[role="tablist"]')
            for (let i = 0; i < lists.length; i++) {
              const items = lists[i].querySelectorAll('[role="tab"], button, li')
              for (let k = 0; k < items.length; k++) {
                if ((items[k].textContent || '').trim() === '对话') {
                  items[k].click()
                  autoBack.current = sid                  // 3) 只有点成功才落锁
                  return
                }
              }
            }
          } catch { /* 宿主结构变了就放弃，不影响面板本身 */ }
        }, 600)
        return function () { window.clearTimeout(timer) }
      }, [sid, bound, browse, view.loading, view.data])
      // 顶部那条「全部团队 + 各团队」是常驻条：切换查看的团队 / 切换查看模式时把面板滚回顶部，
      // 它的位置就永远在顶上，不会因为上面多了一张卡、少了一张卡而上下跳。
      react.useEffect(function () {
        try { if (hostRef.current) hostRef.current.scrollTop = 0 } catch (e) { /* 宿主结构变了就算了，不影响面板本身 */ }
      }, [browse, activeId, team ? team.id : ''])
      // 面板默认停在群聊：换团队 / 换会话时重置一次，不把上次停在的页带过来。
      react.useEffect(function () { setPaneTab('chat') }, [team ? team.id : '', sid])

      // 浮窗顶部队伍快捷条：只显示一排，放不下的收进「全部团队」。按实际宽度算能放几个（隐藏项仍占布局但不可见，宽度变化后能重新放出来）
      const embStripRef = react.useRef(null)
      const [embMax, setEmbMax] = react.useState(999)
      react.useEffect(function () {
        const el = embStripRef.current
        if (!el) return
        const measure = function () {
          let used = 0
          let fit = 0
          const kids = el.children
          const avail = el.clientWidth
          for (let i = 0; i < kids.length; i++) {
            const w = kids[i].getBoundingClientRect().width + 6
            if (used + w > avail + 1) break
            used += w
            fit += 1
          }
          setEmbMax(function (m) { return m === fit ? m : fit })
        }
        measure()
        if (typeof window.ResizeObserver !== 'function') {
          window.addEventListener('resize', measure)
          return function () { window.removeEventListener('resize', measure) }
        }
        const ro = new window.ResizeObserver(measure)
        ro.observe(el)
        return function () { ro.disconnect() }
      }, [view.data, team ? team.id : '', props.embedded])

      // 日志页：切到这页才拉，5 秒一刷；数据全部来自会话日志，不调模型
      react.useEffect(function () {
        if (!team) return undefined
        const tid = team.id
        let alive = true
        let timer = null
        const load = async function () {
          try {
            const res = await fetch('/api/agiep-2048/log?teamId=' + encodeURIComponent(tid) + '&limit=120', { headers: { accept: 'application/json' } })
            const json = await res.json().catch(function () { return {} })
            if (!alive) return
            setLogData({ loading: false, events: (json && json.events) || [], error: json && json.ok === false ? String(json.error) : null })
          } catch (e) {
            if (alive) setLogData(function (v) { return { loading: false, events: v.events, error: String((e && e.message) || e) } })
          }
        }
        setLogData(function (v) { return { loading: true, events: v.events, error: null } })
        load()
        timer = setInterval(load, 5000)
        return function () { alive = false; if (timer) clearInterval(timer) }
      }, [team && team.id])
      const members = (team && team.members) || []
      // "在跑"必须看回合是否收尾（running），不能看"最近有没有写入"——
      // 暂停之后日志还会写几条尾巴事件，用 active 会继续显示"在跑"。
      const justStopped = function (id) {
        const t = stoppedAt[id]
        return !!t && Date.now() - t < 60000
      }
      const live = members.filter(function (m) { return m.session && m.session.running && !justStopped(m.id) }).length

      const refresh = function () { loadTeamTags(true); setTick(function (n) { return n + 1 }) }

      // 团队页上把对话输入框藏掉（必须放在 const team 之后：依赖数组在渲染期求值，
      // 放前面会命中 TDZ，整个面板白屏——这是本插件踩过的坑）。
      react.useEffect(function () {
        if (team && team.id) document.body.setAttribute('data-agiep-team-view', '1')
        else document.body.removeAttribute('data-agiep-team-view')
        return function () { document.body.removeAttribute('data-agiep-team-view') }
      }, [team ? team.id : ''])

      const markStopped = function (ids) {
        const now = Date.now()
        setStoppedAt(function (prev) {
          const next = Object.assign({}, prev)
          for (const id of ids || []) next[id] = now
          return next
        })
        // 60 秒后自动过期，重新以日志里的 turn 状态为准
        setTimeout(function () { setStoppedAt({}) }, 61000)
      }

      // 团队工具开关：关着的时候 team_* 工具根本没注册进工具集（宿主按 when 求值）。
      const modeList = (view.data && view.data.modeOn) || []
      const modeOn = !!sid && modeList.indexOf(sid) >= 0
      const wtOn = !!(team && team.worktree && team.worktree.on)

      const toggleMode = function () {
        if (!sid) return
        act('mode', { sessionId: sid, on: !modeOn })
          .then(refresh)
          .catch(function (e) { agiepToast(String((e && e.message) || e)) })
      }
      const toggleWt = function () {
        if (!team) return
        act('worktree', { teamId: team.id, on: !wtOn })
          .then(refresh)
          .catch(function (e) { agiepToast(String((e && e.message) || e)) })
      }

      // 浮窗「⋯ 团队设置」菜单：低频开关与危险操作收进菜单，正文只留成员与工作区。
      react.useEffect(function () {
        if (typeof props.onTeamActions !== 'function') return
        if (!props.embedded || !team) { props.onTeamActions(null); return }
        props.onTeamActions(function () {
          const t = team
          const sayM = (t.sayMode && t.sayMode.mode) === 'interrupt' ? 'interrupt' : 'queue'
          const cfM = (t.conflict && t.conflict.mode) || 'abort'
          const lgOn = !!(t.leadGuard && t.leadGuard.on)
          const apM = t.approvalMode === 'user'
          const wt = !!(t.worktree && t.worktree.on)
          return [
            { label: '全部团队', value: (allTeams.length || '') + ' 队 ›', run: function () { setBrowse('__list__'); setActiveId(null) } },
            { label: '团队工具（本对话）', value: modeOn ? '已开' : '关', active: modeOn, run: toggleMode },
            { label: '一任务一环境', value: wt ? '已开' : '关', active: wt, run: toggleWt },
            { label: '负责人动手隔离', value: lgOn ? '已开' : '关', active: lgOn, run: function () { act('leaguard', { teamId: t.id, on: !lgOn }).then(refresh).catch(function (e) { agiepToast(String((e && e.message) || e)) }) } },
            { label: '成员权限', value: apM ? '我审' : '负责人代审', run: function () { act('approvalmode', { teamId: t.id, mode: apM ? 'lead' : 'user' }).then(refresh).catch(function (e) { agiepToast(String((e && e.message) || e)) }) } },
            { label: '补话默认方式', value: sayM === 'interrupt' ? '插话' : '排队', run: function () { act('saymode', { teamId: t.id, mode: sayM === 'interrupt' ? 'queue' : 'interrupt' }).then(refresh).catch(function (e) { agiepToast(String((e && e.message) || e)) }) } },
            { label: '合并冲突处理', value: (cfM === 'delegate' ? '派它解' : cfM === 'keep' ? '留仓库' : '交给我') + ' ›', run: function () {
              const order = ['abort', 'delegate', 'keep']
              const next = order[(order.indexOf(cfM) + 1) % 3]
              act('conflict', { teamId: t.id, mode: next }).then(refresh).catch(function (err) { agiepToast(String((err && err.message) || err)) })
            } },
            { sep: true },
            { label: '代审记录', run: function () {
              act('approvals', { limit: 8 }).then(function (j) {
                const rows = (j && j.rows) || []
                if (!rows.length) { agiepToast('还没有代审记录'); return }
                agiepToast(rows.map(function (r) { return (r.at || '').replace('T', ' ').slice(0, 19) + '  ' + (r.member || '?') + '  ' + (r.decision || '') }).join('\n'))
              }).catch(function (e) { agiepToast(String((e && e.message) || e)) })
            } },
            { label: '暂停全体', run: function () {
              const ids = members.map(function (x) { return x.id })
              if (!window.confirm('让「' + t.name + '」这 ' + ids.length + ' 位成员停下手上的活？')) return
              act('stop', { teamId: t.id, memberIds: ids }).then(function (r) {
                if (r && r.ok === false) agiepToast('有成员没停下')
                markStopped(members.map(function (x) { return x.id })); refresh()
              }).catch(function (e) { agiepToast(String((e && e.message) || e)) })
            } },
            { label: '删除团队（保留会话）', danger: true, run: function () {
              if (!window.confirm('删除团队「' + t.name + '」？成员会话不会被删。')) return
              act('delete', { teamId: t.id }).then(function () { notifyTeamsChanged(); refresh() }).catch(function (e) { agiepToast(String((e && e.message) || e)) })
            } },
          ]
        })
      }, [props.embedded, props.onTeamActions, team, modeOn, allTeams.length])

      // 两个开关长得一样、位置也放一起：团队名那一行，或没团队时的绑定卡标题行。
      const modeBtn = function (extraStyle) {
        return h('button', {
          type: 'button',
          style: Object.assign({}, modeOn ? S.chipLive : S.chip, extraStyle || null),
          title: modeOn
            ? '这个对话已开团队工具：team_create / team_list / team_send / team_assign / team_report / team_worktree / team_set_model 都能调'
            : '关着的时候这 7 个 team_* 工具不加载。点一下打开（建组后会自动打开）',
          onClick: toggleMode,
        }, modeOn ? '团队工具 已开' : '团队工具 关')
      }

      const bindPanel = h('div', { style: S.card },
        // 没团队时头两行（标题 + 说明）由下面的空状态卡承担，不再各来一遍；
        // 有团队（或列表视图）才用这行标题 + 团队工具开关。
        allTeams.length
          ? h('div', { style: S.rowHead },
              h('span', { style: S.role }, mine.length ? ('这个对话属于「' + mine[0].name + '」') : '这个对话不属于任何团队'),
              modeBtn({ marginLeft: 'auto' }))
          : null,
        allTeams.length
          ? h('div', { style: S.note }, !sid ? '拿不到当前会话 id。'
              : (mine.length
                  ? '下面是全部团队；点「查看」看别的队，点「返回当前团队」回到它。团队跟着成员会话走。'
                  : '下面是本机的团队，点「查看」看内容。团队跟着成员会话走，不用绑。'))
          : null,
        allTeams.length
          ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
              allTeams.map(function (t) {
                return h('div', {
                  key: t.id,
                  style: { display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 8px', borderRadius: '6px', fontSize: '12px',
                    border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)' },
                },
                  h(TeamTag, { tag: t.tag, size: 16 }),
                  h('span', { style: { flex: '1 1 auto' } },
                    t.name + '（' + (t.members || []).length + ' 人）' + ((t.members || []).some(function (m) { return m.sessionId === sid }) ? ' · 当前对话在这里' : '')),
                  h('button', { type: 'button', style: S.btnGhost, title: '只看这个队', onClick: function () { setBrowse(t.id) } }, '查看'))
              }))
          : activeId === '__new__' ? null : h('div', { className: 'agiep-team-empty' },
              h('span', { className: 'agiep-team-empty-ico', 'aria-hidden': 'true' }, ICON_TEAM),
              h('div', { className: 'agiep-team-empty-main' },
                h('div', { className: 'agiep-team-empty-t' }, '这个对话不属于任何团队'),
                h('div', { className: 'agiep-team-empty-d' }, '团队跟着成员会话走，不用绑定。' + ((props && props.embedded) ? '点上面的「新建团队」起一个。' : '点下面的「新建团队」起一个。')),
                sid ? null : h('div', { className: 'agiep-team-empty-note' }, '注：拿不到当前会话 id——这个面板是自挂载的，到对话里打开一次面板就会带上。'))),
        h('div', { style: S.rowHead },
          activeId === '__new__' || (!allTeams.length && props && props.embedded) ? null
            : h('button', { type: 'button', style: S.btnGhost, onClick: function () { setActiveId('__new__') } }, '+ 新建团队'),
          mine.length
            ? h('button', { type: 'button', style: S.btnGhost, onClick: function () { setBrowse(null) } }, '返回当前团队')
            : null),
        activeId === '__new__' ? h(CreateForm, { sessionId: sid, models: models, onRefresh: refreshModels,
          // 「负责人可换的模型」这块全局设置搬进表单末尾，跟着表单一起滚，不再被面板底边裁掉
          allowlist: h(AllowlistEditor, { flat: true }),
          onCancel: function () { setActiveId(null) },
          onCreated: function () { setActiveId(null); refresh() } }) : null,
        // 「全部团队」页也能改这条全局设置：负责人能换哪些模型（对所有团队生效）
        activeId === '__new__' ? null : h('div', { style: { marginTop: '2px', paddingTop: '8px',
          borderTop: '1px dashed color-mix(in srgb, currentColor 12%, transparent)' } },
          h(AllowlistEditor, { flat: true }),
          h(TeamDefaultsCard, {})))

      const KIND_LABEL = { 'user/message': '派活', 'assistant/message': '回复', 'tool/call': '工具', 'turn/end': '收尾', 'session/end-seed': '结束' }
      // 工作日志 = 时间线（设计库：时间线，左侧竖线串节点，最新一条带脉冲）
      const evs = logData.events || []
      // 后端 /team/log 是时间倒序（新的在上）；这里翻成升序：老的在上、新的在下，最新一条在末尾带脉冲
      const evsAsc = evs.slice().sort(function (a, b) { return (Number(a && a.t) || 0) - (Number(b && b.t) || 0) })
      const logPanel = h('div', { style: { display: 'flex', flexDirection: 'column', fontSize: '11.5px', minWidth: 0 } },
        logData.error ? h('div', { style: S.err }, logData.error) : null,
        evs.length
          ? h('ul', { className: 'agiep-tl', style: { margin: 0, padding: '2px 0 0 0', listStyle: 'none', position: 'relative' } },
              evsAsc.map(function (e, i) {
                const d = new Date(e.t)
                const pad = function (n) { return ('0' + n).slice(-2) }
                const sameDay = d.toDateString() === new Date().toDateString()
                const when = sameDay ? pad(d.getHours()) + ':' + pad(d.getMinutes())
                  : (pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()))
                // teamLogView 是时间倒序（新的在上），"最新一条"在最前面；脉冲别落在最老那条上
                const last = i === evsAsc.length - 1
                return h('li', { key: i, className: 'agiep-ev', style: { padding: '0 0 9px 20px', position: 'relative' } },
                  h('span', { className: 'agiep-dot ' + (last ? 'now' : 'done'), title: last ? '最新一条' : '已记录' }),
                  h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 } },
                    h('span', { style: { fontWeight: 600, color: e.isLead ? '#7c3aed' : 'var(--dsw-alias-label-primary, #1f2329)',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, e.role),
                    h('span', { style: { color: 'var(--dsw-alias-label-tertiary, #9ca3af)', flex: '0 0 auto' } }, KIND_LABEL[e.kind] || e.kind),
                    h('span', { className: 'agiep-tl-time', style: { marginLeft: 'auto', flex: '0 0 auto',
                        color: 'var(--dsw-alias-label-tertiary, #9ca3af)' } }, when)),
                  h('div', { title: e.text, style: { marginTop: '1px', lineHeight: '1.6', minWidth: 0, overflowWrap: 'anywhere',
                      color: 'var(--dsw-alias-label-secondary, #4b5563)',
                      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, e.text))
              }))
          : h('div', { style: S.note }, logData.loading ? '读取日志…' : '这个队还没有日志事件'),
        evs.length ? h('div', { style: Object.assign({}, S.note, { marginTop: '4px' }) }, '共 ' + evs.length + ' 条 · 每 5 秒刷新') : null)

      // ── 群聊页（第三个 tab）：历史来自后端 /team/chat（jsonl 落盘，重启不丢）；切到这页才拉、5 秒一刷 ──
      react.useEffect(function () {
        if (!team || paneTab !== 'chat') return undefined
        const tid = team.id
        let alive = true
        const load = async function () {
          try {
            const res = await fetch('/api/agiep-2048/team/chat?op=history&teamId=' + encodeURIComponent(tid) + '&limit=80', { headers: { accept: 'application/json' } })
            const json = await res.json().catch(function () { return {} })
            if (!alive) return
            setChatData({ loading: false, messages: (json && json.messages) || [], error: json && json.ok === false ? String(json.error) : null })
          } catch (e) {
            if (alive) setChatData(function (v) { return { loading: false, messages: v.messages, error: String((e && e.message) || e) } })
          }
        }
        setChatData(function (v) { return { loading: true, messages: v.messages, error: null } })
        load()
        const timer = setInterval(load, 5000)
        return function () { alive = false; clearInterval(timer) }
      }, [team && team.id, paneTab])

      // ── 贴底跟随：群聊 / 任务板 / 日志 共用一套 ──
      // 触发：新消息、新任务、新日志进来时，用户本来贴着底部才滚到底
      // 离开：用户手动往上滚（距底 > 48px）就关掉这一页的跟随，之后新内容一个像素都不动他的位置
      // 恢复：用户自己滚回距底 ≤ 48px，自动恢复跟随
      const STICK_PX = 48
      const stickBottom = react.useRef({ chat: true, board: true, log: true })
      const nearBottom = function (el, th) {
        if (!el) return true
        return (el.scrollHeight - el.scrollTop - el.clientHeight) <= (th == null ? STICK_PX : th)
      }
      const scrollBoxFor = function (which) {
        try { return document.querySelector(which === 'chat' ? '.agiep-chat-list' : '.agiep-pane-scroll.agiep-pane-r') } catch (e) { return null }
      }
      const followBottom = function (which) {
        if (!stickBottom.current[which]) return
        const box = scrollBoxFor(which)
        if (box) box.scrollTop = box.scrollHeight
      }

      // 三个页签同一套贴底规则：切过去从「贴底」开始，并立刻停在最下面（最新那条）
      react.useEffect(function () {
        if (!team) return undefined
        stickBottom.current[paneTab] = true
        const t = setTimeout(function () { followBottom(paneTab) }, 0)
        return function () { clearTimeout(t) }
      }, [paneTab, team ? team.id : ''])

      const chatMsgs = chatData.messages || []
      // 新消息到达：本来贴着底部才滚（候选弹出期间列表冻结，见下）
      react.useEffect(function () {
        if (mention) {
          const frozen = document.querySelector('.agiep-chat-list')
          if (frozen && mentionFrozen.current !== null) frozen.scrollTop = mentionFrozen.current
          return
        }
        followBottom('chat')
      }, [chatMsgs.length, paneTab, mention])
      react.useEffect(function () {
        // 候选刚弹出来时记下列表当前位置；收起后放开跟随
        if (!mention) { mentionFrozen.current = null; return }
        const box = document.querySelector('.agiep-chat-list')
        if (box && mentionFrozen.current === null) mentionFrozen.current = box.scrollTop
      }, [mention])

      const sendChat = async function () {
        const text = String(chatDraft || '').trim()
        if (!text || chatSending || !team) return
        setChatSending(true)
        try {
          const payload = encodeURIComponent(JSON.stringify({ teamId: team.id, text: text }))
          const res = await fetch('/api/agiep-2048/team/chat?op=say&payload=' + payload, { headers: { accept: 'application/json' } })
          const json = await res.json().catch(function () { return {} })
          if (json && json.ok) {
            stickBottom.current.chat = true   // 自己刚发完：无论之前滚到哪儿，都回到最下面跟随
            setChatDraft('')
            const r2 = await fetch('/api/agiep-2048/team/chat?op=history&teamId=' + encodeURIComponent(team.id) + '&limit=80', { headers: { accept: 'application/json' } })
            const j2 = await r2.json().catch(function () { return {} })
            setChatData({ loading: false, messages: (j2 && j2.messages) || [], error: j2 && j2.ok === false ? String(j2.error) : null })
          } else {
            setChatData(function (v) { return { loading: false, messages: v.messages, error: (json && json.error) || '发送失败' } })
          }
        } catch (e) {
          setChatData(function (v) { return { loading: false, messages: v.messages, error: String((e && e.message) || e) } })
        } finally { setChatSending(false) }
      }

      const chatPanel = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '11.5px',
          minWidth: 0, height: 'calc(100vh - 340px)', minHeight: '220px' } },
        chatData.error ? h('div', { style: S.err }, chatData.error) : null,
        h('div', {
          className: 'agiep-chat-list',
          onScroll: function (e) {
            const el = e.currentTarget
            stickBottom.current.chat = nearBottom(el)
          },
          style: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px', padding: '2px 2px 2px 0' },
        },
          chatMsgs.length
            ? chatMsgs.map(function (m, k) {
                const toTag = (function () {
                  if (!m.reason) return ''
                  if (m.reason === 'all') return '→ 全体'
                  if (m.reason === 'mention') {
                    const names = (m.to || []).map(function (x) { return x.role || x.id }).join('、')
                    return '→ ' + (names || '已点名')
                  }
                  if (m.reason === 'default-lead') return '→ 负责人'
                  return '仅记录'
                })()
                const d = new Date(m.t)
                const pad = function (n) { return ('0' + n).slice(-2) }
                const when = pad(d.getHours()) + ':' + pad(d.getMinutes())
                const mine = m.from === 'user'
                // @提及高亮：把 @角色 / @all 标成品牌色，扫一眼就知道这条点的是谁
                const parts = String(m.text || '').split(/(@[^\s，。,.!?！？:：]+)/g)
                return h('div', { key: k, style: { display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start', minWidth: 0 } },
                  h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '5px', maxWidth: '100%' } },
                    h('span', { style: { fontSize: '10.5px', fontWeight: 600, color: mine ? 'var(--agiep-accent, #2563eb)' : 'var(--dsw-alias-label-secondary, #6b7280)' } }, mine ? '我' : (m.from || '?')),
                    h('span', { style: { fontSize: '10px', color: 'var(--dsw-alias-label-tertiary, #9ca3af)' } }, when)),
                  h('div', { style: { marginTop: '2px', padding: '5px 9px', borderRadius: '9px', maxWidth: '88%', lineHeight: '1.6',
                      background: mine ? 'color-mix(in srgb, var(--agiep-accent, #2563eb) 14%, var(--dsw-alias-bg-layer-2, #fff))' : 'var(--dsw-alias-bg-layer-1, #f7f8fa)',
                      color: 'var(--dsw-alias-label-primary, #111)', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' } },
                    parts.map(function (seg, kk) {
                      return /^@/.test(seg)
                        ? h('span', { key: kk, style: { color: 'var(--agiep-accent, #2563eb)', fontWeight: 600 } }, seg)
                        : h('span', { key: kk }, seg)
                    })),
                  // 这条实际投给了谁：不 @ 时默认是负责人，点名的写名字——一眼看出话有没有人接
                  toTag
                    ? h('div', { style: { fontSize: '10px', marginTop: '1px', color: 'var(--dsw-alias-label-tertiary, #9ca3af)' } }, toTag)
                    : null,
                  )})
            : h('div', { style: S.note }, chatData.loading ? '读取群聊…' : '还没有群聊消息。')),
        h('div', { className: 'agiep-chat-foot' },
        h('div', { style: { position: 'relative', display: 'flex', gap: '6px', alignItems: 'flex-end', flex: '0 0 auto' } },
          // 打 @ 弹候选：键盘 ↑↓ 选、Enter/Tab 落词、Esc 收起；鼠标点也能选（onMouseDown 挡住 blur，否则点下去就没了）
          mention ? h('div', { className: 'agiep-mention', role: 'listbox', 'aria-label': '点名候选',
            style: { position: 'absolute', left: 0, right: 0, bottom: 'calc(100% + 4px)', zIndex: 6, maxHeight: '168px', overflowY: 'auto',
              display: 'flex', flexDirection: 'column', gap: '1px', padding: '3px', borderRadius: '9px',
              background: 'var(--dsw-alias-bg-layer-2, #fff)', color: 'var(--dsw-alias-label-primary, #111)',
              border: '1px solid color-mix(in srgb, var(--dsw-alias-label-primary, #111) 12%, transparent)',
              boxShadow: '0 10px 26px rgba(0,0,0,.16)' } },
            mention.items.map(function (it, k) {
              const on = k === mention.hi
              return h('button', { key: 'mt-' + it.key, type: 'button', role: 'option', 'aria-selected': on ? 'true' : 'false',
                onMouseDown: function (e) { e.preventDefault() },
                onMouseEnter: function () { setMention(Object.assign({}, mention, { hi: k })) },
                onClick: function () { mentionPick(it) },
                style: { display: 'flex', gap: '6px', alignItems: 'baseline', width: '100%', textAlign: 'left', cursor: 'pointer',
                  padding: '4px 8px', borderRadius: '7px', border: 'none', outline: 'none', fontFamily: 'inherit', fontSize: '11.5px',
                  background: on ? 'color-mix(in srgb, var(--agiep-accent, #2563eb) 14%, transparent)' : 'transparent',
                  color: on ? 'var(--agiep-accent, #2563eb)' : 'var(--dsw-alias-label-primary, #111)' } },
                h('span', { style: { fontWeight: on ? 600 : 500 } }, it.label),
                it.note ? h('span', { style: { fontSize: '10px', color: 'var(--dsw-alias-label-tertiary, #9ca3af)' } }, it.note) : null)
            })) : null,
          h('textarea', {
            value: chatDraft, rows: 1, placeholder: '说点什么…（Enter 发送，Shift+Enter 换行）',
            ref: mentionTa,
            onChange: function (e) { const v = e.target.value; setChatDraft(v); mentionSync(v, e.target.selectionStart) },
            onClick: function (e) { const el = e.currentTarget; mentionSync(el.value, el.selectionStart) },
            onBlur: function () { setMention(null) },
            onKeyDown: function (e) {
              if (mention) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const n = mention.items.length
                  const hi = (mention.hi + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n
                  setMention(Object.assign({}, mention, { hi: hi }))
                  return
                }
                if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); mentionPick(mention.items[mention.hi] || mention.items[0]); return }
                if (e.key === 'Escape') { e.preventDefault(); setMention(null); return }
              }
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat() }
            },
            style: { flex: '1 1 auto', minWidth: 0, boxSizing: 'border-box', resize: 'none', padding: '5px 9px',
              borderRadius: '8px', border: 'none', outline: 'none', fontFamily: 'inherit', fontSize: '11.5px', lineHeight: '1.5',
              background: 'var(--dsw-alias-bg-layer-1, #f7f8fa)', color: 'var(--dsw-alias-label-primary, #111)',
              boxShadow: '0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary, #111) 10%, transparent)' },
          }),
          h('button', {
            type: 'button', disabled: chatSending || !String(chatDraft || '').trim(), onClick: sendChat,
            title: '发送（Enter）',
            style: { flex: '0 0 auto', padding: '5px 11px', borderRadius: '8px', border: 'none', outline: 'none', fontFamily: 'inherit',
              fontSize: '11.5px', fontWeight: 600, cursor: (chatSending || !String(chatDraft || '').trim()) ? 'default' : 'pointer',
              background: 'var(--agiep-accent, #2563eb)', color: '#fff',
              opacity: (chatSending || !String(chatDraft || '').trim()) ? 0.45 : 1 },
          }, chatSending ? '发送中…' : '发送')),
        h('div', { style: Object.assign({}, S.note, { fontSize: '10.5px' }) }, '历史落盘，重启不丢 · 不 @ 默认发给负责人 · @角色 只发给它 · @all 全体')))



      // ── 任务板（设计库：数据表格的状态徽标 + 空状态规范；窄栏改成卡片式一行一条）──
      const BOARD_ST = {
        pending: { dot: '#9ca3af', text: '待办' },
        doing: { dot: '#2563eb', text: '进行中' },
        review: { dot: '#d97706', text: '待审议' },
        done: { dot: '#059669', text: '完成' },
        rejected: { dot: '#dc2626', text: '已打回' },
        paused: { dot: '#9ca3af', text: '已暂停' },
      }
      // 任务板：老的在上、新的在下（同一秒创建时保持原顺序）
      const boardTasks = ((team && team.tasks) || []).slice().sort(function (a, b) { return (Number(a && a.createdAt) || 0) - (Number(b && b.createdAt) || 0) })
      // 新任务 / 新日志到达：用户本来贴着底部才跟着滚，否则别动他的位置
      react.useEffect(function () {
        if (paneTab !== 'board') return
        followBottom('board')
      }, [boardTasks.length, paneTab])
      react.useEffect(function () {
        if (paneTab !== 'log') return
        followBottom('log')
      }, [(logData.events || []).length, paneTab])
      const roleNameOf = function (id) {
        const m = (team && team.members || []).find(function (x) { return x.id === id })
        return m ? m.role : (id || '未指派')
      }
      const boardAct = function (t, action, note) {
        if (action === 'reject' && !window.confirm('打回「' + t.subject + '」？它会变成已打回，成员可以接了重做。')) return
        act('board', { teamId: team.id, taskId: t.id, action: action, expectedRevision: t.rev,
          note: note || '', memberId: t.owner || undefined })
          .then(function (j) { if (j && j.ok === false) agiepToast('没改成：' + (j.error || '未知')); refresh() })
          .catch(function (e) { agiepToast(String((e && e.message) || e)) })
      }
      const boardRow = function (t) {
        // displayStatus 是后端给的展示态（暂停的 doing 任务给 'paused'）；老版本没这个字段就按 paused/status 兜
        const st = BOARD_ST[t.displayStatus] || (t.paused ? BOARD_ST.paused : (BOARD_ST[t.status] || BOARD_ST.pending))
        const flags = []
        if (t.openBlockers && t.openBlockers.length) flags.push('⛓ ' + t.openBlockers.length + ' 未完成')
        if (t.clashes && t.clashes.length) flags.push('⚠ 与 ' + t.clashes.map(function (c) { return roleNameOf(c.owner) }).join('、') + ' 同改文件')
        if (t.attempts > 1) flags.push('第 ' + t.attempts + ' 次')
        const canReview = t.status === 'review'
        const canReopen = t.status === 'done' || t.status === 'rejected'
        return h('div', { key: t.id, className: 'agiep-board-row', style: { display: 'flex', flexDirection: 'column', gap: '3px',
            padding: '7px 8px', borderRadius: '8px', minWidth: 0 } },
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 } },
            h('span', { className: 'agiep-badge', style: { flex: '0 0 auto', color: st.dot } },
              h('span', { className: 'agiep-badge-dot', style: { background: st.dot } }), st.text),
            h('span', { title: t.description || t.subject, style: { fontSize: '12px', color: 'var(--dsw-alias-label-primary, #1f2329)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, t.subject)),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '10.5px',
              color: 'var(--dsw-alias-label-tertiary, #9ca3af)', minWidth: 0 } },
            h('span', null, roleNameOf(t.owner)),
            flags.length ? h('span', { style: { color: t.clashes && t.clashes.length ? '#d97706' : 'inherit' } }, '· ' + flags.join(' · ')) : null,
            t.reviewNote ? h('span', { title: t.reviewNote, style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '160px' } }, '批注：' + t.reviewNote) : null,
            h('span', { style: { marginLeft: 'auto', flex: '0 0 auto', display: 'flex', gap: '4px' } },
              canReview ? h('button', { type: 'button', style: Object.assign({}, S.btnGhost, { padding: '1px 6px', fontSize: '10.5px' }),
                onClick: function () { boardAct(t, 'approve') } }, '通过') : null,
              canReview ? h('button', { type: 'button', style: Object.assign({}, S.btnGhost, { padding: '1px 6px', fontSize: '10.5px', color: '#dc2626' }),
                onClick: function () { boardAct(t, 'reject') } }, '打回') : null,
              canReopen ? h('button', { type: 'button', style: Object.assign({}, S.btnGhost, { padding: '1px 6px', fontSize: '10.5px' }),
                onClick: function () { boardAct(t, 'reopen') } }, '重开') : null)))
      }
      const boardPanel = !team ? null : (
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('span', { style: S.note }, boardTasks.length ? boardTasks.length + ' 条' : '还没有任务'),
            h(BoardAdd, { teamId: team.id, members: team.members || [], onDone: refresh })),
          team.reviewCount
            ? h('div', { style: { fontSize: '10.5px', color: '#b45309', background: 'color-mix(in srgb, #d97706 12%, transparent)',
                borderRadius: '6px', padding: '3px 8px' } }, team.reviewCount + ' 条等你审议：通过 = 完成，打回 = 它可以接了重做')
            : null,
          boardTasks.length
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } }, boardTasks.map(boardRow))
            : h('div', { className: 'agiep-empty', 'aria-live': 'polite' },
                h('div', { className: 'agiep-empty-ico', 'aria-hidden': 'true' },
                  h('svg', { width: '24', height: '24', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
                      strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round' },
                    h('path', { d: 'M9 6h10M9 12h10M9 18h7' }),
                    h('path', { d: 'M4 6h1M4 12h1M4 18h1' }))),
                h('h3', null, '任务板还是空的'),
                h('p', null, '负责人还没把活拆成可审议的任务。拆过之后每条都带着完成标准、前置依赖和这次要改哪些文件，交活就在这里通过或打回。'),
                h('button', { type: 'button', className: 'agiep-empty-btn',
                  onClick: function () {
                    const lead = members.find(function (m) { return m.isLead })
                    if (!lead) { agiepToast('这个队没有负责人'); return }
                    act('send', { teamId: team.id, memberId: lead.id,
                      text: '用 team_board_add 把接下来的工作拆成几条任务：每条写清完成标准（description）、前置依赖（blockedBy）和这次要改哪些文件（writeScopes）。' })
                      .then(refresh).catch(function (e) { agiepToast(String((e && e.message) || e)) })
                  } }, '让负责人拆任务')))
      )
      // 团队色挂到根上：所有开启态（毛玻璃 chip）都跟着当前团队的颜色走
      // 「补话」默认发送方式（团队级设置，存在团队存档里；没设过 = 排队，旧行为不变）
      const sayMode = (team && team.sayMode && team.sayMode.mode) === 'interrupt' ? 'interrupt' : 'queue'
      const accentVar = { '--agiep-accent': (team && team.tag && team.tag.color) || '#2563eb' }
      return h('div', { ref: hostRef, style: Object.assign({}, S.root, accentVar), 'data-agiep-team': 'panel' },
        teams.length && !props.embedded
          ? h('div', { className: 'agiep-teams-bar', style: S.head },
              h('button', { key: '__all', type: 'button',
                style: showList ? S.chipLive : S.chip,
                title: '列出全部团队，可以只看不绑',
                onClick: function () { setBrowse('__list__'); setActiveId(null) } }, '全部团队'),
              teams.map(function (t) {
                const active = !!(team && t.id === team.id)
                const color = (t.tag && t.tag.color) || '#2563eb'
                return h('button', {
                  key: t.id, type: 'button',
                  style: active
                    ? Object.assign({}, S.chipLive, { display: 'inline-flex', alignItems: 'center', gap: '5px',
                        background: 'color-mix(in srgb, ' + color + ' 16%, transparent)',
                        color: 'var(--dsw-alias-label-primary, #111)', boxShadow: 'inset 0 0 0 1px ' + color })
                    : Object.assign({}, S.chip, { display: 'inline-flex', alignItems: 'center', gap: '5px' }),
                  onClick: function () { setBrowse(t.id); setActiveId(null) },
                }, h(TeamTag, { tag: t.tag, size: 15 }), h('span', null, t.name))
              }))
          : null,
        (!props.embedded && ver && ver.v)
          ? h('div', { style: { display: 'flex', justifyContent: 'flex-end', marginBottom: '-6px' } },
              h('span', { title: 'dsh-agiep-2048 ' + ver.v,
                style: { fontSize: '10px', color: 'var(--dsw-alias-label-tertiary, #c0c4cc)' } }, 'v' + ver.v))
          : null,
        view.error ? h('div', { style: S.err }, view.error) : null,
        (showList || !team) ? bindPanel : null,
        team && !props.embedded
          ? h('div', null,
              h('div', { style: S.head },
                props.embedded ? null : h(TeamTag, { tag: team.tag, size: 18 }),
                props.embedded ? null : h('span', { style: S.hname }, team.name),
                props.embedded ? null : h('span', { style: S.chip }, members.length + ' 人'),
                props.embedded ? null : h('span', { title: live ? '这些成员当前回合还没收尾' : '没有成员在跑（暂停后立刻归零）', style: live ? S.chipLive : S.chip }, live + ' 在跑'),
                team.reviewCount
                  ? h('span', { title: '有成员交活了，等你通过或打回（右栏任务板）',
                      style: Object.assign({}, S.chipLive, { color: '#b45309',
                        background: 'color-mix(in srgb, #d97706 16%, var(--dsw-alias-bg-layer-2, #fff))',
                        boxShadow: 'inset 0 0 0 1px color-mix(in srgb, #d97706 45%, transparent)' }) },
                      team.reviewCount + ' 待审议')
                  : null,
                modeBtn(),
                h('button', {
                  type: 'button',
                  style: wtOn ? S.chipLive : S.chip,
                  title: wtOn
                    ? '已开：新建成员各拿一份独立 git worktree（仓库旁的 <repo>-wt/），互不抢工作区'
                    : '关着：成员共用同一个目录。打开后新建的成员各开一份 git worktree',
                  onClick: toggleWt,
                }, wtOn ? '一任务一环境 已开' : '一任务一环境 关'),
                h('select', {
                  value: (team.conflict && team.conflict.mode) || 'abort',
                  title: '合并冲突怎么办：交给我 = 回滚后把冲突文件列给你；派它解 = 回滚后把冲突派给这个成员去解；留在仓库 = 不回滚，冲突标记留在源仓库',
                  style: Object.assign({}, S.chip, { cursor: 'pointer',
                    border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)' }),
                  onChange: function (ev) {
                    act('conflict', { teamId: team.id, mode: ev.target.value })
                      .then(refresh)
                      .catch(function (err) { agiepToast(String((err && err.message) || err)) })
                  },
                }, [
                  h('option', { key: 'abort', value: 'abort' }, '冲突：交给我'),
                  h('option', { key: 'delegate', value: 'delegate' }, '冲突：派它解'),
                  h('option', { key: 'keep', value: 'keep' }, '冲突：留在仓库'),
                ]),
                h('button', {
                  type: 'button',
                  style: (team.leadGuard && team.leadGuard.on) ? S.chipLive : S.chip,
                  title: '开着的时候，负责人的动手类工具（write / edit / pwsh / run_code 等）在 harness 边界直接被拒，只能派活与审议；关着就只靠 prompt 约束',
                  onClick: function () {
                    act('leaguard', { teamId: team.id, on: !(team.leadGuard && team.leadGuard.on) })
                      .then(refresh).catch(function (e) { agiepToast(String((e && e.message) || e)) })
                  },
                }, (team.leadGuard && team.leadGuard.on) ? '负责人隔离 已开' : '负责人隔离 关'),
                h('button', {
                  type: 'button',
                  style: sayMode === 'interrupt' ? S.chipLive : S.chip,
                  title: '「补一句话」默认怎么送：插话 = 立刻打断它手上的活，转去听这句；排队 = 等它这一轮结束再送（单条浮层里还能临时改）',
                  onClick: function () {
                    act('saymode', { teamId: team.id, mode: sayMode === 'interrupt' ? 'queue' : 'interrupt' })
                      .then(refresh).catch(function (e) { agiepToast(String((e && e.message) || e)) })
                  },
                }, sayMode === 'interrupt' ? '补话默认 插话' : '补话默认 排队'),
                h('button', {
                  type: 'button',
                  style: (team.approvalMode === 'user') ? S.chip : S.chipLive,
                  title: '成员的权限申请默认由负责人代审：自动放行并记一条流水，不再逐条弹给你。点一下切成「我审」，就回到逐条弹给你',
                  onClick: function () {
                    act('approvalmode', { teamId: team.id, mode: team.approvalMode === 'user' ? 'lead' : 'user' })
                      .then(refresh).catch(function (e) { agiepToast(String((e && e.message) || e)) })
                  },
                }, (team.approvalMode === 'user') ? '成员权限 我审' : '成员权限 代审'),
                h('button', {
                  type: 'button', style: S.chip,
                  title: '看最近的代审流水（谁、什么时间、放行了哪次调用）',
                  onClick: function () {
                    act('approvals', { limit: 8 }).then(function (j) {
                      const rows = (j && j.rows) || []
                      if (!rows.length) { agiepToast('还没有代审记录'); return }
                      agiepToast(rows.map(function (r) {
                        return (r.at || '').replace('T', ' ').slice(0, 19) + '  ' + (r.member || '?') + '  ' + (r.decision || '')
                      }).join('\n'))
                    }).catch(function (e) { agiepToast(String((e && e.message) || e)) })
                  },
                }, '代审记录'),
                // 模型名单已经常驻在面板顶部，这里不再放重复入口
                h('button', {
                  type: 'button',
                  style: S.btnGhost,
                  title: '让全队停下手上的活（只中断当前回合，历史都留着）',
                  onClick: function () {
                    // 名单由面板点名传（memberIds），后端只对点名的人动手：
                    // 裸 all:true 是留给"模型自己调"的，那条路会剔除负责人（否则会掐断它自己）。
                    const ids = members.map(function (x) { return x.id })
                    if (!window.confirm('让「' + team.name + '」这 ' + ids.length + ' 位成员停下手上的活？')) return
                    act('stop', { teamId: team.id, memberIds: ids })
                      .then(function (r) {
                        if (r && r.ok === false) agiepToast('有成员没停下：' + ((r.results || []).filter(function (x) { return !x.ok }).map(function (x) { return x.role + '（' + x.error + '）' }).join('；') || r.error || '未知'))
                        markStopped(members.map(function (x) { return x.id }))
                        refresh()
                      })
                      .catch(function (e) { agiepToast(String((e && e.message) || e)) })
                  },
                }, '暂停全体'),
                h('button', {
                  type: 'button',
                  style: Object.assign({}, S.btnGhost, { color: '#dc2626' }),
                  title: '从团队列表里删掉这个队（成员会话不动）',
                  onClick: function () {
                    if (!window.confirm('删除团队「' + team.name + '」？成员会话不会被删。')) return
                    act('delete', { teamId: team.id }).then(function () { notifyTeamsChanged(); refresh() }).catch(function (e) { agiepToast(String((e && e.message) || e)) })
                  },
                }, '删除')),
              null)
          : null,
        team && props.embedded
          ? h('div', { className: 'agiep-emb-bar' },
              team.reviewCount
                ? h('button', { type: 'button', className: 'agiep-emb-chip warn', onClick: function () { setPaneTab(PANE_TABS[1][0]) } }, team.reviewCount + ' 待审议')
                : h('span', { className: 'agiep-emb-chip', title: wtOn ? '一任务一环境：每个任务用独立 worktree' : '成员共用同一个工作目录（未开启一任务一环境）' }, wtOn ? '一任务一环境' : '共用工作目录'),
              // 一排队伍快捷切换：按最近活跃时间排（当前队高亮但不强行排第一）；放不下的用 visibility 隐藏（仍在布局里，宽度够时再放出来）
              h('div', { className: 'agiep-emb-teams', ref: embStripRef, role: 'group', 'aria-label': '快速切换团队' },
                allTeams.map(function (t, i) {
                  const active = t.id === team.id
                  return h('button', {
                    key: t.id, type: 'button',
                    className: 'agiep-emb-chip is-team' + (active ? ' is-on' : ''),
                    title: (t.task ? ('本次任务：' + t.task + '\n') : '') + (active ? '当前团队' : ('切换到「' + t.name + '」')),
                    'aria-current': active ? 'true' : undefined,
                    tabIndex: i < embMax ? 0 : -1,
                    style: { visibility: i < embMax ? 'visible' : 'hidden' },
                    onClick: function () { if (active) return; setBrowse(t.id); setActiveId(null) },
                  }, t.name)
                })),
              h('button', { type: 'button', className: 'agiep-emb-chip', title: '共 ' + allTeams.length + ' 个团队；一排放不下的队伍在这里查看', onClick: function () { setBrowse('__list__'); setActiveId(null) } }, '全部团队 ›'))
          : null,
        // 「负责人可换的模型」是全局设置：入口留在「全部团队」页（那张卡里），不再藏在团队设置里占一整行
        team
          // 左：成员 ｜ 右：工作日志（分栏，各自滚动）
          ? h('div', { className: 'agiep-split', ref: splitRef },
              h('div', { className: 'agiep-pane-l' + (rail ? ' is-rail' : ''),
                  'data-rail': rail ? '1' : '0',
                  style: { flexGrow: 0, flexShrink: rail ? 0 : 1, flexBasis: rail ? '56px' : (openW ? openW + 'px' : '46%') } },
                // 折叠按钮：常驻在顶部一行（折叠后也在这，图标条从它下面开始排）
                h('div', { className: 'agiep-rail-head' },
                  h('button', {
                    type: 'button', title: rail ? '展开成员栏' : '把成员栏收成一列图标',
                    'aria-label': rail ? '展开成员栏' : '折叠成员栏', 'aria-expanded': rail ? 'false' : 'true',
                    // 双角括号 + 加粗：上一版单角括号太细，看着像提示符不像按钮
                    style: Object.assign({}, S.btnGhost, { padding: '1px 9px', fontSize: '15px', fontWeight: 700,
                      lineHeight: '18px', letterSpacing: '-1px', borderRadius: '8px' }),
                    onClick: toggleRail,
                  }, rail ? '»' : '«')),
                // 完整内容（折叠时淡出并脱离文档流，宽度收窄在它之后才开始）
                h('div', { className: 'agiep-fullbody' },
                  members.map(function (m) {
                    return h(MemberCard, { key: m.id, member: m, teamId: team.id, teamColor: (team.tag && team.tag.color) || '#6366f1',
                      sayMode: sayMode, models: models, onRefresh: refreshModels, onStopped: markStopped, onSent: refresh })
                  })),
                // 图标条：只留首字 + 状态点，靠 title 自解释（设计库要求折叠态有 tooltip）
                // 点图标 = 展开并把这张成员卡拉进视野（比只点顶部按钮顺手）
                h('div', { className: 'agiep-rail-list' },
                  members.map(function (m) {
                    const st = (m.session && m.session.running) ? '#059669' : '#9ca3af'
                    return h('button', {
                      key: 'rail-' + m.id,
                      type: 'button',
                      className: 'agiep-avatar',
                      'aria-label': '展开成员栏并定位到「' + m.role + '」',
                      title: m.role + (m.isLead ? '（负责人）' : '') + ' · ' + ((m.session && m.session.running) ? '在跑' : '空闲')
                        + ' · 点一下展开',
                      onClick: function () { expandTo(m.id) },
                    },
                      h('span', null, String(m.role || '?').slice(0, 1)),
                      h('span', { className: 'agiep-avatar-dot', style: { background: st } }))
                  }))),
              h("div", { className: "agiep-pane-scroll agiep-pane-r",
                onScroll: function (e) {
                  if (paneTab !== 'board' && paneTab !== 'log') return
                  stickBottom.current[paneTab] = nearBottom(e.currentTarget)
                } },
                // 滑块标签页（设计库）：胶囊指示条按 offsetLeft/offsetWidth 定位，0.3s cubic-bezier(.2,.8,.25,1) 滑过去
                h("div", { className: "agiep-tabbar" },
                h("div", { className: "agiep-tabs", role: "tablist", "aria-label": "群聊、任务板、日志与记忆" },
                  ink.width
                    ? h("span", { className: "agiep-ink", style: { left: ink.left + "px", width: ink.width + "px" } })
                    : null,
                  PANE_TABS.map(function (pair, i) {
                    const on = paneTab === pair[0]
                    return h("button", {
                      key: pair[0], type: "button", role: "tab", "aria-selected": on,
                      ref: function (el) { tabRefs.current[i] = el },
                      className: "agiep-tab" + (on ? " on" : ""),
                      onClick: function () { setPaneTab(pair[0]) },
                    }, pair[1] + (pair[0] === "board" && boardTasks.length ? " " + boardTasks.length : ""))
                  }))),
                h("div", { key: paneTab, className: "agiep-tabpane", role: "tabpanel" },
                  paneTab === "board" ? boardPanel : paneTab === "log" ? logPanel : paneTab === "memory" ? h(MemoryPane, { sid: sid, teamId: (team && team.id) || '' }) : chatPanel)))
          : null,
        // 团队页不给新建入口（用户要求：只有在「全部团队」或当前对话没有团队时才能建），
        // 要建就先点上面的「全部团队」，那条路径里有「+ 新建团队」。
        team ? h('div', { style: Object.assign({}, S.note, { marginTop: '2px' }) },
          '要新建团队：点上面「全部团队」→「+ 新建团队」') : null)
    }


    function TeamEntry(props) {
      const sid = String((props && (props.sessionId || (props.session && props.session.id))) || '').replace(/^session-/, '')
      const [open, setOpen] = react.useState(false)
      const [data, setData] = react.useState({ teams: [] })
      const [busy, setBusy] = react.useState(false)
      const [err, setErr] = react.useState(null)
      const [creating, setCreating] = react.useState(false)
      const [models, setModels] = react.useState([])
      const [pos, setPos] = react.useState(null)
      const boxRef = react.useRef(null)
      const popRef = react.useRef(null)
      const hostRef = react.useRef(null)

      function load() {
        fetch('/api/agiep-2048/team', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) { if (j && j.ok) setData({ teams: j.teams || [] }) })
          .catch(function () {})
      }
      function loadModels() {
        fetch('/api/agiep-2048/models', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) { if (j && j.ok) setModels(j.groups || []) })
          .catch(function () {})
      }
      react.useEffect(function () { load() }, [])

      react.useEffect(function () {
        if (!open) return
        const close = function () { setOpen(false) }
        const insideCascade = function (target) {
          return !!(target && target.closest && target.closest('.agiep-model-menu'))
        }
        const onDown = function (e) {
          if (boxRef.current && boxRef.current.contains(e.target)) return
          if (popRef.current && popRef.current.contains(e.target)) return
          if (insideCascade(e.target)) return
          setOpen(false)
        }
        const onScroll = function (e) {
          const inner = popRef.current
          if (inner && (inner === e.target || inner.contains(e.target))) return
          if (insideCascade(e.target)) return
          setOpen(false)
        }
        document.addEventListener('mousedown', onDown)
        window.addEventListener('resize', close)
        window.addEventListener('scroll', onScroll, true)
        return function () {
          document.removeEventListener('mousedown', onDown)
          window.removeEventListener('resize', close)
          window.removeEventListener('scroll', onScroll, true)
        }
      }, [open])

      const teams = data.teams || []
      const mine = sid ? teams.filter(function (t) { return (t.members || []).some(function (m) { return m.sessionId === sid }) }) : []
      const bound = mine[0] || null

      const row = function (t) {
        const on = bound && bound.id === t.id
        return h('div', {
          key: t.id,
          style: { padding: '6px 8px', borderRadius: '6px', fontSize: '12px',
            background: on ? 'var(--dsw-alias-bg-layer-1, #f3f4f6)' : 'transparent' },
        },
          h(TeamTag, { tag: t.tag, size: 15 }),
          h('span', { style: { marginLeft: '6px' } }, t.name),
          h('span', { style: { marginLeft: '6px', color: '#9ca3af' } }, '（' + (t.members || []).length + ' 人）' + (on ? ' · 本对话' : '')))
      }

      return h('div', { ref: boxRef, style: { position: 'relative', display: 'inline-flex' } },
        h('button', {
          type: 'button',
          title: bound ? '本对话已绑定团队：' + bound.name : '给这个新对话分配一个团队',
          style: {
            display: 'inline-flex', alignItems: 'center', gap: '4px', height: '26px', padding: '0 6px',
            fontSize: '13px', fontWeight: 400, lineHeight: '1', cursor: 'pointer', borderRadius: '6px',
            border: '1px solid transparent',
            background: open ? 'var(--dsw-alias-bg-layer-1, rgba(0,0,0,.05))' : 'transparent',
            color: 'var(--dsw-alias-label-primary, #1f2329)',
          },
          onMouseEnter: function (e) { e.currentTarget.style.background = 'var(--dsw-alias-bg-layer-1, rgba(0,0,0,.05))' },
          onMouseLeave: function (e) { if (!open) e.currentTarget.style.background = 'transparent' },
          onClick: function () {
            if (!open && boxRef.current) {
              const r = boxRef.current.getBoundingClientRect()
              const M = 12
              const vw = window.innerWidth, vh = window.innerHeight
              // 大面板：宽到能放两列表单，但左右始终留出 M 的边距
              const W = Math.min(760, Math.max(240, vw - M * 2))
              const left = Math.max(M, Math.min(r.right - W, vw - W - M))
              // 优先开在按钮下方；整块面板必须落在 [M, vh-M] 里，底边不越界也不被截断
              const maxAll = Math.max(200, vh - M * 2)
              const wantH = Math.min(660, maxAll)
              let top = r.bottom + 8
              if (top + wantH > vh - M) top = Math.max(M, vh - M - wantH)
              const maxH = Math.min(wantH, vh - top - M)
              setPos({ top: top, left: left, width: W, maxHeight: Math.max(200, maxH) })
            }
            setOpen(!open)
            if (!open) { load(); loadModels() }
          },
        },
          h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', 'aria-hidden': 'true', style: { opacity: .85 } },
            h('circle', { cx: 5.5, cy: 5, r: 2.2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3 }),
            h('path', { d: 'M1.8 13c0-2 1.6-3.4 3.7-3.4S9.2 11 9.2 13', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3 }),
            h('path', { d: 'M11 4.2c1.2 0 2.2 1 2.2 2.2S12.2 8.6 11 8.6', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, opacity: .75 }),
            h('path', { d: 'M11.4 11.2c1.6.2 2.8 1.2 2.8 2.6', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, opacity: .75 })),
          h('span', null, bound ? bound.name : '团队'),
          h('span', { style: { fontSize: '9px', opacity: .55 } }, '▾')),
        open
          ? h(Portal, null, h('div', {
              ref: popRef,
              id: 'agiep-team-popover',
              className: 'agiep-team-pop',
              onMouseDown: function (e) { e.stopPropagation() },
              style: { position: 'fixed', zIndex: 9999, top: (pos ? pos.top : 0) + 'px', left: (pos ? pos.left : 0) + 'px',
                width: (pos && pos.width ? pos.width : 720) + 'px', maxWidth: 'calc(100vw - 24px)',
                maxHeight: (pos && pos.maxHeight ? pos.maxHeight : 480) + 'px', overflow: 'auto',
                background: 'var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2, #fff))',
                border: '1px solid var(--dsw-alias-border-l2, #e5e7eb)',
                borderRadius: '10px',
                boxShadow: '0 16px 40px rgba(0,0,0,.22), 0 4px 12px rgba(0,0,0,.14), 0 0 0 1px var(--dsw-alias-border-l2, rgba(0,0,0,.06))',
                padding: '8px', display: 'flex',
                flexDirection: 'column', gap: '6px' },
            },
              h('div', { style: { fontSize: '11px', color: '#9ca3af' } },
                sid ? (bound ? '本对话属于：' + bound.name : '本对话不属于任何团队') : '拿不到会话 id'),
              teams.length ? teams.map(row) : h('div', { style: { fontSize: '12px', color: '#9ca3af', padding: '6px 8px' } }, '还没有团队'),
              h('div', { style: { borderTop: '1px solid var(--dsw-alias-border-l2, #eee)', paddingTop: '6px' } },
                creating
                  ? h(CreateForm, { sessionId: sid, models: models, onRefresh: loadModels, onCancel: function () { setCreating(false) }, onCreated: function () { setCreating(false); notifyTeamsChanged(); load() } })
                  : h('button', { type: 'button', style: S.btnGhost, onClick: function () { loadModels(); setCreating(true) } }, '+ 新建团队')),
              err ? h('div', { style: S.err }, err) : null))
          : null)
    }

    /** 团队存档变了（建队 / 删队 / 改标签）：立刻作废 60 秒标签缓存，并叫醒所有在看的人重取一次。
     *  不广播的话：删完队，侧栏那排团队色条 / 小方块还要再挂最多 60 秒；
     *  插槽里的方块是 React 渲染的、没有观察器兜底，更要等到那一行重挂才会消失（用户报的「删队后留旗帜」）。 */
    const TEAM_EVT = 'agiep-teams-changed'
    let teamTagEpoch = 0
    let teamTagCache = { at: 0, map: null, waiters: [] }
    function notifyTeamsChanged() {
      teamTagEpoch += 1
      teamTagCache = { at: 0, map: null, waiters: [] }
      try { window.dispatchEvent(new Event(TEAM_EVT)) } catch (e) { /* 老宿主没有 Event 构造器 */ }
    }
    function loadTeamTags(force) {
      const now = Date.now()
      if (!force && teamTagCache.map && now - teamTagCache.at < 60000) {
        return Promise.resolve(teamTagCache.map)
      }
      // 并发合并：先占位，让后来者挂到同一个 waiters 数组上。
      // settle 里只认自己那一批 waiters：中途被 notifyTeamsChanged 重置过就整批作废，
      // 否则旧请求回来会把刚清掉的团队又写回缓存（删了的队又挂上）。
      if (teamTagCache.waiters.length) {
        return new Promise(function (res) { teamTagCache.waiters.push(res) })
      }
      const epoch = teamTagEpoch
      const mine = teamTagCache.waiters
      return new Promise(function (resolve) {
        mine.push(resolve)
        const settle = function (map) {
          if (teamTagCache.waiters === mine) {
            // 这次请求期间又变了 → 结果标成过期（at=0），下一次调用立刻重取
            teamTagCache = { at: epoch === teamTagEpoch ? Date.now() : 0, map: map, waiters: [] }
          }
          for (const w of mine) {
            try { w(map) } catch (e) { /* 某个消费者抛错不影响其它人 */ }
          }
        }
        fetch('/api/agiep-2048/team', { headers: { accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (j) {
            const map = {}
            if (j && j.ok) {
              for (const t of (j.teams || [])) {
                if (!t.tag) continue
                for (const m of (t.members || [])) {
                  // 带上 isLead 与团队身份：侧栏行靠它决定画直条还是波纹、以及在负责人行上放堆叠开关
                  map[String(m.sessionId).replace(/^session-/, '')] = Object.assign({}, t.tag, { lead: m.isLead === true, teamId: String(t.id || ''), teamName: String(t.name || '') })
                }
              }
            }
            settle(map)
          })
          .catch(function () { settle({}) })
      })
    }

    /**
     * 侧栏会话行标识（社区同款做法：注册 sidebar.session.row.leading，即标题前那个 16px 格）。
     * trailing 槽位官方写明「悬停即隐藏」，所以看不见；leading 是常驻装饰位。
     * 整行淡色底用「data 属性 + 注入样式表」实现，React 重渲染不会把 CSS 冲掉。
     */
    const ROW_CSS_ID = 'agiep-team-row-style'

    // 团队对话堆叠：默认折叠（只显示负责人）；本机记住用户展开过的团队。
    const STACK_LS_KEY = 'agiep-expanded-teams'
    function readExpandedTeams() {
      try {
        const raw = JSON.parse(window.localStorage.getItem(STACK_LS_KEY) || '[]')
        return new Set(Array.isArray(raw) ? raw.map(String) : [])
      } catch (e) { return new Set() }
    }
    function writeExpandedTeams(set) {
      try { window.localStorage.setItem(STACK_LS_KEY, JSON.stringify(Array.from(set))) } catch (e) { /* 隐私模式写不进去 */ }
    }
    function stackHiddenFor(tag, leaderPresent, expandedTeams) {
      return !!(tag && tag.teamId && !tag.lead && leaderPresent && !expandedTeams.has(tag.teamId))
    }
    function stackButtonLabel(expanded, count) {
      return expanded ? '▾' : '▸' + String(count || 0)
    }

    function ensureRowCss() {
      // 不能"存在就 return"：插件热重载后旧 <style> 还在，内容却是上一版的，
      // 于是改多少次 CSS 都不生效（血压来源）。始终比对内容再写。
      let style = document.getElementById(ROW_CSS_ID)
      if (!style) {
        style = document.createElement('style')
        style.id = ROW_CSS_ID
        document.head.appendChild(style)
      }
      style.textContent = [
        // 渐变：左侧标识处最浓，向右到文字区淡出成透明，和普通会话自然衔接。
        '[data-agiep-team-row]{background-image:linear-gradient(90deg,',
        '  color-mix(in srgb, var(--agiep-team-color,#2563eb) 22%, transparent) 0%,',
        '  color-mix(in srgb, var(--agiep-team-color,#2563eb) 10%, transparent) 42%,',
        '  transparent 88%) !important;',
        '  box-shadow:inset 2px 0 0 var(--agiep-team-color,#2563eb) !important;}',
        '[data-agiep-team-row]:hover{background-image:linear-gradient(90deg,',
        '  color-mix(in srgb, var(--agiep-team-color,#2563eb) 30%, transparent) 0%,',
        '  color-mix(in srgb, var(--agiep-team-color,#2563eb) 14%, transparent) 42%,',
        '  transparent 88%) !important;}',
        // 负责人行：左侧线条比普通行粗一倍（4px vs 2px），其余样式完全一致。
        // 团队堆叠：折叠后只显示负责人，成员行用 data 属性隐藏（React 重渲染也不会丢）。
        '[data-agiep-stacked-member="1"]{display:none !important;}',
        '.agiep-row-stack{appearance:none;border:0;background:transparent;margin:0;padding:0 3px;height:auto;min-height:0;cursor:pointer;font:inherit;font-size:10px;line-height:1;color:var(--dsw-alias-label-tertiary,#9ca3af);flex:0 0 auto;opacity:.78;}',
        '.agiep-row-stack:hover{color:var(--agiep-team-color,#2563eb);opacity:1;}',
        '[data-agiep-team-lead="1"]{box-shadow:inset 4px 0 0 var(--agiep-team-color,#2563eb) !important;}',
        // ── 工作日志时间线（照设计库「时间线」：竖线 + 三态节点，最新一条脉冲）──
        '.agiep-tl::before{content:"";position:absolute;left:5px;top:10px;bottom:12px;width:2px;',
        '  background:color-mix(in srgb, currentColor 14%, transparent);}',
        '.agiep-dot{position:absolute;left:0;top:3px;width:12px;height:12px;border-radius:50%;box-sizing:border-box;}',
        '.agiep-dot.done{background:#059669;border:2px solid #059669;}',
        '.agiep-dot.now{background:var(--agiep-accent,#2563eb);border:2px solid var(--agiep-accent,#2563eb);}',
        '.agiep-dot.now::after{content:"";position:absolute;inset:-2px;border-radius:50%;',
        '  border:2px solid var(--agiep-accent,#2563eb);animation:agiep-pulse 2.2s ease-out infinite;}',
        '@keyframes agiep-pulse{0%{transform:scale(1);opacity:.7}100%{transform:scale(2.1);opacity:0}}',
        '@media (prefers-reduced-motion: reduce){.agiep-dot.now::after{animation:none;}}',
        // ── 两栏骨架（左成员 / 右工作日志）──
        // 宽度全部从父级继承并允许收缩：任何一栏的 min-content 都不许把面板撑宽。
        // 窄窗口（<960px）直接上下堆叠，两栏各占一半会窄到没法读。
        '.agiep-split{display:flex;gap:10px;align-items:stretch;width:100%;max-width:100%;min-width:0;box-sizing:border-box;}',
        '.agiep-pane-l,.agiep-pane-r{display:flex;flex-direction:column;min-width:0;min-height:0;box-sizing:border-box;',
        '  max-height:calc(100vh - 240px);overflow-y:auto;overflow-x:hidden;}',
        // 两栏之间：一条淡线 + 内侧柔和阴影（不再用硬 border 切割）
        '.agiep-pane-l{flex:0 1 46%;gap:8px;padding-right:12px;position:relative;}',
        '.agiep-pane-r{flex:1 1 54%;gap:6px;padding-left:16px;border-left:none;',
        '  box-shadow:inset 12px 0 16px -16px rgba(0,0,0,.30),',
        '    -1px 0 0 color-mix(in srgb, var(--dsw-alias-label-primary,#111) 8%, transparent);}',
        '@media (max-width:960px){',
        '  .agiep-split{flex-direction:column;gap:8px;}',
        '  .agiep-pane-l,.agiep-pane-r{flex:0 0 auto;max-height:none;padding:0;overflow:visible;}',
        '  .agiep-pane-r{border-left:none;border-top:1px solid var(--dsw-alias-border-l1,#eceef2);padding-top:10px;}',
        '}',
        // ── 成员栏折叠（设计库「侧边栏折叠」）──
        // 顺序：文字先淡出（.14s）→ 宽度延迟 .14s 再收；展开反过来（先长宽，字晚 .22s 回来）。
        // 折叠态把完整内容 position:absolute + 定宽 196px：它既脱离文档流（图标条才会从顶部开始排），
        // 也不会因为容器只剩 56px 而把字挤成竖排（字宽保持原样，只是不可见）。
        '.agiep-pane-l{transition:flex-basis .3s cubic-bezier(.2,.8,.25,1),padding .3s cubic-bezier(.2,.8,.25,1);}',
        '.agiep-pane-l.is-rail{overflow:hidden;padding-right:0;}',
        '.agiep-rail-head{display:flex;align-items:center;justify-content:flex-end;flex:0 0 auto;height:20px;margin-bottom:4px;}',
        '.agiep-pane-l.is-rail .agiep-rail-head{justify-content:center;margin-bottom:6px;}',
        '.agiep-fullbody{display:flex;flex-direction:column;gap:8px;min-width:0;transition:opacity .14s ease .22s;}',
        '.agiep-pane-l.is-rail .agiep-fullbody{position:absolute;left:0;top:24px;width:196px;opacity:0;pointer-events:none;',
        '  visibility:hidden;transition:opacity .14s ease,visibility 0s .14s;}',
        '.agiep-rail-list{display:none;}',
        '.agiep-pane-l.is-rail .agiep-rail-list{display:flex;flex-direction:column;align-items:center;gap:6px;padding-bottom:8px;',
        '  animation:agiep-rail-in .18s ease .2s both;}',
        '@keyframes agiep-rail-in{from{opacity:0;transform:translateX(-4px)}to{opacity:1;transform:none}}',
        '.agiep-avatar{position:relative;width:30px;height:30px;border-radius:9px;display:flex;align-items:center;justify-content:center;',
        '  appearance:none;padding:0;border:0;font:inherit;transition:transform .12s ease,box-shadow .12s ease,background .15s ease;',
        '  font-size:11.5px;font-weight:600;cursor:pointer;',
        '  background:color-mix(in srgb, var(--agiep-accent,#2563eb) 16%, transparent);',
        '  color:color-mix(in srgb, var(--agiep-accent,#2563eb) 70%, var(--dsw-alias-label-primary,#111));}',
        '.agiep-avatar:hover{background:color-mix(in srgb, var(--agiep-accent,#2563eb) 26%, transparent);',
        '  box-shadow:0 0 0 1px color-mix(in srgb, var(--agiep-accent,#2563eb) 45%, transparent);transform:translateY(-1px);}',
        '.agiep-avatar:active{transform:scale(.94);}',
        '.agiep-avatar:focus-visible{outline:2px solid var(--agiep-accent,#2563eb);outline-offset:2px;}',
        '.agiep-avatar-dot{position:absolute;right:-1px;bottom:-1px;width:8px;height:8px;border-radius:50%;',
        '  box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1,#f7f8fa);}',
        '@media (max-width:960px){.agiep-pane-l{flex-basis:auto !important;transition:none;}',
        '  .agiep-rail-head,.agiep-rail-list{display:none !important;}',
        '  .agiep-pane-l.is-rail .agiep-fullbody{position:static;width:auto;opacity:1;visibility:visible;pointer-events:auto;}}',
        '@media (prefers-reduced-motion: reduce){.agiep-pane-l{transition:none;}',
        '  .agiep-pane-l.is-rail .agiep-rail-list{animation:none;}}',
        // 团队列表固定在面板顶部：横向切换团队时不用先往上滚回去。
        // 负 margin + 同值 padding：贴边不留白；blur 让下面滚过的卡片透出来一点，不糊成一块。
        '.agiep-teams-bar{position:sticky;top:0;z-index:6;margin:-10px 0 2px;padding:10px 0 7px;flex:0 0 auto;',
        '  background:color-mix(in srgb, var(--dsw-alias-bg-layer-1,#f7f8fa) 90%, transparent);',
        '  -webkit-backdrop-filter:blur(10px) saturate(140%);backdrop-filter:blur(10px) saturate(140%);',
        '  box-shadow:0 1px 0 color-mix(in srgb, currentColor 9%, transparent);}',
        // ── 任务板 / 滑块标签页 / 空状态（设计库：滑块标签页 + 数据表格徽标 + 空状态）──
        '.agiep-tabs{position:relative;display:inline-flex;padding:6px;gap:2px;border-radius:999px;align-self:flex-start;',
        '  background:color-mix(in srgb, currentColor 6%, transparent);}',
        // 任务板/日志/群聊 这条标签条钉在右栏顶部：右栏往下滚它不动，滑到哪儿都在。
        '.agiep-tabbar{position:sticky;top:0;z-index:5;flex:0 0 auto;margin:0 0 2px -16px;padding:6px 0 8px 16px;',
        '  background:color-mix(in srgb, var(--dsw-alias-bg-layer-1,#f7f8fa) 92%, transparent);',
        '  -webkit-backdrop-filter:blur(10px) saturate(140%);backdrop-filter:blur(10px) saturate(140%);',
        '  box-shadow:0 1px 0 color-mix(in srgb, currentColor 8%, transparent);}',
        // 群聊输入那行钉在右栏底部：列表滚多远它都在，不必先滚到底才看得见输入框。
        '.agiep-chat-foot{position:sticky;bottom:0;z-index:4;display:flex;flex-direction:column;gap:6px;padding:6px 0 2px;',
        '  background:color-mix(in srgb, var(--dsw-alias-bg-layer-1,#f7f8fa) 92%, transparent);',
        '  -webkit-backdrop-filter:blur(10px) saturate(140%);backdrop-filter:blur(10px) saturate(140%);',
        '  box-shadow:0 -1px 0 color-mix(in srgb, currentColor 8%, transparent);}',
        // 设置页页签条：横向溢出时不要冒出滚动条（会顶得内容高度跳一下）；这是带命名空间的独立类，不影响团队面板的页签
        '.agiep-set-tabs{scrollbar-width:none;}',
      '.agiep-set-toc{scrollbar-width:none;}',
      '.agiep-set-toc::-webkit-scrollbar{display:none;}',
      '.agiep-set-toc-item:hover{background:color-mix(in srgb,currentColor 6%,transparent);}',
      '.agiep-set-toc-all:hover{border-color:color-mix(in srgb,currentColor 32%,transparent);}',
                '.agiep-set-tabs::-webkit-scrollbar{display:none;}',
        '.agiep-tab{position:relative;z-index:1;appearance:none;border:0;background:transparent;font:inherit;font-size:11.5px;',
        '  padding:3px 10px;border-radius:999px;cursor:pointer;color:var(--dsw-alias-label-secondary,#6b7280);',
        '  font-variant-numeric:tabular-nums;}',
        '.agiep-tab.on{color:var(--dsw-alias-label-primary,#111);font-weight:600;}',
        '.agiep-ink{position:absolute;top:6px;height:calc(100% - 12px);border-radius:999px;',
        '  background:var(--dsw-alias-bg-layer-2,#fff);transition:left .3s cubic-bezier(.2,.8,.25,1),width .3s cubic-bezier(.2,.8,.25,1);',
        '  box-shadow:0 1px 2px rgba(0,0,0,.10),0 0 0 1px color-mix(in srgb, currentColor 8%, transparent);}',
        '.agiep-tabpane{animation:agiep-fade .22s cubic-bezier(.2,.8,.25,1);}',
        '@keyframes agiep-fade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',
        '.agiep-board-row{background:var(--dsw-alias-bg-layer-2,#fff);',
        '  box-shadow:0 0 0 1px color-mix(in srgb, currentColor 8%, transparent);transition:background .15s ease;}',
        '.agiep-board-row:hover{background:color-mix(in srgb, var(--agiep-accent,#2563eb) 8%, var(--dsw-alias-bg-layer-2,#fff));}',
        '.agiep-badge{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;line-height:16px;padding:0 6px;',
        '  border-radius:999px;background:color-mix(in srgb, currentColor 12%, transparent);white-space:nowrap;}',
        '.agiep-badge-dot{width:6px;height:6px;border-radius:50%;display:inline-block;flex:0 0 auto;}',
        '.agiep-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;padding:22px 12px;}',
        '.agiep-empty-ico{width:52px;height:52px;border-radius:14px;display:flex;align-items:center;justify-content:center;',
        '  background:color-mix(in srgb, var(--agiep-accent,#2563eb) 13%, transparent);',
        '  color:color-mix(in srgb, var(--agiep-accent,#2563eb) 70%, var(--dsw-alias-label-primary,#111));}',
        '.agiep-empty h3{margin:0;font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary,#111);}',
        '.agiep-empty p{margin:0;font-size:11.5px;line-height:1.6;max-width:270px;color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-empty-btn{appearance:none;border:0;font:inherit;font-size:12px;padding:5px 12px;border-radius:8px;cursor:pointer;',
        '  color:var(--dsw-alias-bg-layer-2,#fff);background:var(--agiep-accent,#2563eb);box-shadow:0 1px 2px rgba(0,0,0,.12);',
        '  transition:transform .12s ease,box-shadow .12s ease;}',
        '.agiep-empty-btn:hover{box-shadow:0 4px 12px color-mix(in srgb, var(--agiep-accent,#2563eb) 40%, transparent);}',
        '.agiep-empty-btn:active{transform:scale(.95);}',
        '@media (prefers-reduced-motion: reduce){.agiep-tabpane{animation:none}.agiep-ink{transition:none}}',
        // 面板根（S.root，overflow-y:auto）也要自绘，否则会出现带箭头的系统滚动条
        '[data-agiep-team="panel"]{scrollbar-width:thin;scrollbar-color:color-mix(in srgb, currentColor 22%, transparent) transparent;}',
        '[data-agiep-team="panel"]::-webkit-scrollbar{width:8px;height:8px;}',
        '[data-agiep-team="panel"]::-webkit-scrollbar-thumb{background:color-mix(in srgb, currentColor 20%, transparent);border-radius:8px;}',
        '[data-agiep-team="panel"]::-webkit-scrollbar-track{background:transparent;}',
        // 左栏不再挂 pane-scroll 类（要能 overflow:hidden），滚动条规则并过来一起管
        '.agiep-pane-scroll,.agiep-pane-l{scrollbar-width:thin;scrollbar-color:color-mix(in srgb, currentColor 22%, transparent) transparent;}',
        '.agiep-pane-scroll::-webkit-scrollbar,.agiep-pane-l::-webkit-scrollbar{width:8px;height:8px;}',
        '.agiep-pane-scroll::-webkit-scrollbar-thumb,.agiep-pane-l::-webkit-scrollbar-thumb{background:color-mix(in srgb, currentColor 20%, transparent);border-radius:8px;}',
        '.agiep-pane-scroll::-webkit-scrollbar-track,.agiep-pane-l::-webkit-scrollbar-track{background:transparent;}',
        '.agiep-row-chip{position:absolute;left:0;top:50%;transform:translateY(-50%);',
        '  display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;',
        '  font-size:9px;font-weight:700;line-height:1;color:#fff;box-sizing:border-box;pointer-events:none;}',
        // 团队视图下隐藏对话输入区（只在有团队时打标，切回对话立刻恢复）
        'body[data-agiep-team-view="1"] [class*="composer" i],',
        'body[data-agiep-team-view="1"] [data-dsh-composer],',
        'body[data-agiep-team-view="1"] [class*="inputArea" i]{display:none !important;}',
        '.agiep-team-chip{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;margin:0 auto;',
        '  border-radius:4px;font-size:9px;font-weight:700;line-height:1;color:#fff;white-space:nowrap;box-sizing:border-box;}',

        // ── 成员卡：ds-bot 式两行密度（头像 + 名字/状态 + 右侧三个 28px 圆钮）──
        '.agiep-mcard{display:flex;align-items:center;gap:10px;min-height:48px;padding:7px 10px;border-radius:10px;',
        '  background:var(--dsw-alias-bg-layer-2,#fff);box-sizing:border-box;min-width:0;',
        '  box-shadow:0 1px 2px rgba(0,0,0,.05),0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary,#111) 7%, transparent);',
        '  transition:box-shadow .15s ease;}',
        '.agiep-mcard:hover{box-shadow:0 2px 8px rgba(0,0,0,.07),0 0 0 1px color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 32%, transparent);}',
        '.agiep-mcard.is-lead{background:linear-gradient(90deg, color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 9%, var(--dsw-alias-bg-layer-2,#fff)) 0%, var(--dsw-alias-bg-layer-2,#fff) 58%);',
        '  box-shadow:inset 3px 0 0 var(--agiep-mcard-accent,#6366f1),0 1px 2px rgba(0,0,0,.05),0 0 0 1px color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 26%, transparent);}',
        '.agiep-mav{position:relative;flex:0 0 auto;width:32px;height:32px;border-radius:10px;display:flex;align-items:center;justify-content:center;',
        '  font-size:12.5px;font-weight:650;line-height:1;',
        '  background:color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 15%, transparent);',
        '  color:color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 72%, var(--dsw-alias-label-primary,#111));}',
        '.agiep-mav-dot{position:absolute;right:-2px;bottom:-2px;width:9px;height:9px;border-radius:50%;box-sizing:border-box;',
        '  box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-2,#fff);}',
        '.agiep-mmain{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;}',
        '.agiep-mname{display:flex;align-items:center;gap:5px;min-width:0;overflow:hidden;}',
        '.agiep-mname-t{font-size:14px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary,#111);',
        '  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}',
        '.agiep-mlead{flex:0 0 auto;font-size:10px;line-height:15px;padding:0 5px;border-radius:5px;font-weight:600;',
        '  color:color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 78%, var(--dsw-alias-label-primary,#111));',
        '  background:color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 14%, transparent);}',
        '.agiep-mwt{flex:0 0 auto;font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-mbadge{display:inline-flex;align-items:center;gap:3px;flex:0 0 auto;font-size:10.5px;line-height:15px;',
        '  font-variant-numeric:tabular-nums;white-space:nowrap;}',
        '.agiep-mbadge-d{width:5px;height:5px;border-radius:50%;display:inline-block;}',
        '.agiep-mstate{display:flex;align-items:center;font-size:12px;line-height:16px;min-width:0;white-space:nowrap;',
        '  overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-tertiary,#9ca3af);font-variant-numeric:tabular-nums;}',
        '.agiep-mstate-main{color:var(--dsw-alias-label-secondary,#6b7280);}',
        '.agiep-mcard.is-run .agiep-mstate-main{color:#059669;font-weight:600;}',
        '.agiep-mstate-dim{color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-mbtns{flex:0 0 auto;display:flex;align-items:center;gap:6px;}',
        '.agiep-mbtn{position:relative;width:28px;height:28px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;',
        '  appearance:none;border:0;padding:0;border-radius:999px;cursor:pointer;font:inherit;',
        '  background:color-mix(in srgb, currentColor 6%, transparent);color:var(--dsw-alias-label-secondary,#6b7280);',
        '  transition:background .15s ease,box-shadow .15s ease,transform .12s ease;}',
        '.agiep-mbtn:hover{background:color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 14%, transparent);',
        '  box-shadow:0 0 0 1px color-mix(in srgb, var(--agiep-mcard-accent,#6366f1) 42%, transparent);color:var(--dsw-alias-label-primary,#111);}',
        '.agiep-mbtn:active{transform:scale(.94);}',
        '.agiep-mbtn:focus-visible{outline:2px solid var(--agiep-mcard-accent,#6366f1);outline-offset:2px;}',
        '.agiep-mbtn-num{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;',
        '  font-size:9px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;}',
        '.agiep-mabbr{font-size:10px;font-weight:700;letter-spacing:.2px;line-height:1;}',
        '.agiep-mmore{font-size:14px;line-height:1;font-weight:700;letter-spacing:1px;}',
        // 浮层：日间白底 / 夜间深底。刻意不用 --dsw-alias-hovercard-bg——宿主那套日夜都是深色（药丸提示），
        // 用户明确要求日间是白的。
        '.agiep-tip{position:fixed;z-index:2147483000;min-width:172px;max-width:264px;padding:9px 11px;border-radius:10px;',
        '  background:#fff;color:rgb(20,20,20);font-size:11.5px;line-height:1.55;pointer-events:none;',
        '  box-shadow:0 12px 32px rgba(0,0,0,.14),0 2px 8px rgba(0,0,0,.08),inset 0 0 0 1px rgba(0,0,0,.06);',
        '  animation:agiep-tip-in .14s cubic-bezier(.2,.8,.25,1);}',
        'body[data-ds-dark-theme] .agiep-tip{background:#2c2c2e;color:#f5f5f7;',
        '  box-shadow:0 12px 32px rgba(0,0,0,.55),0 2px 8px rgba(0,0,0,.35),inset 0 0 0 1px rgba(255,255,255,.09);}',
        '.agiep-tip-row{display:flex;align-items:baseline;justify-content:space-between;gap:14px;font-variant-numeric:tabular-nums;}',
        '.agiep-tip-row.is-dim{font-size:10.5px;opacity:.62;margin-top:3px;padding-top:3px;',
        '  border-top:1px solid rgba(128,128,128,.22);}',
        '.agiep-tip-k{opacity:.62;}',
        '.agiep-tip-v{font-weight:650;text-align:right;overflow-wrap:anywhere;max-width:190px;}',
        '@keyframes agiep-tip-in{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:none}}',
        '.agiep-pop{position:fixed;z-index:2147483001;padding:8px;border-radius:12px;background:var(--dsw-alias-bg-layer-2,#fff);box-sizing:border-box;',
        '  box-shadow:0 18px 44px rgba(0,0,0,.20),0 4px 12px rgba(0,0,0,.10),',
        '    0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary,#111) 10%, transparent);',
        '  animation:agiep-tip-in .14s cubic-bezier(.2,.8,.25,1);}',
        '.agiep-pop-h{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary,#6b7280);padding:1px 4px 6px;}',
        '.agiep-saypop{width:300px;max-width:calc(100vw - 24px);}',
        '.agiep-menu{display:flex;flex-direction:column;gap:1px;min-width:136px;}',
        '.agiep-menu-item{appearance:none;border:0;background:transparent;font:inherit;font-size:12px;text-align:left;',
        '  padding:6px 9px;border-radius:7px;cursor:pointer;color:var(--dsw-alias-label-primary,#111);white-space:nowrap;}',
        '.agiep-menu-item:hover{background:color-mix(in srgb, currentColor 8%, transparent);}',
        '.agiep-menu-note{font-size:10.5px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#9ca3af);padding:4px 9px 1px;white-space:nowrap;}',
        '@media (prefers-reduced-motion: reduce){.agiep-mbtn{transition:none}.agiep-tip,.agiep-pop{animation:none}}',
        '@media (max-width:960px){.agiep-mcard{gap:8px}.agiep-mbtns{gap:4px}}',

        // ── 悬浮球 + 浮窗（团队面板的常驻入口）──
        '.agiep-float{position:fixed;inset:0;z-index:2147482000;pointer-events:none;}',
        '.agiep-float-ball{--agiep-eye:rgba(16,42,90,.88);--agiep-mouth:rgba(16,42,90,.86);--agiep-paw:rgba(140,180,245,.95);--agiep-blush:rgba(244,114,158,.52);--agiep-shine:rgba(255,255,255,.95);',
        'position:fixed;z-index:2;transform-origin:center bottom;display:flex;align-items:center;justify-content:center;width:44px;height:36px;padding:0;',
        '  border-radius:16px 16px 16px 5px;appearance:none;border:0;cursor:grab;pointer-events:auto;touch-action:none;box-sizing:border-box;',
        '  background:rgba(178,208,255,.92);',
        '  -webkit-backdrop-filter:blur(16px) saturate(170%);backdrop-filter:blur(16px) saturate(170%);',
        '  box-shadow:0 8px 20px rgba(12,32,80,.38),0 2px 6px rgba(12,32,80,.30),0 1px 1px rgba(0,0,0,.20),inset 0 0 0 1.5px rgba(66,116,196,.55),inset 0 1px 0 rgba(255,255,255,.95);',
        '  filter:drop-shadow(0 3px 5px rgba(10,25,60,.28));',
        // 未选中（收起）：小一号 + 带一点透明；选中（展开）沿「更小更淡 → 更大更实」这一个方向走
        '  transform:scale(.88);opacity:.82;',
        '  transition:background .22s ease,transform .22s cubic-bezier(.2,.8,.25,1),box-shadow .22s ease,opacity .22s ease;}',
        // 微信式小尖角：贴左侧靠下，同材质方块转 45°（磨砂叠磨砂会轻微加深，属正常）
        '.agiep-float-ball::after{content:"";position:absolute;left:-4px;bottom:7px;width:10px;height:10px;border-radius:2px;',
        '  transform:rotate(45deg);background:inherit;pointer-events:none;',
        '  -webkit-backdrop-filter:blur(16px) saturate(170%);backdrop-filter:blur(16px) saturate(170%);}',
        // 夜间改用 DeepSeek 品牌蓝（#4176e6）发光小团子：在 #151517 深色背景上不再糊成一团暗 navy，白眼睛白嘴巴更清楚
        'body[data-ds-dark-theme] .agiep-float-ball{--agiep-eye:rgba(248,251,255,.97);--agiep-mouth:rgba(248,251,255,.94);--agiep-paw:rgba(120,170,255,.98);--agiep-blush:rgba(255,175,198,.62);--agiep-shine:rgba(65,118,230,.9);',
        '  background:rgba(65,118,230,.95);',
        '  box-shadow:0 8px 22px rgba(65,118,230,.36),0 2px 8px rgba(0,0,0,.40),inset 0 0 0 1.5px rgba(122,170,255,.68),inset 0 1px 0 rgba(255,255,255,.34);}',
        'body[data-ds-dark-theme] .agiep-float-ball{filter:drop-shadow(0 4px 10px rgba(65,118,230,.24));}',
        // 趴在输入框上：底边压住输入框上沿，小尾巴收起，换成两只搭在边上的小爪子
        '.agiep-float-ball.is-perched{border-radius:16px 16px 8px 8px;}',
        '.agiep-float-ball.is-perched::after{display:none;}',
        '.agiep-float-ball.is-perched::before{content:"";position:absolute;left:10px;bottom:-4px;width:7px;height:5px;border-radius:50%;',
        '  background:var(--agiep-paw);box-shadow:18px 0 0 var(--agiep-paw);pointer-events:none;}',
        '.agiep-float-ball.will-perch{outline:2px dashed color-mix(in srgb,#60a5fa 75%,transparent);outline-offset:2px;}',
        // 停留只作用于「没展开」的球：比默认略大略实，但仍小于选中态；展开（选中）不跟着缩、也不发灰
        '.agiep-float-ball:hover:not(.is-open),.agiep-float-ball.is-hover:not(.is-open){background:rgba(178,208,255,.88);transform:scale(.95);opacity:.95;',
        '  box-shadow:0 5px 14px rgba(12,32,80,.32),0 2px 5px rgba(12,32,80,.24),inset 0 0 0 1.5px rgba(66,116,196,.45);}',
        'body[data-ds-dark-theme] .agiep-float-ball:hover:not(.is-open),body[data-ds-dark-theme] .agiep-float-ball.is-hover:not(.is-open){background:rgba(86,134,254,.96);box-shadow:0 6px 18px rgba(86,134,254,.40),inset 0 0 0 1.5px rgba(170,200,255,.78);}',
        '.agiep-float-ball:active:not(.is-open){cursor:grabbing;transform:scale(.82);}',
        '.agiep-float-ball:focus-visible{outline:2px solid color-mix(in srgb,#2563eb 60%,transparent);outline-offset:3px;}',
        // 点开面板只是稍微大一点：沿用同一套配色/阴影/表情，不再换 open 表情或加描边
        '.agiep-float-ball.is-open{transform:scale(.96);}',
        // 两只眼睛：只做表情、不写字（气泡里不要文字）。
        // 眨眼改由 JS 按周期随机调度（同步 60% / 只眨左 20% / 只眨右 20%），这里不挂 CSS 循环动画——
        // 否则两套动画会抢同一个 transform，看得出打架。
        '.agiep-eye{position:absolute;top:50%;width:5px;height:7px;margin-top:-3.5px;border-radius:3px;background:var(--agiep-eye);transform-origin:center;}',
        '.agiep-eye-l{left:14px;}',
        // 视线跟随只动这一层（过渡交给 CSS，比每帧建 WAAPI 动画省）；眼睛自己的形状/动画不受影响
        '.agiep-eye-r{right:14px;}',
        '.agiep-eyes{position:absolute;inset:0;pointer-events:none;transition:transform .16s cubic-bezier(.2,.8,.25,1);}',
        '.agiep-eye::after{content:"";position:absolute;left:1px;top:1px;width:1.8px;height:1.8px;border-radius:50%;background:var(--agiep-shine);opacity:0;transition:opacity .2s ease;}',
        '.agiep-face{position:absolute;inset:0;pointer-events:none;}',
        '.agiep-mouth{position:absolute;left:50%;top:21px;width:14px;height:9px;margin-left:-7px;display:block;overflow:visible;}',
        '.agiep-blush{position:absolute;top:20px;width:5px;height:3px;border-radius:50%;background:var(--agiep-blush);opacity:0;transition:opacity .2s ease;}',
        '.agiep-blush-l{left:7px;}.agiep-blush-r{right:7px;}',
        // ── 表情形状（CSS 给静态形状，reduced-motion 下也生效；呼吸/扫视/连眨由 JS 叠加）──
        '.agiep-float-ball.mood-live .agiep-eye{width:5px;height:6px;margin-top:-3px;transform:rotate(20deg);}',
        '.agiep-float-ball.mood-live .agiep-eye-r{transform:rotate(-20deg);}',
        '.agiep-float-ball.mood-doing .agiep-eye{width:5px;height:4px;margin-top:-2px;transform:translateY(2px);}',
        '.agiep-float-ball.mood-review .agiep-eye{width:6px;height:9px;margin-top:-4.5px;transform:translateY(-1px);}',
        '.agiep-float-ball.mood-rejected .agiep-eye{width:7px;height:2px;margin-top:-1px;border-radius:2px;transform:translateY(1.5px);}',
        '.agiep-float-ball.mood-open .agiep-eye{width:6px;height:3.5px;margin-top:-1.75px;box-sizing:border-box;background:transparent;border:2px solid var(--agiep-eye);border-bottom:0;border-radius:6px 6px 0 0;}',
        '.agiep-float-ball.mood-drag .agiep-eye{width:7px;height:3px;margin-top:-1.5px;border-radius:2px;transform:translateY(1px);}',
        '.agiep-float-ball.mood-hover .agiep-eye{width:6px;height:8px;margin-top:-4px;transition:transform .12s ease;}',
        '.agiep-float-ball.mood-perch .agiep-eye{width:5.5px;height:3.5px;margin-top:-1.75px;border-radius:3px;transform:translateY(2px);}',
        '.agiep-float-ball.mood-pat .agiep-eye{width:6px;height:4px;margin-top:-2px;box-sizing:border-box;background:transparent;',
        '  border:2px solid var(--agiep-eye);border-bottom:0;border-radius:6px 6px 0 0;}',
        '.agiep-float-ball.mood-cheer .agiep-eye{width:6px;height:9px;margin-top:-4.5px;transform:translateY(-1px);}',
        // 高光与腮红让几种相近的情绪也一眼分得开
        '.agiep-float-ball.mood-hover .agiep-eye::after,.agiep-float-ball.mood-review .agiep-eye::after,.agiep-float-ball.mood-cheer .agiep-eye::after{opacity:.92;}',
        '.agiep-float-ball.mood-pat .agiep-blush,.agiep-float-ball.mood-cheer .agiep-blush{opacity:.95;}',
        '.agiep-float-ball.mood-open .agiep-blush,.agiep-float-ball.mood-hover .agiep-blush{opacity:.7;}',
        '.agiep-float-ball.mood-perch .agiep-blush,.agiep-float-ball.mood-idle .agiep-blush{opacity:.38;}',
        // 右上角唯一的一个点：只靠颜色分类（红=打回 橙=待审议 蓝=进行中 绿=在跑），不写数字
        '.agiep-float-pin{position:absolute;right:-2px;top:-2px;width:7px;height:7px;border-radius:50%;',
        '  box-shadow:0 0 0 1.5px rgba(255,255,255,.95),0 1px 2px rgba(0,0,0,.28);}',
        'body[data-ds-dark-theme] .agiep-float-pin{box-shadow:0 0 0 1.5px rgba(28,28,30,.95),0 1px 2px rgba(0,0,0,.55);}',
        // 关闭确认卡（贴在点击处，右按钮 = 取消语义的「继续编辑」）
        '.agiep-confirm{position:fixed;z-index:2147483002;width:268px;box-sizing:border-box;padding:12px 13px;border-radius:12px;',
        '  background:var(--dsw-alias-bg-layer-2,#fff);',
        '  box-shadow:0 18px 44px rgba(0,0,0,.24),0 4px 12px rgba(0,0,0,.12),0 0 0 1px color-mix(in srgb, currentColor 12%, transparent);',
        '  animation:agiep-tip-in .14s cubic-bezier(.2,.8,.25,1);}',
        '.agiep-confirm-t{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#4b5563);}',
        '.agiep-confirm-b{display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:10px;}',
        '.agiep-confirm-b button{appearance:none;border:0;font:inherit;font-size:12px;padding:5px 11px;border-radius:8px;cursor:pointer;}',
        '.agiep-confirm-b .agiep-confirm-primary{background:var(--agiep-accent,#2563eb);color:#fff;font-weight:600;',
        '  box-shadow:0 2px 6px color-mix(in srgb, var(--agiep-accent,#2563eb) 35%, transparent);}',
        '.agiep-confirm-primary:focus-visible{outline:2px solid color-mix(in srgb, var(--agiep-accent,#2563eb) 55%, transparent);outline-offset:2px;}',
        '.agiep-confirm-danger{background:transparent;color:#dc2626;}',
        '.agiep-confirm-danger:hover{background:color-mix(in srgb, #dc2626 10%, transparent);}',
        '.agiep-float-win{position:fixed;z-index:1;pointer-events:auto;display:flex;flex-direction:column;overflow:hidden;border-radius:14px;',
        '  background:var(--dsw-alias-bg-layer-1,#f7f8fa);',
        '  box-shadow:0 24px 60px rgba(0,0,0,.30),0 6px 18px rgba(0,0,0,.16),0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary,#111) 12%, transparent);',
        '  animation:agiep-float-in .16s cubic-bezier(.2,.8,.25,1);}',
        '@keyframes agiep-float-in{from{opacity:0;transform:translateY(8px) scale(.99)}to{opacity:1;transform:none}}',
        '.agiep-float-head{display:flex;align-items:center;gap:7px;padding:8px 10px;cursor:grab;touch-action:none;flex:0 0 auto;',
        '  background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:0 1px 0 color-mix(in srgb, var(--dsw-alias-label-primary,#111) 8%, transparent);}',
        '.agiep-float-head:active{cursor:grabbing;}',
        '.agiep-float-dot{width:9px;height:9px;border-radius:3px;flex:0 0 auto;}',
        '.agiep-float-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary,#111);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '.agiep-float-meta{font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af);font-variant-numeric:tabular-nums;}',
        '.agiep-float-x{margin-left:auto;appearance:none;border:0;background:transparent;font:inherit;font-size:12px;line-height:1;',
        '  width:24px;height:24px;border-radius:7px;cursor:pointer;color:var(--dsw-alias-label-secondary,#6b7280);flex:0 0 auto;}',
        '.agiep-float-x:hover{background:color-mix(in srgb, currentColor 10%, transparent);color:var(--dsw-alias-label-primary,#111);}',
        // 浮窗里三层滚动（root + 左栏 + 右栏）会冒出多条细滚动条，右侧看起来像「一半的竖条」。
        // 这里把外层变成不滚，只让左右两栏各自滚 —— 一条轴，不会裁到。
                // 只对「成员栏 + 日志」分栏视图收掉外层滚动（那份自己有两栏滚动条）；列表/建队视图必须能滚，
        // 否则底部那排「负责人可换的模型」被裁掉还滚不到（用户报的）。
        '.agiep-float-body [data-agiep-team="panel"]:has(.agiep-split){overflow:hidden !important;height:100%;}',
        '.agiep-float-body .agiep-split{flex:1 1 auto;min-height:0;}',
        '.agiep-float-body .agiep-pane-l,.agiep-float-body .agiep-pane-r{max-height:none;}',
        '.agiep-float-body{flex:1 1 auto;min-height:0;overflow:hidden;display:flex;flex-direction:column;}',
        '.agiep-float-body > *{flex:1 1 auto;min-height:0;}',
                ".agiep-float-seg{flex:0 0 auto;display:flex;align-items:center;}",
        ".agiep-seg{position:relative;display:inline-flex;padding:3px;border-radius:999px;flex:0 0 auto;box-sizing:border-box;background:color-mix(in srgb,currentColor 8%,var(--dsw-alias-bg-layer-1,#f7f8fa));box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 8%,transparent);}",
        ".agiep-seg-ind{position:absolute;top:3px;bottom:3px;border-radius:999px;background:var(--agiep-accent,#2563eb);box-shadow:0 1px 3px rgba(0,0,0,.16);transition:left .32s cubic-bezier(.2,.8,.25,1),width .32s cubic-bezier(.2,.8,.25,1);pointer-events:none;}",
        ".agiep-seg-opt{position:relative;z-index:1;flex:1 1 0;min-width:50px;height:24px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,#6b7280);font:inherit;font-size:11.5px;line-height:1;cursor:pointer;white-space:nowrap;transition:color .2s ease;}",
        ".agiep-seg-opt:hover{color:var(--dsw-alias-label-primary,#111);}",
        ".agiep-seg-opt.on{color:#fff;font-weight:600;}",
        ".agiep-seg-opt:focus-visible{outline:2px solid color-mix(in srgb,#2563eb 60%,transparent);outline-offset:2px;}",
        ".agiep-float-title{flex:0 1 auto;min-width:0;}",
        ".agiep-float-meta{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
        ".agiep-float-head > .agiep-mem,.agiep-float-head > .agiep-mem-state-pill{margin-left:auto;}",
        ".agiep-mem{display:inline-flex;align-items:center;gap:7px;height:26px;padding:0 8px 0 10px;border-radius:999px;flex:0 0 auto;box-sizing:border-box;border:0;cursor:pointer;font:inherit;background:color-mix(in srgb,#2563eb 10%,transparent);color:#1d4ed8;transition:background .2s ease,color .2s ease;}",
        ".agiep-mem:hover{background:color-mix(in srgb,#2563eb 16%,transparent);}",
        ".agiep-mem .agiep-mem-label{font-size:11px;font-weight:600;line-height:1;}",
        ".agiep-mem .agiep-mem-sw{position:relative;width:28px;height:16px;border-radius:999px;flex:0 0 auto;background:color-mix(in srgb,currentColor 26%,transparent);transition:background .24s ease;}",
        ".agiep-mem:not(.off) .agiep-mem-sw{background:#2563eb;}",
        ".agiep-mem .agiep-mem-sw::after{content:\"\";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.24);transition:transform .26s cubic-bezier(.34,1.56,.64,1);}",
        ".agiep-mem:not(.off) .agiep-mem-sw::after{transform:translateX(12px);}",
        ".agiep-mem.off{background:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 7%,transparent);color:var(--dsw-alias-label-secondary,#6b7280);}",
        ".agiep-mem:focus-visible,.agiep-mem-state-pill:focus-visible{outline:2px solid color-mix(in srgb,#2563eb 55%,transparent);outline-offset:2px;}",
        ".agiep-mem-state-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border-radius:999px;cursor:pointer;font-size:10.5px;font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563);background:color-mix(in srgb,currentColor 6%,transparent);}",
        ".agiep-mem-state-pill.off{opacity:.65;}",
        ".agiep-mem-led{width:7px;height:7px;border-radius:50%;flex:0 0 auto;background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb,#22c55e 16%,transparent);}",
        ".agiep-mem-led.off{background:#9ca3af;box-shadow:none;}",
        ".agiep-float-set{margin-left:0;width:26px;height:26px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;appearance:none;border:0;background:transparent;border-radius:7px;cursor:pointer;color:var(--dsw-alias-label-secondary,#6b7280);}",
        ".agiep-float-set:hover{background:color-mix(in srgb,currentColor 9%,transparent);color:var(--dsw-alias-label-primary,#111);}",
        ".agiep-float-head > .agiep-float-x{margin-left:2px;}",
        ".agiep-mem-scroll{overflow-x:visible !important;}",
        ".agiep-float-set.is-on{background:color-mix(in srgb,#2563eb 14%,transparent);color:#1d4ed8;}",
        "body[data-ds-dark-theme] .agiep-mem{background:color-mix(in srgb,#60a5fa 18%,transparent);color:#bfdbfe;}",
        "body[data-ds-dark-theme] .agiep-mem:not(.off) .agiep-mem-sw{background:#3b82f6;}",
        "body[data-ds-dark-theme] .agiep-mem.off{background:color-mix(in srgb,#fff 8%,transparent);color:#9aa3b2;}",
        ".agiep-float-body-mem{overflow:hidden !important;}",
        ".agiep-mem-wrap{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;}",
        ".agiep-mem-topbar{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:6px 12px;box-sizing:border-box;background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:0 1px 0 color-mix(in srgb,currentColor 8%,transparent);}",
        ".agiep-mem-topbar-t{flex:1 1 auto;min-width:0;font-size:11px;color:var(--dsw-alias-label-secondary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
        ".agiep-mem-new{flex:0 0 auto;display:flex;align-items:center;gap:5px;appearance:none;border:0;cursor:pointer;font:inherit;font-size:11px;font-weight:600;padding:5px 10px;border-radius:8px;background:var(--agiep-accent,#2563eb);color:#fff;transition:background .16s ease,transform .12s ease;}",
        ".agiep-mem-new:hover{background:#1d4ed8;}",
        ".agiep-mem-new:active{transform:scale(.97);}",
        ".agiep-mem-new-plus{font-size:13px;line-height:1;font-weight:700;}",
        ".agiep-mem-guide{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:5px 12px;font-size:10.5px;line-height:1.4;color:var(--dsw-alias-label-secondary,#4b5563);background:color-mix(in srgb,var(--agiep-accent,#2563eb) 6%,transparent);}",
        ".agiep-mem-guide span{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        ".agiep-mem-guide button{flex:0 0 auto;appearance:none;border:0;background:transparent;color:var(--agiep-accent,#2563eb);font:inherit;font-weight:600;cursor:pointer;padding:2px 4px;border-radius:5px;}",
        ".agiep-mem-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,currentColor 20%,transparent) transparent;}",
        ".agiep-team-menu{width:260px;padding:6px;max-height:min(440px,70vh);overflow-y:auto;}",
        ".agiep-team-menu-item{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 10px;border:0;border-radius:8px;background:transparent;font:inherit;font-size:12px;color:var(--dsw-alias-label-primary,#1f2329);cursor:pointer;text-align:left;}",
        ".agiep-team-menu-item:hover{background:color-mix(in srgb,#2563eb 10%,transparent);}",
        ".agiep-team-menu-item.is-on .agiep-team-menu-v{color:var(--agiep-accent,#2563eb);font-weight:600;}",
        ".agiep-team-menu-item.danger{color:#dc2626;}",
        ".agiep-team-menu-item.danger:hover{background:color-mix(in srgb,#dc2626 10%,transparent);}",
        ".agiep-team-menu-l{flex:1 1 auto;min-width:0;}",
        ".agiep-team-menu-v{flex:0 0 auto;font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af);font-variant-numeric:tabular-nums;}",
        ".agiep-team-menu-sep{height:1px;margin:4px 6px;background:color-mix(in srgb,currentColor 10%,transparent);}",
        ".agiep-emb-bar{display:flex;align-items:center;gap:6px;padding:6px 0 2px;min-width:0;}",
        ".agiep-emb-teams{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;overflow:hidden;flex-wrap:nowrap;}",
        ".agiep-emb-chip{flex:0 0 auto;appearance:none;border:0;border-radius:999px;padding:2px 8px;font:inherit;font-size:10.5px;color:var(--dsw-alias-label-secondary,#6b7280);background:color-mix(in srgb,currentColor 7%,transparent);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:132px;}",
        ".agiep-emb-chip.is-on{background:color-mix(in srgb,var(--agiep-accent,#2563eb) 16%,transparent);color:var(--dsw-alias-label-primary,#111);font-weight:600;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--agiep-accent,#2563eb) 55%,transparent);}",
        ".agiep-emb-chip.warn{color:#b45309;background:color-mix(in srgb,#d97706 14%,transparent);font-weight:600;}",
                // ── 无团队空状态：图标 + 标题 + 一行灰字（拿不到 sid 降成脚注）──
        // 用独立类名：设置页那个 .agiep-empty 是居中竖排的另一套，别互相污染。
        '.agiep-team-empty{display:flex;align-items:flex-start;gap:11px;margin:2px 0 4px;padding:14px 14px 13px;box-sizing:border-box;border-radius:12px;text-align:left;',
        '  background:color-mix(in srgb,var(--dsw-alias-label-primary,#111) 3%,var(--dsw-alias-bg-layer-2,#fff));',
        '  box-shadow:0 1px 2px rgba(0,0,0,.04),0 0 0 1px color-mix(in srgb,currentColor 8%,transparent);}',
        '.agiep-team-empty-ico{flex:0 0 auto;width:34px;height:34px;border-radius:10px;display:flex;align-items:center;justify-content:center;',
        '  background:color-mix(in srgb,#2563eb 12%,transparent);color:#2563eb;}',
        '.agiep-team-empty-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px;}',
        '.agiep-team-empty-t{font-size:12.5px;font-weight:600;line-height:1.4;color:var(--dsw-alias-label-primary,#111);}',
        '.agiep-team-empty-d{font-size:11px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-team-empty-note{font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#9ca3af);opacity:.7;}',
        'body[data-ds-dark-theme] .agiep-team-empty{background:color-mix(in srgb,#fff 5%,var(--dsw-alias-bg-layer-2,#26262a));}',
        'body[data-ds-dark-theme] .agiep-team-empty-ico{background:color-mix(in srgb,#60a5fa 20%,transparent);color:#bfdbfe;}',
        // ── 新建团队表单：头/脚固定，中段自己滚（面板不够高时底部不再被裁掉）──
        '.agiep-cf{display:flex;flex-direction:column;min-height:0;}',
        '.agiep-cf-head{flex:0 0 auto;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;}',
        '.agiep-cf-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary,#111);}',
        '.agiep-cf-sub{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-cf-body{flex:1 1 auto;min-height:0;max-height:min(50vh,340px);overflow-y:auto;overscroll-behavior:contain;',
        '  display:flex;flex-direction:column;gap:9px;padding:1px 2px 2px;}',
        '.agiep-team-pop .agiep-cf-body{max-height:min(58vh,460px);}',
        '.agiep-cf-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:9px;align-items:start;}',
        '.agiep-cf-col{display:flex;flex-direction:column;gap:9px;min-width:0;}',
        '.agiep-cf-sec{display:flex;flex-direction:column;gap:7px;padding:9px 10px;box-sizing:border-box;border-radius:11px;',
        '  background:var(--dsw-alias-bg-layer-2,#fff);',
        '  box-shadow:0 1px 2px rgba(0,0,0,.04),0 0 0 1px color-mix(in srgb,currentColor 8%,transparent);}',
        '.agiep-cf-sec-t{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;}',
        '.agiep-cf-sec-t b{font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-primary,#111);}',
        '.agiep-cf-sec-t span{font-size:10px;color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-cf-stack{display:flex;flex-direction:column;gap:7px;min-width:0;}',
        '.agiep-cf-line{display:flex;align-items:center;gap:7px;min-width:0;flex-wrap:wrap;}',
        '.agiep-cf-lab{flex:0 0 34px;font-size:11px;color:var(--dsw-alias-label-secondary,#6b7280);}',
        '.agiep-cf-grow{flex:1 1 110px;min-width:0;}',
        '.agiep-cf-hint{font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-cf-grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(146px,1fr));gap:6px 10px;}',
        '.agiep-cf-opt{display:flex;align-items:flex-start;gap:6px;font-size:11.5px;line-height:1.45;',
        '  color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;}',
        '.agiep-cf-opt input{flex:0 0 auto;margin:2px 0 0 0;accent-color:#2563eb;}',
        '.agiep-cf-opt span{min-width:0;}',
        '.agiep-cf-opt em{display:block;font-style:normal;font-size:10px;line-height:1.45;color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-cf-seg{display:inline-flex;gap:2px;padding:2px;border-radius:999px;background:color-mix(in srgb,currentColor 7%,transparent);}',
        '.agiep-cf-seg-b{appearance:none;border:0;font:inherit;font-size:11px;line-height:1;padding:5px 10px;border-radius:999px;cursor:pointer;',
        '  background:transparent;color:var(--dsw-alias-label-secondary,#6b7280);}',
        '.agiep-cf-seg-b.on{background:var(--agiep-accent,#2563eb);color:#fff;font-weight:600;}',
        '.agiep-cf-seg-b:focus-visible{outline:2px solid color-mix(in srgb,#2563eb 55%,transparent);outline-offset:1px;}',
        '.agiep-cf-swatches{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}',
        '.agiep-cf-sw{width:18px;height:18px;border-radius:50%;border:0;padding:0;cursor:pointer;box-sizing:border-box;',
        '  box-shadow:inset 0 0 0 1px rgba(0,0,0,.14);}',
        '.agiep-cf-sw.on{box-shadow:inset 0 0 0 1px rgba(0,0,0,.14),0 0 0 2px var(--dsw-alias-bg-layer-2,#fff),0 0 0 3.5px rgba(37,99,235,.55);}',
        '.agiep-cf-sw:focus-visible{outline:2px solid color-mix(in srgb,#2563eb 55%,transparent);outline-offset:2px;}',
        '.agiep-cf-cust{position:relative;display:inline-flex;align-items:center;gap:5px;font-size:10.5px;cursor:pointer;padding-left:2px;',
        '  color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '/* 自定义取色：色环用 CSS 画，原生 color 输入藏成 18px 的透明热区（各家渲染出来的方砖太抢眼） */',
        '.agiep-cf-cust::before{content:"";width:18px;height:18px;border-radius:50%;flex:0 0 auto;',
        '  background:conic-gradient(#dc2626,#d97706,#059669,#2563eb,#7c3aed,#dc2626);',
        '  box-shadow:inset 0 0 0 1px rgba(0,0,0,.16);}',
        '.agiep-cf-cust input{position:absolute;left:2px;top:50%;transform:translateY(-50%);width:18px;height:18px;',
        '  padding:0;border:0;opacity:0;cursor:pointer;}',
        '.agiep-cf-sym{width:56px;box-sizing:border-box;text-align:center;padding:5px 6px;font-size:12px;border-radius:8px;border:0;outline:none;',
        '  background:var(--dsw-alias-bg-layer-1,#f7f8fa);color:var(--dsw-alias-label-primary,#111);',
        '  box-shadow:0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);}',
        '.agiep-cf-prevs{display:flex;gap:8px;flex-wrap:wrap;}',
        '.agiep-cf-prev{flex:1 1 130px;min-width:0;display:flex;align-items:center;gap:7px;padding:6px 8px;box-sizing:border-box;',
        '  border-radius:9px;background:var(--dsw-alias-bg-layer-1,#f7f8fa);',
        '  box-shadow:0 0 0 1px color-mix(in srgb,currentColor 7%,transparent);}',
        '.agiep-cf-prev-bar{flex:0 0 auto;width:3px;height:16px;border-radius:2px;}',
        '.agiep-cf-prev-sq{flex:0 0 auto;width:16px;height:16px;border-radius:5px;display:flex;align-items:center;justify-content:center;',
        '  color:#fff;font-size:10px;font-weight:600;line-height:1;}',
        '.agiep-cf-prev-n{flex:0 0 auto;font-size:11px;color:var(--dsw-alias-label-primary,#111);}',
        '.agiep-cf-prev-hint{flex:1 1 auto;min-width:0;font-size:9.5px;line-height:1.4;text-align:right;',
        '  color:var(--dsw-alias-label-tertiary,#9ca3af);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '.agiep-cf-in,.agiep-cf-role{box-sizing:border-box;min-width:0;padding:5px 9px;font-size:12px;border-radius:8px;border:0;outline:none;',
        '  background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#111);',
        '  box-shadow:0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);}',
        '.agiep-cf-in{flex:1 1 auto;width:100%;}',
        '.agiep-cf-role{flex:0 0 84px;width:84px;}',
        '.agiep-cf-in:focus-visible,.agiep-cf-role:focus-visible,.agiep-cf-sym:focus-visible{',
        '  outline:2px solid color-mix(in srgb,#2563eb 45%,transparent);outline-offset:1px;}',
        '.agiep-cf-mrow{display:flex;flex-direction:column;gap:5px;padding:6px 7px;box-sizing:border-box;border-radius:9px;',
        '  background:color-mix(in srgb,currentColor 4%,transparent);}',
        '.agiep-cf-mline{display:flex;align-items:center;gap:6px;min-width:0;}',
        '.agiep-cf-del{flex:0 0 auto;width:24px;height:24px;padding:0;border:0;border-radius:7px;cursor:pointer;',
        '  font:inherit;font-size:13px;line-height:1;background:transparent;color:var(--dsw-alias-label-tertiary,#9ca3af);}',
        '.agiep-cf-del:hover{background:color-mix(in srgb,#dc2626 12%,transparent);color:#dc2626;}',
        '.agiep-cf-add{width:100%;padding:6px;font:inherit;font-size:11px;border-radius:9px;cursor:pointer;',
        '  border:1px dashed color-mix(in srgb,currentColor 22%,transparent);background:transparent;',
        '  color:var(--dsw-alias-label-secondary,#6b7280);}',
        '.agiep-cf-add:hover{background:color-mix(in srgb,currentColor 5%,transparent);}',
        '.agiep-cf-add:disabled{opacity:.5;cursor:default;}',
        '.agiep-cf-foot{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:8px 0 2px;',
        '  box-shadow:0 -1px 0 color-mix(in srgb,currentColor 9%,transparent);}',
                '.agiep-cf-sum{flex:1 1 auto;min-width:0;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#9ca3af);',
        '  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '.agiep-cf-btn{flex:0 0 auto;padding:6px 13px;font:inherit;font-size:12px;border-radius:8px;cursor:pointer;border:0;',
        '  background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#111);',
        '  box-shadow:0 1px 2px rgba(0,0,0,.06),0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);}',
        '.agiep-cf-btn.pri{background:var(--agiep-accent,#2563eb);color:#fff;box-shadow:0 2px 6px color-mix(in srgb,#2563eb 34%,transparent);}',
        '.agiep-cf-btn.pri:hover{background:#1d4ed8;}',
        '.agiep-cf-btn:disabled{opacity:.6;cursor:default;}',
        '.agiep-cf-btn:focus-visible{outline:2px solid color-mix(in srgb,#2563eb 55%,transparent);outline-offset:2px;}',
        'body[data-ds-dark-theme] .agiep-cf-sec{background:color-mix(in srgb,#fff 8%,var(--dsw-alias-bg-layer-2,#26262a));}',
        'body[data-ds-dark-theme] .agiep-cf-mrow{background:color-mix(in srgb,#fff 6%,transparent);}',
        'body[data-ds-dark-theme] .agiep-cf-in,body[data-ds-dark-theme] .agiep-cf-role,body[data-ds-dark-theme] .agiep-cf-sym{',
        '  background:color-mix(in srgb,#fff 9%,var(--dsw-alias-bg-layer-1,#2c2c31));}',
        'body[data-ds-dark-theme] .agiep-cf-btn{background:color-mix(in srgb,#fff 8%,var(--dsw-alias-bg-layer-2,#26262a));}',
        '@media (prefers-reduced-motion: reduce){.agiep-cf-seg-b,.agiep-cf-btn,.agiep-cf-add{transition:none}}',

        '.agiep-float-rs{position:absolute;right:2px;bottom:2px;width:16px;height:16px;cursor:nwse-resize;border-radius:4px;opacity:.5;',
        '  background:linear-gradient(135deg,transparent 0 46%,currentColor 46% 54%,transparent 54% 64%,currentColor 64% 72%,transparent 72%);}',
        '.agiep-float-rs:hover{opacity:.9;}',
        '@media (prefers-reduced-motion: reduce){.agiep-mem-new{transition:none}}',
        ".agiep-mem-pane{display:flex;flex-direction:column;gap:8px;padding:9px 11px 8px;box-sizing:border-box;}",
        ".agiep-mem-status{display:flex;align-items:center;gap:8px;padding:0 2px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary,#4b5563);min-height:20px;}",
        ".agiep-mem-status-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums;}",
        ".agiep-mem-warn{color:#dc2626;font-size:11px;}",
        ".agiep-mem-warnline{padding:4px 8px;border-radius:7px;background:color-mix(in srgb,#dc2626 9%,transparent);}",
        ".agiep-mem-tools{display:flex;align-items:center;gap:6px;}",
        ".agiep-mem-search{flex:1 1 auto;min-width:0;box-sizing:border-box;appearance:none;font:inherit;font-size:12px;padding:6px 11px;border-radius:9px;border:0;outline:none;background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#111);box-shadow:0 0 0 1px color-mix(in srgb,currentColor 11%,transparent);transition:box-shadow .15s ease;}",
        ".agiep-mem-search:focus-visible{box-shadow:0 0 0 2px color-mix(in srgb,#2563eb 45%,transparent);}",
        ".agiep-mem-reset{flex:0 0 auto;appearance:none;border:0;border-radius:8px;padding:5px 9px;font:inherit;font-size:11px;font-weight:600;cursor:pointer;color:var(--agiep-accent,#2563eb);background:color-mix(in srgb,#2563eb 10%,transparent);}",
        ".agiep-mem-reset:hover{background:color-mix(in srgb,#2563eb 16%,transparent);}",
        ".agiep-mem-filterbar{display:flex;flex-direction:column;gap:6px;}",
        ".agiep-mem-filterbar .agiep-seg{align-self:flex-start;}",
        ".agiep-mem-filterbar .agiep-seg-ind{background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:0 1px 3px rgba(0,0,0,.10),0 0 0 1px color-mix(in srgb,currentColor 8%,transparent);}",
        ".agiep-mem-filterbar .agiep-seg-opt.on{color:var(--agiep-accent,#2563eb);font-weight:600;}",
        ".agiep-mem-selects{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}",
        ".agiep-mem-cat{appearance:none;font:inherit;font-size:11px;padding:3px 8px;border-radius:8px;border:0;outline:none;max-width:100%;cursor:pointer;color:var(--dsw-alias-label-secondary,#4b5563);background:color-mix(in srgb,currentColor 5%,var(--dsw-alias-bg-layer-2,#fff));box-shadow:0 0 0 1px color-mix(in srgb,currentColor 10%,transparent);}",
        ".agiep-mem-cat:focus-visible{box-shadow:0 0 0 2px color-mix(in srgb,#2563eb 40%,transparent);}",
        ".agiep-mem-cat{appearance:none;padding-right:22px;background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 12 12'%3E%3Cpath d='M3 4.6 L6 7.4 L9 4.6' fill='none' stroke='%236b7280' stroke-width='1.7' stroke-linecap='round'/%3E%3C/svg%3E\");background-repeat:no-repeat;background-position:right 7px center;}",
        ".agiep-mem-count{flex:0 0 auto;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#9ca3af);font-variant-numeric:tabular-nums;}",
        ".agiep-mem-list{display:flex;flex-direction:column;gap:7px;}",
        ".agiep-mem-list-off{opacity:.62;}",
        ".agiep-mem-item{position:relative;display:flex;flex-direction:column;gap:6px;padding:9px 11px;border-radius:10px;box-sizing:border-box;background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:0 1px 2px rgba(12,32,80,.04),0 0 0 1px color-mix(in srgb,currentColor 7%,transparent);transition:box-shadow .16s ease,background .16s ease;}",
        ".agiep-mem-item:hover,.agiep-mem-item:focus-within{box-shadow:0 2px 8px rgba(12,32,80,.08),0 0 0 1px color-mix(in srgb,#2563eb 20%,transparent);}",
        ".agiep-mem-item.is-open{box-shadow:0 4px 14px rgba(12,32,80,.08),0 0 0 1px color-mix(in srgb,#2563eb 28%,transparent);}",
        "body[data-ds-dark-theme] .agiep-mem-item{background:color-mix(in srgb,#fff 6%,var(--dsw-alias-bg-layer-2,#1f2026));box-shadow:0 1px 2px rgba(0,0,0,.3),0 0 0 1px color-mix(in srgb,#fff 8%,transparent);}",
        "body[data-ds-dark-theme] .agiep-mem-item:hover{box-shadow:0 3px 12px rgba(0,0,0,.35),0 0 0 1px color-mix(in srgb,#60a5fa 25%,transparent);}",
        ".agiep-mem-text{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary,#1f2329);word-break:break-word;white-space:pre-wrap;}",
        ".agiep-mem-text.is-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer;white-space:normal;}",
        ".agiep-mem-text.is-clamp:hover{color:var(--agiep-accent,#1d4ed8);}",
        ".agiep-mem-text.is-clamp:focus-visible{outline:2px solid color-mix(in srgb,#2563eb 50%,transparent);outline-offset:3px;border-radius:4px;}",
        ".agiep-mem-item-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;min-height:22px;}",
        ".agiep-mem-meta{display:flex;align-items:center;gap:4px;flex-wrap:wrap;min-width:0;overflow:hidden;}",
        ".agiep-mem-tag{padding:0 5px;border-radius:5px;line-height:16px;font-size:10px;background:color-mix(in srgb,currentColor 7%,transparent);color:var(--dsw-alias-label-secondary,#6b7280);white-space:nowrap;max-width:120px;overflow:hidden;text-overflow:ellipsis;}",
        ".agiep-mem-scope.is-global{color:#1d4ed8;background:color-mix(in srgb,#2563eb 10%,transparent);}",
        "body[data-ds-dark-theme] .agiep-mem-scope.is-global{color:#bfdbfe;}",
        ".agiep-mem-foot-right{display:flex;align-items:center;gap:6px;flex:0 0 auto;}",
        ".agiep-mem-time{font-size:10px;color:var(--dsw-alias-label-tertiary,#9ca3af);font-variant-numeric:tabular-nums;white-space:nowrap;}",
        ".agiep-mem-rowbtns{display:inline-flex;align-items:center;gap:2px;opacity:.42;transition:opacity .15s ease;}",
        ".agiep-mem-item:hover .agiep-mem-rowbtns,.agiep-mem-item:focus-within .agiep-mem-rowbtns,.agiep-mem-rowbtns:hover{opacity:1;}",
        ".agiep-mem-actions{display:flex;align-items:center;gap:6px;}",
        ".agiep-mem-btn{appearance:none;font:inherit;font-size:11px;line-height:1;padding:4px 7px;border-radius:6px;cursor:pointer;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);}",
        ".agiep-mem-btn:hover,.agiep-mem-btn:focus-visible{background:color-mix(in srgb,#2563eb 12%,transparent);color:#1d4ed8;outline:none;}",
        ".agiep-mem-btn.pri{background:#2563eb;color:#fff;padding:6px 14px;font-weight:600;}",
        ".agiep-mem-btn.pri:hover{background:#1d4ed8;color:#fff;}",
        ".agiep-mem-btn.danger:hover,.agiep-mem-btn.danger:focus-visible{background:color-mix(in srgb,#dc2626 11%,transparent);color:#dc2626;}",
        ".agiep-pc-wrap{position:relative;display:inline-flex;}",
        ".agiep-pc{position:fixed;box-sizing:border-box;z-index:2147483005;width:196px;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#111);box-shadow:0 12px 30px rgba(0,0,0,.16),0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);animation:agiep-pc-in .16s cubic-bezier(.2,.8,.25,1);}",
        ".agiep-pc::after{content:\"\";position:absolute;right:12px;bottom:-5px;width:9px;height:9px;transform:rotate(45deg);background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:1px 1px 0 color-mix(in srgb,currentColor 10%,transparent);}",
        "@keyframes agiep-pc-in{from{opacity:0;transform:translateY(4px) scale(.97)}to{opacity:1;transform:none}}",
        ".agiep-pc-q{font-size:11.5px;font-weight:600;margin-bottom:8px;white-space:nowrap;}",
        ".agiep-pc-b{display:flex;justify-content:flex-end;gap:6px;}",
        ".agiep-pc-cancel,.agiep-pc-ok{appearance:none;border:0;font:inherit;font-size:11px;padding:4px 9px;border-radius:6px;cursor:pointer;}",
        ".agiep-pc-cancel{background:color-mix(in srgb,currentColor 8%,transparent);color:var(--dsw-alias-label-secondary,#4b5563);}",
        ".agiep-pc-ok{background:#dc2626;color:#fff;font-weight:600;}",
        ".agiep-mem-edit-foot{display:flex;justify-content:flex-end;gap:6px;}",
        ".agiep-mem-editing{box-shadow:0 0 0 1.5px color-mix(in srgb,#2563eb 45%,transparent);}",
        ".agiep-mem-edit,.agiep-mem-edit-tags{width:100%;box-sizing:border-box;appearance:none;font:inherit;font-size:12px;line-height:1.55;padding:7px 9px;border-radius:8px;border:0;resize:vertical;background:var(--dsw-alias-bg-layer-1,#f7f8fa);color:var(--dsw-alias-label-primary,#111);box-shadow:0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);}",
        ".agiep-mem-edit-scope{width:100%;box-sizing:border-box;font:inherit;font-size:11.5px;padding:6px 8px;border-radius:8px;border:0;background:var(--dsw-alias-bg-layer-1,#f7f8fa);color:var(--dsw-alias-label-primary,#111);box-shadow:0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);}",
        ".agiep-mem-hint{font-size:10.5px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#9ca3af);}",
        ".agiep-mem-notes{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#9ca3af);padding:0 2px;}",
        ".agiep-mem-notes summary{cursor:pointer;user-select:none;list-style:none;padding:2px 0;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#9ca3af);}",
        ".agiep-mem-notes summary::-webkit-details-marker{display:none;}",
        ".agiep-mem-notes summary::before{content:\"›\";display:inline-block;margin-right:5px;transition:transform .15s ease;}",
        ".agiep-mem-notes[open] summary::before{transform:rotate(90deg);}",
        ".agiep-mem-notes .agiep-mem-hint{margin-top:5px;}",
        ".agiep-mem-emptybox{padding:24px 10px 20px;}",
        ".agiep-mem-emptybox .agiep-empty-ico{width:42px;height:42px;border-radius:13px;}",
        ".agiep-mem-emptybox h3{font-size:13px;}",
        ".agiep-mem-skeletons{display:flex;flex-direction:column;gap:7px;}",
        ".agiep-mem-skel{display:flex;flex-direction:column;gap:6px;padding:10px 11px;border-radius:10px;background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:0 0 0 1px color-mix(in srgb,currentColor 6%,transparent);}",
        ".agiep-mem-skel i{display:block;height:10px;border-radius:5px;background:linear-gradient(90deg,color-mix(in srgb,currentColor 6%,transparent),color-mix(in srgb,currentColor 12%,transparent),color-mix(in srgb,currentColor 6%,transparent));background-size:200% 100%;animation:agiep-skel 1.4s ease infinite;}",
        ".agiep-mem-skel i:nth-child(2){width:88%;}",
        ".agiep-mem-skel i:nth-child(3){width:38%;height:8px;}",
        "@keyframes agiep-skel{from{background-position:100% 0}to{background-position:-100% 0}}",
        "@media (prefers-reduced-motion: reduce){.agiep-seg-ind,.agiep-mem-sw,.agiep-mem-sw::after,.agiep-mem-skel i{transition:none;animation:none;}}",
        // ── 面板内设置页 ──
        '.agiep-set-pane{display:flex;flex-direction:column;gap:10px;padding:10px 12px;box-sizing:border-box;overflow-y:auto;}',
        '.agiep-set-head{display:flex;align-items:center;gap:8px;}',
        '.agiep-set-back{appearance:none;border:0;background:transparent;font:inherit;font-size:14px;line-height:1;cursor:pointer;',
        '  color:var(--dsw-alias-label-secondary,#6b7280);width:24px;height:24px;border-radius:7px;}',
        '.agiep-set-back:hover{background:color-mix(in srgb,currentColor 10%,transparent);}',
        '.agiep-set-title{flex:1 1 auto;font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary,#111);}',
        '.agiep-set-saved{font-size:10.5px;color:#16a34a;}',
        '.agiep-set-row{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:10px;box-sizing:border-box;',
        '  background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:0 1px 2px rgba(0,0,0,.05),0 0 0 1px color-mix(in srgb,currentColor 7%,transparent);}',
        '.agiep-set-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;}',
        '.agiep-set-meta b{font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-primary,#111);}',
        '.agiep-set-meta span{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#9ca3af);line-height:1.4;}',
        '.agiep-set-seg{position:relative;display:inline-flex;padding:3px;gap:2px;border-radius:999px;background:color-mix(in srgb,currentColor 7%,transparent);flex:0 0 auto;}',
        '.agiep-set-seg-b{appearance:none;border:0;background:transparent;font:inherit;font-size:11px;padding:3px 9px;border-radius:999px;cursor:pointer;',
        '  color:var(--dsw-alias-label-secondary,#6b7280);}',
        '.agiep-set-seg-b.on{background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,#111);font-weight:600;',
        '  box-shadow:0 1px 2px rgba(0,0,0,.1),0 0 0 1px color-mix(in srgb,currentColor 8%,transparent);}',
        '.agiep-set-num{width:78px;appearance:none;font:inherit;font-size:11.5px;padding:5px 7px;border-radius:8px;border:0;text-align:right;',
        '  background:var(--dsw-alias-bg-layer-1,#f7f8fa);color:var(--dsw-alias-label-primary,#111);',
        '  box-shadow:0 0 0 1px color-mix(in srgb,currentColor 12%,transparent);font-variant-numeric:tabular-nums;}',
        '@media (prefers-reduced-motion: reduce){.agiep-float-ball{transition:none}.agiep-float-win{animation:none}.agiep-eyes{transition:none}',
        '  .agiep-mem,.agiep-mem .agiep-mem-sw,.agiep-mem .agiep-mem-sw::after{transition:none}}',
      ].join('\n')
    }

    /**
     * 会话行标记的主路径：直接观察侧栏 DOM。
     * 原因：sidebar.session.row.leading 的契约写明「只有行的主状态为 idle 时才挂载」，
     * 忙碌/有消息的行会被状态点占据，插件组件根本不渲染——所以不能只靠插槽。
     */
    // 热重载（HMR）会重新求值模块，模块级变量随之重置，但旧观察器还挂在 document.body 上。
    // 用 window 上的单例锁 + 旧观察器句柄，保证任何时刻只有一个。
    const MARKER_KEY = '__agiepRowMarker'
    function startRowMarker() {
      const prev = window[MARKER_KEY]
      if (prev) {
        try { prev.mo && prev.mo.disconnect() } catch (e) {}
        try { prev.off && prev.off() } catch (e) {}
        try { prev.cssGuard && clearInterval(prev.cssGuard) } catch (e) {}
      }
      ensureRowCss()

      let expandedTeams = readExpandedTeams()
      let lastMap = null
      const decorate = function (map) {
        lastMap = map || {}
        const rows = []
        const list = document.querySelectorAll('[data-row-key^="session:"]')
        for (let i = 0; i < list.length; i++) rows.push(list[i])
        const infos = rows.map(function (row) {
          const key = row.getAttribute('data-row-key') || ''
          const sid = key.slice('session:'.length).replace(/^session-/, '')
          return { row: row, sid: sid, tag: map ? map[sid] : null }
        })
        const leaderPresent = {}
        const memberCounts = {}
        for (let i = 0; i < infos.length; i++) {
          const tag = infos[i].tag
          if (!tag || !tag.teamId) continue
          if (tag.lead) leaderPresent[tag.teamId] = true
          else memberCounts[tag.teamId] = (memberCounts[tag.teamId] || 0) + 1
        }
        for (let i = 0; i < infos.length; i++) {
          const row = infos[i].row
          const tag = infos[i].tag
          if (tag) {
            // 只在值变化时写 DOM：本函数被 MutationObserver 回调，无条件 setAttribute /
            // 改 textContent 会产生新的 childList 变更，观察器再触发本函数 → 死循环把渲染进程打满。
            if (row.getAttribute('data-agiep-team-row') !== '1') row.setAttribute('data-agiep-team-row', '1')
            const color = tag.color || '#2563eb'
            if (row.style.getPropertyValue('--agiep-team-color') !== color) row.style.setProperty('--agiep-team-color', color)
            const leadFlag = tag.lead ? '1' : ''
            if ((row.getAttribute('data-agiep-team-lead') || '') !== leadFlag) {
              if (leadFlag) row.setAttribute('data-agiep-team-lead', leadFlag)
              else row.removeAttribute('data-agiep-team-lead')
            }
          } else if (row.hasAttribute('data-agiep-team-row')) {
            row.removeAttribute('data-agiep-team-row')
            row.removeAttribute('data-agiep-team-lead')
            row.style.removeProperty('--agiep-team-color')
          }

          // 小方块：仅当团队写了标识才显示（留空不加）。
          // 插槽（sidebar.session.row.leading）在 idle 行会自己渲染 <span class="agiep-team-chip">，
          // 那种行我们不再注入，否则同一行出现两个方块。
          const want = tag && tag.symbol ? String(tag.symbol) : ''
          const slotChip = row.querySelector('.agiep-team-chip')
          let chip = row.querySelector(':scope > .agiep-row-chip')
          if (want && slotChip && chip) {
            chip.remove()          // 插槽接管了，撤掉自己注入的那个
            chip = null
          }
          if (want && !slotChip) {
            if (!chip) {
              chip = document.createElement('span')
              chip.className = 'agiep-row-chip'
              row.insertBefore(chip, row.firstChild)
            }
            if (chip.textContent !== want) chip.textContent = want
            if (chip.dataset.agiepColor !== (tag.color || '#2563eb')) {
              chip.dataset.agiepColor = tag.color || '#2563eb'
              chip.style.background = tag.color || '#2563eb'
            }
            const chipTitle = '团队标识 ' + want
            if (chip.title !== chipTitle) chip.title = chipTitle
          } else if (chip) {
            chip.remove()
          }

          // 团队堆叠开关：只放在负责人行；折叠时隐藏成员行，仅显示负责人。
          const tid = tag && tag.teamId ? String(tag.teamId) : ''
          const count = tid ? (memberCounts[tid] || 0) : 0
          let stackBtn = row.querySelector(':scope > .agiep-row-stack')
          if (tag && tag.lead && tid && count > 0) {
            if (!stackBtn) {
              stackBtn = document.createElement('button')
              stackBtn.type = 'button'
              stackBtn.className = 'agiep-row-stack'
              stackBtn.addEventListener('click', function (e) {
                e.preventDefault(); e.stopPropagation()
                const id = stackBtn.getAttribute('data-agiep-team') || ''
                if (!id) return
                if (expandedTeams.has(id)) expandedTeams.delete(id); else expandedTeams.add(id)
                writeExpandedTeams(expandedTeams)
                decorate(lastMap)
              })
              stackBtn.addEventListener('pointerdown', function (e) { e.stopPropagation() })
              stackBtn.addEventListener('mousedown', function (e) { e.stopPropagation() })
              row.insertBefore(stackBtn, row.firstChild)
            }
            const expanded = expandedTeams.has(tid)
            if (stackBtn.getAttribute('data-agiep-team') !== tid) stackBtn.setAttribute('data-agiep-team', tid)
            const label = stackButtonLabel(expanded, count)
            if (stackBtn.textContent !== label) stackBtn.textContent = label
            const teamName = tag.teamName || '团队'
            const title = expanded ? ('堆叠「' + teamName + '」的 ' + count + ' 个成员对话，只显示负责人') : ('展开「' + teamName + '」的 ' + count + ' 个成员对话')
            if (stackBtn.title !== title) stackBtn.title = title
            const aria = expanded ? ('堆叠团队成员对话，只显示负责人（' + teamName + '）') : ('展开 ' + count + ' 个团队成员对话（' + teamName + '）')
            if (stackBtn.getAttribute('aria-label') !== aria) stackBtn.setAttribute('aria-label', aria)
            const expStr = expanded ? 'true' : 'false'
            if (stackBtn.getAttribute('aria-expanded') !== expStr) stackBtn.setAttribute('aria-expanded', expStr)
          } else if (stackBtn) {
            stackBtn.remove()
          }

          const hide = stackHiddenFor(tag, !!(tid && leaderPresent[tid]), expandedTeams)
          if (hide) {
            if (row.getAttribute('data-agiep-stacked-member') !== '1') row.setAttribute('data-agiep-stacked-member', '1')
          } else if (row.hasAttribute('data-agiep-stacked-member')) {
            row.removeAttribute('data-agiep-stacked-member')
          }
        }
      }

      const tick = function () {
        loadTeamTags(false).then(decorate).catch(function () {})
      }

      // 建队 / 删队成功：别等 MutationObserver 那 200ms，直接重取标签并重上色
      const onTeamChange = function () { loadTeamTags(true).then(decorate).catch(function () {}) }
      window.addEventListener(TEAM_EVT, onTeamChange)
      tick()
      // 侧栏重渲染 / 切换工作区 / 新建会话都会换 DOM，跟着重新上色。
      // 回调里合并到一次 tick：观察整个 body 时（流式输出也会触发）必须防抖，
      // 否则每个字节的 DOM 变更都会跑一遍全量扫描。
      let scheduled = false
      const schedule = function () {
        if (scheduled) return
        scheduled = true
        setTimeout(function () { scheduled = false; tick() }, 200)
      }
      const mo = new MutationObserver(schedule)
      mo.observe(document.body, { childList: true, subtree: true })
      // 观察器只关心「侧栏 DOM 变了」。如果样式表被宿主 HMR 冲掉，补一次即可，
      // 用低频守护而不是再挂一个观察器。
      const cssGuard = setInterval(function () {
        if (!document.getElementById(ROW_CSS_ID)) ensureRowCss()
      }, 5000)
      window[MARKER_KEY] = { mo: mo, cssGuard: cssGuard, off: function () { window.removeEventListener(TEAM_EVT, onTeamChange) } }
    }

    function SessionTag(props) {
      const [tag, setTag] = react.useState(null)
      const sid = String((props && props.sessionId) || '').replace(/^session-/, '')

      react.useEffect(function () {
        if (!sid) return undefined
        let alive = true
        const load = function () {
          loadTeamTags(false).then(function (map) { if (alive) setTag(map[sid] || null) }).catch(function () {})
        }
        load()
        // 建队 / 删队之后立刻重取：这个方块是 React 渲染的，没有观察器兜底，
        // 不重取就会一直挂在会话行上（用户报的「删了队还留一个旗帜」）。
        const onChange = function () { load() }
        window.addEventListener(TEAM_EVT, onChange)
        return function () { alive = false; window.removeEventListener(TEAM_EVT, onChange) }
      }, [sid])

      // 整行上色交给 startRowMarker 的观察器，这里只负责这个 16px 小方块本身。
      // 没写标识（symbol 留空）就不放方块：和观察器那条路一致（那边只给整行色条，不加方块）。
      const sym = String((tag && tag.symbol) || '').trim()
      if (!tag || !sym) return null
      return h('span', {
        className: 'agiep-team-chip',
        title: '团队 ' + sym,
        style: { background: tag.color || '#2563eb' },
      }, sym)
    }

    function apply(ctx, config) {
      // 两个显示开关只决定「入口挂不挂」：顶部栏目是 slot 注册，必须在这里判；气泡是 body 上的自建根，可以随时挂/收。
      // config 拿不到就回落本机缓存（设置页保存时写的），再回落默认「都开」。
      const ui = resolveUiFlags(config)
      window.__agiepUi = ui
      // 气泡齿轮直达插件设置页：不占 settings.notice 单槽，走宿主 sidebar.settings 的 shell store。
      window.__agiepOpenHostSettings = function (sectionId) { return openHostSettingsSection(ctx.slots, sectionId || SECTION_ID) }
      // 设置页：**不**注册自定义 plugins.row.config —— index.js 里 Config 的每个字段都标了 .volatile()，
      // 宿主会按 schema 自动生成「设置 → 插件」里的配置表单。上一版在这里注册了自己的表单，
      // 它要宿主注入 props.form/props.view='page'，拿不到就整页空白（用户报「设置页没有注册」就是这个）。

      // 主路径：观察 DOM 给整行上色（不依赖插槽挂载条件）。
      startRowMarker()
      installTeamTabClickWatch(ui.floatBall)

      // 设置页：自己一页（宿主的插件页只显示 Config 行，不给我们页面；其它插件也都是自己注册 settings.section）
      ctx.slots.inject('settings.section', function () {
        return ctx.slots.register(
          { name: 'settings.section', id: SECTION_ID, order: 62, label: function () { return '智能体Pro' } },
          AgiepSettingsPageSafe,
        )
      })
      // 导航图标：按 settings.section 的 id 对上（鲸鱼娘）
      ctx.slots.inject('settings.section.icon', function () {
        return ctx.slots.register(
          { name: 'settings.section.icon', id: SECTION_ID, order: 62 },
          function () { return h(WhaleIcon, { size: 18 }) },
        )
      })
      // 会话 id 桥：常驻在输入区（session 作用域，宿主注入 sessionId），让浮窗不必先打开团队栏也能拿到 sid。
      // 非团队记忆虽然进公共，但团队成员看自己的团队记忆、面板显示归属都还要这个 sid。
      try {
        ctx.slots.inject('conversation.input.dock', function () {
          return ctx.slots.register(
            { name: 'conversation.input.dock', id: 'dsh-agiep-2048-session-bridge', order: 30 },
            SessionReporter,
          )
        })
      } catch (e) { /* 宿主没有这个槽时退回 TeamPanel 发布 sid */ }
      // 次路径：idle 的行还能在标题前那个 16px 格里显示小方块。
      ctx.slots.inject('sidebar.session.row.leading', function () {
        return ctx.slots.register(
          { name: 'sidebar.session.row.leading', id: 'dsh-agiep-2048-session-tag', order: 20, label: function () { return '团队标识' } },
          SessionTag,
        )
      })

      // 新会话那一行里、workspace 与「模式(PTC)」之后的右侧紧凑位：团队入口 + 新建团队表单。
      // DSH 0.4 已没有自带 agent-team 的菜单项（实测 0.4.0-alpha.1 只有 worktree-ui 注册 hero.options），
      // 2026-12-14 为防重复撤掉的那个入口重新挂上，右上角「团队」可直达新建团队。
      ctx.slots.inject('conversation.hero.options', function () {
        return ctx.slots.register(
          { name: 'conversation.hero.options', id: TEAM_LEFT, order: 10, label: function () { return '团队' } },
          TeamEntry,
        )
      })

      // 会话顶部 tab（排在 dsh-context 的「编队」右边）。内容按「本对话绑定的团队」过滤：
      // 没绑定的对话只显示绑定向导，不会看到别人的团队。
      if (ui.teamTab) {
        ctx.slots.inject('conversation.view', function () {
          return ctx.slots.register(
            { name: 'conversation.view', id: TEAM_TAB, order: 31, label: function () { return '团队' } },
            TeamPanelSafe,
          )
        })
      }
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
  })

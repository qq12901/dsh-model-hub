window.__ModuleLoader__.load({
  id: 'dsh-model-hub',
  factory(require) {
    const React = require('react')
    const { createElement: h, useRef, useState, useEffect } = React
    const ns = 'dsh.model-hub'
    const labels = {
      nav: ['DSH 模型中枢','DSH Model Hub'], title: ['DSH 模型中枢 · 本机网关','DSH Model Hub · Local gateway'],
      on: ['运行中','Running'], off: ['已停止','Stopped'], start: ['启动网关','Start gateway'], stop: ['停止','Stop'],
      refresh: ['刷新','Refresh'], channels: ['上游渠道','Channels'], add: ['添加渠道','Add channel'],
      welcome: ['网关已运行，尚未连接上游。请添加有权使用的 API，不需要电脑或 Python。','Gateway running, no upstream yet. Add an authorized API. No PC or Python required.'],
      ready: ['模型已发布，实际可用性以上游为准。新建会话，选择 DSH 模型中枢 → 渠道名 · 模型 ID 测试。','Models published. To verify access, start a chat with DSH Model Hub → channel · model ID.'],
      more: ['更多操作','More actions'], found: ['同步成功，发现模型','Models discovered'],
      manualSaved: ['手动模型已保存，密钥尚未验证。','Manual models saved. The key has not been verified.'],
      pickSaved: ['已保存模型选择','Model selection saved'], keySaved: ['密钥已更换，请同步验证权限。','Key replaced. Sync to check access.'],
      deleted: ['渠道及其本机密钥记录已删除。','Channel and its stored upstream key removed.'],
      portSaved: ['端口已保存，请启动网关。','Port saved. Start the gateway.'],
      upstreamGuide: ['填上游提供的 HTTPS 地址（到 /v1 为止）。不要填本机网关 8789 端口。','Use the upstream HTTPS address ending in /v1, not this local gateway.'],
      tip: ['本机网关的渠道和模型请在「设置 → DSH 模型中枢」管理。','Manage local gateway channels and models in Settings → DSH Model Hub.'],
      idle: ['没有可用模型。请启用渠道并至少勾选一项。','Enable a channel and select at least one model.'],
      stopped: ['启动后会在模型选择器中显示勾选的模型。','Start the gateway to publish selected models in DSH.'],
      stopNote: ['停止会中断进行中的请求并撤下手机模型。下次打开 DSH 时保留停止状态。','Stopping cancels active requests and removes mobile models until you start again.'],
      requests: ['请求','Requests'], failed: ['失败','Failed'], input: ['输入 token','Input tokens'], output: ['输出 token','Output tokens'],
      active: ['处理中','Active'], models: ['已选模型','Selected models'], label: ['渠道名称','Channel name'],
      base: ['上游 API 地址','Upstream base URL'], apiKey: ['上游 API 密钥','Upstream API key'],
      placeholder: ['例如：个人渠道','e.g. Personal'], plain: ['只填密钥，不加 Bearer','Raw key, without Bearer'],
      warning: ['核对地址后再保存。密钥只用于这个上游；使用模型会发送对话、附件和工具上下文，可能产生费用。','Check the URL first. The key is bound to this endpoint. Using a model sends chat, attachments and tool context and may incur charges.'],
      manual: ['手动填写模型 ID（可选）','Enter model IDs manually (optional)'], manualNote: ['逗号分隔。填入后跳过联网校验，作为文本模型添加。','Separate IDs with commas. Skips discovery and adds text models without checking the key.'],
      onboard: ['自动读取最多 80 个模型，首批勾选前 12 个。','Reads up to 80 models and selects the first 12.'],
      save: ['保存','Save'], saveSync: ['连接并同步','Connect and sync'], saveManual: ['保存手动模型','Save manual models'],
      cancel: ['取消','Cancel'], ok: ['确定','Confirm'], updated: ['已更新','Updated'], sync: ['同步模型','Sync models'],
      enable: ['启用','Enable'], pause: ['停用','Disable'], disabled: ['已停用','Disabled'],
      edit: ['选择模型','Choose models'], filter: ['查找模型 ID','Filter model IDs'], vision: ['图文','Vision'], text: ['文本','Text'],
      all: ['全选','Select all'], none: ['清空','Clear'], noMatch: ['无匹配模型','No match'],
      syncNote: ['同步保留仍在目录中的选择，新模型需手动勾选。','Sync retains matching selections. Select new models manually.'],
      selectNote: ['保存会替换此渠道的选择。清空后，该渠道的模型会从 DSH 撤下。','Saving replaces this selection. Clearing removes its models from DSH.'],
      rotate: ['更换密钥','Replace key'], rotateNote: ['更换后请同步以确认密钥权限。','Sync after replacing the key to check its access.'],
      remove: ['删除渠道','Remove'], removeNote: ['删除此渠道、模型选择和已存密钥？此操作不可撤销。','Remove this channel, its selection and its stored key? This cannot be undone.'],
      local: ['本机应用接入','Other local apps'], localNote: ['DSH 自动连接。仅当需要让同一手机上的其他客户端使用全部已选模型时，才生成单独的本机密钥。','DSH connects automatically. Issue a separate local key only to let other apps on this phone use all selected models.'],
      generate: ['生成本机密钥','Create local key'], revoke: ['撤销本机密钥','Revoke local key'], revokeNote: ['撤销后，其他客户端将断开。DSH 内部连接不受影响。','This disconnects other clients, not DSH itself.'],
      copy: ['复制','Copy'], copied: ['已复制。请注意剪贴板隐私。','Copied. Keep your clipboard private.'], hide: ['关闭显示','Dismiss'],
      once: ['仅本次显示，60 秒后隐藏。请妥善保存，不要发到聊天里。','Shown once for 60 seconds. Store it privately, never in chat.'],
      copyFail: ['请长按文本手动复制。','Long press the text to copy it manually.'], noCrypto: ['请在本机安全环境中打开 DSH。','Open DSH in a secure local context.'],
      issued: ['已授权本机密钥。模型 ID 请从 /v1/models 获取。','Local key enabled. Get model IDs from /v1/models.'],
      portLabel: ['本机监听端口','Local port'], portNote: ['仅绑定 127.0.0.1，停止网关后可更换端口。','Binds only to 127.0.0.1. Stop before changing the port.'],
        console: ['DSH 模型中枢控制台','DSH Model Hub console'], apiRoot: ['API 根地址','API root'], openConsole: ['打开控制台','Open console'],
       createLogin: ['生成网页登录码','Generate web login code'], loginExpires: ['此码两分钟后到期，仅可用于控制台登录。','This code expires in two minutes and is only for console login.'],
       consoleStopped: ['网关未运行。启动后可打开控制台并生成网页登录码。','The gateway is stopped. Start it to open the console and generate a web login code.'],
       recent: ['最近请求','Recent requests'], history: ['历史记录已持久化且最多保留 500 条；若存储失败则仅保留在内存。点刷新更新。','History is persisted and capped at 500 records; storage errors fall back to memory only. Refresh to update.'],
      noCalls: ['暂无模型请求','No model calls yet'], wait: ['正在处理…','Working…'], retry: ['重试','Retry'],
      denied: ['仅限本机 DSH 所有者。请从手机 DSH 重新打开。','Local DSH owner required. Reopen from this device.'],
      address: ['请填写 HTTPS API 根地址，以 /v1 结尾。HTTP 仅限本机。','Use an HTTPS API root ending in /v1. HTTP is local-only.'],
      self: ['请填上游地址，不要填本机网关或 DSH 自身地址。','Use the upstream, not this gateway or DSH.'],
      name: ['请填写 1–36 字的渠道名称。','Enter a channel name (1–36 characters).'], nameUsed: ['渠道名称已存在。','Channel name is in use.'],
      key: ['密钥无效，请检查空格和前缀。','Check the key for spaces or prefixes.'], missing: ['请重新授权此渠道。','Reauthorize this channel.'],
      model: ['请检查模型 ID，每个渠道最多 80 项。','Check the model IDs; up to 80 per channel.'], limit: ['最多添加 8 个渠道。','Up to eight channels.'],
      auth: ['上游拒绝了密钥，请核对密钥和权限。','Check the upstream API key and its permissions.'],
      notFound: ['未找到接口，请核对地址。无模型目录时可手动填写模型 ID。','Check the URL. Enter model IDs manually if there is no catalog.'],
      empty: ['没有可导入的模型，请核对权限或手动填写。','No suitable models. Check access or enter IDs manually.'],
      catalog: ['目录格式不兼容，请改用手动模型。','Unsupported catalog; enter model IDs manually.'], json: ['返回的不是有效 JSON，请核对 API 地址。','Invalid JSON. Check the API URL.'],
      connect: ['连接失败，请检查网络、证书和上游地址。','Check connectivity, certificate and upstream URL.'], timeout: ['上游响应超时，请稍后重试。','Upstream timed out. Retry later.'],
      rate: ['上游限流，请稍后重试。','Rate limited. Retry later.'], quota: ['请检查上游额度。','Check the upstream quota.'], busy: ['服务繁忙，请稍后重试。','Service busy. Retry later.'],
      occupied: ['端口被占用，请修改端口再启动。','Port in use. Change it and start again.'], port: ['端口须为 1024–65535，不能与 DSH 相同。','Use a port between 1024 and 65535 other than DSH.'],
      listen: ['无法监听本机端口。','Cannot bind the local port.'], stale: ['设置已变化，已刷新，请核对后再操作。','Settings changed. Review the refreshed values before trying again.'],
      storage: ['存储操作未完成。请刷新并检查可用空间。','Storage failed. Refresh and check free space.'], duplicate: ['wb-mobile 已被其他插件使用。','Another plugin owns wb-mobile.'],
      route: ['未能发布模型。请检查 DSH 内置适配器。','Unable to publish models. Check the built-in adapter.'],
      size: ['数据过大，请缩小后重试。','Payload too large.'], invalid: ['操作未完成，请检查设置后重试。','Could not complete the operation. Check settings.'],
      offline: ['无法连接管理面板。请刷新 DSH 后重试。','Cannot reach the panel. Refresh DSH and try again.'],
    }
    const dict = i => Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, v[i]]))
    const css = `
      .wbm{--muted:var(--dsw-alias-label-secondary);--line:var(--dsw-alias-border-l1);--accent:var(--dsw-alias-brand-primary);--err:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.5;max-width:760px;margin:0 auto;padding:12px 4px 28px;overflow-wrap:anywhere;min-width:0}
      .wbm *{box-sizing:border-box;min-width:0}.wbm h2,.wbm h3,.wbm p{margin:0}.wbm h2{font-size:20px;font-weight:600}.wbm h3{font-size:15px;font-weight:600}.wbm small,.wbm p{font-size:13px;color:var(--muted)}
      .wbm .block,.wbm details.box{border:1px solid var(--line);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:14px}.wbm.stack,.wbm .stack{display:flex;flex-direction:column;gap:12px}.wbm .row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.wbm .apart{justify-content:space-between}.wbm .grow{flex:1 1 110px}.wbm .mono{user-select:text;font:12px/1.6 ui-monospace,monospace;word-break:break-all}
       .wbm button,.wbm input,.wbm textarea{color:inherit;font:inherit;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);border-radius:9px;padding:8px 11px;min-height:40px}.wbm input:not([type=checkbox]),.wbm textarea{display:block;width:100%;margin-top:5px;font-size:16px}.wbm button{cursor:pointer;font-weight:500}.wbm button:disabled{opacity:.55;cursor:default}.wbm button.primary{background:var(--accent);border-color:var(--accent);color:var(--dsw-alias-bg-base)}.wbm .danger{color:var(--err)}.wbm a{color:var(--accent)}.wbm :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
      .wbm summary{cursor:pointer;font-weight:600;min-height:24px}.wbm details[open]>summary{margin-bottom:10px}.wbm .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:8px}.wbm .metric{padding:10px;background:var(--dsw-alias-bg-layer-2);border-radius:10px}.wbm strong{display:block;font-size:18px;font-variant-numeric:tabular-nums}.wbm .run{color:var(--dsw-alias-state-success-primary)}.wbm .badge{font-size:12px;font-weight:600;display:inline-flex;align-items:center;gap:6px}.wbm .badge:before{content:'';width:7px;height:7px;background:currentColor;border-radius:50%}
      .wbm .list{max-height:44vh;overflow:auto;overscroll-behavior:contain}.wbm .item{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line)}.wbm input[type=checkbox]{width:18px;height:18px;min-height:auto;flex-shrink:0;accent-color:var(--accent)}.wbm .msg{position:sticky;top:0;background:var(--dsw-alias-bg-overlay);border:1px solid var(--line);box-shadow:0 2px 8px var(--line);border-radius:10px;padding:10px;z-index:2}.wbm progress{width:100%;height:5px;accent-color:var(--accent);display:block;margin-top:6px}
      .wbm button,.wbm summary,.wbm .item{min-height:44px}.wbm summary{padding-block:10px}.wbm details.box{padding-block:6px}.wbm details.box[open]{padding-bottom:14px}.wbm .block>details>summary{color:var(--muted);font-size:13px}.wbm input:disabled{cursor:default}.wbm .stack>*{flex-shrink:0}
    `
    const field = (label, attrs) => h('label', null, label, h('input', { autoComplete: 'off', ...attrs }))
    const row = (...children) => h('div', { className:'row' }, ...children)
    const apart = (...children) => h('div', { className:'row apart' }, ...children)
    const stack = (...children) => h('div', { className:'stack' }, ...children)
    const block = (...children) => h('section', { className:'stack block' }, ...children)
    const note = text => h('p', null, text)
    const mono = text => h('div', { className:'mono', dir:'ltr' }, text)
    const password = (t, ref) => field(t('apiKey'), { type:'password', ref, required:true, autoComplete:'new-password', maxLength:4096, placeholder:t('plain') })
    function Add({ t, run, btn, done }) {
      const key = useRef(null), name = useRef(null), url = useRef(null)
      const [manual, setManual] = useState('')
      async function submit() {
        const result = await run('add', { name:name.current.value.trim(), baseURL:url.current.value.trim(), apiKey:key.current.value, manual })
        if (result) { if (key.current) key.current.value = ''; done() }
      }
      return block(h('h3',null,t('add')),
        field(t('label'), {ref:name, placeholder:t('placeholder'),maxLength:36}),
        field(t('base'), {ref:url, type:'url', spellCheck:false, autoCapitalize:'none', placeholder:'https://api.example.com/v1'}),note(t('upstreamGuide')),
        password(t,key), note(t('warning')),
        h('details',null,h('summary',null,t('manual')),note(t('manualNote')),
          h('textarea',{rows:2,'aria-label':t('manual'),value:manual,onChange:e=>setManual(e.target.value),maxLength:13000,spellCheck:false})),
        note(t('onboard')), row(btn(manual.trim()?'saveManual':'saveSync',submit,'primary'),btn('cancel',done)))
    }
    function Channel({ t, c, run, btn }) {
      const [mode, setMode] = useState(''), [query, setQuery] = useState('')
      const [picked, setPicked] = useState(c.selected)
      const passwordRef = useRef(null)
      const close = () => { setMode(''); setQuery('') }
      const change = async (action, values = {}) => { if (await run(action,{ id:c.id, ...values })) close() }
      const matched = c.models.filter(m => m.id.toLowerCase().includes(query.trim().toLowerCase()))
      const count = `${c.selected.length} / ${c.models.length}`
      const stamp = c.synced ? new Date(c.synced).toLocaleString() : null
      return block(apart(h('h3',{className:'grow'},c.name), h('span',{className:'badge '+(c.enabled?'run':'')}, c.enabled?count:t('disabled'))),
        mono(c.baseURL), stamp && note(`${t('updated')} · ${stamp}`),
        !mode && row(btn('edit',()=>{setPicked(c.selected);setMode('edit')},'primary'),btn('sync',()=>change('sync')),
          !c.enabled && btn('enable',()=>change('toggle',{enabled:true}))),
        !mode && note(t('syncNote')),
        !mode && h('details',null,h('summary',null,t('more')),row(c.enabled && btn('pause',()=>change('toggle',{enabled:false})),btn('rotate',()=>setMode('rotate')),btn('remove',()=>setMode('remove'),'danger'))),
        mode==='remove' && stack(note(t('removeNote')), row(btn('remove',()=>change('remove',{confirm:true}),'danger'),btn('cancel',close))),
        mode==='rotate' && stack(password(t,passwordRef),note(t('rotateNote')),row(btn('save',()=>change('rotate',{apiKey:passwordRef.current.value}),'primary'),btn('cancel',close))),
        mode==='edit' && stack(field(t('filter'), {type:'search', value:query, onChange:e=>setQuery(e.target.value)}),
          apart(row(btn('all',()=>setPicked([...new Set([...picked,...matched.map(m=>m.id)])])),btn('none',()=>setPicked(picked.filter(id=>!matched.some(m=>m.id===id))))),h('small',null,picked.length+' / '+c.models.length)),
          h('div',{className:'list'},matched.length ? matched.map(m=>h('label',{key:m.id,className:'item'},
            h('input',{type:'checkbox', checked:picked.includes(m.id),onChange:e=>setPicked(e.target.checked?[...picked,m.id]:picked.filter(id=>id!==m.id))}),
            h('div',null,mono(m.id), h('small',null,[t(m.input.includes('image')?'vision':'text'),m.contextWindow.toLocaleString(),...Object.keys(m.reasoningEfforts||{})].join(' · '))))) : note(t('noMatch'))),
          note(t('selectNote')),row(btn('save',()=>change('select',{selected:picked}),'primary'),btn('cancel',close))))
    }
    function Local({ t, state:s, run, btn, feedback }) {
      const [token,setToken]=useState(''), [revoke,setRevoke]=useState(false)
      useEffect(()=>{if(!token)return;const timer=setTimeout(()=>setToken(''),60000);return()=>clearTimeout(timer)},[token])
      const hex = bytes => Array.from(bytes, b=>b.toString(16).padStart(2,'0')).join('')
      async function generate() {
        try {
          const value = 'wbm-'+hex(crypto.getRandomValues(new Uint8Array(32)))
          const hash = hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))))
          if(await run('client',{hash})) setToken(value)
        } catch { feedback('noCrypto',true) }
      }
      async function copy() { try {await navigator.clipboard.writeText(token);feedback('copied')}catch{feedback('copyFail',true)} }
      return h('details',{className:'box',onToggle:e=>{if(!e.currentTarget.open){setToken('');setRevoke(false)}}},h('summary',null,t('local')),
         stack(note(t('localNote')),
          !s.client ? row(btn('generate',generate)) : token ? stack(note(t('once')),mono(token),row(btn('copy',copy),btn('hide',()=>setToken(''))))
            : revoke ? stack(note(t('revokeNote')),row(btn('ok',async()=>{if(await run('client',{hash:''})) setRevoke(false)},'danger'),btn('cancel',()=>setRevoke(false))))
              : stack(note(t('issued')),row(btn('revoke',()=>setRevoke(true),'danger')))))
    }
    function Dashboard({ ctx, t }) {
      React.useSyncExternalStore(fn=>ctx.locale.subscribe(fn),()=>ctx.locale.getSnapshot())
       const [s,setState]=useState(null), [busy,setBusy]=useState(false), [msg,setMsg]=useState(null), [login,setLogin]=useState(null)
      const [adding,setAdding]=useState(false), [stopping,setStopping]=useState(false)
      const port=useRef(null), inFlight=useRef(null)
      const feedback=(key,err=false,detail='')=>setMsg({key,err,detail})
      const btn=(key,act,cls='')=>h('button',{type:'button',className:cls,onClick:act,disabled:busy},t(key))
      const errorKey = code => Object.hasOwn(labels,code) ? code : 'invalid'
      async function run(action, args={}) {
        if(inFlight.current) return false
        const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),23000)
        inFlight.current=ctrl;setBusy(true);setMsg(null)
        try {
          const res=await fetch('/workbuddy-hub-mobile/manage',{method:'POST', credentials:'same-origin', redirect:'error', cache:'no-store',
            signal:ctrl.signal, headers:{'content-type':'application/json','x-wb-panel':'2'},body:JSON.stringify({action,revision:s?.revision,...args})})
          if(!res.headers.get('content-type')?.includes('application/json')){
            if(inFlight.current===ctrl) feedback([401,403].includes(res.status)?'denied':'offline',true)
            return false
          }
          const data=await res.json()
          if(inFlight.current!==ctrl)return false
           if(data.state) {
             if(!data.state.running || data.state.started !== s?.started) setLogin(null)
             setState(data.state)
           }
           if(!data.ok){feedback(errorKey(data.code),true);return false}
           if(action==='web-login-code') { setLogin(data.login); return true }
          const c = action==='add' ? data.state.channels.at(-1) : data.state.channels.find(row=>row.id===args.id)
          if (action==='add' && args.manual?.trim()) feedback('manualSaved')
          else if (action==='sync' || action==='add') feedback('found',false,` · ${c.models.length} / ${t('models')} · ${c.selected.length}`)
          else if (action==='select') feedback('pickSaved',false,` · ${c.selected.length}`)
          else if(action!=='status')feedback(({start:'on',stop:'off',port:'portSaved',remove:'deleted',rotate:'keySaved'})[action]||'updated')
          return true
        }catch { if(inFlight.current===ctrl) feedback('offline',true); return false }
        finally { clearTimeout(timer);if(inFlight.current===ctrl){inFlight.current=null;setBusy(false)} }
      }
       useEffect(()=>{void run('status');return ()=>{inFlight.current?.abort();inFlight.current=null}},[])
       useEffect(()=>{if(!msg || msg.err)return;const timer=setTimeout(()=>setMsg(null),3200);return()=>clearTimeout(timer)},[msg])
       useEffect(()=>{if(!login)return;const timer=setTimeout(()=>setLogin(null),Math.max(0,login.expiresAt-Date.now()));return()=>clearTimeout(timer)},[login])
      const face={ctx,t,run,btn,feedback}
      return h('div',{className:'wbm stack','aria-busy':busy},h('style',null,css),
        apart(h('h2',null,t('title')),btn(s?'refresh':'retry',()=>run('status'))),
        busy ? h('div',{className:'msg',role:'status'},t('wait'),h('progress',{'aria-label':t('wait')}))
          : msg && h('div',{className:'msg '+(msg.err?'danger':''),role:msg.err?'alert':'status'},t(msg.key),msg.detail),
        s && block(apart(h('span',{className:'badge '+(s.running?'run':'')},t(s.running?'on':'off')),
          s.running? !stopping && btn('stop',()=>setStopping(true)):btn('start',()=>run('start'),'primary')),
           s.running && (()=>{const base=`http://127.0.0.1:${s.port}`,web=`${base}/`,api=`${base}/v1`;const copyURL=value=>async()=>{try{await navigator.clipboard.writeText(value);feedback('copied')}catch{feedback('copyFail',true)}};return stack(
             row(h('strong',null,t('console')),h('a',{href:web,target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'},t('openConsole'))),
             row(mono(web)),
             row(btn('createLogin',()=>{setLogin(null);return run('web-login-code')},'primary')),
             login && stack(note(t('loginExpires')),mono(login.code),note(new Date(login.expiresAt).toLocaleTimeString()),row(btn('copy',copyURL(login.code)))),
             row(h('strong',null,t('apiRoot')),mono(api),btn('copy',copyURL(api)))
           )})(),
           !s.running && note(t('consoleStopped')),
          s.error && h('div',{className:'danger'},t(errorKey(s.error))),
          s.running && stopping && stack(note(t('stopNote')),row(btn('ok',async()=>{if(await run('stop'))setStopping(false)},'danger'),btn('cancel',()=>setStopping(false)))),
          note(t(!s.running?'stopped':!s.channels.length?'welcome':s.ready?'ready':'idle')),
          apart(h('small',null,`${t('models')} · ${s.modelCount}`),h('small',null,`${t('active')} · ${s.stats.active}`))),
        s && apart(h('h3',null,`${t('channels')} · ${s.channels.length}/8`),!adding && s.channels.length<8 && btn('add',()=>setAdding(true),'primary')),
        s && adding && h(Add,{...face,done:()=>setAdding(false)}),
        s && s.channels.map(c=>h(Channel,{...face,key:c.id+':'+c.synced+':'+c.selected.join(','),c})),
        s && h('div',{className:'metrics'},['requests','failed','input','output'].map(k=>h('div',{key:k,className:'metric'},h('small',null,t(k)),h('strong',null,s.stats[k].toLocaleString())))),
        s && h('details',{className:'box'},h('summary',null,t('recent')),note(t('history')),
          s.recent.length?s.recent.map((r,i)=>h('div',{className:'item',key:i},h('div',{className:'grow'},mono(r.model),
            h('small',null,`${new Date(r.at).toLocaleTimeString()} · ${r.ms} ms · ${r.input} ↑ ${r.output} ↓`)),h('b',{className:r.status===200?'run':'danger'},r.status))):note(t('noCalls'))),
        s && h(Local,{...face,state:s}),
        s && h('details',{className:'box',open:!s.running && !!s.error},h('summary',null,t('portLabel')),note(t('portNote')),
          !s.running && row(h('div',{className:'grow'},field(t('portLabel'),{key:s.port,ref:port,type:'number',defaultValue:s.port,min:1024,max:65535})),btn('save',()=>run('port',{port:Number(port.current.value)})))) )
    }
    return { inject:['slots','locale'], apply(ctx) {
      ctx.effect(()=>ctx.locale.register(ns,{en:dict(1),zh:dict(0)}))
      const t=ctx.locale.bind(ns)
      const mount=(slot,render)=>{
        const register=()=>ctx.slots.register(slot,render)
        if(typeof ctx.slots.inject==='function') ctx.slots.inject(slot.name,register)
        else ctx.effect(register)
      }
      mount({name:'settings.section',id:'dsh-model-hub',order:15,label:()=>t('nav')},()=>h(Dashboard,{ctx,t}))
      mount({name:'settings.models.footer',id:'dsh-model-hub-help',order:15},()=>h('p',{style:{fontSize:13,color:'var(--dsw-alias-label-secondary)'}},t('tip')))
    } }
  },
})

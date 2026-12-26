import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const source=['composer','next-actions','prompt-optimize','metrics'].map(name=>readFileSync(new URL('../theme/'+name+'.js',import.meta.url),'utf8')).join('\n')
test('输入增强：模型建议、折叠、预览、还原、切换与卸载',{skip:!existsSync(chrome)},t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-composer-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'test.html')
  writeFileSync(file,`<!doctype html><meta charset="utf-8"><main style="width:328px">
  <div data-turn-transcript="live">前一轮</div><div data-user-message-bubble>请检查页面 <code>secret</code> token=private</div><div data-turn-transcript="collapsed">
  <div data-response-update-thread="a" data-response-update-turn="1" data-final-response="true"><div data-markdown-text-style="assistant-message">单测通过，浏览器未验收，发布暂缓</div></div>
  </div><div hidden><span data-user-message-bubble>隐藏会话</span><div data-turn-transcript="live"><button data-testid="stop-button">停止</button></div></div>
  <div data-composer-surface-variant><div class="ProseMirror" contenteditable="true"><p><br class="ProseMirror-trailingBreak"></p></div>
  <div style="display:flex;align-items:center;justify-content:flex-end"><div style="display:contents"><button data-composer-navigation-target="reasoning">模型</button></div><div class="FooterActions-test">发送</div></div></div></main>
  <article></article><output></output><script>${source}
  try{
    const check=(v,m)=>{if(!v)throw Error(m)}
    const page=document.querySelector('article'),editor=document.querySelector('.ProseMirror'),row=document.querySelector('[data-final-response]')
    const panel={writing:page,showWriting(){}}
    const controller=new AbortController(),ui=mountWriting(panel,controller.signal)
    const host=document.getElementById('luma-writing'),get=id=>host.shadowRoot.getElementById(id)
    const icon=document.getElementById('luma-optimize'),opt=icon.shadowRoot.getElementById('run')
    const run=()=>opt.onclick({isTrusted:true})
    const draft=text=>{editor.innerHTML='<p></p>';editor.firstChild.textContent=text;editor.dispatchEvent(new Event('input',{bubbles:true}))}
    check(opt.getAttribute('aria-disabled')==='true','空输入');check(host.scrollWidth<=330,'窄屏溢出')
    check(!get('ideas').textContent&&host.nextElementSibling===editor.parentNode,'无本地建议，位置在输入框外')
    const main=row.closest('main')
    for(const width of [780,328,260]){
      main.style.width=width+'px'
      const model=main.querySelector('[data-composer-navigation-target]')
      const rect=opt.getBoundingClientRect(),anchor=model.getBoundingClientRect()
      check(rect.width===28&&rect.left>=anchor.right&&Math.abs(rect.y+14-anchor.y-anchor.height/2)<1,'底栏同排且不遮挡模型 '+width)
      check(!get('fold')&&!get('commands')&&!page.querySelector('#shortcuts')&&!opt.textContent,'移除快捷指令，优化仅图标')
    }
    page.querySelector('#optimize').click();check(icon.isConnected&&page.isDirty(),'未保存时保留入口');page.cancelChanges();check(page.querySelector('#optimize').checked&&!page.isDirty(),'取消恢复入口设置');page.querySelector('#optimize').click();page.saveChanges();check(!icon.isConnected,'关闭优化入口')
    page.querySelector('#optimize').click();page.saveChanges();check(icon.isConnected,'恢复优化入口')
    main.style.width='328px'

    window.confirm=()=>true
    const calls=[];page.connectAssistant(msg=>calls.push(msg))
    const provider={ready:true,url:'https://example.test/v1',ids:['main','other'],model:'main',version:'v1'}
    page.setProvider(provider)
    const ai=page.querySelector('#aiSuggest'),choice=page.querySelector('#suggest-model')
    choice.value='other';choice.dispatchEvent(new Event('change'));ai.click()
    check(!calls.length,'历史消息不计费')
    const turn=row.parentElement,finish=()=>{turn.dataset.turnTranscript='collapsed';row.dataset.finalResponse='true';ui.refresh()}
    const start=()=>{turn.dataset.turnTranscript='live';row.dataset.finalResponse='false';ui.refresh()}
    start();finish();check(!calls.length,'未保存不发送建议请求');page.saveChanges()
    start();check(!calls.length,'生成中不预测');finish();ui.refresh()
    const req=calls[0],ideas=get('ideas'),more=get('more-ideas')
    check(calls.length===1&&req.kind==='suggest'&&req.model==='other'&&req.text.includes('请检查页面')&&!/secret|private|隐藏会话/.test(req.text),'仅发可见文本一次')
    const suggestions=['请在测试环境完成实际验收并说明结果。','请列出需要确认的界面细节。','请检查窗口缩放时是否存在截断。','请整理当前修改范围和测试记录。']
    page.receive(req.id,{suggestions});ui.refresh()
    check(ideas.children.length===4&&ideas.firstChild.textContent.includes('★ 推荐')&&!ideas.lastChild.offsetWidth,'默认仅显示推荐')
    more.click();check(ideas.lastChild.offsetWidth&&ideas.scrollWidth<=328,'四条展开窄屏换行')
    const suggestion=ideas.firstChild;suggestion.click();check(editor.textContent===suggestions[0]&&!ideas.parentElement.offsetHeight,'仅填入并隐藏')
    draft('草稿');suggestion.click();check(editor.textContent==='草稿','保留草稿')
    draft('');check(ideas.lastChild.offsetWidth&&calls.length===1,'清空恢复缓存')
    more.click();check(!ideas.lastChild.offsetWidth,'收起');more.click()
    row.dataset.responseUpdateTurn='2';start();finish();const lateJob=calls.at(-1)
    row.dataset.responseUpdateThread='other';ui.refresh();page.receive(lateJob.id,{suggestions})
    check(!ideas.childElementCount&&calls.at(-1).kind==='cancel','切换会话取消并丢弃迟到结果')
    row.dataset.responseUpdateThread='a';row.dataset.responseUpdateTurn='1';ui.refresh()
    check(ideas.lastChild.offsetWidth,'返回会话恢复显示')
    row.dataset.responseUpdateTurn='3';start();finish()
    const failed=calls.at(-1),before=calls.length
    page.receive(failed.id,{error:'请求失败'});ui.refresh();start();finish()
    check(calls.length===before&&!ideas.childElementCount&&page.querySelector('#suggest-status').textContent==='请求失败','失败不重试且无占位')
    row.dataset.responseUpdateTurn='4';start();finish();const stopped=calls.at(-1)
    ai.click();page.saveChanges();page.receive(stopped.id,{suggestions})
    check(calls.at(-1).kind==='cancel'&&!ideas.childElementCount,'关闭开关取消请求')
    const disabledCount=calls.length;row.dataset.responseUpdateTurn='5';start();finish()
    check(calls.length===disabledCount,'关闭后不再请求')
    ai.click();page.saveChanges();row.dataset.responseUpdateTurn='1';ui.refresh()
    page.setProvider({...provider,mainMode:'chatgpt'});check(!ai.checked&&choice.value==='other','官方模式未授权时暂停自动外发')
    window.confirm=()=>false;ai.click();check(!ai.checked,'拒绝授权不启用')
    window.confirm=()=>true;ai.click();page.saveChanges();check(ai.checked,'确认启用')
    page.setProvider({...provider,mainMode:'chatgpt'});check(ai.checked,'记忆本服务授权')
    page.setProvider({...provider,mainMode:'chatgpt',url:'https://different.invalid'});check(!ai.checked,'变更服务不继承授权')
    page.setProvider(provider)
    draft('草稿');calls.length=0
    const original=composerSnapshot(editor).text
    const picker=page.querySelector('#model')
    check(picker.value==='main'&&picker.length===2&&!page.querySelector('input[type=password]'),'复用第三方模型')
    picker.value='other';picker.dispatchEvent(new Event('change'))
    page.querySelector('#test').onclick({isTrusted:true});check(calls.at(-1).model==='other'&&page.isDirty(),'测试使用草稿模型且不提交');page.receive(calls.at(-1).id,{tested:true})
    run();check(calls.at(-1).model==='main','优化仍使用已保存模型');run();calls.length=0
    const originalSet=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('unavailable')}
    check(!page.saveChanges()&&page.isDirty()&&picker.value==='other','保存失败保留草稿');Storage.prototype.setItem=originalSet
    page.saveChanges();check(!page.isDirty(),'保存后清除修改标记')
    page.setProvider(provider)
    check(picker.value==='other'&&provider.model==='main'&&!calls.length,'独立选择并记忆模型')
    page.setProvider({...provider,ids:['main']});check(!picker.value,'下架不自动替换')
    page.setProvider({...provider,ready:false});check(picker.disabled,'解除绑定')
    page.setProvider(provider)
    window.confirm=()=>{throw Error('手动优化不应弹出发送确认')}
    run();check(opt.getAttribute('aria-label')==='取消优化','取消图标');const job=calls.at(-1);check(job.text===original&&job.model==='other'&&job.version==='v1'&&!job.key&&!job.url,'传递草稿和已选模型')
    page.receive(job.id,{text:'优化稿'});check(get('actions').childElementCount===3,'模型结果预览')
    get('actions').lastChild.click();check(editor.textContent==='优化稿'&&opt.getAttribute('aria-label')==='还原原文','应用优化稿与还原图标')
    run();check(composerSnapshot(editor)?.text===original,'恢复原文')
    const multiline='请检查页面。\\n\\n1. 核对布局\\n2. 核对间距'
    run();page.receive(calls.at(-1).id,{text:multiline});get('actions').lastChild.click()
    check(composerSnapshot(editor)?.text===multiline&&!get('actions').childElementCount,'应用多段优化稿时空行不能重复计数')
    run();check(composerSnapshot(editor)?.text===original,'多段优化稿还原')
    run();page.receive(calls.at(-1).id,{text:multiline})
    const command=document.execCommand;document.execCommand=()=>false
    get('actions').lastChild.click();document.execCommand=command
    check(get('actions').childElementCount===2&&get('compare').textContent.includes(multiline)&&editor.textContent===original,'写入失败可复制优化稿')
    get('actions').firstChild.click()
    draft('文本');run();const late=calls.at(-1);draft('新内容');page.receive(late.id,{text:'过期'})
    check(calls.at(-1).kind==='cancel'&&!get('actions').childElementCount&&editor.textContent==='新内容','迟到响应')
    run();row.dataset.responseUpdateThread='b';ui.refresh();check(calls.at(-1).kind==='cancel','会话切换')
    const sel=id=>page.querySelector('#'+id)
    check(sel('optimizer').value==='enhance'&&sel('context-turns').value==='0'&&job.template.includes('BAD OUTPUT EXAMPLE')&&!job.template.includes('history and draft'),'默认只发送增强模板和草稿')
    row.dataset.responseUpdateThread='a'
    turn.dataset.contentSearchTurnKey='1';turn.prepend(main.querySelector('[data-user-message-bubble]'))
    for(let i=2;i<=5;i++){
      const previous=turn.cloneNode(true);previous.dataset.contentSearchTurnKey=i
      previous.querySelector('[data-response-update-turn]').dataset.responseUpdateTurn=i
      previous.querySelector('[data-user-message-bubble]').textContent='问题'+i
      turn.before(previous)
    }
    draft('继续检查 user_id');ui.refresh()
    for(const n of [1,2,3,4]){
      sel('context-turns').value=String(n);sel('context-turns').onchange();page.saveChanges();run()
      const req=calls.at(-1),data=JSON.parse(req.text)
      check(req.template.includes('history and draft')&&data.history.length===n*2&&data.draft===editor.textContent&&!/secret|private|隐藏会话/.test(req.text),'上下文数量和脱敏'+n)
      page.receive(req.id,{text:'继续检查'})
      check(get('actions').childElementCount===2&&editor.textContent.includes('user_id'),'标识符变化仅可复制');get('actions').firstChild.click()
    }
    turn.querySelector('[data-user-message-bubble]').textContent='长'.repeat(6001)
    run();check(calls.at(-1).text===editor.textContent,'过长不发送上文');run()
    sel('optimizer').value='legacy';sel('optimizer').onchange();page.saveChanges();run()
    check(!sel('legacy-templates').hidden&&calls.at(-1).template.startsWith(writingRules)&&calls.at(-1).text===editor.textContent,'原模板可切回且无上文');run()
    sel('template').value='独立模板';sel('template').dispatchEvent(new Event('input'))
    check(sel('template-status').textContent.includes('未保存'),'模板修改标记')
    window.confirm=()=>false
    sel('modes').selectedIndex=1;sel('modes').dispatchEvent(new Event('change'))
    check(sel('modes').selectedIndex===0&&sel('template').value==='独立模板','取消切换保留修改')
    window.confirm=()=>true
    sel('quick').click();sel('edit-mode').click();check(JSON.parse(localStorage.getItem('local.luma.writing.v1')).quick===false&&page.isDirty(),'保存模板不会提交其他草稿');page.cancelChanges();check(sel('template').value==='独立模板'&&!sel('quick').checked,'取消配置保留独立模板')
    sel('new-mode').click();check(!sel('mode-name').hidden,'另存时输入名称')
    sel('mode-name').value='临时模式';sel('new-mode').click()
    check(sel('modes').length===9&&sel('template').value==='独立模板','自定义模式')
    sel('remove-mode').click();check(sel('modes').length===8,'删除模式')
    const count=calls.length
    editor.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));run();check(calls.length===count,'组词期间不发送')
    editor.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));editor.innerHTML='<p><span contenteditable="false">文件</span></p>';run();check(calls.length===count,'引用保护')
    draft('正常内容');const chip=document.createElement('div');chip.dataset.attachmentId='test';editor.parentNode.append(chip);run();check(calls.length===count,'附件保护');chip.remove()
    page.querySelector('#quick').click();page.saveChanges();run();page.receive(calls.at(-1).id,{text:'润色完成'});check(editor.textContent==='润色完成','快捷替换')
    const sentence='下拉框的向下箭头位置看起来很奇怪'
    editor.innerHTML='<p><span>'+sentence+'</span></p>';editor.dispatchEvent(new Event('input',{bubbles:true}));run()
    check(calls.at(-1).text===sentence,'带行内包装的中文草稿可优化')
    page.receive(calls.at(-1).id,{text:'请检查下拉框的箭头位置。'});check(editor.textContent==='请检查下拉框的箭头位置。','纯文本包装可替换')
    run();check(editor.textContent===sentence,'还原带包装的原始文字')
    editor.innerHTML='<p><strong>'+sentence+'</strong></p>';editor.dispatchEvent(new Event('input',{bubbles:true}));run()
    check(calls.at(-1).text===sentence,'格式化文字可读取')
    page.receive(calls.at(-1).id,{text:'请检查箭头。'})
    check(get('actions').childElementCount===2&&editor.querySelector('strong').textContent===sentence,'快捷模式保留格式化原稿');get('actions').firstChild.click()
    draft('只分析原因，暂不修改');run();page.receive(calls.at(-1).id,{text:'修改'});check(get('actions').childElementCount===3,'限制变化强制预览')
    controller.abort();check(!host.isConnected&&!icon.isConnected,'卸载')
    const again=new AbortController();mountWriting(panel,again.signal);check(document.querySelectorAll('#luma-writing').length===1&&document.querySelectorAll('#luma-optimize').length===1,'重挂载');page.connectAssistant(msg=>calls.push(msg));page.setProvider(provider);row.dataset.responseUpdateThread='a';draft('');check(document.getElementById('luma-writing').shadowRoot.getElementById('ideas').lastChild?.offsetWidth,'热重载记住展开偏好');again.abort()
    const hasCount=n=>['luma-writing','luma-optimize'].every(id=>document.querySelectorAll('#'+id).length===n)
    ui.refresh();check(hasCount(0),'卸载后延迟刷新不得重新插入图标')
    const box=editor.closest('[data-composer-surface-variant]')
    for(let i=0;i<2;i++){box.append(icon.cloneNode());box.before(host.cloneNode())}
    const one=new AbortController(),two=new AbortController(),three=new AbortController()
    const a=mountWriting(panel,one.signal);check(hasCount(1),'接管旧版残留入口')
    const b=mountWriting(panel,two.signal),c=mountWriting(panel,three.signal)
    a.refresh();b.refresh();one.abort();two.abort();c.refresh()
    check(hasCount(1)&&page.setProvider&&page.querySelectorAll('#assistant-actions').length===1,'连续挂载三次只有最新实例')
    const replacement=box.cloneNode(true);box.replaceWith(replacement);c.refresh()
    check(hasCount(1)&&replacement.querySelector('#luma-optimize')?.shadowRoot?.getElementById('run'),'切换输入框清理复制的旧入口')
    replacement.replaceWith(box);c.refresh();check(hasCount(1),'返回原会话仍为单个入口')
    page.connectAssistant(msg=>calls.push(msg));page.setProvider(provider);draft('请检查图标')
    const requestsBefore=calls.length;document.getElementById('luma-optimize').shadowRoot.getElementById('run').onclick({isTrusted:true})
    check(calls.length===requestsBefore+1&&calls.at(-1).kind==='optimize','单次点击仅优化一次')
    three.abort();c.refresh();check(hasCount(0),'最后卸载无残留')
    document.querySelector('output').textContent='pass'
  }catch(e){document.querySelector('output').textContent=e.message}
  </script>`)
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,maxBuffer:8000000,stdio:['ignore','pipe','pipe']})
  assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
})

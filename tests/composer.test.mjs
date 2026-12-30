import {languageScript} from '../locales/catalog.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const source=languageScript()+'\n'+['panel-help','composer','predictions','role-memory','prompt-optimize','metrics'].map(name=>readFileSync(new URL('../theme/'+name+'.js',import.meta.url),'utf8')).join('\n')
test('输入增强：官方预测兼容、预览、还原、切换与卸载',{skip:!existsSync(chrome)},t=>{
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
    localStorage.setItem('local.luma.writing.v1',JSON.stringify({contextTurns:0,aiSuggest:true,suggestionModel:{model:'other',url:'https://example.test/v1'}}))
    const controller=new AbortController(),ui=mountWriting(panel,controller.signal)
    const host=document.getElementById('luma-writing'),get=id=>host.shadowRoot.getElementById(id)
    const icon=document.getElementById('luma-optimize'),opt=icon.shadowRoot.getElementById('run')
    check(!host.shadowRoot.styleSheets.length&&!icon.shadowRoot.styleSheets.length&&opt.offsetWidth===28,'空闲输入区保留图标且不挂载弹窗样式')
    const clickOptimize=()=>opt.onclick({isTrusted:true})
    const run=()=>{
      clickOptimize()
      if(calls.at(-1)?.kind==='project'){
        page.receive(calls.pop().id,{project:''})
        get('actions').children[1].click()
      }
    }
    const draft=text=>{editor.innerHTML='<p></p>';editor.firstChild.textContent=text;editor.dispatchEvent(new Event('input',{bubbles:true}))}
    check(opt.getAttribute('aria-disabled')==='true','空输入');check(host.scrollWidth<=330,'窄屏溢出')
    check(!get('ideas')&&host.nextElementSibling===editor.parentNode,'无本地建议，位置在输入框外')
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
    check(!page.querySelector('#aiSuggest,#suggest-model')&&page.querySelector('#native-predictions').textContent==='显示预测消息'&&page.querySelector('#prediction-description').textContent==='根据对话内容预测你的下一条消息。按 Tab 键即可接受。'&&page.querySelector('#official-note').textContent.includes('「显示预测消息」'),'保留官方预测指引')
    const turn=row.parentElement
    for(const mainMode of ['proxy','chatgpt']){
      page.setProvider({...provider,mainMode})
      turn.dataset.turnTranscript='live';row.dataset.finalResponse='false';ui.refresh()
      turn.dataset.turnTranscript='collapsed';row.dataset.finalResponse='true';ui.refresh()
      check(!calls.length&&!get('ideas'),'回复结束不发起第三方建议请求')
      const tab=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})
      check(editor.dispatchEvent(tab)&&!tab.defaultPrevented,'保留官方 Tab 行为')
    }
    page.setProvider(provider)
    draft('草稿');calls.length=0
    clickOptimize();check(calls.at(-1).kind==='project'&&!calls.at(-1).text,'本地读取不带草稿')
    page.receive(calls.pop().id,{project:'示例项目',projectKey:'key-a'})
    check(!calls.length&&get('review-project').value==='示例项目','发送前可审阅')
    get('actions').firstChild.click();check(!calls.length,'取消不外发')
    clickOptimize();page.receive(calls.pop().id,{project:'示例项目',projectKey:'key-a'})
    get('review-project').value='修改后背景';get('actions').lastChild.click()
    check(calls.at(-1).kind==='project','确认时复核当前项目');page.receive(calls.pop().id,{project:'示例项目',projectKey:'key-b'})
    check(!calls.length&&get('opt-status').textContent.includes('重新核对')&&get('review-project').value==='示例项目','同名项目重新审阅')
    get('actions').lastChild.click();page.receive(calls.pop().id,{project:'另一个项目',projectKey:'key-b'})
    check(!calls.length&&get('review-project').value==='另一个项目','项目变化后重新审阅')
    get('review-project').value='修改后背景';get('actions').lastChild.click()
    page.receive(calls.pop().id,{project:'另一个项目',projectKey:'key-b'})
    check(!JSON.stringify(calls.at(-1)).includes('key-b'),'本地标识不外发')
    check(JSON.parse(calls.at(-1).text).project==='修改后背景'&&!calls.at(-1).text.includes('示例项目'),'只发送审阅后的内容')
    clickOptimize();calls.length=0
    row.hidden=true
    const props={selectedProject:{type:'local',projectId:'live'},executionTargetHostId:'local'}
    editor.parentElement.__reactFiberTest={memoizedProps:props}
    clickOptimize();check(calls.at(-1).selectedId==='live'&&!calls.at(-1).thread,'新会话从输入框读取实时项目')
    page.receive(calls.pop().id,{project:'',choices:[{key:'local-key',label:'/private/example'}]})
    check(get('review-draft').value==='草稿'&&get('actions').children.length===2,'自动填入草稿')
    get('review-draft').value='修订稿';get('review-draft').oninput()
    const select=get('references').querySelector('select');select.selectedIndex=1;select.onchange()
    check(calls.at(-1).choice==='local-key'&&!calls.at(-1).text,'本地选目录')
    page.receive(calls.pop().id,{project:'示例项目',projectKey:'key'})
    check(get('review-draft').value==='修订稿','选择目录后保留草稿')
    get('actions').lastChild.click();check(calls.at(-1).choice==='local-key','复核目录')
    page.receive(calls.pop().id,{project:'示例项目',projectKey:'key'})
    check(JSON.parse(calls.at(-1).text).currentDraft==='修订稿'&&!/local-key|private|草稿/.test(calls.at(-1).text)&&editor.textContent==='草稿','只发送本次审阅稿')
    clickOptimize();calls.length=0;props.selectedProject=null
    clickOptimize();check(calls.at(-1).selectedId===null,'明确无项目')
    page.receive(calls.pop().id,{project:''});get('actions').lastChild.click()
    check(JSON.parse(calls.at(-1).text).currentDraft==='草稿','无背景也能优化');clickOptimize();calls.length=0
    props.executionTargetHostId='ssh';clickOptimize();check(calls.at(-1).unsupported,'远程不读取本地')
    clickOptimize();calls.length=0;delete editor.parentElement.__reactFiberTest;row.hidden=false
    const original=composerSnapshot(editor).text
    const picker=page.querySelector('#model')
    check(picker.value===''&&picker.options[0].text==='跟随会话'&&picker.length===3&&!page.querySelector('input[type=password]'),'复用第三方模型')
    const liveModel={modelSlug:'other'}
    editor.parentElement.__reactFiberTest={memoizedProps:liveModel}
    check(page.currentModel()==='other','性能面板读取当前会话模型')
    liveModel.modelChangePending=true;check(!page.currentModel(),'切换期间不误报当前模型');delete liveModel.modelChangePending
    run();check(calls.at(-1).model==='other','跟随输入框模型');run();calls.length=0
    liveModel.modelSlug='unavailable';run();check(!calls.length&&get('opt-status').textContent.includes('另选'),'缺失时不回退')
    const temp=get('temp-model');check(temp.value===''&&temp.options[0].text==='跟随会话','临时模型也能跟随')
    temp.value='main';temp.onchange();get('generate').click();check(calls.at(-1).model==='main'&&!picker.value,'临时指定不更改偏好');run();calls.length=0
    delete editor.parentElement.__reactFiberTest
    picker.value='other';picker.dispatchEvent(new Event('change'))
    page.querySelector('#test').onclick({isTrusted:true});check(calls.at(-1).model==='other'&&page.isDirty(),'测试使用草稿模型且不提交');page.receive(calls.at(-1).id,{tested:true})
    run();check(calls.at(-1).model==='main','优化仍使用已保存模型');run();calls.length=0
    const originalSet=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('unavailable')}
    check(!page.saveChanges()&&page.isDirty()&&picker.value==='other','保存失败保留草稿');Storage.prototype.setItem=originalSet
    page.saveChanges();check(!page.isDirty(),'保存后清除修改标记')
    page.setProvider(provider)
    check(picker.value==='other'&&provider.model==='main'&&!calls.length,'独立选择并记忆模型')
    picker.value='';picker.onchange();page.saveChanges();page.setProvider(provider)
    check(!picker.value&&!page.isDirty(),'跟随可持久化');run();check(calls.at(-1).model==='main','恢复跟随');run();calls.length=0
    picker.value='other';picker.onchange();page.saveChanges()
    page.setProvider({...provider,ids:['main']});check(picker.value==='other'&&picker.selectedOptions[0].disabled,'下架不自动替换')
    page.setProvider({...provider,ready:false});check(picker.disabled,'解除绑定')
    page.setProvider(provider)
    window.confirm=()=>{throw Error('手动优化不应弹出发送确认')}
    run();check(opt.getAttribute('aria-label')==='取消优化','取消图标');const job=calls.at(-1);check(JSON.parse(job.text).currentDraft===original&&job.model==='other'&&job.version==='v1'&&!job.key&&!job.url,'传递草稿和已选模型')
    page.receive(job.id,{text:'优化稿'});check(get('actions').childElementCount===4&&get('optimized').value==='优化稿','模型结果预览')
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
    check(!sel('optimizer')&&!sel('quick')&&sel('roleOn').checked&&sel('context-turns').value==='0'&&job.template.includes('BAD OUTPUT EXAMPLE')&&!job.template.includes('history and draft'),'默认只发送增强模板和草稿')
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
      check(req.template.includes('recentHistory')&&data.recentHistory.length===n*2&&data.currentDraft===editor.textContent&&!/secret|private|隐藏会话/.test(req.text),'上下文数量和脱敏'+n)
      page.receive(req.id,{text:'继续检查'})
      const replace=get('actions').lastChild,output=get('optimized')
      check(!replace.disabled&&get('opt-status').textContent.includes('user_id'),'标识符变化显示具体词')
      check(replace.textContent==='替换原稿'&&editor.textContent.includes('user_id'),'风险提前显示，原稿不变')
      output.value='  ';output.oninput();check(replace.disabled,'空白禁用')
      output.value='长'.repeat(32001);output.oninput();check(replace.disabled,'超长禁用')
      output.value='继续检查 user_id';output.oninput();check(!replace.disabled&&!get('opt-status').textContent,'改回标识符解除提醒')
      lumaLocale='en';output.value='继续检查';output.oninput()
      check(replace.textContent==='Replace draft'&&get('opt-status').textContent.includes('from 1 to 0'),'英文按钮和次数')
      replace.click();lumaLocale='zh-CN';check(editor.textContent==='继续检查'&&document.activeElement===editor,'单击写回并聚焦');run()
    }
    turn.querySelector('[data-user-message-bubble]').textContent='长'.repeat(6001)
    run();check(!JSON.parse(calls.at(-1).text).recentHistory,'过长不发送上文');run()
    check(!sel('modes')&&!sel('template')&&!sel('legacy-templates'),'移除旧模板')
    draft('检查页面');run();let first=calls.at(-1)
    page.receive(first.id,{text:JSON.stringify({optimizedPrompt:'请检查页面。',proposal:{roleAction:'set',role:'设计师'}})})
    get('optimized').value='检查首页';get('optimized').oninput()
    get('temp-model').value='main';get('temp-model').onchange()
    get('tags').firstChild.click();get('use-role').click();get('generate').click()
    check(calls.at(-1)===first&&get('opt-status').textContent.includes('旧稿'),'关掉资料后须重新核对')
    get('generate').click();const next=calls.at(-1),data=JSON.parse(next.text)
    check(next.model==='main'&&picker.value==='other'&&data.currentDraft==='检查首页'&&data.originalDraft==='检查页面'&&data.direction==='更专业'&&!data.roleMemory,'按选中稿和方向再优化，临时模型不写设置')
    page.receive(next.id,{text:'请检查首页的布局。'})
    check(get('versions').length===2&&get('optimized').value==='请检查首页的布局。','保留历史版本')
    get('versions').value='0';get('versions').onchange();check(get('optimized').value==='检查首页','切回已编辑版本')
    get('actions').lastChild.click();check(editor.textContent==='检查首页','写回选中版本');run();check(editor.textContent==='检查页面','还原最初原稿')
    const count=calls.length
    editor.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));run();check(calls.length===count,'组词期间不发送')
    editor.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));editor.innerHTML='<p><span contenteditable="false">文件</span></p>';run();check(calls.length===count,'引用保护')
    draft('正常内容');const chip=document.createElement('div');chip.dataset.attachmentId='test';editor.parentNode.append(chip);run();check(calls.length===count,'附件保护');chip.remove()
    const quick=()=>opt.onclick({isTrusted:true,altKey:true})
    quick();check(calls.length===count&&get('hint').textContent.includes('授权'),'未授权不外发')
    clickOptimize();page.receive(calls.pop().id,{project:''});get('grant').click();get('generate').click();page.receive(calls.at(-1).id,{text:'润色完成'})
    check(editor.textContent==='正常内容','授权不直接替换');get('actions').firstChild.click()
    const shortcut=()=>{quick();check(calls.at(-1).kind==='project','快捷使用全局项目设置');page.receive(calls.pop().id,{project:''});check(!host.shadowRoot.querySelector('dialog').open,'快捷不打开弹窗')}
    shortcut();page.receive(calls.at(-1).id,{text:'润色完成'});check(editor.textContent==='润色完成','快捷替换');run()
    draft('原始草稿');clickOptimize();page.receive(calls.pop().id,{project:''});get('review-draft').value='检查版本 3';get('actions').lastChild.click()
    page.receive(calls.at(-1).id,{text:'请检查版本 3。'});get('actions').lastChild.click();check(editor.textContent==='请检查版本 3。','以审阅稿为准替换');run();check(editor.textContent==='原始草稿','还原原始草稿')
    const sentence='下拉框的向下箭头位置看起来很奇怪'
    editor.innerHTML='<p><span>'+sentence+'</span></p>';editor.dispatchEvent(new Event('input',{bubbles:true}));shortcut()
    check(JSON.parse(calls.at(-1).text).currentDraft===sentence,'带行内包装的中文草稿可优化')
    page.receive(calls.at(-1).id,{text:'请检查下拉框的箭头位置。'});check(editor.textContent==='请检查下拉框的箭头位置。','纯文本包装可替换')
    run();check(editor.textContent===sentence,'还原带包装的原始文字')
    editor.innerHTML='<p><strong>'+sentence+'</strong></p>';editor.dispatchEvent(new Event('input',{bubbles:true}));shortcut()
    page.receive(calls.at(-1).id,{text:'请检查箭头。'})
    check(get('actions').lastChild.textContent==='替换为纯文本'&&editor.querySelector('strong').textContent===sentence,'快捷模式先预览格式化原稿')
    get('actions').firstChild.click()
    run();page.receive(calls.at(-1).id,{text:'请检查箭头 3。'})
    check(!get('actions').lastChild.disabled&&get('opt-format').textContent.includes('格式')&&get('opt-status').textContent.includes('数字'),'格式提醒和内容提醒并存')
    get('actions').lastChild.click()
    check(editor.textContent==='请检查箭头 3。'&&!editor.querySelector('strong,b')&&!get('actions').childElementCount,'加粗稿单击写回纯文本 '+editor.innerHTML)
    run();check(editor.textContent===sentence,'格式稿还原原始文字')
    for(const markup of ['<p><span style="color:red">文字</span></p>','<div>文字</div>','文字','<p><a href="#">文字</a></p>','<ul><li>文字</li></ul>']){
      editor.innerHTML=markup;editor.dispatchEvent(new Event('input',{bubbles:true}))
      run();const plain='检查 <b>文字</b> & 内容\\n\\n下一行';page.receive(calls.at(-1).id,{text:plain})
      get('actions').lastChild.click()
      check(composerSnapshot(editor)?.text===plain&&!editor.querySelector('b,a,li'),'纯文本写回 '+markup+' '+editor.innerHTML)
      run();check(editor.textContent==='文字','还原 '+markup)
    }
    draft('分析原因');shortcut();page.receive(calls.at(-1).id,{text:'分析原因并修复故障'})
    check(host.shadowRoot.querySelector('dialog').open&&editor.textContent==='分析原因'&&get('optimized').value==='分析原因并修复故障','新增动作转入预览')
    get('actions').firstChild.click();check(editor.textContent==='分析原因','取消预览保留原稿')
    draft('只分析原因，暂不修改');shortcut();page.receive(calls.at(-1).id,{text:'修改'});check(editor.textContent==='只分析原因，暂不修改','限制变化保留原稿')
    get('actions').lastChild.click();check(editor.textContent==='修改','快捷风险预览单击写回')
    controller.abort();check(!host.isConnected&&!icon.isConnected,'卸载')
    const again=new AbortController();mountWriting(panel,again.signal);check(document.querySelectorAll('#luma-writing').length===1&&document.querySelectorAll('#luma-optimize').length===1,'重挂载');page.connectAssistant(msg=>calls.push(msg));page.setProvider(provider);row.dataset.responseUpdateThread='a';draft('');check(!document.getElementById('luma-writing').shadowRoot.getElementById('ideas'),'重挂载不恢复旧建议');again.abort()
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
    check(calls.length===requestsBefore+1&&calls.at(-1).kind==='project','单次点击仅读取一次本地资料')
    three.abort();c.refresh();check(hasCount(0),'最后卸载无残留')
    document.querySelector('output').textContent='pass'
  }catch(e){document.querySelector('output').textContent=e.message}
  </script>`)
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,maxBuffer:8000000,stdio:['ignore','pipe','pipe']})
  assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
})

test('隔离浏览器 D01/D02/D16 模拟提交，只确认最终采用的版本，关闭来源不外发派生角色',{skip:!existsSync(chrome)},t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-role-flow-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'role.html')
  writeFileSync(file,`<!doctype html><meta charset="utf-8"><main><div data-composer-surface-variant><div class="ProseMirror" contenteditable="true"><p>设计排程</p></div><button data-composer-navigation-target="model">Model</button></div></main>
  <article></article><output></output><script>${source}
  const shell={account:'test',router:{state:{location:{pathname:'/'}}}}
  function titleShell(){return shell}
  const page=document.querySelector('article'),editor=document.querySelector('.ProseMirror')
  const owner={view:{dom:editor,state:{doc:{}}},getComputerUseAppMentions(){return []}}
  const tracker={start(){},bindConversation(){},markTurnStarted(){}}
  editor.__reactFiberFixture={memoizedProps:{composerController:owner,selectedProject:{type:'local',projectId:'fixture'}}}
  function draft(text){editor.innerHTML='<p></p>';editor.firstChild.textContent=text;owner.view.state.doc={};editor.dispatchEvent(new Event('input',{bubbles:true}))}
  </script><script>
  function simulateSubmit(message){return nativeSubmit(message)}
  function nativeSubmit(message){owner.getComputerUseAppMentions();draft('');tracker.start(message,'new_thread',null,'client-thread')}
  //# sourceURL=app://-/assets/async/647747.abcdef.js
  </script><script>
  try{
    const check=(v,m)=>{if(!v)throw Error(m)}
    const ctrl=new AbortController(),ui=mountWriting({writing:page},ctrl.signal)
    ui.roles.attach(()=>({j:tracker}));ui.roles.connected(true)
    const thread='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',calls=[],writes=[]
    const get=id=>document.getElementById('luma-writing').shadowRoot.getElementById(id)
    const click=()=>document.getElementById('luma-optimize').shadowRoot.getElementById('run').onclick({isTrusted:true})
    page.connectAssistant(form=>{
      if(form.kind==='project')page.receive(form.id,{project:'纺织项目',projectKey:'project-1'})
      else if(form.kind==='role'){
        if(form.operation==='commit')writes.push(form)
        page.receive(form.id,{revision:1,role:'排程顾问',scope:1})
      }else calls.push(form)
    })
    page.setProvider({ready:true,version:'v',ids:['test'],model:'test',url:'https://example.test'})
    function generate(text,role){get('generate').click();page.receive(calls.at(-1).id,{text:JSON.stringify({optimizedPrompt:text,proposal:{roleAction:'set',role}})})}
    click();check(!calls.length,'打开弹窗不调用模型');generate('请设计排程。','排程顾问');generate('请设计排程流程。','其他专家')
    get('versions').value='0';get('versions').onchange();get('actions').lastChild.click()
    check(!writes.length&&editor.textContent==='请设计排程。','写回第一版暂不落库')
    click();simulateSubmit('undone');tracker.bindConversation('undone',thread);tracker.markTurnStarted('undone',thread,'old')
    const item=(clientId,turnId)=>ui.roles.event({method:'item/completed',params:{threadId:thread,turnId,item:{type:'userMessage',clientId}}})
    const done=id=>ui.roles.event({method:'turn/completed',params:{threadId:thread,turn:{id,status:'completed'}}})
    item('undone','old');done('old');check(!writes.length,'还原后不确认')
    draft('设计排程');click();generate('请设计排程。','排程顾问');generate('请设计排程流程。','其他专家');get('versions').value='0';get('versions').onchange();get('actions').lastChild.click()
    simulateSubmit('final');tracker.bindConversation('final',thread);tracker.markTurnStarted('final',thread,'turn');item('final','turn')
    check(!writes.length,'用户消息完成不算整轮成功');done('turn');done('turn')
    check(writes.length===1&&writes[0].role==='排程顾问'&&writes[0].thread===thread&&writes[0].scope===1,'仅保存选中角色一次')
    shell.router.state.location.pathname='/local/'+thread;draft('那插单呢');click()
    check(get('role').value==='排程顾问','恢复正式角色')
    get('use-project').click();get('generate').click();const request=calls.at(-1)
    check(!/排程顾问|纺织项目|project-1|aaaaaaaa/.test(JSON.stringify(request)),'关闭项目后不带派生角色或标识')
    page.receive(request.id,{text:'{"optimizedPrompt":null}'});check(get('result').hidden&&get('opt-status').textContent.includes('未返回')&&editor.textContent==='那插单呢','无效结构保留原稿')
    ctrl.abort();document.querySelector('output').textContent='pass'
  }catch(error){document.querySelector('output').textContent=error.message}
  </script>`)
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,maxBuffer:8000000,stdio:['ignore','pipe','pipe']})
  assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
})

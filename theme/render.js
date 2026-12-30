/* Codex Luma, 2026-12-15. Modified from RecursiveEcho/Codex Prism for scoped reading styles and visual controls. GPL-3.0-only. */
(async (source,css,mountPanel,panelCSS)=>{
  const $=s=>document.querySelector(s)
  if((location.href!=='app://-/index.html' && location.href!=='app://-/index.html?restoreLastRoute=1') || window!==top) throw Error('外观仅适用于 Codex 主界面')
  const {image,version,...currentPrism}=source
  const defaults={...currentPrism,theme:'obsidian',followSystem:true,nightSidebar:100,enabled:true,motion:true,winter:false,camp:'gemini',habitat:'auto',typing:false,
    ambient:100,opacity:86.8,grain:28,exposure:112.5111,blur:source.blur,focalX:21,focalY:48,fit:'cover',
    sidebar:42.5,titlebar:100,composer:100,settings:47,font:'default',code:'jetbrains',ligatures:true,compact:false,
    dynamicTitles:true,wideThread:false,readLayout:true,readMeaning:true,readLead:true,readTable:true,
    statLive:true,statSpeed:true,statFirst:true,statOutput:true,statTime:false,statDetails:true,statHistory:true,
    bubble:true,smooth:false,textSize:15,width:406,wallpaper:true,custom:false,picker:'native',slider:false}
  const systemDark=matchMedia('(prefers-color-scheme: dark)')
  if(!$('#root main[data-app-shell-main-surface]')){
    const controller=new AbortController()
    const disposeKey=Symbol.for('local.reader.prism.dispose')
    window[disposeKey]=()=>{controller.abort();delete window[disposeKey]}
    const setupPanel=await mountPanel({development:lumaDevelopment,setup:true,opt:{...defaults,version},defaults,
      activeTheme:()=>systemDark.matches?'obsidian':'crystal',css:panelCSS,signal:controller.signal})
    systemDark.addEventListener('change',setupPanel.reflect,{signal:controller.signal})
    return
  }
  const opt={...defaults,...JSON.parse(localStorage.getItem('local-reader-prism-v1')||'{}'),image,version}
  // Media selected in the panel stays in the private Electron profile.
  async function savedFile(value){
    const open=indexedDB.open('local-reader-prism-media',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('wall')
    const db=await new Promise((resolve,reject)=>{
      open.onerror=()=>reject(open.error)
      open.onsuccess=()=>resolve(open.result)
    })
    const tx=db.transaction('wall',value===undefined?'readonly':'readwrite')
    const store=tx.objectStore('wall')
    const req=value===undefined?store.get(1):value===null?store.delete(1):store.put(value,1)
    db.close()
    return new Promise((resolve,reject)=>{
      tx.oncomplete=()=>resolve(req.result)
      tx.onabort=()=>reject(tx.error)
    })
  }
  $('#cp-world')?.dispatchEvent(new Event('cp-remove'))
  const root=document.documentElement
  const objects=new AbortController()
  const listen=(el,key,fn)=>el.addEventListener(key,fn,{signal:objects.signal,passive:true})
  const create=(tag,id,parent)=>{
    const node=document.createElement(tag)
    node.id=id
    parent.append(node)
    return node
  }
  const sheet=create('style','cp-styles',document.head)
  const world=create('div','cp-world',document.body)
  const friends=create('div','cp-friends',document.body)
  world.ariaHidden='true'
  friends.className='ag-cs-dual-stage'
  const rc=globalThis.__agCsRippleCore
  const aura=globalThis.__agPrismConvAura
  const activeTheme=()=>opt.followSystem?(systemDark.matches?'obsidian':'crystal'):opt.theme
  const mq=matchMedia('(prefers-reduced-motion: reduce)')
  let reduced=mq.matches||!opt.motion,video,blobURL,photo,light
  const controls=create('style','cp-options',document.head)
  const wall=create('canvas','cp-wall',world)
  const stage=globalThis.__agPrismWpWebglStage.createWebglStageRenderer(wall,{reducedMotion:reduced})
  create('div','cp-shade',world)
  const grain=create('div','cp-grain',world)
  grain.style.backgroundImage='url("'+globalThis.__agPrismWpOpticsTokens.getStaticBlueNoiseUri(document)+'")'
  const glowEl=create('canvas','cp-glow',world)
  const fieldEl=create('canvas','cp-waves',world)
  let glow,field,waves,mascots,observer,resizeObserver,raf,layoutTimer
  let surface,composer,area,sceneRatio,viewportWidth,viewportHeight,thread,busy=false,activeUntil=0,last=0,lastGlow=0,phaseAt=0
  function dispose(){
    delete window[Symbol.for('local.reader.prism.dispose')]
    objects.abort()
    observer?.disconnect()
    resizeObserver?.disconnect()
    cancelAnimationFrame(raf)
    clearTimeout(layoutTimer)
    mascots?.dispose()
    glow?.dispose()
    field?.dispose()
    stage.destroy()
    video?.pause()
    if(blobURL)URL.revokeObjectURL(blobURL)
    controls.remove()
    friends.remove()
    world.remove()
    sheet.remove()
    root.removeAttribute('data-cp-prism')
    root.removeAttribute('data-cp-still')
    document.querySelectorAll('[data-composer-surface-variant]').forEach(el=>{
      delete el.dataset.cpGlow
      el.style.removeProperty('--cp-px')
      el.style.removeProperty('--cp-py')
    })


  }
  world.dataset.readerPrism='1'
  window[Symbol.for('local.reader.prism.dispose')]=dispose
  world.addEventListener('cp-remove',dispose,{once:true})
  try {
    sheet.textContent=css
    root.dataset.cpPrism=''
    function playback(){
      if(!video)return
      if(!opt.enabled||document.hidden||!opt.wallpaper||reduced)video.pause()
      else video.play().catch(e=>{if(e.name!=='AbortError')console.error(e)})
    }
    async function media(file,save=true){
      const url=file?URL.createObjectURL(file):image
      const movie=file?.type.startsWith('video/')
      let next
      try{
        if(movie){
          next=document.createElement('video')
          next.muted=next.loop=next.playsInline=true
          await new Promise((ok,fail)=>{
            next.onloadeddata=ok
            next.onerror=()=>fail(Error('无法播放此文件'))
            next.src=url
          })
        }else if(url){
          next=new Image()
          next.src=url
          await next.decode()
        }
        if(save)await savedFile(file)
      }catch(e){
        if(file)URL.revokeObjectURL(url)
        throw e
      }
      video?.pause()
      video?.remove()
      photo?.remove()
      if(blobURL)URL.revokeObjectURL(blobURL)
      blobURL=file?url:null
      video=movie?next:null
      const native=movie||file?.type==='image/gif'||!stage.supported
      photo=native&&!movie?next:null
      wall.hidden=!next||native
      if(next&&native){
        next.id='cp-media'
        wall.after(next)
      }else if(next&&!stage.setImage(next,{immediate:true}))throw Error('壁纸渲染失败')
      wall.dataset.renderer=movie?'video':!next?'gradient':native?'css':'webgl2'
      playback()
      if(area)optics()
    }
    try {await media(opt.custom?await savedFile():null,false)}catch{opt.custom=false;await media(null,false)}
    if(objects.signal.aborted)return
    const palette={ink:[146,148,156],wave:[214,218,228],dark:true,fontFamily:'ui-monospace,Menlo,monospace',
      prismStrength:1,ambientIntensity:1,spectrum:opt.spectrum}
    const colors=[[253,141,64],[253,129,115],[253,139,205],[117,227,151]]
    function draw(now) {
      raf=0
      if(!opt.enabled || document.hidden || !area) return
      const step=Math.min(.05,(now-last)/1000)
      const moving=waves.active()
      if (moving) waves.advance(step,12)
      if (!last || moving || field.busy() || (!thread && now-last>50)) {
        if (thread?opt.conversation:opt.ripples) field.draw(now,palette,reduced)
        last=now
      }
      // The 2D fallback computes each pixel on the UI thread. Reuse a still frame until invalidated.
      const animateGlow=opt.glow&&!reduced&&glow.mode==='webgl2'
      if (opt.glow && (!lastGlow || (animateGlow&&now-lastGlow>=(busy?32:100)))) {
        const phase=!animateGlow?'idle':busy?'running':phaseAt&&now-phaseAt<1400?'complete':'idle'
        const fx=aura.computeConvAuraOptics(phase,phaseAt,now,!light,busy,{},opt.aura)
        glow.draw(now,{...fx,conv:thread,dark:!light,still:!animateGlow,spectrum:opt.spectrum,
          wpPalette:opt.spectrum===source.spectrum?colors:null,ambientIntensity:opt.ambient/100,continuous:animateGlow})
        lastGlow=now
      }
      const animateField=(thread?opt.conversation:opt.ripples)&&(moving||field.busy()||(!thread&&now<activeUntil))
      if(!reduced&&(animateField||(animateGlow&&(busy||now<activeUntil)))) raf=requestAnimationFrame(draw)
    }
    function wake(ms=2500){
      activeUntil=performance.now()+ms
      if(!raf&&!document.hidden) raf=requestAnimationFrame(draw)
    }
    function optics(){
      const r=area,mid=r.x+r.width/2,half=Math.min(384,r.width/2)
      const on=opt.wallpaper&&wall.dataset.renderer!=='gradient'
      world.dataset.source=on?'media':'plain'
      world.style.setProperty('--cp-alpha',on?opt.opacity/100:0)
      grain.style.opacity=opt.grain/100
      const native=video||photo
      if(native){
        native.style.objectFit=opt.fit
        native.style.objectPosition=opt.focalX+'% '+opt.focalY+'%'
        native.style.filter='brightness('+opt.exposure+'%) blur('+(thread?opt.blur:0)+'px)'
      }
      if(wall.hidden)return
      stage.setParams({focalX:opt.focalX/100,focalY:opt.focalY/100,subjectX:.4985,subjectY:.5237,subjectRadius:.24,
        blurStrength:thread?opt.blur/18:0,agxMix:.506,exposure:opt.exposure/100,opacity:1,
        scrimRgb:[18,14,12],accentRgb:[125,82,56],fit:opt.fit,immediate:true,isLight:light,reducedMotion:reduced,
        readingRect:thread?[(mid-half)/innerWidth,r.top/innerHeight,(mid+half)/innerWidth,r.bottom/innerHeight]:[0,0,0,0]})
      stage.renderOnce()
    }
    attachVoiceHistory(objects.signal)
    const renderMetrics=attachMetrics(opt,objects.signal)
    function style(){
      light=['crystal','alabaster'].includes(activeTheme())
      reduced=mq.matches||!opt.motion
      const font={default:'"Google Sans Flex", -apple-system, "PingFang SC",sans-serif',pingfang:'"PingFang SC",sans-serif',song:'"Songti SC",serif',mono:'Menlo,monospace'}
      const code={jetbrains:'"JetBrains Mono",Menlo,monospace',menlo:'Menlo,monospace',system:'ui-monospace,monospace'}
      world.hidden=!opt.enabled
      if(opt.enabled)root.dataset.cpPrism=activeTheme()
      else root.removeAttribute('data-cp-prism')
      root.toggleAttribute('data-cp-still',reduced)
      
      
      controls.textContent='html[data-cp-prism]{--cp-side:'+Number(activeTheme()==='obsidian'?opt.nightSidebar:opt.sidebar)/100+';--cp-titlebar:'+Number(opt.titlebar)/100+';--cp-input:'+Number(opt.composer)/100+
        ';--cp-settings:'+Number(opt.settings)/100+';--cp-font:'+font[opt.font]+';--cp-code:'+code[opt.code]+
        ';--cp-size:'+Number(opt.textSize)+'px;--cp-liga:'+(opt.ligatures?'normal':'none')+'}'+
        (opt.compact?'#root aside.app-shell-left-panel [data-sidebar-archive-thread-id]{min-height:24px!important;height:25px!important;font-size:13px}':'')+
        (opt.smooth&&!reduced?'.thread-scroll-container{scroll-behavior:smooth}':'')+
        (!opt.bubble?'#root [data-user-message-bubble]{box-shadow:none!important;backdrop-filter:none!important;background:transparent!important}':'')
      if(!opt.enabled)controls.textContent=''
      palette.dark=!light
      palette.spectrum=opt.spectrum
      palette.ambientIntensity=opt.ambient/100
      world.style.setProperty('--cp-ambient',opt.ambient/100)
      glowEl.hidden=!opt.glow
      fieldEl.hidden=!(thread?opt.conversation:opt.ripples)
      friends.style.visibility=opt.mascot==='off'?'hidden':''
    }
    function apply(k,v){
      opt[k]=v
      if(k.startsWith('read'))window[Symbol.for('local.codex.reading.v1')]?.configure?.(opt)
      if(k.startsWith("stat")||k==="enabled")renderMetrics()
      if(k==='followSystem')k='theme'
      style()
      if(['mascot','winter','camp','motion'].includes(k))mascots?.setState({mascot:opt.mascot,winter:opt.winter,camp:opt.camp,reducedMotion:reduced})
      if(k==='habitat'||k==='mascot')mascots?.setHabitatPreview(opt.habitat)
      if(k==='wallpaper'||k==='motion'||k==='enabled')playback()
      if(!area)return
      if(k==='enabled'&&v)scene(true)
      if(['focalX','focalY','fit','opacity','grain','wallpaper','motion','exposure','blur','theme'].includes(k))optics()
      if(['ambient','spectrum','glow','ripples','conversation','aura','motion','theme'].includes(k)){
        field.invalidate();glow.invalidate();last=lastGlow=0;drawOnce()
      }
    }
    function scene(force=false) {
      const r=surface.getBoundingClientRect()
      if(!r.width||!r.height) return
      const ratio=Math.min(devicePixelRatio,1.5)
      // A replacement main element can have exactly the same canvas geometry.
      if(!force&&area&&palette.conv===thread&&sceneRatio===ratio&&viewportWidth===innerWidth&&viewportHeight===innerHeight&&
        area.x===r.x&&area.y===r.y&&area.width===r.width&&area.height===r.height)return
      area=r
      sceneRatio=ratio
      viewportWidth=innerWidth
      viewportHeight=innerHeight
      world.style.setProperty('--cp-left',r.left+'px')
      world.style.setProperty('--cp-width',r.width+'px')
      fieldEl.hidden=!(thread?opt.conversation:opt.ripples)
      const h=thread?Math.round(r.height*aura.CONV_AURA_HEIGHT_RATIO):Math.round(r.height*.52)

      stage.resize(innerWidth,innerHeight,ratio)
      optics()
      for(const [canvas,height] of [[glowEl,h],[fieldEl,r.height]]) {
        Object.assign(canvas.style,{left:r.left+'px',bottom:innerHeight-r.bottom+'px',width:r.width+'px',height:height+'px'})
      }
      if (!glow) glow=rc.mountBrandHorizonGlow(glowEl,{conv:thread,width:r.width,height:h,dpr:ratio})
      // A soft gradient needs fewer samples than the overlaid glyphs.
      glow.resize(r.width,h,glow.mode==='2d' ? .5 : ratio)
      const cols=Math.ceil(r.width/rc.RIPPLE.cellWidth),rows=Math.ceil(r.height/rc.RIPPLE.cellHeight)
      fieldEl.width=Math.round(cols*rc.RIPPLE.cellWidth*ratio)
      fieldEl.height=Math.round(rows*rc.RIPPLE.cellHeight*ratio)
      waves=rc.createWaveField(cols,rows)
      if(field) field.resize(cols,rows,waves,ratio)
      else field=rc.createGlyphField(fieldEl,cols,rows,waves,{})
      fieldEl.dataset.renderer=field.mode
      glowEl.dataset.renderer=glow.mode
      palette.conv=thread
      palette.alphaScale=thread ? .65 : 1
      last=lastGlow=0
      field.invalidate()
      glow.invalidate()
      drawOnce()
    }
    function drawOnce(){
      cancelAnimationFrame(raf)
      activeUntil=performance.now()+4500
      draw(performance.now())
    }
    function place(){friends.hidden=true}
    let panel,writing,refreshTitles
    function current(){
      if(objects.signal.aborted)return
      panel?.place()
      writing?.refresh()
      refreshTitles?.()
      layoutTimer=0
      renderMetrics()
      const main=[...document.querySelectorAll('main[data-app-shell-main-surface]')].find(el=>el.clientWidth>0)
      if (!main) {friends.hidden=true;return}
      const conversation=[...main.querySelectorAll('.thread-scroll-container')].some(el=>el.clientHeight>0)
      const input=[...main.querySelectorAll('[data-composer-surface-variant],[data-thread-composer-backdrop] aside')].find(n=>n.clientWidth>200)
      const changed=surface!==main||thread!==conversation
      if(surface!==main || composer!==input){
        resizeObserver.disconnect()
        surface=main
        composer=input
        resizeObserver.observe(surface)
        if(composer) resizeObserver.observe(composer)
      }
      if(changed){
        thread=conversation
        world.toggleAttribute('data-thread',thread)
        scene()
      }
      const run=!!main.querySelector('button[aria-label^="停止生成"],button[aria-label="停止"],button[aria-label^="Stop generating"],[data-testid="stop-button"]')
      if(run!==busy){
        mascots?.notify(run?'send':'streamDone',{})
        busy=run
        phaseAt=performance.now()
        mascots?.setState({streaming:run})
        if(!busy&&!reduced) stage.triggerCompletionRipple(900)
        wake()
      }
      place()
    }
    function refresh(){
      if(!layoutTimer) layoutTimer=setTimeout(current,90)
    }
    function fit(){
      if(!surface?.isConnected||!surface.clientWidth) return refresh()
      scene()
      place()
    }
    function impulse(e){
      if(!opt.enabled||!area||reduced||!(thread?opt.conversation:opt.ripples)||e.target.closest('#cp-friends,#cp-dock,button,input,textarea,a,aside,[contenteditable=true],[role=menu],[role=dialog]'))return
      const x=e.clientX-area.x,y=e.clientY-area.y
      if(x<0||x>=area.width||y<0||y>=area.height)return
      const c=Math.floor(x/rc.RIPPLE.cellWidth),r=Math.floor(y/rc.RIPPLE.cellHeight)
      if(e.type==='pointerdown'){
        waves.disturb(c,r)
        if(!friends.hidden)mascots?.notify('ripple',{x:e.clientX-friends.getBoundingClientRect().left})
      }
      else {
        const speed=Math.hypot(e.movementX,e.movementY)
        if(speed<6)return
        waves.skimmer(c,r,Math.min(1,speed/55))
      }
      field.invalidate()
      wake()
    }
    style()
    resizeObserver=new ResizeObserver(fit)
    current()
    attachProjectCards(objects.signal)
    panel=await mountPanel({development:lumaDevelopment,opt,defaults,apply,activeTheme,media,actors:()=>mascots,css:panelCSS,signal:objects.signal})
    if(objects.signal.aborted)return
    writing=mountWriting(panel,objects.signal)
    refreshTitles=mountDynamicTitles(panel.writing.getRootNode(),opt,objects.signal,panel.close,writing.predictions,writing.roles)
    listen(systemDark,'change',()=>{
      if(!opt.followSystem)return
      apply('followSystem',true)
      panel.reflect()
    })
    listen(mq,'change',()=>apply('motion',opt.motion))
    listen(document,'input',e=>{
      if(opt.typing&&e.target.closest('main [contenteditable=true]'))mascots?.onUserType(/[!！?？]/.test(e.data?.slice(-1))?e.data.slice(-1):'')
    })
    observer=new MutationObserver(refresh)
    observer.observe($('#root'),{subtree:true,childList:true,attributes:true,attributeFilter:['data-cumberbatch','data-luma-prediction','aria-expanded','aria-activedescendant','aria-label','hidden','inert','data-final-response','data-local-conversation-final-assistant','data-turn-transcript','data-response-update-thread','data-response-update-turn']})
    let trackedComposer=null
    function clearGlow(el){
      if(!el)return
      delete el.dataset.cpGlow
      el.style.removeProperty('--cp-px')
      el.style.removeProperty('--cp-py')
    }
    function trackComposer(e){
      if(!opt.enabled||reduced){
        clearGlow(trackedComposer)
        trackedComposer=null
        return
      }
      const box=(composer?.isConnected&&composer.matches?.('[data-composer-surface-variant]')?composer:null)
        ||document.querySelector('main [data-composer-surface-variant]')
      if(trackedComposer&&trackedComposer!==box)clearGlow(trackedComposer)
      trackedComposer=box
      if(!box)return
      const r=box.getBoundingClientRect()
      if(!r.width||!r.height){clearGlow(box);return}
      const dx=Math.max(r.left-e.clientX,0,e.clientX-r.right)
      const dy=Math.max(r.top-e.clientY,0,e.clientY-r.bottom)
      if(Math.hypot(dx,dy)<=180){
        box.style.setProperty('--cp-px',(e.clientX-r.left).toFixed(1)+'px')
        box.style.setProperty('--cp-py',(e.clientY-r.top).toFixed(1)+'px')
        box.dataset.cpGlow='1'
      }else{
        delete box.dataset.cpGlow
      }
    }
    listen(window,'pointermove',trackComposer)
    listen(document,'pointerleave',()=>{clearGlow(trackedComposer);trackedComposer=null})
    listen(window,'blur',()=>{clearGlow(trackedComposer);trackedComposer=null})
    listen(window,'pointerdown',impulse)
    listen(window,'pointermove',impulse)
    listen(window,'resize',fit)
    listen(window,'focus',()=>wake(4500))
    listen(document,'visibilitychange',()=>{
      playback()
      if(document.hidden){cancelAnimationFrame(raf);raf=0;return}
      current()
      if(surface?.isConnected) {scene();wake();place()}
    })
  } catch(e) {
    dispose()
    throw e
  }
})

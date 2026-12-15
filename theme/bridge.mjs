// Codex Luma integration, 2026-12-15. GPL-3.0-only.
import {readFileSync} from 'node:fs'
const status=`(()=>{
  if(!document.querySelector('#root main[data-app-shell-main-surface]')) return '等待主界面'
  const world=document.getElementById('cp-world')
  if(world && !world.dataset.readerPrism) return '已检测到其他主题实例'
  if(!world || !document.getElementById('cp-dock')?.shadowRoot?.querySelector('#prism') ||
      !document.getElementById('cp-styles')?.sheet || !document.getElementById('cp-options')) return 'mount'
  return world.hidden?'仅阅读增强':'Codex Luma '+document.documentElement.dataset.cpPrism
})()`
export const removeVisual=`(()=>{window[Symbol.for('local.reader.prism.dispose')]?.();return '已移除 Codex Luma'})()`
export async function ensureVisual(connection){
  const state=await connection.evaluate(status)
  if(state!=='mount')return state
  const payload=readFileSync(new URL('./visual.js',import.meta.url),'utf8')
  return connection.evaluate(`(async()=>{
    const pending=Symbol.for('local.reader.prism.pending')
    if(window[pending])return '正在载入 Codex Luma'
    window[pending]=true
    try {
      ${removeVisual};
      await (${payload});
      const result=${status}
      if(result==='mount')throw Error('Codex Luma 样式或设置面板未就绪')
      return result
    }catch(e){${removeVisual};throw e}finally{delete window[pending]}
  })()`)
}

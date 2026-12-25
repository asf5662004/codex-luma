// Deterministic model ordering:
// 1. Primary chat/coding models first; specialized non-chat models sink to the bottom.
// 2. Provider / model family group.
// 3. Semantic major.minor version descending (ignoring 4+ digit date stamps).
// 4. Capability tier: flagship/pro > standard > fast/lightweight.
// 5. Natural alphabetical tie-breaker.
const specializedTokens=new Set([
  'tts','voice','whisper','audio','speech','transcribe',
  'image','imagen','dalle','flux','embedding','embed',
  'rerank','moderation','realtime','video','sora'
])

const highTierTokens=new Set([
  'ultra','opus','max','pro','thinking','reasoner','r1','astra','high'
])

const lightTierTokens=new Set([
  'fast','flash','mini','nano','lite','haiku','turbo','air','small','instant','spark'
])

function tokenize(raw){
  const lower=String(raw??'').toLowerCase()
  const parts=lower.split('/')
  const namespace=parts.length>1?parts[0]:''
  const name=parts.at(-1)??lower
  const tokens=name.split(/[-_:.\s]+/).filter(Boolean)
  return {lower,namespace,name,tokens}
}

function isSpecialized({lower,tokens}){
  if(/(?:^|[-_/:])dall-e(?:$|[-_/:])/.test(lower))return 1
  return tokens.some(t=>specializedTokens.has(t))?1:0
}

function providerRank({namespace,name,tokens}){
  const ns=namespace
  const first=tokens[0]??name
  if(ns==='openai'||/^(?:gpt|chatgpt|codex)\b/.test(name)||/^o[1-9]$/.test(first))return {rank:0,group:'openai'}
  if(ns==='anthropic'||/^claude\b/.test(name))return {rank:1,group:'anthropic'}
  if(ns==='google'||/^gemini\b/.test(name))return {rank:2,group:'google'}
  if(ns==='deepseek'||/^deepseek\b/.test(name))return {rank:3,group:'deepseek'}
  if(ns==='xai'||/^grok\b/.test(name))return {rank:4,group:'xai'}
  if(ns==='qwen'||/^qwen\b/.test(name))return {rank:5,group:'qwen'}
  if(/^chatglm\b|^glm\b/.test(name))return {rank:6,group:'glm'}
  if(ns==='moonshot'||/^kimi\b|^moonshot\b/.test(name))return {rank:7,group:'kimi'}
  if(ns==='minimax'||/^minimax\b/.test(name))return {rank:8,group:'minimax'}
  if(/^doubao\b|^seed\b/.test(name))return {rank:9,group:'doubao'}
  if(/^llama\b/.test(name))return {rank:10,group:'llama'}
  if(ns==='mistral'||/^(?:mistral|mixtral|codestral|devstral)\b/.test(name))return {rank:11,group:'mistral'}
  return {rank:99,group:ns||first}
}

function extractVersion({name}){
  // Match first version-like token (e.g. 6.3, v4, 2.5, o3) while skipping 4+ digit date segments.
  const re=/(?:^|[-_])(?:v|o)?(\d{1,3})(?:\.(\d{1,3}))?(?=$|[-_a-z])/gi
  let m
  while((m=re.exec(name))!==null){
    const major=Number(m[1])
    const minor=m[2]!==undefined?Number(m[2]):0
    if(Number.isFinite(major)&&Number.isFinite(minor))return {has:1,major,minor}
  }
  return {has:0,major:-1,minor:-1}
}

function capabilityTier({tokens}){
  if(tokens.some(t=>highTierTokens.has(t)))return 0
  if(tokens.some(t=>lightTierTokens.has(t)))return 2
  return 1
}

function describe(id){
  const info=tokenize(id)
  const provider=providerRank(info)
  return {
    id,
    spec:isSpecialized(info),
    rank:provider.rank,
    group:provider.group,
    version:extractVersion(info),
    tier:capabilityTier(info)
  }
}

export function sortModels(ids){
  if(!Array.isArray(ids))return []
  return ids.map(describe).sort((a,b)=>{
    if(a.spec!==b.spec)return a.spec-b.spec
    if(a.rank!==b.rank)return a.rank-b.rank
    if(a.group!==b.group)return a.group.localeCompare(b.group,'en',{numeric:true,sensitivity:'base'})
    if(a.version.has!==b.version.has)return b.version.has-a.version.has
    if(a.version.major!==b.version.major)return b.version.major-a.version.major
    if(a.version.minor!==b.version.minor)return b.version.minor-a.version.minor
    if(a.tier!==b.tier)return a.tier-b.tier
    return a.id.localeCompare(b.id,'en',{numeric:true,sensitivity:'base'})
  }).map(entry=>entry.id)
}

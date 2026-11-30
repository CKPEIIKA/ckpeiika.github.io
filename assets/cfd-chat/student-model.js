import {check,floatTensor,readTensors,tensor} from './safetensors.js'

const special = ['<bos>', '<answer>', '<end>', '<unk>', '<turn>']

export function buildStudentModel(config, read, count) {
  check([1,2].includes(config?.version), 'Поддерживается профиль course_chat версии 1 или 2.')
  const {d, heads, ff, layers, context, vocab, examples = []} = config
  for (const [key,n,max] of [['d',d,256],['heads',heads,16],['ff',ff,1024],['layers',layers,8],['context',context,512]]) {
    check(Number.isInteger(n) && n >= 1 && n <= max, 'Недопустимый параметр '+key+'.')
  }
  check(d % heads === 0 && context >= 8,'Проверьте размер головы и окна контекста.')
  check(Array.isArray(vocab) && vocab.length <= 8192 && special.every((s,i)=>vocab[i]===s) &&
    vocab.every(s=>typeof s==='string' && s.length>0 && s.length<=128) && new Set(vocab).size===vocab.length, 'Некорректный словарь модели.')
  check(Array.isArray(examples) && examples.length<=12 && examples.every(s=>typeof s==='string' && s.trim() && s.length<=1500),'Проверьте примеры вопросов в метаданных.')
  if(config.workTokens!==undefined) check(config.version===2 && Array.isArray(config.workTokens) &&
    config.workTokens.length<=16 && config.workTokens.every(token=>vocab.includes(token) && !special.includes(token)),
    'Некорректная последовательность рабочих токенов.')
  if(config.wordPieces!==undefined) check(config.version===2 && typeof config.wordPieces==='boolean','Недопустимый режим подслов.')
  if(config.caseSymbols!==undefined) check(config.version===2 && typeof config.caseSymbols==='boolean','Проверьте режим регистра обозначений.')
  if(config.digitSuffixes!==undefined) check(config.version===2 && typeof config.digitSuffixes==='boolean','Проверьте режим продолжения числа.')
  if(config.normWidths!==undefined) check(config.version===2 && Array.isArray(config.normWidths) &&
    config.normWidths.length>0 && config.normWidths.every(w=>Number.isInteger(w) && w>0) &&
    config.normWidths.reduce((a,b)=>a+b,0)===d,'Проверьте размеры групп LayerNorm.')
  if(config.extraEndTokens!==undefined) check(config.version===2 && Array.isArray(config.extraEndTokens) &&
    config.extraEndTokens.length<=8 && config.extraEndTokens.every(t=>vocab.includes(t) && !special.includes(t)),
    'Проверьте дополнительные токены конца ответа.')
  if(config.digitPlaces!==undefined) check(config.version===2 && Number.isInteger(config.digitPlaces) &&
    config.digitPlaces>=1 && config.digitPlaces<=16,'Ширина записи числа должна быть от 1 до 16 разрядов.')
  for(const key of ['indexedDigits','prefixAttention']) if(config[key]!==undefined)
    check(config.version===2 && typeof config[key]==='boolean','Проверьте параметр '+key+'.')
  if(config.answerDelimiter!==undefined) check(config.version===2 &&
    vocab.includes(config.answerDelimiter) && !special.includes(config.answerDelimiter),'Некорректный токен начала ответа.')
  const shapes = {'emb.weight':[vocab.length,d], 'pos.weight':[context,d], 'final.weight':[vocab.length,d], 'final.bias':[vocab.length]}
  for (let i=0;i<layers;i++) {
    for (const [key,shape] of Object.entries({norm:[d],qkv:[3*d,d],proj:[d,d],norm2:[d],fc:[ff,d],down:[d,ff]})) {
      shapes['blocks.'+i+'.'+key+'.weight']=shape
      shapes['blocks.'+i+'.'+key+'.bias']=[shape[0]]
    }
  }
  if(count!==undefined) check(count===Object.keys(shapes).length,'Неверный набор тензоров.')
  const weights = new Map(Object.entries(shapes).map(([name,shape])=>[name,read(name,shape)]))
  const ids=new Map(vocab.map((s,i)=>[s,i]))
  // Text inputs are lowercased. A vocabulary can retain display casing for its output (Па).
  if(config.version===2) for(const [i,token] of vocab.entries()) {
    const lower=token.toLowerCase()
    if(!ids.has(lower)) ids.set(lower,i)
  }
  return {config,weights,examples,ids}
}

export function readStudentModel(buffer) {
  const {metadata,tensors}=readTensors(buffer)
  let config
  try { config=JSON.parse(metadata.course_chat) }
  catch { throw new Error('Требуется SafeTensors с описанием course_chat.') }
  const types=config?.version===2?['F32','F16']:['F32']
  return buildStudentModel(config,(name,shape)=>floatTensor(tensor(tensors,name,shape,types),name),tensors.size)
}

// Number references are chronological across user turns. Keep units and punctuation.
export function tokenizeTurns(turns,sources) {
  const tokens=['<bos>'], numbers=[]
  for(const [i,turn] of turns.entries()) {
    if(i) { tokens.push('<turn>'); sources?.push(undefined) }
    for(const [word] of turn.normalize('NFC').toLowerCase().replaceAll('−','-').matchAll(/[+-]?\d+(?:[.,]\d+)?(?:e[+-]?\d+)?|\p{L}[\p{L}\p{M}\d₀-₉⁰¹²³⁴-⁹]*|[^\s]/gu)) {
      sources?.push(word)
      if(/^[+-]?\d/u.test(word)) {
        tokens.push('<n'+numbers.length+'>')
        numbers.push(Number(word.replace(',','.')))
      } else tokens.push(word)
    }
  }
  return {tokens:[...tokens,'<answer>'],numbers}
}
// Version 2 keeps the actual numerals in the vocabulary. This is also the
// tokenization used in train-text.py. A missing piece has the normal unk ID.
function splitWord(word,ids) {
  const chars=Array.from(word),parts=[]
  let start=0
  while(start<chars.length) {
    let end=Math.min(chars.length,start+128),token
    while(end>start) {
      token=(start?'##':'')+chars.slice(start,end).join('')
      if(ids.has(token)) break
      end--
    }
    if(end===start)return ['<unk>']
    parts.push(token)
    start=end
  }
  return parts
}

export function textPieces(turns,workTokens=[],digitPlaces,wordIds,caseSymbols=false) {
  const pieces=[{token:'<bos>'}]
  for(const [index,text] of turns.entries()) {
    if(index) pieces.push({token:'<turn>'})
    for(const [source] of text.normalize('NFC').matchAll(/[0-9]+|[\p{L}\p{Nl}\p{No}]+|[^\s]/gu)) {
      if(digitPlaces && /^[0-9]+$/.test(source)) {
        const digits=source.padStart(digitPlaces,'0')
        for(let j=0;j<digits.length;j++) pieces.push({source:j===0?source:undefined,token:'<d'+(digits.length-j-1)+':'+digits[j]+'>'})
      } else {
        const token=caseSymbols && /^[A-Z]$/.test(source)?source:source.toLowerCase().replaceAll('−','-')
        if(wordIds && !wordIds.has(token) && /^\p{L}+$/u.test(token)) {
          splitWord(token,wordIds).forEach((part,i)=>pieces.push({source:i===0?source:undefined,token:part}))
        } else pieces.push({source,token})
      }
    }
  }
  for(const token of workTokens) pieces.push({token})
  pieces.push({token:'<answer>'})
  return pieces
}

// Typography only. Every displayed word, digit and operator comes from a token.
export function decodeText(tokens,digitPlaces,wordPieces,digitSuffixes=false) {
  let joined=''
  for(const token of tokens) {
    if(wordPieces && token.startsWith('▁')) {
      joined+=(joined?' ':'')+token.slice(1)
      continue
    }
    const suffix=token.startsWith('##') && token.slice(2)
    if(suffix && (((digitPlaces || digitSuffixes) && /^\d+$/.test(suffix)) || (wordPieces && /^\p{L}+$/u.test(suffix)))) joined+=suffix
    else joined+=(joined?' ':'')+token
  }
  return joined.replace(/(\d) ([.,]) (?=\d)/gu,'$1$2').replace(/ +([.,!?;:%)])/gu,'$1').replace(/([(]) +/gu,'$1')
    .replace(/ *\/ */gu,'/').replace(/- (?=\d)/gu,'-')
}

// Keep each digit's spelling and its position for the arithmetic tokenizer.
export function indexedPieces(turns,ids) {
  const pieces=[{token:'<bos>'}]
  let slot=0
  for(const [index,text] of turns.entries()) {
    if(index) pieces.push({token:'<turn>'})
    for(const [source] of text.normalize('NFC').matchAll(/(?<![\p{Nd}.])(?:\p{Nd}{1,3}(?:,\p{Nd}{3})+|\p{Nd}+)(?:\.\p{Nd}+)?|[\p{L}\p{Nl}\p{No}]+|[^\s]/gu)) {
      if(/^\p{Nd}[\p{Nd},.]*$/u.test(source) && source.length<=20) {
        const [whole,fraction='']=source.replaceAll(',','').split('.')
        const digits=Array.from(whole).reverse().map((digit,i)=>'<p'+i+':'+digit+'>')
        for(const [i,digit] of Array.from(fraction).entries()) digits.push('<p'+(-i-1)+':'+digit+'>')
        if(slot<18) digits.unshift('<n'+slot+'>')
        slot++
        digits.push('<value-end>')
        digits.forEach((token,i)=>pieces.push({token,source:i===0?source:undefined}))
      } else {
        const token=source.toLowerCase().replaceAll('−','-')
        const words=!ids.has(token) && /^\p{L}+$/u.test(token)?splitWord(token,ids):[token]
        words.forEach((part,i)=>pieces.push({token:part,source:i===0?source:undefined}))
      }
    }
  }
  pieces.push({token:'<answer>'})
  return pieces
}

export function visibleTokens(tokens,delimiter,finished=true) {
  if(!delimiter) return tokens
  const start=tokens.lastIndexOf(delimiter)
  return start>=0?tokens.slice(start+1):finished?tokens:[]
}

function decoder({config,weights,linear:kernel},inspect) {
  const {d,heads,layers,context}=config
  const width=d/heads, scale=1/Math.sqrt(width)
  const cache=Array.from({length:layers},()=>({k:new Float32Array(context*d),v:new Float32Array(context*d)}))
  function linear(x,key) {
    if(kernel) return kernel(x,key)
    const w=weights.get(key+'.weight'), b=weights.get(key+'.bias')
    return b.map((bias,row)=>{
      let sum=bias
      for(let j=0;j<x.length;j++) sum+=w[row*x.length+j]*x[j]
      return sum
    })
  }
  function norm(x,key) {
    const w=weights.get(key+'.weight'), b=weights.get(key+'.bias')
    const result=new Float32Array(d)
    let first=0
    for(const size of config.normWidths ?? [d]) {
      const group=x.subarray(first,first+size)
      const mean=group.reduce((sum,v)=>sum+v,0)/size
      const factor=1/Math.sqrt(group.reduce((sum,v)=>sum+(v-mean)**2,0)/size+1e-5)
      for(let i=first;i<first+size;i++) result[i]=(x[i]-mean)*factor*w[i]+b[i]
      first+=size
    }
    return result
  }
  function embed(id,pos,record) {
    const emb=weights.get('emb.weight').subarray(id*d,(id+1)*d)
    const position=weights.get('pos.weight').subarray(pos*d,(pos+1)*d)
    const x=emb.map((v,j)=>v+position[j])
    record?.('Вход · токен и позиция',x,{embedding:emb.slice(),position:position.slice(),weights:inspect.parameter('E['+id+']',emb,[d])})
    return x
  }
  function prepare(x,i,pos) {
    const key='blocks.'+i+'.'
    const norm1=norm(x,key+'norm')
    const qkv=linear(norm1,key+'qkv')
    const {k,v}=cache[i]
    k.set(qkv.subarray(d,2*d),pos*d)
    v.set(qkv.subarray(2*d),pos*d)
    return {key,norm1,qkv,k,v}
  }
  function apply(x,i,span,record,history,{key,norm1,qkv,k,v}) {
    const pooled=new Float32Array(d)
    const headWeights=[]
    let attention
    for(let head=0;head<heads;head++) {
      const scores=new Float64Array(span), offset=head*width
      let max=-Infinity
      for(let t=0;t<span;t++) {
        let dot=0
        for(let j=offset;j<offset+width;j++) dot+=qkv[j]*k[t*d+j]
        scores[t]=dot*scale
        max=Math.max(max,scores[t])
      }
      const exp=scores.map(a=>Math.exp(a-max)), sum=exp.reduce((a,b)=>a+b)
      if(record) {
        const probabilities=exp.map(x=>x/sum)
        const links=inspect.strongest(probabilities,history)
        headWeights.push(links)
        if(head===0) {
          const strongest=links[0].index*d
          attention={probabilities,scores,values:scores.map((_,t)=>v[t*d]),
            query:qkv.slice(0,width),key:k.slice(strongest,strongest+width),value:v.slice(strongest,strongest+width)}
        }
      }
      for(let t=0;t<span;t++) for(let j=offset;j<offset+width;j++) pooled[j]+=exp[t]/sum*v[t*d+j]
    }
    const label='Блок '+(i+1)+' · '
    const projection=linear(pooled,key+'proj')
    x=x.map((v,j)=>v+projection[j])
    record?.(label+'внимание',pooled,{heads:headWeights,attention,qkv,norm1,projection,residual:x,
      weights:inspect.parameter('Wqkv',weights.get(key+'qkv.weight'),[3*d,d]),
      projectionWeights:inspect.parameter('Wₒ',weights.get(key+'proj.weight'),[d,d])})
    const norm2=norm(x,key+'norm2')
    const up=linear(norm2,key+'fc')
    const mid=up.map(v=>Math.max(0,v))
    const down=linear(mid,key+'down')
    x=x.map((v,j)=>v+down[j])
    record?.(label+'нейроны ReLU',mid,{norm2,up,down,residual:x,
      weights:inspect.parameter('W₁',weights.get(key+'fc.weight'),[mid.length,d]),
      downWeights:inspect.parameter('W₂',weights.get(key+'down.weight'),[d,mid.length])})
    return x
  }
  function step(id,pos,record,history) {
    let x=embed(id,pos,record)
    for(let i=0;i<layers;i++) x=apply(x,i,pos+1,record,history,prepare(x,i,pos))
    return x
  }
  function prefix(ids,records,history) {
    let x=ids.map((id,pos)=>embed(id,pos,records[pos]))
    for(let i=0;i<layers;i++) {
      const inputs=x.map((row,pos)=>prepare(row,i,pos))
      x=x.map((row,pos)=>apply(row,i,x.length,records[pos],history,inputs[pos]))
    }
    return x.at(-1)
  }
  return {step,prefix,logits:x=>linear(x,'final')}
}

function prediction(scores,ranking) {
  let best=0, next=-Infinity
  for(let i=1;i<scores.length;i++) {
    if(scores[i]>scores[best]) { next=scores[best]; best=i }
    else if(scores[i]>next) next=scores[i]
  }
  check(scores.every(Number.isFinite),'Вычисление модели дало бесконечность или NaN.')
  if(!ranking) return {best}
  let sum=0
  for(const value of scores) sum+=Math.exp(value-scores[best])
  return {best,logp:-Math.log(sum),margin:scores[best]-next}
}

export function studentReply(model,turns,inspect,{keep=128,ranking=false}={}) {
  const sources=[undefined]
  const {context,vocab,d,indexedDigits,prefixAttention,answerDelimiter}=model.config
  const pieces=indexedDigits?indexedPieces(turns,model.ids):model.config.version===2?
    textPieces(turns,model.config.workTokens,model.config.digitPlaces,model.config.wordPieces && model.ids,model.config.caseSymbols):
    tokenizeTurns(turns,sources).tokens.map((token,i)=>({token,source:sources[i]}))
  const ids=pieces.map(piece=>model.ids.get(piece.token)??3)
  const endIds=[2,...(model.config.extraEndTokens??[]).map(t=>model.ids.get(t))]
  const overlong=ids.length>context
  check(!overlong || ranking,'Условие и история превысили окно модели. Начните новый диалог или сократите вопрос.')
  const prompt=ids.slice(0,context)
  const predict=decoder(model,inspect), generated=[], frames=[], history=[]
  let pos=0, first, last, answerState, sumLogp=0, sumMargin=0, worst=0, count=0, answerSum=0, answerCount=0
  let inAnswer=!answerDelimiter
  const stages=[]
  function recorder(position) {
    if(!inspect) return undefined
    stages[position]=[]
    return (name,v,extra)=>stages[position].push({...inspect.stage(name,v),...extra})
  }
  function frame(id,position,emitted,span) {
    if(!inspect) return
    frames.push({label:emitted==null?vocab[id]:vocab[id]+' → '+vocab[emitted],query:vocab[id],
      position,id,emitted,span,stages:stages[position]})
  }
  function emit(hidden,id,span) {
    const scores=predict.logits(hidden)
    const {best,logp,margin}=prediction(scores,ranking)
    if(ranking) {
      first??=[...hidden,logp,margin]
      if(!overlong) {
        last=hidden
        sumLogp+=logp
        sumMargin+=margin
        worst=Math.min(worst,logp)
        count++
        if(inAnswer) { answerSum+=logp; answerCount++ }
        if(answerDelimiter && vocab[best]===answerDelimiter) { answerState=hidden; inAnswer=true }
      }
    }
    if(inspect) stages[pos].push({...inspect.outputStage(scores,vocab),
      weights:inspect.parameter('Wout',model.weights.get('final.weight'),[vocab.length,d])})
    frame(id,pos,best,span)
    return best
  }
  let pending
  if(prefixAttention) {
    history.push(...prompt.map(id=>vocab[id]))
    const records=prompt.map((_,i)=>recorder(i))
    pending=predict.prefix(prompt,records,history)
    for(const id of prompt.slice(0,-1)) frame(id,pos++,null,prompt.length)
  } else {
    for(const id of prompt.slice(0,-1)) {
      history.push(vocab[id])
      predict.step(id,pos,recorder(pos),history)
      frame(id,pos,null,pos+1)
      pos++
    }
  }
  let id=prompt.at(-1), finish='limit'
  while(pos<context && generated.length<keep) {
    if(!pending) history.push(vocab[id])
    const hidden=pending??predict.step(id,pos,recorder(pos),history)
    const best=emit(hidden,id,pending?prompt.length:pos+1)
    pending=undefined
    pos++
    if(overlong) break
    if(endIds.includes(best)) { finish='end'; break }
    generated.push(vocab[best])
    id=best
  }
  const visible=visibleTokens(generated,answerDelimiter)
  const reply=decodeText(visible,model.config.digitPlaces,model.config.wordPieces,model.config.digitSuffixes)
  const result={reply,finish}
  if(ranking) {
    const zero=new Float32Array(d)
    result.generated=generated
    result.features=Float32Array.of(...first,sumLogp/Math.max(1,count),sumMargin/Math.max(1,count),worst,
      count/30,Number(finish==='end'),ids.length/96,...(last??zero),...(answerDelimiter?(answerState??zero):[]),
      answerSum/Math.max(1,answerCount),answerCount/30)
  }
  if(inspect) result.trace={source:'Декодер',promptCount:ids.length,input:history,pieces,frames,vocab,turns,endIds,answerDelimiter,
    normWidths:model.config.normWidths,digitPlaces:model.config.digitPlaces,wordPieces:model.config.wordPieces,digitSuffixes:model.config.digitSuffixes}
  return result
}

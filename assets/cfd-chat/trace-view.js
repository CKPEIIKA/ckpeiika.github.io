import {decodeText,visibleTokens} from './student-model.js'
import {appendChatMath} from './chat-tex.js'

const ns='http://www.w3.org/2000/svg'
const percent=p=>(100*p).toLocaleString('ru',{maximumFractionDigits:1})+'%'
let closeView

// Each frame is one real forward call. Prompt frames fill the KV cache.
// Only frames with an emitted ID are allowed to extend the displayed answer.
export function timeline(trace) {
  const steps=[{phase:'input',index:0,block:0,emitted:0}]
  let emitted=0
  for(const [index,frame] of trace.frames.entries()) {
    const layers=frame.stages.filter(s=>s.attention).length
    for(let block=0;block<layers;block++) steps.push({phase:'block',index,block,emitted})
    if(frame.emitted!=null) steps.push({phase:'emit',index,block:layers-1,emitted:++emitted})
  }
  if(trace.selection) steps.push({phase:'selection',index:trace.frames.length-1,block:0,emitted})
  return steps
}

function svgNode(parent,tag,attrs,text) {
  const el=document.createElementNS(ns,tag)
  for(const [key,value] of Object.entries(attrs)) el.setAttribute(key,value)
  if(text!=null) el.textContent=text
  parent.append(el)
  return el
}
function spark(parent,values,x,y,width,height) {
  // One linear zero-centred axis per vector. The tooltip gives its actual range.
  const min=Math.min(...values),max=Math.max(...values),scale=Math.max(Math.abs(min),Math.abs(max)) || 1
  parent=svgNode(parent,'g',{})
  svgNode(parent,'title',{},values.length+' координат · ['+min.toPrecision(4)+', '+max.toPrecision(4)+']')
  const step=width/values.length
  svgNode(parent,'path',{d:'M'+x+' '+y+'h'+width,class:'axis'})
  let up='',down=''
  for(let i=0;i<values.length;i++) {
    const line='M'+(x+(i+.5)*step).toFixed(2)+' '+y+'v'+(-values[i]/scale*height).toFixed(2)
    if(values[i]>=0) up+=line
    else down+=line
  }
  for(const [d,cls] of [[up,'positive'],[down,'negative']]) svgNode(parent,'path',{d,class:cls,'stroke-width':Math.min(6,step*.8)})
}
function parameterTitle(w) {
  return w.name+' ['+w.shape.join(' × ')+'] · '+w.min.toPrecision(4)+' … '+w.max.toPrecision(4)
}
function vectors(node,parts) {
  node.replaceChildren(...parts.map(([name,values,weights])=>{
    const item=document.createElement('span'), svg=document.createElementNS(ns,'svg')
    item.className='trace-vector'
    if(weights) item.title=parameterTitle(weights)
    item.append(name+' · '+values.length)
    svg.setAttribute('viewBox','0 0 125 30')
    svg.setAttribute('aria-hidden','true')
    spark(svg,values,1,15,123,14)
    item.append(svg)
    return item
  }))
}

// Reconstruct the selected head's softmax over the positions used in that pass.
// Each key/value is stored once per position, independently of how many later queries attend to it.
export function headAt(frames,index,block,head,selected) {
  const slot=1+2*block,stage=frames[index].stages[slot],d=stage.total
  const width=d/stage.heads.length,offset=head*width
  const query=stage.qkv.subarray(offset,offset+width)
  const span=(frame,part)=>frame.stages[slot].qkv.subarray(part*d+offset,part*d+offset+width)
  const length=frames[index].span??index+1
  const scores=Float64Array.from({length},(_,i)=>{
    const key=span(frames[i],1)
    return query.reduce((sum,x,j)=>sum+x*key[j],0)/Math.sqrt(width)
  })
  const max=Math.max(...scores),exp=scores.map(v=>Math.exp(v-max))
  const denom=exp.reduce((a,b)=>a+b)
  const position=selected==null?stage.heads[head][0].index:Math.min(length-1,selected)
  return {query,key:span(frames[position],1),value:span(frames[position],2),position,
    scores,probabilities:exp.map(v=>v/denom),pooled:stage.values.subarray(offset,offset+width)}
}
function attention(svg,stage,frame,a,head,frames) {
  svg.replaceChildren()
  svg.setAttribute('viewBox','0 0 358 162')
  const links=stage.heads[head],target=frames[a.position].query
  const cols=[[a.query,'Q',frame.query],[a.key,'K',target],[a.value,'V',target]]
  for(const [i,[v,name,token]] of cols.entries()) {
    const x=3+i*120
    const t=svgNode(svg,'text',{x,y:13},name+' · '+token)
    svgNode(t,'title',{},name+'['+v.length+'] · '+token+' · '+parameterTitle(stage.weights))
    if(token.length>9) t.firstChild.textContent=name+' · '+token.slice(0,8)+'…'
    spark(svg,v,x,33,103,13)
  }
  // Q and K meet at the softmax. Attention mixes the value vectors below V.
  svgNode(svg,'path',{d:'M52 49v5h52v8m-3 -3 3 3 3 -3 M173 49v5h-69 M296 49v13m-3 -3 3 3 3 -3',class:'flow-edge'})
  svgNode(svg,'text',{x:3,y:77,class:'note'},'softmax(QKᵀ/√'+a.query.length+')')
  svgNode(svg,'text',{x:244,y:77,class:'note'},'Σ αV')
  spark(svg,a.pooled,244,100,103,14)
  links.slice(0,3).forEach((link,i)=>{
    const y=91+13*i
    const title=svgNode(svg,'text',{x:3,y,class:'note'},(link.label.length>7?link.label.slice(0,6)+'…':link.label)+' ['+link.index+']')
    svgNode(title,'title',{},link.label+' · позиция '+link.index)
    svgNode(svg,'rect',{x:82,y:y-7,width:Math.max(.2,76*link.weight),height:6,class:'probability'})
    svgNode(svg,'text',{x:165,y,class:'note'},percent(link.weight))
  })
  const w=349/a.probabilities.length
  a.probabilities.forEach((p,i)=>{
    const bar=svgNode(svg,'rect',{x:3+w*i,y:141-18*p,width:w*.86,height:Math.max(.35,18*p),class:'probability'})
    svgNode(bar,'title',{},i+' · '+frames[i].query+' · '+percent(p))
    if(i===a.position) svgNode(svg,'path',{d:'M'+(3+w*i)+' 144h'+w*.86,class:'axis'})
  })
  svgNode(svg,'text',{x:3,y:158,class:'note'},'Q·K['+a.position+']/√'+a.query.length+' = '+
    Number(a.scores[a.position].toPrecision(4))+' → '+percent(a.probabilities[a.position]))
}
function chip(label,detail) {
  const el=document.createElement('code')
  el.append(label)
  if(detail!=null) {
    const small=document.createElement('small')
    small.textContent=detail
    el.append(small)
  }
  return el
}
export function hideTrace(panel) {
  closeView?.()
  closeView=undefined
  panel.hidden=true
}
export function showTrace(panel,trace,question) {
  hideTrace(panel)
  const get=s=>panel.querySelector(s), node=id=>get('#trace-'+id)
  const steps=timeline(trace), output=trace.frames.filter(f=>f.emitted!=null).map(f=>f.emitted)
  const cells=trace.pieces.map((p,i)=>{
    const f=trace.frames[i], word=trace.vocab[f.id]
    const name=p.source && p.source!==word?p.source+' → '+word:word
    return chip(name,'#'+f.id)
  })
  const strip=get('#trace-input .trace-tokens')
  strip.replaceChildren(...cells)
  node('title').textContent='Разбор ответа № '+trace.turnNumber
  node('question').textContent=question
  const prior=trace.turns.slice(0,-1)
  node('prior').hidden=prior.length===0
  node('prior').querySelector('span').textContent=prior.join('\n')
  const controls=Object.fromEntries(['back','play','stop','next'].map(k=>[k,get('[data-trace='+k+']')]))
  let index=0,timer,active,head=0,selected
  function render() {
    const step=steps[index],frame=trace.frames[step.index],block=step.block
    const first=step.phase==='input',emit=step.phase==='emit',select=step.phase==='selection'
    const phase=first?'Токенизация':emit?'Выбор по логитам':select?'Выбор декодера':'Позиция '+(frame.position+1)+' · '+frame.query
    node('source').textContent=phase+' · '+(index+1)+' / '+steps.length
    if(active) active.removeAttribute('aria-current')
    active=first||select?null:cells[frame.position]
    active?.setAttribute('aria-current','step')
    node('selection').hidden=!select
    if(select) {
      const {scores,eligible,chosen,features}=trace.selection
      node('ranks').textContent='Декодер '+(chosen+1)+' из '+scores.length+' · '+features+' входов'
      node('ranks').append(document.createElement('br'),
        scores.map((score,i)=>(i+1)+' → '+score.toFixed(2)+(eligible[i]?'':' (ответ не завершён)')).join(' · '))
    }
    node('compute').hidden=first||select
    if(!first && !select) {
      const input=frame.stages[0]
      const current=frame.stages[1+2*block], ff=frame.stages[2+2*block]
      vectors(node('embedding'),[['E',input.embedding,input.weights],['P',input.position],['E + P',input.values]])
      const a=headAt(trace.frames,step.index,block,head,selected)
      const stage=frame.stages[1+2*block]
      node('layer').textContent='Блок '+(block+1)+'/'+Math.floor((frame.stages.length-1)/2)+' · внимание'
      node('head').textContent='Голова '+(head+1)+'/'+stage.heads.length
      node('head').disabled=stage.heads.length===1
      node('kv').textContent='K,V ['+a.position+']'
      node('kv').disabled=(frame.span??step.index+1)===1
      node('diagram').setAttribute('aria-label',node('head').textContent+' · '+frame.query)
      const blockInput=block?frame.stages[2*block].residual:input.values
      const normLabel=trace.normWidths?'LayerNorm ['+trace.normWidths.join(' + ')+']':'LayerNorm'
      vectors(node('norm'),[['x',blockInput],[normLabel,current.norm1]])
      attention(node('diagram'),stage,frame,a,head,trace.frames)
      vectors(node('projection'),[['Все головы',current.values],['Wₒ·x + b',current.projection,current.projectionWeights],['+ вход блока',current.residual]])
      vectors(node('ff'),[[normLabel,ff.norm2],['W₁·x + b',ff.up,ff.weights],['ReLU',ff.values],
        ['W₂·x + b',ff.down,ff.downWeights],['+ остаток',ff.residual]])
      node('prediction').parentElement.hidden=!emit
      if(emit) {
        const output=frame.stages.at(-1)
        vectors(node('prediction'),[['Логиты',output.values,output.weights]])
        node('prediction').append(output.candidates.slice(0,3).map(c=>c.label+' '+percent(c.weight)).join(' · '))
      }
    }
    const generated=output.slice(0,step.emitted)
    const decoded=node('generated')
    decoded.replaceChildren(...generated.map(id=>chip(trace.vocab[id],'#'+id)))
    if(emit) decoded.lastElementChild?.classList.add('emitted')
    if(!active && !first && !select && frame.position>=cells.length) {
      active=node('generated').children[frame.position-cells.length]
      active?.setAttribute('aria-current','step')
    }
    const ends=trace.endIds??[2], tokens=generated.filter(id=>!ends.includes(id)).map(id=>trace.vocab[id])
    const text=decodeText(visibleTokens(tokens,trace.answerDelimiter,ends.includes(generated.at(-1)) ||
      step.emitted===output.length),trace.digitPlaces,trace.wordPieces,trace.digitSuffixes)
    const answer=node('answer')
    answer.replaceChildren()
    if(text) appendChatMath(answer,text)
    controls.back.disabled=index===0
    controls.next.disabled=index===steps.length-1
    controls.stop.disabled=timer===undefined
    controls.play.disabled=timer!==undefined
  }
  function pause() { clearTimeout(timer); timer=undefined }
  function advance() {
    pause()
    if(index<steps.length-1) index++
    if(index<steps.length-1) schedule()
    render()
  }
  function schedule() {
    const step=steps[index]
    const delay=step.phase==='input'?1200:trace.frames[step.index].emitted==null?340:1000
    timer=setTimeout(advance,delay)
  }
  node('head').onclick=()=>{pause();head=(head+1)%trace.frames[steps[index].index].stages[1].heads.length;selected=undefined;render()}
  node('kv').onclick=()=>{
    pause()
    const step=steps[index], stage=trace.frames[step.index].stages[1+2*step.block]
    selected=((selected??stage.heads[head][0].index)+1)%(trace.frames[step.index].span??step.index+1)
    render()
  }
  controls.back.onclick=()=>{pause();index--;render()}
  controls.next.onclick=()=>{pause();index++;render()}
  controls.stop.onclick=()=>{pause();render()}
  controls.play.onclick=()=>{if(index===steps.length-1)index=0;schedule();render()}
  panel.hidden=false
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches) schedule()
  render()
  closeView=()=>{pause();for(const button of [...Object.values(controls),node('head'),node('kv')]) button.onclick=null}
}

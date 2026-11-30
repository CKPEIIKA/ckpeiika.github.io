import {check,floatTensor,readTensors,tensor} from './safetensors.js'
import {buildStudentModel,readStudentModel,studentReply,visibleTokens} from './student-model.js'
import {useLinearKernel} from './text-kernel.js'

async function unpack(bytes,size) {
  check(Number.isSafeInteger(size) && size>0 && size<=32*1024*1024,'Недопустимый размер распакованных весов.')
  const buffer=new Uint8Array(size)
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  let offset=0
  for(;;) {
    const {value,done}=await reader.read()
    if(done) break
    if(offset+value.length>size) {
      await reader.cancel()
      throw new Error('В архиве больше данных, чем указано в метаданных.')
    }
    buffer.set(value,offset)
    offset+=value.length
  }
  check(offset===size,'Архив весов распакован не полностью.')
  return buffer
}

function restoreZeroBlocks(tensors,shapes) {
  let expanded=0
  for(const [name,shape] of Object.entries(shapes)) {
    check(Array.isArray(shape) && shape.length===2 && shape.every(n=>Number.isSafeInteger(n) && n>0),
      'Повреждён размер разреженного тензора '+name+'.')
    const size=shape[0]*shape[1], packed=tensors.get(name)
    check(Number.isSafeInteger(size) && size<=8192*1024 && size%16===0 && packed?.dtype==='I8' &&
      packed.shape.length===1 && packed.bytes.length%16===0,'Повреждён разреженный тензор '+name+'.')
    expanded+=size
    check(expanded<=16*1024*1024,'Слишком большой объём разреженных весов.')
    const blocks=size/16
    const {bytes:bitmap}=tensor(tensors,name+'.bitmap',[Math.ceil(blocks/8)],['U8'])
    const bytes=new Uint8Array(size)
    let offset=0
    for(let i=0;i<blocks;i++) if(bitmap[i>>3]&(1<<(i&7))) {
      check(offset+16<=packed.bytes.length,'Разреженный тензор '+name+' обрезан.')
      bytes.set(packed.bytes.subarray(offset,offset+16),16*i)
      offset+=16
    }
    check(offset===packed.bytes.length,'Лишние байты в разреженном тензоре '+name+'.')
    tensors.set(name,{bytes,shape,dtype:'I8'})
    tensors.delete(name+'.bitmap')
  }
}

async function restoreView(source,delta) {
  check(delta?.dtype==='U8' && delta.shape.length===1,'Повреждена разность весов декодеров.')
  const names=[...source.keys()].sort()
  const size=names.reduce((n,name)=>n+source.get(name).bytes.length,0)
  const steps=await unpack(delta.bytes,size)
  let offset=0
  return new Map(names.map(name=>{
    const original=source.get(name)
    const bytes=steps.subarray(offset,offset+original.bytes.length)
    for(let i=0;i<bytes.length;i++) bytes[i]+=original.bytes[i]
    offset+=bytes.length
    return [name,{...original,bytes}]
  }))
}

function readView(config,source,groups) {
  return buildStudentModel(config,(name,shape)=>{
    const packed=tensor(source,name,shape,['F16','F32','I8'])
    if(packed.dtype!=='I8') return floatTensor(packed,name)
    check(shape.length===2,'Отсутствует размер матрицы '+name+'.')
    const [rows,cols]=shape, widths=groups[name]
    if(widths) check(Array.isArray(widths) && widths.every(n=>Number.isInteger(n) && n>0) &&
      widths.reduce((a,b)=>a+b,0)===cols,'Повреждены группы квантования '+name+'.')
    const scaleName=name+'.scale'
    const scales=floatTensor(tensor(source,scaleName,widths?[rows,widths.length]:[rows],['F32','F16']),scaleName)
    const q=new Int8Array(packed.bytes.buffer,packed.bytes.byteOffset,packed.bytes.byteLength)
    const output=new Float32Array(q.length), parts=widths??[cols]
    for(let row=0,i=0;row<rows;row++) for(const [part,width] of parts.entries()) {
      const factor=scales[row*parts.length+part]
      for(let end=i+width;i<end;i++) output[i]=q[i]*factor
    }
    check(output.every(Number.isFinite),'В '+name+' есть бесконечность или NaN.')
    return output
  })
}

function namespace(tensors,prefix) {
  return new Map([...tensors].filter(([key])=>key.startsWith(prefix)).map(([key,v])=>[key.slice(prefix.length),v]))
}

function readSelector(tensors,features,views) {
  const width=tensors.get('selector.0.bias')?.shape?.[0]
  check(Number.isInteger(width) && width>0 && width<=128,'Недопустимая ширина селектора.')
  const read=(name,shape)=>floatTensor(tensor(tensors,'selector.'+name,shape,['F16','F32']),name)
  const center=read('center',[features]), scale=read('scale',[features])
  const first=read('0.weight',[width,features]), firstBias=read('0.bias',[width])
  const second=read('2.weight',[views,width]), secondBias=read('2.bias',[views])
  check(scale.every(n=>n>0),'Недопустимый масштаб входов селектора.')
  const linear=(x,w,b)=>b.map((y,r)=>{
    for(let c=0;c<x.length;c++) y+=w[r*x.length+c]*x[c]
    return y
  })
  return x=>linear(linear(center.map((v,i)=>Math.min(12,Math.max(-12,(x[i]-v)/scale[i]))),first,firstBias)
    .map(v=>Math.max(0,v)),second,secondBias)
}

export async function openChatModel(buffer,kernel) {
  const {metadata,tensors:outer}=readTensors(buffer)
  if(metadata.course_chat!==undefined) {
    const student=readStudentModel(buffer)
    useLinearKernel(student,(await WebAssembly.instantiate(kernel)).exports)
    return {views:[student],examples:student.examples}
  }
  check(metadata.weightArchive==='gzip' && outer.size===1,'Требуется совместимый файл SafeTensors.')
  const entry=outer.get('weights')
  check(entry?.dtype==='U8' && entry.shape.length===1,'Повреждён архив весов.')
  const packed=readTensors((await unpack(entry.bytes,Number(metadata.uncompressedBytes))).buffer)
  const cfg=packed.metadata, tensors=packed.tensors
  const count=Number(cfg.views)
  const compare=cfg.selectorFeatures==='completion-token-agreement-v1'
  check(cfg.course_chat_mixture==='2' && [3,4].includes(count) &&
    (compare || cfg.selectorFeatures==='completion-v1'),'Неизвестный профиль архива весов.')
  restoreZeroBlocks(tensors,JSON.parse(cfg.zeroBlocks))
  const groups=JSON.parse(cfg.quantizedColumnGroups??'{}')
  const base=namespace(tensors,'arithmetic.')
  const courseGroups=Object.fromEntries(namespace(Object.entries(groups),'course.'))
  const course=readView(JSON.parse(cfg.course),namespace(tensors,'course.'),courseGroups)
  const arithmeticGroups=Object.fromEntries(namespace(Object.entries(groups),'arithmetic.'))
  const view=(config,weights)=>readView(JSON.parse(config),weights,arithmeticGroups)
  const views=[course,view(cfg.arithmetic,base)]
  for(let i=1;i<count-1;i++) {
    const suffix=i===1?'':String(i)
    const delta=tensors.get(i===1?'view.delta':'view.delta.'+i)
    views.push(view(cfg['arithmeticView'+suffix]??cfg.arithmetic,await restoreView(base,delta)))
  }
  const features=views.reduce((n,{config:c})=>n+2*c.d+10+(c.answerDelimiter?c.d:0),compare?(count-1)**2*4:0)
  const selector=readSelector(tensors,features,count)
  await Promise.all(views.map(async student=>useLinearKernel(student,(await WebAssembly.instantiate(kernel)).exports)))
  return {views,examples:course.examples,selector,compare}
}

// This detokenization mirrors the text used to fit the selector.
function comparableText(tokens) {
  let text=''
  for(const token of tokens) {
    if(/^##\d+$/.test(token)) text+=token.slice(2)
    else text+=(text?' ':'')+(token.startsWith('▁')?token.slice(1):token)
  }
  return text.replace(/(\d) ([.,]) (?=\d)/g,'$1$2').replace(/- (?=\d)/g,'-')
}

function agreement(a,b) {
  if(!a.length || !b.length) return [0,0,0,0]
  const n=Math.max(a.length,b.length), m=Math.min(a.length,b.length)
  let forward=0, backward=0
  for(let i=0;i<m;i++) {
    forward+=Number(a[i]===b[i])
    backward+=Number(a[a.length-1-i]===b[b.length-1-i])
  }
  return [Number(a.length===b.length && forward===n),forward/n,backward/n,m/n]
}

function evidence(views,output) {
  const visible=output.map((result,i)=>result.finish==='end'?
    Array.from(comparableText(visibleTokens(result.generated,views[i].config.answerDelimiter))):[])
  const plans=output.map(({generated})=>generated.slice(0,Math.max(0,generated.indexOf('<next>'))))
  const features=output.flatMap(({features})=>Array.from(features))
  for(let i=0;i<output.length;i++) for(let j=i+1;j<output.length;j++) {
    features.push(...agreement(visible[i],visible[j]))
    if(i>0) features.push(...agreement(plans[i],plans[j]))
  }
  return features
}

export function chatReply(model,turns,inspect,previous) {
  const {views,selector,compare}=model
  if(!selector) return studentReply(views[0],turns,inspect)
  if(previous) {
    const result=studentReply(views[previous.view],turns,inspect,{keep:previous.keep})
    if(inspect) result.trace.selection=previous.selection
    return result
  }
  const budgets=views.map((_,i)=>i===0?36:96)
  const outputs=views.map((view,i)=>studentReply(view,turns,undefined,{keep:budgets[i],ranking:true}))
  const features=compare?evidence(views,outputs):outputs.flatMap(({features})=>Array.from(features))
  const scores=selector(features)
  const complete=outputs.map((candidate,i)=>{
    if(candidate.finish==='end' && candidate.reply) return candidate
    budgets[i]=128
    return studentReply(views[i],turns,undefined,{ranking:true})
  })
  const eligible=complete.map(result=>result.finish==='end' && Boolean(result.reply))
  let chosen=0
  for(let i=0;i<scores.length;i++) if(eligible[i] && (!eligible[chosen] || scores[i]>scores[chosen])) chosen=i
  const result=complete[chosen]
  return {reply:result.reply,finish:result.finish,replay:{view:chosen,keep:budgets[chosen],
    selection:{scores,eligible,chosen,features:features.length}}}
}

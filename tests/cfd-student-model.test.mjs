import * as hooks from '../assets/cfd-chat/text-observer.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {readStudentModel,studentReply,tokenizeTurns,decodeText,textPieces,visibleTokens} from '../assets/cfd-chat/student-model.js'
import {chatReply,openChatModel} from '../assets/cfd-chat/course-model.js'

const asset=name=>readFile(new URL('../assets/cfd-chat/'+name,import.meta.url))
const buffer=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)
const kernel=await WebAssembly.compile(await asset('text-linear.wasm'))
const courseBytes=await asset('course-text.safetensors')
const course=await openChatModel(buffer(courseBytes),kernel)

// A portable upload fixture with one learned-weight path to "n0", then EOS.
const vocabulary=['<bos>','<answer>','<end>','<unk>','<turn>','n0','площадь']
const config={version:1,d:4,ff:8,heads:2,layers:1,context:48,vocab:vocabulary,examples:['Площадь 4']}
const file=smallCheckpoint()
const model=readStudentModel(buffer(file))
function smallCheckpoint() {
  const {d,ff,context,vocab}=config
  const shapes={'emb.weight':[vocab.length,d],'pos.weight':[context,d],'final.weight':[vocab.length,d],
    'final.bias':[vocab.length]}
  for(const [name,shape] of Object.entries({norm:[d],qkv:[3*d,d],proj:[d,d],norm2:[d],fc:[ff,d],down:[d,ff]})) {
    shapes['blocks.0.'+name+'.weight']=shape
    shapes['blocks.0.'+name+'.bias']=[shape[0]]
  }
  const header={__metadata__:{course_chat:JSON.stringify(config)}}, data=[]
  let offset=0
  for(const [name,shape] of Object.entries(shapes)) {
    const bytes=Buffer.alloc(4*shape.reduce((a,b)=>a*b))
    if(name==='emb.weight') { bytes.writeFloatLE(1,4*d); bytes.writeFloatLE(1,4*(5*d+1)) }
    if(name==='final.weight') { bytes.writeFloatLE(2,4*5*d); bytes.writeFloatLE(2,4*(2*d+1)) }
    if(name==='blocks.0.norm.weight') for(let i=0;i<d;i++) bytes.writeFloatLE(1,4*i)
    if(name==='blocks.0.qkv.weight') for(let i=0;i<3*d;i++) bytes.writeFloatLE(.125,4*(i*d+i%d))
    header[name]={dtype:'F32',shape,data_offsets:[offset,offset+bytes.length]}
    data.push(bytes)
    offset+=bytes.length
  }
  const json=Buffer.from(JSON.stringify(header)), length=Buffer.alloc(8)
  length.writeBigUInt64LE(BigInt(json.length))
  return Buffer.concat([length,json,...data])
}
test('a standard upload sends predicted IDs to the detokenizer',async()=>{
  const first=studentReply(model,[model.examples[0]],hooks)
  assert.equal(first.reply,decodeText(first.trace.frames.filter(f=>f.emitted!=null && f.emitted!==2).map(f=>model.config.vocab[f.emitted])))
  assert.equal(first.reply,'n0')
  const frame=first.trace.frames.find(f=>f.query==='<answer>')
  assert.equal(frame.label,'<answer> → n0')
  assert.equal(frame.stages.at(-1).values[5],2)
  const uploaded=await openChatModel(buffer(file),kernel)
  assert.equal(chatReply(uploaded,model.examples).reply,first.reply)
  assert.ok(frame.stages[2].values.every(v=>v>=0))
  assert.throws(()=>studentReply(model,['x '.repeat(80)]),/окно/)
})
test('tokenizer preserves numbers, units, variable names and turn boundaries',()=>{
  assert.deepEqual(tokenizeTurns(['P1 = −2,5e2 Па.','А если 4 м²?']),{
    tokens:['<bos>','p1','=','<n0>','па','.','<turn>','а','если','<n1>','м²','?','<answer>'],
    numbers:[-250,4]})
  assert.equal(decodeText(['2','+','2']), '2 + 2')
  assert.deepEqual(textPieces(['Упрости 2+2']).map(x=>x.token),['<bos>','упрости','2','+','2','<answer>'])
})
function modifiedHeader(edit) {
  const n=Number(file.readBigUInt64LE())
  const header=JSON.parse(file.subarray(8,n+8).toString())
  edit(header)
  const h=Buffer.from(JSON.stringify(header)),size=Buffer.alloc(8)
  size.writeBigUInt64LE(BigInt(h.length))
  return buffer(Buffer.concat([size,h,file.subarray(n+8)]))
}
test('an incomplete or incompatible checkpoint is rejected',()=>{
  assert.throws(()=>readStudentModel(buffer(file.subarray(0,-1))))
  for(const edit of [
    h=>{delete h.__metadata__},h=>{delete h['emb.weight']},
    h=>{h['final.bias'].dtype='I32'},h=>{h['emb.weight'].shape.reverse()},
    h=>{h['final.bias'].data_offsets=[0,4*model.config.vocab.length]},
    h=>{h.__metadata__.course_chat=JSON.stringify({...model.config,heads:3})}
  ]) assert.throws(()=>readStudentModel(modifiedHeader(edit)))
  const invalid=Buffer.from(file)
  invalid.writeFloatLE(NaN,invalid.length-4)
  assert.throws(()=>readStudentModel(buffer(invalid)),/NaN/)
})
test('all individual briefs share the acceptance test and local model contract',async()=>{
  const page=await readFile(new URL('../pages/ml-assignments.html',import.meta.url),'utf8')
  const cards=[...page.matchAll(/<details id="problem6-variant-(\d+)"[\s\S]*?<\/details>/g)]
  assert.equal(cards.length,25)
  assert.equal(new Set(cards.map(([c])=>c.match(/Что должна уметь модель\.<\/strong> ([^<]+)/)[1])).size,25)
  for(const [card] of cards) {
    assert.match(card,/<div class="assignment-content">\s*<p><strong>Обучите мини-трансформер с нуля\.<\/strong>.*href="#task-6".*href="#task-6-benchmarks"/)
  }
  assert.match(page,/cfd-chat\.html#weight-help/)
  assert.match(page,/75 из 100/)
  for(const [course,minimum,size] of [[238,269,'384'],[123,144,'238'],[187,188,'1 000'],[55,58,'1 319']]) {
    assert.ok(page.includes(course+' из '+size+'</td><td data-label="Минимум для сдачи">'+minimum+' из '+size))
  }
  assert.doesNotMatch(page,/большее среднее четырёх/)
  for(const [card] of cards) assert.doesNotMatch(card,/PhysicsEval/i)
  const task6=page.slice(page.indexOf('id="task-6-conditions"'))
  assert.doesNotMatch(task6,/на защите|для защиты|на той же сотне|до 5 МБ/iu)
})
test('the uploaded decoder exposes per-head probability mass and output ranking',()=>{
  const {trace}=studentReply(model,[model.examples[0]],hooks)
  for(const frame of trace.frames) {
    const heads=frame.stages[1].heads
    assert.equal(heads.length,model.config.heads)
    for(const links of heads) {
      assert.ok(links.length>0 && links.length<=6)
      assert.ok(links.every((x,i)=>x.label && x.weight>=0 && (!i || links[i-1].weight>=x.weight)))
      assert.ok(links.reduce((s,x)=>s+x.weight,0)<=1+1e-6)
    }
    assert.equal(trace.input[frame.position],frame.query)
    if(frame.label.includes(' → ')) assert.ok(frame.label.endsWith(frame.stages.at(-1).candidates[0].label))
    const attention=frame.stages[1].attention
    const weighted=attention.probabilities.reduce((sum,p,j)=>sum+p*attention.values[j],0)
    assert.ok(Math.abs(weighted-frame.stages[1].values[0])<1e-5)
    const w=model.weights.get('blocks.0.qkv.weight')
    assert.equal(frame.stages[1].weights.min,Math.min(...w))
    assert.equal(frame.stages[1].weights.max,Math.max(...w))
  }
})
test('the single native prompt picker includes three different official questions per required set', async()=>{
  const page=await readFile(new URL('../pages/cfd-chat.html',import.meta.url),'utf8')
  assert.equal((page.match(/<select\b/g)||[]).length,1)
  const groups=[...page.matchAll(/<optgroup label="([^"]+)" data-benchmark="[^"]+">([\s\S]*?)<\/optgroup>/g)]
  assert.deepEqual(groups.map(g=>g[1]),['MAWPS','ASDiv-A','SVAMP','GSM8K'])
  for(const [,name,body] of groups) {
    const prompts=[...body.matchAll(/<option value="([^"]+)">/g)].map(m=>m[1])
    assert.equal(new Set(prompts).size,3,name)
  }
  const figure=page.match(/<figure id="activation-panel"[\s\S]*?<\/figure>/)[0]
  assert.match(figure,/<svg /)
  for(const action of ['back','play','stop','next']) assert.ok(figure.includes('data-trace="'+action+'"'))
  assert.doesNotMatch(figure,/<input|<select/)
})

// Widen the decoder and dictionary. A single active coordinate emits a word,
// then another coordinate emits EOS, so the full file can be exercised end to end.
function largeCheckpoint() {
  const d=128, vocab=[...model.config.vocab]
  while(vocab.length<5200) vocab.push('word'+vocab.length)
  const config={...model.config,d,vocab}
  const header={__metadata__:{course_chat:JSON.stringify(config)}}, parts=[]
  let offset=0
  const word=vocab.length-1
  for(const [key] of model.weights) {
    const name=key.split('.').at(-2),matrix=key.endsWith('.weight')
    const shapes={emb:[vocab.length,d],pos:[config.context,d],qkv:[3*d,d],proj:[d,d],
      fc:[config.ff,d],down:[d,config.ff],norm:[d],norm2:[d],final:[vocab.length,d]}
    const shape=matrix?shapes[name]:[shapes[name][0]]
    const tensor=Buffer.alloc(4*shape.reduce((a,b)=>a*b))
    if(key==='emb.weight') { tensor.writeFloatLE(1,4*d); tensor.writeFloatLE(1,4*(word*d+1)) }
    if(key==='final.weight') { tensor.writeFloatLE(2,4*word*d); tensor.writeFloatLE(2,4*(2*d+1)) }
    parts.push(tensor)
    header[key]={dtype:'F32',shape,data_offsets:[offset,offset+tensor.length]}
    offset+=tensor.length
  }
  const json=Buffer.from(JSON.stringify(header)),size=Buffer.alloc(8)
  size.writeBigUInt64LE(BigInt(json.length))
  return Buffer.concat([size,json,...parts])
}

test('compatible student weights over five megabytes can answer a question',()=>{
  const bytes=largeCheckpoint()
  assert.ok(bytes.length>5_300_000)
  const portable=readStudentModel(buffer(bytes))
  assert.equal(studentReply(portable,['Площадь 4']).reply,portable.config.vocab.at(-1))
})

test('the frozen weights fit the budget and replay the actual selected token stream',async()=>{
  const {timeline}=await import('../assets/cfd-chat/trace-view.js')
  assert.ok(courseBytes.length<6_000_000)
  assert.equal(course.views.length,4)
  assert.ok(course.compare)
  const question=['(144 / 12) + 32']
  const result=chatReply(course,question)
  assert.equal(result.reply,'44')
  const {reply,trace}=chatReply(course,question,hooks,result.replay)
  assert.equal(reply,result.reply)
  assert.equal(trace.selection.chosen,result.replay.view)
  assert.ok(trace.selection.eligible[trace.selection.chosen])
  assert.equal(trace.selection.features,1548)
  const frames=trace.frames.filter(f=>f.emitted!==null)
  assert.ok(trace.endIds.includes(frames.at(-1).emitted))
  const tokens=frames.slice(0,-1).map(f=>trace.vocab[f.emitted])
  assert.equal(decodeText(visibleTokens(tokens,trace.answerDelimiter),trace.digitPlaces,trace.wordPieces,trace.digitSuffixes),reply)
  assert.ok(trace.frames.slice(0,trace.promptCount-1).every(f=>f.emitted===null))
  assert.equal(timeline(trace).at(-1).phase,'selection')
  assert.equal(timeline(trace).at(-1).emitted,frames.length)
  for(const frame of trace.frames) {
    assert.equal(trace.vocab[frame.id],frame.query)
    assert.equal(Boolean(frame.stages.at(-1).candidates),frame.emitted!==null)
    for(const stage of frame.stages.filter(s=>s.attention)) {
      const a=stage.attention,idx=stage.heads[0][0].index
      const dot=a.query.reduce((sum,q,j)=>sum+q*a.key[j],0)/Math.sqrt(a.query.length)
      assert.ok(Math.abs(dot-a.scores[idx])<1e-5)
      assert.equal(a.value[0],a.values[idx])
    }
  }
})

test('the archive rejects a corrupt gzip payload and a false expansion size',async()=>{
  const corrupted=Buffer.from(courseBytes)
  corrupted[corrupted.length-1]^=1
  await assert.rejects(openChatModel(buffer(corrupted),kernel))
  const n=Number(courseBytes.readBigUInt64LE())
  const header=JSON.parse(courseBytes.subarray(8,n+8))
  header.__metadata__.uncompressedBytes='90000000'
  const json=Buffer.from(JSON.stringify(header)), length=Buffer.alloc(8)
  length.writeBigUInt64LE(BigInt(json.length))
  await assert.rejects(openChatModel(buffer(Buffer.concat([length,json,courseBytes.subarray(n+8)])),kernel),/размер/)
})

test('the trace replays every head, cached position, and residual of each block',async()=>{
  const {headAt}=await import('../assets/cfd-chat/trace-view.js')
  for(const [checkpoint,question] of [[model,model.examples[0]],[course.views[3],'(144 / 12) + 32']]) {
    const {trace}=studentReply(checkpoint,[question],hooks)
    if(checkpoint.config.prefixAttention) {
      assert.equal(trace.frames[0].span,trace.promptCount)
      assert.equal(trace.frames[trace.promptCount].span,trace.promptCount+1)
      const later=headAt(trace.frames,0,0,0,trace.promptCount-1)
      assert.equal(later.position,trace.promptCount-1)
      assert.ok(later.probabilities[later.position]>0)
    }
    for(const [i,frame] of trace.frames.entries()) {
      const embedding=frame.stages[0]
      let x=embedding.values
      for(let j=0;j<x.length;j++) assert.equal(x[j],Math.fround(embedding.embedding[j]+embedding.position[j]))
      for(let b=0;b<checkpoint.config.layers;b++) {
        const stage=frame.stages[1+2*b], ff=frame.stages[2+2*b]
        assert.deepEqual(stage.projectionWeights.shape,[checkpoint.config.d,checkpoint.config.d])
        assert.deepEqual(ff.downWeights.shape,[checkpoint.config.d,checkpoint.config.ff])
        assert.equal(stage.projectionWeights.first,checkpoint.weights.get('blocks.'+b+'.proj.weight')[0])
        assert.equal(ff.downWeights.first,checkpoint.weights.get('blocks.'+b+'.down.weight')[0])
        for(let h=0;h<checkpoint.config.heads;h++) {
          const v=headAt(trace.frames,i,b,h,0)
          const width=v.query.length,d=checkpoint.config.d
          assert.deepEqual(v.key,trace.frames[0].stages[1+2*b].qkv.subarray(d+h*width,d+(h+1)*width))
          assert.ok(Math.abs(v.probabilities.reduce((a,b)=>a+b)-1)<1e-9)
          for(const link of stage.heads[h])assert.ok(Math.abs(link.weight-v.probabilities[link.index])<1e-9)
          const first=v.probabilities.reduce((sum,w,j)=>sum+w*trace.frames[j].stages[1+2*b].qkv[2*d+h*width],0)
          assert.ok(Math.abs(first-v.pooled[0])<1e-4)
        }
        for(let j=0;j<x.length;j++) {
          assert.equal(stage.residual[j],Math.fround(x[j]+stage.projection[j]))
          assert.equal(ff.residual[j],Math.fround(stage.residual[j]+ff.down[j]))
        }
        assert.deepEqual(ff.values,ff.up.map(v=>Math.max(0,v)))
        x=ff.residual
      }
    }
  }
})

test('the course weights emit elementary arithmetic and read Russian number words',()=>{
  for(const [input,expected] of [
    ['81-4','77'],['14+21','35'],['6*8','48'],
    ['edward had $ 18 . he spent $ 16 . how much money does edward have now ?','2'],
    ['У Пети было пять яблок. Он отдал два. Сколько осталось?','3'],
    ['У Пети было семь яблок. Он отдал три. Сколько осталось?','4'],
    ['У Вани было восемь яблок. Он отдал пять. Сколько осталось?','3']
  ]) {
    const result=chatReply(course,[input])
    assert.equal(result.finish,'end',input)
    assert.equal(result.reply,expected,input)
  }
})

test('the course chat multiplies the number of bees by six for several counts',()=>{
  for(const [bees,expected] of [[8,'48'],[7,'42'],[11,'66']]) {
    const turns=['a bee has 6 legs . how many legs do '+bees+' bees have ?']
    const answer=chatReply(course,turns)
    assert.equal(answer.finish,'end')
    assert.equal(answer.reply,expected)
    if(bees===8) {
      const observed=chatReply(course,turns,hooks,answer.replay)
      const emitted=observed.trace.frames.filter(frame=>frame.emitted!==null)
        .map(frame=>observed.trace.vocab[frame.emitted])
      assert.equal(observed.reply,expected)
      assert.ok(emitted.includes('*'))
    }
  }
})

test('the course decoder emits the derivation and both roots of the energy equation',async()=>{
  const {mathParts}=await import('../assets/cfd-chat/chat-tex.js')
  const question=String.raw`Вырази u из $E=\frac{p}{\gamma-1}+\frac{\rho u^2}{2}$`
  const result=chatReply(course,[question])
  const {reply,finish,trace}=chatReply(course,[question],hooks,result.replay)
  assert.equal(reply,result.reply)
  assert.equal(finish,'end')
  const parts=mathParts(reply)
  assert.match(parts[0].text,/квадрат|корень/iu)
  assert.equal(parts.filter(p=>p.tex!==undefined).at(-1).tex.replace(/\s/gu,''),
    String.raw`u=\pm\sqrt{\frac{2(E-\frac{p}{\gamma-1})}{\rho}}`)
  const ids=trace.frames.filter(f=>f.emitted!==null).map(f=>f.emitted)
  assert.ok(trace.endIds.includes(ids.pop()))
  assert.equal(decodeText(ids.map(id=>trace.vocab[id]),trace.digitPlaces,trace.wordPieces,trace.digitSuffixes),reply)
})

test('working positions and place-encoded digits are explicit model tokens',()=>{
  const tokens=textPieces(['Упрости 12+3'],['<work0>'],2)
  assert.deepEqual(tokens.map(p=>p.token),['<bos>','упрости','<d1:1>','<d0:2>','+','<d1:0>','<d0:3>','<work0>','<answer>'])
  assert.equal(decodeText(['1','##2','.','5','##4'],4),'12.54')
  assert.equal(decodeText(['1','##2']),'1 ##2')
  assert.equal(decodeText(['450','.','25','Па']),'450.25 Па')
  const dict=new Map([['rock',5],['##et',6],['##s',7]])
  assert.deepEqual(textPieces(['Rockets'],[],undefined,dict).map(p=>p.token),['<bos>','rock','##et','##s','<answer>'])
  assert.equal(decodeText(['rock','##et','##s'],undefined,true),'rockets')
  assert.equal(decodeText(['A##b2','##s'],4,true),'A##b2s')
})

test('F16 matrices load with their stored IEEE values and reject nonfinite coefficients',()=>{
  const oldSize=Number(file.readBigUInt64LE()),header=JSON.parse(file.subarray(8,8+oldSize))
  header.__metadata__.course_chat=JSON.stringify({...model.config,version:2})
  const parts=[]
  let size=0
  const bits=[0,0x8000,0x3c00,0xc000,1,0x400,0x7bff]
  for(const [key,tensor] of Object.entries(header)) {
    if(key==='__metadata__')continue
    const [lo,hi]=tensor.data_offsets
    let piece=file.subarray(8+oldSize+lo,8+oldSize+hi)
    if(key==='emb.weight') {
      tensor.dtype='F16'
      piece=Buffer.alloc((hi-lo)/2)
      bits.forEach((v,i)=>piece.writeUInt16LE(v,i*2))
    }
    tensor.data_offsets=[size,size+piece.length]
    size+=piece.length
    parts.push(piece)
  }
  const json=Buffer.from(JSON.stringify(header)),length=Buffer.alloc(8)
  length.writeBigUInt64LE(BigInt(json.length))
  const packed=Buffer.concat([length,json,...parts])
  const floats=readStudentModel(buffer(packed)).weights.get('emb.weight')
  assert.deepEqual([...floats.slice(0,bits.length)],[0,-0,1,-2,2**-24,2**-14,65504])
  packed.writeUInt16LE(0x7c00,8+json.length+header['emb.weight'].data_offsets[0])
  assert.throws(()=>readStudentModel(buffer(packed)),/бесконечность/)
})

test('optional notation preserves case, literal TeX commands and decimal pieces',()=>{
  assert.deepEqual(textPieces(['A + a'],[],undefined,undefined,true).map(p=>p.token),
    ['<bos>','A','+','a','<answer>'])
  assert.equal(decodeText(['▁Ответ','▁$','▁\\sqrt','▁{','▁2','▁}','▁$'],undefined,true),'Ответ $ \\sqrt { 2 } $')
  assert.equal(decodeText(['▁7','##2','##5','▁Па'],undefined,true,true),'725 Па')
  for(const extra of [{normWidths:[2,3]},{normWidths:[model.config.d,0]},{extraEndTokens:['<bos>']},{caseSymbols:42}]){
    assert.throws(()=>readStudentModel(modifiedHeader(h=>{
      h.__metadata__.course_chat=JSON.stringify({...model.config,version:2,...extra})
    })))
  }
})

test('sparse WASM projection agrees with dense accumulation on the same values',async()=>{
  const {useLinearKernel}=await import('../assets/cfd-chat/text-kernel.js')
  const {instance}=await WebAssembly.instantiate(await asset('text-linear.wasm'))
  const w=new Float32Array([0,0,2,-3,0,0, 0,0,0,0,0,0, 1,2,0,0,0,0])
  const b=new Float32Array([.25,-3,4])
  const packed={config:{d:6,ff:6,vocab:['a','b','c']},weights:new Map([['layer.weight',w],['layer.bias',b]])}
  useLinearKernel(packed,instance.exports)
  const x=Float32Array.from([4.5,-.2,12,2,4,7])
  const expected=b.map((v,i)=>x.reduce((sum,t,j)=>sum+t*w[i*6+j],v))
  assert.deepEqual(packed.linear(x,'layer'),expected)
})

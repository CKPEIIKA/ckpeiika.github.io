import {chatReply,openChatModel} from './course-model.js'

async function load(name) {
  const response=await fetch(new URL(name,import.meta.url))
  if(!response.ok) throw new Error(name+' HTTP '+response.status)
  return response.arrayBuffer()
}
async function start() {
  const [weights,kernel]=await Promise.all([load('course-text.safetensors'),
    load('text-linear.wasm').then(bytes=>WebAssembly.compile(bytes))])
  const courseBytes=weights.byteLength
  const course=await openChatModel(weights,kernel)
  let model=course, turns=[]
  const history=[]
  const examples=()=>model.examples.map(text=>({text,label:text}))
  self.onmessage=async ({data})=>{
    try {
      if(data.type==='load' || data.type==='restore') {
        const selected=data.type==='load'?await openChatModel(data.buffer,kernel):course
        model=selected
        turns=[]
        history.length=0
        self.postMessage({examples:examples(),bytes:data.type==='load'?data.buffer.byteLength:courseBytes})
      } else if(data.type==='inspect') {
        const turn=history[data.turn]
        if(!turn) throw new Error('Диалог уже очищен.')
        const inspect=await import('./text-observer.js')
        const answer=chatReply(model,turn.turns,inspect,turn.replay)
        if(answer.reply!==turn.reply) throw new Error('Повторный ответ отличается от исходного.')
        self.postMessage({trace:{...answer.trace,turnNumber:data.turn+1}})
      } else {
        if(data.discard) history.length=0
        const next=data.fresh?[data.text]:[...turns,data.text]
        const {reply,finish,replay}=chatReply(model,next)
        turns=next
        const turn=history.push({turns:next,reply,replay})-1
        self.postMessage({reply,turn,finish})
      }
    } catch(error) { self.postMessage({error:error.message}) }
  }
  self.postMessage({examples:examples(),bytes:courseBytes})
}
start().catch(error=>self.postMessage({error:error.message}))

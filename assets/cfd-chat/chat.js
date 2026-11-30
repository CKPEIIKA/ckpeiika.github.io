import {appendChatMath,copyChatFormula} from './chat-tex.js'
let view

const form = document.querySelector('#chat-form')
const input = document.querySelector('#message')
const transcript = document.querySelector('#transcript')
document.addEventListener('copy',event=>copyChatFormula(event,transcript))
const status = document.querySelector('#chat-status')
const reset = document.querySelector('#reset-chat')
const panel=document.querySelector('#activation-panel')
const upload=document.querySelector('#model-file')
const restore=document.querySelector('#restore-model')
const activeName=document.querySelector('#active-model')
const sendButton=document.querySelector('#send')
const picker=document.querySelector('#question-picker')
const help=document.querySelector('#weight-format')
document.querySelector('#weight-help').addEventListener('click',()=>help.showModal())
if(location.hash==='#weight-help') help.showModal()
let discard=false
let custom=false
let newExample = false

function post(author, text, reply = false, inspect, question) {
  const item = document.createElement('article')
  if (reply) item.className = 'reply'
  const name = document.createElement('strong')
  name.textContent = reply && custom ? author+' · '+activeName.textContent : author
  const content = document.createElement('p')
  appendChatMath(content,text)
  item.append(name, content)
  if(reply && inspect) {
    const button=document.createElement('button')
    button.type='button'
    button.className='inspect-trace'
    button.textContent='Схема вычисления'
    button.setAttribute('aria-controls',panel.id)
    button.setAttribute('aria-pressed','false')
    item.append(button)
    button.addEventListener('click',async ()=>{
      try {
        const trace=await inspect(button)
        if(!item.isConnected) return
        transcript.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false')
        button.setAttribute('aria-pressed','true')
        view.showTrace(panel,trace,question)
        panel.focus()
      } catch(error) { status.textContent='Не удалось открыть схему. '+error.message }
    })
  }
  transcript.append(item)
  transcript.scrollTop = transcript.scrollHeight
}

async function start() {
  const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'})
  // The form admits one outstanding request. Each response belongs to that turn.
  let pending
  let failed=false
  function receive(send,transfer=[]) {
    return new Promise((resolve,reject)=>{
      pending={resolve,reject}
      if(send) worker.postMessage(send,transfer)
    })
  }
  worker.onmessage=({data})=>{
    if(data.error) pending.reject(new Error(data.error))
    else pending.resolve(data)
    pending=null
  }
  worker.onerror=event=>{
    failed=true
    if(pending) pending.reject(new Error(event.message))
    pending=null
    lock(true)
    status.textContent='Ошибка вычислителя. Обновите страницу.'
  }
  function lock(busy) {
    sendButton.disabled=reset.disabled=upload.disabled=busy || failed
    restore.disabled=busy || failed || !custom
    picker.disabled=busy || failed
    for(const button of transcript.querySelectorAll('.inspect-trace')) button.disabled=busy || failed
  }
  function clearChat() {
    newExample=true
    picker.selectedIndex=0
    input.value=''
    transcript.replaceChildren()
    discard=true
    view?.hideTrace(panel)
  }
  function examples(items) {
    const group=document.querySelector('#training-questions')
    group.replaceChildren(...items.map(({text,label})=>new Option(label,text)))
    group.label=custom?'Примеры загруженной модели':'Примеры модели курса'
    group.hidden=items.length===0
  }
  function showSize(bytes) {
    document.querySelector('#weights-size').textContent=' · '+new Intl.NumberFormat('ru-RU',{
      style:'unit',unit:'megabyte',maximumSignificantDigits:3
    }).format(bytes/1e6)
  }
  const model=await receive()
  showSize(model.bytes)
  examples(model.examples)
  picker.addEventListener('change',()=>{
    if(!picker.value) return
    newExample=true
    input.value=picker.value
    status.textContent=''
  })
  lock(false)
  status.textContent=''
  async function switchModel(file) {
    lock(true)
    try {
      status.textContent='Открываю веса…'
      const buffer=file ? await file.arrayBuffer() : null
      const result=await receive(file?{type:'load',buffer}:{type:'restore'},file?[buffer]:[])
      custom=Boolean(file)
      clearChat()
      examples(result.examples)
      restore.hidden=!custom
      activeName.textContent=custom?file.name:'Модель курса'
      input.placeholder=custom?'Введите задачу для своей модели':'Например, «Упрости 2+2»'
      showSize(result.bytes)
      if(!custom) upload.value=''
      status.textContent=custom?'Веса загружены.':'Встроенная модель готова.'
    } catch(error) {
      upload.value=''
      status.textContent=error.message+' Текущая модель: '+activeName.textContent+'.'
    } finally {
      lock(false)
    }
  }
  upload.addEventListener('change',()=>{ if(upload.files[0]) switchModel(upload.files[0]) })
  restore.addEventListener('click',()=>switchModel(null))
  form.addEventListener('submit',async event=>{
    event.preventDefault()
    const text=input.value.trim()
    if(!text || sendButton.disabled) return
    const fresh=newExample
    picker.selectedIndex=0
    newExample=false
    post('Вы',text)
    input.value=''
    lock(true)
    status.textContent='Вычисляю…'
    try {
      const result=await receive({type:'ask',text,fresh,discard})
      discard=false
      const inspect=Number.isInteger(result.turn) && (async ()=>{
        lock(true)
        status.textContent='Вычисляю активации…'
        try {
          view=await import('./trace-view.js')
          const record=await receive({type:'inspect',turn:result.turn})
          status.textContent=''
          return record.trace
        } finally { lock(false) }
      })
      post('Модель',result.reply,true,inspect,text)
      status.textContent=result.finish==='limit'?'Генерация достигла предела длины.':
        result.reply?'':'Модель сразу выбрала конец ответа.'
    } catch(error) { status.textContent=error.message }
    lock(false)
    input.focus()
  })
  reset.addEventListener('click',()=>{
    clearChat()
    status.textContent='Начат новый диалог.'
    input.focus()
  })
}
start().catch(error => {
  status.textContent = 'Не удалось загрузить модель WebAssembly. Проверьте доступ к сайту и обновите страницу.'
  console.error('Ошибка загрузки CFD-чата',error)
})

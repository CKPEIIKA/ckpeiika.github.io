import {parseTex,texToText} from '../../lib/chalkish/src/tex.js'

const delimiters=[['$$','$$'],['\\[','\\]'],['\\(','\\)'],['$','$']]
export function mathParts(text){
  const parts=[]
  let end=0
  for(let i=0;i<text.length;){
    const pair=delimiters.find(([start])=>text.startsWith(start,i))
    if(!pair){i++;continue}
    if(i>end) parts.push({text:text.slice(end,i)})
    const stop=text.indexOf(pair[1],i+pair[0].length)
    if(stop===-1) throw Error('Закройте формулу знаком '+pair[1]+'.')
    parts.push({tex:text.slice(i+pair[0].length,stop),block:pair===delimiters[0]||pair===delimiters[1]})
    i=stop+pair[1].length
    end=i
  }
  if(end<text.length) parts.push({text:text.slice(end)})
  return parts
}

function plain(node){
  switch(node.type){
    case 'group': {
      let text='', previous=null
      const variable=n=>n?.type==='scripts' || (n?.type==='symbol' && /^\p{L}$/u.test(n.text))
      for(const n of node.body){
        if(n.type==='space'){text+=' ';continue}
        if(variable(previous) && variable(n)) text+='*'
        text+=plain(n)
        previous=n
      }
      return text
    }
    case 'symbol': return node.text==='∗'?'*':node.text
    case 'function': return node.text
    case 'text': return ' '+node.text+' '
    case 'space': return ' '
    case 'bold': return plain(node.body)
    case 'leftright': return node.open+node.body.map(plain).join('')+node.close
    case 'frac': return '(('+plain(node.num)+')/('+plain(node.den)+'))'
    case 'sqrt': return 'sqrt('+plain(node.body)+')'
    case 'scripts': {
      const base=plain(node.base)
      const index=node.sub?plain(node.sub).trim():''
      if(index && !/^[\p{L}\d]+$/u.test(index)) throw Error('Такой индекс не поддерживается вычислителем.')
      const grouped=node.base.type==='group' && node.base.body.length>1?'('+base+')':base
      const symbol=grouped+(index && !/^\d+$/.test(index)?'_':'')+index
      // Area units are consumed by the scientific input parser as a single token.
      if(node.sup && /^(?:[cсmм]{1,2})$/u.test(base.trim()) && plain(node.sup)==='2') return ' '+base.trim()+'²'
      if(node.sup && plain(node.sup)==='∘') return symbol+'°'
      return symbol+(node.sup?'^('+plain(node.sup)+')':'')
    }
    default: throw Error('Вычислитель не поддерживает эту конструкцию TeX.')
  }
}
function toInput(source){
  let tree
  try{tree=parseTex(source)}catch{throw Error('Проверьте команды и скобки в формуле TeX.')}
  return plain(tree).replace(/\bkPa\b/g,'кПа').replace(/\bMPa\b/g,'МПа').replace(/\bPa\b/g,'Па')
    .replace(/°\s*([cс])(?=\s|$)/giu,'°C').replace(/\bbar\b/g,'бар').replace(/\bm\/s\b/g,'м/с').replace(/\bcm²/gu,'см²').trim()
}
export function normalizeChatTex(text){
  // The requested symbol may be TeX even when only the equation has delimiters.
  text=text.replace(/^(\s*(?:вырази(?:те)?|выведи(?:те)?|найди(?:те)?)\s+)\\(gamma|rho|tau|pi)(?=\s+из\s)/iu,
    (_,start,symbol)=>start+({gamma:'γ',rho:'ρ',tau:'τ',pi:'π'})[symbol.toLowerCase()])
  if(!/[$\\_{}]/u.test(text)) return text
  if(/\$|\\[[(]/u.test(text)) return mathParts(text).map(p=>p.tex!==undefined?toInput(p.tex):p.text).join('')
  const command=text.match(/^(.*?(?:упрости(?:те)?|вычисли(?:те)?|реши(?:те)?|из формулы|из уравнения|\sиз)\s+)(.+)$/iu)
  if(command && /[\\^_{]/u.test(command[2])) return command[1]+toInput(command[2])
  if(/^[\s\d(+−a-z\\]/iu.test(text) && /\\(?:frac|sqrt|dfrac|tfrac)/u.test(text) && !/[а-я]/iu.test(text)) return toInput(text)
  return text.replace(/([pPmMtT])_(?:\{(\d+)\}|(\d+))/gu,(_,v,a,b)=>v+(a??b))
    .replace(/\\(gamma|rho|lambda)(?![a-z])/gu,(_,s)=>({gamma:'γ',rho:'ρ',lambda:'λ'})[s])
}

// Native MathML, using the same local TeX parser for display and calculation.
const ns='http://www.w3.org/1998/Math/MathML'
function element(tag,...children){
  const e=document.createElementNS(ns,tag)
  e.append(...children)
  return e
}
function mathNode(n){
  switch(n.type){
    case 'group': return element('mrow',...n.body.map(mathNode))
    case 'frac': return element('mfrac',mathNode(n.num),mathNode(n.den))
    case 'sqrt': return element('msqrt',mathNode(n.body))
    case 'scripts': {
      const children=[n.base,n.sub,n.sup].filter(Boolean).map(mathNode)
      return element(n.sub&&n.sup?'msubsup':n.sub?'msub':'msup',...children)
    }
    case 'leftright': return element('mrow',element('mo',n.open),...n.body.map(mathNode),element('mo',n.close))
    case 'space': {const e=element('mspace');e.setAttribute('width',n.width+'em');return e}
    case 'text': return element('mtext',n.text)
    case 'function': return element('mi',n.text)
    case 'symbol': return element(/^\d/u.test(n.text)?'mn':/^\p{L}$/u.test(n.text)?'mi':'mo',n.text)
    default: return element('mtext',texToText(n))
  }
}
export function appendChatMath(container,text){
  let parts
  try{parts=mathParts(text)}catch{container.append(text);return}
  if(parts.length===1 && parts[0].text && /\\(?:frac|sqrt|dfrac|tfrac)/u.test(text)){
    const match=text.match(/^(.*?(?:упрости(?:те)?|вычисли(?:те)?|реши(?:те)?|из формулы|из уравнения|\sиз)\s+)(.+)$/iu)
    if(match) parts=[{text:match[1]},{tex:match[2]}]
    else if(!/[а-я]/iu.test(text)) parts=[{tex:text}]
  }
  for(const part of parts){
    if(part.tex===undefined){container.append(part.text);continue}
    try{
      const tree=parseTex(part.tex)
      const math=element('math',mathNode(tree))
      math.setAttribute('data-source-tex',part.tex)
      math.setAttribute('aria-label',texToText(tree))
      if(part.block) math.setAttribute('display','block')
      container.append(math)
    }catch{container.append(part.tex)}
  }
}

// Clipboard plain text otherwise concatenates the numerator, denominator and
// exponents of MathML. Expand a selection inside a formula to that whole formula.
export function copyChatFormula(event,transcript){
  const selection=transcript.ownerDocument.getSelection()
  if(!event.clipboardData || !selection || selection.isCollapsed || selection.rangeCount!==1)return
  const range=selection.getRangeAt(0).cloneRange()
  if(!transcript.contains(range.commonAncestorContainer))return
  const formulaAt=node=>(node.nodeType===1?node:node.parentElement)?.closest('math[data-source-tex]')
  const start=formulaAt(range.startContainer),end=formulaAt(range.endContainer)
  if(start)range.setStartBefore(start)
  if(end)range.setEndAfter(end)
  const fragment=range.cloneContents()
  const formulas=[...fragment.querySelectorAll('math[data-source-tex]')]
  if(!formulas.length)return
  for(const math of formulas)math.replaceWith('$'+math.getAttribute('data-source-tex')+'$')
  for(const block of fragment.querySelectorAll('p,article'))block.append('\n')
  event.clipboardData.setData('text/plain',fragment.textContent.trim())
  event.preventDefault()
}

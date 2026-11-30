export function stage(name,v) {
  return {name,values:Float32Array.from(v),total:v.length}
}
const summaries=new WeakMap()
export function parameter(name,values,shape) {
  if(!summaries.has(values)) {
    let min=Infinity,max=-Infinity
    for(const v of values) { min=Math.min(min,v); max=Math.max(max,v) }
    summaries.set(values,{name,shape,min,max,first:values[0]})
  }
  return summaries.get(values)
}
// Keep positions for repeated tokens and preserve the original probability mass.
export function strongest(probabilities,labels) {
  return Array.from(probabilities,(weight,index)=>({label:labels[index],index,weight}))
    .sort((a,b)=>b.weight-a.weight).slice(0,6)
}
export function outputStage(logits,labels) {
  const largest=Math.max(...logits)
  const exp=Float64Array.from(logits,x=>Math.exp(x-largest))
  const sum=exp.reduce((a,b)=>a+b)
  return {...stage('Выход · логиты',logits),candidates:strongest(exp.map(x=>x/sum),labels)}
}

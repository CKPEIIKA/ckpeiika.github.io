// Install the model once. A call copies one activation vector in and one out.
export function useLinearKernel(model,wasm) {
  const offsets=new Map()
  let end=wasm.__heap_base.value
  for(const [key,tensor] of model.weights) {
    offsets.set(key,end)
    end+=tensor.byteLength
  }
  const spans=new Map()
  if(wasm.linear_spans) for(const [key,bias] of model.weights) {
    if(!key.endsWith('.bias')) continue
    const name=key.slice(0,-5),weights=model.weights.get(name+'.weight')
    const rows=bias.length,cols=weights.length/rows
    if(cols<=1) continue
    const bounds=new Int32Array(2*rows)
    let zeros=0
    for(let r=0;r<rows;r++) {
      let lo=0,hi=cols
      while(lo<hi && weights[r*cols+lo]===0) lo++
      while(lo<hi && weights[r*cols+hi-1]===0) hi--
      bounds[2*r]=lo
      bounds[2*r+1]=hi
      zeros+=lo+cols-hi
    }
    if(zeros>weights.length/8) {
      spans.set(name,{offset:end,bounds})
      end+=bounds.byteLength
    }
  }
  const scratch=Math.max(model.config.d*3,model.config.ff,model.config.vocab.length)
  const output=end+4*scratch
  const extra=Math.ceil((output+4*scratch-wasm.memory.buffer.byteLength)/65536)
  if(extra>0) wasm.memory.grow(extra)
  const memory=new Float32Array(wasm.memory.buffer)
  for(const [key,tensor] of model.weights) memory.set(tensor,offsets.get(key)/4)
  for(const {bounds,offset} of spans.values()) new Int32Array(wasm.memory.buffer,offset,bounds.length).set(bounds)
  model.linear=(x,key)=>{
    const rows=model.weights.get(key+'.bias').length
    memory.set(x,end/4)
    const weight=offsets.get(key+'.weight'), bias=offsets.get(key+'.bias')
    if(spans.has(key)) wasm.linear_spans(weight,bias,end,output,rows,x.length,spans.get(key).offset)
    else wasm.linear(weight,bias,end,output,rows,x.length)
    return memory.slice(output/4,output/4+rows)
  }
}

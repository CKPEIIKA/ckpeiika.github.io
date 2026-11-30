const sizes = {F32:4, F16:2, I8:1, U8:1}

export function check(ok, message) {
  if (!ok) throw new Error(message)
}

export function readTensors(buffer) {
  check(buffer instanceof ArrayBuffer && buffer.byteLength >= 10, 'Недопустимый размер файла.')
  const view = new DataView(buffer)
  const size = view.getUint32(0, true)
  check(view.getUint32(4, true) === 0 && size <= 262144 && size + 8 <= buffer.byteLength &&
    view.getUint8(8) === 123, 'Повреждён заголовок SafeTensors.')
  let header
  try {
    header = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(new Uint8Array(buffer, 8, size)))
  } catch {
    throw new Error('Повреждён заголовок SafeTensors.')
  }
  const {__metadata__: metadata, ...entries} = header
  check(metadata && typeof metadata === 'object' && !Array.isArray(metadata), 'Требуются метаданные SafeTensors.')
  const tensors = new Map()
  const spans = []
  for (const [name, spec] of Object.entries(entries)) {
    const {shape, dtype, data_offsets: offsets} = spec ?? {}
    check(Object.hasOwn(sizes, dtype) && Array.isArray(shape) && shape.length > 0 && shape.length <= 2 &&
      shape.every(n => Number.isSafeInteger(n) && n >= 0), 'Проверьте тип и размеры '+name+'.')
    check(Array.isArray(offsets) && offsets.length === 2 && offsets.every(Number.isSafeInteger),
      'Повреждены смещения '+name+'.')
    const [lo, hi] = offsets
    const length = shape.reduce((a,b) => a*b)*sizes[dtype]
    check(Number.isSafeInteger(length) && lo >= 0 && hi-lo === length && 8+size+hi <= buffer.byteLength,
      'Повреждены данные '+name+'.')
    spans.push(offsets)
    tensors.set(name, {shape, dtype, bytes:new Uint8Array(buffer, 8+size+lo, length)})
  }
  let end = 0
  for (const [lo, hi] of spans.sort((a,b) => a[0]-b[0] || a[1]-b[1])) {
    check(lo === end, 'Диапазоны тензоров перекрываются или содержат пропуск.')
    end = hi
  }
  check(end === buffer.byteLength-8-size, 'Лишние байты после весов.')
  return {metadata, tensors}
}

function fromHalf(bits) {
  const exponent = (bits >>> 10) & 31
  const mantissa = bits & 1023
  const sign = bits & 32768 ? -1 : 1
  if (exponent === 31) return mantissa ? NaN : sign*Infinity
  return exponent === 0 ? sign*mantissa*2**-24 : sign*(1024+mantissa)*2**(exponent-25)
}

export function tensor(tensors, name, shape, types) {
  const value = tensors.get(name)
  check(value && types.includes(value.dtype) && value.shape.length === shape.length &&
    shape.every((n,i) => n === value.shape[i]), 'Проверьте тип и размеры '+name+'.')
  return value
}

export function floatTensor({bytes, dtype}, name) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const values = new Float32Array(bytes.byteLength / sizes[dtype])
  if (dtype === 'F32') {
    for (let i=0; i<values.length; i++) values[i] = view.getFloat32(4*i, true)
  } else {
    for (let i=0; i<values.length; i++) values[i] = fromHalf(view.getUint16(2*i, true))
  }
  check(values.every(Number.isFinite), 'В '+name+' есть бесконечность или NaN.')
  return values
}

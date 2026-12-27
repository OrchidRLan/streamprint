// Fixed-shape CPU decoder for the public stories260K checkpoint. The two
// inputs are data only. No downloaded code or external runtime is used.
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {endianness} from 'node:os'

export const source = 'https://huggingface.co/karpathy/tinyllamas/resolve/0bd21da7698eaf29a0d7de3992de8a46ef624add/stories260K/'
export const files = [
  ['stories260K.bin',1056540,'b0a507e7ad0f626624f17112325e66691f9076d622e1d3274d103d00299f2696'],
  ['tok512.bin',6227,'037cb335abb25d1fa9e8ecae30ed2a3a8ace9302862ebcdc05d51a6bbb10c312']
]
export const directory = new URL('../../.local/stories/',import.meta.url)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export const steps = 256
// UTF-8 digest of the author's 256-step greedy example, no trailing newline.
export const expected = '30b2ffb07967932a88bfdf5e23b517a6f4cfcf7231db9e537360d3c12a4e4d10'

export function verify(bytes,[name,size,hash]) {
  if (bytes.byteLength !== size || digest(bytes) !== hash) throw Error('Unexpected file contents for '+name)
  return bytes
}

const dim=64, hidden=172, heads=8, kvHeads=4, layers=5, vocab=512, context=512
const width=dim/heads, kv=kvHeads*width
const vector = n => new Float32Array(n)

function vocabulary(bytes) {
  // The fixed run needs decoding only. Skip the maximum length and BPE scores.
  let pos=4
  return Array.from({length:vocab},() => {
    const length=bytes.readInt32LE(pos+4)
    pos+=8
    const piece=bytes.toString('utf8',pos,pos+length)
    pos+=length
    return piece
  })
}

function weights(bytes) {
  if (endianness() !== 'LE') throw Error('The example requires a little-endian CPU.')
  const shape=[dim,hidden,layers,heads,kvHeads,vocab,context]
  if (!shape.every((n,i)=>bytes.readInt32LE(4*i)===n)) throw Error('Unexpected model shape')
  // llama2.c legacy layout groups matrices by projection, then layer.
  const data=new Float32Array(bytes.buffer,bytes.byteOffset+28,(bytes.byteLength-28)/4)
  let cursor=0
  function take(count) {
    const from=cursor
    cursor+=count
    return data.subarray(from,cursor)
  }
  const group = n => Array.from({length:layers},()=>take(n))
  const matrices = {
    embed:take(vocab*dim), pre:group(dim),
    q:group(dim*dim), k:group(kv*dim), v:group(kv*dim), out:group(dim*dim),
    post:group(dim), gate:group(hidden*dim), down:group(dim*hidden), up:group(hidden*dim),
    norm:take(dim), cos:take(context*width/2), sin:take(context*width/2)
  }
  if (cursor!==data.length) throw Error('Unexpected checkpoint layout')
  return matrices
}

function project(matrix,x,y) {
  let offset=0
  for (let i=0; i<y.length; i++) {
    let sum=0
    for (let j=0; j<x.length; j++) sum+=matrix[offset++]*x[j]
    y[i]=sum
  }
}

function normalize(x,scale,y) {
  let total=0
  for (const value of x) total+=value*value
  const inv=1/Math.sqrt(total/x.length+1e-5)
  for (let i=0; i<x.length; i++) y[i]=x[i]*inv*scale[i]
}

function rotate(x,model,t) {
  for (let i=0; i<x.length; i+=2) {
    const p=(t*width+i%width)/2
    const c=model.cos[p],s=model.sin[p],a=x[i],b=x[i+1]
    x[i]=a*c-b*s
    x[i+1]=a*s+b*c
  }
}

// Two adjacent query heads share a key/value head. Cache only past rows.
function attention(q,cache,t,scores,result) {
  result.fill(0)
  for (let h=0; h<heads; h++) {
    const from=h*width, base=Math.floor(h*kvHeads/heads)*width
    let max=-Infinity
    for (let j=0; j<=t; j++) {
      let dot=0
      for (let d=0; d<width; d++) dot+=q[from+d]*cache.k[j*kv+base+d]
      scores[j]=dot/Math.sqrt(width)
      max=Math.max(max,scores[j])
    }
    let sum=0
    for (let j=0; j<=t; j++) {
      scores[j]=Math.exp(scores[j]-max)
      sum+=scores[j]
    }
    for (let j=0; j<=t; j++) {
      const prob=scores[j]/sum
      for (let d=0; d<width; d++) result[from+d]+=prob*cache.v[j*kv+base+d]
    }
  }
}

function* generate(model,tokens) {
  const cache=Array.from({length:layers},()=>({k:vector(steps*kv),v:vector(steps*kv)}))
  const state=vector(dim), x=vector(dim), q=vector(dim), attended=vector(dim), residual=vector(dim)
  const gate=vector(hidden), up=vector(hidden), logits=vector(vocab), scores=vector(steps)
  let id=1 // Beginning of sequence, no user prompt.
  for (let t=0; t<steps; t++) {
    state.set(model.embed.subarray(id*dim,(id+1)*dim))
    for (let i=0; i<layers; i++) {
      normalize(state,model.pre[i],x)
      const k=cache[i].k.subarray(t*kv,(t+1)*kv)
      const v=cache[i].v.subarray(t*kv,(t+1)*kv)
      project(model.q[i],x,q)
      project(model.k[i],x,k)
      project(model.v[i],x,v)
      rotate(q,model,t)
      rotate(k,model,t)
      attention(q,cache[i],t,scores,attended)
      project(model.out[i],attended,residual)
      for (let j=0; j<dim; j++) state[j]+=residual[j]
      normalize(state,model.post[i],x)
      project(model.gate[i],x,gate)
      project(model.up[i],x,up)
      for (let j=0; j<hidden; j++) gate[j]*=up[j]/(1+Math.exp(-gate[j]))
      project(model.down[i],gate,residual)
      for (let j=0; j<dim; j++) state[j]+=residual[j]
    }
    normalize(state,model.norm,x)
    project(model.embed,x,logits)
    id=0
    for (let j=1; j<vocab; j++) if (logits[j]>logits[id]) id=j
    if (id<=2) throw Error('Unexpected control token in the fixed run')
    // The reference contains only ASCII, including byte fallback for LF.
    if (id<259 && id-3>127) throw Error('Unexpected multibyte fallback in the fixed run')
    const text=id<259 ? String.fromCharCode(id-3) : tokens[id]
    const delta=t===0 ? text.replace(/^ /,'') : text
    if (delta) yield delta
  }
}

export async function loadStories() {
  const [data,dict]=await Promise.all(files.map(async file=>{
    const bytes=await readFile(new URL(file[0],directory))
    return verify(bytes,file)
  }))
  const model=weights(data),tokens=vocabulary(dict)
  return () => generate(model,tokens)
}

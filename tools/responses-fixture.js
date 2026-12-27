// Synthetic Responses stream on loopback. The repeated snapshots deliberately
// exercise the distinction between an arrival and confirmation of prior text.
export async function emitResponses(res,groups,{writer,fault}={}) {
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store'})
  let sequence_number = 0
  const event = (type,fields) => 'event: '+type+'\ndata: '+
    JSON.stringify({type,sequence_number:sequence_number++,...fields})+'\n\n'
  const item = {type:'message',role:'assistant',id:'PRIVATE_ID'}
  const part = {output_index:0,content_index:0,item_id:item.id}
  const output = text => ({type:'output_text',annotations:[],text})
  res.write(event('response.created',{response:{status:'in_progress',output:[]}}))
  res.write(event('response.output_item.added',{output_index:0,item:{...item,status:'in_progress',content:[]}}))
  res.write(event('response.content_part.added',{...part,part:output('')}))
  let text = ''
  for await (const group of groups) {
    if (res.destroyed) return
    const visible = group.join('')
    res.write(group.map(delta=>event('response.output_text.delta',{...part,delta,logprobs:[]})).join(''))
    writer?.mark(visible)
    text += visible
  }
  if (fault === 'missing') text += 'PRIVATE_OMITTED'
  res.write(event('response.output_text.done',{...part,text,logprobs:[]}))
  res.write(event('response.content_part.done',{...part,part:output(text)}))
  const message = {...item,status:'completed',content:[output(text)]}
  res.write(event('response.output_item.done',{output_index:0,item:message}))
  if (fault === 'partial') {
    res.end(event('response.incomplete',{response:{
      status:'incomplete',incomplete_details:{reason:'PRIVATE_REASON'}}}))
    return
  }
  if (fault === 'changed') message.content = [output('PRIVATE_FINAL')]
  res.end(event('response.completed',{response:{status:'completed',output:[message]}}))
}

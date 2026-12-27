// Synthetic Anthropic Messages event sequence for loopback tests. Only
// the scheduled text should reach the caller, even with other blocks.
function event(type, fields = {}) {
  return 'event: '+type+'\ndata: '+JSON.stringify({type,...fields})+'\n\n'
}

export async function emitMessages(res,groups,{reason='end_turn',writer}={}) {
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store'})
  res.write(event('message_start',{message:{
    type:'message',role:'assistant',id:'PRIVATE_ID',model:'fixture',content:[],stop_reason:null
  }}))
  res.write(event('content_block_start',{index:0,content_block:{type:'thinking',thinking:''}}))
  res.write(event('content_block_delta',{index:0,delta:{type:'thinking_delta',thinking:'PRIVATE_DATA'}}))
  res.write(event('content_block_delta',{index:0,delta:{type:'signature_delta',signature:'PRIVATE_SIGNATURE'}}))
  res.write(event('content_block_stop',{index:0}))
  res.write(event('ping'))
  res.write(event('content_block_start',{index:1,content_block:{type:'text',text:''}}))
  for await (const group of groups) {
    if (res.destroyed) return
    const visible = writer && group.join('')
    res.write(group.map(text=>event('content_block_delta',{index:1,delta:{type:'text_delta',text}})).join(''))
    writer?.mark(visible)
  }
  res.write(event('content_block_stop',{index:1}))
  res.write(event('message_delta',{delta:{stop_reason:reason,stop_sequence:null}}))
  res.end(event('message_stop'))
}

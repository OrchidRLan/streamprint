const $=id=>document.getElementById(id)
const colors=['#234ad8','#c34215']
let traces, names, duration, frame, width
const ms=x=>x===null?'n/a':x.toLocaleString('en-US')+' ms'
function chart(t,i,w,h,position) {
  const x=time=>10+(w-20)*time/duration
  const center=h/2-4, color=colors[i]
  let out=''
  for(let j=0;j<=4;j++){
    const mark=Math.round(duration*j/4)
    out+='<path stroke="#d4d4ca" d="M'+x(mark)+' 6v'+(h-28)+'"/>'
    out+='<text font-family="monospace" font-size="11" fill="#56574e" x="'+x(mark)+'" y="'+(h-4)+'" text-anchor="'+(j===0?'start':j===4?'end':'middle')+'">'+mark+'</text>'
  }
  if(t.gap) out+='<rect x="'+x(t.from)+'" y="5" width="'+(x(t.from+t.gap)-x(t.from))+'" height="'+(h-27)+'" fill="'+color+'" opacity=".11"/>'
  let paths=['','']
  for(const [time,n] of t.events){
    const half=Math.min(center-8,Math.sqrt(n)*18)
    paths[time>position?1:0]+='M'+x(time).toFixed(2)+' '+(center-half).toFixed(2)+'v'+(2*half).toFixed(2)
  }
  return out+paths.map((d,k)=>'<path d="'+d+'" stroke="'+color+'" opacity="'+(k?.13:1)+'" stroke-width="'+(w<600?1.6:3)+'"/>').join('')+
    '<path d="M10 '+center+'H'+(w-10)+' M'+x(position)+' 0V'+(h-21)+'" stroke="#20211e" stroke-width=".8"/>'
}
function show(position){
  $('time').value=position
  $('clock').textContent=ms(position)
  traces.forEach((t,i)=>$('plot'+i).innerHTML=chart(t,i,width,$('plot'+i).clientHeight,position))
}
function stop(){cancelAnimationFrame(frame);frame=null;$('play').textContent='▶ Replay'}
function render(){
  stop()
  duration=Math.max(1,...traces.map(t=>t.end))
  $('time').max=duration
  const [a,b]=traces
  $('summary').textContent=a.gap===null||b.gap===null?'At least two chunks per trace are needed to compare pauses.':
    'Last chunks arrived '+ms(Math.abs(a.end-b.end))+' apart. Longest pause: '+ms(a.gap)+' in A, '+ms(b.gap)+' in B.'
  $('rows').replaceChildren()
  traces.forEach((t,i)=>{
    const id='AB'[i], row=document.createElement('section')
    row.className='row'
    row.style.setProperty('--ink',colors[i])
    row.innerHTML='<div class="info"><strong style="color:var(--ink)"></strong><div class="stats"><span>First '+ms(t.first)+'</span><span>Last '+ms(t.end)+'</span><b>Gap '+ms(t.gap)+'</b></div><label class="upload">↑ Import '+id+'<input type="file" accept=".json"></label></div><svg role="img" id="plot'+i+'"></svg>'
    row.querySelector('strong').textContent=id+' / '+names[i]
    row.querySelector('svg').setAttribute('aria-label',t.events.length+' chunks, '+t.total+' code points, maximum pause '+ms(t.gap))
    row.querySelector('input').onchange=async e=>{
      const file=e.target.files[0]
      if(!file)return
      try{
        if(file.size>2000000)throw Error('File exceeds 2 MB.')
        const parsed=summarize(JSON.parse(await file.text()))
        traces[i]=parsed
        names[i]='Imported · '+parsed.events.length+' chunks'
        $('error').textContent=''
        render()
      }catch(err){$('error').textContent=err instanceof SyntaxError?'Invalid JSON.':err.message;e.target.value=''}
    }
    $('rows').append(row)
  })
  width=$('rows').clientWidth
  show(duration)
}
$('play').onclick=()=>{
  if(frame){stop();$('play').textContent='▶ Resume';return}
  const pos=+$('time').value
  const start=performance.now()-(pos===duration?0:pos)
  $('play').textContent='Ⅱ Pause'
  function tick(){
    const now=Math.min(duration,Math.round(performance.now()-start))
    show(now)
    if(now<duration)frame=requestAnimationFrame(tick)
    else stop()
  }
  tick()
}
$('time').oninput=()=>{stop();show(+$('time').value)}
$('save').onclick=()=>{
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="630" font-family="monospace"><rect width="100%" height="100%" fill="#f6f5ef"/><text x="40" y="62" font-size="34">Streamprint / Visible chunk arrivals (ms)</text>'+
    traces.map((t,i)=>'<g transform="translate(40 '+(134+i*248)+')"><text fill="'+colors[i]+'" font-size="20">'+ 'AB'[i]+' / '+names[i]+' · First '+ms(t.first)+' · Last '+ms(t.end)+' · Max gap '+ms(t.gap)+'</text><g transform="translate(0 18)">'+chart(t,i,1040,180,duration)+'</g></g>').join('')+'</svg>'
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
  a.download='streamprint.svg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
window.onresize=()=>{width=$('rows').clientWidth;show(+$('time').value)}
$('reset').onclick=()=>{traces=window.samples.map(summarize);names=['Steady demo','Buffered demo'];$('error').textContent='';render()}
$('reset').click()

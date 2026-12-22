(() => {
'use strict'
const $=id=>document.getElementById(id)
const scene=$('exhibit'), stage=$('stage'), host=$('portrait'), layer=$('reaction')
const info=$('info'), consent=$('follow'), focus=$('focus'), expand=$('expand')
const buttons=[...document.querySelectorAll('[data-act]')]
const swatches=[...document.querySelectorAll('[data-color]')]
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
const clamp=v=>Math.max(-1,Math.min(1,v))
const gestures={
  wink:[313,95,363],puff:[461,490,408],glare:[470,448,440],
  smile:[502,325,473],nod:[416,110,414],shake:[683,74,624],
  blink:[88,26,129]
}
const clean=()=>scene.classList.contains('clean')
let lastAction='',motion=null,serial=0,press=null
let x=0,y=0,tx=0,ty=0,prev=0,raf=0,grab=null,dirty=true
let restTimer,blinkTimer,toastTimer
const urls=new Map()
async function readImage(src,priority='auto',decode=true){
  const img=new Image()
  img.fetchPriority=priority;img.decoding='async'
  if(location.protocol==='file:')img.src=src
  else {
    if(!urls.has(src)){
      const p=fetch(src,{priority}).then(r=>{
        if(!r.ok)throw Error('Picture unavailable')
        return r.blob()
      }).then(b=>URL.createObjectURL(b)).catch(e=>{urls.delete(src);throw e})
      urls.set(src,p)
    }
    const resource=await urls.get(src)
    if(!decode)return {src:resource}
    img.src=resource
  }
  if(decode)await img.decode()
  return img
}
function notice(s){
  clearTimeout(toastTimer)
  $('notice').textContent=s
  toastTimer=setTimeout(()=>$('notice').textContent='',2600)
}
const paint=makePainter($('view'),host,$('still'),readImage)
function schedule(){
  if(!raf)raf=requestAnimationFrame(render)
}
function refresh(){dirty=true;schedule()}
function cancelAuto(){
  clearTimeout(restTimer);clearTimeout(blinkTimer)
}
function idle(){
  cancelAuto()
  if(reduce.matches||document.hidden||grab||motion||info.open||studio.active())return
  blinkTimer=setTimeout(()=>{
    if(!motion&&!grab&&Math.abs(x)+Math.abs(y)<.003)play('blink')
  },2650+Math.random()*2600)
}
function setTarget(u,v){
  tx=clamp(u);ty=clamp(v)
  if(tx||ty)paint.warm(tx,ty)
  schedule()
}
function settle(wait=1400){
  clearTimeout(restTimer)
  restTimer=setTimeout(()=>{if(!grab&&!motion){setTarget(0,0);idle()}},wait)
}
function render(time){
  raf=0
  const dt=Math.min(64,Math.max(8,time-prev||17))
  prev=time
  const strength=reduce.matches?1:1-Math.exp(-dt/(grab?48:68))
  const wasX=x,wasY=y
  x+=(tx-x)*strength;y+=(ty-y)*strength
  if(Math.abs(x-tx)<.001)x=tx
  if(Math.abs(y-ty)<.001)y=ty
  if(dirty||wasX!==x||wasY!==y){
    dirty=false;paint.draw(x,y)
    scene.style.setProperty('--dx',(-x*7).toFixed(2)+'px')
    scene.style.setProperty('--dy',(-y*6).toFixed(2)+'px')
  }
  if(motion&&motion.frames){
    const m=motion
    if(Math.abs(x)+Math.abs(y)<.082){
      if(m.start===null){
        x=y=tx=ty=0;paint.draw(0,0)
        m.start=time
      }
      const [rise,stay,fall]=gestures[m.id]
      let t=time-m.start
      if(m.hold&&t>=rise+stay){m.start=time-rise-stay;t=rise+stay}
      const progress=t<rise?t/rise:t<rise+stay?1:1-(t-rise-stay)/fall
      const n=Math.min(m.frames.length,Math.round(progress*m.frames.length))
      if(t>=rise+stay+fall)finish()
      else if(n>0&&m.current!==n) {
        layer.src=m.frames[n-1].src
        layer.hidden=false;host.classList.add('acting')
        host.dataset.action=m.id;host.dataset.frame=String(n)
        m.current=n
      }
      if(motion&&(!m.hold||t<rise+stay))schedule()
    }
  }
  if(tx!==x||ty!==y)schedule()
}
function finish(){
  if(motion){
    motion.button?.classList.remove('on','loading')
    if(motion.button)motion.button.removeAttribute('aria-busy')
  }
  motion=null
  host.classList.remove('acting');layer.hidden=true
  delete host.dataset.action;delete host.dataset.frame
  idle()
}
const frameList=id=>Array.from({length:id==='blink'?6:15},(_,i)=>id==='blink'?'./media/blink-'+(i+1)+'.webp':'./media/'+id+'/'+String(i+1).padStart(2,'0')+'.webp')
async function play(id,hold=false,button){
  const ticket=++serial
  finish();cancelAuto();setTarget(0,0)
  const b=button||buttons.find(btn=>btn.dataset.act===id)
  if(id!=='blink')lastAction=id
  motion={id,button:b,hold,start:null,current:0,frames:null}
  b?.classList.add('on','loading')
  b?.setAttribute('aria-busy','true')
  try{
    const frames=await Promise.all(frameList(id).map(src=>readImage(src,'high')))
    if(ticket!==serial||!motion)return
    b?.classList.remove('loading');b?.setAttribute('aria-busy','false')
    motion.frames=frames
    schedule()
  }catch(e){
    if(ticket!==serial)return
    finish()
    if(id!=='blink')notice(tr('error'))
  }
}
function interrupt(){
  if(motion){serial++;finish()}
}
function random(){
  const choices=buttons.map(b=>b.dataset.act).filter(id=>id!==lastAction)
  return choices[Math.floor(Math.random()*choices.length)]
}
function release(){
  if(motion?.hold){
    const [rise,stay]=gestures[motion.id]
    if(motion.start!==null&&performance.now()-motion.start>rise+stay)motion.start=performance.now()-rise-stay
    motion.hold=false
    schedule()
  }
  press=null
}
for(const b of [...buttons,$('random')]){
  b.oncontextmenu=e=>e.preventDefault()
  b.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    b.setPointerCapture(e.pointerId)
    press=e.pointerId
    play(b.dataset.act||random(),true,b)
  }
  b.onclick=e=>{if(e.detail===0)play(b.dataset.act||random(),false,b)}
  b.onpointerup=b.onlostpointercapture=b.onpointercancel=e=>{if(press===e.pointerId)release()}
}
const tracking=()=>consent.getAttribute('aria-checked')==='true'
function follow(enabled){
  consent.setAttribute('aria-checked',String(enabled))
  if(!motion){cancelAuto();setTarget(0,0);idle()}
}
consent.onclick=()=>follow(!tracking())
const studio=createStudio({readImage,notice,
  enter(){mode(false);interrupt();cancelAuto();grab=null;setTarget(0,0)},
  leave(){setTarget(0,0);idle()}
})
translate(language)
follow(!reduce.matches)
function sparks(u,v) {
  if(reduce.matches)return
  for(let i=0;i<6;i++){
    const s=document.createElement('span')
    const a=Math.PI*2*i/6+Math.random()*.58,d=50+Math.random()*65
    s.className='spark';s.textContent=i%3===0?'✧':i%3===1?'×':'✦'
    s.style.left=u+'px';s.style.top=v+'px'
    s.style.setProperty('--x',Math.cos(a)*d+'px')
    s.style.setProperty('--y',Math.sin(a)*d+'px')
    s.style.setProperty('--r',Math.floor(100*Math.random()-50)+'deg')
    if(i%2)s.style.color='#ff559f'
    $('sparks').append(s)
    setTimeout(()=>s.remove(),750)
  }
}
stage.onpointerdown=e=>{
  if(studio.active())return
  if(e.button!==0||!e.isPrimary)return
  interrupt();cancelAuto()
  const box=host.getBoundingClientRect()
  grab={id:e.pointerId,u:e.clientX,v:e.clientY,fromX:x,fromY:y,drag:false,box}
  stage.setPointerCapture(e.pointerId)
}
stage.onpointermove=e=>{
  if(studio.active())return
  if(grab&&grab.id===e.pointerId){
    const du=e.clientX-grab.u,dv=e.clientY-grab.v
    if(Math.hypot(du,dv)>5)grab.drag=true
    if(grab.drag){
      const scale=Math.min(stage.offsetWidth,grab.box.width)
      setTarget(grab.fromX+du/(scale*.3),grab.fromY+dv/(scale*.25))
    }
  }else if(!grab&&e.pointerType==='mouse'&&tracking()&&!motion&&!info.open){
    const b=host.getBoundingClientRect()
    cancelAuto()
    setTarget((e.clientX-stage.offsetWidth*.5)/(stage.offsetWidth*.45),(e.clientY-b.top-b.height*.43)/(.39*b.height))
    settle(1750)
  }
}
stage.onpointerup=e=>{
  if(studio.active())return
  if(!grab||grab.id!==e.pointerId)return
  const {box,drag}=grab
  grab=null
  if(drag){settle(940);return}
  const u=(e.clientX-box.left)/box.width,v=(e.clientY-box.top)/box.height
  const w=Math.abs(u-.5)
  const id=w<.24&&v<.3?'nod':w<.2&&v<.45?'wink':w<.19&&v<.53?'puff':w<.19&&v<.63?'smile':random()
  sparks(e.clientX,e.clientY)
  play(id)
}
stage.onpointercancel=stage.onlostpointercapture=e=>{
  if(grab&&e.pointerId===grab.id){grab=null;settle(130)}
}
stage.onpointerleave=()=>{if(!studio.active()&&!grab&&!motion)settle(190)}
stage.onclick=e=>{if(!studio.active()&&e.detail===0)play(random())}
for(const b of swatches)b.onclick=()=>{
  scene.dataset.ink=b.dataset.color
  for(const sw of swatches)sw.setAttribute('aria-pressed',String(sw===b))
}
function mode(on){
  if(on&&studio.active())studio.toggle(false)
  scene.classList.toggle('clean',on)
  for(const part of document.querySelectorAll('.ui'))part.inert=on
  focus.title=tr(on?'show':'hide')+' (H)'
  focus.setAttribute('aria-label',tr(on?'show':'hide'))
  focus.setAttribute('aria-pressed',String(on))
}
focus.onclick=()=>mode(!clean())
const isFull=()=>!!(document.fullscreenElement||document.webkitFullscreenElement)
function sync(){
  expand.setAttribute('aria-pressed',String(isFull()))
  expand.setAttribute('aria-label',tr(isFull()?'exitFullscreen':'fullscreen'))
  expand.title=expand.getAttribute('aria-label')+' (F)'
}
expand.hidden=!(document.fullscreenEnabled||document.webkitFullscreenEnabled)
expand.onclick=async()=>{
  try{
    const el=document.documentElement
    if(isFull())await (document.exitFullscreen||document.webkitExitFullscreen).call(document)
    else await (el.requestFullscreen||el.webkitRequestFullscreen).call(el)
    sync()
  }catch{notice(tr('noFull'))}
}
document.addEventListener('fullscreenchange',sync)
document.addEventListener('webkitfullscreenchange',sync)
$('about').onclick=()=>{interrupt();cancelAuto();setTarget(0,0);info.showModal()}
info.addEventListener('close',idle)
info.addEventListener('click',e=>{
  const b=info.getBoundingClientRect()
  if(e.target===info&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))info.close()
})
document.addEventListener('keydown',e=>{
  if(e.metaKey||e.altKey||e.ctrlKey||info.open||studio.keys(e)||e.target.tagName==='SELECT')return
  const key=e.key.toLowerCase()
  if(key.startsWith('arrow')){
    e.preventDefault();interrupt();cancelAuto()
    setTarget(tx+({arrowleft:-.4,arrowright:.4}[key]||0),ty+({arrowup:-.5,arrowdown:.5}[key]||0))
    settle(1500);return
  }
  if(e.repeat)return
  if(key==='h')mode(!clean())
  if(key==='f'&&!expand.hidden)expand.click()
  if(key==='r')play(random(),false,$('random'))
  if(key==='escape'){mode(false);interrupt();setTarget(0,0);idle()}
  if(/^[1-6]$/.test(key))play(buttons[Number(key)-1].dataset.act)
  if((key===' '||key==='enter')&&(e.target===stage||e.target===document.body)){
    e.preventDefault();play(random())
  }
})
window.addEventListener('blur',()=>{grab=null;release();if(!motion&&!studio.active())settle(10)})
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){release();interrupt();cancelAuto()}
  else{setTarget(0,0);idle()}
})
reduce.addEventListener('change',()=>{follow(!reduce.matches);idle()})
paint.start(refresh)
idle()
})()

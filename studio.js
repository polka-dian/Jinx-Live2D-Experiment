// The adjustment view composites changes between final rendered pictures.
// Only one camera and its expression sheet need to be resident for a pose.
function createStudio({readImage,notice,enter,leave}) {
  const $=id=>document.getElementById(id)
  const stage=$('stage'), scene=$('exhibit'), panel=$('studio'), bench=$('bench')
  const image=$('tuned'), ctx=image.getContext('2d',{willReadFrequently:true})
  const W=image.width, fine=$('fine'), playing=$('take'), bar=$('progress')
  const sheet=document.createElement('canvas')
  const sc=sheet.getContext('2d',{willReadFrequently:true})
  const controls=[
    ['turn','turn',-28,28,.125],['tilt','tilt',-18,18,.125],
    ['blink','blink',0,100,1],['jaw','jaw',0,100,1],
    ['left','left',0,100,1],['right','right',0,100,1],
    ['puff','cheeks',0,100,1]
  ]
  const state=Object.fromEntries(controls.map(([id])=>[id,0]))
  const pressed=id=>$(id).getAttribute('aria-pressed')==='true'
  const flip=(id,on)=>$(id).setAttribute('aria-pressed',String(on))
  const active=()=>!panel.hidden
  let current=null,aim='',selection=0,drag=null
  let gl,program,fields=null,paintFrame,cacheLine
  let animation=0,loadingTimer,scheduled=0
  const media=(mode,path)=>'./media/'+mode+'/'+path
  const bank=()=>pressed('hair')?'normal':'bare'
  const show=(el,yes)=>el.hidden=!yes
  // The local control board uses degrees and percentages in this order.
  for(const [id,key,min,max,step] of controls){
    const row=document.createElement('div')
    const label=document.createElement('label'),dial=document.createElement('input'),output=document.createElement('output')
    label.htmlFor=id;label.dataset.title=key;label.textContent=tr(key)
    output.id=id+'Value';output.htmlFor.add(id);output.setAttribute('aria-live','off')
    Object.assign(dial,{id,type:'range',min,max,step,value:0})
    dial.oninput=()=>{stop();state[id]=dial.valueAsNumber;update()}
    row.className=id==='puff'?'cheeks':''
    row.append(label,output,dial)
    $('dials').append(row)
  }
  for(let n=0;n<=100;n+=10){
    const b=document.createElement('button')
    b.textContent=String(n);b.value=n
    b.onclick=()=>{stop();state.puff=n;update()}
    $('stops').append(b)
  }
  function showValues(p){
    for(const [id] of controls){
      const value=p[id],isAngle=id==='turn'||id==='tilt'
      const dial=$(id)
      if(dial.valueAsNumber!==value)dial.value=value
      const val=(isAngle?Number(value.toFixed(3)):Math.round(value))+(isAngle?'°':'%')
      $(id+'Value').value=val
      dial.setAttribute('aria-valuetext',val)
      dial.style.setProperty('--pct',((value-Number(dial.min))*100/(Number(dial.max)-Number(dial.min)))+'%')
    }
    for(const b of $('stops').children)b.setAttribute('aria-pressed',String(Number(b.value)===p.puff))
    $('wire-note').hidden=!pressed('wire')
    bench.classList.toggle('magnify',pressed('zoom'))
  }
  function loading(on){
    clearTimeout(loadingTimer)
    if(!on){bar.hidden=true;return}
    if(bar.hidden)loadingTimer=setTimeout(()=>{bar.hidden=false;bar.textContent=tr('loading')},175)
  }
  function error(){
    loading(false);notice(tr('error'))
    bar.hidden=false;bar.textContent=''
    const b=document.createElement('button')
    b.textContent=tr('retry');b.onclick=()=>{bar.hidden=true;update()}
    bar.append(b)
  }
  function unpack(source,key,areas) {
    sheet.width=source.naturalWidth;sheet.height=source.naturalHeight
    sc.clearRect(0,0,sheet.width,sheet.height)
    sc.drawImage(source,0,0)
    const base=sc.getImageData(0,0,W,W)
    const layers=areas.map((a,k)=>{
      if(!a)return null
      const [x,y,w,h,ax,ay,cols]=a
      const samples=sheetData.levels[k].map((_,j)=>sc.getImageData(ax+(j%cols)*(w+4),ay+Math.floor(j/cols)*(h+4),w,h).data)
      return {x,y,w,h,samples}
    })
    sheet.width=sheet.height=1
    return {key,base,layers,result:ctx.createImageData(W,W)}
  }
  function patch(picture,k,strength,amount){
    if(strength<=0||amount<=0||!picture.layers[k])return
    const levels=sheetData.levels[k],{x,y,w,h,samples}=picture.layers[k]
    const upper=levels.findIndex(n=>n>=strength)
    const high=samples[upper],low=samples[upper-1]
    const start=levels[upper-1]||0
    const t=(strength-start)/(levels[upper]-start)
    const a=amount*(1-t),b=amount*t
    const data=picture.result.data,base=picture.base.data
    for(let v=0,j=0;v<h;v++){
      let u=((v+y)*W+x)*4
      for(let n=0;n<w;n++,j+=4,u+=4){
        const A=low&&low[j+3]>0?a:0,B=high[j+3]>0?b:0
        if(!A&&!B)continue
        for(let c=0;c<4;c++){
          const rest=base[u+c]
          data[u+c]+=(A?(low[j+c]-rest)*A:0)+(B?(high[j+c]-rest)*B:0)
        }
      }
    }
  }
  function composite(pic){
    pic.result.data.set(pic.base.data)
    const jaw=state.jaw*.01
    patch(pic,2,jaw,1)
    patch(pic,3,state.puff*.01,1-jaw)
    patch(pic,0,Math.max(state.left,state.blink)*.01,1)
    patch(pic,1,Math.max(state.right,state.blink)*.01,1)
    ctx.putImageData(pic.result,0,0)
    if(pressed('wire')&&cacheLine?.key===pic.key){
      ctx.save()
      ctx.globalCompositeOperation='source-atop';ctx.fillStyle='#01112636';ctx.fillRect(0,0,W,W)
      ctx.globalCompositeOperation='screen';ctx.globalAlpha=.74;ctx.drawImage(cacheLine.image,0,0)
      ctx.restore()
    }
  }
  function makeWarp(){
    if(location.protocol==='file:')return
    gl=fine.getContext('webgl',{depth:false,antialias:false,alpha:true,premultipliedAlpha:true,preserveDrawingBuffer:true})
    if(!gl)return
    program=gl.createProgram()
    function add(type,src){
      const obj=gl.createShader(type);gl.shaderSource(obj,src);gl.compileShader(obj)
      if(!gl.getShaderParameter(obj,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(obj))
      gl.attachShader(program,obj);gl.deleteShader(obj)
    }
    add(gl.VERTEX_SHADER,'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}')
    add(gl.FRAGMENT_SHADER,`precision highp float;
      uniform vec2 cell,stepBy;
      uniform sampler2D source,field;
      varying vec2 uv;
      vec2 project(vec2 p){
        vec2 q=(cell*vec2(2.,1.)+clamp(p,.007813,.992187))/vec2(34.,9.);
        vec2 u=texture2D(field,q).rg*255.-128.;
        vec2 v=texture2D(field,q+vec2(1./34.,0.)).rg*255.-128.;
        return uv-(stepBy.x*u+stepBy.y*v)/2560.;
      }
      void main(){gl_FragColor=texture2D(source,project(project(uv)));}`)
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    const buff=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,buff);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
    const p=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(p);gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0)
    function setup(unit,name){
      const tex=gl.createTexture()
      gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex)
      for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR)
      for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE)
      gl.uniform1i(gl.getUniformLocation(program,name),unit)
      return tex
    }
    setup(1,'field');setup(0,'source')
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE)
  }
  function warp(c,r,u,v){
    if(!gl||fields!==bank()||(!u&&!v)){fine.hidden=true;image.hidden=false;return}
    gl.activeTexture(gl.TEXTURE0)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
    gl.uniform2f(gl.getUniformLocation(program,'cell'),c,r)
    gl.uniform2f(gl.getUniformLocation(program,'stepBy'),u,v)
    gl.drawArrays(gl.TRIANGLES,0,3)
    image.hidden=true;fine.hidden=false
  }
  fine.addEventListener('webglcontextlost',e=>{e.preventDefault();gl=null;fine.hidden=true;image.hidden=false})
  fine.addEventListener('webglcontextrestored',()=>{fields=null;makeWarp();update()})
  async function loadField(mode){
    if(!gl||[mode,mode+' loading','unsupported'].includes(fields))return
    fields=mode+' loading'
    try{
      const f=await readImage(media(mode,'offsets.png'))
      if(fields!==mode+' loading'||!gl)return
      gl.activeTexture(gl.TEXTURE1);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,f)
      fields=mode;update()
    }catch{fields='unsupported'}
  }
  let busy=0,revision=0
  async function draw(){
    scheduled=0
    if(!active()||pressed('play'))return
    const u=8+state.turn/3.5,v=4-state.tilt/4.5,col=Math.round(u),row=Math.round(v),i=row*17+col
    const mode=bank(),key=mode+i
    loadField(mode)
    const wire=pressed('wire'),job=key+(wire?'w':'')
    if(current?.key===key&&(!wire||cacheLine?.key===key)){
      if(aim!==job){revision++;aim=job}
      composite(current)
      warp(col,row,u-col,v-row)
      bench.dataset.pose=job
      bench.dataset.state=JSON.stringify(state)
      show(bench,true);scene.classList.add('ready');loading(false)
      return
    }
    if(busy>=2||aim===job&&busy)return
    const seq=++revision
    aim=job;busy++
    loading(true)
    try {
      const [source,line]=await Promise.all([
        current?.key===key?null:readImage(media(mode,i+'.webp'),'high'),
        wire?readImage(media(mode,'line-'+i+'.webp'),'high'):null
      ])
      if(seq!==revision||!active()||pressed('play'))return
      if(source)current=unpack(source,key,sheetData[mode][i])
      if(line)cacheLine={key,image:line}
      update()
    }catch(e){
      if(seq===revision){aim='';error()}
    }finally{
      busy--
      if(active()&&!pressed('play')&&aim)update()
    }
  }
  function update(){
    if(!active()||pressed('play'))return
    showValues(state)
    if(!scheduled)scheduled=requestAnimationFrame(draw)
  }
  function stop(){
    if(!pressed('play'))return
    ++selection;cancelAnimationFrame(animation)
    flip('play',false);$('play').textContent=tr('play')
    playing.hidden=true;bench.classList.remove('playing')
    loading(false);update()
  }
  async function play(){
    if(pressed('play'))return stop()
    const mode=bank(),ticket=++selection
    flip('play',true);$('play').textContent=tr('stop')
    loading(true)
    const take=sheetData.take
    try{
      // Keep the complete take compressed and decode a short moving window.
      const frames=await Promise.all(take.frames.map((_,i)=>readImage(media(mode,'play-'+i+'.webp'),'auto',false)))
      const buffer=new Map()
      function warm(i){
        if(i>=frames.length||buffer.has(i))return
        const img=new Image();img.src=frames[i].src;buffer.set(i,img)
        return img.decode().catch(()=>{})
      }
      await Promise.all(Array.from({length:6},(_,n)=>warm(n)))
      if(ticket!==selection||!active())return
      loading(false)
      let first=null,index=-1
      const run=t=>{
        first??=t
        const n=Math.floor((t-first)*take.fps/1000)
        if(ticket!==selection||!active())return
        if(n>=frames.length){stop();return}
        if(index!==n){
          for(const key of buffer.keys())if(key<n)buffer.delete(key)
          for(let k=n;k<=n+6;k++)warm(k)
          index=n;playing.src=frames[n].src;playing.hidden=false
          bench.hidden=false;scene.classList.add('ready');bench.classList.add('playing')
          showValues(take.frames[n])
        }
        animation=requestAnimationFrame(run)
      }
      animation=requestAnimationFrame(run)
    }catch(e){if(ticket===selection){stop();error()}}
  }
  function reset(){
    stop();for(const key in state)state[key]=0
    flip('hair',true);flip('wire',false);flip('zoom',false)
    update()
  }
  function toggle(open){
    if(active()===open)return
    if(!open)stop()
    panel.hidden=!open;scene.classList.toggle('tuning',open)
    $('adjust').setAttribute('aria-expanded',String(open))
    $('actions').inert=open
    if(open){
      enter()
      if(!paintFrame){
        paintFrame=true
        try{makeWarp()}catch{gl=null}
      }
      update()
    }else{
      drag=null;aim='';revision++
      bench.hidden=true;scene.classList.remove('ready')
      loading(false);leave()
    }
  }
  $('adjust').onclick=()=>toggle(!active())
  $('back').onclick=()=>{toggle(false);$('adjust').focus()}
  $('reset').onclick=reset
  $('neutral').onclick=()=>{stop();state.puff=0;update()}
  $('play').onclick=play
  for(const id of ['hair','zoom','wire'])$(id).onclick=()=>{
    if(id!=='zoom')stop()
    flip(id,!pressed(id));bench.classList.toggle('magnify',pressed('zoom'));update()
  }
  stage.addEventListener('pointerdown',e=>{
    if(!active()||!e.isPrimary||e.button!==0)return
    stop();stage.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,u:state.turn,v:state.tilt}
  })
  stage.addEventListener('pointermove',e=>{
    if(!active()||!drag||drag.id!==e.pointerId)return
    const unit=80/Math.max(240,bench.offsetWidth)
    state.turn=Math.max(-28,Math.min(28,Math.round((drag.u+(e.clientX-drag.x)*unit)*8)/8))
    state.tilt=Math.max(-18,Math.min(18,Math.round((drag.v-(e.clientY-drag.y)*unit)*8)/8))
    update()
  })
  for(const event of ['pointercancel','lostpointercapture','pointerup'])stage.addEventListener(event,()=>drag=null)
  function keys(e){
    if(!active())return false
    if(e.key==='Escape'){toggle(false);return true}
    if(e.key.startsWith('Arrow')&&e.target.tagName!=='INPUT'&&e.target.tagName!=='SELECT'){
      e.preventDefault();stop()
      const k=e.key
      state.turn=Math.max(-28,Math.min(28,state.turn+(k==='ArrowLeft'?-3.5:k==='ArrowRight'?3.5:0)))
      state.tilt=Math.max(-18,Math.min(18,state.tilt+(k==='ArrowUp'?4.5:k==='ArrowDown'?-4.5:0)))
      update()
    }
    return true
  }
  return {active,keys,toggle}
}

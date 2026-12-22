// A pose grid made from flattened frames. Neighbour displacements align the
// eyes, silhouette and paint between samples. No character rig is loaded.
function makePainter(canvas, host, poster, readImage) {
  const neutral = 220, cols = 21, rows = 21
  const source = i => './media/view-' + i + '.webp'
  const ready = new Map([[neutral,poster]])
  const waiting = new Map()
  let want = [], high = new Set(), wake = 0
  let gl, program, atlas, lastKey='', changed=true, repaint=()=>{}
  const cache = new Map()
  const vertex = `
    attribute vec2 position;
    varying vec2 uv;
    void main(){
      uv=vec2(position.x*.5+.5,.5-position.y*.5);
      gl_Position=vec4(position,0.,1.);
    }`
  const fragment = `
    precision highp float;
    varying vec2 uv;
    uniform vec2 base, fraction;
    uniform sampler2D offsets, a, b, c, d;
    vec2 warp(vec2 p,vec2 corner) {
      vec2 region=(base+corner)*vec2(2.,1.);
      vec2 local=clamp(p,vec2(.00782),vec2(.99218));
      vec2 q=(region+local)/vec2(42.,21.);
      vec2 vx=texture2D(offsets,q).rg;
      vec2 vy=texture2D(offsets,q+vec2(1./42.,0.)).rg;
      vec2 t=corner-fraction;
      return uv+(t.x*(255.*vx-128.)+t.y*(255.*vy-128.))/5120.;
    }
    vec4 layer(sampler2D img,vec2 corner){
      vec2 p=warp(uv,corner);
      return texture2D(img,warp(p,corner));
    }
    void main(){
      vec4 top=mix(layer(a,vec2(0.)),layer(b,vec2(1.,0.)),fraction.x);
      vec4 bot=mix(layer(c,vec2(0.,1.)),layer(d,vec2(1.)),fraction.x);
      gl_FragColor=mix(top,bot,fraction.y);
    }`
  function shader(text,type) {
    const id=gl.createShader(type)
    gl.shaderSource(id,text)
    gl.compileShader(id)
    if(!gl.getShaderParameter(id,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(id))
    gl.attachShader(program,id)
    gl.deleteShader(id)
  }
  function put(frame,unit) {
    const tex=gl.createTexture()
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,unit!==4)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE)
    for(const f of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,f,gl.LINEAR)
    for(const w of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,w,gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,frame)
    return tex
  }
  // Queue only the newest target. Skip stale requests on long drags.
  function scheduleImages(){
    clearTimeout(wake)
    for(const i of want){
      if(waiting.size>=4)break
      if(ready.has(i)||waiting.has(i))continue
      get(i,high.has(i)?'high':'low')
    }
  }
  function get(i,priority='auto'){
    if(ready.has(i)||waiting.has(i))return
    const job=readImage(source(i),priority).then(img=>{
      ready.set(i,img)
      if(ready.size>17){
        const oldest=[...ready.keys()].find(k=>k!==neutral&&!cache.has(k)&&!high.has(k))
        if(oldest!==undefined)ready.delete(oldest)
      }
      if(want.includes(i))repaint()
    }).catch(()=>{want=want.filter(v=>v!==i)}).finally(()=>{
       waiting.delete(i)
       wake=setTimeout(scheduleImages,10)
    })
    waiting.set(i,job)
  }
  const pause = ms=>new Promise(res=>setTimeout(res,ms))
  function basic(){
    gl=null;atlas=null;cache.clear()
    host.classList.remove('live')
    host.dataset.renderer='frames'
    changed=true
    repaint()
  }
  async function init(){
    host.dataset.renderer='frames'
    try {
      if(location.protocol==='file:')return
      const flow=await readImage('./media/offsets.png')
      gl=canvas.getContext('webgl',{alpha:true,antialias:false,preserveDrawingBuffer:true,depth:false,premultipliedAlpha:true})
      if(!gl)return
      program=gl.createProgram()
      shader(vertex,gl.VERTEX_SHADER)
      shader(fragment,gl.FRAGMENT_SHADER)
      gl.linkProgram(program)
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
      gl.useProgram(program)
      const arr=gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER,arr)
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
      const loc=gl.getAttribLocation(program,'position')
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0)
      for(const [unit,key] of ['a','b','c','d','offsets'].entries())gl.uniform1i(gl.getUniformLocation(program,key),unit)
      atlas=put(flow,4)
      host.dataset.renderer='interpolated'
      changed=true
      repaint()
    } catch(e) {
      console.warn('Using individual portrait frames.',e)
      basic()
    }
  }
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();basic()})
  canvas.addEventListener('webglcontextrestored',init)
  function showFrame(i){
    const img=ready.get(i)
    if(!img||!img.naturalWidth)return
    const still=host.querySelector('#still')
    if(still.src!==img.src)still.src=img.src
    host.classList.remove('live')
    host.dataset.pose=String(i)
  }
  function use(i,unit) {
    let tex=cache.get(i)
    if(tex) {
      cache.delete(i)
      gl.activeTexture(gl.TEXTURE0+unit)
      gl.bindTexture(gl.TEXTURE_2D,tex)
    } else {
      tex=put(ready.get(i),unit)
    }
    cache.set(i,tex)
    if(cache.size>9){
      const k=cache.keys().next().value
      gl.deleteTexture(cache.get(k))
      cache.delete(k)
    }
  }
  function draw(x,y) {
    const X=Math.min(20,Math.max(0,10+10*x)),Y=Math.min(20,Math.max(0,10+10*y))
    const key=X.toFixed(3)+' '+Y.toFixed(3)
    if(key===lastKey&&!changed)return
    const l=Math.min(19,Math.floor(X)),t=Math.min(19,Math.floor(Y)),p=t*cols+l
    const ids=[p,p+1,p+cols,p+cols+1]
    const n=Math.round(Y)*cols+Math.round(X)

    const center=Math.abs(X-10)<.0005&&Math.abs(Y-10)<.0005
    if(!center) {
      const order=[...new Set([n,...ids])]
      high=new Set(order)
      want=order
      scheduleImages()
    }
    if(center){
      want=[];high.clear()
      showFrame(neutral)
      lastKey=key;changed=false
      return
    }
    if(gl&&atlas&&ids.every(i=>ready.get(i)?.naturalWidth)){
      try {
        ids.forEach(use)
        gl.uniform2f(gl.getUniformLocation(program,'base'),l,t)
        gl.uniform2f(gl.getUniformLocation(program,'fraction'),X-l,Y-t)
        gl.drawArrays(gl.TRIANGLES,0,3)
        host.classList.add('live')
        host.dataset.pose=String(n)
        lastKey=key;changed=false
      } catch(e){basic();showFrame(n)}
    }else{
      if(ready.has(n))showFrame(n)
      else{
        const dist=i=>(i%cols-X)**2+(Math.floor(i/cols)-Y)**2
        showFrame([...ready.keys()].sort((a,b)=>dist(a)-dist(b))[0])
      }
      changed=true
    }
  }
  function warm(x,y) {
    const cx=Math.round(10+10*x),cy=Math.round(10+10*y)
    const k=cy*cols+cx
    if(x||y){
      if(!ready.has(k)&&!waiting.has(k)&&waiting.size<4)get(k,'high')
    }else {
      want=[neutral-1,neutral+1,neutral-cols,neutral+cols]
      scheduleImages()
    }
  }
  async function start(update) {
    repaint=update
    await poster.decode().catch(()=>{})
    const copy=new Image()
    copy.src=source(neutral)
    await copy.decode().catch(()=>{})
    ready.set(neutral,copy)
    init()
    await pause(180)
    warm(0,0)
  }
  return {start,warm,draw}
}

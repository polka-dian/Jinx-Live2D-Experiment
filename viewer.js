"use strict";
const el = id => document.getElementById(id);
const canvas = el("view"), edges = el("edges"), surface = el("stage");
const language = el("language"), params = new URLSearchParams(location.search);
const fileMode = location.protocol === "file:";
const size = canvas.width, progress = document.querySelector("progress");
const controls = [
  ["turn",-28,28,.125], ["tilt",-18,18,.125], ["blink",0,100,1],
  ["jaw",0,100,1], ["left",0,100,1], ["right",0,100,1], ["puff",0,100,1]
];
const active = id => el(id).getAttribute("aria-pressed") === "true";
const flip = (id,on) => el(id).setAttribute("aria-pressed",String(on));
const val = id => el(id).valueAsNumber;
let model, gpu, cpu, drag, pending = 0, message = fileMode ? "local" : "loading";
const text = key => messages[language.value][key];

function initialLanguage(){
  let saved;
  try { saved = localStorage.getItem("portrait.locale") } catch {}
  const code = params.get("lang") || saved || navigator.language;
  if(/^zh/i.test(code)) return /hant|tw|hk|mo/i.test(code) ? "zh-Hant" : "zh-Hans";
  const base = code.split("-")[0].toLowerCase();
  return Object.hasOwn(messages,base) ? base : "en";
}
function showStatus(key, percent=0){
  message=key;
  el("message").textContent=text(key)+(key==="loading"?" "+percent+"%":"");
  progress.value=percent;
  progress.hidden=key!=="loading";
  el("retry").hidden=!progress.hidden;
  el("retry").textContent=text(fileMode?"choose":"retry");
}
function translate(){
  document.documentElement.lang=language.value;
  for(const [id] of controls)el(id+"Label").textContent=text(id);
  for(const id of ["hair","wire","zoom","reset"])el(id).firstElementChild.textContent=text(id);
  for(const id of ["stage","display","language","about","expand","close"]){
    const label=text(id==="expand" && active(id) ? "shrink":id);
    el(id).setAttribute("aria-label",label);
    if(["about","expand","close"].includes(id))el(id).title=label;
  }
  el("instruction").textContent=text("stage");
  el("terms").textContent=text("terms");
  showStatus(message,progress.value);
  schedule();
}
language.value=initialLanguage();
language.onchange=()=>{
  try { localStorage.setItem("portrait.locale",language.value) } catch {}
  if(params.has("lang")&&!fileMode){
    params.set("lang",language.value);
    history.replaceState(null,"","?"+params);
  }
  translate();
};
function schedule(){
  if(!pending)pending=requestAnimationFrame(render);
}
function render(){
  pending=0;
  for(const [id,min,max] of controls){
    const n=val(id), label=n+(min<0?"°":"%");
    el(id+"Value").value=label;
    el(id).setAttribute("aria-valuetext",label);
    el(id).style.setProperty("--pct",(n-min)*100/(max-min)+"%");
  }
  surface.classList.toggle("zoom",active("zoom"));
  if(!model)return;
  const pose={
    ParamAngleX:val("turn"), ParamAngleY:val("tilt"),
    ParamBlinkL:Math.max(val("blink"),val("left"))/100,
    ParamBlinkR:Math.max(val("blink"),val("right"))/100,
    ParamMouthOpen:val("jaw")/100, ParamCheekPuff:val("puff")/100,
    ParamHairOff:active("hair")?0:1
  };
  const wire=active("wire");
  if(gpu&&!wire){
    try{gpu.render(pose)}catch(error){console.warn(error);gpu=null}
  }
  canvas.hidden=!gpu||wire;
  edges.hidden=!canvas.hidden;
  if(canvas.hidden){
    cpu??=renderer(model,size);
    const frame=new ImageData(cpu.render(pose,false,wire),size,size);
    edges.getContext("2d").putImageData(frame,0,0);
  }
  surface.dataset.renderer=canvas.hidden?"CPU":"WebGL 2";
  el("kind").textContent=surface.dataset.renderer+" · "+model.meshes.length+" "+text("meshes");
  el("status").hidden=true;
}
for(const [id,min,max,step] of controls){
  const box=document.createElement("div"), input=document.createElement("input");
  const label=document.createElement("label"), output=document.createElement("output");
  label.id=id+"Label";label.htmlFor=id;
  output.id=id+"Value";output.htmlFor.add(id);output.setAttribute("aria-live","off");
  Object.assign(input,{id,type:"range",min,max,step,value:Number(params.get(id))||0,oninput:schedule});
  box.className="dial";box.append(label,output,input);
  el("controls").append(box);
}
for(const id of ["hair","wire","zoom"]){
  if(params.has(id))flip(id,params.get(id)!=="0");
  el(id).onclick=()=>{flip(id,!active(id));schedule()};
}
el("reset").onclick=()=>{
  for(const [id] of controls)el(id).value=0;
  flip("hair",true);flip("wire",false);flip("zoom",false);schedule();
};
surface.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary||e.target.closest("button"))return;
  surface.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,u:val("turn"),v:val("tilt")};
};
surface.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  const factor=80/Math.min(surface.clientWidth,surface.clientHeight);
  el("turn").value=drag.u+(e.clientX-drag.x)*factor;
  el("tilt").value=drag.v-(e.clientY-drag.y)*factor;
  schedule();
};
surface.onlostpointercapture=surface.onpointercancel=surface.onpointerup=()=>{drag=null};
document.addEventListener("keydown",e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||el("info").open||e.target.matches("input,select"))return;
  const move={ArrowLeft:["turn",-3.5],ArrowRight:["turn",3.5],ArrowUp:["tilt",4.5],ArrowDown:["tilt",-4.5]}[e.key];
  if(move){
    e.preventDefault();el(move[0]).value=val(move[0])+move[1];schedule();
  }
  if(e.key.toLowerCase()==="f"&&!e.repeat&&!el("expand").hidden)el("expand").click();
});
el("about").onclick=()=>el("info").showModal();
el("close").onclick=()=>el("info").close();
el("expand").hidden=!document.fullscreenEnabled;
el("expand").onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{el("expand").hidden=true}
};
document.onfullscreenchange=()=>{flip("expand",!!document.fullscreenElement);translate()};
function setupGPU(){
  try{gpu=gpuRenderer(canvas,model,size)}catch(error){console.warn(error);gpu=null}
  schedule();
}
canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();gpu=null;schedule()});
canvas.addEventListener("webglcontextrestored",setupGPU);

// The binary is one gzip stream. Decode directly into the native mesh buffers.
async function load(files){
  const controller=new AbortController();
  showStatus("loading");
  try{
    const read=async name=>{
      if(files){
        const file=Array.from(files).find(file=>file.name===name);
        if(!file)throw Error("Missing "+name);
        return new Response(file);
      }
      const r=await fetch("./data/"+name,{signal:controller.signal,mode:"same-origin",credentials:"omit"});
      if(!r.ok)throw Error(name+" HTTP "+r.status);
      return r;
    };
    const layout=await (await read("layout.json")).arrayBuffer();
    const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",layout));
    if(Array.from(hash,x=>x.toString(16).padStart(2,"0")).join("")!=="70e99d5a784c3516542f78158515d88098cd9ed6388b6981bfaed5503444a64c")
      throw Error("Unexpected model layout");
    const doc=JSON.parse(new TextDecoder().decode(layout));
    const binary=await read("rig.bin");
    let received=0;
    const stream=binary.body.pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TransformStream({
      transform(chunk,out){
        received+=chunk.length;
        if(received>doc.byteLength)throw Error("Oversized data");
        const pct=Math.floor(100*received/doc.byteLength);
        if(pct!==progress.value)showStatus("loading",pct);
        out.enqueue(chunk);
      }
    }));
    model=await decode(doc,stream);
    model.viewport=scale=>{
      for(const {xy} of model.meshes)for(let j=1;j<xy.length;j+=2)xy[j]+=stage.headroom*scale;
    };
    setupGPU();
  }catch(error){
    controller.abort();console.warn(error);showStatus("failed");
  }
}
el("retry").onclick=()=>{
  if(!fileMode){load();return}
  const input=document.createElement("input");
  input.type="file";input.multiple=true;input.accept=".json,.bin";
  input.onchange=()=>{if(input.files.length)load(input.files)};
  input.click();
};
translate();
if(!fileMode)load();

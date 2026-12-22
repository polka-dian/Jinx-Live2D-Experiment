// Native renderer from sculpt/inspector.html, sculpt/gpu.js and stream/portrait.mjs.
// The standalone viewer uses the original native Float32 pack, not inline HTML blocks.
"use strict";
// Read existing native keyforms without requantizing the geometry. Separate
// the padded image storage so WebGL can release its CPU copy after upload.
async function decode(doc,stream){
  const blocks=[];
  function reserve(Type,[offset,length]){
    const value=new Type(length);
    blocks.push({offset,end:offset+value.byteLength,bytes:new Uint8Array(value.buffer)});
    return value;
  }
  for(const grid of [...Object.values(doc.joints), ...doc.meshes]){
    grid.values = reserve(Float32Array,grid.values);
    grid.scratch = new Float64Array(grid.stride);
    if(grid.stride*grid.axes.reduce((n,a)=>n*a[1].length,1)!==grid.values.length)
      throw Error("Missing keyforms");
  }
  for(const m of doc.meshes){
    // The two tapered strands over the forehead are narrower than one
    // output pixel on a turn. Retain their coverage without thickening them.
    if(doc.sculptStage && m.name==="WispsBrow")m.subpixel=true;
    m.uv = reserve(Float32Array,m.uv);
    m.xy = new Float32Array(m.uv.length);
    m.indices = reserve(Uint16Array,m.indices);
    m.pixels = reserve(Uint8Array,m.pixels);
  }
  blocks.sort((a,b)=>a.offset-b.offset);
  let at=0,index=0;
  for(const item of blocks){
    if(item.offset!==Math.ceil(at/4)*4 || item.end>doc.byteLength)throw Error("Invalid model table");
    at=item.end;
  }
  if(at!==doc.byteLength)throw Error("Incorrect table size");
  at=0;
  const reader=stream.getReader();
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      const next=at+value.length;
      while(index<blocks.length && blocks[index].offset<next){
        const {offset,end,bytes}=blocks[index];
        const start=Math.max(at,offset);
        bytes.set(value.subarray(start-at,Math.min(end,next)-at),start-offset);
        if(end>next)break;
        index++;
      }
      at=next;
    }
  }finally{reader.releaseLock();}
  if(at!==doc.byteLength||index!==blocks.length)throw Error("Incomplete model. Rebuild the browser pack.");
  return doc;
}

const stage={width:1080,height:1220,span:1872,headroom:96};


// Form the Cartesian product of adjacent native slots, including nonuniform keys.
function evaluate(grid, pose) {
  let corners = [[0, 1]];
  for (const [id, keys] of grid.axes) {
    const value = pose[id], n = keys.length;
    let k = 0;
    while (k + 1 < n && value >= keys[k + 1]) k++;
    const t = k + 1 === n || value <= keys[k] ? 0 : (value - keys[k]) / (keys[k + 1] - keys[k]);
    const next = [];
    for (const [base, weight] of corners) {
      next.push([base * n + k, weight * (1 - t)]);
      if (t) next.push([base * n + k + 1, weight * t]);
    }
    corners = next;
  }
  const {values, stride, scratch} = grid;
  if (corners.length === 1) {
    const start = corners[0][0] * stride;
    return values.subarray(start, start + stride);
  }
  scratch.fill(0);
  for (const [slot, weight] of corners) {
    const start = slot * stride;
    for (let k = 0; k < stride; k++) scratch[k] += values[start + k] * weight;
  }
  return scratch;
}

// Packed leaf warps store row-major XY offsets after the fixed joint header.
function warpGrid(form) {
  const [x,y,angle,s,,nx,ny,ox,oy,w,h] = form;
  const cols = Math.round(nx), rows = Math.round(ny);
  if (!form.every(Number.isFinite) || cols < 1 || rows < 1 || w <= 0 || h <= 0 ||
      Math.max(Math.abs(nx-cols), Math.abs(ny-rows)) > 1e-5 ||
      Math.max(Math.abs(x), Math.abs(y), Math.abs(angle), Math.abs(s-1)) > 1e-6 ||
      form.length !== 11 + 2*(cols+1)*(rows+1)) throw Error("Invalid packed warp grid");
  const offsets = form.subarray(11);
  return {cols, rows, ox, oy, w, h, offsets, active:offsets.some(v => v !== 0)};
}

function warpOffset(d, i, j, u, v) {
  const top = d[i]*(1-u) + d[i+2]*u, bottom = d[j]*(1-u) + d[j+2]*u;
  return top*(1-v) + bottom*v;
}

function project(model, pose, scale, hideHair) {
  const transforms = new Map();
  const binding = model.poseBinding?.(pose);
  const sample = grid => evaluate(grid, binding?.parts.has(grid) ? binding.pose : pose);
  function transform(guid) {
    const joint = model.joints[guid];
    if (!joint) return [scale, 0, 0, scale, 0, 0, 1];
    if (!transforms.has(guid)) {
      const [a,b,c,d,e,f,alpha,warp] = transform(joint.parent);
      if (warp) throw Error("Packed warps must be leaf deformers");
      const form = sample(joint);
      if (form.length > 5) {
        const opacity = Math.abs(form[4]-1) < 1e-12 ? 1 : form[4];
        transforms.set(guid, [a,b,c,d,e,f,alpha*opacity,warpGrid(form)]);
      } else {
        const [x,y,angle,s,opacity] = form;
        const rad = angle * (Math.PI / 180), u = s * Math.cos(rad), v = s * Math.sin(rad);
        transforms.set(guid, [
          a*u + c*v, b*u + d*v, c*u - a*v, d*u - b*v,
          a*x + c*y + e, b*x + d*y + f, alpha*opacity
        ]);
      }
    }
    return transforms.get(guid);
  }
  for (const m of model.meshes) {
    const [a,b,c,d,e,f,alpha,warp] = transform(m.parent);
    const form = sample(m);
    m.form = form;
    m.opacity = hideHair && m.hair ? 0 : Math.min(1, alpha * form[0]);
    if (model.solo && !model.solo.has(m.name)) m.opacity = 0;
    for (let i = 0; i < m.xy.length; i += 2) {
      let x = form[i+7], y = form[i+8];
      if (warp?.active) {
        const {cols,rows,ox,oy,w,h,offsets} = warp;
        // Clamp only the lookup. Keep points outside the rectangle in place.
        const gx = Math.max(0, Math.min(cols, (x-ox)*cols/w));
        const gy = Math.max(0, Math.min(rows, (y-oy)*rows/h));
        const col = Math.min(cols-1, Math.floor(gx)), row = Math.min(rows-1, Math.floor(gy));
        const top = 2*(row*(cols+1)+col), bottom = top + 2*(cols+1);
        x += warpOffset(offsets, top, bottom, gx-col, gy-row);
        y += warpOffset(offsets, top+1, bottom+1, gx-col, gy-row);
      }
      m.xy[i] = a*x + c*y + e;
      m.xy[i+1] = b*x + d*y + f;
    }
  }
  model.viewport?.(scale);
}

// Match cubism/raster.c. Filter the four texels in premultiplied space, then
// apply multiply and screen before rounding the straight RGBA composite.
function draw(target, mesh, tag, mask, capture) {
  const {width, height, rgba, visited, wire} = target;
  const weights = mesh.name === "Bust" ? target.weights : null;
  const {xy, uv, indices, opacity, form, pixels, w, h} = mesh;
  const pitch = (w + 2) * 4;
  for (let k = 0; k < indices.length; k += 3) {
    const a = indices[k]*2, b = indices[k+1]*2, c = indices[k+2]*2;
    const ax = xy[a], ay = xy[a+1], bx = xy[b], by = xy[b+1], cx = xy[c], cy = xy[c+1];
    const area = (bx-ax)*(cy-ay) - (by-ay)*(cx-ax);
    if (Math.abs(area) < 1e-10) continue;
    // Interpolate wire coverage in the same triangles, before compositing.
    const ha = wire ? Math.abs(area) / Math.hypot(bx-cx,by-cy) : 0;
    const hb = wire ? Math.abs(area) / Math.hypot(ax-cx,ay-cy) : 0;
    const hc = wire ? Math.abs(area) / Math.hypot(ax-bx,ay-by) : 0;
    const left = Math.max(0, Math.floor(Math.min(ax,bx,cx)));
    const right = Math.min(width, Math.ceil(Math.max(ax,bx,cx)));
    const top = Math.max(0, Math.floor(Math.min(ay,by,cy)));
    const bottom = Math.min(height, Math.ceil(Math.max(ay,by,cy)));
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const p = y*width + x;
        if (visited[p] === tag || (mask && mask[p] === 0)) continue;
        const wa = ((cx-bx)*(y+.5-by) - (cy-by)*(x+.5-bx)) / area;
        const wb = ((ax-cx)*(y+.5-cy) - (ay-cy)*(x+.5-cx)) / area;
        const wc = 1 - wa - wb;
        if (wa < -1e-9 || wb < -1e-9 || wc < -1e-9) continue;
        visited[p] = tag;
        // Stored UVs already include the half-texel offset from Model.
        const u = wa*uv[a] + wb*uv[b] + wc*uv[c];
        const v = wa*uv[a+1] + wb*uv[b+1] + wc*uv[c+1];
        if (u <= -1 || v <= -1 || u >= w || v >= h) continue;
        const ix = Math.floor(u), iy = Math.floor(v);
        const dx = u-ix, dy = v-iy;
        const i = (iy+1)*pitch + (ix+1)*4, j = i + pitch;
        const o = mask ? opacity*mask[p] : opacity;
        const tl = (1-dx)*(1-dy)*pixels[i+3]*o, tr = dx*(1-dy)*pixels[i+7]*o;
        const bl = (1-dx)*dy*pixels[j+3]*o, br = dx*dy*pixels[j+7]*o;
        const alpha = tl + tr + bl + br;
        if (alpha <= 0) continue;
        if (capture) capture[p] = alpha / 255;
        const dst = 4*p, behind = rgba[dst+3] * (1 - alpha/255), total = alpha + behind;
        rgba[dst+3] = Math.floor(total + .5);
        if (!rgba[dst+3]) continue;
        const line = wire ? .72 * Math.max(0, Math.min(1, 1.1 - Math.min(wa*ha,wb*hb,wc*hc))) : 0;
        for (let t = 0; t < 3; t++) {
          let value = (tl*pixels[i+t] + tr*pixels[i+4+t] + bl*pixels[j+t] + br*pixels[j+4+t]) * form[t+1];
          value += form[t+4] * (255*alpha - value);
          // a, b, c are XY offsets. Each corresponding weight color has three channels.
          if (weights) value = alpha * (wa*weights[1.5*a+t] + wb*weights[1.5*b+t] + wc*weights[1.5*c+t]);
          if (line) value += line * (alpha * (t === 0 ? 99 : t === 1 ? 224 : 250) - value);
          rgba[dst+t] = Math.floor((value + rgba[dst+t]*behind) / total + .5);
        }
      }
    }
  }
}

function renderer(model, width) {
  const scale = width / model.size[0], height = Math.round(model.size[1] * scale);
  const rgba = new Uint8ClampedArray(width * height * 4);
  const visited = new Uint16Array(width * height);
  const target = {width, height, rgba, visited};
  const pool = [];
  function render(pose, hideHair = false, wire = false) {
    target.wire = wire;
    target.weights = model.showWeights ? model.influences.vertices : null;
    project(model, {...model.defaults, ...pose}, scale, hideHair);
    rgba.fill(0);
    visited.fill(0);
    const masks = new Map();
    let tag = 0;
    for (const mesh of model.meshes) {
      mesh.drawn = false;
      const clip = masks.get(mesh.clip);
      if (mesh.opacity > 0 && (!mesh.clip || clip)) {
        let capture;
        if (mesh.last) {
          capture = pool.pop() || new Float32Array(width * height);
          capture.fill(0);
          masks.set(mesh.guid, capture);
        }
        draw(target, mesh, ++tag, clip, capture);
        mesh.drawn = true;
      }
      if (clip && model.meshesById.get(mesh.clip).last === mesh.guid) {
        pool.push(clip);
        masks.delete(mesh.clip);
      }
    }
    return rgba;
  }
  model.meshesById = new Map(model.meshes.map(m => [m.guid, m]));
  return {width, height, render};
}

// Optional drag preview. All positions and material controls come from project().
function gpuRenderer(canvas, model, width) {
  const scale = width / model.size[0], height = Math.round(model.size[1] * scale);
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext("webgl2", {
    antialias: false, depth: false, stencil: true, premultipliedAlpha: true,
    failIfMajorPerformanceCaveat: true
  });
  if (!gl) return null;
  if (!gl.getContextAttributes()?.stencil) {
    throw new Error("Preview needs a stencil buffer");
  }
  const program = gl.createProgram();
  function shader(type, source) {
    const stage = gl.createShader(type);
    gl.shaderSource(stage, source);
    gl.compileShader(stage);
    gl.attachShader(program, stage);
    gl.deleteShader(stage);
  }
  shader(gl.VERTEX_SHADER, `#version 300 es
    layout(location=0) in vec2 position;
    layout(location=1) in vec2 uv;
    uniform vec2 dimensions;
    out vec2 texel;
    void main() {
      gl_Position = vec4((position / dimensions * 2.0 - 1.0) * vec2(1,-1), 0, 1);
      texel = uv + 1.0;
    }`);
  shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    uniform highp sampler2D source, mask;
    uniform vec3 multiply, screen;
    uniform float opacity;
    uniform int mode;
    uniform bool subpixel;
    in vec2 texel;
    out vec4 color;
    vec4 fetch(ivec2 index) {
      vec4 s = texelFetch(source, index, 0);
      return vec4(s.rgb * s.a, s.a);
    }
    vec4 filtered(vec2 position) {
      // The crop has a transparent outer texel. Premultiply before filtering
      // without quantizing faint hair tips into 8-bit premultiplied textures.
      vec2 p = clamp(position, vec2(0), vec2(textureSize(source,0) - 1));
      ivec2 i = min(ivec2(p), textureSize(source,0) - 2);
      vec2 f = p - vec2(i);
      return mix(mix(fetch(i), fetch(i + ivec2(1,0)), f.x),
                 mix(fetch(i + ivec2(0,1)), fetch(i + ivec2(1,1)), f.x), f.y);
    }
    void main() {
      vec4 s;
      if (subpixel) {
        // Integrate thin texture features over a screen pixel before tint
        // or masking. Derivatives follow the deformed surface in both axes.
        vec2 x = dFdx(texel) * 0.25, y = dFdy(texel) * 0.25;
        s = (filtered(texel-x-y) + filtered(texel+x-y) +
             filtered(texel-x+y) + filtered(texel+x+y)) * 0.25;
      } else {
        s = filtered(texel);
      }
      if (mode == 2) {
        color = vec4(s.a * opacity);
      } else {
        float clip = mode == 1 ? texelFetch(mask, ivec2(gl_FragCoord.xy), 0).r : 1.0;
        vec3 rgb = mix(s.rgb * multiply, vec3(s.a), screen);
        color = vec4(rgb, s.a) * (opacity * clip);
      }
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  gl.useProgram(program);
  const uniform = name => gl.getUniformLocation(program, name);
  const mode = uniform("mode"), opacity = uniform("opacity");
  const subpixel = uniform("subpixel");
  let sampling = false;
  const multiply = uniform("multiply"), screen = uniform("screen");
  gl.uniform2f(uniform("dimensions"), width, height);
  gl.uniform1i(uniform("mask"), 1);

  // Batch all dynamic positions into a single upload. Keep native UVs and
  // winding, including triangles that turn away from the viewer.
  const meshes = model.meshes;
  const xy = new Float32Array(meshes.reduce((n,m) => n + m.xy.length, 0));
  const uv = new Float32Array(xy.length);
  const indices = new Uint32Array(meshes.reduce((n,m) => n + m.indices.length, 0));
  function texture(format, w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    return tex;
  }
  let cursor = 0, index = 0;
  const layers = meshes.map((mesh, i) => {
    const {w,h,pixels} = mesh;
    const tex = texture(gl.RGBA8, w+2, h+2);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w+2, h+2, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const layer = {mesh, tex, cursor, offset: index*4, tag: i%255+1};
    uv.set(mesh.uv, cursor);
    for (const id of mesh.indices) indices[index++] = id + cursor/2;
    cursor += mesh.xy.length;
    return layer;
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  function attribute(id, data, usage) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.vertexAttribPointer(id, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(id);
  }
  attribute(1, uv, gl.STATIC_DRAW);
  attribute(0, xy.byteLength, gl.STREAM_DRAW);

  // Capture each unclipped source once, separately from the color buffer.
  // Stencil implements draw()'s first-triangle-wins rule on folded meshes.
  const masks = new Map(), framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  const stencil = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, stencil);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, width, height);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencil);
  function attach(tex) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  }
  const sources = layers.filter(({mesh}) => mesh.last);
  for (const {mesh} of sources) {
    const tex = texture(gl.R8, width, height);
    attach(tex);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("Cannot create preview masks");
    }
    masks.set(mesh.guid, tex);
  }
  gl.disable(gl.DITHER);
  gl.enable(gl.STENCIL_TEST);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  if (gl.getError() !== gl.NO_ERROR) throw new Error("Preview allocation failed");

  function bindMask(tex) {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.activeTexture(gl.TEXTURE0);
  }
  function paint({mesh, tex, tag, offset}, pass) {
    const f = mesh.form;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (sampling !== Boolean(mesh.subpixel)) {
      sampling = Boolean(mesh.subpixel);
      gl.uniform1i(subpixel, sampling ? 1 : 0);
    }
    gl.uniform1i(mode, pass);
    gl.uniform1f(opacity, mesh.opacity);
    gl.uniform3f(multiply, f[1], f[2], f[3]);
    gl.uniform3f(screen, f[4], f[5], f[6]);
    gl.stencilFunc(gl.NOTEQUAL, tag, 255);
    gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_INT, offset);
  }
  let first = true;
  function render(pose, hideHair = false) {
    if (gl.isContextLost()) throw new Error("Preview context lost");
    project(model, {...model.defaults, ...pose}, scale, hideHair);
    for (const {mesh, cursor} of layers) {
      if (mesh.opacity > 0) xy.set(mesh.xy, cursor);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, xy);
    // Never sample a texture attached to the active framebuffer.
    bindMask(layers[0].tex);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    for (const layer of sources) {
      attach(masks.get(layer.mesh.guid));
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      if (layer.mesh.opacity > 0) paint(layer, 2);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.BLEND);
    for (const layer of layers) {
      // Zero marks untouched pixels. Reuse the other 255 stencil values
      // without clearing the accumulated portrait or any mask texture.
      if (layer.tag === 1 && layer !== layers[0]) gl.clear(gl.STENCIL_BUFFER_BIT);
      const {mesh} = layer;
      if (mesh.opacity <= 0) continue;
      if (mesh.clip) bindMask(masks.get(mesh.clip));
      paint(layer, mesh.clip ? 1 : 0);
    }
    if (first && gl.getError() !== gl.NO_ERROR) throw new Error("Preview draw failed");
    first = false;
  }
  return {width, height, render};
}

"use strict";

const winterLooks = Object.freeze({
  fulg: { name: "Fulg" },
  brad: { name: "Brad" },
  stea: { name: "Stea" }
});

function winterDemo(canvas) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  const gradient = ctx.createLinearGradient(0, 0, 0, h);
  gradient.addColorStop(0, "#253851");
  gradient.addColorStop(.63, "#c8bbad");
  gradient.addColorStop(1, "#e5ded2");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#fff1bd";
  ctx.beginPath();
  ctx.arc(w * .47, h * .30, h * .113, 0, 2 * Math.PI);
  ctx.fill();
  let state = 43537;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < 250; i++) {
    ctx.fillStyle = i % 7 ? "#ecebdd82" : "#fff3cdd5";
    ctx.beginPath();
    ctx.arc(random() * w, random() * .74 * h, random() * 1.65 + .3, 0, 2 * Math.PI);
    ctx.fill();
  }
  const terrain = [[.57, "#918f94"], [.69, "#747d83"], [.84, "#e6dac4"]];
  for (const [level, fill] of terrain) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 9; x += 8) {
      ctx.lineTo(x, h * (level + Math.sin(x / (49 + level * 40)) * .055 + Math.sin(x / 17) * .014) + (random() - .5) * 5);
    }
    ctx.lineTo(w, h);
    ctx.fill();
  }
  for (let i = 0; i < 77; i++) {
    const x = random() * w;
    const height = 13 + random() * 67;
    const bottom = h * (.80 + .16 * random());
    ctx.fillStyle = i % 3 ? "#344a4b" : "#657471";
    for (let b = 0; b < 4; b++) {
      const top = bottom - height + b * height / 5;
      const width = height * (.15 + b * .046);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x + width, top + .51 * height);
      ctx.lineTo(x - width, top + .51 * height);
      ctx.fill();
    }
    ctx.fillRect(x - 1, bottom - 12, 2, 12);
  }
  ctx.fillStyle = "#61504d";
  ctx.fillRect(w * .535, h * .754, w * .079, h * .115);
  ctx.beginPath();
  ctx.moveTo(w * .522, h * .765);
  ctx.lineTo(w * .574, h * .681);
  ctx.lineTo(w * .627, h * .765);
  ctx.fill();
  ctx.fillStyle = "#fff0a8";
  ctx.fillRect(w * .546, h * .793, w * .016, h * .038);
  ctx.fillRect(w * .588, h * .793, w * .016, h * .038);
}

function createWinterPreview(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false });
  if (!gl) return null;
  const high = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision > 0;
  const precision = high ? "highp" : "mediump";
  const vertex = `
    attribute vec3 pos;
    attribute vec3 normal;
    attribute vec2 uv;
    uniform vec2 projection;
    uniform vec2 rotation;
    uniform float tilt;
    varying mediump vec3 vNormal;
    varying mediump vec3 vLocal;
    varying ${precision} vec2 vUV;
    void main() {
      float c=rotation.x,s=rotation.y,t=sin(tilt),k=cos(tilt);
      vec3 p=vec3(c*pos.x-s*pos.y,s*pos.x+c*pos.y,pos.z-67.5);
      gl_Position=vec4(p.x*projection.x,(k*p.z+t*p.y)*projection.y,(k*p.y-t*p.z)/170.0,1.0);
      vNormal=vec3(c*normal.x-s*normal.y,s*normal.x+c*normal.y,normal.z);
      vLocal=pos;
      vUV=uv;
    }`;
  const fragment = `
    precision ${precision} float;
    varying mediump vec3 vNormal;
    varying mediump vec3 vLocal;
    varying ${precision} vec2 vUV;
    uniform int surface;
    uniform bool lit;
    uniform sampler2D engraving;
    uniform sampler2D picture;
    uniform vec2 texel;
    uniform vec3 walls;
    uniform vec2 levels;
    float wall(vec2 uv) {
      vec3 rgb=texture2D(picture,vec2(fract(uv.x),clamp(uv.y,0.0,1.0))).rgb;
      float tone=clamp((dot(rgb,vec3(.2126,.7152,.0722))-.5)*levels.x+.5+levels.y,0.0,1.0);
      return tone<.5 ? mix(walls.z,walls.y,2.0*tone) : mix(walls.y,walls.x,2.0*tone-1.0);
    }
    void main() {
      vec3 n=normalize(vNormal);
      vec3 keyDir=normalize(vec3(-.44,-.7,.62));
      vec3 fillDir=normalize(vec3(.75,-.22,.44));
      vec3 result;
      if (surface==0) {
        float depth=wall(vUV);
        float side=(wall(vUV+vec2(texel.x,0.0))-wall(vUV-vec2(texel.x,0.0)))/(640.8*texel.x);
        float down=(wall(vUV+vec2(0.0,texel.y))-wall(vUV-vec2(0.0,texel.y)))/(240.0*texel.y);
        vec3 relief=normalize(n-clamp(side,-2.0,2.0)*vec3(-n.y,n.x,0.0)+vec3(0.0,0.0,clamp(down,-2.0,2.0)));
        float key=max(0.0,dot(relief,keyDir)), fill=max(0.0,dot(relief,fillDir));
        float facing=max(0.0,-n.y);
        // Effective transmission for diffuse white PLA viewed under a warm LED.
        float path=depth/(.86+.14*facing);
        float scattered=.18*exp(-.50*path)+.82*exp(-1.45*path);
        float sourceDistance=(vLocal.z-62.0)/90.0;
        float illumination=1.0/(1.0+sourceDistance*sourceDistance);
        float light=clamp((scattered-.158)/.248,0.0,1.0);
        light=pow(light,.90);
        float rim=smoothstep(0.0,3.0,min(vLocal.z-10.0,130.0-vLocal.z));
        result=lit ? mix(vec3(.30,.205,.135),vec3(1.0,.95,.81),light)*(.87+.09*key+.04*fill)*(.76+.24*illumination)*(.93+.07*rim)
                   : vec3(.90,.896,.88)*(.53+.45*key+.11*fill);
      } else {
        float key=max(0.0,dot(n,keyDir)), fill=max(0.0,dot(n,fillDir));
        result=vec3(.05,.053,.065)+vec3(.115,.12,.128)*(.85*key+.25*fill);
        if (surface==2) result*=1.0-.52*texture2D(engraving,vLocal.xy/84.0+.5).a;
      }
      gl_FragColor=vec4(result,1.0);
    }`;
  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const loc = Object.fromEntries(["projection","rotation","tilt","surface","lit","engraving","picture","texel","walls","levels"]
    .map(name => [name, gl.getUniformLocation(program, name)]));
  const input = ["pos","normal","uv"].map(name => gl.getAttribLocation(program, name));
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  const stamp = document.createElement("canvas");
  stamp.width = stamp.height = 256;
  function createTexture(unit) {
    gl.activeTexture(unit);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }
  const stampTexture = createTexture(gl.TEXTURE0);
  const photoTexture = createTexture(gl.TEXTURE1);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([210,210,210,255]));
  gl.uniform1i(loc.engraving,0);
  gl.uniform1i(loc.picture,1);

  function stampArt(model) {
    const c = stamp.getContext("2d");
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 256, 256);
    c.translate(128, 128);
    c.scale(3.05, 3.05);
    c.strokeStyle = "#fff";
    c.lineWidth = 2.2;
    c.lineCap = c.lineJoin = "round";
    c.beginPath();
    function line(x, y, a, b) { c.moveTo(x, y); c.lineTo(a, b); }
    if (model === "fulg") {
      for (let arm = 0; arm < 6; arm++) {
        c.save(); c.rotate(arm * Math.PI / 3);
        line(0, 0, 26, 0);
        for (const [x, width] of [[10, 4.5], [18, 6.3]]) {
          line(x, 0, x + width * .58, width); line(x, 0, x + width * .58, -width);
        }
        c.restore();
      }
    } else if (model === "brad") {
      const tree = [[0,-26],[12,-9],[6,-9],[17,4],[10,4],[21,18],[4,18],[4,25],[-4,25],[-4,18],[-21,18],[-10,4],[-17,4],[-6,-9],[-12,-9],[0,-26]];
      for (let i = 1; i < tree.length; i++) line(...tree[i - 1], ...tree[i]);
    } else {
      const star = Array.from({ length: 10 }, (_, i) => {
        const angle = -Math.PI / 2 + i * Math.PI / 5;
        const r = i % 2 ? 11 : 26;
        return [r * Math.cos(angle), r * Math.sin(angle)];
      });
      for (let i = 0; i < 10; i++) line(...star[i], ...star[(i + 1) % 10]);
    }
    c.stroke();
    c.beginPath(); c.lineWidth = 1.2; c.arc(0, 0, 35.6, 0, 2 * Math.PI); c.stroke();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, stampTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stamp);
  }

  function geometry(vertices, indices, surface, usage=gl.STATIC_DRAW) {
    const buffer = gl.createBuffer(), index = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices instanceof Float32Array ? vertices : new Float32Array(vertices), usage);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    return { buffer, index, count: indices.length, surface };
  }

  function bands(profile) {
    const vertices = [], indices = [], sides = 144;
    for (let ring = 0; ring < profile.length; ring++) {
      const [radius, z] = profile[ring];
      const before = profile[Math.max(0, ring - 1)], after = profile[Math.min(profile.length - 1, ring + 1)];
      const dr = after[0] - before[0], dz = after[1] - before[1], l = Math.hypot(dr, dz);
      for (let i = 0; i < sides; i++) {
        const angle = i * Math.PI * 2 / sides;
        const x = Math.cos(angle), y = Math.sin(angle);
        vertices.push(radius * x, radius * y, z, dz / l * x, dz / l * y, -dr / l, 0, 0);
        if (ring) {
          const a = i + (ring - 1) * sides, b = (i + 1) % sides + (ring - 1) * sides;
          indices.push(a,b,a+sides,b,b+sides,a+sides);
        }
      }
    }
    return geometry(vertices, indices, 1);
  }
  const base = bands([[52.95,0],[54.1,2.1],[55.1,4.7],[54.95,6],[54.3,7.8],[52.93,10]]);
  const opening = bands([[52.93,10],[32,10],[32,0],[52.95,0]]);
  const cap = bands([[54.8,130],[55.1,130.55],[55,131.4],[54.7,132.45],[54.1,134],[53.2,135.4]]);
  const diskVertices = [0,0,135.4,0,0,1,0,0], diskIndices = [];
  for (let i = 0; i < 144; i++) {
    const a = i * Math.PI / 72;
    diskVertices.push(53.2*Math.cos(a),53.2*Math.sin(a),135.4,0,0,1,0,0);
    diskIndices.push(0,1+i,1+(i+1)%144);
  }
  const top = geometry(diskVertices, diskIndices, 2);
  const columns=256, rows=96, stride=8;
  const meshData=new Float32Array((columns+1)*rows*stride);
  const indices=[];
  for (let r=0; r<rows; r++) {
    for (let c=0; c<=columns; c++) {
      const o=(r*(columns+1)+c)*stride;
      const angle=Math.PI/2+2*Math.PI*c/columns;
      meshData[o+2]=130-120*r/(rows-1);
      meshData[o+3]=Math.cos(angle);
      meshData[o+4]=Math.sin(angle);
      meshData[o+6]=c/columns;
      meshData[o+7]=r/(rows-1);
      if (r<rows-1 && c<columns) {
        const a=r*(columns+1)+c, b=a+columns+1;
        indices.push(a,b,a+1,a+1,b,b+1);
      }
    }
  }
  const outer=geometry(meshData,indices,0,gl.DYNAMIC_DRAW);
  const sample=document.createElement("canvas");
  sample.width=columns; sample.height=rows;
  const sampleCtx=sample.getContext("2d",{willReadFrequently:true});
  const tones=new Float32Array(columns*rows).fill(.5);
  const maxTextureSize=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let profile={minWall:.9,midWall:1.2,maxWall:1.45,contrast:1,brightness:0};
  let texelX=1/1068,texelY=1/401;
  let current="fulg", yaw=.1, tilt=.31, lit=true, pending=false;
  stampArt(current);
  let cssWidth=canvas.clientWidth, cssHeight=canvas.clientHeight;

  function render() {
    pending=false;
    if (!cssWidth || !cssHeight) return;
    const density=Math.min(window.devicePixelRatio || 1,3,Math.sqrt(2400000/(cssWidth*cssHeight)));
    const w=Math.max(1,Math.round(cssWidth*density)), h=Math.max(1,Math.round(cssHeight*density));
    if (canvas.width!==w || canvas.height!==h) {canvas.width=w; canvas.height=h;}
    gl.viewport(0,0,w,h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const fittedHeight=12+135.4*Math.abs(Math.cos(tilt))+110.2*Math.abs(Math.sin(tilt));
    const scale=Math.min(w/132,h/fittedHeight);
    gl.uniform2f(loc.projection,2*scale/w,2*scale/h);
    gl.uniform2f(loc.rotation,Math.cos(yaw),Math.sin(yaw));
    gl.uniform1f(loc.tilt,tilt);
    gl.uniform1i(loc.lit,lit?1:0);
    gl.uniform3f(loc.walls,profile.minWall,profile.midWall,profile.maxWall);
    gl.uniform2f(loc.levels,profile.contrast,profile.brightness);
    gl.uniform2f(loc.texel,texelX,texelY);
    for (const part of [base,opening,cap,top,outer]) {
      if (!part) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER,part.buffer);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,part.index);
      for (let i=0;i<input.length;i++) {
        gl.enableVertexAttribArray(input[i]);
        gl.vertexAttribPointer(input[i],i===2?2:3,gl.FLOAT,false,stride*4,i*12);
      }
      gl.uniform1i(loc.surface, part.surface);
      gl.drawElements(gl.TRIANGLES,part.count,gl.UNSIGNED_SHORT,0);
    }
  }
  function redraw() { if (!pending) { pending=true; requestAnimationFrame(render); } }
  function updateRadius() {
    const {minWall,midWall,maxWall,contrast,brightness}=profile;
    for (let r=0; r<rows; r++) {
      for (let c=0; c<=columns; c++) {
        const tone=Math.max(0,Math.min(1,(tones[r*columns+c%columns]-.5)*contrast+.5+brightness));
        const wall=tone<.5 ? maxWall+(midWall-maxWall)*tone*2 : midWall+(minWall-midWall)*(tone*2-1);
        const o=(r*(columns+1)+c)*stride;
        meshData[o]=(50+wall)*meshData[o+3];
        meshData[o+1]=(50+wall)*meshData[o+4];
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,outer.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,meshData);
  }

  function update(picture) {
    if (!picture.width || !picture.height) return;
    let source=picture;
    if (Math.max(picture.width,picture.height)>maxTextureSize) {
      const ratio=maxTextureSize/Math.max(picture.width,picture.height);
      source=document.createElement("canvas");
      source.width=Math.max(1,Math.round(picture.width*ratio));
      source.height=Math.max(1,Math.round(picture.height*ratio));
      source.getContext("2d").drawImage(picture,0,0,source.width,source.height);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,photoTexture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    texelX=Math.max(1/source.width,.18/320.4);
    texelY=Math.max(1/source.height,.18/120);
    sampleCtx.drawImage(source,0,0,columns,rows);
    const pixels=sampleCtx.getImageData(0,0,columns,rows).data;
    for (let i=0; i<tones.length; i++) {
      const p=i*4;
      tones[i]=(.2126*pixels[p]+.7152*pixels[p+1]+.0722*pixels[p+2])/255;
    }
    updateRadius();
    redraw();
  }

  let drag;
  canvas.addEventListener("pointerdown",event=>{
    if (event.button!==0 || drag) return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY};
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  canvas.addEventListener("pointermove",event=>{
    if (event.pointerId!==drag?.id) return;
    yaw+=(event.clientX-drag.x)*Math.PI*2/Math.max(180,cssWidth*.94);
    tilt=Math.max(-1.32,Math.min(1.4,tilt+(event.clientY-drag.y)*Math.PI/Math.max(200,cssHeight)));
    drag.x=event.clientX; drag.y=event.clientY; redraw();
  });
  function endDrag(event) {
    if (event.pointerId===drag?.id) drag=undefined;
  }
  canvas.addEventListener("pointerup",endDrag);
  canvas.addEventListener("pointercancel",endDrag);
  canvas.addEventListener("lostpointercapture",endDrag);
  canvas.addEventListener("keydown",event=>{
    if (event.key==="ArrowLeft") yaw-=.15;
    else if (event.key==="ArrowRight") yaw+=.15;
    else if (event.key==="ArrowUp") tilt=Math.min(1.4,tilt+.09);
    else if (event.key==="ArrowDown") tilt=Math.max(-1.32,tilt-.09);
    else return;
    event.preventDefault(); redraw();
  });
  new ResizeObserver(([entry])=>{
    cssWidth=entry.contentRect.width;
    cssHeight=entry.contentRect.height;
    redraw();
  }).observe(canvas);
  return {
    update,
    setProfile({minWall=.9,midWall=1.2,maxWall=2,contrast=1,brightness=0}={}) {
      if (![minWall,midWall,maxWall,contrast,brightness].every(Number.isFinite)) return;
      minWall=Math.max(.9,Math.min(1.5,minWall));
      maxWall=Math.max(minWall,Math.min(1.5,maxWall));
      midWall=Math.max(minWall,Math.min(maxWall,midWall));
      profile={minWall,midWall,maxWall,contrast,brightness};
      updateRadius(); redraw();
    },
    setModel(value) { current=value; stampArt(value); redraw(); },
    setLit(active) { lit=active; redraw(); },
    viewBase(active) { tilt=active?-1.26:.31; redraw(); },
    focus(fraction) { yaw=Math.PI-2*Math.PI*fraction; tilt=.31; redraw(); }
  };
}

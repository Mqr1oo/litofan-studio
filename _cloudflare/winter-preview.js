"use strict";

const winterLooks = Object.freeze({
  fulg: { name: "Fulg", trim: [0.26, 0.30, 0.30] },
  brad: { name: "Brad", trim: [0.16, 0.31, 0.23] },
  stea: { name: "Stea", trim: [0.44, 0.22, 0.17] }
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
  const vertex = `
    attribute vec3 pos;
    attribute vec3 normal;
    attribute float tone;
    uniform vec2 projection;
    uniform vec2 rotation;
    uniform float tilt;
    varying mediump vec3 vNormal;
    varying mediump vec3 vLocal;
    varying mediump float vTone;
    varying mediump float vFace;
    void main() {
      float c=rotation.x,s=rotation.y,t=sin(tilt),k=cos(tilt);
      vec3 p=vec3(c*pos.x-s*pos.y,s*pos.x+c*pos.y,pos.z-67.5);
      gl_Position=vec4(p.x*projection.x,(k*p.z+t*p.y)*projection.y,(k*p.y-t*p.z)/170.0,1.0);
      vNormal=vec3(c*normal.x-s*normal.y,s*normal.x+c*normal.y,normal.z);
      vLocal=pos;
      vFace=max(0.0,-p.y/max(1.0,length(p.xy)));
      vTone=tone;
    }`;
  const fragment = `
    precision mediump float;
    varying mediump vec3 vNormal;
    varying mediump vec3 vLocal;
    varying mediump float vTone;
    varying mediump float vFace;
    uniform int surface;
    uniform vec3 trim;
    uniform sampler2D engraving;
    void main() {
      vec3 n=normalize(vNormal);
      float key=max(0.0,dot(n,normalize(vec3(-.44,-.7,.62))));
      float fill=max(0.0,dot(n,normalize(vec3(.75,.11,.44))));
      vec3 result;
      if (surface==0) {
        float distanceToRim=min(vLocal.z-10.0,130.0-vLocal.z);
        float depth=.9+1.8*(1.0-vTone)+1.2*(1.0-smoothstep(0.0,7.2,distanceToRim));
        float light=pow(.45,.46*depth/(.69+.31*vFace));
        result=mix(vec3(.21,.135,.083),vec3(1.0,.925,.76),light)*(.85+.30*key+.12*fill);
      } else {
        result=trim*(.48+.85*key+.24*fill);
        if (surface==2) {
          float carved=texture2D(engraving,vLocal.xy/84.0+.5).a;
          result*=1.0-.52*carved;
        }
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
  const loc = Object.fromEntries(["projection","rotation","tilt","surface","trim","engraving"]
    .map(name => [name, gl.getUniformLocation(program, name)]));
  const input = ["pos","normal","tone"].map(name => gl.getAttribLocation(program, name));
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  const stamp = document.createElement("canvas");
  stamp.width = stamp.height = 256;
  const stampTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, stampTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(loc.engraving, 0);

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
    gl.bindTexture(gl.TEXTURE_2D, stampTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stamp);
  }

  function geometry(vertices, indices, surface) {
    const buffer = gl.createBuffer(), index = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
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
        vertices.push(radius * x, radius * y, z, dz / l * x, dz / l * y, -dr / l, 0);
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
  const diskVertices = [0,0,135.4,0,0,1,0], diskIndices = [];
  for (let i = 0; i < 144; i++) {
    const a = i * Math.PI / 72;
    diskVertices.push(53.2*Math.cos(a),53.2*Math.sin(a),135.4,0,0,1,0);
    diskIndices.push(0,1+i,1+(i+1)%144);
  }
  const top = geometry(diskVertices, diskIndices, 2);
  let outer, current = "fulg", yaw = .1, tilt = .31, pending;
  stampArt(current);

  function render() {
    pending = false;
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth*density));
    const h = Math.max(1, Math.round(canvas.clientHeight*density));
    if (canvas.width !== w || canvas.height !== h) { canvas.width=w; canvas.height=h; }
    gl.viewport(0,0,w,h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const scale = Math.min(w/145,h/160);
    gl.uniform2f(loc.projection,2*scale/w,2*scale/h);
    gl.uniform2f(loc.rotation,Math.cos(yaw),Math.sin(yaw));
    gl.uniform1f(loc.tilt,tilt);
    gl.uniform3fv(loc.trim,winterLooks[current].trim);
    for (const part of [base,opening,cap,top,outer]) {
      if (!part) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER,part.buffer);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,part.index);
      for (let i=0;i<input.length;i++) {
        gl.enableVertexAttribArray(input[i]);
        gl.vertexAttribPointer(input[i],i===2?1:3,gl.FLOAT,false,28,i*12);
      }
      gl.uniform1i(loc.surface, part.surface);
      gl.drawElements(gl.TRIANGLES,part.count,gl.UNSIGNED_SHORT,0);
    }
  }
  function redraw() { if (!pending) { pending=true; requestAnimationFrame(render); } }
  function update(picture) {
    const columns=288, rows=113, vertices=[], indices=[];
    const pixels=picture.getContext("2d").getImageData(0,0,picture.width,picture.height).data;
    const values=Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => {
      const x=Math.floor(c*picture.width/columns), y=Math.round(r*(picture.height-1)/(rows-1));
      const i=(y*picture.width+x)*4;
      const tone=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255;
      const radius=50.9+(1-tone)*1.8;
      const angle=Math.PI/2+c*2*Math.PI/columns;
      return [radius*Math.cos(angle),radius*Math.sin(angle),130-r*120/(rows-1),tone];
    }));
    for (let r=0;r<rows;r++) {
      for (let c=0;c<columns;c++) {
        const next=(c+1)%columns, previous=(c+columns-1)%columns;
        const a=values[r][previous],b=values[r][next],d=values[Math.min(rows-1,r+1)][c],e=values[Math.max(0,r-1)][c];
        const u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], v=[e[0]-d[0],e[1]-d[1],e[2]-d[2]];
        const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
        const [x,y,z,tone]=values[r][c], length=Math.hypot(...n);
        vertices.push(x,y,z,n[0]/length,n[1]/length,n[2]/length,tone);
        if (r<rows-1) {
          const a=r*columns+c,b=r*columns+next;
          indices.push(a,a+columns,b,b,a+columns,b+columns);
        }
      }
    }
    if (outer) { gl.deleteBuffer(outer.buffer); gl.deleteBuffer(outer.index); }
    outer=geometry(vertices,indices,0);
    redraw();
  }

  let drag;
  canvas.addEventListener("pointerdown",event=>{
    if (event.button!==0 || drag) return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove",event=>{
    if (event.pointerId!==drag?.id) return;
    yaw+=(event.clientX-drag.x)*.012;
    tilt=Math.max(-1.32,Math.min(1.4,tilt+(event.clientY-drag.y)*.009));
    drag.x=event.clientX; drag.y=event.clientY; redraw();
  });
  canvas.addEventListener("lostpointercapture",()=>{drag=undefined;});
  canvas.addEventListener("keydown",event=>{
    if (event.key==="ArrowLeft") yaw-=.15;
    else if (event.key==="ArrowRight") yaw+=.15;
    else if (event.key==="ArrowUp") tilt=Math.min(1.4,tilt+.09);
    else if (event.key==="ArrowDown") tilt=Math.max(-1.32,tilt-.09);
    else return;
    event.preventDefault(); redraw();
  });
  new ResizeObserver(redraw).observe(canvas);
  return {
    update,
    setModel(value) { current=value; stampArt(value); redraw(); },
    viewBase(active) { tilt=active?-1.26:.31; redraw(); },
    focus(fraction) { yaw=Math.PI-2*Math.PI*fraction; tilt=.31; redraw(); }
  };
}

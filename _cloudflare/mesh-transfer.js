"use strict";

const THREAD = Object.freeze({
  height: 120,
  bore: 50,
  pitch: 4.8,
  root: 48.55,
  depth: 1.35,
  clearance: 0.42,
  length: 6.6,
  band: 8
});

function threadRadius(angle, distance, male) {
  const { pitch, root, depth, clearance, length, band, bore } = THREAD;
  const position = distance / pitch - angle / (2 * Math.PI);
  const phase = Math.abs(position - Math.round(position)) * pitch;
  const turn = Math.max(0, Math.min(1, (1.90 - phase) / 1.52));
  const raw = root + depth * turn;
  if (male) return Math.min(raw - clearance, 48.25 + 0.88 * (length - distance));
  return Math.max(raw, bore - 0.90 * distance, bore - 0.90 * (band - distance));
}

function reliefRadius(gray, minWall, maxWall) {
  return THREAD.bore + maxWall - (maxWall - minWall) * gray / 255;
}

if (typeof module !== "undefined") module.exports = { THREAD, threadRadius, reliefRadius };

"use strict";

function buildShade({ columns, rows, luminance, minWall, maxWall }, progress) {
  const { height, band, bore } = THREAD;
  if (!Number.isFinite(minWall) || !Number.isFinite(maxWall) || minWall < 0.9 ||
      maxWall > 4 || maxWall - minWall < 0.29) throw new RangeError("Grosime de perete invalidă.");
  const tone = new Uint8Array(luminance);
  const innerSteps = Math.ceil(band / 0.20);
  const triangles = columns * (2 * (rows - 1 + 2 * innerSteps + 1) + 4);
  const buffer = new ArrayBuffer(84 + triangles * 50);
  new Uint8Array(buffer).set(new TextEncoder().encode("Litofan Studio LS100x4.8 - shade, millimeters"));
  const stl = new DataView(buffer);
  stl.setUint32(80, triangles, true);
  let offset = 84;

  function facet(a, b, c) {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const length = Math.hypot(nx, ny, nz);
    stl.setFloat32(offset, nx / length, true);
    stl.setFloat32(offset + 4, ny / length, true);
    stl.setFloat32(offset + 8, nz / length, true);
    for (let i = 0; i < 3; i++) {
      stl.setFloat32(offset + 12 + i * 4, a[i], true);
      stl.setFloat32(offset + 24 + i * 4, b[i], true);
      stl.setFloat32(offset + 36 + i * 4, c[i], true);
    }
    offset += 50;
  }

  const circle = Array.from({ length: columns }, (_, column) => {
    const angle = Math.PI / 2 + column * 2 * Math.PI / columns;
    return [Math.cos(angle), Math.sin(angle), angle];
  });
  function innerRing(z) {
    const top = z > height / 2;
    const distance = top ? height - z : z;
    return circle.map(([x, y, angle]) => {
      const radius = distance < band ? threadRadius(top ? -angle : angle, distance, false) : bore;
      return [x * radius, y * radius, z];
    });
  }
  const priorRadii = new Float64Array(columns);
  function outerRing(row) {
    const step = height / (rows - 1);
    const z = height * (rows - 1 - row) / (rows - 1);
    return circle.map(([x, y], column) => {
      const wanted = reliefRadius(tone[row * columns + column], minWall, maxWall);
      const radius = Math.max(wanted, priorRadii[column] - step * 0.999);
      priorRadii[column] = radius;
      return [x * radius, y * radius, z];
    });
  }

  const outerTop = outerRing(0);
  let previous = outerTop;
  for (let row = 1; row < rows; row++) {
    const ring = outerRing(row);
    for (let c = 0; c < columns; c++) {
      const n = (c + 1) % columns;
      facet(previous[c], ring[c], previous[n]);
      facet(previous[n], ring[c], ring[n]);
    }
    previous = ring;
    if (row % 25 === 0) progress(Math.round(row / rows * 97));
  }

  const outerBottom = previous;
  const innerTop = innerRing(height);
  let innerAbove = innerTop;
  const section = band / innerSteps;
  for (let ring = 1; ring <= 2 * innerSteps + 1; ring++) {
    const z = ring <= innerSteps ? height - section * ring : band - section * (ring - innerSteps - 1);
    const innerBelow = innerRing(Math.max(0, z));
    for (let c = 0; c < columns; c++) {
      const n = (c + 1) % columns;
      facet(innerAbove[c], innerAbove[n], innerBelow[c]);
      facet(innerAbove[n], innerBelow[n], innerBelow[c]);
    }
    innerAbove = innerBelow;
  }
  const innerBottom = innerAbove;
  for (let c = 0; c < columns; c++) {
    const n = (c + 1) % columns;
    facet(outerTop[c], outerTop[n], innerTop[c]);
    facet(outerTop[n], innerTop[n], innerTop[c]);
    facet(outerBottom[c], innerBottom[c], outerBottom[n]);
    facet(outerBottom[n], innerBottom[c], innerBottom[n]);
  }
  if (offset !== buffer.byteLength) throw new Error("Număr de fețe STL incorect.");
  return buffer;
}

function shadeWorker() {
  self.onmessage = ({ data }) => {
    const stl = buildShade(data, progress => self.postMessage({ progress }));
    self.postMessage({ stl }, [stl]);
  };
}

"use strict";

const meshProfiles=new Map([
  [201,"900x338"],
  [202,"720x270"]
]);
const lightWall=.9, middleWall=1.2, darkWall=1.45;
const uploadLimit=36*1024*1024;
const headerPrefix="Litofan Studio STL v1 ";

function meshDimensions(key) {
  const [columns,rows]=meshProfiles.get(key).split("x").map(Number);
  const triangles=columns*(2*(rows+2*Math.ceil(THREAD.band/.2))+4);
  return {columns,rows,triangles,bytes:84+50*triangles};
}

function photoTone(pixels,width,height,columns,rows) {
  const tone=new Uint8Array(columns*rows);
  const step=Math.floor(255*THREAD.height/(rows-1)/(darkWall-lightWall));
  for(let row=0;row<rows;row++) {
    const y=Math.round(row*(height-1)/(rows-1));
    for(let column=0;column<columns;column++) {
      const x=Math.floor(column*width/columns);
      const i=row*columns+column, offset=4*(y*width+x);
      const gray=(.2126*pixels[offset]+.7152*pixels[offset+1]+.0722*pixels[offset+2])/255;
      const wall=gray<.5 ? darkWall+2*(middleWall-darkWall)*gray : middleWall+(lightWall-middleWall)*(2*gray-1);
      const value=Math.round(255*(darkWall-wall)/(darkWall-lightWall));
      tone[i]=row?Math.min(value,tone[i-columns]+step):value;
    }
  }
  return tone;
}

async function encodeMesh(pixels,width,height) {
  for(const key of meshProfiles.keys()) {
    const {columns,rows}=meshDimensions(key);
    const tone=photoTone(new Uint8ClampedArray(pixels),width,height,columns,rows);
    const binary=buildShade({columns,rows,minWall:lightWall,maxWall:darkWall,luminance:tone.buffer},
      progress=>postMessage({progress}));
    const header=new Uint8Array(binary,0,80);
    header.fill(0);
    header.set(new TextEncoder().encode(headerPrefix+meshProfiles.get(key)));
    postMessage({progress:98});
    const compressed=new Blob([binary]).stream().pipeThrough(new CompressionStream("gzip"));
    const data=await new Response(compressed).arrayBuffer();
    if(data.byteLength<=uploadLimit) return new Blob([data],{type:"application/gzip"});
  }
  throw Error("Modelul depășește limita de încărcare.");
}

async function openMesh(compressed) {
  if(!(compressed instanceof Blob)||compressed.size<84||compressed.size>uploadLimit) throw Error("Fișierul comenzii este invalid.");
  const reader=compressed.stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const buffer=new Uint8Array(meshDimensions(201).bytes);
  let total=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if(done) break;
      if(total+value.length>buffer.length) throw Error("Modelul STL depășește dimensiunea așteptată.");
      buffer.set(value,total);
      total+=value.length;
    }
  } catch(error) {
    await reader.cancel().catch(()=>{});
    throw error;
  } finally { reader.releaseLock(); }
  const header=new TextDecoder().decode(buffer.subarray(0,80)).replace(/\0.*$/s,"");
  const key=[...meshProfiles].find(([,size])=>header===headerPrefix+size)?.[0];
  if(!key) throw Error("Versiunea modelului STL nu este acceptată.");
  const {columns,rows,triangles,bytes}=meshDimensions(key);
  const mesh=new DataView(buffer.buffer);
  if(total!==bytes||mesh.getUint32(80,true)!==triangles) throw Error("Modelul STL este incomplet.");
  const pixels=new Uint8ClampedArray(columns*rows*4);
  for(let row=0;row<rows;row++) {
    const slice=Math.max(0,row-1)*columns*100+84;
    const corner=row===0?12:24;
    const height=THREAD.height*(rows-1-row)/(rows-1);
    for(let column=0;column<columns;column++) {
      const point=slice+column*100+corner;
      const radius=Math.hypot(mesh.getFloat32(point,true),mesh.getFloat32(point+4,true));
      const z=mesh.getFloat32(point+8,true);
      if(!(radius>=THREAD.bore+lightWall-.001&&radius<=THREAD.bore+darkWall+.001&&Math.abs(z-height)<.001)) {
        throw Error("Suprafața modelului STL este invalidă.");
      }
      const wall=radius-THREAD.bore;
      const gray=wall>=middleWall ? (darkWall-wall)/(2*(darkWall-middleWall)) :
        .5+(middleWall-wall)/(2*(middleWall-lightWall));
      const ink=Math.round(gray*255), mark=4*(row*columns+column);
      pixels[mark]=pixels[mark+1]=pixels[mark+2]=ink;
      pixels[mark+3]=255;
    }
  }
  return new ImageData(pixels,columns,rows);
}

self.onmessage=async({data})=>{
  try {
    if(data.file) return postMessage({image:await openMesh(data.file)});
    postMessage({file:await encodeMesh(data.pixels,data.width,data.height)});
  } catch(error) {
    postMessage({error:error.message||"Modelul STL nu s-a putut pregăti."});
  }
};

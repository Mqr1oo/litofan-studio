"use strict";

const VIEW_PARTS = {
  assembly: { bottom: 0, top: 135.4, fit: 158 },
  shade: { bottom: 10, top: 130, fit: 147 },
  cap: { bottom: 120.4, top: 135.4, fit: 126 },
  base: { bottom: 0, top: 19.6, fit: 126 }
};

function createViewer(canvas, baseBytes, capBytes) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false, stencil: true });
  if (!gl) return null;
  const stencilAvailable = gl.getContextAttributes().stencil;

  const vertexSource = `
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 uv;
    uniform vec2 projection;
    uniform vec2 rotation;
    uniform float tilt;
    uniform float focus;
    varying mediump vec3 orientation;
    varying mediump vec2 imageUV;
    varying mediump vec3 point;
    varying mediump vec3 partPoint;
    void main() {
      float c = rotation.x, s = rotation.y;
      vec3 p = vec3(c * position.x - s * position.y, s * position.x + c * position.y, position.z - focus);
      float k = cos(tilt), t = sin(tilt);
      gl_Position = vec4(p.x * projection.x, (k * p.z + t * p.y) * projection.y, (k * p.y - t * p.z) / 160.0, 1.0);
      orientation = vec3(c * normal.x - s * normal.y, s * normal.x + c * normal.y, normal.z);
      imageUV = uv;
      point = p;
      partPoint = position;
    }`;
  const fragmentSource = `
    precision mediump float;
    uniform sampler2D image;
    uniform sampler2D original;
    uniform int surface;
    uniform int mode;
    uniform vec2 wallLimits;
    uniform float transmissionAtOne;
    uniform bool clipping;
    uniform vec4 cutPlane;
    varying mediump vec3 orientation;
    varying mediump vec2 imageUV;
    varying mediump vec3 point;
    varying mediump vec3 partPoint;
    void main() {
      if (clipping && dot(cutPlane.xyz, partPoint) > cutPlane.w) discard;
      if (surface == 5) {
        gl_FragColor = vec4(1.0, 0.63, 0.42, 1.0);
        return;
      }
      vec3 n = normalize(orientation);
      float key = max(0.0, dot(n, normalize(vec3(-0.54, -0.62, 0.70))));
      float fill = max(0.0, dot(n, normalize(vec3(0.68, 0.33, 0.45))));
      if (mode == 3) {
        float bounce = max(0.0, dot(n, normalize(vec3(0.15, -0.7, -0.58))));
        vec3 clay = surface == 4 ? vec3(0.91, 0.90, 0.87) : vec3(0.76, 0.75, 0.73);
        gl_FragColor = vec4(clay * (0.36 + 0.59 * key + 0.19 * fill + 0.10 * bounce), 1.0);
        return;
      }
      if (mode == 0 && surface == 6) {
        float radialFacing = max(0.0, -point.y / max(1.0, length(point.xy)));
        float endDistance = min(partPoint.z - 10.0, 130.0 - partPoint.z);
        float sleeve = 1.0 - smoothstep(0.0, 10.5, endDistance);
        float thickness = max(0.5, length(partPoint.xy) - 50.0);
        float path = (thickness + 1.85 * sleeve) / (0.72 + 0.28 * radialFacing);
        float glow = pow(pow(transmissionAtOne, path), 0.46);
        vec3 ivory = mix(vec3(0.16, 0.117, 0.09), vec3(1.0, 0.94, 0.80), glow);
        float shape = 0.80 + 0.24 * key + 0.14 * fill + 0.08 * max(0.0, -n.y);
        gl_FragColor = vec4(ivory * shape, 1.0);
        return;
      }
      float tone = texture2D(image, imageUV).r;
      float printLines = 0.99 + 0.012 * cos(point.z * 11.5);
      vec3 color;
      if (surface == 0) {
        float directional = 0.65 + 0.27 * key + 0.12 * fill;
        color = vec3(0.70, 0.64, 0.58) * directional;
        if (mode == 0) {
          float thickness = mix(wallLimits.y, wallLimits.x, tone);
          float endDistance = 120.0 * min(imageUV.y, 1.0 - imageUV.y);
          float sleeve = 1.0 - smoothstep(0.0, 10.5, endDistance);
          float apparent = (thickness + 1.85 * sleeve) / (0.72 + 0.28 * max(0.0, -n.y));
          float transmission = pow(transmissionAtOne, apparent);
          float lightness = pow(transmission, 0.46) * (0.90 + 0.10 * key);
          color = mix(vec3(0.149, 0.094, 0.071), vec3(1.0, 0.86, 0.66), lightness);
          color *= (0.86 + 0.14 * max(0.0, -n.y));
        } else if (mode == 1) {
          color = texture2D(original, imageUV).rgb * (0.79 + 0.21 * max(0.0, -n.y));
        } else {
          color *= 0.91 + 0.09 * tone;
        }
      } else if (surface == 1) {
        color = mode == 0 ? vec3(0.53, 0.30, 0.17) : vec3(0.37, 0.32, 0.29);
        color *= 0.60 + 0.35 * key + 0.20 * fill;
      } else if (surface == 2) {
        color = mode == 0 ? vec3(0.88, 0.68, 0.49) : vec3(0.66, 0.60, 0.54);
        color *= 0.65 + 0.42 * key;
      } else {
        vec3 body = mode == 0 ? vec3(0.24, 0.205, 0.19) : vec3(0.50, 0.46, 0.41);
        color = body * (0.40 + 0.53 * key + 0.15 * fill);
      }
      gl_FragColor = vec4(color * printLines, 1.0);
    }`;

  function shader(type, source) {
    const result = gl.createShader(type);
    gl.shaderSource(result, source);
    gl.compileShader(result);
    if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(result));
    return result;
  }

  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const locations = Object.fromEntries(["projection", "rotation", "tilt", "focus", "image", "original", "surface", "mode", "wallLimits",
    "transmissionAtOne", "clipping", "cutPlane"]
    .map(name => [name, gl.getUniformLocation(program, name)]));
  const inputs = ["position", "normal", "uv"].map(name => gl.getAttribLocation(program, name));
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  function makeTexture(unit, uniform) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(uniform, unit);
  }
  makeTexture(0, locations.image);
  makeTexture(1, locations.original);

  function mesh(vertices, material) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    return { buffer, count: vertices.length / 8, material };
  }

  function readStl(bytes, height, flipped, material) {
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const facets = data.getUint32(80, true);
    const bytesPerVertex = 16;
    const packed = new ArrayBuffer(facets * 3 * bytesPerVertex);
    const positions = new Float32Array(packed);
    const normals = new Int8Array(packed);
    const sign = flipped ? -1 : 1;
    for (let facet = 0; facet < facets; facet++) {
      const start = 84 + facet * 50;
      const nx = Math.round(data.getFloat32(start, true) * 127);
      const ny = Math.round(sign * data.getFloat32(start + 4, true) * 127);
      const nz = Math.round(sign * data.getFloat32(start + 8, true) * 127);
      for (let p = 0; p < 3; p++) {
        const source = start + 12 + p * 12;
        const target = facet * 3 + p;
        positions[target * 4] = data.getFloat32(source, true);
        positions[target * 4 + 1] = sign * data.getFloat32(source + 4, true);
        positions[target * 4 + 2] = height + sign * data.getFloat32(source + 8, true);
        const n = target * bytesPerVertex + 12;
        normals[n] = nx;
        normals[n + 1] = ny;
        normals[n + 2] = nz;
      }
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, packed, gl.STATIC_DRAW);
    return { buffer, count: facets * 3, material, packed: true };
  }
  const base = readStl(baseBytes, 0, false, 3);
  const cap = readStl(capBytes, VIEW_PARTS.cap.top, true, 3);
  let exactShade;
  let exactOuterCount = 0;
  let shade = [];
  let minWall = 0.9, maxWall = 2.7;
  let yaw = 0.10;
  let tilt = 0.29;
  let zoom = 1;
  let mode = 0;
  let part = "assembly";
  let slice = null;
  let plane;
  let transmission = 0.45;
  let pending = false;

  function draw(layer) {
    const [position, normal, uv] = inputs;
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.buffer);
    gl.enableVertexAttribArray(position);
    gl.enableVertexAttribArray(normal);
    if (layer.packed) {
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 16, 0);
      gl.vertexAttribPointer(normal, 3, gl.BYTE, true, 16, 12);
      gl.disableVertexAttribArray(uv);
      gl.vertexAttrib2f(uv, 0, 0);
    } else {
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 32, 0);
      gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(uv);
      gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 32, 24);
    }
    gl.uniform1i(locations.surface, layer.material);
    gl.drawArrays(gl.TRIANGLES, layer.start || 0, layer.count);
  }

  function drawSection(layers) {
    const { axis, offset, sign } = slice;
    gl.uniform4f(locations.cutPlane, axis === 0 ? sign : 0, axis === 1 ? sign : 0,
      axis === 2 ? sign : 0, offset * sign);
    if (stencilAvailable) {
      // Record the parity of the solid surfaces between the camera and the cut plane.
      gl.colorMask(false, false, false, false);
      draw(plane);
      gl.depthMask(false);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.ALWAYS, 0, 1);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      layers.forEach(draw);
      gl.disable(gl.STENCIL_TEST);
      gl.depthMask(true);
      gl.colorMask(true, true, true, true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    gl.uniform1i(locations.clipping, 1);
    layers.forEach(draw);
    gl.uniform1i(locations.clipping, 0);
    if (stencilAvailable) {
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 1, 1);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      gl.depthFunc(gl.LEQUAL);
      draw(plane);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.STENCIL_TEST);
    }
  }

  function render() {
    pending = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const selected = mode === 3 ? part : "assembly";
    const framing = VIEW_PARTS[selected];
    const scale = Math.min(width / 146, height / framing.fit) * zoom;
    gl.uniform2f(locations.projection, scale * 2 / width, scale * 2 / height);
    gl.uniform2f(locations.rotation, Math.cos(yaw), Math.sin(yaw));
    gl.uniform1f(locations.tilt, tilt);
    gl.uniform1f(locations.focus, (framing.top + framing.bottom) / 2);
    gl.uniform1i(locations.mode, mode);
    gl.uniform1f(locations.transmissionAtOne, transmission);
    gl.uniform2f(locations.wallLimits, minWall, maxWall);

    gl.uniform1i(locations.clipping, 0);
    const stock = exactShade ? [exactShade] : [];
    const glowing = exactShade ? [
      { ...exactShade, count: exactOuterCount, material: 6 },
      { ...exactShade, start: exactOuterCount, count: exactShade.count - exactOuterCount, material: 1 }
    ] : shade;
    const layers = mode !== 3 ? [base, cap, ...(mode === 0 ? glowing : shade)]
      : { assembly: [base, cap, ...stock], shade: stock, cap: [cap], base: [base] }[selected];
    if (mode === 3 && slice) drawSection(layers);
    else layers.forEach(draw);
  }

  function setSection(newSlice, reposition = false) {
    slice = newSlice;
    if (plane) gl.deleteBuffer(plane.buffer);
    plane = null;
    if (slice) {
      const { axis, offset, sign } = slice;
      const quad = [[-64, -64], [64, -64], [-64, 144], [64, 144]];
      const vertices = [0, 1, 2, 1, 3, 2].flatMap(index => {
        const [u, v] = quad[index];
        const point = axis === 0 ? [offset, u, v] : axis === 1 ? [u, offset, v] : [u, index < 2 ? -64 : 64, offset];
        return [...point, 0, 0, 1, 0, 0];
      });
      plane = mesh(vertices, 5);
      if (reposition) {
        if (axis === 0) yaw = sign > 0 ? -0.91 : 0.91;
        else if (axis === 1) yaw = sign > 0 ? 2.64 : 0.46;
        tilt = axis === 2 ? sign * 0.65 : 0.22;
      }
    }
    redraw();
  }

  function redraw() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(render);
    }
  }

  function update(pattern, color, walls) {
    ({ minWall, maxWall } = walls);
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pattern);
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, color);
    for (const layer of shade) gl.deleteBuffer(layer.buffer);
    const outer = [], inner = [], rims = [];
    const columns = 160, rows = 49;
    const pixels = pattern.getContext("2d").getImageData(0, 0, pattern.width, pattern.height).data;
    const point = (column, row, type) => {
      const u = column / columns;
      const v = row / (rows - 1);
      const theta = Math.PI / 2 + (column % columns) / columns * 2 * Math.PI;
      const x = Math.cos(theta), y = Math.sin(theta);
      const p = (Math.round(v * (pattern.height - 1)) * pattern.width
        + Math.floor((column % columns) / columns * pattern.width)) * 4;
      const outside = type === "outer" || type === "outer-rim";
      const radius = outside ? reliefRadius(pixels[p], minWall, maxWall) : THREAD.bore;
      const normal = type.endsWith("rim") ? [0, 0, row === 0 ? 1 : -1]
        : type === "outer" ? [x, y, 0] : [-x, -y, 0];
      return [radius * x, radius * y, 10 + 120 * (1 - v), ...normal, u, v];
    };
    const ring = (row, type) => Array.from({ length: columns + 1 }, (_, c) => point(c, row, type));
    let above = ring(0, "outer");
    for (let row = 1; row < rows; row++) {
      const below = ring(row, "outer");
      for (let c = 0; c < columns; c++) {
        outer.push(...above[c], ...below[c], ...above[c + 1], ...above[c + 1], ...below[c], ...below[c + 1]);
      }
      above = below;
    }
    const top = ring(0, "inner"), bottom = ring(rows - 1, "inner");
    for (let c = 0; c < columns; c++) {
      inner.push(...top[c], ...top[c + 1], ...bottom[c], ...top[c + 1], ...bottom[c + 1], ...bottom[c]);
    }
    for (const row of [0, rows - 1]) {
      const a = ring(row, "outer-rim"), b = ring(row, "inner-rim");
      for (let c = 0; c < columns; c++) {
        rims.push(...a[c], ...a[c + 1], ...b[c], ...a[c + 1], ...b[c + 1], ...b[c]);
      }
    }
    shade = [mesh(outer, 0), mesh(inner, 1), mesh(rims, 2)];
    redraw();
  }

  let drag = null;
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (event.pointerId !== drag?.id) return;
    yaw += (event.clientX - drag.x) * 0.012;
    tilt = Math.max(-1.47, Math.min(1.47, tilt + (event.clientY - drag.y) * 0.008));
    drag.x = event.clientX;
    drag.y = event.clientY;
    redraw();
  });
  canvas.addEventListener("lostpointercapture", () => { drag = null; });
  function zoomBy(factor) {
    zoom = Math.max(0.65, Math.min(3.2, zoom * factor));
    redraw();
  }
  canvas.addEventListener("wheel", event => {
    if (mode !== 3) return;
    event.preventDefault();
    zoomBy(Math.exp(-Math.max(-80, Math.min(80, event.deltaY)) * 0.003));
  }, { passive: false });
  canvas.addEventListener("keydown", event => {
    if (event.key === "ArrowLeft") yaw -= 0.15;
    else if (event.key === "ArrowRight") yaw += 0.15;
    else if (event.key === "ArrowUp") tilt = Math.min(1.47, tilt + 0.08);
    else if (event.key === "ArrowDown") tilt = Math.max(-1.47, tilt - 0.08);
    else if (event.key === "+" || event.key === "=") zoomBy(1.14);
    else if (event.key === "-") zoomBy(1 / 1.14);
    else return;
    event.preventDefault();
    redraw();
  });
  new ResizeObserver(redraw).observe(canvas);
  return {
    update,
    setSection,
    setExactShade(bytes, outerTriangles = 0) {
      if (exactShade) gl.deleteBuffer(exactShade.buffer);
      exactShade = bytes ? readStl(new Uint8Array(bytes), VIEW_PARTS.shade.bottom, false, 4) : null;
      exactOuterCount = outerTriangles * 3;
      redraw();
    },
    focusPart(value) {
      if (part === value) return;
      part = value;
      yaw = 0.10;
      tilt = value === "cap" || value === "base" ? 0.92 : 0.29;
      zoom = 1;
      redraw();
    },
    setLook(value, transmittance) {
      mode = { lamp: 0, photo: 1, off: 2, stl: 3 }[value];
      transmission = transmittance;
      redraw();
    },
    front() { yaw = 0; tilt = 0.29; redraw(); }
  };
}

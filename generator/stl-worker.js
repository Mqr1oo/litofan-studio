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

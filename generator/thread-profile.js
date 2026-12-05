"use strict";

const THREAD = Object.freeze({
  height: 120,
  bore: 50,
  pitch: 4.8,
  root: 48.55,
  depth: 1.35,
  clearance: 0.42,
  length: 9.6,
  band: 11.4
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

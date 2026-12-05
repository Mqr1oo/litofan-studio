"use strict";

window.addEventListener("DOMContentLoaded", () => {
  const $ = id => document.getElementById(id);
  const resolutions = { draft: [712, 268], fine: [1068, 401], extra: [1394, 523] };
  let [columns, rows] = resolutions.fine;
  const canvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });
  const raw = canvas(columns, rows);
  const color = $("crop-image");
  const pattern = canvas(columns, rows);
  const rawContext = raw.getContext("2d", { willReadFrequently: true });
  const patternContext = pattern.getContext("2d", { willReadFrequently: true });
  function attachPart(id) {
    const bytes = Uint8Array.from(atob($(`${id}-stl`).textContent.trim()), character => character.charCodeAt(0));
    $(id).href = URL.createObjectURL(new Blob([bytes], { type: "model/stl" }));
    return bytes;
  }
  const baseBytes = attachPart("base");
  const capBytes = attachPart("cap");

  let viewer;
  try {
    viewer = createViewer($("model"), baseBytes, capBytes);
  } catch (error) {
    console.warn("Previzualizarea WebGL nu s-a putut porni.", error);
  }
  if (!viewer) {
    $("model").hidden = true;
    $("flat").hidden = false;
    $("rotate-hint").textContent = "Imagine desfășurată";
    $("preview-mode").querySelector('[value="stl"]').disabled = true;
    if ($("preview-mode").value === "stl") $("preview-mode").value = "lamp";
  }

  const demo = drawDemo();
  let image = demo;
  let originalPhoto;
  let filename = "";
  let reading = 0;
  let busy = false;
  let previewFrame = 0;
  let geometryRevision = 0;
  let latestJob;
  let previewTimer, displayedRevision;
  let sectionEnabled = false;
  let sectionSign = 1;
  let panX = 0, panY = 0;
  const integers = new Intl.NumberFormat("ro-RO");
  const percent = new Intl.NumberFormat("ro-RO", { style: "percent", maximumFractionDigits: 1 });

  function drawDemo() {
    const example = canvas(1140, 410);
    const context = example.getContext("2d");
    const gradient = context.createLinearGradient(0, 0, 0, example.height);
    gradient.addColorStop(0, "#8d8d8d");
    gradient.addColorStop(0.61, "#f9f9f9");
    gradient.addColorStop(1, "#929292");
    context.fillStyle = gradient;
    context.fillRect(0, 0, example.width, example.height);
    const sunset = context.createRadialGradient(627, 145, 30, 627, 145, 130);
    sunset.addColorStop(0, "#fff");
    sunset.addColorStop(.265, "#f7f7f7");
    sunset.addColorStop(.28, "#e2e2e2");
    sunset.addColorStop(1, "#fff0");
    context.fillStyle = sunset;
    context.fillRect(480, 10, 290, 275);

    function silhouette(points, color, roughness) {
      context.fillStyle = color;
      context.beginPath();
      context.moveTo(0, 410);
      points.forEach(([x, y], i) => {
        if (i) {
          const [px, py] = points[i - 1];
          for (let j = 1; j < 6; j++) {
            const f = j / 6;
            context.lineTo(px + (x - px) * f, py + (y - py) * f + Math.sin(i * 3.23 + j * 2.71) * roughness);
          }
        }
        context.lineTo(x, y);
      });
      context.lineTo(1140, 410);
      context.closePath();
      context.fill();
    }

    silhouette([[0,264],[158,221],[330,240],[398,187],[454,203],[530,127],[557,113],
      [581,137],[618,161],[643,188],[707,221],[769,174],[830,224],[950,209],[1140,256]], "#a3a3a3", 5);
    silhouette([[0,305],[126,274],[260,306],[344,282],[427,315],[497,251],[557,282],[608,247],
      [652,229],[675,206],[709,230],[741,249],[799,239],[862,277],[1007,273],[1140,307]], "#707070", 3);
    silhouette([[0,345],[139,320],[220,363],[365,345],[435,323],[504,345],[579,370],
      [650,355],[718,352],[783,312],[835,287],[906,342],[1020,329],[1140,349]], "#434343", 4);
    for (let i = 0; i < 80; i++) {
      const x = (137.7 * i) % 1140;
      const y = 410 - (36 + 34 * Math.sin(x / 103 + 1.15) ** 2);
      const height = 11 + (i * 13.95) % 39;
      context.fillStyle = i % 4 === 0 ? "#484848" : "#333333";
      for (let branch = 0; branch < 4; branch++) {
        const tip = y - height + branch * height / 5;
        const halfWidth = height * (0.12 + branch * 0.046);
        context.beginPath();
        context.moveTo(x, tip);
        context.lineTo(x + halfWidth, tip + height * 0.55);
        context.lineTo(x - halfWidth, tip + height * 0.55);
        context.fill();
      }
      context.fillRect(x - 1, y - 10, 2, 410 - y + 10);
    }
    return example;
  }

  function readWalls() {
    return { minWall: Number($("wall-min").value), maxWall: Number($("wall-max").value) };
  }

  function setCropOpen(open) {
    $("crop-panel").hidden = !open;
    $("show-crop").setAttribute("aria-pressed", String(open));
  }

  function resetCrop() {
    panX = panY = 0;
    $("crop-zoom").value = "100";
    $("crop-zoom-value").value = "100%";
  }

  function blendImageEdges(pixels) {
    const span = Math.max(2, Math.round(columns * 0.012));
    for (let y = 0; y < rows; y++) {
      for (let i = 0; i < span; i++) {
        const x = i / span;
        const mix = (1 - x * x * (3 - 2 * x)) / 2;
        const left = (y * columns + i) * 4;
        const right = (y * columns + columns - 1 - i) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const a = pixels[left + channel], b = pixels[right + channel];
          pixels[left + channel] = a + (b - a) * mix;
          pixels[right + channel] = b + (a - b) * mix;
        }
      }
    }
  }

  function positionImage({ minWall, maxWall }) {
    [columns, rows] = resolutions[$("resolution").value] || resolutions.fine;
    for (const surface of [raw, color, pattern]) {
      if (surface.width !== columns || surface.height !== rows) {
        surface.width = columns;
        surface.height = rows;
      }
    }
    const imageWidth = image.naturalWidth || image.width;
    const imageHeight = image.naturalHeight || image.height;
    const scale = Math.max(columns / imageWidth, rows / imageHeight) * Number($("crop-zoom").value) / 100;
    const width = imageWidth * scale;
    const height = imageHeight * scale;
    const x = (columns - width) * (1 - panX) / 2;
    const y = (rows - height) * (1 - panY) / 2;
    rawContext.fillStyle = "#fff";
    rawContext.fillRect(0, 0, columns, rows);
    rawContext.drawImage(image, x, y, width, height);
    const bounds = rawContext.getImageData(0, 0, columns, rows);
    blendImageEdges(bounds.data);
    color.getContext("2d").putImageData(bounds, 0, 0);
    const contrast = Number($("contrast").value) / 100;
    const grayStep = Math.floor(255 * (THREAD.height / (rows - 1)) / (maxWall - minWall));
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const i = (row * columns + col) * 4;
        const luminance = bounds.data[i] * 0.2126 + bounds.data[i + 1] * 0.7152 + bounds.data[i + 2] * 0.0722;
        const tone = Math.max(0, Math.min(255, (luminance - 127.5) * contrast + 127.5));
        // A lower row supports the next, limiting outward growth to one layer height.
        const gray = row > 0 ? Math.min(tone, bounds.data[i - columns * 4] + grayStep) : tone;
        bounds.data[i] = bounds.data[i + 1] = bounds.data[i + 2] = gray;
      }
    }
    patternContext.putImageData(bounds, 0, 0);
    const format = (w, h) => `${integers.format(w)} × ${integers.format(h)}`;
    $("resolution-info").textContent = `${format(columns, rows)} puncte de relief`;
    $("crop-detail").textContent = `Sursă ${format(imageWidth, imageHeight)} px · decupaj ${format(
      Math.min(imageWidth, Math.round(columns / scale)), Math.min(imageHeight, Math.round(rows / scale)))} px`;
    return bounds.data;
  }

  function showFlat() {
    const flat = $("flat");
    const context = flat.getContext("2d");
    const mode = $("preview-mode").value;
    context.filter = mode === "off" ? "contrast(0.18) brightness(0.82)" : "none";
    context.drawImage(mode === "photo" ? color : pattern, 0, 0, flat.width, flat.height);
    if (mode === "lamp") {
      const { minWall, maxWall } = readWalls();
      const data = context.getImageData(0, 0, flat.width, flat.height);
      const lookup = Array.from({ length: 256 }, (_, i) =>
        transmitted(maxWall - (maxWall - minWall) * i / 255) ** 0.46);
      for (let i = 0; i < data.data.length; i += 4) {
        const light = lookup[data.data[i]];
        data.data[i] = 38 + light * 217;
        data.data[i + 1] = 24 + light * 196;
        data.data[i + 2] = 18 + light * 150;
      }
      context.putImageData(data, 0, 0);
    }
  }

  function transmitted(wall) {
    return (Number($("transmission").value) / 100) ** wall;
  }

  function updateOptics() {
    const { minWall, maxWall } = readWalls();
    $("transmission-value").value = `${$("transmission").value}%`;
    for (const [id, label, thickness] of [["light", "Zone luminoase", minWall], ["dark", "Zone întunecate", maxWall]]) {
      const light = transmitted(thickness);
      $(`${id}-reading`).textContent = `${label} · ${percent.format(light)}`;
      $(`${id}-swatch`).style.backgroundColor = `rgb(${38 + 217 * light ** .46} ${24 + 196 * light ** .46} ${18 + 150 * light ** .46})`;
    }
    const mode = $("preview-mode").value;
    $("stage").classList.toggle("unlit", mode !== "lamp");
    $("stage").classList.toggle("geometry", mode === "stl");
    $("filament").hidden = mode !== "lamp";
    if (viewer) viewer.setLook(mode, Number($("transmission").value) / 100);
    else showFlat();
  }

  function refresh() {
    previewFrame = 0;
    const walls = readWalls();
    positionImage(walls);
    if (viewer) viewer.update(pattern, color, walls);
    updateOptics();
    queueExactPreview();
  }

  function queueRefresh() {
    geometryRevision++;
    if (!previewFrame) previewFrame = requestAnimationFrame(refresh);
  }

  function setModelStatus(message) {
    $("model-status").textContent = message;
    $("model-status").hidden = !message;
  }

  function stlUsesShade() {
    const part = $("view-part").value;
    const mode = $("preview-mode").value;
    return viewer && (mode === "lamp" || (mode === "stl" && (part === "assembly" || part === "shade")));
  }

  function queueExactPreview() {
    clearTimeout(previewTimer);
    if (!stlUsesShade()) {
      setModelStatus("");
      return;
    }
    if (displayedRevision === geometryRevision) return;
    if (displayedRevision !== undefined) viewer.setExactShade(null);
    displayedRevision = undefined;
    const version = geometryRevision;
    setModelStatus("Construiesc geometria STL…");
    previewTimer = setTimeout(async () => {
      try {
        const model = await currentStl();
        if (stlUsesShade() && version === geometryRevision) {
          viewer.setExactShade(model.stl, model.outerTriangles);
          displayedRevision = version;
          setModelStatus("");
        }
      } catch (error) {
        if (stlUsesShade() && version === geometryRevision) {
          setModelStatus("Previzualizarea STL a eșuat. Poți încerca o rezoluție mai mică.");
        }
      }
    }, 170);
  }

  function updateSection(reposition = false) {
    const enabled = $("preview-mode").value === "stl" && sectionEnabled;
    $("section-fields").hidden = !enabled;
    $("show-section").setAttribute("aria-pressed", String(enabled));
    const axis = "XYZ".indexOf($("section-axis").value);
    const position = Number($("section-position").value);
    $("section-value").value = `${millimeters.format(position)} mm`;
    viewer?.setSection(enabled ? {
      axis,
      offset: position + (axis === 2 ? VIEW_PARTS[$("view-part").value].bottom : 0),
      sign: sectionSign
    } : null, reposition);
  }

  function resetSectionBounds() {
    const limits = VIEW_PARTS[$("view-part").value];
    const slider = $("section-position");
    const z = $("section-axis").value === "Z";
    const span = Math.round((limits.top - limits.bottom) * 10) / 10;
    slider.min = z ? 0 : -56;
    slider.max = z ? span : 56;
    slider.value = z ? Math.round(span * 5) / 10 : 0;
  }

  function changeView() {
    const stl = $("preview-mode").value === "stl";
    $("geometry-tools").hidden = !stl;
    if (viewer) $("rotate-hint").textContent = stl ? "Trage pentru rotire · derulează pentru zoom" : "Trage pentru a roti";
    updateOptics();
    updateSection(stl && sectionEnabled);
    queueExactPreview();
  }

  function setDisabledState() {
    $("export").disabled = busy || !filename;
  }

  async function loadPhoto(file) {
    if (!file) return;
    const request = ++reading;
    const url = URL.createObjectURL(file);
    const loaded = new Image();
    try {
      loaded.src = url;
      await loaded.decode();
      if (request !== reading) return;
      image = loaded;
      originalPhoto = file;
      filename = file.name;
      resetCrop();
      setCropOpen(true);
      const thumb = $("thumb");
      const side = Math.min(loaded.naturalWidth, loaded.naturalHeight);
      thumb.getContext("2d").clearRect(0, 0, thumb.width, thumb.height);
      thumb.getContext("2d").drawImage(loaded, (loaded.naturalWidth - side) / 2,
        (loaded.naturalHeight - side) / 2, side, side, 0, 0, thumb.width, thumb.height);
      thumb.hidden = false;
      $("upload").classList.add("loaded");
      $("upload-title").textContent = filename;
      $("upload-detail").textContent = "Schimbă fotografia";
      $("photo-error").hidden = true;
      $("preview-caption").textContent = "Abajur cu fotografia ta";
      if (!busy) $("export-status").hidden = true;
      setDisabledState();
      viewer?.front();
      queueRefresh();
    } catch (error) {
      if (request !== reading) return;
      $("photo-error").textContent = "Imaginea nu s-a putut deschide. Încearcă un fișier JPEG, PNG sau WebP.";
      $("photo-error").hidden = false;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  $("upload").addEventListener("click", () => $("photo").click());
  $("photo").addEventListener("change", event => {
    loadPhoto(event.target.files[0]);
    event.target.value = "";
  });
  $("upload").addEventListener("dragover", event => {
    event.preventDefault();
    $("upload").classList.add("dragging");
  });
  $("upload").addEventListener("dragleave", () => $("upload").classList.remove("dragging"));
  $("upload").addEventListener("drop", event => {
    event.preventDefault();
    $("upload").classList.remove("dragging");
    loadPhoto(event.dataTransfer.files[0]);
  });
  $("resolution").addEventListener("change", queueRefresh);
  $("show-crop").addEventListener("click", () => setCropOpen($("crop-panel").hidden));
  $("fill-canvas").addEventListener("click", () => { resetCrop(); queueRefresh(); });
  $("crop-zoom").addEventListener("input", () => {
    $("crop-zoom-value").value = `${$("crop-zoom").value}%`;
    queueRefresh();
  });
  let dragging = null;
  const moveCrop = (dx, dy) => {
    const imageWidth = image.naturalWidth || image.width;
    const imageHeight = image.naturalHeight || image.height;
    const scale = Math.max(columns / imageWidth, rows / imageHeight) * Number($("crop-zoom").value) / 100;
    const extraWidth = scale * imageWidth - columns;
    const extraHeight = scale * imageHeight - rows;
    if (extraWidth > 0.01) panX = Math.max(-1, Math.min(1, panX + 2 * dx / extraWidth));
    if (extraHeight > 0.01) panY = Math.max(-1, Math.min(1, panY + 2 * dy / extraHeight));
    queueRefresh();
  };
  color.addEventListener("pointerdown", event => {
    if (event.button !== 0 || dragging) return;
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
    color.setPointerCapture(event.pointerId);
  });
  color.addEventListener("pointermove", event => {
    if (event.pointerId !== dragging?.id) return;
    moveCrop((event.clientX - dragging.x) * columns / color.clientWidth,
      (event.clientY - dragging.y) * rows / color.clientHeight);
    dragging.x = event.clientX;
    dragging.y = event.clientY;
  });
  color.addEventListener("lostpointercapture", () => { dragging = null; });
  color.addEventListener("keydown", event => {
    const steps = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] };
    if (!Object.hasOwn(steps, event.key)) return;
    event.preventDefault();
    moveCrop(...steps[event.key]);
  });
  $("contrast").addEventListener("input", () => {
    $("contrast-value").value = `${$("contrast").value}%`;
    queueRefresh();
  });
  const millimeters = new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  for (const id of ["wall-min", "wall-max"]) {
    $(id).addEventListener("input", () => {
      const value = `${millimeters.format(Number($(id).value))} mm`;
      $(`${id}-value`).value = value;
      $(id).setAttribute("aria-valuetext", value);
      queueRefresh();
    });
  }
  $("preview-mode").addEventListener("change", changeView);
  $("transmission").addEventListener("input", updateOptics);
  $("view-part").addEventListener("change", () => {
    viewer?.focusPart($("view-part").value);
    resetSectionBounds();
    updateSection(sectionEnabled);
    queueExactPreview();
  });
  $("show-section").addEventListener("click", () => {
    sectionEnabled = !sectionEnabled;
    updateSection(sectionEnabled);
  });
  $("section-axis").addEventListener("change", () => {
    resetSectionBounds();
    updateSection(true);
  });
  $("section-position").addEventListener("input", () => updateSection());
  $("section-flip").addEventListener("click", () => {
    sectionSign *= -1;
    $("section-flip").setAttribute("aria-pressed", String(sectionSign < 0));
    updateSection(true);
  });

  function generateStl(job) {
    const workerUrl = URL.createObjectURL(new Blob(
      [`const THREAD = ${JSON.stringify(THREAD)};\n`, threadRadius.toString(), "\n",
        reliefRadius.toString(), "\n", buildShade.toString(), "\n(", shadeWorker.toString(), ")();"],
      { type: "text/javascript" }));
    return new Promise((resolve, reject) => {
      let worker;
      const local = () => {
        worker?.terminate();
        URL.revokeObjectURL(workerUrl);
        setTimeout(() => {
          try { resolve(buildShade(job, () => {})); }
          catch (error) { reject(error); }
        }, 0);
      };
      try {
        worker = new Worker(workerUrl);
        worker.onerror = event => { event.preventDefault(); local(); };
        worker.onmessage = ({ data }) => {
          if (!data.stl) return;
          worker.terminate();
          URL.revokeObjectURL(workerUrl);
          resolve(data.stl);
        };
        worker.postMessage(job);
      } catch (error) {
        local();
      }
    });
  }

  function currentStl() {
    if (latestJob?.version === geometryRevision) return latestJob.promise;
    const walls = readWalls();
    const rgba = positionImage(walls);
    const luminance = new Uint8Array(columns * rows);
    for (let i = 0; i < luminance.length; i++) luminance[i] = rgba[i * 4];
    const job = { version: geometryRevision };
    const outerTriangles = 2 * columns * (rows - 1);
    const settings = { ...walls, resolution: $("resolution").value, contrast: Number($("contrast").value) };
    job.promise = generateStl({ columns, rows, luminance: luminance.buffer, ...walls })
      .then(stl => ({ stl, outerTriangles, settings }))
      .catch(error => {
        if (latestJob === job) latestJob = undefined;
        throw error;
      });
    latestJob = job;
    return job.promise;
  }

  $("export").addEventListener("click", async () => {
    if (!filename || busy) return;
    const originalName = filename.replace(/\.[^.]+$/, "");
    const safeName = originalName.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").slice(0, 90) || "fotografie";
    const status = $("export-status");
    busy = true;
    setDisabledState();
    $("export-label").textContent = "Se generează STL-ul…";
    status.hidden = false;
    status.textContent = "Pregătesc modelul 3D…";
    try {
      const { stl } = await currentStl();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([stl], { type: "model/stl" }));
      link.download = `abajur-${safeName}.stl`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      status.textContent = "STL generat. Verifică descărcările browserului.";
    } catch (error) {
      status.textContent = "Exportul a eșuat. Încearcă din nou sau alege o rezoluție mai mică.";
    } finally {
      busy = false;
      setDisabledState();
      $("export-label").textContent = "Descarcă abajurul STL";
    }
  });

  changeView();
  refresh();
  window.litofanStudio = Object.freeze({
    async prepareOrder(includePhoto) {
      if (!filename) throw new Error("Alege o fotografie înainte de a trimite comanda.");
      const photo = includePhoto ? originalPhoto : undefined;
      return { ...(await currentStl()), photo };
    },
    hasPhoto() { return Boolean(filename); }
  });
});

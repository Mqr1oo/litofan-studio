"use strict";

window.addEventListener("DOMContentLoaded", () => {
  const $ = id => document.getElementById(id);
  const config = window.LITOFAN_SHOP;
  const ownerMessage = $("owner-message");
  const orderMessage = $("order-message");
  const trackingMessage = $("tracking-message");
  const statuses = {
    received: "Primită", accepted: "Confirmată", printing: "În imprimare",
    ready: "Gata", completed: "Finalizată", cancelled: "Anulată"
  };
  const advance = { received: "accepted", accepted: "printing", printing: "ready", ready: "completed" };
  const grid = { draft: [712, 268], fine: [1068, 401], extra: [1394, 523] };
  const date = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeStyle: "short" });
  const allowedMimes = ["image/jpeg", "image/png", "image/webp"];
  let pending;
  let token = "";
  let currentPage = 0;
  let activeTracking;
  let trackingTimer;
  let viewer;
  let modelCache;

  const set = (element, value) => { element.textContent = value; };
  if (!config?.url || !config?.publishableKey) {
    $("order-fields").disabled = true;
    for (const id of ["tracking-form", "owner-signin-form"]) $(id).querySelector("button").disabled = true;
    set(orderMessage, "Comenzile se activează după conectarea serviciului de stocare.");
    set(trackingMessage, "Urmărirea va fi disponibilă după conectarea serviciului.");
    set(ownerMessage, "Conectarea administratorului este în curs de configurare.");
    return;
  }
  const endpoint = new URL(config.url);
  if (endpoint.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(endpoint.hostname)) {
    throw new Error("Configurație Supabase invalidă.");
  }
  const secureStorageUrl = value => {
    const url = new URL(value);
    if (url.origin !== endpoint.origin || !url.pathname.startsWith("/storage/v1/object/")) {
      throw new Error("Linkul către fișier este invalid.");
    }
    return url.href;
  };

  async function json(path, data, accessToken = "") {
    const headers = { apikey: config.publishableKey, "Content-Type": "application/json" };
    if (accessToken) headers.Authorization = "Bearer " + accessToken;
    const res = await fetch(new URL(path, endpoint), { method: "POST", headers, body: JSON.stringify(data) });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(result.error_description || result.message || result.error || "Serviciul este indisponibil.");
      error.status = res.status;
      throw error;
    }
    return result;
  }

  const api = (action, data, accessToken) => json("/functions/v1/litofan-orders", { action, ...data }, accessToken);

  function button(label, action) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "view-button";
    el.textContent = label;
    el.addEventListener("click", async () => {
      el.disabled = true;
      try { await action(); }
      catch (error) {
        set(ownerMessage, error.message);
        if (error.status === 401) closeOwner();
      } finally { el.disabled = false; }
    });
    return el;
  }

  function trackingUrl(id, key) {
    const result = new URL(location.pathname, location.origin);
    result.hash = `urmareste=${id}.${key}`;
    return result.href;
  }

  function readTracking(value) {
    const link = new URL(value);
    if (link.origin !== location.origin || link.pathname !== location.pathname) throw new Error("Linkul aparține altui site.");
    const match = /^#urmareste=([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(link.hash);
    if (!match) throw new Error("Linkul de urmărire este incomplet.");
    return { id: match[1], token: match[2] };
  }

  async function directUpload(url, file, name) {
    const form = new FormData();
    form.append("cacheControl", "0");
    form.append("", file, name);
    const response = await fetch(secureStorageUrl(url), {
      method: "PUT", headers: { apikey: config.publishableKey, "x-upsert": "false" }, body: form
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const alreadyExists = response.status === 409 ||
        (response.status === 400 && (detail.statusCode === "409" || detail.error === "Duplicate"));
      if (!alreadyExists) throw new Error("Încărcarea a fost întreruptă. Poți relua trimiterea.");
    }
  }

  $("order-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    $("order-fields").disabled = true;
    try {
      if (!pending) {
        set(orderMessage, "Pregătesc modelul 3D…");
        const { stl, settings, photo } = await window.litofanStudio.prepareOrder(values.has("photo"));
        if (photo && (!allowedMimes.includes(photo.type) || photo.size > 12 * 1024 * 1024)) {
          throw new Error("Fotografia originală trebuie să fie JPEG, PNG sau WebP și să aibă cel mult 12 MB.");
        }
        const body = await new Response(new Blob([stl]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
        if (body.byteLength > 48 * 1024 * 1024) throw new Error("STL-ul e prea mare pentru încărcare. Alege rezoluția Fină.");
        const key = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, "0")).join("");
        pending = {
          id: crypto.randomUUID(), token: key, name: String(values.get("name")), email: String(values.get("email")),
          notes: String(values.get("notes")), settings, photoType: photo?.type || null, photo,
          model: new Blob([body], { type: "application/gzip" })
        };
      }
      const { photo, model, ...details } = pending;
      set(orderMessage, "Încarc fișierele private…");
      const reservation = await api("reserve", details);
      if (!reservation.submitted) {
        await directUpload(reservation.model, model, "abajur.stl.gz");
        if (photo) await directUpload(reservation.photo, photo, "fotografie");
        set(orderMessage, "Verific încărcarea…");
        await api("finalize", { id: details.id, token: details.token });
      }
      const link = trackingUrl(details.id, details.token);
      $("track-confirmed").href = link;
      $("order-confirmed").hidden = false;
      $("tracking-form").elements.link.value = link;
      set(orderMessage, "Comanda a fost primită. Salvează linkul privat pentru actualizări.");
      pending = undefined;
      form.reset();
    } catch (error) {
      if (error.status === 410 || error.status === 422 || error.status === 400) pending = undefined;
      set(orderMessage, error.message);
    } finally {
      $("order-fields").disabled = false;
    }
  });

  $("copy-track").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("track-confirmed").href);
      set(orderMessage, "Link copiat. Păstrează-l pentru actualizări.");
    } catch {
      $("tracking-form").elements.link.select();
      set(orderMessage, "Linkul este selectat mai jos.");
    }
  });

  async function refreshTracking() {
    const lookup = activeTracking;
    if (!lookup) return;
    try {
      const result = await api("track", lookup);
      if (lookup !== activeTracking) return;
      set(trackingMessage, statuses[result.status] || "Stare necunoscută");
      const rows = result.timeline.map(item => {
        const row = document.createElement("li"), time = document.createElement("time");
        row.append(statuses[item.status] || item.status);
        time.dateTime = item.created_at;
        time.textContent = date.format(new Date(item.created_at));
        row.append(time);
        return row;
      });
      $("timeline").replaceChildren(...rows);
      if (["completed", "cancelled"].includes(result.status)) clearInterval(trackingTimer);
    } catch (error) {
      if (lookup !== activeTracking) return;
      set(trackingMessage, error.message);
      if (error.status === 404) clearInterval(trackingTimer);
    }
  }

  function startTracking(link) {
    clearInterval(trackingTimer);
    activeTracking = undefined;
    $("timeline").replaceChildren();
    try { activeTracking = readTracking(link); }
    catch (error) { set(trackingMessage, error.message); return; }
    $("tracking-form").elements.link.value = link;
    set(trackingMessage, "Verific statusul…");
    refreshTracking();
    trackingTimer = setInterval(() => { if (!document.hidden) refreshTracking(); }, 12000);
  }
  $("tracking-form").addEventListener("submit", event => {
    event.preventDefault();
    startTracking(event.currentTarget.elements.link.value);
  });
  function readHash() {
    if (location.hash.startsWith("#urmareste=")) {
      startTracking(location.href);
      $("urmarire").scrollIntoView();
    }
  }
  window.addEventListener("hashchange", readHash);
  readHash();

  async function ownerModel(order) {
    if (modelCache?.id === order.id) return modelCache.bytes;
    const result = await api("download", { id: order.id, file: "model" }, token);
    const response = await fetch(secureStorageUrl(result.url), { cache: "no-store" });
    if (!response.ok || !response.body) throw new Error("Fișierul nu poate fi descărcat momentan.");
    const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const [columns, rows] = grid[order.settings.resolution] || [];
    const wanted = columns * (2 * (rows + 114) + 4);
    if (bytes.byteLength !== 84 + 50 * wanted || new DataView(bytes).getUint32(80, true) !== wanted) {
      throw new Error("Modelul primit a eșuat la verificarea STL.");
    }
    modelCache = { id: order.id, bytes };
    return bytes;
  }

  function saveModel(bytes, filename) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bytes], { type: "model/stl" }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  async function showOrder(order) {
    const bytes = await ownerModel(order);
    if (!viewer) {
      const part = id => Uint8Array.from(atob($(id + "-stl").textContent.trim()), c => c.charCodeAt(0));
      viewer = createViewer($("production-model"), part("base"), part("cap"));
      if (!viewer) throw new Error("Previzualizarea 3D necesită WebGL. Poți descărca STL-ul.");
    }
    $("order-preview").showModal();
    viewer.setLook("stl", 0.45);
    viewer.setExactShade(bytes);
    viewer.front();
  }
  $("order-preview").addEventListener("close", () => viewer?.setExactShade(null));

  function closeOwner() {
    token = "";
    modelCache = undefined;
    if ($("order-preview").open) $("order-preview").close();
    $("owner-signin").hidden = false;
    $("owner-dashboard").hidden = true;
    $("order-list").replaceChildren();
  }

  async function loadOrders(page = 0) {
    const session = token;
    const result = await api("orders", { page }, session);
    if (session !== token) return;
    currentPage = page;
    const entries = result.orders.map(order => {
      const el = document.createElement("li"), title = document.createElement("h3");
      const detail = document.createElement("p"), notes = document.createElement("p");
      const actions = document.createElement("div");
      actions.className = "shop-actions";
      title.textContent = `${order.customer_name} · ${statuses[order.status]}`;
      detail.textContent = `${order.contact_email} · ${date.format(new Date(order.created_at))} · ${order.id.slice(0, 8)}`;
      notes.textContent = order.notes;
      el.append(title, detail, notes, actions);
      actions.append(button("Vezi modelul", () => showOrder(order)), button("Descarcă abajurul", async () => {
        saveModel(await ownerModel(order), "abajur-" + order.id.slice(0, 8) + ".stl");
      }));
      if (order.photo_type) actions.append(button("Descarcă poza", async () => {
        const result = await api("download", { id: order.id, file: "photo" }, token);
        const link = document.createElement("a");
        link.href = secureStorageUrl(result.url);
        link.rel = "noreferrer";
        link.click();
      }));
      if (advance[order.status]) {
        const next = advance[order.status];
        actions.append(button("Marchează „" + statuses[next] + "”", async () => {
          await api("update", { id: order.id, status: next }, token);
          await loadOrders(currentPage);
        }));
      }
      return el;
    });
    if (page || result.more) {
      const pages = document.createElement("li");
      pages.className = "shop-actions";
      if (page) pages.append(button("Pagina precedentă", () => loadOrders(page - 1)));
      if (result.more) pages.append(button("Pagina următoare", () => loadOrders(page + 1)));
      entries.push(pages);
    }
    $("order-list").replaceChildren(...entries);
    set(ownerMessage, result.orders.length ? "" : "Nu sunt comenzi.");
  }

  $("owner-signin-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget, values = new FormData(form), submit = form.querySelector("button");
    submit.disabled = true;
    try {
      const session = await json("/auth/v1/token?grant_type=password", {
        email: String(values.get("email")), password: String(values.get("password"))
      });
      token = session.access_token;
      await loadOrders();
      $("owner-signin").hidden = true;
      $("owner-dashboard").hidden = false;
      form.reset();
    } catch (error) {
      closeOwner();
      set(ownerMessage, error.message);
    } finally { submit.disabled = false; }
  });
  $("owner-logout").addEventListener("click", () => { closeOwner(); set(ownerMessage, "Ai ieșit din cont."); });
  $("refresh-orders").addEventListener("click", () => loadOrders(currentPage).catch(error => {
    if (error.status === 401) closeOwner();
    set(ownerMessage, error.message);
  }));
  $("preview-mode").value = "lamp";
  $("preview-mode").dispatchEvent(new Event("change"));
});

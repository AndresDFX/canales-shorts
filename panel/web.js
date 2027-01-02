// Copia cifrada del panel en GitHub Pages (services/panel_publish.py). Pide usuario y contraseña, descifra data.json
// en el navegador (PBKDF2-SHA256 + AES-256-GCM, comprimido con gzip) y da a app.js los datos como si vinieran de
// services/dashboard.py. La clave derivada se guarda solo en esta pestaña (sessionStorage) para no pedirla al recargar.
"use strict";

(() => {
  const KEY_STORE = "panel-web-key";
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const $ = (id) => document.getElementById(id);
  let bundle;
  let loading;  // la descarga de data.json; «Entrar» la espera si aún no ha terminado

  async function deriveKey(user, password) {
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(`${user}\n${password}`),
      "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(bundle.salt), iterations: bundle.iterations },
      material, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
  }

  async function open(key) {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(bundle.iv) }, key, b64(bundle.data));
    const text = await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    return JSON.parse(text);
  }

  function start(data) {
    const when = new Date(data.generated_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
    const json = (body) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.url, location.href);
      if (url.pathname.endsWith("/api/channels")) return Promise.resolve(json(data.channels));
      if (url.pathname.endsWith("/api/videos")) {
        const slug = url.searchParams.get("channel") || "datos-salvajes";
        return Promise.resolve(data.videos[slug] ? json(data.videos[slug]) : new Response("canal desconocido", { status: 404 }));
      }
      if (url.pathname.endsWith("/api/collect")) {
        return Promise.resolve(json({ running: false, error: null, message: `Copia de solo lectura del ${when}` }));
      }
      return realFetch(input, init);
    };
    document.body.classList.remove("web-locked");
    document.body.classList.add("web-readonly");
    $("web-login").remove();
    const script = document.createElement("script");
    script.src = "app.js";
    document.body.appendChild(script);
  }

  async function tryStored() {
    try {
      const raw = sessionStorage.getItem(KEY_STORE);
      if (!raw) return false;
      const key = await crypto.subtle.importKey("jwk", JSON.parse(raw), { name: "AES-GCM" }, true, ["decrypt"]);
      start(await open(key));
      return true;
    } catch (err) {
      sessionStorage.removeItem(KEY_STORE);  // de otra publicación (otra sal) o dañada: se vuelve a pedir
      return false;
    }
  }

  async function submit(event) {
    event.preventDefault();
    $("web-error").textContent = "";
    $("web-submit").disabled = true;
    $("web-submit").textContent = "Abriendo…";
    try {
      await loading;
      if (!bundle) throw new Error("No pude cargar los datos; recarga la página");
      const key = await deriveKey($("web-user").value.trim(), $("web-pass").value);
      let data;
      try { data = await open(key); } catch (err) { throw new Error("Usuario o contraseña incorrectos"); }
      try { sessionStorage.setItem(KEY_STORE, JSON.stringify(await crypto.subtle.exportKey("jwk", key))); } catch (e) { /* sin almacenamiento */ }
      start(data);
    } catch (err) {
      $("web-error").textContent = err.message;
      $("web-submit").disabled = false;
      $("web-submit").textContent = "Entrar";
    }
  }

  async function init() {
    document.body.classList.add("web-locked");
    $("web-login-form").addEventListener("submit", submit);
    $("web-eye").addEventListener("click", () => {
      const pass = $("web-pass"), show = pass.type === "password";
      pass.type = show ? "text" : "password";
      $("web-eye").textContent = show ? "Ocultar" : "Mostrar";
      $("web-eye").setAttribute("aria-pressed", String(show));
      pass.focus();
    });
    $("web-pass").addEventListener("keyup", (e) => {
      $("web-caps").textContent = e.getModifierState && e.getModifierState("CapsLock") ? "Bloq Mayús está activado" : "";
    });
    loading = fetch("data.json", { cache: "no-store" }).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).then((data) => { bundle = data; });
    try {
      await loading;
    } catch (err) {
      $("web-error").textContent = `No pude cargar los datos: ${err}`;
      return;
    }
    if (!window.crypto || !crypto.subtle || typeof DecompressionStream === "undefined") {
      $("web-error").textContent = "Este navegador no puede descifrar el panel; usa uno actualizado (Chrome, Edge, Firefox o Safari).";
      return;
    }
    await tryStored();
  }

  init();
})();

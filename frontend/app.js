(() => {
  "use strict";

  const API = String(window.APP_CONFIG?.API_URL || "http://localhost:8000").replace(/\/+$/, "");
  const MAX_BYTES = 10 * 1024 * 1024;
  const TIMEOUT_MS = 120000; // free hosts can take a while to wake up
  const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const $ = (id) => document.getElementById(id);

  const typeSelect = $("input-type");
  const fields = { text: $("field-text"), url: $("field-url"), pdf: $("field-file"), image: $("field-file") };
  const fileInput = $("file-input");
  const dropzone = $("dropzone");
  const formError = $("form-error");
  const submitBtn = $("submit-btn");
  const instrument = $("instrument");

  const STEPS = {
    text: ["Reading your text", "Translating if needed", "Searching the web", "Weighing the sources"],
    url: ["Fetching the page", "Translating if needed", "Searching the web", "Weighing the sources"],
    pdf: ["Reading the PDF", "Translating if needed", "Searching the web", "Weighing the sources"],
    image: ["Reading the image", "Translating if needed", "Searching the web", "Weighing the sources"],
  };

  // ---------- small DOM helper (uses textContent only, so page text can never inject HTML) ----------
  function h(tag, props = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props)) {
      if (val == null || val === false) continue;
      if (key === "class") node.className = val;
      else if (key === "text") node.textContent = val;
      else node.setAttribute(key, val === true ? "" : val);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) node.append(kid);
    return node;
  }

  function safeUrl(value) {
    try {
      const u = new URL(value);
      return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
    } catch {
      return null;
    }
  }

  // ---------- truth meter ----------
  const SEGMENTS = [[0, 39, "fake"], [41, 69, "mixed"], [71, 100, "true"]];

  function polar(score, r) {
    const t = ((180 - score * 1.8) * Math.PI) / 180;
    return [150 + r * Math.cos(t), 150 - r * Math.sin(t)];
  }

  function buildGauge() {
    const NS = "http://www.w3.org/2000/svg";
    const group = $("arcs");
    for (const [from, to, tone] of SEGMENTS) {
      const [x1, y1] = polar(from, 120);
      const [x2, y2] = polar(to, 120);
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", `M ${x1.toFixed(2)} ${y1.toFixed(2)} A 120 120 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`);
      path.setAttribute("class", `seg seg-${tone}`);
      group.append(path);
    }
  }

  function toneFor(score) {
    if (score >= 70) return "true";
    if (score < 40) return "fake";
    return "mixed";
  }

  function setNeedle(score) {
    $("needle").style.transform = `rotate(${score * 1.8}deg)`;
  }

  function countTo(target) {
    const out = $("score-num");
    if (reduceMotion) { out.textContent = target; return; }
    const start = performance.now();
    const duration = 1100;
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      out.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function resetInstrument() {
    instrument.dataset.tone = "idle";
    instrument.classList.remove("is-scanning");
    setNeedle(0);
    $("score-num").textContent = "--";
    $("stamp").hidden = true;
    $("confidence").hidden = true;
    $("busy").hidden = true;
    $("verdict").hidden = false;
    $("verdict").textContent = "Your result will appear here.";
  }

  // ---------- server status ----------
  function setStatus(state, text) {
    $("status").dataset.state = state;
    $("status-text").textContent = text;
    $("status").title = API;
  }

  async function checkServer() {
    setStatus("checking", "Connecting to server");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`${API}/health`, { signal: ctrl.signal });
      const data = await res.json();
      if (!res.ok || data.status !== "ok") throw new Error("bad health");
      if (data.llm_configured) setStatus("online", "Server online");
      else setStatus("warn", "Server has no AI key set");
    } catch {
      setStatus("offline", "Server not reachable");
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- input type switching ----------
  function applyType() {
    const type = typeSelect.value;
    for (const key of ["text", "url"]) fields[key].hidden = key !== type;
    const wantsFile = type === "pdf" || type === "image";
    $("field-file").hidden = !wantsFile;

    if (wantsFile) {
      const isPdf = type === "pdf";
      fileInput.accept = isPdf ? "application/pdf,.pdf" : IMAGE_TYPES.join(",");
      $("file-label").textContent = isPdf ? "PDF file" : "Image or screenshot";
      $("dz-main").textContent = isPdf ? "Choose a PDF" : "Choose an image";
      $("dz-sub").textContent = isPdf
        ? "or drop it here. Up to 10 MB. The PDF must contain real text, not a scan."
        : "or drop it here. PNG, JPEG, WEBP or GIF, up to 10 MB.";
    }
    fileInput.value = "";
    showFileName();
    clearError();
  }

  function showFileName() {
    const file = fileInput.files[0];
    $("dz-file").hidden = !file;
    $("dz-file").textContent = file ? file.name : "";
  }

  function showError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }
  function clearError() {
    formError.hidden = true;
    formError.textContent = "";
  }

  // ---------- validation ----------
  function buildForm() {
    const type = typeSelect.value;
    const body = new FormData();
    body.append("input_type", type);

    if (type === "text") {
      const text = $("text-input").value.trim();
      if (!text) return { error: "Paste some text first." };
      body.append("text", text);
    } else if (type === "url") {
      const url = $("url-input").value.trim();
      if (!safeUrl(url)) return { error: "Enter a full link that starts with http:// or https://." };
      body.append("url", url);
    } else {
      const file = fileInput.files[0];
      if (!file) return { error: type === "pdf" ? "Choose a PDF file first." : "Choose an image first." };
      if (file.size > MAX_BYTES) return { error: "That file is over 10 MB. Choose a smaller one." };
      if (type === "pdf" && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
        return { error: "That file is not a PDF." };
      }
      if (type === "image" && !IMAGE_TYPES.includes(file.type)) {
        return { error: "Use a PNG, JPEG, WEBP or GIF image." };
      }
      body.append("file", file);
    }
    return { body, type };
  }

  // ---------- busy state ----------
  let stepTimer = null;

  function setBusy(on, type) {
    submitBtn.disabled = on;
    submitBtn.textContent = on ? "Checking..." : "Check this claim";
    $("form").setAttribute("aria-busy", on ? "true" : "false");
    clearInterval(stepTimer);

    if (on) {
      resetInstrument();
      instrument.classList.add("is-scanning");
      $("verdict").hidden = true;
      const steps = STEPS[type] || STEPS.text;
      let i = 0;
      const busy = $("busy");
      busy.hidden = false;
      busy.textContent = steps[0];
      stepTimer = setInterval(() => {
        i = Math.min(i + 1, steps.length - 1);
        busy.textContent = steps[i];
      }, 5000);
    } else {
      instrument.classList.remove("is-scanning");
      $("busy").hidden = true;
      $("verdict").hidden = false;
    }
  }

  // ---------- errors ----------
  function messageFor(status, data) {
    const detail = typeof data?.detail === "string" ? data.detail : null;
    if (status === 400 || status === 413) return detail || "That input could not be used.";
    if (status === 422) return detail || "Something is missing or wrong in the request.";
    if (status === 502) return detail || "The server could not finish the check. Try again in a moment.";
    if (status === 500) return "The server is not set up correctly. Check its logs.";
    return "Something went wrong. Try again.";
  }

  // ---------- rendering ----------
  function langName(code) {
    if (!code || code === "unknown") return "another language";
    try {
      return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code;
    } catch {
      return code;
    }
  }

  const STANCE_TEXT = {
    supports: "Backs the claim",
    contradicts: "Disputes the claim",
    neutral: "Does not settle it",
  };
  const CLAIM_TEXT = {
    supported: "Supported",
    contradicted: "Contradicted",
    unverified: "Not verified",
  };

  function sourceItem(s) {
    const href = safeUrl(s.url);
    const title = s.title || s.domain || s.url;
    const stance = STANCE_TEXT[s.stance] ? s.stance : "neutral";
    return h("li", { class: "source" },
      h("p", { class: "source-domain", text: s.domain }),
      href ? h("a", { href, target: "_blank", rel: "noopener noreferrer", text: title }) : h("span", { text: title }),
      s.snippet ? h("p", { class: "source-snippet", text: s.snippet }) : null,
      h("span", { class: `chip chip-${stance}`, text: STANCE_TEXT[stance] }),
    );
  }

  function fillSources(listId, countId, items) {
    const list = $(listId);
    list.replaceChildren();
    $(countId).textContent = `(${items.length})`;
    if (!items.length) {
      list.append(h("li", { class: "empty", text: "No sources found in this group." }));
      return;
    }
    items.forEach((s) => list.append(sourceItem(s)));
  }

  function render(d) {
    const score = Math.max(0, Math.min(100, Math.round(Number(d.truth_score) || 0)));
    const tone = toneFor(score);

    // Truth meter
    instrument.classList.remove("is-scanning");
    instrument.dataset.tone = tone;
    requestAnimationFrame(() => setNeedle(score));
    countTo(score);
    const stamp = $("stamp");
    stamp.hidden = false;
    stamp.textContent = d.label || "";
    // restart the stamp animation on every result
    stamp.style.animation = "none"; void stamp.offsetWidth; stamp.style.animation = "";
    $("verdict").textContent = d.verdict || "";

    const conf = $("confidence");
    conf.hidden = false;
    conf.textContent = d.confidence === "low"
      ? "Confidence: low. Treat this result with caution."
      : `Confidence: ${d.confidence}.`;

    // Summary
    $("summary").textContent = d.summary || "";

    // Translation
    const translation = $("translation");
    translation.hidden = !d.was_translated;
    if (d.was_translated) {
      const name = langName(d.detected_language);
      $("translation-title").textContent = `Translated from ${name} to English`;
      $("orig-title").textContent = `Original (${name})`;
      const orig = $("orig-text");
      orig.textContent = d.original_text_preview || "";
      if (d.detected_language && d.detected_language !== "unknown") orig.setAttribute("lang", d.detected_language);
      else orig.removeAttribute("lang");
      $("eng-text").textContent = d.english_text_preview || "";
    }

    // Claims
    const claims = $("claims");
    claims.replaceChildren();
    const claimList = Array.isArray(d.claims) ? d.claims : [];
    if (!claimList.length) {
      claims.append(h("li", { class: "empty", text: "No individual claims could be checked." }));
    }
    claimList.forEach((c) => {
      const status = CLAIM_TEXT[c.status] ? c.status : "unverified";
      const links = (c.evidence_urls || [])
        .map((u) => ({ href: safeUrl(u), host: (() => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } })() }))
        .filter((x) => x.href);
      claims.append(h("li", { class: "claim" },
        h("span", { class: `chip chip-${status}`, text: CLAIM_TEXT[status] }),
        h("div", {},
          h("p", { class: "claim-text", text: c.claim }),
          links.length
            ? h("p", { class: "claim-links" }, "Evidence: ",
                links.map((l) => h("a", { href: l.href, target: "_blank", rel: "noopener noreferrer", text: l.host })))
            : null,
        ),
      ));
    });

    // Red flags
    const flags = Array.isArray(d.red_flags) ? d.red_flags : [];
    $("flags-block").hidden = flags.length === 0;
    const flagList = $("flags");
    flagList.replaceChildren(...flags.map((f) => h("li", { text: f })));

    // Reasoning
    $("reasoning").textContent = d.reasoning || "";

    // Sources by trust
    const src = d.sources || {};
    fillSources("list-most", "count-most", src.most_trusted || []);
    fillSources("list-least", "count-least", src.least_trusted || []);
    fillSources("list-mod", "count-mod", src.moderately_trusted || []);
    fillSources("list-unrated", "count-unrated", src.unrated || []);

    const queries = Array.isArray(d.search_queries) ? d.search_queries : [];
    $("queries").textContent = queries.length ? `Searches run: ${queries.join("; ")}` : "";

    $("details").hidden = false;
  }

  // ---------- submit ----------
  let inFlight = false;

  $("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (inFlight) return;
    clearError();

    const built = buildForm();
    if (built.error) { showError(built.error); return; }

    inFlight = true;
    $("details").hidden = true;
    setBusy(true, built.type);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

    try {
      const res = await fetch(`${API}/api/analyze`, { method: "POST", body: built.body, signal: ctrl.signal });
      let data = null;
      try { data = await res.json(); } catch { /* non-JSON error page */ }

      if (!res.ok) {
        setBusy(false);
        resetInstrument();
        showError(messageFor(res.status, data));
        return;
      }

      setBusy(false);
      render(data);
      if (window.matchMedia("(max-width: 860px)").matches) {
        instrument.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      }
    } catch (err) {
      setBusy(false);
      resetInstrument();
      if (err.name === "AbortError") {
        showError("The check took too long. The server may be waking up, so try again in a minute.");
      } else {
        showError(`Cannot reach the server at ${API}. Make sure it is running and that this page's address is listed in the backend's CORS_ORIGINS.`);
        checkServer();
      }
    } finally {
      clearTimeout(timer);
      inFlight = false;
    }
  });

  // Ctrl/Cmd + Enter submits from the text box
  $("text-input").addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") $("form").requestSubmit();
  });

  // ---------- file picking and drag and drop ----------
  fileInput.addEventListener("change", () => { showFileName(); clearError(); });

  ["dragenter", "dragover"].forEach((name) =>
    dropzone.addEventListener(name, (e) => { e.preventDefault(); dropzone.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach((name) =>
    dropzone.addEventListener(name, (e) => { e.preventDefault(); dropzone.classList.remove("is-over"); }));
  dropzone.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) {
      fileInput.files = e.dataTransfer.files;
      showFileName();
      clearError();
    }
  });

  typeSelect.addEventListener("change", applyType);

  // ---------- start over ----------
  $("again-btn").addEventListener("click", () => {
    $("text-input").value = "";
    $("url-input").value = "";
    fileInput.value = "";
    showFileName();
    clearError();
    $("details").hidden = true;
    resetInstrument();
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    typeSelect.focus({ preventScroll: true });
  });

  // ---------- start ----------
  buildGauge();
  applyType();
  resetInstrument();
  checkServer();
})();

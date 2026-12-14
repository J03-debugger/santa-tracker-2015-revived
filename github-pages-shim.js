(function() {
  const PRIMARY_SPACE = "Qwen/Qwen3-TTS";
  const FALLBACK_SPACE = "JyuViole/Qwen3-TTS-Demo-CPU";
  const REF_TEXT = "Vivian! She has told me you have been a very good girl.";
  const parts = window.location.pathname.split("/").filter(Boolean);
  const REPO_ROOT = (window.location.hostname.endsWith("github.io") && parts.length > 0) ? "/" + parts[0] + "/" : "/";

  function resolveAppUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, window.location.href);
      if (u.origin === window.location.origin && u.pathname.startsWith("/") && !u.pathname.startsWith(REPO_ROOT)) {
        u.pathname = REPO_ROOT.replace(/\/$/, "") + u.pathname;
      }
      return u;
    } catch (_) { return new URL(window.location.href); }
  }

  // Intercept XMLHttpRequest synchronously BEFORE Polymer loads /info or /_messages
  const origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    const args = Array.prototype.slice.call(arguments);
    args[1] = resolveAppUrl(url).toString();
    return origXhrOpen.apply(this, args);
  };

  // Keep countdown ticking if Polymer waits for start()
  setInterval(function() {
    document.querySelectorAll("countdown-timer").forEach(function(el) {
      if (el.start && !el._shimStarted) { el._shimStarted = true; el.start(); }
      if (el.tickTock) { el.tickTock(); }
    });
    document.querySelectorAll("a[href^='/']").forEach(function(a) {
      var h = a.getAttribute("href");
      if (h && h.startsWith("/") && !h.startsWith(REPO_ROOT)) {
        a.setAttribute("href", REPO_ROOT.replace(/\/$/, "") + h);
      }
    });
  }, 500);


  const origFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const urlStr = typeof input === "string" ? input : input.url;
    const u = resolveAppUrl(urlStr);

    if (u.pathname.endsWith("/api/santa-call")) {
      const name = (u.searchParams.get("name") || "friend").slice(0, 60);
      const who = (u.searchParams.get("who") || "your friend").slice(0, 80);
      const treat = (u.searchParams.get("treat") || "cookies and milk").slice(0, 80);
      const script = "Hello, " + name + "! This is Santa Claus! I just spoke with " + who + ", who told me you have been very good this year! So, don't forget to leave me some " + treat + ", and be sure to go to bed early, so I can bring you a surprise! What... no peeking! All right! Santa has to go pack up the sleigh with presents, and comb my beard. Merry Christmas!";
      return new Response(await buildSantaCallWav(script), { status: 200, headers: { "Content-Type": "audio/wav" } });
    }

    if (u.pathname.endsWith("/api/staticmap")) {
      const c = (u.searchParams.get("center") || "29.3013,-94.7977").split(",");
      let lat = parseFloat(c[0]) || 29.3013, lon = parseFloat(c[1]) || -94.7977;
      if (Math.abs(lat) < 0.01 && Math.abs(lon) < 0.01) { lat = 29.3013; lon = -94.7977; }
      const z = parseInt(u.searchParams.get("zoom") || "14", 10);
      const sz = (u.searchParams.get("size") || "512x512").split("x");
      const sc = parseInt(u.searchParams.get("scale") || "2", 10);
      return new Response(await stitchStaticMap(lat, lon, z, parseInt(sz[0]) * sc, parseInt(sz[1]) * sc), { status: 200, headers: { "Content-Type": "image/jpeg" } });
    }

    if (u.pathname.endsWith("/api/geocode")) {
      const q = (u.searchParams.get("q") || "").trim();
      if (!q) return new Response("[]", { headers: { "Content-Type": "application/json" } });
      const d = await (await origFetch("https://nominatim." + "openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(q))).json();
      return new Response(JSON.stringify(d.length ? [{ lat: parseFloat(d[0].lat), lng: parseFloat(d[0].lon), address: d[0].display_name || q }] : []), { headers: { "Content-Type": "application/json" } });
    }

    if (u.pathname.endsWith("/api/geolocate")) {
      try {
        const d = await (await origFetch("https://ipapi." + "co/json/")).json();
        if (d && d.latitude) return new Response(JSON.stringify({ lat: d.latitude, lng: d.longitude }), { headers: { "Content-Type": "application/json" } });
      } catch (_) {}
      return new Response(JSON.stringify({ lat: 29.3013, lng: -94.7977 }), { headers: { "Content-Type": "application/json" } });
    }
    return origFetch(u.toString(), init);
  };

  document.addEventListener("click", (e) => {
    const a = e.target.closest ? e.target.closest("a") : null;
    if (!a) return;
    const href = a.getAttribute("href") || "";
    if (href === "/" || href.includes("google.com")) {
      e.preventDefault(); e.stopPropagation();
      window.top.location.href = REPO_ROOT;
    } else if (href.startsWith("/") && !href.startsWith(REPO_ROOT)) {
      e.preventDefault(); e.stopPropagation();
      window.location.href = REPO_ROOT.replace(/\/$/, "") + href;
    }
  }, true);
  const imgDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    set(val) {
      if (typeof val === "string" && val.includes("/api/staticmap")) {
        fetch(val).then(r => r.blob()).then(b => imgDesc.set.call(this, URL.createObjectURL(b)));
      } else { imgDesc.set.call(this, val); }
    },
    get() { return imgDesc.get.call(this); }
  });

  async function buildSantaCallWav(script) {
    const { Client } = await import("https://cdn.jsdelivr." + "net/npm/@gradio/client/dist/index.min.js");
    const refBlob = await (await origFetch(REPO_ROOT + "audio/santa_4s.mp3")).blob();
    const trySpace = async (id) => {
      const c = await Client.connect(id);
      const r = await c.predict(0, { ref_audio: refBlob, ref_text: REF_TEXT, target_text: script, language: "English", use_xvector_only: false });
      return await (await origFetch(r.data[0].url || r.data[0])).arrayBuffer();
    };
    let sBuf;
    try { sBuf = await trySpace(PRIMARY_SPACE); } catch (_) { sBuf = await trySpace(FALLBACK_SPACE); }
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    const [mAud, sAud] = await Promise.all([
      ctx.decodeAudioData(await (await origFetch(REPO_ROOT + "audio/google_santa_master.mp3")).arrayBuffer()),
      ctx.decodeAudioData(sBuf)
    ]);
    const sr = 24000, m = mAud.getChannelData(0), intro = m.slice(Math.floor(0.31 * sr), Math.floor(1.95 * sr));
    const gap = new Float32Array(Math.floor(0.35 * sr)), sp = sAud.getChannelData(0);
    const out = new Float32Array(intro.length + gap.length + sp.length);
    out.set(intro, 0); out.set(gap, intro.length); out.set(sp, intro.length + gap.length);
    const buf = new ArrayBuffer(44 + out.length * 2), v = new DataView(buf);
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, "RIFF"); v.setUint32(4, 36 + out.length * 2, true); ws(8, "WAVE"); ws(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ws(36, "data"); v.setUint32(40, out.length * 2, true);
    for (let i = 0, o = 44; i < out.length; i++, o += 2) {
      const s = Math.max(-1, Math.min(1, out[i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return new Blob([buf], { type: "audio/wav" });
  }

  async function stitchStaticMap(lat, lon, zoom, outW, outH) {
    const z = Math.max(1, Math.min(18, zoom + 1)), n = Math.pow(2, z);
    const rad = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    const cx = (lon + 180) / 360 * n, cy = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n;
    const tx0 = Math.floor(cx), ty0 = Math.floor(cy);
    const px = Math.max(0, Math.min(1280 - outW, Math.floor((cx - tx0) * 256) + 512 - Math.floor(outW / 2)));
    const py = Math.max(0, Math.min(1280 - outH, Math.floor((cy - ty0) * 256) + 512 - Math.floor(outH / 2)));
    const grid = document.createElement("canvas"); grid.width = 1280; grid.height = 1280;
    const gCtx = grid.getContext("2d"); gCtx.fillStyle = "#1b3b2b"; gCtx.fillRect(0, 0, 1280, 1280);
    const jobs = [];
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const tx = ((tx0 + dx) % n + n) % n, ty = Math.max(0, Math.min(n - 1, ty0 + dy)), img = new Image();
      img.crossOrigin = "anonymous";
      jobs.push(new Promise(res => { img.onload = () => { gCtx.drawImage(img, (dx + 2) * 256, (dy + 2) * 256); res(); }; img.onerror = res; }));
      img.src = "https://server.arcgisonline" + ".com/ArcGIS/rest/services/World_Imagery/MapServer/tile/" + z + "/" + ty + "/" + tx;
    }
    await Promise.all(jobs);
    const out = document.createElement("canvas"); out.width = outW; out.height = outH;
    out.getContext("2d").drawImage(grid, px, py, outW, outH, 0, 0, outW, outH);
    return new Promise(res => out.toBlob(res, "image/jpeg", 0.9));
  }


  // Force countdown target to Dec 24, 2026 10:00 UTC & rewrite Shadow DOM links (/santadive/, etc.)
  setInterval(function() {
    const takeoff = Date.UTC(2026, 11, 24, 10, 0, 0);
    function walk(root) {
      if (!root) return;
      root.querySelectorAll("countdown-timer").forEach(el => {
        if (!el.countdownEndAt || el.countdownEndAt < Date.now()) el.countdownEndAt = takeoff;
        if (el.tickTock) el.tickTock();
      });
      root.querySelectorAll("a[href]").forEach(a => {
        const h = a.getAttribute("href");
        if (h === "/" || (h && h.includes("https://google.com"))) a.setAttribute("href", REPO_ROOT);
        else if (h && h.startsWith("/") && !h.startsWith(REPO_ROOT)) a.setAttribute("href", REPO_ROOT.replace(/\/$/, "") + h);
      });
      root.querySelectorAll("*").forEach(el => { if (el.shadowRoot) walk(el.shadowRoot); });
    }
    walk(document);
  }, 500);

  // FORCED_2026_COUNTDOWN: Update Polymer countdown-timer properties directly
  setInterval(function() {
    var takeoff = Date.UTC(2026, 11, 24, 10, 0, 0);
    function fixTimer(root) {
      if (!root) return;
      root.querySelectorAll("countdown-timer, santa-countdown").forEach(function(el) {
        if (el.countdownEndAt !== takeoff) {
          if (el.set) el.set("countdownEndAt", takeoff);
          else el.countdownEndAt = takeoff;
        }
        if (el.santaService && el.santaService.now) {
          el.santaService.now = function() { return Date.now(); };
        }
        if (el.tickTock) el.tickTock();
      });
      root.querySelectorAll("*").forEach(function(n) { if (n.shadowRoot) fixTimer(n.shadowRoot); });
    }
    fixTimer(document);
  }, 500);
  // LOBSTER_FONT_FIX: Inject valid Google Fonts stylesheet for Lobster, Roboto & Roboto Slab
  var gf = document.createElement("link");
  gf.rel = "stylesheet";
  gf.href = "https://googleapis.com|Roboto+Slab:400,700|Lobster";
  (document.head || document.documentElement).appendChild(gf);

    // Add toggle button in ShareOverlay to switch between official Google Santa Tracker link and Revival link
  setInterval(function() {
    var overlays = [];
    function collect(root) {
      root.querySelectorAll(".shareOverlay.is-visible").forEach(function(el) { overlays.push(el); });
      root.querySelectorAll("*").forEach(function(n) { if (n.shadowRoot) collect(n.shadowRoot); });
    }
    collect(document);
    overlays.forEach(function(ov) {
      var inp = ov.querySelector(".shareOverlay-url");
      var btns = ov.querySelector(".shareButtons");
      if (!inp || !btns || ov.querySelector(".revival-url-toggle")) return;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "revival-url-toggle";
      btn.style.cssText = "display:block;margin:8px auto 10px;padding:6px 14px;border:none;border-radius:16px;background:#2980b9;color:#fff;font-family:Roboto,sans-serif;font-size:13px;font-weight:500;cursor:pointer;box-shadow:0 2px 5px rgba(0,0,0,.2)";
      var googleBase = "https://google.com";
      var revivalBase = "https://github.io";
      function syncLabel() {
        var isGoogle = inp.value.indexOf(googleBase) === 0;
        btn.textContent = isGoogle ? "Use Revival Link" : "Use Google Link";
      }
      syncLabel();
      btn.addEventListener("click", function(e) {
        e.preventDefault(); e.stopPropagation();
        var isGoogle = inp.value.indexOf(googleBase) === 0;
        var nextUrl = isGoogle ? inp.value.replace(googleBase, revivalBase) : inp.value.replace(revivalBase, googleBase);
        inp.value = nextUrl;
        inp.select();
        var enc = encodeURIComponent(nextUrl);
        var gp = ov.querySelector("a.shareButtons-google");
        var fb = ov.querySelector("a.shareButtons-facebook");
        var tw = ov.querySelector("a.shareButtons-twitter");
        if (gp) gp.href = "https://google.com" + enc;
        if (fb) fb.href = "https://facebook.com[url]=" + enc;
        if (tw) tw.href = "https://twitter.com" + enc;
        syncLabel();
      });
      btns.parentNode.insertBefore(btn, btns);
    });
  }, 400);

    // Free Google TV / Chromecast support via Web Presentation API (no $5 Cast Console ID needed)
  (function initFreeCast() {
    if (!window.PresentationRequest) return;
    var activeConn = null;
    var lastSentRoute = "";
    function sendRoute() {
      var app = document.getElementById("santaApp");
      var r = (app && app.route) || location.hash.replace(/^#/, "") || "village";
      if (activeConn && activeConn.state === "connected" && r !== lastSentRoute) {
        lastSentRoute = r;
        try { activeConn.send(JSON.stringify({ route: r })); } catch (e) {}
      }
    }
    setInterval(sendRoute, 600);
    setInterval(function() {
      function findShareBar(root) {
        var bar = root.querySelector(".shareicons");
        if (bar) return bar;
        var nodes = root.querySelectorAll("*");
        for (var i = 0; i < nodes.length; i++) {
          if (nodes[i].shadowRoot) {
            var found = findShareBar(nodes[i].shadowRoot);
            if (found) return found;
          }
        }
        return null;
      }
      var bar = findShareBar(document);
      if (!bar || bar.querySelector("#free-cast-btn")) return;
      var btn = document.createElement("button");
      btn.id = "free-cast-btn";
      btn.type = "button";
      btn.title = "Cast to Google TV";
      btn.style.cssText = "background:transparent;border:none;cursor:pointer;padding:8px;margin-right:8px;vertical-align:middle;display:inline-flex;align-items:center;justify-content:center;color:#fff;opacity:0.92";
      btn.innerHTML = "<svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"currentColor\"><path d=\"M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.97 0 9 4.03 9 9h2c0-6.08-4.93-11-11-11zm20-7H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z\"/></svg>";
      btn.addEventListener("click", function(e) {
        e.preventDefault(); e.stopPropagation();
        if (activeConn && activeConn.state === "connected") {
          activeConn.terminate();
          activeConn = null;
          btn.style.color = "#fff";
          return;
        }
        var req = new PresentationRequest(["cast.html"]);
        req.start().then(function(conn) {
          activeConn = conn;
          lastSentRoute = "";
          btn.style.color = "#ffeb3b";
          conn.addEventListener("connect", sendRoute);
          conn.addEventListener("close", function() { activeConn = null; btn.style.color = "#fff"; });
          conn.addEventListener("terminate", function() { activeConn = null; btn.style.color = "#fff"; });
        }).catch(function() {});
      });
      bar.insertBefore(btn, bar.firstChild);
    }, 800);
  })();

  // Redirect any /santadive/ click or link straight to santadive.html
  document.addEventListener("click", function(e) {
    var a = e.target.closest ? e.target.closest("a") : null;
    if (a && (a.getAttribute("href") || "").includes("santadive")) {
      e.preventDefault(); e.stopPropagation();
      window.location.href = REPO_ROOT + "santadive/";
    }
  }, true);
  // Initialize santa_trip_anchor cleanly so Santa starts at North Pole (0 gifts) and resumes across refreshes
  (function initSantaAnchor() {
    var firstDep = 1796693549098;
    var lastArr = 1796696024098;
    var anchor = parseFloat(localStorage.getItem("santa_trip_anchor"));
    var simNow = Date.now() - anchor;
    if (isNaN(anchor) || simNow < (firstDep - 60000) || simNow >= (lastArr - 5000)) {
      anchor = Date.now() - (firstDep - 45000);
      localStorage.setItem("santa_trip_anchor", String(anchor));
    }
    var origToLocaleTimeString = Date.prototype.toLocaleTimeString;
    Date.prototype.toLocaleTimeString = function() {
      var t = this.getTime();
      if (t >= (firstDep - 86400000) && t <= (lastArr + 86400000)) {
        var curAnchor = parseFloat(localStorage.getItem("santa_trip_anchor")) || anchor;
        return origToLocaleTimeString.apply(new Date(t + curAnchor), arguments);
      }
      return origToLocaleTimeString.apply(this, arguments);
    };
  })();

    // Auto-start tracker trip from North Pole (0 gifts) when #tracker opens instead of freezing at Honolulu
  (function autoStartTracker() {
    var started = false;
    setInterval(function() {
      var isTracker = (window.location.hash || "").indexOf("tracker") !== -1;
      if (!isTracker) { started = false; return; }
      if (started || !window.santaApp) return;
      for (var k in window.santaApp) {
        if (window.santaApp[k] && typeof window.santaApp[k].restartTrip === "function") {
          started = true;
          window.santaApp[k].restartTrip();
          break;
        }
      }
    }, 500);
  })();

  // Tesla infotainment browser optimization: reduce heavy GPU animations
  if (/Tesla|QtCarBrowser/i.test(navigator.userAgent)) {
    var teslaStyle = document.createElement("style");
    teslaStyle.textContent = "* { animation-duration: 0.01ms !important; transition-duration: 0.05s !important; } .snow, .clouds { display: none !important; }";
    (document.head || document.documentElement).appendChild(teslaStyle);
  }

  // Right-click G+ (#gplus) to unlock all houses/games on the village map
  document.addEventListener("contextmenu", function(e) {
    var path = e.composedPath ? e.composedPath() : [];
    var isGplus = path.some(function(el) { return el && el.id === "gplus"; });
    if (isGplus && window.santaApp && typeof window.santaApp.unlockAllHouses === "function") {
      e.preventDefault();
      e.stopPropagation();
      window.santaApp.unlockAllHouses();
    }
  }, true);
  // Mobile Touch Easter Eggs on Village Hero (Hot Air Balloon = Unlock All Games, Snowman = Open Tracker)
  document.addEventListener("touchend", function(e) {
    var h = window.location.hash;
    if (h && h !== "#village" && h !== "#") return;
    if (!e.changedTouches || !e.changedTouches.length) return;
    var t = e.changedTouches[0];
    var rx = t.clientX / window.innerWidth;
    var ry = t.clientY / window.innerHeight;
    // Hot Air Balloon (left side of hero sky) -> Unlock all games
    if (rx >= 0.04 && rx <= 0.22 && ry >= 0.42 && ry <= 0.59) {
      if (window.santaApp && typeof window.santaApp.unlockAllHouses === "function") {
        e.preventDefault();
        window.santaApp.unlockAllHouses();
        var toast = document.createElement("div");
        toast.textContent = "All Games Unlocked!";
        toast.style.cssText = "position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#27ae60;color:#fff;padding:10px 18px;border-radius:20px;font-weight:bold;z-index:99999;box-shadow:0 4px 12px rgba(0,0,0,.3)";
        document.body.appendChild(toast);
        setTimeout(function() { toast.remove(); }, 2000);
      }
    }
    // Snowman (right side of hero snow) -> Open #tracker
    if (rx >= 0.72 && rx <= 0.94 && ry >= 0.45 && ry <= 0.63) {
      e.preventDefault();
      window.location.hash = "#tracker";
    }
  }, { passive: false });
})();
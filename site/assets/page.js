// Copy buttons and the latest build lines ([data-build]) and download links ([data-zip]). The build comes from
// /script/latest.json on this site (the same file the app and version.ps1 read); if that fails, the lines link to the
// releases page.
(function () {
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var t = document.createElement("textarea");
      t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select();
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(t); ok ? resolve() : reject();
    });
  }
  var home = document.querySelector(".bar .home");
  document.querySelectorAll("button[data-copy]").forEach(function (b) {
    b.addEventListener("click", function () {
      copyText(b.getAttribute("data-copy")).then(function () {
        b.textContent = "Copied"; b.classList.add("done");
        // A ring goes out from the orbit mark once (CSS, off with reduced motion).
        if (home) { home.classList.remove("pulse"); void home.offsetWidth; home.classList.add("pulse"); }
      }, function () { b.textContent = "Select and copy"; });
      setTimeout(function () { b.textContent = "Copy"; b.classList.remove("done"); }, 1600);
    });
  });

  // The Motion button: switches html.fx (every effect) at run time, keeps the choice in localStorage ("luma.motion")
  // and tells the scene ("luma-motion"). The view stays on what the visitor was reading although the pinned run
  // changes the page's height.
  var root = document.documentElement, motion = document.getElementById("motion");
  function motionOn() { return root.classList.contains("fx"); }
  function labelMotion() {
    if (!motion) return;
    motion.setAttribute("aria-pressed", String(motionOn()));
    motion.title = root.classList.contains("os-reduce") && !motionOn()
      ? "Your system asks for less motion; turn on to see the animations"
      : motionOn() ? "Turn the animations off" : "Turn the animations on";
  }
  labelMotion();
  if (motion) motion.addEventListener("click", function () {
    var anchor = document.elementFromPoint(window.innerWidth / 2, Math.min(window.innerHeight - 1, 120));
    var before = anchor ? anchor.getBoundingClientRect().top : 0;
    var on = !motionOn();
    root.classList.toggle("fx", on);
    try { localStorage.setItem("luma.motion", on ? "on" : "off"); } catch (e) { /* private mode: the choice lasts for this page */ }
    labelMotion();
    if (anchor && anchor.isConnected) window.scrollBy(0, anchor.getBoundingClientRect().top - before);
    window.dispatchEvent(new CustomEvent("luma-motion", { detail: { on: on } }));
  });

  // Reveals (they show only while html.fx is set): pictures uncover from left to right behind a scan line and
  // headings rise out of a mask, once each, when they come into view. Elements are always marked when seen, so
  // nothing stays covered when motion is switched on later.
  var reveal = document.querySelectorAll(".reveal, .head");
  {
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          var el = e.target, img = el.querySelector("img");
          io.unobserve(el);
          if (!img || img.complete) el.classList.add("in");
          else {
            img.addEventListener("load", function () { el.classList.add("in"); }, { once: true });
            img.addEventListener("error", function () { el.classList.add("in"); }, { once: true });
          }
        });
      }, { threshold: 0.2 });
      reveal.forEach(function (el) { io.observe(el); });
      window.lumaReveal = io; // keep a reference so the observer lives as long as the page
    } else {
      reveal.forEach(function (el) { el.classList.add("in"); });
    }
  }

  var lines = document.querySelectorAll("[data-build]");
  var zips = document.querySelectorAll("[data-zip]");
  var releases = "https://github.com/FIEF-nohell/luma-releases/releases";
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function two(n) { return (n < 10 ? "0" : "") + n; }
  function link(href, text) { var a = document.createElement("a"); a.href = href; a.textContent = text; return a; }
  function ago(t) {
    var s = (t - Date.now()) / 1000, rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    var steps = [[60, "second"], [60, "minute"], [24, "hour"], [7, "day"], [4.345, "week"], [12, "month"], [Infinity, "year"]];
    for (var i = 0; i < steps.length; i++) { if (Math.abs(s) < steps[i][0]) return rtf.format(Math.round(s), steps[i][1]); s /= steps[i][0]; }
  }
  function fallback() {
    lines.forEach(function (el) { el.textContent = "Latest build: "; el.appendChild(link(releases, "see the releases on GitHub")); });
  }
  var ctrl = window.AbortController ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 8000);
  fetch("/script/latest.json", { cache: "no-cache", signal: ctrl ? ctrl.signal : undefined })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
    .then(function (body) {
      clearTimeout(timer);
      var rel = JSON.parse(body);
      var t = new Date(rel.published || rel.build_time);
      if (!rel.tag || isNaN(t.getTime())) throw new Error("unexpected response");
      var stamp = t.getDate() + " " + months[t.getMonth()] + " " + t.getFullYear() + ", " + two(t.getHours()) + ":" + two(t.getMinutes());
      var times = [];
      lines.forEach(function (el) {
        var time = document.createElement("time");
        time.dateTime = t.toISOString(); time.title = t.toISOString().replace(".000Z", "Z") + " (UTC)";
        el.textContent = "Latest build: ";
        el.appendChild(link(rel.release_url || releases, rel.tag));
        el.appendChild(document.createTextNode(", published "));
        el.appendChild(time);
        times.push(time);
      });
      function tick() { times.forEach(function (time) { time.textContent = stamp + " (" + ago(t.getTime()) + ")"; }); }
      tick(); setInterval(tick, 60000);
      var a = rel.assets && rel.assets.zip;
      if (a && a.url) {
        zips.forEach(function (zip) {
          zip.href = a.url;
          if (a.size) zip.textContent = "Download the zip (" + Math.round(a.size / 1048576) + " MB)";
        });
      }
    })
    .catch(function () { clearTimeout(timer); fallback(); });
})();

// Copy buttons and the latest build line. The build comes from /script/latest.json on this site (the same file the
// app and version.ps1 read); if that fails, the line links to the releases page.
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
  document.querySelectorAll("button[data-copy]").forEach(function (b) {
    b.addEventListener("click", function () {
      copyText(b.getAttribute("data-copy")).then(function () { b.textContent = "Copied"; }, function () { b.textContent = "Select and copy"; });
      setTimeout(function () { b.textContent = "Copy"; }, 1600);
    });
  });

  var el = document.getElementById("build");
  var zip = document.getElementById("zip");
  var releases = "https://github.com/FIEF-nohell/luma-releases/releases";
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function two(n) { return (n < 10 ? "0" : "") + n; }
  function link(href, text) { var a = document.createElement("a"); a.href = href; a.textContent = text; return a; }
  function ago(t) {
    var s = (t - Date.now()) / 1000, rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    var steps = [[60, "second"], [60, "minute"], [24, "hour"], [7, "day"], [4.345, "week"], [12, "month"], [Infinity, "year"]];
    for (var i = 0; i < steps.length; i++) { if (Math.abs(s) < steps[i][0]) return rtf.format(Math.round(s), steps[i][1]); s /= steps[i][0]; }
  }
  function fallback() { el.textContent = "Latest build: "; el.appendChild(link(releases, "see the releases on GitHub")); }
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
      var time = document.createElement("time");
      time.dateTime = t.toISOString(); time.title = t.toISOString().replace(".000Z", "Z") + " (UTC)";
      el.textContent = "Latest build: ";
      el.appendChild(link(rel.release_url || releases, rel.tag));
      el.appendChild(document.createTextNode(", published "));
      el.appendChild(time);
      function tick() { time.textContent = stamp + " (" + ago(t.getTime()) + ")"; }
      tick(); setInterval(tick, 60000);
      var a = rel.assets && rel.assets.zip;
      if (a && a.url) {
        zip.href = a.url;
        if (a.size) zip.textContent = "Download the zip (" + Math.round(a.size / 1048576) + " MB)";
      }
    })
    .catch(function () { clearTimeout(timer); fallback(); });
})();

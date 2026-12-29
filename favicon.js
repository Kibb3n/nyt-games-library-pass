// Makes every NYT Games tab use your attached icon.
// Instead of just adding a second icon (which Firefox may rank below the site's own),
// this rewrites ALL of the site's icon links to point at your icon, and keeps doing so
// if the site re-adds or changes them.
(function () {
  let started = false;
  function start() {
  if (started) return;
  started = true;

  const ICON = NYT_PASS_ICON; // from icon.js
  const MARK = "data-nyt-lib-pass";
  const SEL =
    'link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]';

  // Firefox judges icons in batches, and in a batch that still holds the site's original .ico
  // that one wins. So once things settle, add our link again: a batch of its own, seen last.
  const ANNOUNCE_AFTER_MS = 500;
  let announceTimer;
  function announceSoon() {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      const ours = document.head && document.head.querySelector("link[" + MARK + "]");
      if (ours) document.head.appendChild(ours);
    }, ANNOUNCE_AFTER_MS);
  }

  function fix(link) {
    if (link.getAttribute("href") !== ICON) {
      link.setAttribute("href", ICON);
      announceSoon();
    }
    link.removeAttribute("sizes");
    link.removeAttribute("media");
    link.setAttribute("type", "image/png");
  }

  function apply() {
    const head = document.head;
    if (!head) return;
    if (!head.querySelector("link[" + MARK + "]")) {
      const ours = document.createElement("link");
      ours.setAttribute("rel", "icon");
      ours.setAttribute(MARK, "1");
      fix(ours);
      head.appendChild(ours);
    }
    document.querySelectorAll(SEL).forEach(fix);
  }

  // Watch <head> for icons being added/changed; watch <html> in case <head> shows up later or is replaced.
  const headObserver = new MutationObserver(apply);
  let watchedHead = null;
  function watchHead() {
    if (document.head && document.head !== watchedHead) {
      watchedHead = document.head;
      headObserver.observe(watchedHead, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href", "rel"],
      });
    }
  }
  function run() {
    watchHead();
    apply();
  }

  run();
  if (document.documentElement) {
    new MutationObserver(run).observe(document.documentElement, { childList: true });
  }
  document.addEventListener("DOMContentLoaded", run);
  window.addEventListener("load", () => {
    run();
    announceSoon();
  });

  // Diagnostic: tells you if the page's security policy refuses the icon.
  document.addEventListener("securitypolicyviolation", (e) => {
    if ((e.violatedDirective || "").startsWith("img-src")) {
      console.log("[NYT Library Pass] icon blocked by CSP:", e.violatedDirective, e.blockedURI);
    }
  });
  console.log("[NYT Library Pass] favicon script active");
  }

  // Setting lives in storage; default is ON. Turning it off needs a tab reload.
  browser.storage.local
    .get("settings")
    .then(({ settings }) => {
      if (!settings || settings.replaceIcon !== false) start();
    })
    .catch(() => start());
  browser.storage.onChanged.addListener((changes, area) => {
    const n = area === "local" && changes.settings && changes.settings.newValue;
    if (n && n.replaceIcon !== false) start();
  });
})();

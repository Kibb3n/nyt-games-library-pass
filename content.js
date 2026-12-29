// Runs only on NYT Games pages (see "matches" in manifest.json).
// Tells the background script when the page loads or becomes visible again;
// the background script decides whether a redemption is needed today.
function ping(trigger) {
  console.log("[NYT Library Pass] page seen:", trigger, location.href);
  browser.runtime.sendMessage({ type: "nyt-games-seen", trigger }).catch(() => {});
}

ping("load");

// Pinned tabs stay open for days, so also check whenever you come back to the tab/window.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") ping("visible");
});
window.addEventListener("focus", () => ping("visible"));

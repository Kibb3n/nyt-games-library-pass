// Library redemption link from:
// https://cuyahogalibrary.org/research-discover/resources-a-z/new-york-times-games
//
// That link opens a form with the code filled in, but nothing is redeemed until its "Redeem"
// button is clicked. The button just goes to the page below, which redeems as soon as it loads,
// so open that directly. If the library changes its link, update these two values from it.
const GIFT_CODE = "6e6acd315c4aee08";
const CAMPAIGN_ID = "8W8XR";
const REDEEM_URL =
  "https://www.nytimes.com/activate-access/access-code" +
  `?access_code=${GIFT_CODE}&source=access_code_redemption_lp:games&campaignId=${CAMPAIGN_ID}`;

const PASS_MS = 24 * 60 * 60 * 1000; // the library's pass lasts 24 hours
const ACTIVE_RECHECK_MS = 60 * 60 * 1000; // NYT says access is still active: look again after this

// Automatic redemptions open in a BACKGROUND tab (never switched to, never steals focus).
// Close that tab this long after a successful redeem. Set to null to leave it open
// (only do that if redeeming turns out to need a click on the page).
const CLOSE_TAB_AFTER_MS = 5000;

const CHECK_EVERY_MS = 10 * 60 * 1000; // how often to check whether the pass has run out
const RETRY_AFTER_MS = 15 * 60 * 1000; // wait this long before retrying a failed/abandoned attempt
const WATCH_MS = 15 * 60 * 1000; // how long to wait for you to finish logging in
const POLL_MS = 1000; // how often to look at what the redeem page is showing

const GAME_PATTERNS = [
  "*://*.nytimes.com/games",
  "*://*.nytimes.com/games/*",
  "*://*.nytimes.com/puzzles/*",
  "*://*.nytimes.com/crossword*",
];

// The page NYT moves to once the code has really been redeemed.
const CONFIRMED_PATH = "/activate-access/purchase-confirmation";

// What the redeem page shows when it did not redeem (data-testid of the view -> outcome).
const RESULT_VIEWS = {
  "already-subscriber-view": { ok: true, reason: "active", message: "" },
  "code-already-redeemed-view": {
    ok: false,
    reason: "rejected",
    message: "NYT says this code has already been redeemed.",
  },
  "code-expired-view": {
    ok: false,
    reason: "rejected",
    message: "NYT says the library's code has expired.",
  },
  "generic-error-view": {
    ok: false,
    reason: "rejected",
    message: "NYT had a problem redeeming the pass.",
  },
};

const DEFAULT_SETTINGS = {
  replaceIcon: true,
  wakeSleepingTabs: true,
  autoWithoutGamesTab: true, // redeem automatically even if no NYT Games tab is open
  showStatusPopup: true, // bottom-of-screen "done / not done" popup
};

// Firefox runs this as a Manifest V2 background page. Chrome only accepts Manifest V3, where it is
// a service worker: no DOM, stopped when idle, and a few APIs are named differently.
const IS_MV3 = browser.runtime.getManifest().manifest_version === 3;
const toolbarButton = IS_MV3 ? browser.action : browser.browserAction;

// Runs a self-contained function in a tab and returns its result.
async function runInTab(tabId, func, ...args) {
  if (IS_MV3) {
    const [res] = await browser.scripting.executeScript({ target: { tabId }, func, args });
    return res.result;
  }
  const [result] = await browser.tabs.executeScript(tabId, {
    code: `(${func})(...${JSON.stringify(args)})`,
  });
  return result;
}

function runFilesInTab(tabId, files) {
  if (IS_MV3) return browser.scripting.executeScript({ target: { tabId }, files });
  return Promise.all(files.map((file) => browser.tabs.executeScript(tabId, { file })));
}

const log = (...a) => console.log("[NYT Library Pass]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getSettings() {
  const { settings } = await browser.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

function todayKey() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Looks like a NYT login / account page rather than the redeem result?
function isAuthUrl(u) {
  try {
    const url = new URL(u);
    return (
      url.hostname === "myaccount.nytimes.com" ||
      /\/(auth|login|register)(\/|$)/i.test(url.pathname)
    );
  } catch (e) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Toolbar badge
// ---------------------------------------------------------------------------
async function updateStatus() {
  const { activeUntil, lastRedeemedAt, lastFailure } = await browser.storage.local.get([
    "activeUntil",
    "lastRedeemedAt",
    "lastFailure",
  ]);
  if (activeUntil > Date.now()) {
    const time = lastRedeemedAt
      ? new Date(lastRedeemedAt).toLocaleString([], {
          weekday: "short",
          hour: "numeric",
          minute: "2-digit",
        })
      : null;
    await toolbarButton.setBadgeBackgroundColor({ color: "#3a9d3f" });
    await toolbarButton.setBadgeText({ text: "✓" });
    await toolbarButton.setTitle({
      title: `${time ? `Redeemed ${time}` : "Access is active"}. Click to redeem again.`,
    });
  } else if (lastFailure && lastFailure.day === todayKey()) {
    await toolbarButton.setBadgeBackgroundColor({ color: "#c0392b" });
    await toolbarButton.setBadgeText({ text: "!" });
    await toolbarButton.setTitle({
      title: `Not redeemed: ${lastFailure.message} Click to try again.`,
    });
  } else {
    await toolbarButton.setBadgeText({ text: "" });
    await toolbarButton.setTitle({
      title: "Not redeemed yet. Click to redeem now.",
    });
  }
}

// ---------------------------------------------------------------------------
// Bottom-of-screen status popup (toast)
// ---------------------------------------------------------------------------
// Injects toast.js into the active tab of the window you are using. If that is impossible
// (about: pages, etc.) it stays quiet; the toolbar badge still shows the state.
async function injectToast(cfg) {
  try {
    const wins = await browser.windows.getAll({ windowTypes: ["normal"] });
    const win =
      wins.find((w) => w.focused) || wins.find((w) => w.state !== "minimized") || wins[0];
    if (!win) return { injected: false, focused: false };
    const [tab] = await browser.tabs.query({ active: true, windowId: win.id });
    if (!tab) return { injected: false, focused: false };
    await runInTab(
      tab.id,
      (c) => {
        window.__nytPassToast = c;
      },
      cfg
    );
    await runFilesInTab(tab.id, IS_MV3 ? ["compat.js", "toast.js"] : ["toast.js"]);
    return { injected: true, focused: !!win.focused };
  } catch (e) {
    log("could not show page toast:", e && e.message);
    return { injected: false, focused: false };
  }
}

// cfg: { kind: "success" | "warn" | "error", title, text, actions: [{id,label}], autoHideMs }
async function showStatus(cfg) {
  const settings = await getSettings();
  if (!settings.showStatusPopup) return;
  await injectToast(cfg);
}

// ---------------------------------------------------------------------------
// Game tabs
// ---------------------------------------------------------------------------
function getGameTabs() {
  return browser.tabs.query({ url: GAME_PATTERNS });
}

// Load any NYT Games tabs that are currently unloaded, without switching to them.
async function wakeSleepingGameTabs() {
  // Optional - toggled on the extension's options page (default on).
  const { settings } = await browser.storage.local.get("settings");
  if (settings && settings.wakeSleepingTabs === false) return;
  const sleeping = await browser.tabs.query({ url: GAME_PATTERNS, discarded: true });
  for (const tab of sleeping) {
    log("waking sleeping tab", tab.id, tab.url);
    try {
      await browser.tabs.reload(tab.id);
      await sleep(1500);
      const now = await browser.tabs.get(tab.id);
      if (now.discarded) await browser.tabs.update(tab.id, { url: tab.url }); // fallback
    } catch (e) {
      console.error("[NYT Library Pass] could not wake tab:", e);
    }
  }
}

// Reload open NYT Games tabs so they pick up the new access.
// For timer-triggered redemptions, leave alone a tab you're actively looking at.
async function reloadGameTabs(trigger) {
  const timerTriggered = trigger === "interval" || trigger === "startup";
  for (const tab of await getGameTabs()) {
    if (timerTriggered && tab.active) {
      const win = await browser.windows.get(tab.windowId);
      if (win.focused) continue;
    }
    browser.tabs.reload(tab.id);
  }
}

// ---------------------------------------------------------------------------
// Icon of closed essentials
// ---------------------------------------------------------------------------
// Closing a Zen essential only unloads it, and Zen then puts back the icon it saved when the
// tab was pinned (NYT's own). favicon.js can't run in an unloaded tab, so load the tab briefly
// in the background to get your icon back, then unload it again.
const ICON_SETTLE_MS = 1000; // let Zen finish closing the tab first
const ICON_WAIT_MS = 20000; // give up if the page hasn't shown your icon by then
const restoringIcon = new Set();

// Firefox re-encodes tab icons, so compare what they look like rather than their data.
async function iconPixels(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, 32, 32);
  return ctx.getImageData(0, 0, 32, 32).data;
}

async function isOurIcon(url) {
  if (!url || !url.startsWith("data:")) return false;
  try {
    const [a, b] = await Promise.all([iconPixels(url), iconPixels(NYT_PASS_ICON)]);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
    return diff / a.length < 8; // out of 255
  } catch (e) {
    return false;
  }
}

async function restoreIcon(tabId) {
  if (restoringIcon.has(tabId)) return;
  restoringIcon.add(tabId);
  try {
    if (!(await getSettings()).replaceIcon) return;
    await sleep(ICON_SETTLE_MS);
    let tab = await browser.tabs.get(tabId);
    if (!tab.discarded || (await isOurIcon(tab.favIconUrl))) return;
    log("restoring the icon of closed tab", tabId);
    await browser.tabs.reload(tabId);
    const giveUpAt = Date.now() + ICON_WAIT_MS;
    let steady = 0; // checks in a row that showed your icon on the finished page
    while (steady < 3 && Date.now() < giveUpAt) {
      await sleep(500);
      tab = await browser.tabs.get(tabId);
      const ready = !tab.discarded && tab.status === "complete";
      steady = ready && (await isOurIcon(tab.favIconUrl)) ? steady + 1 : 0;
    }
    // Leave it loaded if you opened it in the meantime.
    if (steady && !tab.active) await browser.tabs.discard(tabId);
  } catch (e) {
    log("could not restore the icon:", e && e.message); // e.g. the tab is gone
  } finally {
    restoringIcon.delete(tabId);
  }
}

// Only Zen does this, and Chrome doesn't support filtered listeners.
if (!IS_MV3) {
  browser.tabs.onUpdated.addListener(
    (tabId, info, tab) => {
      if (tab.pinned && tab.discarded) restoreIcon(tabId);
    },
    { urls: GAME_PATTERNS, properties: ["favIconUrl", "discarded"] }
  );
}

// ---------------------------------------------------------------------------
// Redeeming (in a background tab)
// ---------------------------------------------------------------------------
function closeTab(tabId) {
  return browser.tabs.remove(tabId).catch(() => {});
}

// Which of RESULT_VIEWS the redeem tab is showing, if any.
async function readResultView(tabId) {
  try {
    return await runInTab(
      tabId,
      (ids) => ids.find((id) => document.querySelector(`[data-testid="${id}"]`)) || null,
      Object.keys(RESULT_VIEWS)
    );
  } catch (e) {
    return null; // still loading, or a page we can't look into
  }
}

function isConfirmedUrl(u) {
  try {
    return new URL(u).pathname.startsWith(CONFIRMED_PATH);
  } catch (e) {
    return false;
  }
}

// What the redeem tab is currently doing, so a second request reuses it instead of opening another.
let current = null; // { trigger, tabId, promise }

// Opens the redeem tab and watches it. Resolves with { ok, reason, message }.
// "Done" only once NYT shows its confirmation page (or says access is already active).
async function runRedeem(trigger) {
  await browser.storage.local.set({ lastAttempt: Date.now() });

  let tab;
  try {
    tab = await browser.tabs.create({ url: REDEEM_URL, active: trigger === "manual" });
  } catch (e) {
    console.error("[NYT Library Pass] could not open redeem tab:", e);
    return { ok: false, reason: "error", message: "Couldn't open the redeem page." };
  }
  current.tabId = tab.id;
  log("redeem tab opened, trigger:", trigger);

  return new Promise((resolve) => {
    let flagged = false;
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(poll);
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.tabs.onRemoved.removeListener(onRemoved);
      if (!result.ok && result.reason !== "closed") closeTab(tab.id);
      resolve(result);
    };

    const onRemoved = (id) => {
      if (id !== tab.id) return;
      log("redeem tab closed before finishing");
      finish({
        ok: false,
        reason: "closed",
        message: "The redeem tab was closed before it finished.",
      });
    };

    const check = async (url) => {
      if (settled) return;
      if (isConfirmedUrl(url)) {
        log("NYT confirmed the redemption");
        finish({ ok: true, reason: "ok", message: "" });
        return;
      }
      if (isAuthUrl(url)) {
        // Not logged in. Stay out of the way: the tab remains in the background and keeps
        // waiting; the status popup offers a button to open it if you want to log in.
        if (!flagged) {
          flagged = true;
          log("NYT wants a log in");
          if (trigger !== "manual") {
            showStatus({
              kind: "warn",
              title: "Library pass not redeemed yet",
              text: "NYT wants you to log in. It will finish on its own once you do.",
              actions: [{ id: "show-tab", label: "Open it" }],
            });
          }
        }
        return;
      }
      const view = await readResultView(tab.id);
      if (view) {
        log("redeem page shows:", view);
        finish(RESULT_VIEWS[view]);
      }
    };

    const onUpdated = (id, info) => {
      if (id === tab.id && info.url) check(info.url);
    };

    // The page redeems and shows its result without a new page load, so keep looking.
    const poll = setInterval(() => {
      browser.tabs
        .get(tab.id)
        .then((t) => check(t.url))
        .catch(() => {});
    }, POLL_MS);

    const timer = setTimeout(() => {
      log("gave up waiting for the redeem tab");
      finish({
        ok: false,
        reason: flagged ? "login" : "timeout",
        message: flagged
          ? "NYT needed a log in and it wasn't completed."
          : "NYT never confirmed the redemption.",
      });
    }, WATCH_MS);

    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.onRemoved.addListener(onRemoved);
  });
}

// Run one redemption and handle the outcome (state, badge, tab reload, status popup).
function redeem(trigger) {
  if (current) {
    // Already running: only bring it forward if YOU just clicked the toolbar button.
    if (trigger === "manual" && current.tabId != null) {
      browser.tabs.update(current.tabId, { active: true }).catch(() => {});
    }
    return current.promise;
  }
  current = { trigger, tabId: null, promise: null };
  const me = current;

  me.promise = (async () => {
    const result = await runRedeem(trigger);
    if (result.ok) {
      const now = Date.now();
      if (result.reason === "active") {
        // Earlier access hasn't run out. NYT doesn't say when it will, so look again later.
        await browser.storage.local.set({ activeUntil: now + ACTIVE_RECHECK_MS });
      } else {
        await browser.storage.local.set({ activeUntil: now + PASS_MS, lastRedeemedAt: now });
      }
      await browser.storage.local.remove("lastFailure");
      updateStatus();
      if (CLOSE_TAB_AFTER_MS != null && me.tabId != null) {
        setTimeout(() => closeTab(me.tabId), CLOSE_TAB_AFTER_MS);
      }
      if (result.reason === "active") {
        if (trigger === "manual") {
          showStatus({
            kind: "success",
            title: "NYT Games access is already active",
            text: "It will be redeemed again once it runs out.",
            autoHideMs: 7000,
          });
        }
        return result;
      }
      await reloadGameTabs(trigger);
      await sleep(2000); // let a reloaded games tab come back before drawing the popup on it
      showStatus({
        kind: "success",
        title: "NYT Games library pass redeemed",
        text: "You're all set for the next 24 hours.",
        autoHideMs: 7000,
      });
    } else {
      const { lastFailure: previous } = await browser.storage.local.get("lastFailure");
      await browser.storage.local.set({
        lastFailure: {
          day: todayKey(),
          reason: result.reason,
          message: result.message,
          at: Date.now(),
        },
      });
      updateStatus();
      // Automatic retries that fail the same way again only update the badge.
      const repeat =
        previous && previous.day === todayKey() && previous.message === result.message;
      if (repeat && trigger !== "manual") return result;
      showStatus({
        kind: "error",
        title: "NYT Games library pass NOT redeemed",
        text: result.message,
        actions: [{ id: "retry", label: "Try again" }],
      });
    }
    return result;
  })()
    .catch((e) => {
      console.error("[NYT Library Pass] error:", e);
      return { ok: false, reason: "error", message: String(e && e.message) };
    })
    .finally(() => {
      if (current === me) current = null;
    });

  return me.promise;
}

// Automatic entry point: decides whether a redemption is needed right now.
function redeemIfNeeded(trigger) {
  return (async () => {
    const { activeUntil, lastAttempt, lastFailure } = await browser.storage.local.get([
      "activeUntil",
      "lastAttempt",
      "lastFailure",
    ]);
    if (activeUntil > Date.now()) {
      log("access still active, skipping. trigger:", trigger);
      return;
    }
    if (current) return current.promise;
    if (lastAttempt && Date.now() - lastAttempt < RETRY_AFTER_MS) {
      log("recent attempt not finished, waiting before retrying. trigger:", trigger);
      return;
    }
    const timer = trigger === "interval" || trigger === "startup";
    if (timer) {
      // Don't nag: if today's attempt failed because NYT wanted a login, wait until you
      // open a NYT Games tab (or click the toolbar button) instead of re-popping every 15 min.
      if (lastFailure && lastFailure.day === todayKey() && lastFailure.reason === "login") return;
      const settings = await getSettings();
      if (!settings.autoWithoutGamesTab && (await getGameTabs()).length === 0) return;
    }
    return redeem(trigger);
  })().catch((e) => console.error("[NYT Library Pass] error:", e));
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
browser.runtime.onMessage.addListener((msg) => {
  if (!msg) return;
  if (msg.type === "nyt-games-seen") redeemIfNeeded(msg.trigger); // fire and forget
  if (msg.type === "nyt-toast-action") {
    if (msg.action === "show-tab" && current && current.tabId != null) {
      browser.tabs.update(current.tabId, { active: true }).catch(() => {});
    } else if (msg.action === "retry") {
      redeem("manual");
    }
  }
});

// Fresh install/update: forget any stale "already redeemed" flag from earlier versions.
browser.runtime.onInstalled.addListener(async () => {
  await browser.storage.local.remove([
    "lastRedeemed", // written by 1.5.1 and earlier
    "activeUntil",
    "lastRedeemedAt",
    "lastAttempt",
    "lastFailure",
  ]);
  updateStatus();
});

function periodicCheck() {
  updateStatus();
  redeemIfNeeded("interval");
}

function onBrowserStart() {
  // Redeem automatically (no games tab needed unless you turn that off).
  setTimeout(() => redeemIfNeeded("startup"), 5000);
  // Wake sleeping tabs. Tried twice because the browser may still be restoring tabs.
  setTimeout(wakeSleepingGameTabs, 8000);
  if (IS_MV3) browser.alarms.create("wake-tabs", { delayInMinutes: 40 / 60 });
  else setTimeout(wakeSleepingGameTabs, 40000);
}

updateStatus();
if (IS_MV3) {
  // Chrome stops the service worker when idle, which kills long timers, and runs this file again
  // each time it wakes. So use alarms, and only do the startup work on a real browser start.
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "check") periodicCheck();
    if (alarm.name === "wake-tabs") wakeSleepingGameTabs();
  });
  browser.alarms.get("check").then((existing) => {
    if (!existing) browser.alarms.create("check", { periodInMinutes: CHECK_EVERY_MS / 60000 });
  });
  browser.runtime.onStartup.addListener(onBrowserStart);
  browser.runtime.onInstalled.addListener(onBrowserStart);
} else {
  setInterval(periodicCheck, CHECK_EVERY_MS);
  onBrowserStart();
}

// Toolbar button: redeem right now (you asked, so the tab opens in front).
toolbarButton.onClicked.addListener(() => {
  redeem("manual");
});

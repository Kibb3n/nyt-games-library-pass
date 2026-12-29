const DEFAULTS = {
  replaceIcon: true,
  wakeSleepingTabs: true,
  autoWithoutGamesTab: true,
  showStatusPopup: true,
};
const ids = Object.keys(DEFAULTS);
const saved = document.getElementById("saved");

async function load() {
  const { settings } = await browser.storage.local.get("settings");
  const s = { ...DEFAULTS, ...(settings || {}) };
  for (const id of ids) document.getElementById(id).checked = s[id];
}

async function save() {
  const s = {};
  for (const id of ids) s[id] = document.getElementById(id).checked;
  await browser.storage.local.set({ settings: s });
  saved.classList.add("show");
  setTimeout(() => saved.classList.remove("show"), 1200);
}

for (const id of ids) document.getElementById(id).addEventListener("change", save);
load();

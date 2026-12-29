// Injected on demand by background.js into the tab you're looking at.
// Draws a small status popup at the bottom of the page (inside a shadow root, so the
// site's CSS can't touch it and it can't touch the site).
(function () {
  const cfg = window.__nytPassToast;
  delete window.__nytPassToast;
  if (!cfg) return;

  const HOST_ID = "nyt-library-pass-toast";
  const old = document.getElementById(HOST_ID);
  if (old) old.remove();

  const colors = {
    success: { bar: "#3a9d3f", icon: "✓" },
    warn: { bar: "#d98a00", icon: "!" },
    error: { bar: "#c0392b", icon: "✕" },
  };
  const c = colors[cfg.kind] || colors.error;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "all:initial;position:fixed;left:0;right:0;bottom:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    .wrap { display:flex; justify-content:center; padding:0 16px 24px; pointer-events:none; }
    .toast {
      pointer-events:auto; display:flex; align-items:center; gap:12px;
      max-width:min(520px, 100%); padding:12px 14px 12px 12px;
      background:#1f1f1f; color:#fff; border-radius:10px;
      border-left:5px solid ${c.bar};
      box-shadow:0 8px 28px rgba(0,0,0,.35);
      font:14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
      transform:translateY(24px); opacity:0; transition:transform .25s ease, opacity .25s ease;
    }
    .toast.in { transform:none; opacity:1; }
    @media (prefers-reduced-motion: reduce) { .toast { transition:none; } }
    .icon {
      flex:none; width:24px; height:24px; border-radius:50%;
      background:${c.bar}; display:grid; place-items:center; font-weight:700; font-size:14px;
    }
    .body { flex:1; min-width:0; }
    .title { font-weight:600; }
    .text { opacity:.8; font-size:13px; margin-top:2px; }
    .actions { display:flex; gap:6px; flex:none; }
    button {
      font:inherit; font-size:13px; font-weight:600; cursor:pointer;
      border:0; border-radius:6px; padding:6px 10px;
      background:#fff; color:#1f1f1f;
    }
    button.ghost { background:transparent; color:#fff; opacity:.7; padding:6px 8px; }
    button:hover { filter:brightness(.92); }
    button.ghost:hover { opacity:1; filter:none; }
  `;

  const wrap = document.createElement("div");
  wrap.className = "wrap";
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", cfg.kind === "success" ? "status" : "alert");

  const icon = document.createElement("div");
  icon.className = "icon";
  icon.textContent = c.icon;

  const body = document.createElement("div");
  body.className = "body";
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = cfg.title || "";
  body.appendChild(title);
  if (cfg.text) {
    const text = document.createElement("div");
    text.className = "text";
    text.textContent = cfg.text;
    body.appendChild(text);
  }

  const actions = document.createElement("div");
  actions.className = "actions";

  let hideTimer;
  function close() {
    clearTimeout(hideTimer);
    toast.classList.remove("in");
    setTimeout(() => host.remove(), 300);
  }

  for (const a of cfg.actions || []) {
    const b = document.createElement("button");
    b.textContent = a.label;
    b.addEventListener("click", () => {
      browser.runtime.sendMessage({ type: "nyt-toast-action", action: a.id }).catch(() => {});
      close();
    });
    actions.appendChild(b);
  }
  const dismiss = document.createElement("button");
  dismiss.className = "ghost";
  dismiss.setAttribute("aria-label", "Dismiss");
  dismiss.textContent = "✕";
  dismiss.addEventListener("click", close);
  actions.appendChild(dismiss);

  toast.append(icon, body, actions);
  wrap.appendChild(toast);
  root.append(style, wrap);
  (document.body || document.documentElement).appendChild(host);

  requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add("in")));
  if (cfg.autoHideMs) hideTimer = setTimeout(close, cfg.autoHideMs);
})();

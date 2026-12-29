NYT Games Library Pass (Firefox / Zen / Chrome) v1.6.0

What it does
- Redeems the library pass automatically whenever the last one has run out (it lasts 24 hours).
  Checks when the browser starts, every 10 minutes after that, and whenever a NYT Games tab
  (nytimes.com/games, /puzzles, /crossword) is loaded or shown again. No NYT Games tab needs to
  be open (turn this off in the options page if you want tab-only behaviour).
- Opens the page behind NYT's "Redeem" button directly, so there is nothing to type or click.
  It only counts as redeemed once NYT shows its confirmation page. If NYT says your access is
  still active, it checks again an hour later.
- Automatic redemptions load in a background tab that is never switched to (no focus stealing).
  It closes itself a few seconds after a successful redeem.
- A small popup at the bottom of the page you're on tells you the outcome:
    green  = redeemed
    orange = not yet, NYT wants you to log in (button: "Open it" shows the waiting tab)
    red    = NOT redeemed, with a "Try again" button
  The toolbar badge shows the same thing (check = done, ! = failed). It can't draw on browser
  pages like New Tab; the badge still updates there.
- If NYT wants a login, nothing is forced on you: the tab waits in the background and finishes
  on its own if you log in. It won't re-open every 15 minutes; it retries when you next open a
  NYT Games tab or click the toolbar button.
- After a successful redeem, open NYT Games tabs are reloaded to pick up access.
- Sets the NYT Games tab icon to your attached icon (also the toolbar/add-on icon).
  Zen only: when you close an essential, Zen puts the old icon back; the extension reloads the tab in
  the background for a few seconds to restore yours, then unloads it again.
- Toolbar button = redeem again right now (opens the tab in front, since you asked).

Download: the GitHub Releases page has one zip for Firefox / Zen and one for Chrome.
Or make both yourself (they end up in dist/): ./build.sh
The code is shared; only the manifest and service-worker.js in chrome/ are specific to Chrome.

Install in Chrome 120 or newer: unzip the Chrome zip into a folder you'll keep, open
chrome://extensions, turn on Developer mode, click "Load unpacked" and pick that folder.

Install in Zen, Firefox Developer Edition or ESR: in about:config set xpinstall.signatures.required
to false, then about:addons -> gear -> Install Add-on From File -> the Firefox .zip.
Install in regular Firefox: it only accepts signed add-ons. Upload the Firefox .zip as "unlisted" (free) at
https://addons.mozilla.org/developers/ and install the signed .xpi it gives you.
Try it until the next restart: about:debugging#/runtime/this-firefox -> Load Temporary Add-on -> the Firefox .zip.

Permissions: "<all_urls>" is only used to draw the bottom-of-page popup on whatever page you're on.

Tweaks (top of background.js): GIFT_CODE / CAMPAIGN_ID (if the library changes its link),
CLOSE_TAB_AFTER_MS (null = leave the redeem tab open).

// Chrome calls the extension API "chrome", Firefox calls it "browser". Use "browser" everywhere.
globalThis.browser ??= globalThis.chrome;

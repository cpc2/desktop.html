namespace DesktopHtml.App;

/// <summary>The script that runs before a page's own and gives it window.desktop.</summary>
internal static class DesktopBridgeBootstrap
{
    public const string Script = """
(() => {
  if (window.desktop || !window.chrome?.webview) {
    return;
  }

  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();

  // Messages posted while the navigation is still settling are silently
  // dropped by WebView2 in both directions, which loses bridge calls made
  // while the document is parsing (e.g. an inline script's initial data
  // load). Queue outbound messages and ping the host with "bridgeHello"
  // until it acknowledges with a "bridgeReady" event; only then flush.
  let bridgeReady = false;
  const outbox = [];

  function send(payload) {
    if (bridgeReady) {
      chrome.webview.postMessage(payload);
    } else {
      outbox.push(payload);
    }
  }

  function markReady() {
    if (bridgeReady) {
      return;
    }
    bridgeReady = true;
    clearInterval(helloTimer);
    while (outbox.length) {
      chrome.webview.postMessage(outbox.shift());
    }
  }

  const helloStarted = Date.now();
  const helloTimer = setInterval(() => {
    if (Date.now() - helloStarted > 15000) {
      // No ack — assume an old host without the handshake and post directly.
      markReady();
      return;
    }
    chrome.webview.postMessage({ bridgeHello: true });
  }, 100);
  chrome.webview.postMessage({ bridgeHello: true });

  // Frame-rate cap (performance.targetFrameRate and pauseWhenOnBattery).
  // Uncapped, requests go straight to the browser; capped, callbacks collect
  // until the next frame that is due. Also counts the frames a skin asks for.
  const nativeRequestFrame = window.requestAnimationFrame.bind(window);
  const nativeCancelFrame = window.cancelAnimationFrame.bind(window);
  const cappedFrames = new Map();
  let frameInterval = 0;
  let nextFrameHandle = 0x40000000; // far above any handle the browser gives out
  let frameArmed = false;
  let frameDue = 0;
  let lastFrameTime = -1;
  let frameCount = 0;

  function armFrame() {
    if (frameArmed || !cappedFrames.size) {
      return;
    }
    frameArmed = true;
    const wait = frameDue - performance.now();
    if (wait > 20) {
      // Sleep through the skipped frames instead of waking for each of them.
      setTimeout(() => nativeRequestFrame(runCappedFrame), wait - 12);
    } else {
      nativeRequestFrame(runCappedFrame);
    }
  }

  function runCappedFrame(time) {
    frameArmed = false;
    if (time < frameDue - 2) {
      armFrame();
      return;
    }
    frameDue = Math.max(frameDue + frameInterval, time + frameInterval / 2);
    const callbacks = [...cappedFrames.values()];
    cappedFrames.clear();
    for (const callback of callbacks) {
      try { callback(time); } catch (e) { reportError(e); }
    }
    armFrame();
  }

  function setFrameRate(fps) {
    frameInterval = fps > 0 ? 1000 / fps : 0;
    frameDue = 0;
  }

  window.requestAnimationFrame = callback => {
    const time = document.timeline.currentTime;
    if (time !== lastFrameTime) {
      lastFrameTime = time;
      frameCount++;
    }
    if (!frameInterval) {
      return nativeRequestFrame(callback);
    }
    const handle = nextFrameHandle++;
    cappedFrames.set(handle, callback);
    armFrame();
    return handle;
  };

  window.cancelAnimationFrame = handle => {
    if (!cappedFrames.delete(handle)) {
      nativeCancelFrame(handle);
    }
  };

  // Console mirror for `desktop-html skin console`, so whoever writes a skin
  // can see its output and errors without opening developer tools.
  const consoleBurst = 50;
  let consoleBudget = consoleBurst;
  let consoleDropped = 0;
  let consoleRefill = Date.now();

  function describe(value) {
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.stack || String(value);
    if (typeof value === "object" && value !== null) {
      try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
    }
    return String(value);
  }

  function mirror(level, args, source) {
    const now = Date.now();
    if (now - consoleRefill >= 1000) {
      consoleBudget = consoleBurst;
      consoleRefill = now;
      if (consoleDropped) {
        const dropped = consoleDropped;
        consoleDropped = 0;
        mirror("warn", [`(${dropped} more console messages were skipped)`]);
      }
    }
    if (consoleBudget <= 0) {
      consoleDropped++;
      return;
    }
    consoleBudget--;
    try {
      const text = args.map(describe).join(" ").slice(0, 4000);
      send({ bridgeConsole: { level, text, source } });
    } catch { }
  }

  for (const level of ["debug", "log", "info", "warn", "error"]) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      mirror(level, args);
    };
  }

  window.addEventListener("error", event => {
    if (event instanceof ErrorEvent) {
      const source = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined;
      mirror("error", [event.error ?? event.message], source);
    } else if (event.target && event.target !== window) {
      mirror("error", [`Failed to load <${event.target.localName}>`], event.target.currentSrc || event.target.src || event.target.href || undefined);
    }
  }, true);

  window.addEventListener("unhandledrejection", event => {
    mirror("error", ["Unhandled rejection:", event.reason]);
  });

  function rejectFromError(error) {
    const nativeError = new Error(error?.message || "Native bridge call failed.");
    nativeError.code = error?.code || "BRIDGE_ERROR";
    nativeError.details = error?.details || null;
    return nativeError;
  }

  chrome.webview.addEventListener("message", event => {
    const message = event.data;
    if (message && message.type === "bridgeReady") {
      markReady();
      return;
    }
    if (message && message.type === "bridgeFrameRate") {
      setFrameRate(message.fps);
      return;
    }
    if (message && message.type) {
      listeners.forEach(cb => {
        try { cb(message); } catch (e) { console.error(e); }
      });
      return;
    }
    if (!message?.id || !pending.has(message.id)) {
      return;
    }

    const call = pending.get(message.id);
    pending.delete(message.id);

    if (message.ok) {
      call.resolve(message.result ?? null);
    } else {
      call.reject(rejectFromError(message.error));
    }
  });

  function call(method, params = {}) {
    const id = `call-${Date.now()}-${nextId++}`;
    send({ id, method, params });

    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
  }

  // Dropped files: a page cannot read where they are, but the host can.
  function callWithFiles(method, files) {
    if (!chrome.webview.postMessageWithAdditionalObjects) {
      return Promise.resolve([]);
    }
    const id = `call-${Date.now()}-${nextId++}`;
    chrome.webview.postMessageWithAdditionalObjects({ id, method, params: {} }, files);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
  }

  window.desktop = {
    getRuntimeInfo: () => call("getRuntimeInfo"),
    getVersion: () => call("getVersion"),
    getCapabilities: () => call("getCapabilities"),
    getConfig: () => call("getConfig"),
    getInstalledSkins: () => call("getInstalledSkins"),
    getInstalledSkinDetails: () => call("getInstalledSkinDetails"),
    setConfigPatch: patch => call("setConfigPatch", { patch }),
    getBackups: () => call("getBackups"),
    createBackup: options => call("createBackup", options || {}),
    restoreBackup: id => call("restoreBackup", { id }),
    pruneBackups: keep => call("pruneBackups", { keep }),
    installSkinFromFolder: (path, options = {}) => call("installSkinFromFolder", { path, overwrite: !!options.overwrite }),
    activateSkin: (skinId, entry = null) => call("activateSkin", { skinId, entry }),
    assignMonitorSkin: (monitorId, skinId, entry = null) => call("assignMonitorSkin", { monitorId, skinId, entry }),
    clearMonitorSkin: monitorId => call("clearMonitorSkin", { monitorId }),
    configureSpanning: (skinId, options = {}) => call("configureSpanning", {
      skinId,
      entry: options.entry ?? null,
      monitors: options.monitors ?? []
    }),
    setMonitorMode: mode => call("setMonitorMode", { mode }),
    arrangeMonitors: monitors => call("arrangeMonitors", { monitors }),
    takeSkinPreviews: (skinId = null) => call("takeSkinPreviews", { skinId }),
    copySkin: (skinId, id, name = null) => call("copySkin", { skinId, id, name }),
    createSkin: (id, template = "blank") => call("createSkin", { id, template }),
    clearSkinStorage: skinId => call("clearSkinStorage", { skinId }),
    measurePerformance: (seconds = 2) => call("measurePerformance", { seconds }),
    pickPath: (options = {}) => call("pickPath", options),
    getDroppedPaths: files => callWithFiles("getDroppedPaths", [...files]),
    setStartupEnabled: enabled => call("setStartupEnabled", { enabled }),
    getStartupStatus: () => call("getStartupStatus"),
    openSkinFolder: skinId => call("openSkinFolder", { skinId }),
    deleteSkin: skinId => call("deleteSkin", { skinId }),
    reload: () => call("reload"),
    reloadSkin: (monitorId = null) => call("reloadSkin", { monitorId }),
    openSettings: () => call("openSettings"),
    openLogs: () => call("openLogs"),
    exit: () => call("exit"),
    getMonitors: () => call("getMonitors"),
    getCurrentMonitor: () => call("getCurrentMonitor"),
    getVirtualDesktopBounds: () => call("getVirtualDesktopBounds"),
    getWorkArea: () => call("getWorkArea"),
    log: (level, message, data = null) => call("log", { level, message, data }),
    openPath: path => call("openPath", { path }),
    openFile: path => call("openFile", { path }),
    openFolder: path => call("openFolder", { path }),
    openUrl: url => call("openUrl", { url }),
    openShortcut: path => call("openShortcut", { path }),
    revealInExplorer: path => call("revealInExplorer", { path }),
    openWindowsSettings: uri => call("openWindowsSettings", { uri }),
    shellExecute: options => call("shellExecute", options || {}),
    run: (command, args = [], options = {}) => call("run", { ...options, command, args }),
    runCommandLine: (commandLine, options = {}) => call("runCommandLine", { ...options, commandLine }),
    runPowerShell: (scriptOrFile, options = {}) => call("runPowerShell", { ...options, scriptOrFile }),
    runBatch: (scriptOrFile, options = {}) => call("runBatch", { ...options, scriptOrFile }),
    exists: path => call("exists", { path }),
    readText: path => call("readText", { path }),
    getIcon: (path, sizeOrSmall = "large") => {
      const size = typeof sizeOrSmall === "string" ? sizeOrSmall : (sizeOrSmall ? "small" : "large");
      return call("getIcon", { path, size });
    },
    writeText: (path, content) => call("writeText", { path, content }),
    writeFileBase64: (path, dataBase64, options = {}) => call("writeFileBase64", { ...options, path, dataBase64 }),
    readJson: path => call("readJson", { path }),
    writeJson: (path, value) => call("writeJson", { path, value }),
    listDirectory: path => call("listDirectory", { path }),
    listDesktopItems: () => call("listDesktopItems"),
    createDirectory: path => call("createDirectory", { path }),
    deletePath: (path, options = {}) => call("deletePath", { path, options }),
    movePath: (source, destination) => call("movePath", { source, destination }),
    copyPath: (source, destination) => call("copyPath", { source, destination }),
    storage: {
      get: key => call("storage.get", { key }),
      set: (key, value) => call("storage.set", { key, value }),
      remove: key => call("storage.remove", { key }),
      clear: () => call("storage.clear"),
      getAll: () => call("storage.getAll")
    },
    clipboard: {
      readText: () => call("clipboard.readText"),
      writeText: text => call("clipboard.writeText", { text }),
      saveToDirectory: directory => call("clipboard.saveToDirectory", { directory })
    },
    getLogs: (options = {}) => call("getLogs", options),
    getLastError: () => call("getLastError"),
    onEvent: callback => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    httpFetch: (url, options = {}) => call("httpFetch", { url, ...options }),
    startTerminalSession: options => call("terminal.start", options || {}),
    writeTerminalInput: (sessionId, text) => call("terminal.write", { sessionId, text }),
    resizeTerminal: (sessionId, cols, rows) => call("terminal.resize", { sessionId, cols, rows }),
    watch: (path, options = {}) => call("watch", { path, ...options }),
    unwatch: watchId => call("unwatch", { watchId }),
    getSystemStats: () => call("getSystemStats"),
    subscribeSystemStats: (intervalMs = 2000) => call("subscribeSystemStats", { intervalMs }),
    unsubscribeSystemStats: () => call("unsubscribeSystemStats"),
    notify: (title, message = "") => call("notify", { title, message }),
    media: {
      getNowPlaying: (options = {}) => call("media.getNowPlaying", options),
      control: action => call("media.control", { action }),
      subscribe: () => call("media.subscribe"),
      unsubscribe: () => call("media.unsubscribe")
    },
    registerHotkey: (key, modifiers = []) => call("registerHotkey", { key, modifiers }),
    unregisterHotkey: hotkeyId => call("unregisterHotkey", { hotkeyId })
  };

  Object.defineProperty(window.desktop, "_frames", { get: () => frameCount });
})();
""";
}

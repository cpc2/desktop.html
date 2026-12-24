// Types for window.desktop, the bridge every desktop.html skin gets.
// Every call returns a promise and rejects with an Error that has `code` and
// `details`. In plain JavaScript, put `// @ts-check` at the top of a file and
// editors will check it against these.

interface DesktopRect { left: number; top: number; width: number; height: number; right: number; bottom: number }

interface DesktopMonitor {
  /** For example "\\.\DISPLAY1", or "span" in a window that spans monitors. */
  id: string;
  deviceName: string;
  /** Physical pixels. Lay out with innerWidth/innerHeight, which are CSS pixels. */
  bounds: DesktopRect;
  workArea: DesktopRect;
  isPrimary: boolean;
  dpiScale: number;
}

interface DesktopEntry {
  name: string;
  fullPath: string;
  isDirectory: boolean;
  size: number | null;
  lastWriteTime: string;
  sourceDirectory: string | null;
}

interface DesktopRunOptions { workingDirectory?: string; waitForExit?: boolean; captureOutput?: boolean }
interface DesktopRunResult { processId: number | null; exitCode: number | null; standardOutput: string | null; standardError: string | null }

interface DesktopSystemStats {
  cpuPercent: number;
  memory: { usedMb: number; totalMb: number; percent: number };
  disks: { drive: string; freeGb: number; totalGb: number }[];
  battery: { hasBattery: boolean; percent: number | null; onAc: boolean };
  network: { receivedBytesPerSec: number; sentBytesPerSec: number };
}

interface DesktopNowPlaying {
  title: string | null;
  artist: string | null;
  album: string | null;
  sourceApp: string | null;
  status: string;
  positionSeconds: number | null;
  durationSeconds: number | null;
  /** Data URL; only when asked for with { thumbnail: true }. */
  thumbnail?: string | null;
}

interface DesktopHttpResponse {
  status: number;
  statusText: string | null;
  headers: Record<string, string>;
  contentType: string | null;
  body: string | null;
  bodyBase64: string | null;
  truncated: boolean;
}

type DesktopEvent =
  | { type: "terminalOutput"; sessionId: string; text: string }
  | { type: "terminalExit"; sessionId: string; exitCode: number }
  | { type: "fileSystemChanged"; watchId: string; changes: { changeType: string; fullPath: string; oldPath: string | null }[] }
  | { type: "systemStats"; stats: DesktopSystemStats }
  | { type: "powerStatusChanged"; onBattery: boolean; batteryPercent: number | null }
  | { type: "monitorsChanged"; currentMonitor: DesktopMonitor; monitors: DesktopMonitor[] }
  | { type: "desktopVisibilityChanged"; visible: boolean }
  | { type: "mediaChanged"; nowPlaying: DesktopNowPlaying | null }
  | { type: "hotkeyPressed"; hotkeyId: number };

type DesktopIconSize = "small" | "large" | "extralarge" | "jumbo";
type DesktopMonitorMode = "single-monitor" | "per-monitor" | "spanning";

interface DesktopBridge {
  /** Subscribes to host events; returns the function that unsubscribes. */
  onEvent(callback: (event: DesktopEvent) => void): () => void;

  // Opening things
  /** What a double-click in Explorer does, for any path. */
  openPath(path: string): Promise<unknown>;
  openFile(path: string): Promise<unknown>;
  openFolder(path: string): Promise<unknown>;
  openShortcut(path: string): Promise<unknown>;
  openUrl(url: string): Promise<unknown>;
  openWindowsSettings(uri: string): Promise<unknown>;
  revealInExplorer(path: string): Promise<unknown>;

  // Running things. waitForExit is true by default, except for shellExecute.
  run(command: string, args?: string[], options?: DesktopRunOptions): Promise<DesktopRunResult>;
  runCommandLine(commandLine: string, options?: DesktopRunOptions): Promise<DesktopRunResult>;
  runPowerShell(scriptOrFile: string, options?: DesktopRunOptions): Promise<DesktopRunResult>;
  runBatch(scriptOrFile: string, options?: DesktopRunOptions): Promise<DesktopRunResult>;
  shellExecute(options: {
    file: string; args?: string[]; workingDirectory?: string; verb?: string;
    showWindow?: "normal" | "hidden" | "minimized" | "maximized"; waitForExit?: boolean;
  }): Promise<{ processId: number | null; exitCode: number | null }>;

  // Terminals. pty: true gives the program a real console; render with xterm.js.
  startTerminalSession(options?: {
    sessionId?: string; command?: string; args?: string[]; workingDirectory?: string;
    pty?: boolean; cols?: number; rows?: number;
  }): Promise<{ sessionId: string }>;
  writeTerminalInput(sessionId: string, text: string): Promise<unknown>;
  resizeTerminal(sessionId: string, cols: number, rows: number): Promise<unknown>;

  // Files
  /** The user's Desktop merged with the Public Desktop. */
  listDesktopItems(): Promise<{ desktopPath: string; publicDesktopPath: string; items: DesktopEntry[] }>;
  listDirectory(path: string): Promise<DesktopEntry[]>;
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<unknown>;
  readJson(path: string): Promise<any>;
  writeJson(path: string, value: unknown): Promise<unknown>;
  writeFileBase64(path: string, dataBase64: string, options?: { unique?: boolean }): Promise<{ path: string }>;
  createDirectory(path: string): Promise<unknown>;
  deletePath(path: string, options?: { recursive?: boolean }): Promise<unknown>;
  movePath(source: string, destination: string): Promise<unknown>;
  copyPath(source: string, destination: string): Promise<unknown>;
  /** Pushes fileSystemChanged events. Use it instead of polling. */
  watch(path: string, options?: { recursive?: boolean; watchId?: string }): Promise<{ watchId: string }>;
  unwatch(watchId: string): Promise<{ removed: boolean }>;
  /** PNG data URL, cached by the host. Shortcuts resolve to their target's icon. */
  getIcon(path: string, size?: DesktopIconSize | boolean): Promise<string | null>;

  /** Kept per skin, across restarts. */
  storage: {
    get(key: string): Promise<any>;
    set(key: string, value: unknown): Promise<unknown>;
    remove(key: string): Promise<unknown>;
    clear(): Promise<unknown>;
    getAll(): Promise<Record<string, any>>;
  };

  clipboard: {
    readText(): Promise<string>;
    writeText(text: string): Promise<unknown>;
    /** Saves copied files, or a copied image as PNG, into a folder. */
    saveToDirectory(directory: string): Promise<{ savedPaths: string[] }>;
  };

  /** HTTP from the host, so CORS does not apply. */
  httpFetch(url: string, options?: {
    method?: string; headers?: Record<string, string>; body?: string;
    timeoutMs?: number; maxResponseBytes?: number; asBase64?: boolean;
  }): Promise<DesktopHttpResponse>;

  getSystemStats(): Promise<DesktopSystemStats>;
  /** Pushes systemStats events, at most once a second. */
  subscribeSystemStats(intervalMs?: number): Promise<unknown>;
  unsubscribeSystemStats(): Promise<unknown>;

  media: {
    getNowPlaying(options?: { thumbnail?: boolean }): Promise<DesktopNowPlaying | null>;
    control(action: "play" | "pause" | "playPause" | "next" | "previous" | "stop"): Promise<unknown>;
    /** Pushes mediaChanged events. */
    subscribe(): Promise<unknown>;
    unsubscribe(): Promise<unknown>;
  };

  notify(title: string, message?: string): Promise<unknown>;
  /** System-wide. Rejects when another program owns the combination. */
  registerHotkey(key: string, modifiers?: ("ctrl" | "alt" | "shift" | "win")[]): Promise<{ hotkeyId: number }>;
  unregisterHotkey(hotkeyId: number): Promise<{ removed: boolean }>;

  // Monitors
  getMonitors(): Promise<DesktopMonitor[]>;
  /** The monitor this window is on. */
  getCurrentMonitor(): Promise<DesktopMonitor>;
  getVirtualDesktopBounds(): Promise<DesktopRect>;
  getWorkArea(): Promise<DesktopRect>;

  // The runtime itself
  getRuntimeInfo(): Promise<any>;
  getVersion(): Promise<string>;
  getCapabilities(): Promise<string[]>;
  getConfig(): Promise<any>;
  setConfigPatch(patch: object): Promise<any>;
  getInstalledSkins(): Promise<any[]>;
  getInstalledSkinDetails(): Promise<any[]>;
  installSkinFromFolder(path: string, options?: { overwrite?: boolean }): Promise<any>;
  activateSkin(skinId: string, entry?: string | null): Promise<any>;
  assignMonitorSkin(monitorId: string, skinId: string, entry?: string | null): Promise<any>;
  clearMonitorSkin(monitorId: string): Promise<any>;
  /** Decides what several monitors show at once, by monitor id. "none" leaves a monitor to Windows' own desktop. */
  arrangeMonitors(monitors: Record<string, { skinId: string; entry?: string | null }>): Promise<any>;
  configureSpanning(skinId: string, options?: { entry?: string; monitors?: string[] }): Promise<any>;
  setMonitorMode(mode: DesktopMonitorMode): Promise<any>;
  openSkinFolder(skinId: string): Promise<unknown>;
  deleteSkin(skinId: string): Promise<unknown>;
  /** Makes an installed skin's files the start of a new one. */
  copySkin(skinId: string, id: string, name?: string | null): Promise<any>;
  createSkin(id: string, template?: string): Promise<any>;
  clearSkinStorage(skinId: string): Promise<unknown>;
  /** Photographs the skins on the desktop, or one other skin by running it out of sight for a few seconds. */
  takeSkinPreviews(skinId?: string | null): Promise<unknown>;
  /** Memory, processor, and frame rates, measured over 1 to 30 seconds. */
  measurePerformance(seconds?: number): Promise<any>;
  /** Asks the user for a folder or a file. Null when they cancel. */
  pickPath(options?: { kind?: "folder" | "file"; title?: string; extension?: string }): Promise<string | null>;
  /** The full paths of files dropped on the page from Explorer, which the page itself cannot see. */
  getDroppedPaths(files: FileList | File[]): Promise<string[]>;
  getBackups(): Promise<any[]>;
  createBackup(options: { kind: "config" | "skin" | "storage"; skinId?: string; reason?: string }): Promise<any>;
  restoreBackup(id: string): Promise<any>;
  /** Deletes all but the newest backups. */
  pruneBackups(keep: number): Promise<any>;
  getStartupStatus(): Promise<{ enabled: boolean; disabledByWindows: boolean }>;
  setStartupEnabled(enabled: boolean): Promise<any>;
  reload(): Promise<unknown>;
  reloadSkin(monitorId?: string | null): Promise<unknown>;
  openSettings(): Promise<unknown>;
  openLogs(): Promise<unknown>;
  exit(): Promise<unknown>;

  // Diagnostics
  log(level: "debug" | "info" | "warn" | "error", message: string, data?: unknown): Promise<unknown>;
  getLogs(options?: { maxLines?: number }): Promise<string[]>;
  getLastError(): Promise<{ code: string; message: string; details: unknown } | null>;
}

interface Window { desktop: DesktopBridge }
declare const desktop: DesktopBridge;

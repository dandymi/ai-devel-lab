import path from "node:path";
import { fileURLToPath } from "node:url";
import type { UpdateProvider, UpdateStatus } from "@devera/server";
import { startServer } from "@devera/server";
import type { MenuItemConstructorOptions } from "electron";
import { app, BrowserWindow, Menu, shell } from "electron";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;
let serverUrl = "";

type AutoUpdater = typeof import("electron-updater").autoUpdater;
let autoUpdaterPromise: Promise<AutoUpdater> | null = null;

/** electron-updater is CommonJS: load it dynamically and unwrap the default export. */
async function loadAutoUpdater(): Promise<AutoUpdater> {
  if (!autoUpdaterPromise) {
    autoUpdaterPromise = import("electron-updater").then((mod) => {
      const namespace = mod as unknown as {
        autoUpdater?: AutoUpdater;
        default?: { autoUpdater?: AutoUpdater };
      };
      const updater = namespace.autoUpdater ?? namespace.default?.autoUpdater;
      if (!updater) throw new Error("electron-updater: autoUpdater export not found");
      return updater;
    });
  }
  return autoUpdaterPromise;
}

function desktopUpdateProvider(): UpdateProvider {
  const base = (): UpdateStatus => ({
    mode: "desktop",
    supported: true,
    currentVersion: app.getVersion(),
    available: false,
  });
  return {
    async status() {
      return {
        ...base(),
        message: app.isPackaged
          ? "Automatic updates via GitHub Releases (dandymi/devera)."
          : "Development build: update checks are disabled outside the packaged app.",
      };
    },
    async check() {
      const now = new Date().toISOString();
      if (!app.isPackaged) {
        return {
          ...base(),
          lastCheckedAt: now,
          message: "Development build: update checks are disabled outside the packaged app.",
        };
      }
      try {
        const autoUpdater = await loadAutoUpdater();
        const result = await autoUpdater.checkForUpdates();
        const latestVersion = result?.updateInfo?.version;
        const available = Boolean(latestVersion && latestVersion !== app.getVersion());
        return {
          ...base(),
          available,
          latestVersion,
          lastCheckedAt: now,
          message: available
            ? `Update ${latestVersion} is available.`
            : "You are running the latest version.",
        };
      } catch (error) {
        return {
          ...base(),
          lastCheckedAt: now,
          message: `Update check failed: ${(error as Error).message}`,
        };
      }
    },
    async install() {
      if (!app.isPackaged) {
        return { started: false, message: "Development build: installation is disabled." };
      }
      try {
        const autoUpdater = await loadAutoUpdater();
        autoUpdater.quitAndInstall();
        return { started: true, message: "Installing update and restarting…" };
      } catch (error) {
        return { started: false, message: (error as Error).message };
      }
    },
  };
}

function sendMenuAction(action: string): void {
  mainWindow?.webContents.send("menu-action", action);
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "Devera",
      submenu: [
        { label: "Settings", accelerator: "CmdOrCtrl+,", click: () => sendMenuAction("settings") },
        { label: "Check for Updates", click: () => sendMenuAction("updates") },
        { type: "separator" },
        { label: "About Devera", click: () => sendMenuAction("about") },
        { label: "Help", click: () => sendMenuAction("help") },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(url: string): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#0f1115",
    title: "Devera — Development Remote AI",
    webPreferences: {
      preload: path.join(__dirname, "preload.mjs"),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    void shell.openExternal(target);
    return { action: "deny" };
  });
  void mainWindow.loadURL(url);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

async function bootstrap(): Promise<void> {
  const staticDir = app.isPackaged
    ? path.join(process.resourcesPath, "web")
    : path.resolve(__dirname, "..", "..", "web", "dist");

  const server = await startServer({
    mode: "desktop",
    version: app.getVersion(),
    staticDir,
    configPath: process.env.DEVERA_CONFIG,
    updateProvider: desktopUpdateProvider(),
    port: 0,
    host: "127.0.0.1",
  });
  serverUrl = server.url;
  console.log(`Devera desktop: ${serverUrl}`);
  createWindow(serverUrl);
  buildMenu();
  app.on("before-quit", () => {
    void server.close();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(bootstrap);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverUrl) {
      createWindow(serverUrl);
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

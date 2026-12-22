import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("devera", {
  isDesktop: true,
  platform: process.platform,
  onMenuAction(callback: (action: string) => void): () => void {
    const listener = (_event: unknown, action: string) => callback(action);
    ipcRenderer.on("menu-action", listener);
    return () => {
      ipcRenderer.removeListener("menu-action", listener);
    };
  },
});

// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
import { contextBridge, ipcRenderer } from 'electron';

interface ElectronAPI {
    sendToAI: (data: { image: string }) => Promise<{ success: boolean; response: string }>;
    getDesktopSources: () => Promise<Electron.DesktopCapturerSource[]>;
}

declare global {
    interface Window {
        electronAPI: ElectronAPI;
    }
}

contextBridge.exposeInMainWorld('electronAPI', {
    sendToAI: (data: { image: string }) => ipcRenderer.invoke('send-to-ai', data),
    getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources')
}); 
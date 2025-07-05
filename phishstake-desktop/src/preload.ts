// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
import { contextBridge, ipcRenderer } from 'electron';

type AnalysisResult = {
    reportId: string;
    threatDetected: boolean;
    threatType?: string;
    confidenceScore: number;
    details: string;
};

interface Config {
    screenshot: {
        interval: number;
        enabled: boolean;
    };
    gemini: {
        model: string;
        analysis_prompt_file: string;
        analysis_prompt: string;
    };
    ui: {
        show_analysis: boolean;
        auto_scroll: boolean;
    };
}

interface ElectronAPI {
    sendToAI: (data: { image: string }) => Promise<{ success: boolean; response: string }>;
    getDesktopSources: () => Promise<Electron.DesktopCapturerSource[]>;
    getConfig: () => Promise<Config>;
    analyzeScreenshot: (data: { image: string; timestamp: number }) => Promise<{ 
        success: boolean; 
        response: string; 
        structured?: AnalysisResult[] 
    }>;
    monitoringStarted: () => Promise<void>;
    monitoringStopped: () => Promise<void>;
}

declare global {
    interface Window {
        electronAPI: ElectronAPI;
    }
}

contextBridge.exposeInMainWorld('electronAPI', {
    sendToAI: (data: { image: string }) => ipcRenderer.invoke('send-to-ai', data),
    getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources'),
    getConfig: () => ipcRenderer.invoke('get-config'),
    analyzeScreenshot: (data: { image: string; timestamp: number }) => ipcRenderer.invoke('analyze-screenshot', data),
    monitoringStarted: () => ipcRenderer.invoke('monitoring-started'),
    monitoringStopped: () => ipcRenderer.invoke('monitoring-stopped')
}); 
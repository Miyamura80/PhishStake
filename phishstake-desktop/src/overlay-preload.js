const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Listen for threat updates from main process
    onThreatUpdate: (callback) => {
        ipcRenderer.on('threat-update', (event, data) => callback(data));
    },
    
    // Open main window
    openMainWindow: () => {
        ipcRenderer.invoke('open-main-window');
    },
    
    // Dismiss current alert
    dismissAlert: () => {
        ipcRenderer.invoke('dismiss-alert');
    },
    
    // Close overlay window
    closeOverlay: () => {
        ipcRenderer.invoke('close-overlay');
    }
}); 
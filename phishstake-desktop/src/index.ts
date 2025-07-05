import { app, BrowserWindow, ipcMain, desktopCapturer, IpcMainInvokeEvent, screen } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
const yaml = require('js-yaml');
import { analyzeImage, analyzeImageStructured, AnalysisResult } from './utils/gemini';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (require('electron-squirrel-startup')) {
  app.quit();
}

interface Config {
  screenshot: {
    interval: number;
    enabled: boolean;
  };
  gemini: {
    model: string;
    analysis_prompt_file: string;
  };
  ui: {
    show_analysis: boolean;
    auto_scroll: boolean;
  };
}

interface LoadedConfig extends Omit<Config, 'gemini'> {
  gemini: {
    model: string;
    analysis_prompt_file: string;
    analysis_prompt: string; // loaded content
  };
}

let config: LoadedConfig;
let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;

interface AIData {
  image: string;
}

interface AIResponse {
  success: boolean;
  response: string;
  structured?: AnalysisResult[];
}

interface AnalysisData {
  image: string;
  timestamp: number;
}

function createWindow(): void {
    mainWindow = new BrowserWindow({
        width: 800,
        height: 600,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: false,
        },
    });

    mainWindow.loadFile(path.join(__dirname, 'index.html'));
    
    // Open the DevTools.
    mainWindow.webContents.openDevTools();

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

function createOverlay(): void {
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width, height } = primaryDisplay.workAreaSize;

    overlayWindow = new BrowserWindow({
        width: 350,
        height: 500,
        x: width - 370,
        y: height - 520,
        frame: false,
        alwaysOnTop: true,
        transparent: true,
        resizable: false,
        skipTaskbar: true,
        focusable: true,
        webPreferences: {
            preload: path.join(__dirname, 'overlay-preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: false,
        },
    });

    overlayWindow.loadFile(path.join(__dirname, 'overlay.html'));
    
    // Make window click-through when safe, clickable when threat
    overlayWindow.setIgnoreMouseEvents(false);

    overlayWindow.on('closed', () => {
        overlayWindow = null;
    });

    // Initially hide until first scan
    overlayWindow.hide();
    
    // Send initial safe state after window loads
    overlayWindow.webContents.once('did-finish-load', () => {
        setTimeout(() => {
            const initialData = {
                level: 'safe',
                message: 'Monitoring active',
                details: 'Desktop monitoring initialized. Scanning for threats...',
                timestamp: Date.now(),
                count: 0
            };
            overlayWindow?.webContents.send('threat-update', initialData);
        }, 1000);
    });
}

function loadConfig(): void {
    try {
        const configPath = path.join(__dirname, '../config.yaml');
        const configFile = fs.readFileSync(configPath, 'utf8');
        const baseConfig = yaml.load(configFile) as Config;
        
        // Load the prompt from the separate file
        const promptPath = path.join(__dirname, '../' + baseConfig.gemini.analysis_prompt_file);
        const promptContent = fs.readFileSync(promptPath, 'utf8');
        
        config = {
            ...baseConfig,
            gemini: {
                ...baseConfig.gemini,
                analysis_prompt: promptContent.trim()
            }
        };
        
        console.log('Config loaded successfully');
        console.log('Prompt loaded from:', baseConfig.gemini.analysis_prompt_file);
    } catch (error) {
        console.error('Error loading config:', error);
        // Default config
        config = {
            screenshot: { interval: 5000, enabled: true },
            gemini: { 
                model: 'gemini-2.0-flash',
                analysis_prompt_file: 'prompts/phishing_analysis.txt',
                analysis_prompt: 'Analyze this screenshot for potential phishing attempts, suspicious content, or security threats. Describe what you see and highlight any concerns.'
            },
            ui: { show_analysis: true, auto_scroll: true }
        };
    }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
    loadConfig();
    createWindow();
    createOverlay();

    // On OS X it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    app.on('activate', () => {
        if (mainWindow === null) {
            createWindow();
        }
        if (overlayWindow === null) {
            createOverlay();
        }
    });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Handle app before quit
app.on('before-quit', () => {
    // Close overlay window
    if (overlayWindow) {
        overlayWindow.close();
        overlayWindow = null;
    }
    
    // Close main window
    if (mainWindow) {
        mainWindow.close();
        mainWindow = null;
    }
});

ipcMain.handle('get-config', async (): Promise<LoadedConfig> => {
    return config;
});

// Handle monitoring start/stop
ipcMain.handle('monitoring-started', async () => {
    if (overlayWindow && !overlayWindow.isVisible()) {
        overlayWindow.show();
        const monitoringData = {
            level: 'safe',
            message: 'Monitoring started',
            details: 'Desktop monitoring is now active. Scanning for phishing threats...',
            timestamp: Date.now(),
            count: 0
        };
        overlayWindow.webContents.send('threat-update', monitoringData);
    }
});

ipcMain.handle('monitoring-stopped', async () => {
    if (overlayWindow) {
        const stoppedData = {
            level: 'safe',
            message: 'Monitoring stopped',
            details: 'Desktop monitoring has been paused',
            timestamp: Date.now(),
            count: 0
        };
        overlayWindow.webContents.send('threat-update', stoppedData);
        
        // Hide overlay after a delay
        setTimeout(() => {
            if (overlayWindow) {
                overlayWindow.hide();
            }
        }, 3000);
    }
});

ipcMain.handle('analyze-screenshot', async (_event: IpcMainInvokeEvent, data: AnalysisData): Promise<AIResponse> => {
    try {
        console.log("Analyzing screenshot taken at:", new Date(data.timestamp));
        
        // Generate unique report ID
        const reportId = `report_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        
        // Get structured analysis
        const structuredAnalysis = await analyzeImageStructured(data.image, reportId, config.gemini.analysis_prompt);
        
        // Also get traditional text analysis for display
        const textAnalysis = await analyzeImage(data.image, config.gemini.analysis_prompt);
        
        // Check for threats and update overlay
        updateOverlayWithThreatStatus(structuredAnalysis);
        
        return { 
            success: true, 
            response: textAnalysis,
            structured: structuredAnalysis
        };
    } catch (error) {
        console.error("Error analyzing screenshot:", error);
        return { 
            success: false, 
            response: `Error analyzing screenshot: ${error instanceof Error ? error.message : 'Unknown error'}` 
        };
    }
});

function updateOverlayWithThreatStatus(analysisResults: AnalysisResult[]) {
    if (!overlayWindow) return;
    
    // Show overlay if hidden
    if (!overlayWindow.isVisible()) {
        overlayWindow.show();
    }
    
    // Analyze threat level
    let maxConfidence = 0;
    let threatsDetected = 0;
    let mostSevereType = 'Unknown';
    let threatDetails = '';
    
    analysisResults.forEach(result => {
        if (result.threatDetected) {
            threatsDetected++;
            if (result.confidenceScore > maxConfidence) {
                maxConfidence = result.confidenceScore;
                mostSevereType = result.threatType || 'Security Threat';
                threatDetails = result.details;
            }
        }
    });
    
    // Determine alert level
    let level = 'safe';
    if (threatsDetected > 0) {
        if (maxConfidence >= 80) {
            level = 'alert';
        } else if (maxConfidence >= 50) {
            level = 'warning';
        }
    }
    
    // Send update to overlay
    const threatData = {
        level,
        message: threatsDetected > 0 ? `${threatsDetected} threat${threatsDetected > 1 ? 's' : ''} detected` : 'No threats detected',
        details: threatDetails || (threatsDetected > 0 ? `${mostSevereType} detected with ${maxConfidence}% confidence` : 'All systems appear secure'),
        timestamp: Date.now(),
        count: threatsDetected,
        confidence: maxConfidence,
        type: mostSevereType
    };
    
    overlayWindow.webContents.send('threat-update', threatData);
    
    // Log for debugging
    console.log(`Overlay updated: ${level} - ${threatData.message}`);
}

// Handle overlay IPC events
ipcMain.handle('open-main-window', async () => {
    if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
    } else {
        createWindow();
    }
});

ipcMain.handle('dismiss-alert', async () => {
    // Reset overlay to safe status
    if (overlayWindow) {
        const safeData = {
            level: 'safe',
            message: 'Alert dismissed',
            details: 'Threat alert has been acknowledged by user',
            timestamp: Date.now(),
            count: 0
        };
        overlayWindow.webContents.send('threat-update', safeData);
    }
});

ipcMain.handle('close-overlay', async () => {
    if (overlayWindow) {
        overlayWindow.close();
    }
});

ipcMain.handle('send-to-ai', async (_event: IpcMainInvokeEvent, data: AIData): Promise<AIResponse> => {
    console.log("Received data from renderer:", data);
    // In a real app, you would send this to the Gemini API
    // For this example, we'll just log it.
    return { success: true, response: "AI response placeholder" };
});

ipcMain.handle('get-desktop-sources', async (): Promise<Electron.DesktopCapturerSource[]> => {
    try {
        const sources = await desktopCapturer.getSources({
            types: ['window', 'screen']
        });
        return sources;
    } catch (error) {
        console.error("Error getting desktop sources:", error);
        throw error;
    }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here. 
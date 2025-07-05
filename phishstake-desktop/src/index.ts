import { app, BrowserWindow, ipcMain, desktopCapturer, IpcMainInvokeEvent, screen } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
const yaml = require('js-yaml');
import { analyzeImage, analyzeImageStructured, AnalysisResult } from './utils/gemini';
import { ThreatManager, ThreatDecision } from './utils/threat_manager';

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
    threat_detection: {
        change_threshold: number;
        comparison_scale: number;
        high_confidence_threshold: number;
        medium_confidence_threshold: number;
        required_detections_high: number;
        required_detections_medium: number;
        required_detections_low: number;
        threat_memory_duration: number;
        confidence_window: number;
        cleanup_interval: number;
        high_alert_cooldown: number;
        medium_alert_cooldown: number;
        auto_expire_time: number;
        debug_logging: boolean;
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
let threatManager: ThreatManager;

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
        focusable: false, // Change to false to prevent focus artifacts
        webPreferences: {
            preload: path.join(__dirname, 'overlay-preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: false,
            backgroundThrottling: false,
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
        
        if (config.threat_detection.debug_logging) {
            console.log('Threat detection parameters:', config.threat_detection);
        }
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
            ui: { show_analysis: true, auto_scroll: true },
            threat_detection: {
                change_threshold: 0.15,
                comparison_scale: 0.25,
                high_confidence_threshold: 80,
                medium_confidence_threshold: 50,
                required_detections_high: 1,
                required_detections_medium: 2,
                required_detections_low: 3,
                threat_memory_duration: 60000,
                confidence_window: 30000,
                cleanup_interval: 10000,
                high_alert_cooldown: 60000,
                medium_alert_cooldown: 30000,
                auto_expire_time: 120000,
                debug_logging: true
            }
        };
    }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
    loadConfig();
    threatManager = new ThreatManager(config.threat_detection);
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
    // Cleanup threat manager
    if (threatManager) {
        threatManager.destroy();
    }
    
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
        console.log("Processing screenshot taken at:", new Date(data.timestamp));
        
        // Phase 1: Check if screen has changed significantly
        const hasChanged = threatManager.hasScreenChanged(data.image);
        if (!hasChanged) {
            console.log("Screen unchanged, skipping AI analysis");
            return { 
                success: true, 
                response: "Screen unchanged - no analysis needed",
                structured: []
            };
        }
        
        console.log("Screen changed, running AI analysis...");
        
        // Generate unique report ID
        const reportId = `report_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        
        // Get structured analysis
        const structuredAnalysis = await analyzeImageStructured(data.image, reportId, config.gemini.analysis_prompt);
        
        // Phase 2-4: Process through threat management system
        const threatDecision = threatManager.processAnalysisResults(structuredAnalysis);
        
        // Update overlay based on threat decision
        updateOverlayWithThreatDecision(threatDecision);
        
        // Also get traditional text analysis for display (if threats detected)
        let textAnalysis = '';
        if (threatDecision.shouldAlert) {
            textAnalysis = await analyzeImage(data.image, config.gemini.analysis_prompt);
        } else {
            textAnalysis = threatDecision.reason;
        }
        
        // Log statistics
        const stats = threatManager.getStatistics();
        console.log('Threat Manager Stats:', stats);
        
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

function updateOverlayWithThreatDecision(decision: ThreatDecision) {
    if (!overlayWindow) return;
    
    // Show overlay if hidden and there are threats
    if (!overlayWindow.isVisible() && decision.shouldAlert) {
        overlayWindow.show();
    }
    
    // Hide overlay completely if no threats for extended period
    if (!decision.shouldAlert && decision.activeThreats.length === 0 && decision.suppressedCount === 0) {
        setTimeout(() => {
            if (overlayWindow && overlayWindow.isVisible()) {
                // Check if we've been threat-free for a while
                const threatStats = threatManager.getStatistics();
                if (threatStats.activeThreats === 0 && threatStats.bufferingThreats === 0) {
                    overlayWindow.hide();
                }
            }
        }, 30000); // Hide after 30 seconds of no threats
    }
    
    let message: string;
    let details: string;
    let maxConfidence = 0;
    let mostSevereType = 'Unknown';
    
    if (decision.activeThreats.length > 0) {
        // Get details from highest confidence threat
        const topThreat = decision.activeThreats.reduce((prev, current) => 
            prev.highestConfidence > current.highestConfidence ? prev : current
        );
        
        maxConfidence = topThreat.highestConfidence;
        mostSevereType = topThreat.threatType;
        details = topThreat.originalAnalysis.details;
        
        message = `${decision.activeThreats.length} threat${decision.activeThreats.length > 1 ? 's' : ''} detected`;
        if (decision.suppressedCount > 0) {
            message += ` (${decision.suppressedCount} suppressed)`;
        }
    } else {
        message = decision.reason;
        details = decision.suppressedCount > 0 
            ? `Previous threats are in cooldown period. ${decision.suppressedCount} threat(s) temporarily suppressed.`
            : 'Desktop monitoring active. No current threats detected.';
    }
    
    // Send update to overlay
    const threatData = {
        level: decision.level,
        message,
        details,
        timestamp: Date.now(),
        count: decision.activeThreats.length,
        confidence: maxConfidence,
        type: mostSevereType,
        suppressed: decision.suppressedCount
    };
    
    overlayWindow.webContents.send('threat-update', threatData);
    
    // Log for debugging
    console.log(`Overlay updated: ${decision.level} - ${message} (${decision.reason})`);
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
    // Dismiss all active threats in threat manager
    threatManager.dismissAllThreats();
    
    // Update overlay to show safe monitoring state (don't hide)
    if (overlayWindow) {
        const dismissedData = {
            level: 'safe',
            message: 'Monitoring active',
            details: 'Threats dismissed. Desktop monitoring continues...',
            timestamp: Date.now(),
            count: 0,
            suppressed: 0
        };
        overlayWindow.webContents.send('threat-update', dismissedData);
        
        // Force window to blur/unfocus to prevent artifacts
        overlayWindow.blur();
        
        // Brief moment to let UI update, then restore proper state
        setTimeout(() => {
            if (overlayWindow) {
                // Make sure it's click-through when safe
                overlayWindow.setIgnoreMouseEvents(true, { forward: true });
                
                // Re-enable mouse events only for the compact widget area
                setTimeout(() => {
                    if (overlayWindow) {
                        overlayWindow.setIgnoreMouseEvents(false);
                    }
                }, 100);
            }
        }, 200);
        
        // Ensure overlay is visible but collapsed to compact mode
        if (!overlayWindow.isVisible()) {
            overlayWindow.show();
        }
    }
    
    console.log('All threats dismissed by user');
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
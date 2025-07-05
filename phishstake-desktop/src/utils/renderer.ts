const startButton = document.getElementById('start-capture') as HTMLButtonElement;
const stopButton = document.getElementById('stop-capture') as HTMLButtonElement;
const videoElement = document.getElementById('video') as HTMLVideoElement;
const analysisResults = document.getElementById('analysis-results') as HTMLDivElement;
const statusElement = document.getElementById('status') as HTMLDivElement;

if (!startButton || !stopButton || !videoElement || !analysisResults || !statusElement) {
    throw new Error('Required DOM elements not found');
}

let captureInterval: NodeJS.Timeout | null = null;
let config: any = null;

// Load configuration
window.electronAPI.getConfig().then(loadedConfig => {
    config = loadedConfig;
    console.log('Configuration loaded:', config);
    updateStatus('Configuration loaded. Ready to start capture.');
}).catch(error => {
    console.error('Error loading configuration:', error);
    updateStatus('Error loading configuration. Using defaults.');
});

function updateStatus(message: string): void {
    statusElement.textContent = `Status: ${message}`;
    statusElement.style.color = message.includes('Error') ? 'red' : 'green';
}

function addAnalysisResult(analysis: string, timestamp: number, structured?: any[]): void {
    if (!config?.ui?.show_analysis) return;

    const resultDiv = document.createElement('div');
    resultDiv.className = 'analysis-result';
    
    let structuredHtml = '';
    if (structured && structured.length > 0) {
        structuredHtml = `
            <div class="structured-analysis">
                <h4>🔍 Threat Analysis</h4>
                ${structured.map(result => `
                    <div class="threat-report ${result.threatDetected ? 'threat-detected' : 'no-threat'}">
                        <div class="report-header">
                            <span class="report-id">📋 ${result.reportId}</span>
                            <span class="confidence-score" style="background-color: ${getConfidenceColor(result.confidenceScore)}">
                                ${result.confidenceScore}% confidence
                            </span>
                        </div>
                        <div class="threat-status">
                            <span class="threat-indicator ${result.threatDetected ? 'threat' : 'safe'}">
                                ${result.threatDetected ? '⚠️ THREAT DETECTED' : '✅ NO THREAT'}
                            </span>
                            ${result.threatType ? `<span class="threat-type">${result.threatType}</span>` : ''}
                        </div>
                        <div class="threat-details">${result.details}</div>
                    </div>
                `).join('')}
            </div>
        `;
    }
    
    resultDiv.innerHTML = `
        <div class="timestamp">${new Date(timestamp).toLocaleTimeString()}</div>
        ${structuredHtml}
        <details class="raw-analysis">
            <summary>📄 Raw Analysis</summary>
            <div class="analysis-text">${analysis}</div>
        </details>
    `;
    
    analysisResults.appendChild(resultDiv);
    
    if (config?.ui?.auto_scroll) {
        analysisResults.scrollTop = analysisResults.scrollHeight;
    }
}

function getConfidenceColor(score: number): string {
    if (score >= 80) return '#ff4444'; // High confidence - red
    if (score >= 50) return '#ffaa00'; // Medium confidence - orange  
    return '#44aa44'; // Low confidence - green
}

async function captureAndAnalyze(): Promise<void> {
    if (!config?.screenshot?.enabled) return;
    
    try {
        const canvas = document.createElement('canvas');
        canvas.width = videoElement.videoWidth;
        canvas.height = videoElement.videoHeight;
        const context = canvas.getContext('2d');
        
        if (!context) {
            console.error('Unable to get 2D context from canvas');
            return;
        }
        
        context.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
        const frameData = canvas.toDataURL('image/jpeg');
        const timestamp = Date.now();

        updateStatus('Analyzing screenshot...');
        
        // Send the frame for analysis
        const response = await window.electronAPI.analyzeScreenshot({ 
            image: frameData, 
            timestamp 
        });
        
        if (response.success) {
            addAnalysisResult(response.response, timestamp, response.structured);
            updateStatus('Analysis complete');
        } else {
            console.error('Analysis failed:', response.response);
            updateStatus('Analysis failed');
        }
    } catch (error) {
        console.error("Error capturing and analyzing screenshot:", error);
        updateStatus('Error during analysis');
    }
}

startButton.addEventListener('click', async (): Promise<void> => {
    try {
        updateStatus('Starting screen capture...');
        
        // Get available desktop sources
        const sources = await window.electronAPI.getDesktopSources();
        
        // Find the entire screen source (usually the first one)
        const screenSource = sources.find(source => source.name === 'Entire Screen') || sources[0];
        
        if (!screenSource) {
            throw new Error('No screen sources available');
        }

        // Get user media with the screen source
        const stream = await (navigator.mediaDevices as any).getUserMedia({
            audio: false,
            video: {
                mandatory: {
                    chromeMediaSource: 'desktop',
                    chromeMediaSourceId: screenSource.id,
                    minWidth: 1280,
                    maxWidth: 1920,
                    minHeight: 720,
                    maxHeight: 1080
                }
            }
        });

        videoElement.srcObject = stream;
        videoElement.play();

        // Start capturing at configured interval
        const interval = config?.screenshot?.interval || 5000;
        captureInterval = setInterval(captureAndAnalyze, interval);
        
        startButton.disabled = true;
        stopButton.disabled = false;
        updateStatus(`Screen capture started. Analyzing every ${interval/1000} seconds.`);
        
    } catch (error) {
        console.error("Error starting screen capture:", error);
        updateStatus('Error starting screen capture');
    }
});

stopButton.addEventListener('click', (): void => {
    if (captureInterval) {
        clearInterval(captureInterval);
        captureInterval = null;
    }
    
    if (videoElement.srcObject) {
        const stream = videoElement.srcObject as MediaStream;
        stream.getTracks().forEach(track => track.stop());
        videoElement.srcObject = null;
    }
    
    startButton.disabled = false;
    stopButton.disabled = true;
    updateStatus('Screen capture stopped');
}); 
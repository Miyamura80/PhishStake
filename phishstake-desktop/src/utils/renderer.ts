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

async function captureDesktopScreenshot(): Promise<string | null> {
    try {
        // Get available desktop sources
        const sources = await window.electronAPI.getDesktopSources();
        
        // Find the entire screen source - prioritize "Entire Screen" or "Screen 1"
        const screenSource = sources.find(source => 
            source.name.includes('Entire Screen') || 
            source.name.includes('Screen 1') ||
            source.id.startsWith('screen:')
        ) || sources.find(source => source.name.includes('Screen'));
        
        if (!screenSource) {
            throw new Error('No screen sources available for capture');
        }

        console.log('Using screen source:', screenSource.name);

        // Create a temporary video element for capturing
        const tempVideo = document.createElement('video');
        tempVideo.style.display = 'none';
        document.body.appendChild(tempVideo);

        try {
            // Get screen stream
            const stream = await (navigator.mediaDevices as any).getUserMedia({
                audio: false,
                video: {
                    mandatory: {
                        chromeMediaSource: 'desktop',
                        chromeMediaSourceId: screenSource.id,
                        maxWidth: screen.width || 1920,
                        maxHeight: screen.height || 1080
                    }
                }
            });

            tempVideo.srcObject = stream;
            await tempVideo.play();

            // Wait a moment for the video to load
            await new Promise(resolve => setTimeout(resolve, 500));

            // Create canvas and capture frame
            const canvas = document.createElement('canvas');
            canvas.width = tempVideo.videoWidth;
            canvas.height = tempVideo.videoHeight;
            
            const context = canvas.getContext('2d');
            if (!context) {
                throw new Error('Unable to get 2D context from canvas');
            }
            
            context.drawImage(tempVideo, 0, 0, canvas.width, canvas.height);
            const frameData = canvas.toDataURL('image/jpeg', 0.8);

            // Clean up
            stream.getTracks().forEach((track: MediaStreamTrack) => track.stop());
            document.body.removeChild(tempVideo);

            return frameData;
        } catch (error) {
            // Clean up on error
            document.body.removeChild(tempVideo);
            throw error;
        }
    } catch (error) {
        console.error('Error capturing desktop screenshot:', error);
        return null;
    }
}

async function captureAndAnalyze(): Promise<void> {
    if (!config?.screenshot?.enabled) return;
    
    try {
        updateStatus('Capturing desktop screenshot...');
        
        const frameData = await captureDesktopScreenshot();
        if (!frameData) {
            updateStatus('Failed to capture screenshot');
            return;
        }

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
        updateStatus('Starting desktop monitoring...');
        
        // Test capture first to make sure it works
        const testCapture = await captureDesktopScreenshot();
        if (!testCapture) {
            throw new Error('Unable to capture desktop. Please ensure screen capture permissions are granted.');
        }

        // Clear video element since we're doing direct screenshot capture
        if (videoElement.srcObject) {
            const stream = videoElement.srcObject as MediaStream;
            stream.getTracks().forEach((track: MediaStreamTrack) => track.stop());
            videoElement.srcObject = null;
        }
        
        // Display a placeholder in the video preview
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            ctx.fillStyle = '#f0f0f0';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#666';
            ctx.font = '16px Arial';
            ctx.textAlign = 'center';
            ctx.fillText('Desktop Monitoring Active', canvas.width/2, canvas.height/2 - 10);
            ctx.fillText('Full screen screenshots being analyzed', canvas.width/2, canvas.height/2 + 15);
        }
        const stream = (canvas as any).captureStream(1);
        videoElement.srcObject = stream;

        // Start capturing at configured interval
        const interval = config?.screenshot?.interval || 5000;
        captureInterval = setInterval(captureAndAnalyze, interval);
        
        startButton.disabled = true;
        stopButton.disabled = false;
        updateStatus(`Desktop monitoring started. Analyzing full screen every ${interval/1000} seconds.`);
        
        // Notify main process that monitoring started
        window.electronAPI.monitoringStarted();
        
    } catch (error) {
        console.error("Error starting desktop monitoring:", error);
        updateStatus(`Error: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
});

stopButton.addEventListener('click', (): void => {
    if (captureInterval) {
        clearInterval(captureInterval);
        captureInterval = null;
    }
    
    if (videoElement.srcObject) {
        const stream = videoElement.srcObject as MediaStream;
        stream.getTracks().forEach((track: MediaStreamTrack) => track.stop());
        videoElement.srcObject = null;
    }
    
    startButton.disabled = false;
    stopButton.disabled = true;
    updateStatus('Desktop monitoring stopped');
    
    // Notify main process that monitoring stopped
    window.electronAPI.monitoringStopped();
}); 
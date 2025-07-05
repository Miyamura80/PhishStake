const startButton = document.getElementById('start-capture') as HTMLButtonElement;
const videoElement = document.getElementById('video') as HTMLVideoElement;

if (!startButton || !videoElement) {
    throw new Error('Required DOM elements not found');
}

startButton.addEventListener('click', async (): Promise<void> => {
    try {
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

        // Capture a frame every 5 seconds
        setInterval((): void => {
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

            // Send the frame to the main process
            window.electronAPI.sendToAI({ image: frameData }).then(response => {
                console.log("Response from main process:", response);
            }).catch(error => {
                console.error("Error sending to AI:", error);
            });
        }, 5000);
    } catch (error) {
        console.error("Error starting screen capture:", error);
    }
}); 
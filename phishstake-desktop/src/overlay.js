// Overlay widget state
let isExpanded = false;
let currentThreatLevel = 'safe';
let threatCount = 0;
let isVisible = true;

// DOM elements
const widgetContainer = document.getElementById('overlay-widget');
const compactWidget = document.getElementById('widget-compact');
const expandedWidget = document.getElementById('widget-expanded');
const statusDot = document.getElementById('status-dot');
const statusDotExpanded = document.getElementById('status-dot-expanded');
const threatCountEl = document.getElementById('threat-count');
const threatLevelEl = document.getElementById('threat-level');
const threatDetailsEl = document.getElementById('threat-details');
const lastScanEl = document.getElementById('last-scan');
const closeBtn = document.getElementById('close-btn');
const openMainBtn = document.getElementById('open-main');
const dismissAlertBtn = document.getElementById('dismiss-alert');

// Initialize
function init() {
    setupEventListeners();
    updateLastScan();
    
    // Listen for threat updates from main process
    if (window.electronAPI) {
        window.electronAPI.onThreatUpdate((data) => {
            updateThreatStatus(data);
        });
    }
}

function setupEventListeners() {
    // Compact widget click to expand
    compactWidget.addEventListener('click', () => {
        if (!isExpanded) {
            expandWidget();
        }
    });
    
    // Close button
    closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        collapseWidget();
    });
    
    // Open main app
    openMainBtn.addEventListener('click', () => {
        if (window.electronAPI) {
            window.electronAPI.openMainWindow();
        }
    });
    
    // Dismiss alert
    dismissAlertBtn.addEventListener('click', () => {
        dismissCurrentAlert();
    });
    
    // Auto-collapse after delay
    let collapseTimeout;
    widgetContainer.addEventListener('mouseenter', () => {
        clearTimeout(collapseTimeout);
    });
    
    widgetContainer.addEventListener('mouseleave', () => {
        if (isExpanded && currentThreatLevel === 'safe') {
            collapseTimeout = setTimeout(() => {
                collapseWidget();
            }, 3000);
        }
    });
}

function expandWidget() {
    isExpanded = true;
    compactWidget.style.display = 'none';
    expandedWidget.style.display = 'block';
}

function collapseWidget() {
    isExpanded = false;
    expandedWidget.style.display = 'none';
    compactWidget.style.display = 'flex';
}

function hideWidget() {
    isVisible = false;
    widgetContainer.classList.add('hidden');
    document.body.classList.add('hidden');
}

function showWidget() {
    isVisible = true;
    widgetContainer.classList.remove('hidden');
    document.body.classList.remove('hidden');
}

function updateThreatStatus(data) {
    const { level, message, details, timestamp, count, suppressed } = data;
    
    currentThreatLevel = level;
    threatCount = count || 0;
    const suppressedCount = suppressed || 0;
    
    // Update status dots
    statusDot.className = `status-dot ${level}`;
    statusDotExpanded.className = `status-dot ${level}`;
    
    // Update compact widget style
    compactWidget.className = `widget-compact ${level !== 'safe' ? level : ''}`;
    
    // Update expanded widget style
    expandedWidget.className = `widget-expanded ${level !== 'safe' ? level : ''}`;
    
    // Update threat count (show total visible threats)
    const totalThreats = threatCount + suppressedCount;
    if (totalThreats > 0) {
        threatCountEl.textContent = totalThreats;
        threatCountEl.classList.add('visible');
    } else {
        threatCountEl.classList.remove('visible');
    }
    
    // Update content
    threatLevelEl.textContent = getThreatLevelText(level);
    
    // Build details text with suppression info
    let detailsText = details || message || 'No additional details';
    if (suppressedCount > 0) {
        if (threatCount > 0) {
            detailsText += `\n\n${suppressedCount} additional threat${suppressedCount > 1 ? 's' : ''} suppressed (cooldown period)`;
        } else {
            detailsText = `${suppressedCount} threat${suppressedCount > 1 ? 's' : ''} suppressed due to recent dismissal. ${details || 'Monitoring continues...'}`;
        }
    }
    
    threatDetailsEl.textContent = detailsText;
    updateLastScan();
    
    // Auto-expand for threats (but not for suppressed-only threats)
    if (level !== 'safe' && threatCount > 0 && !isExpanded) {
        expandWidget();
        
        // Flash the widget for attention
        widgetContainer.style.animation = 'none';
        setTimeout(() => {
            widgetContainer.style.animation = 'bounce 0.5s ease-in-out';
        }, 10);
    }
    
    // Auto-collapse after 10 seconds for safe status
    if (level === 'safe' && isExpanded) {
        setTimeout(() => {
            if (currentThreatLevel === 'safe') {
                collapseWidget();
            }
        }, 10000);
    }
    
    // Show widget if hidden and there are threats
    if (level !== 'safe' && !isVisible) {
        showWidget();
    }
    
    // Only auto-hide widget if monitoring is completely stopped (not just dismissed)
    // Widget should stay visible in safe state to show monitoring is active
    
    // Log for debugging
    if (suppressedCount > 0) {
        console.log(`Overlay updated: ${level} with ${threatCount} active, ${suppressedCount} suppressed`);
    }
}

function getThreatLevelText(level) {
    switch (level) {
        case 'alert':
            return '\u{1F6A8} THREAT DETECTED';
        case 'warning':
            return '\u{26A0}\u{FE0F} CAUTION ADVISED';
        case 'safe':
        default:
            return '\u{2705} All Clear';
    }
}

function updateLastScan() {
    const now = new Date();
    lastScanEl.textContent = `Last scan: ${now.toLocaleTimeString()}`;
}

function dismissCurrentAlert() {
    // Add transition class to prevent artifacts
    widgetContainer.style.transition = 'all 0.3s ease';
    
    // Reset to safe status
    updateThreatStatus({
        level: 'safe',
        message: 'Monitoring active',
        details: 'Threat alert dismissed. Desktop monitoring continues...',
        timestamp: Date.now(),
        count: 0,
        suppressed: 0
    });
    
    // Collapse to compact mode but keep widget visible
    collapseWidget();
    
    // Ensure widget stays visible in safe state
    if (!isVisible) {
        showWidget();
    }
    
    // Force repaint to clear any artifacts
    setTimeout(() => {
        widgetContainer.style.transform = 'translateZ(0)';
        setTimeout(() => {
            widgetContainer.style.transform = '';
        }, 50);
    }, 100);
    
    // Notify main process
    if (window.electronAPI) {
        window.electronAPI.dismissAlert();
    }
}

// Initialize when DOM is loaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
} 
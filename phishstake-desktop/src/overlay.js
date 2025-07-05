// Overlay widget state
let isExpanded = false;
let currentThreatLevel = 'safe';
let threatCount = 0;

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

function updateThreatStatus(data) {
    const { level, message, details, timestamp, count } = data;
    
    currentThreatLevel = level;
    threatCount = count || 0;
    
    // Update status dots
    statusDot.className = `status-dot ${level}`;
    statusDotExpanded.className = `status-dot ${level}`;
    
    // Update compact widget style
    compactWidget.className = `widget-compact ${level !== 'safe' ? level : ''}`;
    
    // Update expanded widget style
    expandedWidget.className = `widget-expanded ${level !== 'safe' ? level : ''}`;
    
    // Update threat count
    if (threatCount > 0) {
        threatCountEl.textContent = threatCount;
        threatCountEl.classList.add('visible');
    } else {
        threatCountEl.classList.remove('visible');
    }
    
    // Update content
    threatLevelEl.textContent = getThreatLevelText(level);
    threatDetailsEl.textContent = details || message || 'No additional details';
    updateLastScan();
    
    // Auto-expand for threats
    if (level !== 'safe' && !isExpanded) {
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
}

function getThreatLevelText(level) {
    switch (level) {
        case 'alert':
            return '🚨 THREAT DETECTED';
        case 'warning':
            return '⚠️ CAUTION ADVISED';
        case 'safe':
        default:
            return '✅ All Clear';
    }
}

function updateLastScan() {
    const now = new Date();
    lastScanEl.textContent = `Last scan: ${now.toLocaleTimeString()}`;
}

function dismissCurrentAlert() {
    // Reset to safe status
    updateThreatStatus({
        level: 'safe',
        message: 'Alert dismissed',
        details: 'Threat alert has been acknowledged',
        timestamp: Date.now(),
        count: 0
    });
    
    collapseWidget();
    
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
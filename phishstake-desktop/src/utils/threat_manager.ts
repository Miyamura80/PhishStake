import * as crypto from 'crypto';
import { AnalysisResult } from './gemini';

export interface ThreatDetectionConfig {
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
}

export interface ThreatMemory {
    id: string;
    threatType: string;
    firstSeen: number;
    lastSeen: number;
    detectionCount: number;
    highestConfidence: number;
    status: 'buffering' | 'active' | 'dismissed' | 'expired';
    contentHash: string;
    originalAnalysis: AnalysisResult;
}

export interface ScreenshotCache {
    timestamp: number;
    imageHash: string;
    changePercentage?: number;
}

export interface ThreatDecision {
    shouldAlert: boolean;
    level: 'safe' | 'warning' | 'alert';
    activeThreats: ThreatMemory[];
    suppressedCount: number;
    reason: string;
}

export class ThreatManager {
    private threatMemory: Map<string, ThreatMemory> = new Map();
    private screenshotCache: ScreenshotCache | null = null;
    private cooldowns: Map<string, number> = new Map();
    private cleanupTimer: NodeJS.Timeout;
    private config: ThreatDetectionConfig;

    constructor(config: ThreatDetectionConfig) {
        this.config = config;
        
        // Start periodic cleanup
        this.cleanupTimer = setInterval(() => {
            this.cleanupExpiredThreats();
        }, this.config.cleanup_interval);
    }

    destroy(): void {
        if (this.cleanupTimer) {
            clearInterval(this.cleanupTimer);
        }
    }

    /**
     * Compare current screenshot with previous to determine if analysis is needed
     */
    hasScreenChanged(imageData: string): boolean {
        try {
            const currentHash = this.generateImageHash(imageData);
            const currentTimestamp = Date.now();

            // First screenshot - always analyze
            if (!this.screenshotCache) {
                this.screenshotCache = {
                    timestamp: currentTimestamp,
                    imageHash: currentHash
                };
                return true;
            }

            // Same hash - no change
            if (this.screenshotCache.imageHash === currentHash) {
                return false;
            }

            // Calculate change percentage (simplified - in real implementation would use pixel comparison)
            const changePercentage = this.calculateChangePercentage(
                this.screenshotCache.imageHash,
                currentHash
            );

            // Update cache
            this.screenshotCache = {
                timestamp: currentTimestamp,
                imageHash: currentHash,
                changePercentage
            };

            if (this.config.debug_logging) {
                console.log(`Screenshot change: ${(changePercentage * 100).toFixed(1)}%`);
            }

            return changePercentage >= this.config.change_threshold;
        } catch (error) {
            console.error('Error in screenshot comparison:', error);
            return true; // Fall back to analysis on error
        }
    }

    /**
     * Process analysis results through threat management system
     */
    processAnalysisResults(analysisResults: AnalysisResult[]): ThreatDecision {
        const currentTime = Date.now();
        const activeThreats: ThreatMemory[] = [];
        let suppressedCount = 0;
        let highestThreatLevel: 'safe' | 'warning' | 'alert' = 'safe';

        // Process each analysis result
        for (const result of analysisResults) {
            if (!result.threatDetected) continue;

            const threatId = this.generateThreatId(result);
            const existingThreat = this.threatMemory.get(threatId);

            if (existingThreat) {
                // Update existing threat
                existingThreat.lastSeen = currentTime;
                existingThreat.detectionCount++;
                existingThreat.highestConfidence = Math.max(
                    existingThreat.highestConfidence,
                    result.confidenceScore
                );

                // Check if threat should be promoted to active
                if (existingThreat.status === 'buffering') {
                    if (this.shouldPromoteToActive(existingThreat)) {
                        existingThreat.status = 'active';
                    }
                }
            } else {
                // Create new threat
                const newThreat: ThreatMemory = {
                    id: threatId,
                    threatType: result.threatType || 'Unknown Threat',
                    firstSeen: currentTime,
                    lastSeen: currentTime,
                    detectionCount: 1,
                    highestConfidence: result.confidenceScore,
                    status: 'buffering',
                    contentHash: this.generateContentHash(result),
                    originalAnalysis: result
                };

                // High confidence threats can be promoted immediately
                if (this.shouldPromoteToActive(newThreat)) {
                    newThreat.status = 'active';
                }

                this.threatMemory.set(threatId, newThreat);
            }
        }

        // Collect active threats and check cooldowns
        for (const [id, threat] of this.threatMemory) {
            if (threat.status === 'active' && !this.isInCooldown(id)) {
                activeThreats.push(threat);
                
                // Determine threat level
                if (threat.highestConfidence >= this.config.high_confidence_threshold) {
                    highestThreatLevel = 'alert';
                } else if (threat.highestConfidence >= this.config.medium_confidence_threshold && highestThreatLevel !== 'alert') {
                    highestThreatLevel = 'warning';
                }
            } else if (threat.status === 'active' && this.isInCooldown(id)) {
                suppressedCount++;
            }
        }

        const shouldAlert = activeThreats.length > 0;
        const reason = this.generateDecisionReason(activeThreats, suppressedCount);

        return {
            shouldAlert,
            level: shouldAlert ? highestThreatLevel : 'safe',
            activeThreats,
            suppressedCount,
            reason
        };
    }

    /**
     * Dismiss a specific threat (user action)
     */
    dismissThreat(threatId: string): void {
        const threat = this.threatMemory.get(threatId);
        if (threat) {
            threat.status = 'dismissed';
            
            // Set cooldown based on threat level
            const cooldownDuration = threat.highestConfidence >= this.config.high_confidence_threshold 
                ? this.config.high_alert_cooldown 
                : this.config.medium_alert_cooldown;
            
            this.cooldowns.set(threatId, Date.now() + cooldownDuration);
            
            if (this.config.debug_logging) {
                console.log(`Threat ${threatId} dismissed with ${cooldownDuration}ms cooldown`);
            }
        }
    }

    /**
     * Dismiss all active threats
     */
    dismissAllThreats(): void {
        for (const [id, threat] of this.threatMemory) {
            if (threat.status === 'active') {
                this.dismissThreat(id);
            }
        }
    }

    /**
     * Get current system statistics
     */
    getStatistics(): any {
        const stats = {
            totalThreats: this.threatMemory.size,
            activeThreats: 0,
            bufferingThreats: 0,
            dismissedThreats: 0,
            activeCooldowns: this.cooldowns.size,
            lastScreenshotChange: this.screenshotCache?.changePercentage || 0
        };

        for (const threat of this.threatMemory.values()) {
            switch (threat.status) {
                case 'active': stats.activeThreats++; break;
                case 'buffering': stats.bufferingThreats++; break;
                case 'dismissed': stats.dismissedThreats++; break;
            }
        }

        return stats;
    }

    // Private methods

    private generateImageHash(imageData: string): string {
        return crypto.createHash('md5').update(imageData).digest('hex');
    }

    private calculateChangePercentage(hash1: string, hash2: string): number {
        // Simplified change calculation based on hash difference
        // In production, would use actual pixel comparison
        if (hash1 === hash2) return 0;
        
        let differences = 0;
        const minLength = Math.min(hash1.length, hash2.length);
        
        for (let i = 0; i < minLength; i++) {
            if (hash1[i] !== hash2[i]) differences++;
        }
        
        return differences / minLength;
    }

    private generateThreatId(result: AnalysisResult): string {
        const content = `${result.threatType}_${Math.floor(result.confidenceScore / 10) * 10}`;
        return crypto.createHash('md5').update(content).digest('hex').substring(0, 12);
    }

    private generateContentHash(result: AnalysisResult): string {
        const content = `${result.details}_${result.threatType}`;
        return crypto.createHash('md5').update(content).digest('hex');
    }

    private shouldPromoteToActive(threat: ThreatMemory): boolean {
        const confidence = threat.highestConfidence;
        const detectionCount = threat.detectionCount;

        if (confidence >= this.config.high_confidence_threshold) {
            return detectionCount >= this.config.required_detections_high;
        } else if (confidence >= this.config.medium_confidence_threshold) {
            return detectionCount >= this.config.required_detections_medium;
        } else {
            return detectionCount >= this.config.required_detections_low;
        }
    }

    private isInCooldown(threatId: string): boolean {
        const cooldownEnd = this.cooldowns.get(threatId);
        if (!cooldownEnd) return false;
        
        const now = Date.now();
        if (now >= cooldownEnd) {
            this.cooldowns.delete(threatId);
            return false;
        }
        
        return true;
    }

    private cleanupExpiredThreats(): void {
        const now = Date.now();
        const toDelete: string[] = [];

        for (const [id, threat] of this.threatMemory) {
            // Remove threats that haven't been seen recently
            if (now - threat.lastSeen > this.config.threat_memory_duration) {
                toDelete.push(id);
            }
            
            // Auto-expire old active threats
            if (threat.status === 'active' && now - threat.firstSeen > this.config.auto_expire_time) {
                threat.status = 'expired';
                toDelete.push(id);
            }
        }

        for (const id of toDelete) {
            this.threatMemory.delete(id);
            this.cooldowns.delete(id);
        }

        if (toDelete.length > 0 && this.config.debug_logging) {
            console.log(`Cleaned up ${toDelete.length} expired threats`);
        }
    }

    private generateDecisionReason(activeThreats: ThreatMemory[], suppressedCount: number): string {
        if (activeThreats.length === 0 && suppressedCount === 0) {
            return 'No threats detected';
        }
        
        if (activeThreats.length === 0 && suppressedCount > 0) {
            return `${suppressedCount} threat(s) suppressed due to cooldown`;
        }
        
        const threatTypes = activeThreats.map(t => t.threatType).join(', ');
        let reason = `${activeThreats.length} active threat(s): ${threatTypes}`;
        
        if (suppressedCount > 0) {
            reason += ` (${suppressedCount} suppressed)`;
        }
        
        return reason;
    }
} 
import { useEffect, useRef, useState } from 'react';
import type {
  PiOperationsUpdatedPayload,
  PiRegistryChangedPayload,
} from '../types/telemetry';

export interface PiHotContext {
  on: (event: string, cb: (payload: unknown) => void) => void;
  off: (event: string, cb: (payload: unknown) => void) => void;
}

export interface PiLiveSyncHandlers {
  onRegistryChanged: (payload: PiRegistryChangedPayload) => void;
  onOperationsUpdated: (payload: PiOperationsUpdatedPayload) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export interface UsePiLiveSyncOptions {
  onRegistryChanged: (payload: PiRegistryChangedPayload) => void;
  onOperationsUpdated: (payload: PiOperationsUpdatedPayload) => void;
  hotContext?: PiHotContext | null;
}

export interface UsePiLiveSyncResult {
  isLiveConnected: boolean;
  lastEventAt: string | null;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

function normalizeTimestamp(value: unknown): string {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : new Date().toISOString();
}

function normalizeRegistryChangedPayload(raw: unknown): PiRegistryChangedPayload {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    projectIds: normalizeStringArray(record.projectIds),
    files: normalizeStringArray(record.files),
    timestamp: normalizeTimestamp(record.timestamp),
  };
}

function normalizeOperationsUpdatedPayload(raw: unknown): PiOperationsUpdatedPayload {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    timestamp: normalizeTimestamp(record.timestamp),
  };
}

/**
 * Pure adapter subscribing to Vite's HMR custom event channel and tearing down
 * exact listener references so React 19 StrictMode double-effects never leak.
 */
export function subscribePiLiveSync(
  hot: PiHotContext | undefined,
  handlers: PiLiveSyncHandlers
): () => void {
  if (!hot) {
    handlers.onConnectionChange?.(false);
    return () => {};
  }

  const handleRegistryChanged = (raw: unknown) => {
    handlers.onRegistryChanged(normalizeRegistryChangedPayload(raw));
  };

  const handleOperationsUpdated = (raw: unknown) => {
    handlers.onOperationsUpdated(normalizeOperationsUpdatedPayload(raw));
  };

  const handleWsDisconnect = () => {
    handlers.onConnectionChange?.(false);
  };

  const handleWsConnect = () => {
    handlers.onConnectionChange?.(true);
  };

  hot.on('pi:registry-changed', handleRegistryChanged);
  hot.on('pi:operations-updated', handleOperationsUpdated);
  hot.on('vite:ws:disconnect', handleWsDisconnect);
  hot.on('vite:ws:connect', handleWsConnect);
  handlers.onConnectionChange?.(true);

  return () => {
    hot.off('pi:registry-changed', handleRegistryChanged);
    hot.off('pi:operations-updated', handleOperationsUpdated);
    hot.off('vite:ws:disconnect', handleWsDisconnect);
    hot.off('vite:ws:connect', handleWsConnect);
  };
}

/**
 * React hook wrapping Vite custom WebSocket live-sync events for registry and
 * operations log changes with ref-stabilized handlers.
 */
export function usePiLiveSync(options: UsePiLiveSyncOptions): UsePiLiveSyncResult {
  const resolvedHot =
    options.hotContext === undefined ? import.meta.hot : (options.hotContext ?? undefined);

  const [isLiveConnected, setIsLiveConnected] = useState<boolean>(() => Boolean(resolvedHot));
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  const onRegistryChangedRef = useRef(options.onRegistryChanged);
  onRegistryChangedRef.current = options.onRegistryChanged;

  const onOperationsUpdatedRef = useRef(options.onOperationsUpdated);
  onOperationsUpdatedRef.current = options.onOperationsUpdated;

  useEffect(() => {
    return subscribePiLiveSync(resolvedHot, {
      onRegistryChanged: (payload) => {
        setLastEventAt(payload.timestamp);
        onRegistryChangedRef.current(payload);
      },
      onOperationsUpdated: (payload) => {
        setLastEventAt(payload.timestamp);
        onOperationsUpdatedRef.current(payload);
      },
      onConnectionChange: (connected) => {
        setIsLiveConnected(connected);
      },
    });
  }, [resolvedHot]);

  return { isLiveConnected, lastEventAt };
}

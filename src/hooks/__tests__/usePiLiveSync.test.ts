import { describe, expect, it, vi } from 'vitest';
import { subscribePiLiveSync, type PiHotContext } from '../usePiLiveSync';

type HotListener = (payload: unknown) => void;

interface MockHotController {
  hot: PiHotContext;
  emit: (event: string, payload?: unknown) => void;
  listenerCount: (event: string) => number;
  onSpy: ReturnType<typeof vi.fn>;
  offSpy: ReturnType<typeof vi.fn>;
}

function createMockHot(): MockHotController {
  const listeners = new Map<string, Set<HotListener>>();
  const onSpy = vi.fn((event: string, cb: HotListener) => {
    let set = listeners.get(event);
    if (!set) {
      set = new Set<HotListener>();
      listeners.set(event, set);
    }
    set.add(cb);
  });

  const offSpy = vi.fn((event: string, cb: HotListener) => {
    listeners.get(event)?.delete(cb);
  });

  return {
    hot: {
      on: onSpy,
      off: offSpy,
    },
    emit: (event: string, payload?: unknown) => {
      const registered = listeners.get(event);
      if (!registered) return;
      for (const cb of [...registered]) {
        cb(payload);
      }
    },
    listenerCount: (event: string) => listeners.get(event)?.size ?? 0,
    onSpy,
    offSpy,
  };
}

describe('subscribePiLiveSync', () => {
  it('registers expected Vite custom WS channels, normalizes payloads, and cleans up exact listener refs', () => {
    const mock = createMockHot();
    const onRegistryChanged = vi.fn();
    const onOperationsUpdated = vi.fn();
    const onConnectionChange = vi.fn();

    const cleanup = subscribePiLiveSync(mock.hot, {
      onRegistryChanged,
      onOperationsUpdated,
      onConnectionChange,
    });

    expect(onConnectionChange).toHaveBeenCalledWith(true);
    expect(mock.listenerCount('pi:registry-changed')).toBe(1);
    expect(mock.listenerCount('pi:operations-updated')).toBe(1);
    expect(mock.listenerCount('vite:ws:disconnect')).toBe(1);
    expect(mock.listenerCount('vite:ws:connect')).toBe(1);

    mock.emit('pi:registry-changed', {
      projectIds: ['AG-CF.Graph', 42, '', null],
      files: ['pages.json', 'components.json', false],
      timestamp: '2026-12-17T02:00:00.000Z',
    });

    expect(onRegistryChanged).toHaveBeenCalledTimes(1);
    expect(onRegistryChanged).toHaveBeenCalledWith({
      projectIds: ['AG-CF.Graph'],
      files: ['pages.json', 'components.json'],
      timestamp: '2026-12-17T02:00:00.000Z',
    });

    mock.emit('pi:operations-updated', {
      timestamp: '2026-12-17T02:00:05.000Z',
    });

    expect(onOperationsUpdated).toHaveBeenCalledTimes(1);
    expect(onOperationsUpdated).toHaveBeenCalledWith({
      timestamp: '2026-12-17T02:00:05.000Z',
    });

    mock.emit('vite:ws:disconnect', {});
    mock.emit('vite:ws:connect', {});
    expect(onConnectionChange).toHaveBeenNthCalledWith(2, false);
    expect(onConnectionChange).toHaveBeenNthCalledWith(3, true);

    cleanup();

    expect(mock.listenerCount('pi:registry-changed')).toBe(0);
    expect(mock.listenerCount('pi:operations-updated')).toBe(0);
    expect(mock.listenerCount('vite:ws:disconnect')).toBe(0);
    expect(mock.listenerCount('vite:ws:connect')).toBe(0);
    expect(mock.offSpy).toHaveBeenCalledTimes(4);

    // Ensure exact same function references were passed to on and off
    for (const [eventName, registeredCb] of mock.onSpy.mock.calls) {
      expect(mock.offSpy).toHaveBeenCalledWith(eventName, registeredCb);
    }

    // Subsequent emits after cleanup must do nothing
    mock.emit('pi:registry-changed', {
      projectIds: ['demo'],
      files: ['pages.json'],
      timestamp: '2026-12-17T02:01:00.000Z',
    });
    mock.emit('pi:operations-updated', { timestamp: '2026-12-17T02:01:01.000Z' });
    mock.emit('vite:ws:disconnect', {});

    expect(onRegistryChanged).toHaveBeenCalledTimes(1);
    expect(onOperationsUpdated).toHaveBeenCalledTimes(1);
    expect(onConnectionChange).toHaveBeenCalledTimes(3);
  });

  it('normalizes malformed or missing payloads without throwing', () => {
    const mock = createMockHot();
    const onRegistryChanged = vi.fn();
    const onOperationsUpdated = vi.fn();

    const cleanup = subscribePiLiveSync(mock.hot, {
      onRegistryChanged,
      onOperationsUpdated,
    });

    mock.emit('pi:registry-changed', null);
    mock.emit('pi:operations-updated', undefined);

    expect(onRegistryChanged).toHaveBeenCalledTimes(1);
    const registryArg = onRegistryChanged.mock.calls[0][0];
    expect(registryArg.projectIds).toEqual([]);
    expect(registryArg.files).toEqual([]);
    expect(typeof registryArg.timestamp).toBe('string');
    expect(registryArg.timestamp.length).toBeGreaterThan(0);

    expect(onOperationsUpdated).toHaveBeenCalledTimes(1);
    const opsArg = onOperationsUpdated.mock.calls[0][0];
    expect(typeof opsArg.timestamp).toBe('string');
    expect(opsArg.timestamp.length).toBeGreaterThan(0);

    cleanup();
  });

  it('supports StrictMode double-mount cleanup without leaving duplicate listeners', () => {
    const mock = createMockHot();
    const onRegistryChanged = vi.fn();
    const onOperationsUpdated = vi.fn();

    const firstCleanup = subscribePiLiveSync(mock.hot, {
      onRegistryChanged,
      onOperationsUpdated,
    });
    firstCleanup();

    const secondCleanup = subscribePiLiveSync(mock.hot, {
      onRegistryChanged,
      onOperationsUpdated,
    });

    expect(mock.listenerCount('pi:registry-changed')).toBe(1);
    mock.emit('pi:registry-changed', {
      projectIds: ['AG-CF.Graph'],
      files: ['components.json'],
      timestamp: '2026-12-17T02:02:00.000Z',
    });

    expect(onRegistryChanged).toHaveBeenCalledTimes(1);
    secondCleanup();
    expect(mock.listenerCount('pi:registry-changed')).toBe(0);
  });

  it('falls back gracefully when import.meta.hot is undefined', () => {
    const onRegistryChanged = vi.fn();
    const onOperationsUpdated = vi.fn();
    const onConnectionChange = vi.fn();

    const cleanup = subscribePiLiveSync(undefined, {
      onRegistryChanged,
      onOperationsUpdated,
      onConnectionChange,
    });

    expect(onConnectionChange).toHaveBeenCalledTimes(1);
    expect(onConnectionChange).toHaveBeenCalledWith(false);
    expect(() => cleanup()).not.toThrow();
  });
});

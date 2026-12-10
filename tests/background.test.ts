import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import backgroundEntrypoint from '@/entrypoints/background';
import { MSG } from '@/lib/messages';
import {
  activeTabIdItem,
  CaptureState,
  captureStateItem,
  matchedAyahItem,
  transcriptItem,
} from '@/lib/state';

interface CommandListener {
  (command: string, tab?: { id?: number; windowId?: number }): void;
}

function setupChromeApis() {
  let offscreenOpen = false;
  const commandListeners: CommandListener[] = [];
  const offscreenMessages: unknown[] = [];

  const offscreen = {
    hasDocument: vi.fn(async () => offscreenOpen),
    createDocument: vi.fn(async () => {
      offscreenOpen = true;
      // Simulate offscreen script attaching its listener and sending OFFSCREEN_READY
      queueMicrotask(() => {
        void fakeBrowser.runtime.onMessage.trigger({ type: MSG.OFFSCREEN_READY }, {}, () => {});
      });
    }),
    closeDocument: vi.fn(async () => {
      offscreenOpen = false;
    }),
  };

  const tabCapture = {
    getMediaStreamId: vi.fn(async () => 'stream-id-123'),
  };

  const sidePanel = {
    open: vi.fn(async () => {}),
  };

  const commands = {
    onCommand: {
      addListener: vi.fn((fn: CommandListener) => {
        commandListeners.push(fn);
      }),
    },
  };

  const setBadgeText = vi.fn(async () => {});
  const setBadgeBackgroundColor = vi.fn(async () => {});

  const b = fakeBrowser as unknown as Record<string, unknown>;
  b.offscreen = offscreen;
  b.tabCapture = tabCapture;
  b.sidePanel = sidePanel;
  b.commands = commands;

  fakeBrowser.action.setBadgeText = setBadgeText;
  fakeBrowser.action.setBadgeBackgroundColor = setBadgeBackgroundColor;

  // Intercept runtime.sendMessage calls from background -> offscreen
  const sendMessageSpy = vi
    .spyOn(fakeBrowser.runtime, 'sendMessage')
    .mockImplementation(async (message: unknown) => {
      offscreenMessages.push(message);
      if (
        typeof message === 'object' &&
        message !== null &&
        (message as { type?: string }).type === MSG.STOP_CAPTURE
      ) {
        return { type: MSG.CAPTURE_STOPPED };
      }
      return undefined;
    });

  const queryTabsSpy = vi
    .spyOn(fakeBrowser.tabs, 'query')
    .mockImplementation(async () => [{ id: 42, windowId: 7 } as Browser.tabs.Tab]);

  return {
    offscreen,
    tabCapture,
    sidePanel,
    commands,
    setBadgeText,
    setBadgeBackgroundColor,
    sendMessageSpy,
    queryTabsSpy,
    offscreenMessages,
    get isOffscreenOpen() {
      return offscreenOpen;
    },
    setOffscreenOpen(val: boolean) {
      offscreenOpen = val;
    },
    triggerCommand(command: string, tab?: { id?: number; windowId?: number }) {
      for (const listener of commandListeners) {
        listener(command, tab);
      }
    },
  };
}

function sendToBackground(message: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    let responded = false;
    const triggerPromise = fakeBrowser.runtime.onMessage.trigger(message, {}, (response) => {
      responded = true;
      resolve(response);
    });
    void Promise.resolve(triggerPromise).then((results) => {
      const hasAsyncListener = Array.isArray(results) && (results as unknown[]).includes(true);
      if (!responded && !hasAsyncListener) {
        resolve(undefined);
      }
    });
  });
}

describe('entrypoints/background', () => {
  let apis: ReturnType<typeof setupChromeApis>;

  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
    apis = setupChromeApis();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fails fast on restricted tabs without creating an offscreen document', async () => {
    backgroundEntrypoint.main();
    apis.tabCapture.getMediaStreamId.mockRejectedValueOnce(
      new Error('Extension cannot capture chrome:// pages'),
    );

    const response = await sendToBackground({
      type: MSG.START_CAPTURE,
      payload: { tabId: 42 },
    });

    expect(response).toEqual({
      type: MSG.ERROR,
      payload: 'Extension cannot capture chrome:// pages',
    });
    expect(apis.offscreen.createDocument).not.toHaveBeenCalled();
    expect(apis.isOffscreenOpen).toBe(false);
    expect(await captureStateItem.getValue()).toBe(CaptureState.IDLE);
    expect(await activeTabIdItem.getValue()).toBeNull();
  });

  it('completes start -> ayah match -> stop lifecycle and closes offscreen document on stop', async () => {
    backgroundEntrypoint.main();

    const startRes = await sendToBackground({
      type: MSG.START_CAPTURE,
      payload: { tabId: 42 },
    });

    expect(startRes).toEqual({ type: MSG.CAPTURE_STARTED });
    expect(apis.tabCapture.getMediaStreamId).toHaveBeenCalledWith({ targetTabId: 42 });
    expect(apis.offscreen.createDocument).toHaveBeenCalledTimes(1);
    expect(apis.isOffscreenOpen).toBe(true);
    expect(apis.offscreenMessages).toContainEqual({
      type: MSG.STREAM_ID,
      payload: 'stream-id-123',
    });
    expect(await captureStateItem.getValue()).toBe(CaptureState.CAPTURING);
    expect(await activeTabIdItem.getValue()).toBe(42);
    expect(apis.setBadgeText).toHaveBeenCalledWith({ text: 'REC' });

    // Ayah match enriches surah metadata
    await sendToBackground({
      type: MSG.AYAH_MATCH,
      payload: {
        index: 1,
        surah: 1,
        ayah: 2,
        uthmani: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ',
        clean: 'الحمد لله رب العالمين',
        score: 9.5,
        isSequential: true,
      },
    });

    const matched = await matchedAyahItem.getValue();
    expect(matched?.surah).toBe(1);
    expect(matched?.ayah).toBe(2);
    expect(matched?.surahNameEnglish).toBe('Al-Fatihah');
    expect(matched?.totalAyahs).toBe(7);

    // Stopping capture notifies offscreen and closes the offscreen document to free RAM
    const stopRes = await sendToBackground({ type: MSG.STOP_CAPTURE });
    expect(stopRes).toEqual({ type: MSG.CAPTURE_STOPPED });
    expect(apis.offscreenMessages).toContainEqual({ type: MSG.STOP_CAPTURE });
    expect(apis.offscreen.closeDocument).toHaveBeenCalledTimes(1);
    expect(apis.isOffscreenOpen).toBe(false);
    expect(await captureStateItem.getValue()).toBe(CaptureState.IDLE);
    expect(await activeTabIdItem.getValue()).toBeNull();
    expect(await matchedAyahItem.getValue()).toBeNull();
    expect(apis.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
  });

  it('clears activeTabId and closes offscreen document when offscreen reports MSG.ERROR', async () => {
    backgroundEntrypoint.main();

    await sendToBackground({ type: MSG.START_CAPTURE, payload: { tabId: 42 } });
    expect(await activeTabIdItem.getValue()).toBe(42);
    expect(apis.isOffscreenOpen).toBe(true);

    await sendToBackground({ type: MSG.ERROR, payload: 'SPEECH_NETWORK' });

    await vi.waitFor(async () => {
      expect(await captureStateItem.getValue()).toBe(CaptureState.IDLE);
      expect(await activeTabIdItem.getValue()).toBeNull();
      expect(await transcriptItem.getValue()).toBe('Error: SPEECH_NETWORK');
      expect(apis.isOffscreenOpen).toBe(false);
    });

    const closeCallsBeforeNav = apis.offscreen.closeDocument.mock.calls.length;
    apis.sendMessageSpy.mockClear();

    // Navigating the previously captured tab while IDLE must NOT trigger a spurious stop
    await fakeBrowser.tabs.onUpdated.trigger(42, { status: 'loading' }, {} as Browser.tabs.Tab);
    expect(apis.offscreen.closeDocument).toHaveBeenCalledTimes(closeCallsBeforeNav);
    expect(apis.sendMessageSpy).not.toHaveBeenCalled();
  });

  it('stops capture only when the captured tab navigates or closes, ignoring other tabs', async () => {
    backgroundEntrypoint.main();

    await sendToBackground({ type: MSG.START_CAPTURE, payload: { tabId: 42 } });
    expect(await captureStateItem.getValue()).toBe(CaptureState.CAPTURING);

    // Unrelated tab update/close should not affect capture
    await fakeBrowser.tabs.onUpdated.trigger(99, { status: 'loading' }, {} as Browser.tabs.Tab);
    await fakeBrowser.tabs.onRemoved.trigger(99, { windowId: 7, isWindowClosing: false });
    expect(await captureStateItem.getValue()).toBe(CaptureState.CAPTURING);
    expect(apis.isOffscreenOpen).toBe(true);

    // Captured tab navigation stops capture and closes offscreen
    await fakeBrowser.tabs.onUpdated.trigger(42, { status: 'loading' }, {} as Browser.tabs.Tab);
    expect(await captureStateItem.getValue()).toBe(CaptureState.IDLE);
    expect(await activeTabIdItem.getValue()).toBeNull();
    expect(apis.isOffscreenOpen).toBe(false);
  });

  it('opens the side panel synchronously before awaiting state on Alt+Shift+L command', async () => {
    backgroundEntrypoint.main();

    const callOrder: string[] = [];
    apis.sidePanel.open.mockImplementation(async () => {
      callOrder.push('sidePanel.open');
    });
    const getStateSpy = vi.spyOn(captureStateItem, 'getValue').mockImplementation(async () => {
      callOrder.push('captureStateItem.getValue');
      return CaptureState.IDLE;
    });

    apis.triggerCommand('toggle-capture', { id: 42, windowId: 7 });

    // sidePanel.open must have been invoked synchronously in the same turn
    expect(apis.sidePanel.open).toHaveBeenCalledWith({ windowId: 7 });
    expect(callOrder[0]).toBe('sidePanel.open');

    getStateSpy.mockRestore();

    await vi.waitFor(async () => {
      expect(await captureStateItem.getValue()).toBe(CaptureState.CAPTURING);
    });

    // Pressing Alt+Shift+L again toggles capture off
    apis.triggerCommand('toggle-capture', { id: 42, windowId: 7 });
    await vi.waitFor(async () => {
      expect(await captureStateItem.getValue()).toBe(CaptureState.IDLE);
      expect(apis.isOffscreenOpen).toBe(false);
    });
  });

  it('reconciles stale CAPTURING state on service worker cold start when offscreen is gone', async () => {
    await captureStateItem.setValue(CaptureState.CAPTURING);
    await activeTabIdItem.setValue(42);
    apis.setOffscreenOpen(false);

    backgroundEntrypoint.main();

    await vi.waitFor(async () => {
      expect(await captureStateItem.getValue()).toBe(CaptureState.IDLE);
      expect(await activeTabIdItem.getValue()).toBeNull();
      expect(await matchedAyahItem.getValue()).toBeNull();
      expect(apis.setBadgeText).toHaveBeenCalledWith({ text: '' });
    });
  });

  it('rejects duplicate START_CAPTURE while already capturing without creating a second offscreen', async () => {
    backgroundEntrypoint.main();

    await sendToBackground({ type: MSG.START_CAPTURE, payload: { tabId: 42 } });
    const secondRes = await sendToBackground({ type: MSG.START_CAPTURE, payload: { tabId: 42 } });

    expect(secondRes).toEqual({ type: MSG.ERROR, payload: 'Already capturing' });
    expect(apis.offscreen.createDocument).toHaveBeenCalledTimes(1);
  });

  it('cleans up offscreen document and state if STREAM_ID dispatch fails', async () => {
    backgroundEntrypoint.main();

    apis.sendMessageSpy.mockRejectedValueOnce(new Error('Receiving end does not exist'));

    const res = await sendToBackground({ type: MSG.START_CAPTURE, payload: { tabId: 42 } });
    expect(res).toEqual({ type: MSG.ERROR, payload: 'Receiving end does not exist' });
    expect(await captureStateItem.getValue()).toBe(CaptureState.IDLE);
    expect(await activeTabIdItem.getValue()).toBeNull();
    expect(apis.isOffscreenOpen).toBe(false);
  });

  it('closes offscreen without echoing STOP_CAPTURE when offscreen emits MSG.CAPTURE_STOPPED', async () => {
    backgroundEntrypoint.main();

    await sendToBackground({ type: MSG.START_CAPTURE, payload: { tabId: 42 } });
    apis.sendMessageSpy.mockClear();

    const res = await sendToBackground({ type: MSG.CAPTURE_STOPPED });
    expect(res).toEqual({ type: MSG.CAPTURE_STOPPED });
    expect(apis.sendMessageSpy).not.toHaveBeenCalled();
    expect(apis.offscreen.closeDocument).toHaveBeenCalledTimes(1);
    expect(apis.isOffscreenOpen).toBe(false);
    expect(await captureStateItem.getValue()).toBe(CaptureState.IDLE);
    expect(await activeTabIdItem.getValue()).toBeNull();
  });

  it('rejects concurrent START_CAPTURE while STARTING without racing offscreen creation', async () => {
    backgroundEntrypoint.main();

    let resolveStreamId!: (id: string) => void;
    apis.tabCapture.getMediaStreamId.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStreamId = resolve;
        }),
    );

    const firstPromise = sendToBackground({ type: MSG.START_CAPTURE, payload: { tabId: 42 } });
    await vi.waitFor(async () => {
      expect(await captureStateItem.getValue()).toBe(CaptureState.STARTING);
    });

    const secondRes = await sendToBackground({ type: MSG.START_CAPTURE, payload: { tabId: 42 } });
    expect(secondRes).toEqual({ type: MSG.ERROR, payload: 'Operation in progress' });

    resolveStreamId('stream-id-concurrent');
    const firstRes = await firstPromise;
    expect(firstRes).toEqual({ type: MSG.CAPTURE_STARTED });
    expect(apis.offscreen.createDocument).toHaveBeenCalledTimes(1);
  });

  it('opens the side panel on action icon click', async () => {
    backgroundEntrypoint.main();

    await fakeBrowser.action.onClicked.trigger({ id: 42, windowId: 7 } as Browser.tabs.Tab);
    expect(apis.sidePanel.open).toHaveBeenCalledWith({ windowId: 7 });
  });
});

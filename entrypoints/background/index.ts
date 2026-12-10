import { type CaptureResponseMessage, isExtensionMessage, MSG } from '@/lib/messages';
import { formatAyahMarker, getSurahMeta, isSajdah } from '@/lib/quran-meta';
import {
  activeTabIdItem,
  CaptureState,
  type CaptureStateValue,
  captureStateItem,
  matchedAyahItem,
  transcriptItem,
} from '@/lib/state';

export default defineBackground(() => {
  let creatingOffscreen: Promise<void> | null = null;
  let activeTransition = false;

  // Reconcile cold-start state: if the service worker terminated or restarted while
  // in a non-idle state, verify whether an offscreen document actually exists.
  reconcileState().catch((err) => {
    console.warn('Initial state reconciliation error:', err);
  });

  // Support keyboard shortcut command for toggle capture (valid user gesture for activeTab + sidePanel)
  browser.commands?.onCommand?.addListener((command, tab) => {
    if (command !== 'toggle-capture') return;

    // Preserve the user gesture token synchronously before any await boundary to open the side panel
    if (tab?.windowId !== undefined) {
      browser.sidePanel.open({ windowId: tab.windowId }).catch((err) => {
        console.warn('Non-fatal sidePanel.open error:', err);
      });
    }

    void (async () => {
      const currentState = await captureStateItem.getValue();
      if (currentState === CaptureState.CAPTURING) {
        await handleStopCapture();
      } else if (currentState === CaptureState.IDLE) {
        let targetTabId = tab?.id;
        if (!targetTabId) {
          const [activeTab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
          targetTabId = activeTab?.id;
        }
        await handleStartCapture(targetTabId).catch((err) => {
          console.warn('Command toggle capture failed:', err);
        });
      }
    })();
  });

  browser.action.onClicked.addListener(async (tab) => {
    // Preserve the user gesture token synchronously before any await boundary to open sidepanel
    if (tab.windowId !== undefined) {
      browser.sidePanel.open({ windowId: tab.windowId }).catch((err) => {
        console.warn('Non-fatal sidePanel.open error:', err);
      });
    }
  });

  browser.tabs.onRemoved.addListener(async (closedTabId) => {
    const activeTabId = await activeTabIdItem.getValue();
    if (closedTabId === activeTabId) {
      await handleStopCapture();
    }
  });

  // Release capture if the captured tab navigates, reloads, or changes URL (SPA navigation)
  browser.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
    const activeTabId = await activeTabIdItem.getValue();
    if (tabId === activeTabId && (changeInfo.status === 'loading' || Boolean(changeInfo.url))) {
      await handleStopCapture();
    }
  });

  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isExtensionMessage(message)) return;

    if (message.type === MSG.START_CAPTURE) {
      const explicitTabId =
        typeof message.payload === 'object' &&
        message.payload !== null &&
        'tabId' in message.payload
          ? (message.payload as { tabId?: number }).tabId
          : undefined;
      handleStartCapture(explicitTabId)
        .then(sendResponse)
        .catch((err: Error) => {
          console.warn('Capture Start Error:', err);
          captureStateItem.setValue(CaptureState.IDLE);
          updateBadge(CaptureState.IDLE);
          matchedAyahItem.setValue(null);
          sendResponse({ type: MSG.ERROR, payload: err.message });
        });
      return true;
    }

    if (message.type === MSG.STOP_CAPTURE) {
      handleStopCapture()
        .then(sendResponse)
        .catch((err: Error) => {
          sendResponse({ type: MSG.ERROR, payload: err.message });
        });
      return true;
    }

    if (message.type === MSG.CAPTURE_STOPPED) {
      handleStopCapture({ notifyOffscreen: false })
        .then(sendResponse)
        .catch((err: Error) => {
          sendResponse({ type: MSG.ERROR, payload: err.message });
        });
      return true;
    }

    if (message.type === MSG.TRANSCRIPT) {
      transcriptItem.setValue(message.payload);
      return;
    }

    if (message.type === MSG.AYAH_MATCH) {
      const match = message.payload;
      const meta = getSurahMeta(match.surah);
      matchedAyahItem.setValue({
        ...match,
        surahNameArabic: meta?.nameArabic,
        surahNameEnglish: meta?.nameEnglish,
        totalAyahs: meta?.totalAyahs,
        ayahMarker: formatAyahMarker(match.ayah),
        isSajdah: isSajdah(match.surah, match.ayah),
      });
      return;
    }

    if (message.type === MSG.ERROR) {
      console.error('Offscreen Error:', message.payload);
      void (async () => {
        await captureStateItem.setValue(CaptureState.IDLE);
        await activeTabIdItem.setValue(null);
        await matchedAyahItem.setValue(null);
        await transcriptItem.setValue(`Error: ${message.payload}`);
        await updateBadge(CaptureState.IDLE);
        await closeOffscreenDocument();
      })();
      return;
    }
  });

  async function handleStartCapture(explicitTabId?: number): Promise<CaptureResponseMessage> {
    if (activeTransition) {
      return { type: MSG.ERROR, payload: 'Operation in progress' };
    }

    activeTransition = true;
    try {
      let state = await captureStateItem.getValue();

      if (state !== CaptureState.IDLE) {
        const offscreenExists = await hasOffscreenDocument();
        if (!offscreenExists) {
          await handleStopCapture({ notifyOffscreen: false });
          state = CaptureState.IDLE;
        }
      }

      if (state === CaptureState.STARTING || state === CaptureState.STOPPING) {
        return { type: MSG.ERROR, payload: 'Operation in progress' };
      }

      if (state === CaptureState.CAPTURING) {
        return { type: MSG.ERROR, payload: 'Already capturing' };
      }

      await captureStateItem.setValue(CaptureState.STARTING);
      await transcriptItem.setValue('');
      await matchedAyahItem.setValue(null);

      try {
        let targetTabId = explicitTabId;
        if (!targetTabId) {
          const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
          targetTabId = tab?.id;
        }
        if (!targetTabId) {
          const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
          targetTabId = tab?.id;
        }

        if (!targetTabId) {
          throw new Error('No active tab found');
        }

        // Request the stream ID before creating the offscreen document so restricted or
        // uninvoked tabs fail fast without allocating an offscreen context and corpus index.
        const streamId = await browser.tabCapture.getMediaStreamId({ targetTabId });

        await ensureOffscreenDocument();

        await browser.runtime.sendMessage({ type: MSG.STREAM_ID, payload: streamId });
        await captureStateItem.setValue(CaptureState.CAPTURING);
        await activeTabIdItem.setValue(targetTabId);
        await updateBadge(CaptureState.CAPTURING);

        return { type: MSG.CAPTURE_STARTED };
      } catch (err) {
        await captureStateItem.setValue(CaptureState.IDLE);
        await activeTabIdItem.setValue(null);
        await matchedAyahItem.setValue(null);
        await updateBadge(CaptureState.IDLE);
        await closeOffscreenDocument();
        throw err;
      }
    } finally {
      activeTransition = false;
    }
  }

  async function handleStopCapture(
    options: { notifyOffscreen?: boolean } = { notifyOffscreen: true },
  ): Promise<CaptureResponseMessage> {
    await captureStateItem.setValue(CaptureState.STOPPING);

    if (options.notifyOffscreen && (await hasOffscreenDocument())) {
      // Bound wait time so an unresponsive offscreen document cannot block stop teardown
      let timerId: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        browser.runtime.sendMessage({ type: MSG.STOP_CAPTURE }).catch(() => {}),
        new Promise<void>((resolve) => {
          timerId = setTimeout(resolve, 300);
        }),
      ]);
      if (timerId !== undefined) clearTimeout(timerId);
    }

    await closeOffscreenDocument();
    await captureStateItem.setValue(CaptureState.IDLE);
    await activeTabIdItem.setValue(null);
    await matchedAyahItem.setValue(null);
    await updateBadge(CaptureState.IDLE);

    return { type: MSG.CAPTURE_STOPPED };
  }

  async function updateBadge(state: CaptureStateValue): Promise<void> {
    if (state === CaptureState.CAPTURING) {
      await browser.action.setBadgeText({ text: 'REC' });
      await browser.action.setBadgeBackgroundColor({ color: '#DC2626' });
    } else {
      await browser.action.setBadgeText({ text: '' });
    }
  }

  async function hasOffscreenDocument(): Promise<boolean> {
    try {
      if (browser.offscreen && typeof browser.offscreen.hasDocument === 'function') {
        return await browser.offscreen.hasDocument();
      }
      if (browser.runtime && typeof browser.runtime.getContexts === 'function') {
        const contexts = await browser.runtime.getContexts({
          contextTypes: ['OFFSCREEN_DOCUMENT'],
        });
        return contexts.length > 0;
      }
    } catch (err) {
      console.warn('Failed to query offscreen contexts:', err);
    }
    return false;
  }

  async function reconcileState(): Promise<void> {
    const currentState = await captureStateItem.getValue();
    if (currentState !== CaptureState.IDLE) {
      const offscreenExists = await hasOffscreenDocument();
      if (!offscreenExists) {
        console.info('Reconciling stale capture state on service worker wake-up:', currentState);
        await captureStateItem.setValue(CaptureState.IDLE);
        await activeTabIdItem.setValue(null);
        await matchedAyahItem.setValue(null);
        await updateBadge(CaptureState.IDLE);
      }
    }
  }

  async function ensureOffscreenDocument(): Promise<void> {
    if (await hasOffscreenDocument()) return;

    if (creatingOffscreen) {
      await creatingOffscreen;
      return;
    }

    creatingOffscreen = (async () => {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      let listener: ((message: unknown) => void) | undefined;

      try {
        const readyPromise = new Promise<void>((resolve, reject) => {
          timeoutId = setTimeout(() => {
            reject(new Error('Offscreen document creation timed out awaiting ready signal'));
          }, 5000);

          listener = (message: unknown) => {
            if (isExtensionMessage(message) && message.type === MSG.OFFSCREEN_READY) {
              resolve();
            }
          };
          browser.runtime.onMessage.addListener(listener);
        });

        await browser.offscreen.createDocument({
          url: 'offscreen.html',
          reasons: ['USER_MEDIA'],
          justification: 'Capture tab audio for Arabic speech recognition',
        });

        await readyPromise;
      } catch (err) {
        if (await hasOffscreenDocument()) {
          await browser.offscreen.closeDocument().catch(() => {});
        }
        throw err;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (listener) browser.runtime.onMessage.removeListener(listener);
      }
    })();

    try {
      await creatingOffscreen;
    } finally {
      creatingOffscreen = null;
    }
  }

  async function closeOffscreenDocument(): Promise<void> {
    if (creatingOffscreen) {
      await creatingOffscreen.catch(() => {});
    }
    try {
      if (await hasOffscreenDocument()) {
        await browser.offscreen.closeDocument();
      }
    } catch (err) {
      console.warn('Failed to close offscreen document:', err);
    }
  }
});

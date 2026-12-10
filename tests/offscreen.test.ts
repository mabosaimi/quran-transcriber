import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { QuranVerse } from '@/lib/matcher';
import { MSG } from '@/lib/messages';

const MINI_CORPUS: QuranVerse[] = [
  [1, 1, 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', 'بسم الله الرحمن الرحيم'],
  [1, 2, 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ', 'الحمد لله رب العالمين'],
  [1, 3, 'ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', 'الرحمن الرحيم'],
  [1, 4, 'مَٰلِكِ يَوْمِ ٱلدِّينِ', 'مالك يوم الدين'],
];

class MockMediaStreamTrack {
  readyState: 'live' | 'ended' = 'live';
  onended: (() => void) | null = null;
  stop = vi.fn(() => {
    this.readyState = 'ended';
  });
}

class MockMediaStream {
  private readonly tracks: MockMediaStreamTrack[];
  constructor(tracks: MockMediaStreamTrack[]) {
    this.tracks = tracks;
  }
  getAudioTracks() {
    return this.tracks;
  }
  getTracks() {
    return this.tracks;
  }
}

class MockAudioContext {
  state: 'running' | 'suspended' = 'running';
  destination = {};
  sourceNode = {
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  createMediaStreamSource = vi.fn(() => this.sourceNode);
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {});
}

class MockSpeechRecognition {
  static instances: MockSpeechRecognition[] = [];

  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((event: SpeechRecognitionEvent) => void) | null = null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null = null;
  onend: (() => void) | null = null;

  start = vi.fn((_track?: MediaStreamTrack) => {});
  abort = vi.fn(() => {});

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }
}

function makeRecognitionEvent(transcripts: string[]): SpeechRecognitionEvent {
  const results = transcripts.map((transcript) => ({
    0: { transcript },
    length: 1,
    isFinal: true,
  }));
  return { results } as unknown as SpeechRecognitionEvent;
}

function sendToOffscreen(message: unknown): Promise<unknown> {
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

describe('entrypoints/offscreen', () => {
  let track: MockMediaStreamTrack;
  let audioCtx: MockAudioContext;
  let sentMessages: unknown[];
  let getUserMediaMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    fakeBrowser.reset();
    vi.restoreAllMocks();
    MockSpeechRecognition.instances = [];
    sentMessages = [];

    track = new MockMediaStreamTrack();
    audioCtx = new MockAudioContext();
    getUserMediaMock = vi.fn(async () => new MockMediaStream([track]));

    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: getUserMediaMock,
      },
    });
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function () {
        return audioCtx;
      }),
    );
    vi.stubGlobal('SpeechRecognition', MockSpeechRecognition);

    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => {
      sentMessages.push(message);
      return undefined;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function bootOffscreen(fetchMock?: ReturnType<typeof vi.fn>) {
    const mockFetch =
      fetchMock ??
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => MINI_CORPUS,
      });
    vi.stubGlobal('fetch', mockFetch);
    await import('@/entrypoints/offscreen/main');
    return mockFetch;
  }

  it('sends OFFSCREEN_READY on boot, emits AYAH_MATCH on changes only, and skips unused TRANSCRIPT IPC', async () => {
    await bootOffscreen();
    expect(sentMessages).toContainEqual({ type: MSG.OFFSCREEN_READY });

    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-abc' });

    await vi.waitFor(() => {
      expect(MockSpeechRecognition.instances).toHaveLength(1);
    });

    const rec = MockSpeechRecognition.instances[0]!;
    expect(rec.start).toHaveBeenCalledWith(track);
    expect(audioCtx.sourceNode.connect).toHaveBeenCalledWith(audioCtx.destination);

    // First verse match emits AYAH_MATCH
    rec.onresult?.(makeRecognitionEvent(['الحمد لله رب العالمين']));
    // Same verse repeated does not emit duplicate AYAH_MATCH
    rec.onresult?.(makeRecognitionEvent(['الحمد لله رب العالمين']));

    const matchMsgs = sentMessages.filter(
      (m) => typeof m === 'object' && m !== null && (m as { type?: string }).type === MSG.AYAH_MATCH,
    );
    const transcriptMsgs = sentMessages.filter(
      (m) =>
        typeof m === 'object' && m !== null && (m as { type?: string }).type === MSG.TRANSCRIPT,
    );

    expect(matchMsgs).toHaveLength(1);
    expect((matchMsgs[0] as { payload: { surah: number; ayah: number } }).payload.ayah).toBe(2);
    expect(transcriptMsgs).toHaveLength(0);
  });

  it('caps consecutive speech network errors at 4 and resets counter after a valid transcript', async () => {
    await bootOffscreen();

    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-net' });
    await vi.waitFor(() => {
      expect(MockSpeechRecognition.instances).toHaveLength(1);
    });

    const rec = MockSpeechRecognition.instances[0]!;

    // 3 network errors do not abort yet
    for (let i = 0; i < 3; i++) {
      rec.onerror?.({ error: 'network' } as SpeechRecognitionErrorEvent);
    }
    expect(sentMessages).not.toContainEqual({ type: MSG.ERROR, payload: 'SPEECH_NETWORK' });

    // A valid transcript resets the consecutive network error counter
    rec.onresult?.(makeRecognitionEvent(['بسم الله الرحمن الرحيم']));

    for (let i = 0; i < 3; i++) {
      rec.onerror?.({ error: 'network' } as SpeechRecognitionErrorEvent);
    }
    expect(sentMessages).not.toContainEqual({ type: MSG.ERROR, payload: 'SPEECH_NETWORK' });

    // 4th consecutive network error stops capture and emits structured SPEECH_NETWORK error
    rec.onerror?.({ error: 'network' } as SpeechRecognitionErrorEvent);
    expect(sentMessages).toContainEqual({ type: MSG.ERROR, payload: 'SPEECH_NETWORK' });
    expect(track.stop).toHaveBeenCalled();
    expect(audioCtx.close).toHaveBeenCalled();
  });

  it('maps service-not-allowed to structured SPEECH_SERVICE_DENIED and stops capture', async () => {
    await bootOffscreen();

    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-denied' });
    await vi.waitFor(() => {
      expect(MockSpeechRecognition.instances).toHaveLength(1);
    });

    const rec = MockSpeechRecognition.instances[0]!;
    rec.onerror?.({ error: 'service-not-allowed' } as SpeechRecognitionErrorEvent);

    expect(sentMessages).toContainEqual({
      type: MSG.ERROR,
      payload: 'SPEECH_SERVICE_DENIED',
    });
    expect(track.stop).toHaveBeenCalled();
  });

  it('self-heals getMatcher() after an initial corpus fetch failure', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Transient fetch failure'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => MINI_CORPUS,
      });

    await bootOffscreen(fetchMock);

    // Wait for eager preload rejection to clear matcherInitPromise
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    await new Promise((r) => setTimeout(r, 10));

    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-recover' });

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(MockSpeechRecognition.instances).toHaveLength(1);
    });

    const rec = MockSpeechRecognition.instances[0]!;
    rec.onresult?.(makeRecognitionEvent(['مالك يوم الدين']));
    expect(sentMessages).toContainEqual(
      expect.objectContaining({
        type: MSG.AYAH_MATCH,
        payload: expect.objectContaining({ surah: 1, ayah: 4 }),
      }),
    );
  });

  it('releases media tracks, AudioContext, and acks MSG.STOP_CAPTURE', async () => {
    await bootOffscreen();

    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-stop' });
    await vi.waitFor(() => {
      expect(MockSpeechRecognition.instances).toHaveLength(1);
    });

    const rec = MockSpeechRecognition.instances[0]!;
    const response = await sendToOffscreen({ type: MSG.STOP_CAPTURE });

    expect(response).toEqual({ type: MSG.CAPTURE_STOPPED });
    expect(rec.abort).toHaveBeenCalled();
    expect(audioCtx.sourceNode.disconnect).toHaveBeenCalled();
    expect(audioCtx.close).toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalled();
  });

  it('stops capture and emits MSG.CAPTURE_STOPPED when the audio track ends externally', async () => {
    await bootOffscreen();

    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-ended' });
    await vi.waitFor(() => {
      expect(MockSpeechRecognition.instances).toHaveLength(1);
    });

    track.onended?.();
    expect(sentMessages).toContainEqual({ type: MSG.CAPTURE_STOPPED });
    expect(track.stop).toHaveBeenCalled();
  });

  it('emits SPEECH_UNAVAILABLE when SpeechRecognition API is missing', async () => {
    vi.stubGlobal('SpeechRecognition', undefined);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    await bootOffscreen();

    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-no-sr' });

    await vi.waitFor(() => {
      expect(sentMessages).toContainEqual({
        type: MSG.ERROR,
        payload: 'SPEECH_UNAVAILABLE',
      });
    });
    expect(track.stop).toHaveBeenCalled();
  });

  it('stops orphaned MediaStream tracks if a newer session supersedes an in-flight getUserMedia', async () => {
    const staleTrack = new MockMediaStreamTrack();
    const freshTrack = new MockMediaStreamTrack();
    let resolveStale!: (stream: MockMediaStream) => void;

    getUserMediaMock
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStale = resolve;
          }),
      )
      .mockResolvedValueOnce(new MockMediaStream([freshTrack]));

    await bootOffscreen();

    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-stale' });
    await sendToOffscreen({ type: MSG.STREAM_ID, payload: 'stream-fresh' });

    await vi.waitFor(() => {
      expect(MockSpeechRecognition.instances).toHaveLength(1);
    });

    // Now the stale session's getUserMedia resolves late; its track must be stopped immediately
    resolveStale(new MockMediaStream([staleTrack]));
    await vi.waitFor(() => {
      expect(staleTrack.stop).toHaveBeenCalledTimes(1);
    });
    expect(freshTrack.stop).not.toHaveBeenCalled();
  });
});

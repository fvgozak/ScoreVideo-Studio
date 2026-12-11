/* Main-thread client bridge for the dedicated MP4 Web Worker + OPFS SyncAccessHandle.
 * Tier 1 ('full'): VideoFrame zero-copy -> Worker VideoEncoder + AAC + MP4 Muxer + OPFS SyncAccessHandle.
 * Tier 2 ('mux-only'): Automatic fallback if GPU driver rejects cross-thread VideoFrame readback:
 *   main-thread VideoEncoder -> encoded H.264 ArrayBuffer -> Worker AAC + MP4 Muxer + OPFS SyncAccessHandle.
 * Tier 3: Caller falls back transparently to main-thread CanvasSource when Worker/SyncAccessHandle unavailable.
 */

export function canUseWorkerEncoder({
  storage = 'memory',
  selectedEngine = 'canvas',
  generatedAudio = false,
  pipelineMode = null,
  adaptive17 = null
} = {}) {
  if (storage !== 'opfs' || selectedEngine !== 'canvas') return false;
  if (generatedAudio || pipelineMode !== null || adaptive17 !== null) return false;
  if (globalThis?.window?.__scoreMotionDisableWorkerEncoder === true) return false;
  if (typeof Worker !== 'function' || typeof VideoFrame !== 'function') return false;
  if (typeof navigator === 'undefined' || typeof navigator?.storage?.getDirectory !== 'function') return false;
  return true;
}

export class WorkerMp4Bridge {
  constructor({ worker, fps, diagnostics, onVideoAck, mode = 'full', encoderConfig = null }) {
    this.worker = worker;
    this.fps = fps;
    this.mode = mode;
    this.encoderConfig = encoderConfig;
    this.diagnostics = diagnostics;
    this.onVideoAck = onVideoAck || null;
    this.failed = null;
    this.closed = false;
    this.submittedFrames = 0;
    this.encodedPackets = 0;
    this.captureMs = 0;
    this.lastEncoderQueueSize = 0;
    this.peakEncoderQueueSize = 0;
    this.localEncoder = null;
    this._localSampleMap = new Map();
    this._audioChunkWaiters = new Map();
    this._audioDoneWaiter = null;
    this._finalizeWaiter = null;
    this._cancelWaiter = null;
    this._onPhase = null;
    this._nextAudioId = 1;

    this.worker.onmessage = event => this._handleMessage(event.data);
    this.worker.onerror = event => {
      const msg = event?.message || 'MP4 encoder worker error';
      this._fail(new Error(msg));
    };
    this.worker.onmessageerror = () => this._fail(new Error('MP4 encoder worker message deserialization error'));

    if (this.mode === 'mux-only') {
      const enc = new VideoEncoder({
        output: (chunk, meta) => {
          if (this.closed || this.failed) return;
          try {
            const buf = new ArrayBuffer(chunk.byteLength);
            chunk.copyTo(buf);
            const entry = this._localSampleMap.get(chunk.timestamp);
            if (entry) this._localSampleMap.delete(chunk.timestamp);
            const encodeMs = entry ? Math.max(0, performance.now() - entry.submittedAt) : 0;
            const frameIndex = entry ? entry.frameIndex : this.encodedPackets;
            // Clone decoderConfig description if present so it transfers cleanly.
            const cleanMeta = meta?.decoderConfig ? {
              decoderConfig: {
                ...meta.decoderConfig,
                ...(meta.decoderConfig.description ? { description: new Uint8Array(meta.decoderConfig.description) } : {})
              }
            } : undefined;
            this.worker.postMessage({
              type: 'encoded-video',
              data: buf,
              chunkType: chunk.type,
              timestamp: chunk.timestamp / 1e6,
              duration: (chunk.duration || 0) / 1e6,
              meta: cleanMeta,
              frameIndex,
              encodeMs
            }, [buf]);
          } catch (error) {
            this._fail(error);
          }
        },
        error: error => this._fail(error)
      });
      enc.configure(encoderConfig);
      this.localEncoder = enc;
    }
  }

  static _launchOnce({
    fps,
    encoderConfig,
    opfsName,
    chunkMiB,
    hasAudio,
    mode,
    probeFrame,
    diagnostics,
    onVideoAck,
    signal,
    workerUrl,
    WorkerClass,
    initTimeoutMs
  }) {
    let worker;
    try {
      worker = new WorkerClass(workerUrl, { type: 'module' });
    } catch (error) {
      try { probeFrame?.close?.(); } catch (_) {}
      return Promise.resolve({ ok: false, code: 'WORKER_CREATE_FAILED', error: String(error?.message || error) });
    }
    return new Promise(resolve => {
      let settled = false;
      const done = async result => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (!result.ok) {
          worker.onmessage = null;
          worker.onerror = null;
          try { worker.terminate(); } catch (_) {}
          try {
            const directory = await navigator.storage.getDirectory();
            await directory.removeEntry(opfsName);
          } catch (error) {
            if (error?.name !== 'NotFoundError') {
              result = { ...result, cleanupUnconfirmed: true,
                error: `${result.error || result.code}; OPFS startup cleanup: ${String(error?.message || error)}` };
            }
          }
        }
        resolve(result);
      };
      const onAbort = () => done({ ok: false, code: 'ABORTED', error: 'Cancelled' });
      const timer = setTimeout(() => done({ ok: false, code: 'INIT_TIMEOUT', error: 'Worker init timed out' }), initTimeoutMs);
      signal?.addEventListener('abort', onAbort, { once: true });

      worker.onerror = event => done({ ok: false, code: 'WORKER_ERROR', error: event?.message || 'Worker startup failed' });
      worker.onmessage = event => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'ready') {
          try {
            const bridge = new WorkerMp4Bridge({
              worker,
              fps,
              diagnostics,
              onVideoAck,
              mode: msg.mode || mode,
              encoderConfig: msg.actualEncoderConfig || encoderConfig
            });
            done({ ok: true, bridge, mode: msg.mode || mode, actualEncoderConfig: msg.actualEncoderConfig || encoderConfig });
          } catch (error) {
            done({ ok: false, code: 'BRIDGE_INIT_FAILED', error: String(error?.message || error) });
          }
        } else if (msg.type === 'init-error') {
          done({ ok: false, code: msg.code || 'INIT_FAILED', error: msg.error || 'Worker init failed' });
        }
      };
      try {
        const payload = { type: 'init', fps, encoderConfig, opfsName, chunkMiB, hasAudio, mode, probeFrame: probeFrame || null };
        if (probeFrame) worker.postMessage(payload, [probeFrame]);
        else worker.postMessage(payload);
      } catch (error) {
        try { probeFrame?.close?.(); } catch (_) {}
        done({ ok: false, code: 'POST_INIT_FAILED', error: String(error?.message || error) });
      }
    });
  }

  static async start({
    canvas = null,
    fps,
    encoderConfig,
    opfsName,
    chunkMiB = 4,
    hasAudio = false,
    diagnostics,
    onVideoAck,
    signal,
    workerUrl = new URL('./mp4-encode-worker.js?v=p3v2', import.meta.url),
    WorkerClass = globalThis.Worker,
    initTimeoutMs = 10000
  }) {
    let probeFrame = null;
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      try {
        probeFrame = new VideoFrame(canvas, { timestamp: 0, duration: Math.max(1, Math.round(1e6 / fps)) });
      } catch (_) {
        probeFrame = null;
      }
    }
    const first = await WorkerMp4Bridge._launchOnce({
      fps, encoderConfig, opfsName, chunkMiB, hasAudio, mode: 'full', probeFrame,
      diagnostics, onVideoAck, signal, workerUrl, WorkerClass, initTimeoutMs
    });
    if (first.ok) return first;
    if (first.cleanupUnconfirmed) throw Object.assign(new Error(first.error), { cleanupUnconfirmed: true });
    // Automatic Tier 2 fallback: if the GPU driver rejects cross-thread VideoFrame readback
    // (e.g. SwiftShader / older D3D11 drivers), keep OPFS SyncAccessHandle + MP4 muxing + AAC
    // in the worker while running VideoEncoder on the main thread!
    if (first.code === 'FRAME_TRANSFER_UNSUPPORTED' && typeof VideoEncoder === 'function' && !signal?.aborted) {
      const second = await WorkerMp4Bridge._launchOnce({
        fps, encoderConfig, opfsName, chunkMiB, hasAudio, mode: 'mux-only', probeFrame: null,
        diagnostics, onVideoAck, signal, workerUrl, WorkerClass, initTimeoutMs
      });
      if (second.cleanupUnconfirmed) throw Object.assign(new Error(second.error), { cleanupUnconfirmed: true });
      return second;
    }
    return first;
  }

  _fail(error) {
    if (this.failed) return;
    this.failed = error instanceof Error ? error : new Error(String(error));
    this.diagnostics?.fail?.(this.failed);
    for (const waiter of this._audioChunkWaiters.values()) waiter.reject(this.failed);
    this._audioChunkWaiters.clear();
    if (this._audioDoneWaiter) {
      this._audioDoneWaiter.reject(this.failed);
      this._audioDoneWaiter = null;
    }
    if (this._finalizeWaiter) {
      this._finalizeWaiter.reject(this.failed);
      this._finalizeWaiter = null;
    }
  }

  _handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'video-ack':
        this.encodedPackets = msg.encodedPackets;
        if (this.mode === 'full') {
          this.lastEncoderQueueSize = msg.encoderQueueSize || 0;
          if (this.lastEncoderQueueSize > this.peakEncoderQueueSize) {
            this.peakEncoderQueueSize = this.lastEncoderQueueSize;
          }
        }
        this.diagnostics?.videoPacket({ byteLength: msg.byteLength, timestamp: msg.timestamp });
        this.onVideoAck?.(msg.frameIndex, msg.encodeMs);
        break;
      case 'audio-ack': {
        const w = this._audioChunkWaiters.get(msg.id);
        if (w) {
          this._audioChunkWaiters.delete(msg.id);
          w.resolve();
        }
        break;
      }
      case 'audio-done':
        if (this._audioDoneWaiter) {
          const w = this._audioDoneWaiter;
          this._audioDoneWaiter = null;
          w.resolve({
            audioEncodedPackets: msg.audioEncodedPackets || 0,
            audioEncodeMs: msg.audioEncodeMs || 0
          });
        }
        break;
      case 'phase':
        this._onPhase?.(msg.phase);
        break;
      case 'finalized':
        this._applyOpfsStats(msg.opfsStats);
        if (this._finalizeWaiter) {
          const w = this._finalizeWaiter;
          this._finalizeWaiter = null;
          w.resolve(msg);
        }
        break;
      case 'finalize-error':
      case 'error':
        this._fail(new Error(msg.error || 'Worker MP4 encoding failed'));
        break;
      case 'cancelled':
        if (this._cancelWaiter) {
          const w = this._cancelWaiter;
          this._cancelWaiter = null;
          w();
        }
        break;
    }
  }

  _applyOpfsStats(opfsStats) {
    if (!opfsStats || !this.diagnostics) return;
    this.diagnostics.opfsWriteCount = opfsStats.opfsWriteCount || 0;
    this.diagnostics.opfsWrittenBytes = opfsStats.opfsWrittenBytes || 0;
    this.diagnostics.opfsWriteMs = opfsStats.opfsWriteMs || 0;
    this.diagnostics.opfsMaxWriteMs = opfsStats.opfsMaxWriteMs || 0;
    this.diagnostics.opfsCloseMs = opfsStats.opfsCloseMs || 0;
    this.diagnostics.opfsCloseCount = opfsStats.opfsCloseCount || 0;
    this.diagnostics.opfsWriteErrors = opfsStats.opfsWriteErrors || 0;
    this.diagnostics.recentWrites = Array.isArray(opfsStats.recentWrites) ? [...opfsStats.recentWrites] : [];
  }

  assertHealthy() {
    if (this.failed) throw this.failed;
    if (this.closed) throw new Error('Worker MP4 encoder is closed');
  }

  submitFrame(canvas, frameIndex, timestamp, duration) {
    this.assertHealthy();
    const started = performance.now();
    const timestampUs = Math.round(timestamp * 1e6);
    const durationUs = Math.max(1, Math.round(duration * 1e6));
    const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
    const captureElapsed = performance.now() - started;
    this.captureMs += captureElapsed;
    this.submittedFrames++;
    this.diagnostics?.videoSample({ timestamp });
    const keyFrame = frameIndex % Math.max(1, Math.round(this.fps * 2)) === 0;
    if (this.mode === 'mux-only') {
      try {
        this._localSampleMap.set(timestampUs, { frameIndex, submittedAt: performance.now() });
        if (this._localSampleMap.size > 1024) this._localSampleMap.delete(this._localSampleMap.keys().next().value);
        this.localEncoder.encode(frame, { keyFrame });
        this.lastEncoderQueueSize = this.localEncoder.encodeQueueSize || 0;
        if (this.lastEncoderQueueSize > this.peakEncoderQueueSize) {
          this.peakEncoderQueueSize = this.lastEncoderQueueSize;
        }
      } catch (error) {
        this._fail(error);
        throw error;
      } finally {
        try { frame.close(); } catch (_) {}
      }
    } else {
      try {
        this.worker.postMessage({ type: 'video', frame, frameIndex, timestampUs, keyFrame }, [frame]);
      } catch (error) {
        try { frame.close(); } catch (_) {}
        this._fail(error);
        throw error;
      }
    }
    const submitMs = performance.now() - started;
    this.diagnostics?.canvasSubmit(submitMs);
    return submitMs;
  }

  async streamAudioBuffer(buffer, duration, shouldCancel) {
    this.assertHealthy();
    const sampleRate = buffer.sampleRate;
    const channels = buffer.numberOfChannels;
    const totalFrames = Math.min(buffer.length, Math.round(duration * sampleRate));
    const chunkFrames = sampleRate * 2;
    let chunks = 0;
    const inFlight = [];
    for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
      if (shouldCancel()) throw new Error('Cancelled');
      this.assertHealthy();
      const frames = Math.min(chunkFrames, totalFrames - offset);
      const data = new Float32Array(frames * channels);
      for (let ch = 0; ch < channels; ch++) {
        buffer.copyFromChannel(data.subarray(ch * frames, (ch + 1) * frames), ch, offset);
      }
      const id = this._nextAudioId++;
      const ackPromise = new Promise((resolve, reject) => {
        this._audioChunkWaiters.set(id, { resolve, reject });
      });
      this.worker.postMessage(
        { type: 'audio-chunk', id, buffer: data.buffer, sampleRate, channels, frames, timestamp: offset / sampleRate },
        [data.buffer]
      );
      inFlight.push(ackPromise);
      chunks++;
      if (inFlight.length >= 4) await inFlight.shift();
    }
    await Promise.all(inFlight);
    if (shouldCancel()) throw new Error('Cancelled');
    this.assertHealthy();
    const endId = this._nextAudioId++;
    const donePromise = new Promise((resolve, reject) => {
      this._audioDoneWaiter = { resolve, reject };
    });
    this.worker.postMessage({ type: 'audio-end', id: endId });
    const doneInfo = await donePromise;
    return {
      stats: { chunks, frames: totalFrames, duration: totalFrames / sampleRate, sampleRate, channels },
      audioEncodedPackets: doneInfo.audioEncodedPackets,
      audioEncodeMs: doneInfo.audioEncodeMs
    };
  }

  async finalize({ onPhase, signal, timeoutMs = 180000 } = {}) {
    this.assertHealthy();
    this._onPhase = onPhase || null;
    try {
      let localDrainMs = 0;
      if (this.localEncoder) {
        onPhase?.('draining-video');
        const t = performance.now();
        if (this.localEncoder.state === 'configured') await this.localEncoder.flush();
        try { if (this.localEncoder.state !== 'closed') this.localEncoder.close(); } catch (_) {}
        localDrainMs = performance.now() - t;
        this.assertHealthy();
      }
      const result = await new Promise((resolve, reject) => {
        let timer;
        const cleanup = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
        };
        const onAbort = () => {
          cleanup();
          this._finalizeWaiter = null;
          reject(new Error('Cancelled'));
        };
        this._finalizeWaiter = {
          resolve: value => { cleanup(); resolve(value); },
          reject: err => { cleanup(); reject(err); }
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => {
          this._finalizeWaiter = null;
          reject(new Error(`Worker MP4 finalization timed out after ${Math.round(timeoutMs / 1000)}s.`));
        }, timeoutMs);
        if (signal?.aborted) { onAbort(); return; }
        this.worker.postMessage({ type: 'finalize' });
      });
      if (localDrainMs > 0) result.videoDrainMs = (result.videoDrainMs || 0) + localDrainMs;
      return result;
    } finally {
      this._onPhase = null;
      this.terminate();
    }
  }

  async abort(settleMs = 1500) {
    if (this.closed) return;
    try {
      if (this.localEncoder && this.localEncoder.state !== 'closed') this.localEncoder.close();
    } catch (_) {}
    try {
      await new Promise(resolve => {
        const timer = setTimeout(() => {
          this._cancelWaiter = null;
          resolve();
        }, settleMs);
        this._cancelWaiter = () => {
          clearTimeout(timer);
          resolve();
        };
        this.worker.postMessage({ type: 'cancel' });
      });
    } catch (_) {
    } finally {
      this.terminate();
    }
  }

  terminate() {
    if (this.closed) return;
    this.closed = true;
    try { if (this.localEncoder && this.localEncoder.state !== 'closed') this.localEncoder.close(); } catch (_) {}
    const cancelErr = this.failed || new Error('Cancelled');
    this.diagnostics?.fail?.(cancelErr);
    for (const waiter of this._audioChunkWaiters.values()) waiter.reject(cancelErr);
    this._audioChunkWaiters.clear();
    if (this._audioDoneWaiter) {
      this._audioDoneWaiter.reject(cancelErr);
      this._audioDoneWaiter = null;
    }
    if (this._finalizeWaiter) {
      this._finalizeWaiter.reject(cancelErr);
      this._finalizeWaiter = null;
    }
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.onmessageerror = null;
    try { this.worker.terminate(); } catch (_) {}
  }

  snapshot() {
    return {
      active: true,
      mode: this.mode,
      opfsSyncHandle: true,
      submittedFrames: this.submittedFrames,
      encodedPackets: this.encodedPackets,
      frameCaptureAvgMs: this.submittedFrames ? +(this.captureMs / this.submittedFrames).toFixed(3) : 0,
      encoderQueueSize: this.lastEncoderQueueSize,
      peakEncoderQueueSize: this.peakEncoderQueueSize,
      failed: this.failed ? String(this.failed.message || this.failed) : null
    };
  }
}

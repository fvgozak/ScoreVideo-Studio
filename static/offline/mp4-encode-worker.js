/* Dedicated Web Worker for off-main-thread H.264/AAC encoding, MP4 muxing,
 * and synchronous OPFS FileSystemSyncAccessHandle writes (no .crswap stalls).
 */
import {
  Output,
  Mp4OutputFormat,
  StreamTarget,
  EncodedVideoPacketSource,
  EncodedPacket,
  AudioSampleSource,
  AudioSample,
  Quality
} from './mediabunny.min.mjs';

const round2 = n => Math.round(n * 100) / 100;

function createSyncOpfsStream(syncHandle, stats) {
  let cursor = 0;
  let closed = false;
  const writeBytes = (bytes, pos) => {
    let written = 0;
    while (written < bytes.byteLength) {
      const view = written === 0 ? bytes : bytes.subarray(written);
      const n = syncHandle.write(view, { at: pos + written });
      if (!(n > 0)) throw new Error(`OPFS sync write returned ${n} at offset ${pos + written}`);
      written += n;
    }
    return pos + written;
  };
  return new WritableStream({
    write(chunk) {
      const started = performance.now();
      try {
        if (chunk && typeof chunk === 'object' && chunk.type === 'seek') {
          if (Number.isFinite(chunk.position)) cursor = chunk.position;
          return;
        }
        if (chunk && typeof chunk === 'object' && chunk.type === 'truncate') {
          if (Number.isFinite(chunk.size)) {
            syncHandle.truncate(chunk.size);
            if (cursor > chunk.size) cursor = chunk.size;
          }
          return;
        }
        let bytes, pos;
        if (chunk && typeof chunk === 'object' && 'data' in chunk) {
          const raw = chunk.data;
          bytes = raw instanceof Uint8Array
            ? raw
            : ArrayBuffer.isView(raw)
              ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
              : new Uint8Array(raw);
          pos = Number.isFinite(chunk.position) ? chunk.position : cursor;
        } else if (chunk instanceof Uint8Array) {
          bytes = chunk;
          pos = cursor;
        } else if (ArrayBuffer.isView(chunk)) {
          bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
          pos = cursor;
        } else if (chunk instanceof ArrayBuffer) {
          bytes = new Uint8Array(chunk);
          pos = cursor;
        } else {
          throw new TypeError('Unsupported OPFS stream chunk');
        }
        cursor = writeBytes(bytes, pos);
        stats.opfsWriteCount++;
        stats.opfsWrittenBytes += bytes.byteLength;
      } catch (error) {
        stats.opfsWriteErrors++;
        throw error;
      } finally {
        const elapsed = performance.now() - started;
        stats.opfsWriteMs += elapsed;
        if (elapsed > stats.opfsMaxWriteMs) stats.opfsMaxWriteMs = elapsed;
        stats.recentWrites.push(elapsed);
        if (stats.recentWrites.length > 16) stats.recentWrites.shift();
      }
    },
    close() {
      if (closed) return;
      closed = true;
      const started = performance.now();
      try {
        syncHandle.flush();
        syncHandle.close();
      } finally {
        stats.opfsCloseCount++;
        stats.opfsCloseMs += performance.now() - started;
      }
    },
    abort() {
      if (closed) return;
      closed = true;
      try { syncHandle.close(); } catch (_) {}
    }
  });
}

let state = null;

function snapshotOpfs(stats) {
  return {
    opfsWriteCount: stats.opfsWriteCount,
    opfsWrittenBytes: stats.opfsWrittenBytes,
    opfsWriteMs: round2(stats.opfsWriteMs),
    opfsMaxWriteMs: round2(stats.opfsMaxWriteMs),
    opfsCloseMs: round2(stats.opfsCloseMs),
    opfsCloseCount: stats.opfsCloseCount,
    opfsWriteErrors: stats.opfsWriteErrors,
    recentWrites: [...stats.recentWrites]
  };
}

function failState(err) {
  if (!state || state.failed) return;
  state.failed = err instanceof Error ? err : new Error(String(err));
  self.postMessage({ type: 'error', error: String(state.failed.message || state.failed) });
}

async function handleInit(msg) {
  const { fps, encoderConfig, opfsName, chunkMiB = 4, hasAudio = false, mode = 'full', probeFrame = null } = msg;
  const muxOnly = mode === 'mux-only';
  if (!muxOnly && (typeof VideoEncoder === 'undefined' || typeof EncodedPacket === 'undefined')) {
    try { probeFrame?.close?.(); } catch (_) {}
    self.postMessage({ type: 'init-error', code: 'NO_WEBCODECS', error: 'VideoEncoder unavailable in worker' });
    return;
  }
  let syncHandle = null;
  try {
    const dir = await navigator.storage.getDirectory();
    const fileHandle = await dir.getFileHandle(opfsName, { create: true });
    if (typeof fileHandle.createSyncAccessHandle !== 'function') {
      try { probeFrame?.close?.(); } catch (_) {}
      self.postMessage({ type: 'init-error', code: 'NO_SYNC_ACCESS_HANDLE', error: 'FileSystemSyncAccessHandle unavailable' });
      return;
    }
    syncHandle = await fileHandle.createSyncAccessHandle();
    syncHandle.truncate(0);

    let resolvedConfig = encoderConfig;
    if (!muxOnly) {
      const check = await VideoEncoder.isConfigSupported(encoderConfig);
      if (!check?.supported) {
        try { probeFrame?.close?.(); } catch (_) {}
        try { syncHandle.close(); } catch (_) {}
        self.postMessage({ type: 'init-error', code: 'UNSUPPORTED_CONFIG', error: `Unsupported worker encoder config: ${encoderConfig.codec}` });
        return;
      }
      resolvedConfig = check.config || encoderConfig;
      if (probeFrame) {
        try {
          let probeErr = null;
          const probeEnc = new VideoEncoder({ output() {}, error(e) { probeErr = e; } });
          probeEnc.configure(encoderConfig);
          probeEnc.encode(probeFrame, { keyFrame: true });
          try { probeFrame.close(); } catch (_) {}
          await probeEnc.flush();
          probeEnc.close();
          if (probeErr) throw probeErr;
        } catch (probeError) {
          try { probeFrame?.close?.(); } catch (_) {}
          try { syncHandle.close(); } catch (_) {}
          self.postMessage({ type: 'init-error', code: 'FRAME_TRANSFER_UNSUPPORTED', error: String(probeError?.message || probeError) });
          return;
        }
      }
    } else {
      try { probeFrame?.close?.(); } catch (_) {}
    }

    const opfsStats = {
      opfsWriteCount: 0,
      opfsWrittenBytes: 0,
      opfsWriteMs: 0,
      opfsMaxWriteMs: 0,
      opfsCloseMs: 0,
      opfsCloseCount: 0,
      opfsWriteErrors: 0,
      recentWrites: []
    };
    const stream = createSyncOpfsStream(syncHandle, opfsStats);
    const target = new StreamTarget(stream, { chunked: true, chunkSize: chunkMiB * 1048576 });
    const output = new Output({ format: new Mp4OutputFormat(), target });
    const videoPacketSource = new EncodedVideoPacketSource('avc');
    output.addVideoTrack(videoPacketSource, { frameRate: fps });

    let audioSource = null;
    let audioEncodedPackets = 0;
    if (hasAudio) {
      audioSource = new AudioSampleSource({
        codec: 'aac',
        quality: new Quality({ bitrate: 192000 }),
        onEncodedPacket() { audioEncodedPackets++; }
      });
      output.addAudioTrack(audioSource);
    }

    const s = {
      fps,
      encoderConfig,
      syncHandle,
      output,
      videoPacketSource,
      audioSource,
      opfsStats,
      submittedFrames: 0,
      encodedPackets: 0,
      videoPacketBytes: 0,
      encodeSubmitMs: 0,
      peakEncoderQueueSize: 0,
      sampleMap: new Map(),
      packetWriteQueue: Promise.resolve(),
      audioQueue: Promise.resolve(),
      audioClosed: !hasAudio,
      audioStartedAt: 0,
      audioEncodeMs: 0,
      getAudioPacketCount: () => audioEncodedPackets,
      cancelled: false,
      failed: null,
      closed: false,
      encoder: null
    };

    if (!muxOnly) {
      const encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (s.cancelled || s.failed) return;
          try {
            const rawPacket = EncodedPacket.fromEncodedChunk(chunk);
            const packet = rawPacket.duration > 0
              ? rawPacket
              : new EncodedPacket(rawPacket.data, rawPacket.type, rawPacket.timestamp, 1 / fps);
            const metaEntry = s.sampleMap.get(chunk.timestamp);
            if (metaEntry) s.sampleMap.delete(chunk.timestamp);
            const encodeElapsed = metaEntry ? Math.max(0, performance.now() - metaEntry.submittedAt) : 0;
            const frameIndex = metaEntry ? metaEntry.frameIndex : s.encodedPackets;
            s.packetWriteQueue = s.packetWriteQueue.then(async () => {
              if (s.cancelled || s.failed) return;
              await s.videoPacketSource.add(packet, meta);
              s.encodedPackets++;
              s.videoPacketBytes += packet.byteLength || 0;
              self.postMessage({
                type: 'video-ack',
                frameIndex,
                encodedPackets: s.encodedPackets,
                byteLength: packet.byteLength || 0,
                timestamp: packet.timestamp,
                encodeMs: encodeElapsed,
                encoderQueueSize: s.encoder?.state === 'configured' ? s.encoder.encodeQueueSize : 0
              });
            }).catch(failState);
          } catch (error) {
            failState(error);
          }
        },
        error: error => failState(error)
      });
      encoder.configure(encoderConfig);
      s.encoder = encoder;
    }

    await output.start();
    state = s;
    self.postMessage({ type: 'ready', mode: muxOnly ? 'mux-only' : 'full', actualEncoderConfig: resolvedConfig });
  } catch (error) {
    if (syncHandle) {
      try { syncHandle.close(); } catch (_) {}
    }
    self.postMessage({ type: 'init-error', code: 'INIT_FAILED', error: String(error?.message || error) });
  }
}

function handleVideo(msg) {
  const { frame, frameIndex, timestampUs, keyFrame } = msg;
  try {
    if (!state || state.cancelled || state.failed || state.closed) return;
    const before = performance.now();
    state.sampleMap.set(timestampUs, { frameIndex, submittedAt: before });
    if (state.sampleMap.size > 1024) state.sampleMap.delete(state.sampleMap.keys().next().value);
    state.encoder.encode(frame, { keyFrame: !!keyFrame });
    state.encodeSubmitMs += performance.now() - before;
    state.submittedFrames++;
    if (state.encoder.encodeQueueSize > state.peakEncoderQueueSize) {
      state.peakEncoderQueueSize = state.encoder.encodeQueueSize;
    }
  } catch (error) {
    failState(error);
  } finally {
    try { frame?.close?.(); } catch (_) {}
  }
}

function handleEncodedVideo(msg) {
  if (!state || state.cancelled || state.failed || state.closed) return;
  const { data, chunkType, timestamp, duration, meta, frameIndex, encodeMs } = msg;
  const packet = new EncodedPacket(
    new Uint8Array(data),
    chunkType,
    timestamp,
    duration > 0 ? duration : 1 / state.fps
  );
  state.submittedFrames++;
  state.packetWriteQueue = state.packetWriteQueue.then(async () => {
    if (!state || state.cancelled || state.failed) return;
    await state.videoPacketSource.add(packet, meta);
    state.encodedPackets++;
    state.videoPacketBytes += packet.byteLength || 0;
    self.postMessage({
      type: 'video-ack',
      frameIndex,
      encodedPackets: state.encodedPackets,
      byteLength: packet.byteLength || 0,
      timestamp: packet.timestamp,
      encodeMs: encodeMs || 0,
      encoderQueueSize: 0
    });
  }).catch(failState);
}

function handleAudioChunk(msg) {
  if (!state || !state.audioSource || state.cancelled || state.failed) return;
  const { id, buffer, sampleRate, channels, frames, timestamp } = msg;
  state.audioQueue = state.audioQueue.then(async () => {
    if (!state || state.cancelled || state.failed) return;
    if (!state.audioStartedAt) state.audioStartedAt = performance.now();
    const data = new Float32Array(buffer);
    const sample = new AudioSample({
      format: 'f32-planar',
      sampleRate,
      numberOfChannels: channels,
      numberOfFrames: frames,
      timestamp,
      data
    });
    try {
      await state.audioSource.add(sample);
    } finally {
      sample.close();
    }
    self.postMessage({ type: 'audio-ack', id });
  }).catch(failState);
}

function handleAudioEnd(msg) {
  if (!state || !state.audioSource || state.cancelled || state.failed) return;
  const { id } = msg;
  state.audioQueue = state.audioQueue.then(async () => {
    if (!state || state.cancelled || state.failed) return;
    state.audioSource.close();
    state.audioClosed = true;
    state.audioEncodeMs = state.audioStartedAt ? performance.now() - state.audioStartedAt : 0;
    self.postMessage({ type: 'audio-done', id, audioEncodedPackets: state.getAudioPacketCount(), audioEncodeMs: state.audioEncodeMs });
  }).catch(failState);
}

async function handleFinalize() {
  if (!state) {
    self.postMessage({ type: 'finalize-error', error: 'Worker not initialized' });
    return;
  }
  const s = state;
  try {
    if (s.failed) throw s.failed;
    if (s.cancelled) throw new Error('Cancelled');

    self.postMessage({ type: 'phase', phase: 'draining-video' });
    const drainStart = performance.now();
    if (s.encoder && s.encoder.state === 'configured') await s.encoder.flush();
    await s.packetWriteQueue;
    if (s.failed) throw s.failed;
    if (s.encodedPackets !== s.submittedFrames) {
      throw new Error(`Worker H.264 packet mismatch: ${s.encodedPackets}/${s.submittedFrames}`);
    }
    s.videoPacketSource.close();
    const videoDrainMs = performance.now() - drainStart;

    self.postMessage({ type: 'phase', phase: 'draining-audio' });
    await s.audioQueue;
    if (s.failed) throw s.failed;
    if (s.audioSource && !s.audioClosed) {
      s.audioSource.close();
      s.audioClosed = true;
      s.audioEncodeMs = s.audioStartedAt ? performance.now() - s.audioStartedAt : 0;
    }

    self.postMessage({ type: 'phase', phase: 'finalizing-mp4' });
    const finStart = performance.now();
    await s.output.finalize();
    const finalizeMs = performance.now() - finStart;

    s.closed = true;
    try { if (s.encoder && s.encoder.state !== 'closed') s.encoder.close(); } catch (_) {}
    state = null;

    self.postMessage({
      type: 'finalized',
      videoDrainMs,
      finalizeMs,
      submittedFrames: s.submittedFrames,
      encodedPackets: s.encodedPackets,
      audioEncodedPackets: s.getAudioPacketCount(),
      audioEncodeMs: s.audioEncodeMs,
      peakEncoderQueueSize: s.peakEncoderQueueSize,
      encoderSubmitAvgMs: s.submittedFrames ? +(s.encodeSubmitMs / s.submittedFrames).toFixed(3) : 0,
      opfsStats: snapshotOpfs(s.opfsStats)
    });
  } catch (error) {
    await cleanupState(s);
    self.postMessage({ type: 'finalize-error', error: String(error?.message || error) });
  }
}

async function cleanupState(s) {
  if (!s || s.closed) return;
  s.cancelled = true;
  s.closed = true;
  try { if (s.encoder && s.encoder.state !== 'closed') s.encoder.close(); } catch (_) {}
  try { await s.output?.cancel(); } catch (_) {}
  try { s.syncHandle?.close(); } catch (_) {}
  if (state === s) state = null;
}

self.onmessage = event => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  switch (msg.type) {
    case 'init':
      void handleInit(msg);
      break;
    case 'video':
      handleVideo(msg);
      break;
    case 'encoded-video':
      handleEncodedVideo(msg);
      break;
    case 'audio-chunk':
      handleAudioChunk(msg);
      break;
    case 'audio-end':
      handleAudioEnd(msg);
      break;
    case 'finalize':
      void handleFinalize();
      break;
    case 'cancel':
      void cleanupState(state).finally(() => self.postMessage({ type: 'cancelled' }));
      break;
  }
};

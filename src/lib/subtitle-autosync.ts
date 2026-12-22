import type { SubtitleCue } from './subtitles.ts';

export interface AutoSyncCueWindowItem {
  startSeconds: number;
  endSeconds: number;
  text?: string;
  /** True for ASS signs, posters, titles, OP/ED lyrics that are not spoken dialogue */
  isSign?: boolean;
}

export interface SubtitleAutoSyncResult {
  /** Offset in seconds to apply to `subtitleOffsetSeconds` (positive delays subtitles, negative advances them) */
  offsetSeconds: number;
  /** Normalized confidence 0..1 based on peak-to-sidelobe z-score */
  confidence: number;
  /** Peak z-score over correlation background */
  peakZScore: number;
  /** True when peak correlation strongly exceeds noise floor */
  reliable: boolean;
  /** Number of subtitle dialogue cues analyzed inside the window */
  cuesAnalyzed: number;
  /** Audio window start in seconds */
  windowStartSeconds: number;
  /** Audio window duration in seconds */
  windowDurationSeconds: number;
}

export const AUTO_SYNC_FRAME_MS = 20;
export const AUTO_SYNC_MAX_LAG_SECONDS = 15;
export const AUTO_SYNC_SAMPLE_RATE = 8000;

/**
 * Computes an in-place Radix-2 Cooley-Tukey FFT (or inverse FFT when `inverse = true`).
 * `re` and `im` must have identical power-of-two lengths.
 */
export function fftInPlace(
  re: Float64Array,
  im: Float64Array,
  inverse = false
): void {
  const n = re.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; (j & bit) !== 0; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tmpRe = re[i];
      re[i] = re[j];
      re[j] = tmpRe;
      const tmpIm = im[i];
      im[i] = im[j];
      im[j] = tmpIm;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * 2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j += 1) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i += 1) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/**
 * Computes smooth local sliding-window dynamic bounds:
 * - `localFloor`: 20th percentile over ~6.0s windows (tracks sustained BGM/room tone
 *   without rising during normal 2–3s spoken sentences)
 * - `localCeiling`: 90th percentile over ~10.0s windows (keeps quiet-scene speech
 *   equally strong against loud-BGM scenes)
 */
function estimateLocalDynamicBounds(
  rms: Float64Array,
  frameMs: number
): { localFloor: Float64Array; localCeiling: Float64Array } {
  const n = rms.length;
  const localFloor = new Float64Array(n);
  const localCeiling = new Float64Array(n);

  const floorBlock = Math.max(40, Math.round(6000 / frameMs));
  const ceilBlock = Math.max(60, Math.round(10000 / frameMs));
  const stepFrames = Math.max(15, Math.floor(floorBlock / 4));

  const anchorsX: number[] = [];
  const floorY: number[] = [];
  const ceilY: number[] = [];
  const floorScratch = new Float64Array(floorBlock);
  const ceilScratch = new Float64Array(ceilBlock);

  for (let center = 0; center < n; center += stepFrames) {
    const fStart = Math.max(0, center - Math.floor(floorBlock / 2));
    const fEnd = Math.min(n, fStart + floorBlock);
    const fLen = fEnd - fStart;
    if (fLen <= 0) continue;
    for (let i = 0; i < fLen; i += 1) {
      floorScratch[i] = rms[fStart + i];
    }
    const fSub = floorScratch.subarray(0, fLen);
    fSub.sort();

    const cStart = Math.max(0, center - Math.floor(ceilBlock / 2));
    const cEnd = Math.min(n, cStart + ceilBlock);
    const cLen = cEnd - cStart;
    for (let i = 0; i < cLen; i += 1) {
      ceilScratch[i] = rms[cStart + i];
    }
    const cSub = ceilScratch.subarray(0, cLen);
    cSub.sort();

    anchorsX.push(center);
    floorY.push(fSub[Math.floor(fLen * 0.2)] ?? 0);
    ceilY.push(cSub[Math.floor(cLen * 0.9)] ?? 0);
  }

  if (anchorsX.length === 0) return { localFloor, localCeiling };
  if (anchorsX.length === 1) {
    localFloor.fill(floorY[0]);
    localCeiling.fill(ceilY[0]);
    return { localFloor, localCeiling };
  }

  let seg = 0;
  for (let f = 0; f < n; f += 1) {
    while (seg + 1 < anchorsX.length && anchorsX[seg + 1] < f) {
      seg += 1;
    }
    if (f <= anchorsX[0]) {
      localFloor[f] = floorY[0];
      localCeiling[f] = ceilY[0];
    } else if (seg + 1 >= anchorsX.length) {
      localFloor[f] = floorY[floorY.length - 1];
      localCeiling[f] = ceilY[ceilY.length - 1];
    } else {
      const x0 = anchorsX[seg];
      const x1 = anchorsX[seg + 1];
      const t = x1 > x0 ? (f - x0) / (x1 - x0) : 0;
      localFloor[f] = floorY[seg] * (1 - t) + floorY[seg + 1] * t;
      localCeiling[f] = ceilY[seg] * (1 - t) + ceilY[seg + 1] * t;
    }
  }

  return { localFloor, localCeiling };
}

/**
 * Extracts a normalized soft Voice Activity Detection (VAD) envelope at `frameMs`
 * resolution from mono 16-bit signed little-endian PCM audio (bandpass filtered
 * to the 300Hz–3400Hz human speech band before calling).
 *
 * Uses local sliding-window BGM-floor subtraction + local dynamic range scaling
 * so anime scenes with changing background music still isolate dialogue bursts crisply.
 */
export function extractAudioVoiceActivityFromPcm16(
  pcm16: Int16Array,
  sampleRate = AUTO_SYNC_SAMPLE_RATE,
  frameMs = AUTO_SYNC_FRAME_MS
): Float64Array {
  const samplesPerFrame = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
  const frameCount = Math.floor(pcm16.length / samplesPerFrame);
  if (frameCount <= 0) return new Float64Array(0);

  const rms = new Float64Array(frameCount);
  const sorted = new Float64Array(frameCount);

  for (let f = 0; f < frameCount; f += 1) {
    const start = f * samplesPerFrame;
    const end = start + samplesPerFrame;
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      const norm = pcm16[i] / 32768;
      sumSq += norm * norm;
    }
    const val = Math.sqrt(sumSq / samplesPerFrame);
    rms[f] = val;
    sorted[f] = val;
  }

  sorted.sort();
  const p20 = sorted[Math.floor(frameCount * 0.2)] ?? 0;
  const p75 = sorted[Math.floor(frameCount * 0.75)] ?? 0;
  const p92 = sorted[Math.floor(frameCount * 0.92)] ?? 0;

  const globalNoiseFloor = p20 + (p75 - p20) * 0.22;
  const globalSpeechSpan = Math.max(0.004, p92 - globalNoiseFloor);
  const { localFloor, localCeiling } = estimateLocalDynamicBounds(rms, frameMs);

  const softVad = new Float64Array(frameCount);
  for (let f = 0; f < frameCount; f += 1) {
    // Follow local BGM floor closely (80% local + 20% global) while keeping speech headroom local
    const adaptiveFloor = localFloor[f] * 0.8 + globalNoiseFloor * 0.2;
    const adaptiveCeiling = Math.max(
      localCeiling[f],
      adaptiveFloor + globalSpeechSpan * 0.35
    );
    const localSpan = Math.max(0.004, adaptiveCeiling - adaptiveFloor);
    const above = (rms[f] - adaptiveFloor) / localSpan;
    if (above <= 0) {
      softVad[f] = 0;
    } else if (above >= 1) {
      softVad[f] = 1;
    } else {
      // Smooth sigmoid-like shaping emphasizes clear speech onsets over background BGM
      softVad[f] = above * above * (3 - 2 * above);
    }
  }

  // Short 3-frame smoothing + hangover to match typical spoken phrase envelope
  const smoothed = new Float64Array(frameCount);
  for (let f = 0; f < frameCount; f += 1) {
    const prev = f > 0 ? softVad[f - 1] : softVad[f];
    const curr = softVad[f];
    const next = f + 1 < frameCount ? softVad[f + 1] : softVad[f];
    smoothed[f] = prev * 0.25 + curr * 0.5 + next * 0.25;
  }

  return smoothed;
}

/**
 * Extracts VAD envelope directly from Web Audio Float32 mono samples (`-1..1`),
 * enabling 100% local in-browser subtitle auto-sync for local video files.
 */
export function extractAudioVoiceActivityFromFloat32(
  samples: Float32Array,
  sampleRate: number,
  frameMs = AUTO_SYNC_FRAME_MS
): Float64Array {
  const step = Math.max(1, Math.round(sampleRate / AUTO_SYNC_SAMPLE_RATE));
  const downsampledLen = Math.floor(samples.length / step);
  const pcm16 = new Int16Array(downsampledLen);
  for (let i = 0; i < downsampledLen; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i * step] ?? 0));
    pcm16[i] = Math.round(s * 32767);
  }
  return extractAudioVoiceActivityFromPcm16(
    pcm16,
    Math.round(sampleRate / step),
    frameMs
  );
}

function isLikelyDialogueCue(cue: AutoSyncCueWindowItem): boolean {
  if (cue.isSign) return false;
  if (!Number.isFinite(cue.startSeconds) || !Number.isFinite(cue.endSeconds)) {
    return false;
  }
  const dur = cue.endSeconds - cue.startSeconds;
  if (dur < 0.15 || dur > 20) return false;
  if (cue.text) {
    const trimmed = cue.text.trim();
    if (!trimmed) return false;
    // Skip pure music/symbol signs that don't correspond to spoken voice
    if (/^[♪♫♬♩~\-–—.…!?*\s()[\]{}]+$/u.test(trimmed)) return false;
  }
  return true;
}

/**
 * Rasterizes subtitle cue intervals onto a uniform `frameMs` speech-activity vector
 * aligned with `[windowStartSeconds, windowStartSeconds + frameCount * frameMs / 1000]`.
 */
export function buildSubtitleSpeechActivity(
  cues: readonly AutoSyncCueWindowItem[],
  windowStartSeconds: number,
  frameCount: number,
  frameMs = AUTO_SYNC_FRAME_MS
): { vector: Float64Array; cuesInWindow: number } {
  const vector = new Float64Array(frameCount);
  if (frameCount <= 0 || cues.length === 0) {
    return { vector, cuesInWindow: 0 };
  }

  const frameSec = frameMs / 1000;
  const windowEndSeconds = windowStartSeconds + frameCount * frameSec;
  let cuesInWindow = 0;

  for (const cue of cues) {
    if (!isLikelyDialogueCue(cue)) continue;
    if (cue.endSeconds < windowStartSeconds || cue.startSeconds > windowEndSeconds) {
      continue;
    }
    cuesInWindow += 1;
    const startIdx = Math.max(
      0,
      Math.floor((cue.startSeconds - windowStartSeconds) / frameSec)
    );
    const endIdx = Math.min(
      frameCount - 1,
      Math.ceil((cue.endSeconds - windowStartSeconds) / frameSec)
    );
    for (let i = startIdx; i <= endIdx; i += 1) {
      vector[i] = 1;
    }
  }

  return { vector, cuesInWindow };
}

/**
 * Computes optimal subtitle sync offset via zero-mean FFT Cross-Correlation
 * (the exact signal-processing foundation behind `ffsubsync`), searching
 * `lag ∈ [-maxLagSeconds, +maxLagSeconds]` and applying parabolic sub-frame
 * interpolation + peak-to-sidelobe z-score confidence estimation.
 *
 * Sign convention matches `findActiveSubtitleCues(cues, currentTime, offsetSeconds)`:
 *   adjustedTime = currentTime - offsetSeconds
 *   A subtitle cue at `s` appears on screen at `currentTime = s + offsetSeconds`.
 *   Therefore, if speech in audio occurs at `t = s + delta`, `offsetSeconds = +delta`.
 */
export function computeSubtitleAutoSyncOffset(params: {
  audioVad: Float64Array;
  cues: readonly AutoSyncCueWindowItem[];
  windowStartSeconds: number;
  frameMs?: number;
  maxLagSeconds?: number;
}): SubtitleAutoSyncResult {
  const frameMs = params.frameMs ?? AUTO_SYNC_FRAME_MS;
  const maxLagSeconds = params.maxLagSeconds ?? AUTO_SYNC_MAX_LAG_SECONDS;
  const frameSec = frameMs / 1000;
  const n = params.audioVad.length;
  const windowDurationSeconds = Math.round(n * frameSec * 10) / 10;

  if (n < 50 || params.cues.length === 0) {
    return {
      offsetSeconds: 0,
      confidence: 0,
      peakZScore: 0,
      reliable: false,
      cuesAnalyzed: 0,
      windowStartSeconds: params.windowStartSeconds,
      windowDurationSeconds,
    };
  }

  const { vector: subVec, cuesInWindow } = buildSubtitleSpeechActivity(
    params.cues,
    params.windowStartSeconds,
    n,
    frameMs
  );

  if (cuesInWindow < 2) {
    return {
      offsetSeconds: 0,
      confidence: 0,
      peakZScore: 0,
      reliable: false,
      cuesAnalyzed: cuesInWindow,
      windowStartSeconds: params.windowStartSeconds,
      windowDurationSeconds,
    };
  }

  // Zero-mean normalize both signals so DC energy / music beds do not bias lag=0
  let sumA = 0;
  let sumS = 0;
  for (let i = 0; i < n; i += 1) {
    sumA += params.audioVad[i];
    sumS += subVec[i];
  }
  const meanA = sumA / n;
  const meanS = sumS / n;

  const fftSize = nextPowerOfTwo(n * 2);
  const aRe = new Float64Array(fftSize);
  const aIm = new Float64Array(fftSize);
  const sRe = new Float64Array(fftSize);
  const sIm = new Float64Array(fftSize);

  let energyA = 0;
  let energyS = 0;
  for (let i = 0; i < n; i += 1) {
    const va = params.audioVad[i] - meanA;
    const vs = subVec[i] - meanS;
    aRe[i] = va;
    sRe[i] = vs;
    energyA += va * va;
    energyS += vs * vs;
  }

  if (energyA < 1e-6 || energyS < 1e-6) {
    return {
      offsetSeconds: 0,
      confidence: 0,
      peakZScore: 0,
      reliable: false,
      cuesAnalyzed: cuesInWindow,
      windowStartSeconds: params.windowStartSeconds,
      windowDurationSeconds,
    };
  }

  // Cross-correlation R[lag] = sum_t A[t + lag] * S[t]
  // Via FFT: IFFT( FFT(A) * conj(FFT(S)) )
  fftInPlace(aRe, aIm, false);
  fftInPlace(sRe, sIm, false);

  const cRe = new Float64Array(fftSize);
  const cIm = new Float64Array(fftSize);
  for (let k = 0; k < fftSize; k += 1) {
    cRe[k] = aRe[k] * sRe[k] + aIm[k] * sIm[k];
    cIm[k] = aIm[k] * sRe[k] - aRe[k] * sIm[k];
  }
  fftInPlace(cRe, cIm, true);

  const maxLagFrames = Math.min(
    Math.floor(n * 0.45),
    Math.round(maxLagSeconds / frameSec)
  );
  const normDenom = Math.sqrt(energyA * energyS);

  const totalLags = maxLagFrames * 2 + 1;
  const scores = new Float64Array(totalLags);

  let bestLagIdx = maxLagFrames;
  let bestScore = -Infinity;
  let scoreSum = 0;
  let scoreSqSum = 0;

  for (let lag = -maxLagFrames; lag <= maxLagFrames; lag += 1) {
    const fftIdx = lag >= 0 ? lag : fftSize + lag;
    // Slight overlap compensation so large lags aren't unfairly penalized
    const overlapRatio = Math.max(0.5, (n - Math.abs(lag)) / n);
    const score = cRe[fftIdx] / (normDenom * Math.sqrt(overlapRatio));
    const arrIdx = lag + maxLagFrames;
    scores[arrIdx] = score;
    scoreSum += score;
    scoreSqSum += score * score;
    if (score > bestScore) {
      bestScore = score;
      bestLagIdx = arrIdx;
    }
  }

  // Peak-to-Sidelobe Ratio (PSR): compute background noise mean/std outside the ±2.5s main lobe
  const mainLobeRadius = Math.max(10, Math.round(2.5 / frameSec));
  let sideSum = 0;
  let sideSqSum = 0;
  let sideCount = 0;
  for (let i = 0; i < totalLags; i += 1) {
    if (Math.abs(i - bestLagIdx) <= mainLobeRadius) continue;
    const sc = scores[i];
    sideSum += sc;
    sideSqSum += sc * sc;
    sideCount += 1;
  }
  const bgMean = sideCount > 20 ? sideSum / sideCount : scoreSum / totalLags;
  const bgVar =
    sideCount > 20
      ? Math.max(1e-9, sideSqSum / sideCount - bgMean * bgMean)
      : Math.max(1e-9, scoreSqSum / totalLags - bgMean * bgMean);
  const bgStd = Math.sqrt(bgVar);
  const peakZScore = (bestScore - bgMean) / bgStd;

  // Parabolic sub-frame interpolation for 10ms precision
  let refinedLagFrames = bestLagIdx - maxLagFrames;
  if (bestLagIdx > 0 && bestLagIdx < totalLags - 1) {
    const yL = scores[bestLagIdx - 1];
    const yC = scores[bestLagIdx];
    const yR = scores[bestLagIdx + 1];
    const denom = 2 * (yL - 2 * yC + yR);
    if (Math.abs(denom) > 1e-9) {
      const delta = Math.max(-0.5, Math.min(0.5, (yL - yR) / denom));
      refinedLagFrames += delta;
    }
  }

  // Round to nearest 0.05s (50ms) — imperceptible jitter while feeling crisp in UI
  const rawOffset = refinedLagFrames * frameSec;
  const roundedOffset = Math.round(rawOffset * 20) / 20;
  const clampedOffset = Math.max(
    -maxLagSeconds,
    Math.min(maxLagSeconds, Object.is(roundedOffset, -0) ? 0 : roundedOffset)
  );

  // Confidence mapping:
  // - Standard sparse dialogue: PSR z-score >= 3.5 with positive correlation >= 0.08
  // - Rhythmic back-and-forth anime banter (which naturally has periodic sidelobes): strong correlation >= 0.35 with z-score >= 2.75
  const reliable =
    (peakZScore >= 3.5 && bestScore >= 0.08) ||
    (peakZScore >= 2.75 && bestScore >= 0.35);
  const zConfidence = Math.max(0, Math.min(1, (peakZScore - 2.3) / 6.2));
  const rConfidence = Math.max(0, Math.min(1, bestScore / 0.5));
  const combinedConfidence = Math.max(
    zConfidence * 0.65 + rConfidence * 0.35,
    bestScore >= 0.35 && peakZScore >= 2.75 ? Math.min(0.95, 0.55 + bestScore * 0.45) : 0
  );
  const confidence = Math.round(combinedConfidence * 100) / 100;

  return {
    offsetSeconds: clampedOffset,
    confidence,
    peakZScore: Math.round(peakZScore * 100) / 100,
    reliable,
    cuesAnalyzed: cuesInWindow,
    windowStartSeconds: params.windowStartSeconds,
    windowDurationSeconds,
  };
}

/**
 * Picks an optimal 90-second dialogue-dense window near `currentTime` for fast
 * server/client FFmpeg auto-sync (avoiding silent intros or long OP/ED sequences).
 */
export function selectAutoSyncAnalysisWindow(
  cues: readonly AutoSyncCueWindowItem[],
  currentTimeSeconds: number,
  durationSeconds: number,
  windowDurationSeconds = 90
): { startSeconds: number; durationSeconds: number } {
  const safeCurrent = Math.max(0, Number.isFinite(currentTimeSeconds) ? currentTimeSeconds : 0);
  const safeDur = Number.isFinite(durationSeconds) && durationSeconds > 30 ? durationSeconds : 0;
  const effectiveWin =
    safeDur > 0 ? Math.min(windowDurationSeconds, Math.max(30, safeDur)) : windowDurationSeconds;

  const dialogueCues = cues.filter(isLikelyDialogueCue);
  if (dialogueCues.length === 0) {
    return {
      startSeconds: Math.max(0, Math.floor(safeCurrent - 10)),
      durationSeconds: Math.round(effectiveWin),
    };
  }

  // Evaluate candidate windows near playhead first, then dialogue-dense anchors across the episode
  const candidates: number[] = [
    Math.max(0, Math.floor(safeCurrent - 15)),
    Math.max(0, Math.floor(safeCurrent)),
    Math.max(0, Math.floor(dialogueCues[0].startSeconds - 5)),
  ];
  if (dialogueCues.length >= 10) {
    candidates.push(Math.max(0, Math.floor(dialogueCues[Math.floor(dialogueCues.length * 0.25)].startSeconds - 5)));
    candidates.push(Math.max(0, Math.floor(dialogueCues[Math.floor(dialogueCues.length * 0.5)].startSeconds - 5)));
  }

  let bestStart = candidates[0];
  let bestScore = -1;

  for (const rawStart of candidates) {
    const start = safeDur > 0 ? Math.min(Math.max(0, safeDur - effectiveWin), rawStart) : Math.max(0, rawStart);
    const end = start + effectiveWin;
    let count = 0;
    for (const cue of dialogueCues) {
      if (cue.startSeconds >= start && cue.endSeconds <= end) {
        count += 1;
      }
    }
    // Slight preference for window containing current playhead when cue density is sufficient (>= 8 cues)
    const nearPlayheadBonus =
      safeCurrent >= start - 10 && safeCurrent <= end + 10 && count >= 8 ? 6 : 0;
    const score = count + nearPlayheadBonus;
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }

  return {
    startSeconds: Math.max(0, Math.floor(bestStart)),
    durationSeconds: Math.round(effectiveWin),
  };
}

/**
 * One-tap "Sync to current speech" helper: aligns the closest dialogue cue
 * within `maxSnapSeconds` to `currentTimeSeconds` so users can also snap
 * subtitles instantaneously while hearing a line spoken.
 */
export function computeSnapToDialogueOffset(
  cues: readonly SubtitleCue[],
  currentTimeSeconds: number,
  currentOffsetSeconds = 0,
  maxSnapSeconds = 12
): number | null {
  if (!Number.isFinite(currentTimeSeconds) || cues.length === 0) return null;
  const adjustedNow = currentTimeSeconds - currentOffsetSeconds;

  const dialoguePool = cues.filter((c) => !c.isSign);
  const candidates = dialoguePool.length > 0 ? dialoguePool : cues;

  let nearest: SubtitleCue | null = null;
  let nearestDist = maxSnapSeconds + 0.01;

  for (const cue of candidates) {
    const dist = Math.abs(cue.startSeconds - adjustedNow);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = cue;
    }
  }
  if (!nearest) return null;

  const rawOffset = currentTimeSeconds - nearest.startSeconds;
  const rounded = Math.round(rawOffset * 20) / 20;
  return Math.max(-15, Math.min(15, Object.is(rounded, -0) ? 0 : rounded));
}

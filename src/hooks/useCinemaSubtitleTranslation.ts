import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { buildApiUrl } from '@/src/lib/api';
import { tryTranslateBatchInBrowser } from '@/src/lib/browser-translator';
import type { AppLocale } from '@/src/lib/i18n';
import { loadPlayerPreferences } from '@/src/lib/player-prefs';
import type { SubtitleCue } from '@/src/lib/subtitles';
import {
  applyTranslatedBatchToCurrentCues,
  buildCueEquivalenceClasses,
  buildSourceKeyedTranslationCache,
  buildSubtitleTranslationCacheKey,
  extractStatisticalAnimeGlossary,
  formatSubtitleTargetLabel,
  hydrateCachedTranslationsForCues,
  inferSourceTrackCode,
  loadCachedTranslatedCuesBySource,
  mergeTranslatedCues,
  remapTranslatedCuesAfterMerge,
  resolveTranslationTargetLang,
  saveCachedTranslatedCuesBySource,
  selectNextTranslationBatch,
  shouldAutoTranslateSubtitleTrack,
  type SubtitleTrackLike,
  type SubtitleTranslationEngine,
} from '@/src/lib/subtitle-translator';

const LIVE_TRANSLATE_FETCH_TIMEOUT_MS = 14_000;

export interface UseCinemaSubtitleTranslationOptions {
  open: boolean;
  animeTitle: string;
  episodeResumeKey: string;
  activeSubtitleId: string | null;
  activeSubtitleOption: SubtitleTrackLike | null;
  activeSubtitleCues: SubtitleCue[];
  activeSubtitleCuesRef: MutableRefObject<SubtitleCue[]>;
  currentTime: number;
  loadingSubtitles: boolean;
  locale: AppLocale;
  profileId?: string;
}

export function useCinemaSubtitleTranslation({
  open,
  animeTitle,
  episodeResumeKey,
  activeSubtitleId,
  activeSubtitleOption,
  activeSubtitleCues,
  activeSubtitleCuesRef,
  currentTime,
  loadingSubtitles,
  locale,
  profileId,
}: UseCinemaSubtitleTranslationOptions) {
  const [liveTranslateEnabled, setLiveTranslateEnabled] = useState(false);
  const [liveTranslateManualOverride, setLiveTranslateManualOverride] = useState<boolean | null>(
    null
  );
  const [translatedCuesMap, setTranslatedCuesMap] = useState<Record<number, string>>({});
  const [liveTranslateBusy, setLiveTranslateBusy] = useState(false);
  const [liveTranslateError, setLiveTranslateError] = useState<string | null>(null);
  const [liveTranslateEngine, setLiveTranslateEngine] =
    useState<SubtitleTranslationEngine | null>(null);

  const liveTranslateInFlightRef = useRef(false);
  const liveTranslateCurrentTimeRef = useRef(0);
  const liveTranslatePrevTimeRef = useRef(0);
  const liveTranslateConsecutiveErrorsRef = useRef(0);
  const translatedCuesMapRef = useRef<Record<number, string>>({});
  const episodeSubtitleGlossaryRef = useRef<string[]>([]);
  const liveTranslateWakeFnRef = useRef<(() => void) | null>(null);

  const liveTranslateTargetLang = useMemo(() => {
    const prefs = loadPlayerPreferences(undefined, profileId);
    return resolveTranslationTargetLang(prefs.preferredSubtitleLang, locale);
  }, [locale, profileId, open]);

  const liveTranslateSourceCode = useMemo(
    () => inferSourceTrackCode(activeSubtitleOption),
    [activeSubtitleOption]
  );

  const liveTranslatePairLabel = useMemo(() => {
    const dst = formatSubtitleTargetLabel(liveTranslateTargetLang);
    return `${liveTranslateSourceCode} → ${dst}`;
  }, [liveTranslateSourceCode, liveTranslateTargetLang]);

  const displaySubtitleCues = useMemo(
    () =>
      liveTranslateEnabled
        ? mergeTranslatedCues(activeSubtitleCues, translatedCuesMap)
        : activeSubtitleCues,
    [activeSubtitleCues, liveTranslateEnabled, translatedCuesMap]
  );

  const episodeSubtitleGlossary = useMemo(
    () => extractStatisticalAnimeGlossary(activeSubtitleCues, animeTitle),
    [activeSubtitleCues, animeTitle]
  );

  const subtitleEquivalence = useMemo(
    () => buildCueEquivalenceClasses(activeSubtitleCues),
    [activeSubtitleCues]
  );

  translatedCuesMapRef.current = translatedCuesMap;
  episodeSubtitleGlossaryRef.current = episodeSubtitleGlossary;

  const wakeLiveTranslator = useCallback(() => {
    liveTranslateWakeFnRef.current?.();
  }, []);

  const resetTranslatedCues = useCallback(() => {
    translatedCuesMapRef.current = {};
    setTranslatedCuesMap({});
  }, []);

  const syncTranslatedCuesForMergedList = useCallback(
    (prevCues: readonly SubtitleCue[], mergedCues: readonly SubtitleCue[]) => {
      const cachedBySource =
        episodeResumeKey && activeSubtitleOption
          ? loadCachedTranslatedCuesBySource(
              buildSubtitleTranslationCacheKey(
                episodeResumeKey,
                activeSubtitleOption.id,
                liveTranslateTargetLang
              )
            )
          : undefined;

      const prevMap = translatedCuesMapRef.current;
      const hasPrev = Object.keys(prevMap).length > 0;
      const hasCached = Boolean(cachedBySource && Object.keys(cachedBySource).length > 0);
      if (hasPrev || hasCached) {
        const remapped = hasPrev
          ? remapTranslatedCuesAfterMerge(prevCues, mergedCues, prevMap)
          : {};
        const hydrated = hasCached
          ? hydrateCachedTranslationsForCues(mergedCues, cachedBySource!, remapped, {
              sourceCode: liveTranslateSourceCode,
              targetLang: liveTranslateTargetLang,
            })
          : remapped;
        translatedCuesMapRef.current = hydrated;
        setTranslatedCuesMap(hydrated);
      }
      if (liveTranslateEnabled) {
        liveTranslateWakeFnRef.current?.();
      }
    },
    [
      activeSubtitleOption,
      episodeResumeKey,
      liveTranslateEnabled,
      liveTranslateSourceCode,
      liveTranslateTargetLang,
    ]
  );

  // Wake the persistent translation worker whenever new progressive WebVTT cues stream in
  // WITHOUT aborting any in-flight translation HTTP request.
  useEffect(() => {
    if (liveTranslateEnabled && activeSubtitleCues.length > 0) {
      liveTranslateWakeFnRef.current?.();
    }
  }, [activeSubtitleCues.length, liveTranslateEnabled]);

  // Track playhead position and wake the playhead-prioritized translator on genuine seeks (>8s jump)
  useEffect(() => {
    const prevTime = liveTranslatePrevTimeRef.current;
    liveTranslateCurrentTimeRef.current = currentTime;
    liveTranslatePrevTimeRef.current = currentTime;
    const jumpDelta = Math.abs(currentTime - prevTime);

    if (liveTranslateEnabled && jumpDelta >= 8) {
      liveTranslateWakeFnRef.current?.();
    }
  }, [currentTime, liveTranslateEnabled]);

  // Auto-enable simultaneous translation when the chosen track lacks the user's preferred language
  useEffect(() => {
    if (!open || !activeSubtitleOption) {
      setLiveTranslateEnabled(false);
      translatedCuesMapRef.current = {};
      setTranslatedCuesMap({});
      setLiveTranslateError(null);
      setLiveTranslateEngine(null);
      liveTranslateConsecutiveErrorsRef.current = 0;
      return;
    }
    const prefs = loadPlayerPreferences(undefined, profileId);
    const autoShouldRun = shouldAutoTranslateSubtitleTrack(
      activeSubtitleOption,
      prefs.preferredSubtitleLang,
      locale,
      prefs.autoTranslateSubtitles
    );
    const nextEnabled =
      liveTranslateManualOverride !== null ? liveTranslateManualOverride : autoShouldRun;
    setLiveTranslateEnabled(nextEnabled);
    setLiveTranslateError(null);
    liveTranslateConsecutiveErrorsRef.current = 0;

    if (episodeResumeKey && activeSubtitleCuesRef.current.length > 0) {
      const cacheKey = buildSubtitleTranslationCacheKey(
        episodeResumeKey,
        activeSubtitleOption.id,
        liveTranslateTargetLang
      );
      const cachedBySource = loadCachedTranslatedCuesBySource(cacheKey);
      const hydrated = hydrateCachedTranslationsForCues(
        activeSubtitleCuesRef.current,
        cachedBySource,
        undefined,
        {
          sourceCode: liveTranslateSourceCode,
          targetLang: liveTranslateTargetLang,
        }
      );
      translatedCuesMapRef.current = hydrated;
      setTranslatedCuesMap(hydrated);
    } else {
      translatedCuesMapRef.current = {};
      setTranslatedCuesMap({});
    }
  }, [
    activeSubtitleCuesRef,
    activeSubtitleOption,
    episodeResumeKey,
    liveTranslateManualOverride,
    liveTranslateSourceCode,
    liveTranslateTargetLang,
    locale,
    open,
    profileId,
  ]);

  // Instantly resolve non-translatable ASS symbols/music/punctuation cues at zero cost
  useEffect(() => {
    if (!open || !liveTranslateEnabled || activeSubtitleCues.length === 0) return;
    const nonTranslatableEntries = Object.entries(subtitleEquivalence.nonTranslatable);
    if (nonTranslatableEntries.length === 0) return;

    setTranslatedCuesMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [k, rawText] of nonTranslatableEntries) {
        const idx = Number(k);
        if (next[idx] === undefined) {
          next[idx] = rawText;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [open, liveTranslateEnabled, activeSubtitleCues.length, subtitleEquivalence]);

  // Reset manual override when switching episodes or subtitle tracks
  useEffect(() => {
    setLiveTranslateManualOverride(null);
  }, [episodeResumeKey, activeSubtitleId]);

  // Ref-backed resilient real-time subtitle translation worker:
  // - Never gets aborted when progressive MKV WebVTT chunks stream in every 450ms
  // - Enforces a strict 14s fetch timeout so a slow upstream can NEVER lock the worker
  // - Prioritizes small fast batches inside the 3.5-min playhead horizon (<1s captions)
  // - Sends previousContext, previousContextSource, and nextContext so short echo lines
  //   like "Get along?" translate accurately in scene context ("Se dar bem?")
  useEffect(() => {
    if (!open || !liveTranslateEnabled || !activeSubtitleOption) {
      liveTranslateWakeFnRef.current = null;
      liveTranslateInFlightRef.current = false;
      setLiveTranslateBusy(false);
      return;
    }

    let cancelled = false;
    const sessionController = new AbortController();
    let wakeResolve: (() => void) | null = null;
    let pausedOnError = false;

    const triggerWake = () => {
      pausedOnError = false;
      if (wakeResolve) {
        const fn = wakeResolve;
        wakeResolve = null;
        fn();
      }
    };
    liveTranslateWakeFnRef.current = triggerWake;

    const waitUntilWoken = (ms: number): Promise<void> =>
      new Promise((resolve) => {
        if (cancelled) {
          resolve();
          return;
        }
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          if (wakeResolve === finish) wakeResolve = null;
          resolve();
        };
        wakeResolve = finish;
        const timer = window.setTimeout(finish, ms);
      });

    void (async () => {
      const sourceCode = inferSourceTrackCode(activeSubtitleOption);

      while (!cancelled) {
        if (pausedOnError) {
          await waitUntilWoken(60_000);
          continue;
        }

        const cues = activeSubtitleCuesRef.current;
        if (cues.length === 0) {
          await waitUntilWoken(600);
          continue;
        }

        const currentMap = translatedCuesMapRef.current;
        const playheadNow = liveTranslateCurrentTimeRef.current;
        // Turbo bootstrap: when immediate on-screen lines ([playhead - 2, playhead + 25])
        // are still in original language, run a tiny 0ms-delay 6-cue micro-batch first so
        // PT-BR appears in <1s while original English captions remain visible uninterrupted.
        const needsImmediateBootstrap = cues.some(
          (c, idx) =>
            c.endSeconds >= Math.max(0, playheadNow - 2) &&
            c.startSeconds <= playheadNow + 25 &&
            currentMap[idx] === undefined
        );
        const initialBatchSize = needsImmediateBootstrap ? 6 : 20;

        let plan = selectNextTranslationBatch(
          cues,
          currentMap,
          playheadNow,
          initialBatchSize,
          4,
          { deduplicate: true, horizonSeconds: 210 }
        );
        if (!plan) {
          await waitUntilWoken(3500);
          continue;
        }
        if (!plan.inPlayheadHorizon) {
          plan =
            selectNextTranslationBatch(cues, currentMap, playheadNow, 28, 4, {
              deduplicate: true,
              horizonSeconds: 210,
            }) ?? plan;
        }

        const pacingDelayMs = needsImmediateBootstrap
          ? 0
          : plan.inPlayheadHorizon
            ? 150
            : 1400;
        if (pacingDelayMs > 0) {
          await waitUntilWoken(pacingDelayMs);
        }
        if (cancelled || pausedOnError) continue;

        const freshPlan = selectNextTranslationBatch(
          activeSubtitleCuesRef.current,
          translatedCuesMapRef.current,
          liveTranslateCurrentTimeRef.current,
          needsImmediateBootstrap ? 6 : plan.inPlayheadHorizon ? 20 : 28,
          4,
          { deduplicate: true, horizonSeconds: 210 }
        );
        if (!freshPlan) continue;

        liveTranslateInFlightRef.current = true;
        setLiveTranslateBusy(true);

        const prefs = loadPlayerPreferences(undefined, profileId);
        const requestedMode = prefs.subtitleTranslationMode === 'smart' ? 'smart' : 'fast';
        const requestController = new AbortController();
        const onSessionAbort = () => requestController.abort();
        sessionController.signal.addEventListener('abort', onSessionAbort, { once: true });
        const timeoutId = window.setTimeout(
          () => requestController.abort(),
          LIVE_TRANSLATE_FETCH_TIMEOUT_MS
        );

        let retryBackoffMs = 0;

        try {
          let incoming: Array<{ index: number; text: string }> = [];
          let resolvedEngine: SubtitleTranslationEngine = 'neural-free';

          // Tier 1: Try Chrome Built-in On-Device NMT only in explicit 'fast' mode
          if (requestedMode !== 'smart') {
            const localResult = await tryTranslateBatchInBrowser({
              items: freshPlan.items,
              sourceCode,
              targetLang: liveTranslateTargetLang,
              glossary: episodeSubtitleGlossaryRef.current,
              signal: requestController.signal,
            });
            if (localResult && localResult.length > 0) {
              incoming = localResult;
              resolvedEngine = 'browser-local';
            }
          }

          // Tier 2 / 3: Context-aware Server Neural MT + Gemini Helium smart mode
          if (incoming.length === 0 && !requestController.signal.aborted && !cancelled) {
            const res = await fetch(buildApiUrl('/api/subtitles/translate'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                targetLang: liveTranslateTargetLang,
                sourceLang: sourceCode,
                animeTitle,
                mode: requestedMode,
                glossary: episodeSubtitleGlossaryRef.current,
                previousContext: freshPlan.previousContext,
                previousContextSource: freshPlan.previousContextSource,
                nextContext: freshPlan.nextContext,
                cues: freshPlan.items,
              }),
              signal: requestController.signal,
            });

            const data = (await res.json().catch(() => ({}))) as {
              error?: string;
              retryAfterSeconds?: number;
              engine?: SubtitleTranslationEngine;
              translations?: Array<{ index: number; text: string }>;
            };

            if (res.status === 429) {
              const headerRetry = Number.parseInt(res.headers.get('Retry-After') ?? '', 10);
              const waitSec =
                Number.isFinite(headerRetry) && headerRetry > 0
                  ? headerRetry
                  : typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
                    ? data.retryAfterSeconds
                    : 6;
              retryBackoffMs = Math.min(18_000, Math.max(2500, waitSec * 1000));
            } else if (!res.ok) {
              throw new Error(
                data.error ||
                  (locale === 'en'
                    ? 'Live translation temporarily busy.'
                    : 'Tradução simultânea temporariamente ocupada.')
              );
            } else {
              incoming = data.translations ?? [];
              resolvedEngine = data.engine ?? 'neural-free';
              if (incoming.length === 0) {
                throw new Error(
                  locale === 'en'
                    ? 'Translation provider returned an empty batch.'
                    : 'Serviço de tradução retornou lote vazio.'
                );
              }
            }
          }

          if (!cancelled && incoming.length > 0) {
            liveTranslateConsecutiveErrorsRef.current = 0;
            setLiveTranslateEngine(resolvedEngine);
            setLiveTranslateError(null);

            setTranslatedCuesMap((prev) => {
              const latestCues = activeSubtitleCuesRef.current;
              const next = applyTranslatedBatchToCurrentCues(
                latestCues,
                prev,
                freshPlan.items,
                incoming,
                { targetLang: liveTranslateTargetLang }
              );
              translatedCuesMapRef.current = next;
              if (episodeResumeKey && latestCues.length > 0) {
                const cacheKey = buildSubtitleTranslationCacheKey(
                  episodeResumeKey,
                  activeSubtitleOption.id,
                  liveTranslateTargetLang
                );
                const existingBySource = loadCachedTranslatedCuesBySource(cacheKey);
                const mergedBySource = buildSourceKeyedTranslationCache(
                  latestCues,
                  next,
                  existingBySource,
                  {
                    sourceCode,
                    targetLang: liveTranslateTargetLang,
                  }
                );
                saveCachedTranslatedCuesBySource(
                  cacheKey,
                  liveTranslateTargetLang,
                  mergedBySource
                );
              }
              return next;
            });
          }
        } catch (err) {
          if (!cancelled) {
            liveTranslateConsecutiveErrorsRef.current += 1;
            const isTimeout =
              err instanceof Error && err.name === 'AbortError' && !sessionController.signal.aborted;
            if (liveTranslateConsecutiveErrorsRef.current <= 3) {
              retryBackoffMs =
                liveTranslateConsecutiveErrorsRef.current === 1
                  ? 2200
                  : liveTranslateConsecutiveErrorsRef.current === 2
                    ? 4500
                    : 8000;
            } else {
              pausedOnError = true;
              const fallbackMsg = isTimeout
                ? locale === 'en'
                  ? 'Translation timed out. Tap Retry to resume.'
                  : 'Tempo esgotado na tradução. Clique em Tentar.'
                : err instanceof Error && err.message
                  ? err.message
                  : locale === 'en'
                    ? 'Connection error during subtitle translation.'
                    : 'Erro temporário durante a tradução simultânea.';
              setLiveTranslateError(fallbackMsg);
            }
          }
        } finally {
          window.clearTimeout(timeoutId);
          sessionController.signal.removeEventListener('abort', onSessionAbort);
          liveTranslateInFlightRef.current = false;
          if (!cancelled) {
            setLiveTranslateBusy(false);
          }
        }

        if (!cancelled && retryBackoffMs > 0 && !pausedOnError) {
          await waitUntilWoken(retryBackoffMs);
        }
      }
    })();

    return () => {
      cancelled = true;
      sessionController.abort();
      liveTranslateWakeFnRef.current = null;
      liveTranslateInFlightRef.current = false;
      if (wakeResolve) {
        const fn = wakeResolve;
        wakeResolve = null;
        fn();
      }
    };
  }, [
    activeSubtitleCuesRef,
    activeSubtitleOption,
    animeTitle,
    episodeResumeKey,
    liveTranslateEnabled,
    liveTranslateTargetLang,
    locale,
    open,
    profileId,
  ]);

  const toggleLiveTranslate = useCallback((): boolean | null => {
    if (!activeSubtitleOption) return null;
    setLiveTranslateError(null);
    liveTranslateConsecutiveErrorsRef.current = 0;
    const next = !liveTranslateEnabled;
    setLiveTranslateManualOverride(next);
    setLiveTranslateEnabled(next);
    return next;
  }, [activeSubtitleOption, liveTranslateEnabled]);

  const handleRetryLiveTranslate = useCallback(() => {
    setLiveTranslateError(null);
    liveTranslateConsecutiveErrorsRef.current = 0;
    liveTranslateWakeFnRef.current?.();
  }, []);

  const liveTranslateStatusText = useMemo(() => {
    if (!liveTranslateEnabled) return null;
    if (activeSubtitleCues.length > 0) {
      const engineTag =
        liveTranslateEngine === 'browser-local'
          ? ' · Local'
          : liveTranslateEngine === 'gemini-ai'
            ? ' · IA'
            : liveTranslateEngine === 'neural-free' || liveTranslateEngine === 'mymemory-free'
              ? ' · Neural'
              : '';
      return `${liveTranslatePairLabel}${engineTag} · ${Object.keys(translatedCuesMap).length}/${activeSubtitleCues.length}${liveTranslateBusy ? '…' : ''}`;
    }
    if (loadingSubtitles) {
      return `${liveTranslatePairLabel} · ${
        locale === 'en'
          ? 'loading captions…'
          : locale === 'ja'
            ? '字幕読込中…'
            : 'carregando legendas…'
      }`;
    }
    return null;
  }, [
    activeSubtitleCues.length,
    liveTranslateBusy,
    liveTranslateEnabled,
    liveTranslateEngine,
    liveTranslatePairLabel,
    loadingSubtitles,
    locale,
    translatedCuesMap,
  ]);

  return {
    liveTranslateEnabled,
    liveTranslateBusy,
    liveTranslateError,
    liveTranslateEngine,
    liveTranslatePairLabel,
    liveTranslateStatusText,
    displaySubtitleCues,
    liveTranslateCurrentTimeRef,
    toggleLiveTranslate,
    handleRetryLiveTranslate,
    wakeLiveTranslator,
    resetTranslatedCues,
    syncTranslatedCuesForMergedList,
  };
}

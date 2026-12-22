import {
  clusterContinuationCues,
  maskGlossaryTerms,
  polishAnimeSubtitleTranslation,
  splitTranslatedClusterProportionally,
  unmaskGlossaryTerms,
  type SubtitleTargetLanguage,
  type SubtitleTranslationBatchItem,
} from './subtitle-translator.ts';

interface ChromeTranslatorInstance {
  translate(input: string): Promise<string>;
  destroy?: () => void;
}

interface ChromeTranslatorApi {
  availability(options: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create(options: {
    sourceLanguage: string;
    targetLanguage: string;
    signal?: AbortSignal;
  }): Promise<ChromeTranslatorInstance>;
}

const translatorInstanceCache = new Map<string, ChromeTranslatorInstance>();

function mapSourceCodeToBcp47(sourceCode: string): string | null {
  const upper = sourceCode.trim().toUpperCase();
  if (upper === 'EN') return 'en';
  if (upper === 'JA') return 'ja';
  if (upper === 'ES') return 'es';
  if (upper === 'FR') return 'fr';
  if (upper === 'PT-BR' || upper === 'PT') return 'pt';
  return null;
}

function mapTargetLangToBcp47(targetLang: SubtitleTargetLanguage): string {
  if (targetLang === 'pt-BR') return 'pt';
  if (targetLang === 'ja') return 'ja';
  return 'en';
}

function getBrowserTranslatorApi(): ChromeTranslatorApi | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { Translator?: ChromeTranslatorApi }).Translator;
  if (
    candidate &&
    typeof candidate.availability === 'function' &&
    typeof candidate.create === 'function'
  ) {
    return candidate;
  }
  return null;
}

const BROWSER_TRANSLATOR_STEP_TIMEOUT_MS = 2800;

function raceWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T | null> {
  if (signal?.aborted) return Promise.resolve(null);
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const onAbort = () => finish(null);
    const timer = setTimeout(() => finish(null), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => finish(val),
      () => finish(null)
    );
  });
}

/**
 * Tier 1 Zero-Cost On-Device Browser Translation (Chrome 138+ Translator API).
 * Runs 100% locally with zero network requests when the language pack is already
 * available on-device, wrapped with our glossary masking and discourse clustering.
 * Returns null immediately when unsupported, not downloaded, or slow so Tier 2
 * server NMT takes over seamlessly without ever stalling playback.
 */
export async function tryTranslateBatchInBrowser(params: {
  items: readonly SubtitleTranslationBatchItem[];
  sourceCode: string;
  targetLang: SubtitleTargetLanguage;
  glossary: readonly string[];
  signal?: AbortSignal;
}): Promise<Array<{ index: number; text: string }> | null> {
  const api = getBrowserTranslatorApi();
  if (!api) return null;

  const sourceLanguage = mapSourceCodeToBcp47(params.sourceCode);
  const targetLanguage = mapTargetLangToBcp47(params.targetLang);
  if (!sourceLanguage || sourceLanguage === targetLanguage) return null;

  const pairKey = `${sourceLanguage}->${targetLanguage}`;
  let translator = translatorInstanceCache.get(pairKey);

  try {
    if (!translator) {
      const status = await raceWithTimeout(
        api.availability({ sourceLanguage, targetLanguage }),
        BROWSER_TRANSLATOR_STEP_TIMEOUT_MS,
        params.signal
      );
      // Only auto-use when already available on-device (avoid blocking playback on model download)
      if (status !== 'available') return null;
      const created = await raceWithTimeout(
        api.create({
          sourceLanguage,
          targetLanguage,
          signal: params.signal,
        }),
        BROWSER_TRANSLATOR_STEP_TIMEOUT_MS,
        params.signal
      );
      if (!created) return null;
      translator = created;
      translatorInstanceCache.set(pairKey, translator);
    }

    const clusters = clusterContinuationCues(params.items);
    const out: Array<{ index: number; text: string }> = [];

    for (const cluster of clusters) {
      if (params.signal?.aborted) return null;
      const { masked, tokens } = maskGlossaryTerms(cluster.mergedText, params.glossary);
      const rawTranslated = await raceWithTimeout(
        translator.translate(masked),
        BROWSER_TRANSLATOR_STEP_TIMEOUT_MS,
        params.signal
      );
      if (rawTranslated === null) {
        translatorInstanceCache.delete(pairKey);
        return out.length > 0 ? out : null;
      }
      const restored = polishAnimeSubtitleTranslation(
        unmaskGlossaryTerms(rawTranslated, tokens),
        params.targetLang
      );

      if (cluster.items.length === 1) {
        out.push({
          index: cluster.items[0].index,
          text: restored || cluster.items[0].text,
        });
      } else {
        const pieces = splitTranslatedClusterProportionally(restored, cluster.weights);
        for (let k = 0; k < cluster.items.length; k += 1) {
          const piece = polishAnimeSubtitleTranslation(pieces[k] || '', params.targetLang);
          out.push({
            index: cluster.items[k].index,
            text: piece || cluster.items[k].text,
          });
        }
      }
    }

    return out;
  } catch {
    translatorInstanceCache.delete(pairKey);
    return null;
  }
}

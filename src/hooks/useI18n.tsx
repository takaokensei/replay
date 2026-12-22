import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_LOCALE,
  formatLocalizedDate,
  getLoadedLocaleDictionary,
  getLocaleDescriptor,
  interpolate,
  isLocaleDictionaryLoaded,
  loadLocaleDictionary,
  resolveLocale,
  SUPPORTED_LOCALES,
  translateGenre as translateGenreForLocale,
  type AppLocale,
  type LocaleDescriptor,
  type TranslationDictionary,
} from '@/src/lib/i18n';

const LOCALE_STORAGE_KEY = 'replay_app_locale_v1';

interface I18nContextValue {
  locale: AppLocale;
  descriptor: LocaleDescriptor;
  localeDescriptor: LocaleDescriptor;
  supportedLocales: readonly LocaleDescriptor[];
  t: TranslationDictionary;
  setLocale: (next: AppLocale) => void;
  format: (template: string, params: Record<string, string | number>) => string;
  translateGenre: (genre: string) => string;
  formatDate: (iso: string | undefined, style?: 'short' | 'long') => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function resolveInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved) return resolveLocale(saved);
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_LOCALE;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(resolveInitialLocale);
  const [dictionary, setDictionary] = useState<TranslationDictionary>(() =>
    getLoadedLocaleDictionary(resolveInitialLocale())
  );

  const setLocale = useCallback((next: AppLocale) => {
    const resolved = resolveLocale(next);
    setLocaleState(resolved);
    if (isLocaleDictionaryLoaded(resolved)) {
      setDictionary(getLoadedLocaleDictionary(resolved));
    }
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, resolved);
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    const bcp47 = getLocaleDescriptor(locale).bcp47;
    document.documentElement.lang = bcp47;
  }, [locale]);

  useEffect(() => {
    if (isLocaleDictionaryLoaded(locale)) {
      setDictionary(getLoadedLocaleDictionary(locale));
      return;
    }
    let cancelled = false;
    void loadLocaleDictionary(locale).then((loaded) => {
      if (!cancelled) {
        setDictionary(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const descriptor = getLocaleDescriptor(locale);
    return {
      locale,
      descriptor,
      localeDescriptor: descriptor,
      supportedLocales: SUPPORTED_LOCALES,
      t: dictionary,
      setLocale,
      format: interpolate,
      translateGenre: (genre: string) => translateGenreForLocale(genre, locale),
      formatDate: (iso: string | undefined, style?: 'short' | 'long') =>
        formatLocalizedDate(iso, locale, style),
    };
  }, [dictionary, locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    const descriptor = getLocaleDescriptor(DEFAULT_LOCALE);
    return {
      locale: DEFAULT_LOCALE,
      descriptor,
      localeDescriptor: descriptor,
      supportedLocales: SUPPORTED_LOCALES,
      t: getLoadedLocaleDictionary(DEFAULT_LOCALE),
      setLocale: () => {},
      format: interpolate,
      translateGenre: (genre: string) =>
        translateGenreForLocale(genre, DEFAULT_LOCALE),
      formatDate: (iso: string | undefined, style?: 'short' | 'long') =>
        formatLocalizedDate(iso, DEFAULT_LOCALE, style),
    };
  }
  return ctx;
}

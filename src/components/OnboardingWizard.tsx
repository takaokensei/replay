import { findVisibleElementBySelector, resolveRestoreFocusTarget, trapFocusKeydown } from '@/src/lib/focus-trap';
import { shouldRestoreFocusOnDialogUnmount } from '@/src/lib/a11y-focus';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  Compass,
  Gamepad2,
  Globe,
  Languages,
  Layers,
  Lock,
  Moon,
  Sparkles,
  Subtitles,
  Sun,
  Tv,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { ReplayLogo } from '@/src/components/ReplayLogo';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode } from '@/src/hooks/useTheme';
import type { AppLocale } from '@/src/lib/i18n';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import {
  TASTE_VIBE_IDS,
  mapLocaleToDefaultSubtitleLang,
  type OnboardingDraft,
  type PacingPreference,
  type PreferredAudioLanguage,
  type PreferredMediaHome,
  type PreferredSubtitleLanguage,
  type SubtitleTranslationMode,
  type TasteVibeId,
} from '@/src/lib/onboarding';
import {
  SUBTITLE_COLOR_HEX_MAP,
  SUBTITLE_COLOR_OPTIONS,
  SUBTITLE_FONT_CSS_MAP,
  SUBTITLE_FONT_OPTIONS,
  SUBTITLE_SIZE_OPTIONS,
  SUBTITLE_STYLE_OPTIONS,
  type PlayerPreferences,
  type SubtitleFontFamily,
  type SubtitleFontSize,
  type SubtitleTextColor,
  type SubtitleVisualStyle,
} from '@/src/lib/player-prefs';
import type { ProfileSurfaceTheme, UserProfile } from '@/src/lib/profiles';
import { cn } from '@/src/lib/utils';

interface OnboardingWizardProps {
  open: boolean;
  activeProfile: UserProfile;
  initialPlayerPrefs: PlayerPreferences;
  initialMediaHome: PreferredMediaHome;
  initialTasteProfile: OnboardingDraft['tasteProfile'];
  initialCommunityEnabled?: boolean;
  theme: ThemeMode;
  onSelectTheme: (next: ThemeMode) => void;
  reduceTransparency: boolean;
  onToggleReduceTransparency: () => void;
  onUpdateProfile: (profileId: string, patch: Partial<UserProfile>) => void;
  onComplete: (draft: OnboardingDraft, options?: { openImport?: boolean }) => void;
  onSkip: () => void;
}

const TOTAL_STEPS = 5;

const HELLO_GREETINGS = [
  { text: 'Olá', lang: 'pt-BR' },
  { text: 'Hello', lang: 'en' },
  { text: 'こんにちは', lang: 'ja' },
] as const;

const CINEMA_DEMO_LINES = [
  {
    en: '“I don’t know everything. I just know what I know.”',
    pt: '“Eu não sei tudo. Eu só sei o que eu sei.”',
    ja: '「何でもは知らないわよ。知ってることだけ。」',
    timecode: '12:48',
    progress: 54,
  },
  {
    en: '“Even the quietest nights hide the brightest stars.”',
    pt: '“Mesmo as noites mais silenciosas guardam as estrelas mais vivas.”',
    ja: '「どんなに静かな夜にも、一番明るい星が隠れている。」',
    timecode: '12:53',
    progress: 58,
  },
  {
    en: '“Let’s make sure we don’t miss what comes next.”',
    pt: '“Vamos garantir que não perderemos o que vem a seguir.”',
    ja: '「この先に待つものを、絶対に見逃さないようにしよう。」',
    timecode: '12:58',
    progress: 63,
  },
] as const;

const SURFACE_THEMES: Array<{
  id: ProfileSurfaceTheme;
  label: string;
  light: [string, string, string];
  dark: [string, string, string];
}> = [
  {
    id: 'tahoe',
    label: 'macOS Tahoe',
    light: ['#ffffff', '#e5e5ea', '#007aff'],
    dark: ['#1c1c1e', '#2c2c2e', '#0a84ff'],
  },
  {
    id: 'midnight',
    label: 'Midnight Graphite',
    light: ['#e8ebf0', '#cfd5df', '#007aff'],
    dark: ['#121316', '#22242a', '#0a84ff'],
  },
  {
    id: 'nord',
    label: 'Nordic Slate',
    light: ['#e6edf4', '#cad6e4', '#007aff'],
    dark: ['#1b222c', '#2b3544', '#0a84ff'],
  },
  {
    id: 'stone',
    label: 'Warm Stone',
    light: ['#f3efe8', '#dfd7ca', '#007aff'],
    dark: ['#1f1d1a', '#302d28', '#0a84ff'],
  },
];

interface WizardCopy {
  skip: string;
  close: string;
  back: string;
  next: string;
  finish: string;
  finishAndImport: string;
  stepOf: (step: number, total: number) => string;
  stepNames: [string, string, string, string, string];
  welcomeTitle: string;
  welcomeSubtitle: string;
  languageLabel: string;
  focusLabel: string;
  focusAnime: string;
  focusAnimeDesc: string;
  focusGame: string;
  focusGameDesc: string;
  focusBoth: string;
  focusBothDesc: string;
  privacyModeLabel: string;
  privacyLocalTitle: string;
  privacyLocalTag: string;
  privacyLocalDesc: string;
  privacyCommunityTitle: string;
  privacyCommunityTag: string;
  privacyCommunityDesc: string;
  summaryMode: string;
  subtitlesTitle: string;
  subtitlesSubtitle: string;
  cinemaStageLabel: string;
  autoTranslateDemoSource: (src: 'EN' | 'JA') => string;
  autoTranslateDemoActive: string;
  subtitlesOffPreview: string;
  audioLabel: string;
  audioJpn: string;
  audioPor: string;
  audioEng: string;
  audioAuto: string;
  subLangLabel: string;
  subLangPor: string;
  subLangEng: string;
  subLangJpn: string;
  subLangOff: string;
  subStyleLabel: string;
  subStyleShadow: string;
  subStyleOutline: string;
  subStyleGlass: string;
  subStyleContrast: string;
  subSizeLabel: string;
  subColorLabel: string;
  subFontLabel: string;
  autoTranslateTitle: string;
  autoTranslateDesc: string;
  translationModeSmart: string;
  translationModeFast: string;
  appearanceTitle: string;
  appearanceSubtitle: string;
  lightMode: string;
  darkMode: string;
  paletteLabel: string;
  reduceTransparencyTitle: string;
  reduceTransparencyDesc: string;
  tvModeTitle: string;
  tvModeDesc: string;
  tasteTitle: string;
  tasteSubtitle: string;
  tasteHint: string;
  pacingLabel: string;
  pacingAny: string;
  pacingShort: string;
  pacingLong: string;
  spoilersTitle: string;
  spoilersDesc: string;
  vibes: Record<TasteVibeId, string>;
  readyTitle: string;
  readySubtitle: string;
  summaryLanguage: string;
  summarySubtitles: string;
  summaryAutoTranslate: string;
  summaryAppearance: string;
  summaryTaste: string;
  summaryOn: string;
  summaryOff: string;
  summaryNoVibes: string;
}

function getWizardCopy(locale: AppLocale): WizardCopy {
  if (locale === 'pt-BR') {
    return {
      skip: 'Pular',
      close: 'Fechar guia',
      back: 'Voltar',
      next: 'Continuar',
      finish: 'Começar no REPLAY',
      finishAndImport: 'Importar do MAL ou AniList',
      stepOf: (s, tot) => `Etapa ${s} de ${tot}`,
      stepNames: ['Idioma', 'Legendas', 'Aparência', 'Seu gosto', 'Pronto'],
      welcomeTitle: 'Bem-vindo ao REPLAY',
      welcomeSubtitle:
        'Vamos ajustar idioma, legendas e aparência em menos de um minuto. Você pode alterar tudo depois em Preferências.',
      languageLabel: 'Idioma da interface',
      focusLabel: 'O que você mais acompanha?',
      focusAnime: 'Animes',
      focusAnimeDesc: 'Episódios, temporadas e Drive',
      focusGame: 'Jogos',
      focusGameDesc: 'Coleção, horas e conquistas',
      focusBoth: 'Ambos',
      focusBothDesc: 'Biblioteca unificada',
      privacyModeLabel: 'Privacidade e modo de uso',
      privacyLocalTitle: 'Local-First Privado',
      privacyLocalTag: 'Padrão',
      privacyLocalDesc:
        'Sem perfis públicos, comentários ou interação social. Tudo permanece privado no seu espaço.',
      privacyCommunityTitle: 'Comunidade REPLAY',
      privacyCommunityTag: 'Opcional',
      privacyCommunityDesc:
        'Perfis públicos estilo MAL, reviews nos animes e envio de presentes de biblioteca do Drive.',
      summaryMode: 'Modo de uso',
      subtitlesTitle: 'Áudio, legendas e tradução',
      subtitlesSubtitle:
        'Personalize como as legendas aparecem no Player Cinema e defina seu idioma preferido para tradução simultânea quando faltar legenda no arquivo.',
      cinemaStageLabel: 'Prévia do Player Cinema',
      autoTranslateDemoSource: (src) =>
        src === 'JA' ? 'Faixa original: Japonês' : 'Faixa original: Inglês',
      autoTranslateDemoActive: 'Tradução simultânea ativa',
      subtitlesOffPreview: 'Legendas desativadas',
      audioLabel: 'Áudio preferido',
      audioJpn: 'Original (Japonês)',
      audioPor: 'Português',
      audioEng: 'Inglês',
      audioAuto: 'Automático',
      subLangLabel: 'Idioma das legendas',
      subLangPor: 'Português (BR)',
      subLangEng: 'English',
      subLangJpn: '日本語',
      subLangOff: 'Sem legendas',
      subStyleLabel: 'Estilo visual',
      subStyleShadow: 'Sombra limpa',
      subStyleOutline: 'Contorno',
      subStyleGlass: 'Liquid Glass',
      subStyleContrast: 'Alto contraste',
      subSizeLabel: 'Tamanho',
      subColorLabel: 'Cor',
      subFontLabel: 'Tipografia',
      autoTranslateTitle: 'Traduzir automaticamente quando faltar meu idioma',
      autoTranslateDesc:
        'Se um episódio só tiver legenda em inglês ou japonês, o REPLAY prioriza tradução simultânea para o seu idioma escolhido.',
      translationModeSmart: 'Contextual (IA)',
      translationModeFast: 'Rápida (Local)',
      appearanceTitle: 'Aparência e conforto visual',
      appearanceSubtitle:
        'Escolha o tema que combina com o seu ambiente. As mudanças aparecem instantaneamente.',
      lightMode: 'Claro',
      darkMode: 'Escuro',
      paletteLabel: 'Superfície do perfil',
      reduceTransparencyTitle: 'Reduzir transparência (Liquid Glass)',
      reduceTransparencyDesc:
        'Troca o vidro translúcido por superfícies sólidas de maior contraste.',
      tvModeTitle: 'Modo TV · D-Pad e Controle (Android TV)',
      tvModeDesc:
        'Ativa navegação espacial por setas e posters ampliados para leitura à distância.',
      tasteTitle: 'Seu perfil de gosto',
      tasteSubtitle:
        'Esses sinais organizam sua descoberta hoje e calibram a Curadoria IA para recomendar títulos que combinam com você.',
      tasteHint: 'Escolha até 6 estilos favoritos (opcional)',
      pacingLabel: 'Duração preferida',
      pacingAny: 'Qualquer duração',
      pacingShort: 'Curtos (12–24 eps)',
      pacingLong: 'Longas jornadas',
      spoilersTitle: 'Evitar spoilers em sinopses e recomendações',
      spoilersDesc:
        'Oculta reviravoltas e detalhes avançados de temporadas futuras.',
      vibes: {
        psychological: 'Psicológico & Seinen',
        fantasy: 'Fantasia & Aventura',
        scifi: 'Ficção Científica',
        sliceOfLife: 'Slice of Life',
        thriller: 'Suspense & Mistério',
        action: 'Ação & Shonen',
        romance: 'Romance & Drama',
        narrativeRpg: 'RPGs Narrativos',
        indie: 'Indie & Artístico',
        roguelike: 'Roguelike & Tática',
      },
      readyTitle: 'Tudo pronto para começar',
      readySubtitle:
        'Suas preferências foram configuradas e sincronizadas com este perfil. Aproveite sua biblioteca.',
      summaryLanguage: 'Idioma e início',
      summarySubtitles: 'Áudio e legendas',
      summaryAutoTranslate: 'Tradução simultânea',
      summaryAppearance: 'Aparência',
      summaryTaste: 'Perfil de gosto',
      summaryOn: 'Ativada',
      summaryOff: 'Desativada',
      summaryNoVibes: 'Aberto a qualquer gênero',
    };
  }

  if (locale === 'ja') {
    return {
      skip: 'スキップ',
      close: '閉じる',
      back: '戻る',
      next: '続ける',
      finish: 'REPLAY を始める',
      finishAndImport: 'MAL / AniList から取り込む',
      stepOf: (s, tot) => `ステップ ${s} / ${tot}`,
      stepNames: ['言語', '字幕', '外観', '好み', '完了'],
      welcomeTitle: 'REPLAY へようこそ',
      welcomeSubtitle:
        '言語、字幕スタイル、外観を1分ほどで整えます。設定はいつでも環境設定から変更できます。',
      languageLabel: '表示言語',
      focusLabel: '主に管理するライブラリ',
      focusAnime: 'アニメ',
      focusAnimeDesc: '話数・シーズン・Drive 再生',
      focusGame: 'ゲーム',
      focusGameDesc: 'プレイ時間と実績管理',
      focusBoth: 'どちらも',
      focusBothDesc: '統合ライブラリ',
      privacyModeLabel: 'プライバシーと利用モード',
      privacyLocalTitle: 'ローカルファースト（非公開）',
      privacyLocalTag: '標準',
      privacyLocalDesc:
        '公開プロフィールやソーシャル機能なし。すべてを自分のライブラリだけに保ちます。',
      privacyCommunityTitle: 'REPLAY コミュニティ',
      privacyCommunityTag: '任意',
      privacyCommunityDesc:
        '公開プロフィール、アニメのレビュー、Drive 作品ギフトの送受信を利用します。',
      summaryMode: '利用モード',
      subtitlesTitle: '音声・字幕・自動翻訳',
      subtitlesSubtitle:
        'シネマプレーヤーの字幕表示をライブで確認し、希望言語の字幕がない場合の同時翻訳設定を選べます。',
      cinemaStageLabel: 'シネマプレーヤー プレビュー',
      autoTranslateDemoSource: (src) =>
        src === 'JA' ? '元の字幕トラック: 日本語' : '元の字幕トラック: 英語',
      autoTranslateDemoActive: '同時翻訳プレビュー',
      subtitlesOffPreview: '字幕オフ',
      audioLabel: '優先音声',
      audioJpn: 'オリジナル (日本語)',
      audioPor: 'ポルトガル語',
      audioEng: '英語',
      audioAuto: '自動',
      subLangLabel: '優先字幕言語',
      subLangPor: 'Português (BR)',
      subLangEng: 'English',
      subLangJpn: '日本語',
      subLangOff: '字幕なし',
      subStyleLabel: '表示スタイル',
      subStyleShadow: 'シャドウ',
      subStyleOutline: '縁取り',
      subStyleGlass: 'Liquid Glass',
      subStyleContrast: 'ハイコントラスト',
      subSizeLabel: 'サイズ',
      subColorLabel: '色',
      subFontLabel: 'フォント',
      autoTranslateTitle: '希望言語の字幕がない場合に自動翻訳する',
      autoTranslateDesc:
        '英語など別言語の字幕しかないエピソードで、選択した言語への同時翻訳を優先します。',
      translationModeSmart: '文脈重視 (AI)',
      translationModeFast: '高速 (ローカル)',
      appearanceTitle: '外観と視認性',
      appearanceSubtitle:
        'お好みのテーマとサーフェスを選択してください。変更は即座に反映されます。',
      lightMode: 'ライト',
      darkMode: 'ダーク',
      paletteLabel: 'サーフェス パレット',
      reduceTransparencyTitle: '透明度を下げる (Liquid Glass)',
      reduceTransparencyDesc:
        '半透明ガラスの代わりに不透明なサーフェスでコントラストを高めます。',
      tvModeTitle: 'TV モード · D-Pad / コントローラー',
      tvModeDesc: 'Android TV 向けに十字キー移動と大きめのフォーカス表示を有効にします。',
      tasteTitle: '好みのプロフィール',
      tasteSubtitle:
        '選択した傾向はディスカバリーと AI キュレーションの推薦精度を高めるために活用されます。',
      tasteHint: '好きな雰囲気を最大6つ選択（任意）',
      pacingLabel: '好みの長さ',
      pacingAny: 'こだわらない',
      pacingShort: '短編 (12〜24話)',
      pacingLong: '長編シリーズ',
      spoilersTitle: 'ネタバレを自動的に回避する',
      spoilersDesc: 'あらすじやおすすめ解説で重要な展開を伏せます。',
      vibes: {
        psychological: '心理・青年',
        fantasy: 'ファンタジー',
        scifi: 'SF・サイバー',
        sliceOfLife: '日常・癒やし',
        thriller: 'サスペンス',
        action: 'アクション',
        romance: '恋愛・ドラマ',
        narrativeRpg: '物語重視 RPG',
        indie: 'インディー',
        roguelike: 'ローグライク',
      },
      readyTitle: '準備が整いました',
      readySubtitle: '設定はこのプロフィールに保存されます。さっそくライブラリを楽しみましょう。',
      summaryLanguage: '言語とホーム',
      summarySubtitles: '音声と字幕',
      summaryAutoTranslate: '自動翻訳',
      summaryAppearance: '外観',
      summaryTaste: '好みの傾向',
      summaryOn: 'オン',
      summaryOff: 'オフ',
      summaryNoVibes: '幅広いジャンル',
    };
  }

  return {
    skip: 'Skip',
    close: 'Close guide',
    back: 'Back',
    next: 'Continue',
    finish: 'Start using REPLAY',
    finishAndImport: 'Import from MAL or AniList',
    stepOf: (s, tot) => `Step ${s} of ${tot}`,
    stepNames: ['Language', 'Subtitles', 'Appearance', 'Taste', 'Ready'],
    welcomeTitle: 'Welcome to REPLAY',
    welcomeSubtitle:
      'Let’s tailor your language, subtitles, and appearance in under a minute. You can adjust anything later in Preferences.',
    languageLabel: 'Interface language',
    focusLabel: 'What do you track most?',
    focusAnime: 'Anime',
    focusAnimeDesc: 'Episodes, seasons & Drive playback',
    focusGame: 'Games',
    focusGameDesc: 'Collection, hours & achievements',
    focusBoth: 'Both',
    focusBothDesc: 'Unified personal library',
    privacyModeLabel: 'Privacy & experience mode',
    privacyLocalTitle: 'Private Local-First',
    privacyLocalTag: 'Default',
    privacyLocalDesc:
      'No public profiles, reviews, or social interactions. Everything stays purely personal.',
    privacyCommunityTitle: 'REPLAY Community',
    privacyCommunityTag: 'Optional',
    privacyCommunityDesc:
      'MAL-style public profiles, anime reviews, and scoped Google Drive anime gifting.',
    summaryMode: 'Experience mode',
    subtitlesTitle: 'Audio, subtitles & live translation',
    subtitlesSubtitle:
      'Customize how captions look in the Cinema Player and choose your target language for automatic subtitle translation when a track is missing.',
    cinemaStageLabel: 'Cinema Player preview',
    autoTranslateDemoSource: (src) =>
      src === 'JA' ? 'Original track: Japanese' : 'Original track: English',
    autoTranslateDemoActive: 'Auto-translate ready',
    subtitlesOffPreview: 'Subtitles turned off',
    audioLabel: 'Preferred audio',
    audioJpn: 'Original (Japanese)',
    audioPor: 'Portuguese',
    audioEng: 'English',
    audioAuto: 'Automatic',
    subLangLabel: 'Subtitle language',
    subLangPor: 'Português (BR)',
    subLangEng: 'English',
    subLangJpn: '日本語',
    subLangOff: 'Off',
    subStyleLabel: 'Visual style',
    subStyleShadow: 'Clean shadow',
    subStyleOutline: 'Outline',
    subStyleGlass: 'Liquid Glass',
    subStyleContrast: 'High contrast',
    subSizeLabel: 'Size',
    subColorLabel: 'Color',
    subFontLabel: 'Typography',
    autoTranslateTitle: 'Auto-translate when my language is missing',
    autoTranslateDesc:
      'When an episode only includes English or Japanese captions, REPLAY prioritizes live translation into your preferred language.',
    translationModeSmart: 'Context-aware (AI)',
    translationModeFast: 'Fast (Local)',
    appearanceTitle: 'Appearance & comfort',
    appearanceSubtitle:
      'Pick the look that fits your space. Every change previews live across REPLAY.',
    lightMode: 'Light',
    darkMode: 'Dark',
    paletteLabel: 'Profile surface palette',
    reduceTransparencyTitle: 'Reduce transparency (Liquid Glass)',
    reduceTransparencyDesc:
      'Replaces translucent glass surfaces with higher-contrast solid fills.',
    tvModeTitle: '10-Foot TV Mode · D-Pad & Gamepad',
    tvModeDesc:
      'Enables spatial arrow navigation and enlarged poster focus for Android TV.',
    tasteTitle: 'Your taste profile',
    tasteSubtitle:
      'These signals tailor discovery across your library and calibrate AI Curation to your exact preferences.',
    tasteHint: 'Pick up to 6 favorite styles (optional)',
    pacingLabel: 'Preferred pacing',
    pacingAny: 'Any length',
    pacingShort: 'Short (12–24 eps)',
    pacingLong: 'Long journeys',
    spoilersTitle: 'Avoid spoilers in synopses & recommendations',
    spoilersDesc: 'Keeps plot twists and later-season details hidden.',
    vibes: {
      psychological: 'Psychological & Seinen',
      fantasy: 'Fantasy & Adventure',
      scifi: 'Sci-Fi & Cyberpunk',
      sliceOfLife: 'Slice of Life',
      thriller: 'Thriller & Mystery',
      action: 'Action & Shonen',
      romance: 'Romance & Drama',
      narrativeRpg: 'Narrative RPGs',
      indie: 'Artistic Indie',
      roguelike: 'Roguelike & Tactics',
    },
    readyTitle: 'You’re all set',
    readySubtitle:
      'Your preferences are saved to this profile. Dive straight into your collection.',
    summaryLanguage: 'Language & home',
    summarySubtitles: 'Audio & subtitles',
    summaryAutoTranslate: 'Live translation',
    summaryAppearance: 'Appearance',
    summaryTaste: 'Taste profile',
    summaryOn: 'Enabled',
    summaryOff: 'Off',
    summaryNoVibes: 'Open to everything',
  };
}

export function OnboardingWizard({
  open,
  activeProfile,
  initialPlayerPrefs,
  initialMediaHome,
  initialTasteProfile,
  initialCommunityEnabled = false,
  theme,
  onSelectTheme,
  reduceTransparency,
  onToggleReduceTransparency,
  onUpdateProfile,
  onComplete,
  onSkip,
}: OnboardingWizardProps) {
  const { locale, setLocale, supportedLocales } = useI18n();
  const prefersReducedMotion = Boolean(useReducedMotion());
  const copy = useMemo(() => getWizardCopy(locale), [locale]);

  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [greetingIndex, setGreetingIndex] = useState(() =>
    locale === 'pt-BR' ? 0 : locale === 'ja' ? 2 : 1
  );
  const [demoLineIndex, setDemoLineIndex] = useState(0);
  const [showingTranslatedPhase, setShowingTranslatedPhase] = useState(true);

  const [draft, setDraft] = useState<OnboardingDraft>(() => ({
    locale,
    preferredMediaHome: initialMediaHome,
    preferredAudioLang:
      initialPlayerPrefs.preferredAudioLang === 'jpn' ||
      initialPlayerPrefs.preferredAudioLang === 'por' ||
      initialPlayerPrefs.preferredAudioLang === 'eng'
        ? initialPlayerPrefs.preferredAudioLang
        : 'jpn',
    preferredSubtitleLang:
      initialPlayerPrefs.preferredSubtitleLang === 'por' ||
      initialPlayerPrefs.preferredSubtitleLang === 'eng' ||
      initialPlayerPrefs.preferredSubtitleLang === 'jpn' ||
      initialPlayerPrefs.preferredSubtitleLang === 'off'
        ? initialPlayerPrefs.preferredSubtitleLang
        : mapLocaleToDefaultSubtitleLang(locale),
    autoTranslateSubtitles: initialPlayerPrefs.autoTranslateSubtitles ?? true,
    subtitleTranslationMode:
      initialPlayerPrefs.subtitleTranslationMode === 'fast' ||
      initialPlayerPrefs.subtitleTranslationMode === 'off'
        ? initialPlayerPrefs.subtitleTranslationMode
        : 'smart',
    subtitleStyle: initialPlayerPrefs.subtitleStyle,
    subtitleSize: initialPlayerPrefs.subtitleSize,
    subtitleFontFamily: initialPlayerPrefs.subtitleFontFamily,
    subtitleColor: initialPlayerPrefs.subtitleColor,
    subtitleBottomPosition: initialPlayerPrefs.subtitleBottomPosition,
    tasteProfile: {
      favoriteVibes: [...initialTasteProfile.favoriteVibes],
      pacingPreference: initialTasteProfile.pacingPreference,
      avoidSpoilers: initialTasteProfile.avoidSpoilers,
    },
    communityEnabled: Boolean(initialCommunityEnabled),
  }));

  // Reset to step 0 when opened fresh
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setDirection(1);
  }, [open]);

  // Lock background scroll while wizard is open
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Step 0 Apple "Hello" gentle greeting rotation
  useEffect(() => {
    if (!open || step !== 0 || prefersReducedMotion) return;
    const id = window.setInterval(() => {
      setGreetingIndex((prev) => (prev + 1) % HELLO_GREETINGS.length);
    }, 2400);
    return () => window.clearInterval(id);
  }, [open, step, prefersReducedMotion]);

  // Step 1 Animated Cinema Subtitle Preview cycle (dialogue + live translation pulse)
  useEffect(() => {
    if (!open || step !== 1) return;
    if (prefersReducedMotion) {
      setShowingTranslatedPhase(true);
      return;
    }

    let phaseTick = 0;
    setShowingTranslatedPhase(false);
    const id = window.setInterval(() => {
      phaseTick += 1;
      if (phaseTick % 2 === 1) {
        setShowingTranslatedPhase(true);
      } else {
        setShowingTranslatedPhase(false);
        setDemoLineIndex((prev) => (prev + 1) % CINEMA_DEMO_LINES.length);
      }
    }, 2100);
    return () => window.clearInterval(id);
  }, [open, step, prefersReducedMotion, draft.autoTranslateSubtitles, draft.preferredSubtitleLang]);

  const goNext = useCallback(() => {
    setDirection(1);
    setStep((prev) => Math.min(TOTAL_STEPS - 1, prev + 1));
  }, []);

  const goBack = useCallback(() => {
    setDirection(-1);
    setStep((prev) => Math.max(0, prev - 1));
  }, []);

  const handleSelectLanguage = useCallback(
    (nextLocale: AppLocale) => {
      setLocale(nextLocale);
      setGreetingIndex(nextLocale === 'pt-BR' ? 0 : nextLocale === 'ja' ? 2 : 1);
      setDraft((prev) => ({
        ...prev,
        locale: nextLocale,
        preferredSubtitleLang:
          prev.preferredSubtitleLang === 'off'
            ? 'off'
            : mapLocaleToDefaultSubtitleLang(nextLocale),
      }));
    },
    [setLocale]
  );

  const toggleVibe = useCallback((vibe: TasteVibeId) => {
    setDraft((prev) => {
      const exists = prev.tasteProfile.favoriteVibes.includes(vibe);
      const nextVibes = exists
        ? prev.tasteProfile.favoriteVibes.filter((v) => v !== vibe)
        : prev.tasteProfile.favoriteVibes.length < 6
          ? [...prev.tasteProfile.favoriteVibes, vibe]
          : prev.tasteProfile.favoriteVibes;
      return {
        ...prev,
        tasteProfile: {
          ...prev.tasteProfile,
          favoriteVibes: nextVibes,
        },
      };
    });
  }, []);

  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const previous = document.activeElement;
    // Native modal isolation also blocks programmatic focus behind the wizard.
    dialog.showModal();
    return () => {
      dialog.close();
      const restoreFocus = () => {
        if (!shouldRestoreFocusOnDialogUnmount(document.activeElement, dialog, document.body)) return;
        const fallback = findVisibleElementBySelector('[data-testid="account-menu-trigger"]');
        resolveRestoreFocusTarget(previous instanceof HTMLElement ? previous : null, fallback)
          ?.focus({ preventScroll: true });
      };
      // Radix hides the trigger until its closing menu finishes animating.
      const trigger = document.querySelector('[data-testid="account-menu-trigger"][aria-hidden="true"]');
      if (trigger && document.querySelector('[role="menu"][data-state="closed"]')) {
        const observer = new MutationObserver(() => {
          if (trigger.getAttribute('aria-hidden') === 'true') return;
          observer.disconnect();
          restoreFocus();
        });
        observer.observe(trigger, { attributes: true, attributeFilter: ['aria-hidden'] });
        window.setTimeout(() => observer.disconnect(), 1000);
      } else {
        restoreFocus();
      }
    };
  }, [open]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        trapFocusKeydown(dialogRef.current, event);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onSkip();
      } else if (event.key === 'ArrowRight' && event.metaKey) {
        event.preventDefault();
        if (step < TOTAL_STEPS - 1) goNext();
      } else if (event.key === 'ArrowLeft' && event.metaKey) {
        event.preventDefault();
        if (step > 0) goBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, step, goNext, goBack, onSkip]);

  // Compute live Cinema Subtitle Preview strings and styles
  const currentDemoLine = CINEMA_DEMO_LINES[demoLineIndex];
  const targetSubText =
    draft.preferredSubtitleLang === 'por'
      ? currentDemoLine.pt
      : draft.preferredSubtitleLang === 'jpn'
        ? currentDemoLine.ja
        : draft.preferredSubtitleLang === 'eng'
          ? currentDemoLine.en
          : locale === 'pt-BR'
            ? currentDemoLine.pt
            : locale === 'ja'
              ? currentDemoLine.ja
              : currentDemoLine.en;

  const sourceTrackLang =
    draft.preferredSubtitleLang === 'eng' ? 'JA' : 'EN';
  const targetTrackLang =
    draft.preferredSubtitleLang === 'por'
      ? 'PT-BR'
      : draft.preferredSubtitleLang === 'jpn'
        ? 'JA'
        : draft.preferredSubtitleLang === 'eng'
          ? 'EN'
          : locale === 'pt-BR'
            ? 'PT-BR'
            : locale === 'ja'
              ? 'JA'
              : 'EN';

  const sourceSubText =
    sourceTrackLang === 'JA' ? currentDemoLine.ja : currentDemoLine.en;

  const showLiveTranslationDemo =
    draft.preferredSubtitleLang !== 'off' && draft.autoTranslateSubtitles;

  const displayedCaption =
    draft.preferredSubtitleLang === 'off'
      ? null
      : showLiveTranslationDemo && !showingTranslatedPhase && !prefersReducedMotion
        ? sourceSubText
        : targetSubText;

  const previewFontSizeClass =
    draft.subtitleSize === 'small'
      ? 'text-[13px] sm:text-[14px]'
      : draft.subtitleSize === 'large'
        ? 'text-[18px] sm:text-[20px]'
        : draft.subtitleSize === 'xlarge'
          ? 'text-[21px] sm:text-[23px]'
          : 'text-[15.5px] sm:text-[17px]';

  const previewBoxClass =
    draft.subtitleStyle === 'high-contrast'
      ? 'bg-black/92 px-3.5 py-1.5 rounded-[8px]'
      : draft.subtitleStyle === 'glass'
        ? 'bg-black/52 backdrop-blur-md px-3.5 py-1.5 rounded-[11px] border border-white/16 shadow-[0_8px_24px_rgba(0,0,0,0.45)]'
        : 'px-2 py-0.5';

  const previewTextShadow =
    draft.subtitleStyle === 'outline'
      ? '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 2px 8px rgba(0,0,0,0.95)'
      : draft.subtitleStyle === 'shadow'
        ? '0 2px 8px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.95)'
        : '0 1px 2px rgba(0,0,0,0.7)';

  const audioSummaryLabel =
    draft.preferredAudioLang === 'jpn'
      ? copy.audioJpn
      : draft.preferredAudioLang === 'por'
        ? copy.audioPor
        : draft.preferredAudioLang === 'eng'
          ? copy.audioEng
          : copy.audioAuto;

  const subSummaryLabel =
    draft.preferredSubtitleLang === 'por'
      ? copy.subLangPor
      : draft.preferredSubtitleLang === 'eng'
        ? copy.subLangEng
        : draft.preferredSubtitleLang === 'jpn'
          ? copy.subLangJpn
          : draft.preferredSubtitleLang === 'off'
            ? copy.subLangOff
            : copy.audioAuto;

  const currentLocaleLabel =
    supportedLocales.find((l) => l.code === locale)?.nativeName ?? locale;

  return (
    <AnimatePresence>
      {open && (
        <motion.dialog
          ref={dialogRef}
          onCancel={(event) => {
            event.preventDefault();
            onSkip();
          }}
          aria-modal="true"
          aria-label={copy.welcomeTitle}
          data-testid="onboarding-wizard-dialog"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.22, ease: APPLE_EASE }}
          className="fixed inset-0 z-[70] m-0 h-full w-full max-h-none max-w-none border-0 text-inherit backdrop:bg-transparent open:flex items-center justify-center bg-black/48 dark:bg-black/68 backdrop-blur-md p-3 sm:p-6"
        >
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 14, scale: 0.975 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 10, scale: 0.98 }
            }
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.26, ease: APPLE_EASE }}
            className="relative flex max-h-[min(92dvh,810px)] w-full max-w-[780px] flex-col overflow-hidden rounded-[26px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-[0_32px_90px_rgba(0,0,0,0.42)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_32px_90px_rgba(0,0,0,0.62)]"
          >
            {/* Top Bar: Step Progress Hairline + Breadcrumb + Skip */}
            <div className="shrink-0 border-b border-[var(--border-hairline)] px-5 py-3 sm:px-7">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <ReplayLogo size={24} />
                  <span className="text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                    {copy.stepOf(step + 1, TOTAL_STEPS)}
                  </span>
                  <span
                    aria-hidden="true"
                    className="hidden sm:inline text-[var(--text-tertiary)]"
                  >
                    ·
                  </span>
                  <span className="hidden sm:inline truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                    {copy.stepNames[step]}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onSkip}
                    data-testid="onboarding-skip-button"
                    className="rounded-full px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {copy.skip}
                  </button>
                  <button
                    type="button"
                    onClick={onSkip}
                    aria-label={copy.close}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Clean Segmented Progress Rail */}
              <div className="mt-2.5 grid grid-cols-5 gap-1.5" aria-hidden="true">
                {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-[3px] overflow-hidden rounded-full bg-[var(--border-hairline)]"
                  >
                    <motion.div
                      initial={false}
                      animate={{ scaleX: idx <= step ? 1 : 0 }}
                      transition={{
                        duration: prefersReducedMotion ? 0.01 : 0.28,
                        ease: APPLE_EASE,
                      }}
                      style={{ transformOrigin: 'left center' }}
                      className="h-full w-full rounded-full bg-[var(--accent)]"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Scrollable Step Viewport */}
            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-5">
              <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                {/* ============================================================
                    STEP 0: WELCOME & LANGUAGE (Apple "Hello" Greeting)
                   ============================================================ */}
                {step === 0 && (
                  <motion.div
                    key="onboarding-step-0"
                    data-testid="onboarding-step-0"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * 20 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * -16 }
                    }
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.22,
                      ease: APPLE_EASE,
                    }}
                    className="space-y-7"
                  >
                    <div className="flex flex-col items-center text-center">
                      <div className="mb-3 flex h-12 items-center justify-center">
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.span
                            key={HELLO_GREETINGS[greetingIndex].lang}
                            initial={
                              prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, y: 8, scale: 0.96 }
                            }
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={
                              prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, y: -8, scale: 0.96 }
                            }
                            transition={{
                              duration: prefersReducedMotion ? 0.01 : 0.34,
                              ease: APPLE_EASE,
                            }}
                            className="apple-display text-[32px] sm:text-[38px] font-semibold tracking-[-0.03em] text-[var(--accent)]"
                          >
                            {HELLO_GREETINGS[greetingIndex].text}
                          </motion.span>
                        </AnimatePresence>
                      </div>
                      <h2 className="apple-display text-[24px] sm:text-[28px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                        {copy.welcomeTitle}
                      </h2>
                      <p className="mt-2 max-w-[500px] text-[14px] leading-[1.55] text-[var(--text-secondary)]">
                        {copy.welcomeSubtitle}
                      </p>
                    </div>

                    {/* Language Cards */}
                    <section className="space-y-2.5">
                      <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--text-secondary)]">
                        <Globe className="h-3.5 w-3.5 text-[var(--accent)]" />
                        <span>{copy.languageLabel}</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {supportedLocales.map((item) => {
                          const active = locale === item.code;
                          return (
                            <button
                              key={item.code}
                              type="button"
                              aria-pressed={active}
                              onClick={() => handleSelectLanguage(item.code)}
                              data-testid={`onboarding-lang-${item.code}`}
                              className={cn(
                                'relative flex items-center justify-between gap-3 rounded-[16px] border px-4 py-3.5 text-left transition-[border-color,background-color,box-shadow,transform] duration-150 active:scale-[0.985] cursor-pointer',
                                active
                                  ? 'border-[var(--accent)] bg-[var(--bg-active)]/75 ring-1 ring-[var(--accent)]/30'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/80'
                              )}
                            >
                              <div className="min-w-0">
                                <p className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
                                  {item.nativeName}
                                </p>
                                <p className="text-[12px] text-[var(--text-tertiary)]">
                                  {item.englishName}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                                  active
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                    : 'border-[var(--border-strong)]'
                                )}
                              >
                                {active && <Check className="h-3 w-3" strokeWidth={2.8} />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Starting Focus */}
                    <section className="space-y-2.5">
                      <p className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                        {copy.focusLabel}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {(
                          [
                            {
                              id: 'anime',
                              icon: Tv,
                              title: copy.focusAnime,
                              desc: copy.focusAnimeDesc,
                            },
                            {
                              id: 'game',
                              icon: Gamepad2,
                              title: copy.focusGame,
                              desc: copy.focusGameDesc,
                            },
                            {
                              id: 'both',
                              icon: Layers,
                              title: copy.focusBoth,
                              desc: copy.focusBothDesc,
                            },
                          ] as const
                        ).map((opt) => {
                          const Icon = opt.icon;
                          const active = draft.preferredMediaHome === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  preferredMediaHome: opt.id,
                                }))
                              }
                              data-testid={`onboarding-focus-${opt.id}`}
                              className={cn(
                                'flex items-start gap-3 rounded-[16px] border px-4 py-3.5 text-left transition-[border-color,background-color,transform] duration-150 active:scale-[0.985] cursor-pointer',
                                active
                                  ? 'border-[var(--accent)] bg-[var(--bg-active)]/75 ring-1 ring-[var(--accent)]/30'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 hover:border-[var(--border-strong)]'
                              )}
                            >
                              <Icon
                                className={cn(
                                  'mt-0.5 h-4 w-4 shrink-0',
                                  active
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--text-secondary)]'
                                )}
                                strokeWidth={1.9}
                              />
                              <div className="min-w-0">
                                <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                                  {opt.title}
                                </p>
                                <p className="mt-0.5 text-[12px] leading-[1.4] text-[var(--text-secondary)]">
                                  {opt.desc}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Privacy & Mode Choice (Local-First Private by default vs Optional Community) */}
                    <section className="space-y-2.5">
                      <p className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                        {copy.privacyModeLabel}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {(
                          [
                            {
                              id: 'local' as const,
                              enabled: false,
                              icon: Lock,
                              title: copy.privacyLocalTitle,
                              tag: copy.privacyLocalTag,
                              desc: copy.privacyLocalDesc,
                            },
                            {
                              id: 'community' as const,
                              enabled: true,
                              icon: Users,
                              title: copy.privacyCommunityTitle,
                              tag: copy.privacyCommunityTag,
                              desc: copy.privacyCommunityDesc,
                            },
                          ] as const
                        ).map((modeOpt) => {
                          const Icon = modeOpt.icon;
                          const active =
                            Boolean(draft.communityEnabled) === modeOpt.enabled;
                          return (
                            <button
                              key={modeOpt.id}
                              type="button"
                              aria-pressed={active}
                              data-testid={`onboarding-mode-${modeOpt.id}`}
                              onClick={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  communityEnabled: modeOpt.enabled,
                                }))
                              }
                              className={cn(
                                'flex items-start justify-between gap-3 rounded-[16px] border px-4 py-3.5 text-left transition-[border-color,background-color,transform] duration-150 active:scale-[0.985] cursor-pointer',
                                active
                                  ? 'border-[var(--accent)] bg-[var(--bg-active)]/75 ring-1 ring-[var(--accent)]/30'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 hover:border-[var(--border-strong)]'
                              )}
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <Icon
                                  className={cn(
                                    'mt-0.5 h-4 w-4 shrink-0',
                                    active
                                      ? 'text-[var(--accent)]'
                                      : 'text-[var(--text-secondary)]'
                                  )}
                                  strokeWidth={1.9}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                                      {modeOpt.title}
                                    </p>
                                    <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
                                      · {modeOpt.tag}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-[12px] leading-[1.45] text-[var(--text-secondary)]">
                                    {modeOpt.desc}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={cn(
                                  'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                                  active
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                    : 'border-[var(--border-strong)]'
                                )}
                              >
                                {active && <Check className="h-3 w-3" strokeWidth={2.8} />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  </motion.div>
                )}

                {/* ============================================================
                    STEP 1: ANIMATED AUDIO, SUBTITLES & LIVE TRANSLATION STUDIO
                   ============================================================ */}
                {step === 1 && (
                  <motion.div
                    key="onboarding-step-1"
                    data-testid="onboarding-step-1"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * 20 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * -16 }
                    }
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.22,
                      ease: APPLE_EASE,
                    }}
                    className="space-y-3.5"
                  >
                    <div>
                      <h2 className="apple-display text-[21px] sm:text-[23px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                        {copy.subtitlesTitle}
                      </h2>
                      <p className="mt-0.5 text-[13px] leading-[1.5] text-[var(--text-secondary)]">
                        {copy.subtitlesSubtitle}
                      </p>
                    </div>

                    {/* Animated Live Cinema Preview Stage */}
                    <div
                      data-testid="onboarding-cinema-stage"
                      className="relative h-[146px] sm:h-[156px] w-full overflow-hidden rounded-[18px] border border-black/15 dark:border-white/12 bg-[#111318] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    >
                      {/* Subtle cinema scene ambiance (monochrome depth, zero neon) */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                        style={{
                          background:
                            'radial-gradient(ellipse 90% 70% at 50% 25%, rgba(160, 175, 200, 0.14), transparent 68%), linear-gradient(180deg, #171a21 0%, #111318 65%, #0c0d11 100%)',
                        }}
                      />
                      {/* Subtle cinematic letterbox bars */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-2.5 bg-black/45"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-2.5 bg-black/45"
                      />

                      {/* Top Stage Metadata */}
                      <div className="relative z-10 flex items-center justify-between px-4 pt-3.5 text-[11.5px] text-white/65">
                        <span className="flex items-center gap-1.5 font-medium">
                          <Subtitles className="h-3.5 w-3.5 text-white/75" />
                          <span>{copy.cinemaStageLabel}</span>
                        </span>

                        {showLiveTranslationDemo && (
                          <motion.span
                            layout={!prefersReducedMotion}
                            data-testid="onboarding-autotranslate-indicator"
                            className="replay-cinema-glass inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-white/92"
                          >
                            <Languages className="h-3 w-3 text-[#409CFF]" />
                            <span className="tabular-nums">
                              {sourceTrackLang} → {targetTrackLang}
                            </span>
                          </motion.span>
                        )}
                      </div>

                      {/* Animated Subtitle Cue */}
                      <div className="pointer-events-none absolute inset-x-5 bottom-8 z-10 flex flex-col items-center gap-1">
                        {showLiveTranslationDemo && !prefersReducedMotion && (
                          <span className="text-[10.5px] font-medium text-white/55 transition-opacity duration-200">
                            {showingTranslatedPhase
                              ? copy.autoTranslateDemoActive
                              : copy.autoTranslateDemoSource(sourceTrackLang)}
                          </span>
                        )}

                        <AnimatePresence mode="wait" initial={false}>
                          {displayedCaption ? (
                            <motion.div
                              key={`${demoLineIndex}-${showingTranslatedPhase ? 'tr' : 'src'}-${draft.subtitleStyle}-${draft.subtitleSize}-${draft.subtitleFontFamily}-${draft.subtitleColor}`}
                              initial={
                                prefersReducedMotion
                                  ? { opacity: 0 }
                                  : { opacity: 0, y: 6, scale: 0.985 }
                              }
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={
                                prefersReducedMotion
                                  ? { opacity: 0 }
                                  : { opacity: 0, y: -4, scale: 0.99 }
                              }
                              transition={{
                                duration: prefersReducedMotion ? 0.01 : 0.24,
                                ease: APPLE_EASE,
                              }}
                              data-testid="onboarding-subtitle-preview"
                              data-style={draft.subtitleStyle}
                              data-size={draft.subtitleSize}
                              data-color={draft.subtitleColor}
                              className={cn(
                                'max-w-[92%] text-center font-medium leading-[1.35]',
                                previewFontSizeClass,
                                previewBoxClass
                              )}
                              style={{
                                fontFamily:
                                  SUBTITLE_FONT_CSS_MAP[draft.subtitleFontFamily],
                                color: SUBTITLE_COLOR_HEX_MAP[draft.subtitleColor],
                                textShadow: previewTextShadow,
                              }}
                            >
                              {displayedCaption}
                            </motion.div>
                          ) : (
                            <motion.div
                              key="sub-off"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              className="text-[13px] font-medium text-white/45"
                            >
                              {copy.subtitlesOffPreview}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      {/* Subtle Timeline Bar */}
                      <div className="absolute inset-x-4 bottom-3.5 z-10 flex items-center gap-2.5 text-[10.5px] text-white/50 tabular-nums">
                        <span>{currentDemoLine.timecode}</span>
                        <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/18">
                          <motion.div
                            animate={{ width: `${currentDemoLine.progress}%` }}
                            transition={{
                              duration: prefersReducedMotion ? 0.01 : 0.6,
                              ease: APPLE_EASE,
                            }}
                            className="h-full rounded-full bg-white/85"
                          />
                        </div>
                        <span>23:40</span>
                      </div>
                    </div>

                    {/* Audio & Subtitle Languages */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <section className="space-y-1.5">
                        <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-secondary)]">
                          <Volume2 className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                          <span>{copy.audioLabel}</span>
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { id: 'jpn', label: copy.audioJpn },
                              { id: 'por', label: copy.audioPor },
                              { id: 'eng', label: copy.audioEng },
                              { id: 'auto', label: copy.audioAuto },
                            ] as Array<{ id: PreferredAudioLanguage; label: string }>
                          ).map((opt) => {
                            const active = draft.preferredAudioLang === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    preferredAudioLang: opt.id,
                                  }))
                                }
                                data-testid={`onboarding-audio-${opt.id}`}
                                className={cn(
                                  'rounded-[10px] border px-2.5 py-2 text-[12.5px] font-medium transition-[border-color,background-color,color,transform] duration-150 active:scale-[0.985] truncate cursor-pointer',
                                  active
                                    ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                                )}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </section>

                      <section className="space-y-1.5">
                        <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-secondary)]">
                          <Subtitles className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                          <span>{copy.subLangLabel}</span>
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { id: 'por', label: copy.subLangPor },
                              { id: 'eng', label: copy.subLangEng },
                              { id: 'jpn', label: copy.subLangJpn },
                              { id: 'off', label: copy.subLangOff },
                            ] as Array<{
                              id: PreferredSubtitleLanguage;
                              label: string;
                            }>
                          ).map((opt) => {
                            const active = draft.preferredSubtitleLang === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    preferredSubtitleLang: opt.id,
                                  }))
                                }
                                data-testid={`onboarding-sublang-${opt.id}`}
                                className={cn(
                                  'rounded-[10px] border px-2.5 py-2 text-[12.5px] font-medium transition-[border-color,background-color,color,transform] duration-150 active:scale-[0.985] truncate cursor-pointer',
                                  active
                                    ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                                )}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    </div>

                    {/* Subtitle Visual Styling (only interactive when subtitles are enabled) */}
                    {draft.preferredSubtitleLang !== 'off' && (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <section className="space-y-1.5">
                            <p className="text-[12px] font-semibold text-[var(--text-secondary)]">
                              {copy.subStyleLabel}
                            </p>
                            <div className="grid grid-cols-2 gap-1.5">
                              {SUBTITLE_STYLE_OPTIONS.map((style: SubtitleVisualStyle) => {
                                const active = draft.subtitleStyle === style;
                                const label =
                                  style === 'shadow'
                                    ? copy.subStyleShadow
                                    : style === 'outline'
                                      ? copy.subStyleOutline
                                      : style === 'glass'
                                        ? copy.subStyleGlass
                                        : copy.subStyleContrast;
                                return (
                                  <button
                                    key={style}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() =>
                                      setDraft((prev) => ({
                                        ...prev,
                                        subtitleStyle: style,
                                      }))
                                    }
                                    data-testid={`onboarding-substyle-${style}`}
                                    className={cn(
                                      'rounded-[10px] border px-2.5 py-2 text-[12px] font-medium transition-[border-color,background-color,color,transform] duration-150 active:scale-[0.985] cursor-pointer',
                                      active
                                        ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                        : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                                    )}
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          </section>

                          <div className="grid grid-cols-2 gap-3">
                            <section className="space-y-1.5">
                              <p className="text-[12px] font-semibold text-[var(--text-secondary)]">
                                {copy.subSizeLabel}
                              </p>
                              <div className="grid grid-cols-4 gap-0.5 rounded-[10px] bg-black/[0.055] dark:bg-white/[0.075] p-[3px]">
                                {SUBTITLE_SIZE_OPTIONS.map((sz: SubtitleFontSize) => {
                                  const active = draft.subtitleSize === sz;
                                  const lbl =
                                    sz === 'small'
                                      ? locale === 'pt-BR'
                                        ? 'P'
                                        : 'S'
                                      : sz === 'medium'
                                        ? 'M'
                                        : sz === 'large'
                                          ? locale === 'pt-BR'
                                            ? 'G'
                                            : 'L'
                                          : locale === 'pt-BR'
                                            ? 'GG'
                                            : 'XL';
                                  return (
                                    <button
                                      key={sz}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() =>
                                        setDraft((prev) => ({
                                          ...prev,
                                          subtitleSize: sz,
                                        }))
                                      }
                                      data-testid={`onboarding-subsize-${sz}`}
                                      className={cn(
                                        'flex h-[32px] items-center justify-center rounded-[7.5px] text-[12px] font-medium transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                                        active
                                          ? 'bg-[var(--bg-surface)] dark:bg-[#3a3a3f] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)]'
                                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                      )}
                                    >
                                      {lbl}
                                    </button>
                                  );
                                })}
                              </div>
                            </section>

                            <section className="space-y-1.5">
                              <p className="text-[12px] font-semibold text-[var(--text-secondary)]">
                                {copy.subColorLabel}
                              </p>
                              <div className="grid grid-cols-3 gap-0.5 rounded-[10px] bg-black/[0.055] dark:bg-white/[0.075] p-[3px]">
                                {SUBTITLE_COLOR_OPTIONS.map((col: SubtitleTextColor) => {
                                  const active = draft.subtitleColor === col;
                                  return (
                                    <button
                                      key={col}
                                      type="button"
                                      aria-label={col}
                                      aria-pressed={active}
                                      onClick={() =>
                                        setDraft((prev) => ({
                                          ...prev,
                                          subtitleColor: col,
                                        }))
                                      }
                                      data-testid={`onboarding-subcolor-${col}`}
                                      className={cn(
                                        'flex h-[32px] items-center justify-center rounded-[7.5px] transition-[background-color,box-shadow] duration-150 cursor-pointer',
                                        active
                                          ? 'bg-[var(--bg-surface)] dark:bg-[#3a3a3f] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)]'
                                          : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                                      )}
                                    >
                                      <span
                                        className={cn(
                                          'h-4 w-4 rounded-full border border-black/25 transition-transform duration-150',
                                          active && 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-surface)] dark:ring-offset-[#3a3a3f]'
                                        )}
                                        style={{
                                          backgroundColor:
                                            SUBTITLE_COLOR_HEX_MAP[col],
                                        }}
                                      />
                                    </button>
                                  );
                                })}
                              </div>
                            </section>
                          </div>
                        </div>

                        {/* Subtitle Font Family — Native macOS Segmented Control */}
                        <section className="space-y-1.5">
                          <p className="text-[12px] font-semibold text-[var(--text-secondary)]">
                            {copy.subFontLabel}
                          </p>
                          <div className="grid grid-cols-5 gap-0.5 rounded-[10px] bg-black/[0.055] dark:bg-white/[0.075] p-[3px]">
                            {SUBTITLE_FONT_OPTIONS.map((font: SubtitleFontFamily) => {
                              const active = draft.subtitleFontFamily === font;
                              const label =
                                font === 'system'
                                  ? 'SF Pro'
                                  : font === 'rounded'
                                    ? 'Rounded'
                                    : font === 'serif'
                                      ? 'Serif'
                                      : font === 'cinema'
                                        ? 'Cinema'
                                        : 'Mono';
                              return (
                                <button
                                  key={font}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      subtitleFontFamily: font,
                                    }))
                                  }
                                  data-testid={`onboarding-subfont-${font}`}
                                  style={{ fontFamily: SUBTITLE_FONT_CSS_MAP[font] }}
                                  className={cn(
                                    'flex h-[32px] items-center justify-center rounded-[7.5px] px-2 text-[12px] font-medium transition-[background-color,color,box-shadow] duration-150 truncate cursor-pointer',
                                    active
                                      ? 'bg-[var(--bg-surface)] dark:bg-[#3a3a3f] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)]'
                                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                  )}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </section>

                        {/* Simultaneous Auto-Translate Toggle */}
                        <section className="rounded-[15px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 px-3.5 py-3 space-y-2.5">
                          <div className="flex items-start justify-between gap-4">
                            <div className="space-y-0.5 min-w-0">
                              <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                                <Languages className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                                <span>{copy.autoTranslateTitle}</span>
                              </p>
                              <p className="text-[11.5px] leading-[1.45] text-[var(--text-secondary)]">
                                {copy.autoTranslateDesc}
                              </p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={draft.autoTranslateSubtitles}
                              data-testid="onboarding-autotranslate-toggle"
                              onClick={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  autoTranslateSubtitles:
                                    !prev.autoTranslateSubtitles,
                                  subtitleTranslationMode:
                                    !prev.autoTranslateSubtitles
                                      ? prev.subtitleTranslationMode === 'off'
                                        ? 'smart'
                                        : prev.subtitleTranslationMode
                                      : 'off',
                                }))
                              }
                              className={cn(
                                'relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer',
                                draft.autoTranslateSubtitles
                                  ? 'bg-[var(--accent)]'
                                  : 'bg-[var(--separator)]'
                              )}
                            >
                              <span
                                className={cn(
                                  'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                                  draft.autoTranslateSubtitles
                                    ? 'translate-x-5.5'
                                    : 'translate-x-0.5'
                                )}
                              />
                            </button>
                          </div>

                          {draft.autoTranslateSubtitles && (
                            <div className="pt-2 border-t border-[var(--border-hairline)]">
                              <div className="inline-grid grid-cols-2 gap-0.5 rounded-[9px] bg-black/[0.055] dark:bg-white/[0.075] p-[3px]">
                                {(
                                  [
                                    { id: 'smart', label: copy.translationModeSmart },
                                    { id: 'fast', label: copy.translationModeFast },
                                  ] as Array<{
                                    id: SubtitleTranslationMode;
                                    label: string;
                                  }>
                                ).map((modeOpt) => {
                                  const active =
                                    draft.subtitleTranslationMode === modeOpt.id;
                                  return (
                                    <button
                                      key={modeOpt.id}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() =>
                                        setDraft((prev) => ({
                                          ...prev,
                                          subtitleTranslationMode: modeOpt.id,
                                        }))
                                      }
                                      className={cn(
                                        'flex h-[28px] items-center justify-center rounded-[6.5px] px-3 text-[12px] font-medium transition-[background-color,color,box-shadow] duration-150 cursor-pointer whitespace-nowrap',
                                        active
                                          ? 'bg-[var(--bg-surface)] dark:bg-[#3a3a3f] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)]'
                                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                      )}
                                    >
                                      {modeOpt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </section>
                      </>
                    )}
                  </motion.div>
                )}

                {/* ============================================================
                    STEP 2: APPEARANCE & COMFORT (Light/Dark + Surface + Accessibility)
                   ============================================================ */}
                {step === 2 && (
                  <motion.div
                    key="onboarding-step-2"
                    data-testid="onboarding-step-2"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * 20 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * -16 }
                    }
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.22,
                      ease: APPLE_EASE,
                    }}
                    className="space-y-6"
                  >
                    <div>
                      <h2 className="apple-display text-[22px] sm:text-[25px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                        {copy.appearanceTitle}
                      </h2>
                      <p className="mt-1 text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
                        {copy.appearanceSubtitle}
                      </p>
                    </div>

                    {/* Light vs Dark Interactive Miniature Window Previews */}
                    <div className="grid grid-cols-2 gap-3.5">
                      {(
                        [
                          {
                            id: 'light',
                            label: copy.lightMode,
                            icon: Sun,
                            canvas: '#ffffff',
                            sidebar: '#f2f2f5',
                            card: '#e7e7ec',
                            border: 'rgba(0,0,0,0.09)',
                            accent: '#007aff',
                          },
                          {
                            id: 'dark',
                            label: copy.darkMode,
                            icon: Moon,
                            canvas: '#1c1c1e',
                            sidebar: '#262629',
                            card: '#323236',
                            border: 'rgba(255,255,255,0.1)',
                            accent: '#0a84ff',
                          },
                        ] as const
                      ).map((opt) => {
                        const Icon = opt.icon;
                        const selected = theme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => onSelectTheme(opt.id)}
                            data-testid={`onboarding-theme-${opt.id}`}
                            className={cn(
                              'group flex flex-col gap-3 rounded-[18px] border p-3.5 text-left transition-[border-color,background-color,box-shadow,transform] duration-150 active:scale-[0.985] cursor-pointer',
                              selected
                                ? 'border-[var(--accent)] bg-[var(--bg-active)]/60 ring-1 ring-[var(--accent)]/35'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 hover:border-[var(--border-strong)]'
                            )}
                          >
                            {/* Miniature REPLAY Workspace Silhouette */}
                            <div
                              aria-hidden="true"
                              className="flex h-[96px] w-full overflow-hidden rounded-[12px] border"
                              style={{
                                backgroundColor: opt.canvas,
                                borderColor: opt.border,
                              }}
                            >
                              <div
                                className="flex w-[30%] flex-col gap-1.5 border-r p-2"
                                style={{
                                  backgroundColor: opt.sidebar,
                                  borderColor: opt.border,
                                }}
                              >
                                <span
                                  className="h-2 w-8 rounded-full opacity-75"
                                  style={{ backgroundColor: opt.accent }}
                                />
                                <span
                                  className="mt-1 h-1.5 w-full rounded-full"
                                  style={{ backgroundColor: opt.card }}
                                />
                                <span
                                  className="h-1.5 w-4/5 rounded-full"
                                  style={{ backgroundColor: opt.card }}
                                />
                                <span
                                  className="h-1.5 w-3/5 rounded-full"
                                  style={{ backgroundColor: opt.card }}
                                />
                              </div>
                              <div className="flex flex-1 flex-col gap-2 p-2.5">
                                <div className="flex items-center justify-between">
                                  <span
                                    className="h-2 w-12 rounded-full"
                                    style={{ backgroundColor: opt.card }}
                                  />
                                  <span
                                    className="h-2.5 w-5 rounded-full"
                                    style={{ backgroundColor: opt.accent }}
                                  />
                                </div>
                                <div className="grid flex-1 grid-cols-4 gap-1.5">
                                  {[0, 1, 2, 3].map((slot) => (
                                    <span
                                      key={slot}
                                      className="rounded-[5px]"
                                      style={{ backgroundColor: opt.card }}
                                    />
                                  ))}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between px-0.5">
                              <span className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
                                <Icon className="h-4 w-4 text-[var(--accent)]" />
                                <span>{opt.label}</span>
                              </span>
                              <span
                                className={cn(
                                  'flex h-5 w-5 items-center justify-center rounded-full border transition-colors',
                                  selected
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                    : 'border-[var(--border-strong)]'
                                )}
                              >
                                {selected && (
                                  <Check className="h-3 w-3" strokeWidth={2.8} />
                                )}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Profile Surface Palette */}
                    <section className="space-y-2">
                      <p className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                        {copy.paletteLabel}
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {SURFACE_THEMES.map((pal) => {
                          const active = activeProfile.surfaceTheme === pal.id;
                          const swatches = theme === 'dark' ? pal.dark : pal.light;
                          return (
                            <button
                              key={pal.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onUpdateProfile(activeProfile.id, {
                                  surfaceTheme: pal.id,
                                })
                              }
                              data-testid={`onboarding-palette-${pal.id}`}
                              className={cn(
                                'flex flex-col items-start gap-2 rounded-[14px] border p-3 text-left transition-[border-color,background-color,transform] duration-150 active:scale-[0.985] cursor-pointer',
                                active
                                  ? 'border-[var(--accent)] bg-[var(--bg-active)]/70'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 hover:border-[var(--border-strong)]'
                              )}
                            >
                              <div className="flex items-center -space-x-1">
                                {swatches.map((hex, i) => (
                                  <span
                                    key={i}
                                    className="h-4.5 w-4.5 rounded-full border border-black/15 dark:border-white/20"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </div>
                              <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                                {pal.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Comfort & TV Toggles */}
                    <section className="divide-y divide-[var(--border-hairline)] rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35">
                      <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                        <div className="space-y-0.5">
                          <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                            {copy.reduceTransparencyTitle}
                          </p>
                          <p className="text-[12px] text-[var(--text-secondary)]">
                            {copy.reduceTransparencyDesc}
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={reduceTransparency}
                          onClick={onToggleReduceTransparency}
                          data-testid="onboarding-reduce-transparency"
                          className={cn(
                            'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer',
                            reduceTransparency
                              ? 'bg-[var(--accent)]'
                              : 'bg-[var(--separator)]'
                          )}
                        >
                          <span
                            className={cn(
                              'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                              reduceTransparency
                                ? 'translate-x-5.5'
                                : 'translate-x-0.5'
                            )}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                        <div className="space-y-0.5">
                          <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                            {copy.tvModeTitle}
                          </p>
                          <p className="text-[12px] text-[var(--text-secondary)]">
                            {copy.tvModeDesc}
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={activeProfile.tvNavigationEnabled}
                          onClick={() =>
                            onUpdateProfile(activeProfile.id, {
                              tvNavigationEnabled:
                                !activeProfile.tvNavigationEnabled,
                            })
                          }
                          data-testid="onboarding-tv-mode"
                          className={cn(
                            'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer',
                            activeProfile.tvNavigationEnabled
                              ? 'bg-[var(--accent)]'
                              : 'bg-[var(--separator)]'
                          )}
                        >
                          <span
                            className={cn(
                              'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                              activeProfile.tvNavigationEnabled
                                ? 'translate-x-5.5'
                                : 'translate-x-0.5'
                            )}
                          />
                        </button>
                      </div>
                    </section>
                  </motion.div>
                )}

                {/* ============================================================
                    STEP 3: TASTE PROFILE SEED (Future-ready for AI & Discovery)
                   ============================================================ */}
                {step === 3 && (
                  <motion.div
                    key="onboarding-step-3"
                    data-testid="onboarding-step-3"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * 20 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * -16 }
                    }
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.22,
                      ease: APPLE_EASE,
                    }}
                    className="space-y-6"
                  >
                    <div>
                      <h2 className="apple-display text-[22px] sm:text-[25px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                        {copy.tasteTitle}
                      </h2>
                      <p className="mt-1 text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
                        {copy.tasteSubtitle}
                      </p>
                    </div>

                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-secondary)]">
                        <span className="flex items-center gap-1.5 font-semibold">
                          <Compass className="h-3.5 w-3.5 text-[var(--accent)]" />
                          <span>{copy.tasteHint}</span>
                        </span>
                        <span className="tabular-nums text-[var(--text-tertiary)]">
                          {draft.tasteProfile.favoriteVibes.length}/6
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {TASTE_VIBE_IDS.map((vibeId) => {
                          const selected =
                            draft.tasteProfile.favoriteVibes.includes(vibeId);
                          const maxed =
                            !selected &&
                            draft.tasteProfile.favoriteVibes.length >= 6;
                          return (
                            <motion.button
                              key={vibeId}
                              type="button"
                              aria-pressed={selected}
                              disabled={maxed}
                              whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                              onClick={() => toggleVibe(vibeId)}
                              data-testid={`onboarding-vibe-${vibeId}`}
                              className={cn(
                                'flex items-center justify-between gap-2 rounded-[13px] border px-3.5 py-2.5 text-left text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                                selected
                                  ? 'border-[var(--accent)] bg-[var(--bg-active)]/75 text-[var(--accent)]'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                              )}
                            >
                              <span className="truncate">{copy.vibes[vibeId]}</span>
                              {selected && (
                                <motion.span
                                  initial={prefersReducedMotion ? false : { scale: 0.6 }}
                                  animate={{ scale: 1 }}
                                  transition={APPLE_SPRING_SNAPPY}
                                  className="shrink-0"
                                >
                                  <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                                </motion.span>
                              )}
                            </motion.button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Pacing Preference — Native macOS Segmented Control */}
                    <section className="space-y-2">
                      <p className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                        {copy.pacingLabel}
                      </p>
                      <div className="grid grid-cols-3 gap-0.5 rounded-[10px] bg-black/[0.055] dark:bg-white/[0.075] p-[3px]">
                        {(
                          [
                            { id: 'any', label: copy.pacingAny },
                            { id: 'short', label: copy.pacingShort },
                            { id: 'long', label: copy.pacingLong },
                          ] as Array<{ id: PacingPreference; label: string }>
                        ).map((opt) => {
                          const active =
                            draft.tasteProfile.pacingPreference === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  tasteProfile: {
                                    ...prev.tasteProfile,
                                    pacingPreference: opt.id,
                                  },
                                }))
                              }
                              data-testid={`onboarding-pacing-${opt.id}`}
                              className={cn(
                                'relative flex h-[34px] items-center justify-center rounded-[7.5px] px-3 text-[12.5px] font-medium transition-colors duration-150 cursor-pointer',
                                active
                                  ? 'text-[var(--text-primary)]'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {active && (
                                <motion.span
                                  layoutId={
                                    prefersReducedMotion
                                      ? undefined
                                      : 'onboarding-pacing-indicator'
                                  }
                                  transition={
                                    prefersReducedMotion
                                      ? { duration: 0.01 }
                                      : APPLE_SPRING_SNAPPY
                                  }
                                  aria-hidden="true"
                                  className="absolute inset-0 rounded-[7.5px] bg-[var(--bg-surface)] dark:bg-[#3a3a3f] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)]"
                                />
                              )}
                              <span className="relative z-10 truncate">{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Spoiler Protection */}
                    <section className="flex items-center justify-between gap-4 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-4 py-3.5">
                      <div className="space-y-0.5">
                        <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                          {copy.spoilersTitle}
                        </p>
                        <p className="text-[12px] text-[var(--text-secondary)]">
                          {copy.spoilersDesc}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draft.tasteProfile.avoidSpoilers}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            tasteProfile: {
                              ...prev.tasteProfile,
                              avoidSpoilers: !prev.tasteProfile.avoidSpoilers,
                            },
                          }))
                        }
                        data-testid="onboarding-avoid-spoilers"
                        className={cn(
                          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer',
                          draft.tasteProfile.avoidSpoilers
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--separator)]'
                        )}
                      >
                        <span
                          className={cn(
                            'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                            draft.tasteProfile.avoidSpoilers
                              ? 'translate-x-5.5'
                              : 'translate-x-0.5'
                          )}
                        />
                      </button>
                    </section>
                  </motion.div>
                )}

                {/* ============================================================
                    STEP 4: ALL SET SUMMARY
                   ============================================================ */}
                {step === 4 && (
                  <motion.div
                    key="onboarding-step-4"
                    data-testid="onboarding-step-4"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * 20 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: direction * -16 }
                    }
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.22,
                      ease: APPLE_EASE,
                    }}
                    className="space-y-6"
                  >
                    <div className="flex flex-col items-center text-center pt-1">
                      <motion.div
                        initial={prefersReducedMotion ? false : { scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={APPLE_SPRING_SNAPPY}
                        className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-[0_8px_24px_rgba(0,122,255,0.28)]"
                      >
                        <Check className="h-6 w-6" strokeWidth={2.6} />
                      </motion.div>
                      <h2 className="apple-display text-[24px] sm:text-[27px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                        {copy.readyTitle}
                      </h2>
                      <p className="mt-1.5 max-w-[480px] text-[14px] leading-[1.55] text-[var(--text-secondary)]">
                        {copy.readySubtitle}
                      </p>
                    </div>

                    {/* Single Grouped Apple Settings Summary */}
                    <div className="divide-y divide-[var(--border-hairline)] rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35">
                      <div className="flex items-center justify-between gap-4 px-4 py-3 text-[13.5px]">
                        <span className="text-[var(--text-secondary)]">
                          {copy.summaryLanguage}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] text-right">
                          {currentLocaleLabel} ·{' '}
                          {draft.preferredMediaHome === 'anime'
                            ? copy.focusAnime
                            : draft.preferredMediaHome === 'game'
                              ? copy.focusGame
                              : copy.focusBoth}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-4 px-4 py-3 text-[13.5px]">
                        <span className="text-[var(--text-secondary)]">
                          {copy.summarySubtitles}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] text-right">
                          {audioSummaryLabel} · {subSummaryLabel}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-4 px-4 py-3 text-[13.5px]">
                        <span className="text-[var(--text-secondary)]">
                          {copy.summaryAutoTranslate}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] text-right">
                          {draft.preferredSubtitleLang !== 'off' &&
                          draft.autoTranslateSubtitles
                            ? `${copy.summaryOn} (${draft.subtitleTranslationMode === 'fast' ? copy.translationModeFast : copy.translationModeSmart})`
                            : copy.summaryOff}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-4 px-4 py-3 text-[13.5px]">
                        <span className="text-[var(--text-secondary)]">
                          {copy.summaryAppearance}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] text-right">
                          {theme === 'dark' ? copy.darkMode : copy.lightMode} ·{' '}
                          {SURFACE_THEMES.find(
                            (p) => p.id === activeProfile.surfaceTheme
                          )?.label ?? 'macOS Tahoe'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-4 px-4 py-3 text-[13.5px]">
                        <span className="text-[var(--text-secondary)] shrink-0">
                          {copy.summaryMode}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] text-right">
                          {draft.communityEnabled
                            ? copy.privacyCommunityTitle
                            : copy.privacyLocalTitle}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-4 px-4 py-3 text-[13.5px]">
                        <span className="text-[var(--text-secondary)] shrink-0">
                          {copy.summaryTaste}
                        </span>
                        <span className="truncate font-medium text-[var(--text-primary)] text-right">
                          {draft.tasteProfile.favoriteVibes.length > 0
                            ? draft.tasteProfile.favoriteVibes
                                .map((v) => copy.vibes[v])
                                .join(' · ')
                            : copy.summaryNoVibes}
                        </span>
                      </div>
                    </div>

                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => onComplete(draft, { openImport: true })}
                        data-testid="onboarding-finish-import"
                        className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium text-[var(--accent)] hover:bg-[var(--bg-active)]/60 transition-colors cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{copy.finishAndImport}</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Pinned Footer Navigation */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-5 py-4 sm:px-7">
              <div>
                {step > 0 ? (
                  <button
                    type="button"
                    onClick={goBack}
                    data-testid="onboarding-back-button"
                    className="inline-flex h-10 items-center gap-1 rounded-full px-4 text-[13.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>{copy.back}</span>
                  </button>
                ) : (
                  <span className="inline-block w-16" aria-hidden="true" />
                )}
              </div>

              {/* Clickable Step Dots (>= 24×24px WCAG 2.5.8 hit targets) */}
              <div className="flex items-center gap-0.5">
                {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={copy.stepOf(idx + 1, TOTAL_STEPS)}
                    aria-current={idx === step ? 'step' : undefined}
                    onClick={() => {
                      setDirection(idx >= step ? 1 : -1);
                      setStep(idx);
                    }}
                    className="group inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'block h-2 rounded-full transition-[width,background-color] duration-200',
                        idx === step
                          ? 'w-5 bg-[var(--accent)]'
                          : idx < step
                            ? 'w-2 bg-[var(--accent)]/45 group-hover:bg-[var(--accent)]/70'
                            : 'w-2 bg-[var(--separator)] group-hover:bg-[var(--text-tertiary)]'
                      )}
                    />
                  </button>
                ))}
              </div>

              <div>
                {step < TOTAL_STEPS - 1 ? (
                  <button
                    type="button"
                    onClick={goNext}
                    data-testid="onboarding-next-button"
                    className="replay-primary-pill inline-flex h-10 items-center gap-1.5 rounded-full px-5 text-[13.5px] font-semibold cursor-pointer"
                  >
                    <span>{copy.next}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onComplete(draft)}
                    data-testid="onboarding-finish-button"
                    className="replay-primary-pill inline-flex h-10 items-center gap-1.5 rounded-full px-5 text-[13.5px] font-semibold cursor-pointer"
                  >
                    <span>{copy.finish}</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.dialog>
      )}
    </AnimatePresence>
  );
}

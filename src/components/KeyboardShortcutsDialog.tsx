import { Keyboard, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { formatPlatformShortcut } from '@/src/lib/api';
import { useI18n } from '@/src/hooks/useI18n';

interface KeyboardShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface ShortcutRow {
  keys: string[];
  label: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutRow[];
}

export function KeyboardShortcutsDialog({
  open,
  onOpenChange,
}: KeyboardShortcutsDialogProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const spotlightKey = formatPlatformShortcut({ key: 'K', mod: true });
  const sidebarKey = formatPlatformShortcut({ key: '\\', mod: true });
  const settingsKey = formatPlatformShortcut({ key: ',', mod: true });
  const profileKey = formatPlatformShortcut({
    key: 'P',
    mod: true,
    shift: true,
  });

  const groups: ShortcutGroup[] = isPt
    ? [
        {
          title: 'Navegação e busca',
          items: [
            { keys: [spotlightKey], label: 'Abrir busca rápida Spotlight' },
            { keys: ['/'], label: 'Focar busca da biblioteca' },
            { keys: ['1'], label: 'Alternar para Jogos' },
            { keys: ['2'], label: 'Alternar para Animes' },
            { keys: [sidebarKey], label: 'Recolher ou expandir barra lateral' },
            { keys: ['Space'], label: 'Visualização rápida (card focado)' },
          ],
        },
        {
          title: 'Biblioteca e ajustes',
          items: [
            { keys: ['N'], label: 'Adicionar novo título' },
            { keys: [settingsKey], label: 'Abrir Ajustes do REPLAY' },
            { keys: [profileKey], label: 'Trocar de perfil' },
            { keys: ['?'], label: 'Mostrar ou ocultar este guia' },
            { keys: ['Esc'], label: 'Voltar ou fechar painel aberto' },
          ],
        },
      ]
    : isJa
      ? [
          {
            title: 'ナビゲーションと検索',
            items: [
              { keys: [spotlightKey], label: 'Spotlight クイック検索を開く' },
              { keys: ['/'], label: 'ライブラリ検索にフォーカス' },
              { keys: ['1'], label: 'ゲームタブに切り替え' },
              { keys: ['2'], label: 'アニメタブに切り替え' },
              { keys: [sidebarKey], label: 'サイドバーを切り替え' },
              { keys: ['Space'], label: 'クイックルック（選択中）' },
            ],
          },
          {
            title: 'ライブラリと設定',
            items: [
              { keys: ['N'], label: '新しい作品を追加' },
              { keys: [settingsKey], label: 'REPLAY の設定を開く' },
              { keys: [profileKey], label: 'プロフィールを切り替え' },
              { keys: ['?'], label: 'ショートカット一覧を表示' },
              { keys: ['Esc'], label: '戻る / パネルを閉じる' },
            ],
          },
        ]
      : [
          {
            title: 'Navigation & Search',
            items: [
              { keys: [spotlightKey], label: 'Open Spotlight Quick Search' },
              { keys: ['/'], label: 'Focus library search' },
              { keys: ['1'], label: 'Switch to Games' },
              { keys: ['2'], label: 'Switch to Anime' },
              { keys: [sidebarKey], label: 'Toggle sidebar' },
              { keys: ['Space'], label: 'Quick Look (focused title)' },
            ],
          },
          {
            title: 'Library & Settings',
            items: [
              { keys: ['N'], label: 'Add new title' },
              { keys: [settingsKey], label: 'Open REPLAY Settings' },
              { keys: [profileKey], label: 'Switch profile' },
              { keys: ['?'], label: 'Show or hide shortcuts' },
              { keys: ['Esc'], label: 'Go back or close sheet' },
            ],
          },
        ];

  const title = isPt
    ? 'Atalhos de teclado'
    : isJa
      ? 'キーボードショートカット'
      : 'Keyboard Shortcuts';
  const subtitle = isPt
    ? 'Navegue pela sua biblioteca com fluidez no desktop.'
    : isJa
      ? 'デスクトップでライブラリをすばやく操作できます。'
      : 'Move through your library effortlessly from the keyboard.';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="keyboard-shortcuts-dialog"
        className="max-w-[540px] p-0 overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
          <DialogHeader className="space-y-0.5 text-left">
            <DialogTitle className="flex items-center gap-2 text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              <Keyboard
                className="h-4 w-4 text-[var(--accent)] shrink-0"
                strokeWidth={2}
              />
              <span>{title}</span>
            </DialogTitle>
            <DialogDescription className="text-[12.5px] text-[var(--text-secondary)]">
              {subtitle}
            </DialogDescription>
          </DialogHeader>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={isPt ? 'Fechar' : isJa ? '閉じる' : 'Close'}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 px-5 py-5">
          {groups.map((group) => (
            <section key={group.title} className="space-y-2.5">
              <h3 className="text-[11.5px] font-semibold text-[var(--text-tertiary)]">
                {group.title}
              </h3>
              <ul className="space-y-2">
                {group.items.map((item) => (
                  <li
                    key={item.label}
                    className="flex items-center justify-between gap-3 text-[13px]"
                  >
                    <span className="text-[var(--text-primary)] leading-snug">
                      {item.label}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {item.keys.map((keyLabel) => (
                        <kbd
                          key={keyLabel}
                          className="inline-flex min-w-[24px] items-center justify-center rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums"
                        >
                          {keyLabel}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

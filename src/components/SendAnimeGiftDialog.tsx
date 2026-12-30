import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Cloud,
  ExternalLink,
  Gift,
  Lock,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { useI18n } from '@/src/hooks/useI18n';
import type { GameItem } from '@/src/lib/games-logic';
import type { LinkedDriveSource } from '@/src/lib/google-drive';
import { extractMalIdFromExternalId } from '@/src/lib/anime-details-cache';
import {
  buildAnimeCommunityKey,
  buildDriveShareUrl,
  validateAnimeGiftDraft,
  type CommunityProfile,
} from '@/src/lib/community';
import { cn } from '@/src/lib/utils';

export interface GiftableAnimeOption {
  game: GameItem;
  animeKey: string;
  source: LinkedDriveSource;
}

interface SendAnimeGiftDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  senderUid: string;
  recipients: CommunityProfile[];
  initialRecipientUid?: string | null;
  giftableAnimes: GiftableAnimeOption[];
  initialAnimeKey?: string | null;
  onSubmitGift: (payload: {
    animeKey: string;
    animeTitle: string;
    animeCoverUrl: string;
    malId: number;
    driveFolderId: string;
    driveFolderName: string;
    driveKind: 'folder' | 'video';
    driveMimeType: string;
    episodeCount: number;
    personalNote: string;
    recipientUid: string;
    recipientHandle: string;
  }) => Promise<boolean>;
}

export function SendAnimeGiftDialog({
  open,
  onOpenChange,
  senderUid,
  recipients,
  initialRecipientUid = null,
  giftableAnimes,
  initialAnimeKey = null,
  onSubmitGift,
}: SendAnimeGiftDialogProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const selectableRecipients = useMemo(
    () => recipients.filter((r) => r.uid !== senderUid),
    [recipients, senderUid]
  );

  const [recipientQuery, setRecipientQuery] = useState('');
  const [selectedRecipientUid, setSelectedRecipientUid] = useState<string>('');
  const [selectedAnimeKey, setSelectedAnimeKey] = useState<string>('');
  const [personalNote, setPersonalNote] = useState('');
  const [confirmedDriveShare, setConfirmedDriveShare] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRecipientQuery('');
    setFormError(null);
    setConfirmedDriveShare(false);
    setPersonalNote('');
    setSelectedRecipientUid(
      initialRecipientUid && selectableRecipients.some((r) => r.uid === initialRecipientUid)
        ? initialRecipientUid
        : selectableRecipients[0]?.uid ?? ''
    );
    setSelectedAnimeKey(
      initialAnimeKey && giftableAnimes.some((a) => a.animeKey === initialAnimeKey)
        ? initialAnimeKey
        : giftableAnimes[0]?.animeKey ?? ''
    );
  }, [open, initialRecipientUid, initialAnimeKey, selectableRecipients, giftableAnimes]);

  const filteredRecipients = useMemo(() => {
    const q = recipientQuery.trim().toLowerCase().replace(/^@+/, '');
    if (!q) return selectableRecipients;
    return selectableRecipients.filter(
      (r) =>
        r.handle.toLowerCase().includes(q) ||
        r.displayName.toLowerCase().includes(q)
    );
  }, [recipientQuery, selectableRecipients]);

  const selectedRecipient =
    selectableRecipients.find((r) => r.uid === selectedRecipientUid) ?? null;
  const selectedAnime =
    giftableAnimes.find((a) => a.animeKey === selectedAnimeKey) ?? null;

  const copy = isPt
    ? {
        title: 'Presentear anime do Google Drive',
        subtitle:
          'Compartilhe o acesso exclusivamente à pasta deste anime. O restante do seu Drive permanece privado.',
        recipientLabel: 'Para qual membro?',
        recipientSearch: 'Filtrar por @handle ou nome…',
        noRecipients: 'Nenhum outro membro público encontrado ainda.',
        animeLabel: 'Qual anime da sua biblioteca do Drive?',
        noDriveAnimes:
          'Nenhum anime com pasta vinculada no Google Drive ainda. Vincule uma pasta na página do anime primeiro.',
        noteLabel: 'Mensagem do presente (opcional)',
        notePlaceholder: 'Ex.: Separei os episódios em 1080p com legendas limpas pra você assistir!',
        driveStepTitle: 'Permissão no Google Drive (somente esta pasta)',
        driveStepDesc:
          'Certifique-se de compartilhar apenas esta pasta com o amigo (ou com link de leitura) no Google Drive para que o Cinema Player dele reproduza os episódios.',
        openDriveShare: 'Abrir pasta no Drive',
        confirmShareLabel: 'Verifiquei o compartilhamento apenas desta pasta no Drive',
        cancel: 'Cancelar',
        sendCta: 'Enviar presente',
        sending: 'Enviando…',
      }
    : isJa
      ? {
          title: 'Google Drive のアニメを贈る',
          subtitle:
            'このアニメのフォルダだけを限定共有します。他のファイルは非公開のままです。',
          recipientLabel: '贈り先のメンバー',
          recipientSearch: '@handle または名前で検索…',
          noRecipients: '公開メンバーがまだ見つかりません。',
          animeLabel: 'Drive にリンク済みのアニメ',
          noDriveAnimes:
            'Drive フォルダが紐付けられたアニメがありません。作品詳細ページから先にリンクしてください。',
          noteLabel: 'メッセージ（任意）',
          notePlaceholder: '例：1080p の全話をまとめました。ぜひ観てね！',
          driveStepTitle: 'Google Drive の共有設定（このフォルダのみ）',
          driveStepDesc:
            '相手が Cinema Player で再生できるよう、Google Drive でこのフォルダのみ閲覧権限を共有してください。',
          openDriveShare: 'Drive フォルダを開く',
          confirmShareLabel: 'このフォルダのみの共有設定を確認しました',
          cancel: 'キャンセル',
          sendCta: 'ギフトを贈る',
          sending: '送信中…',
        }
      : {
          title: 'Gift an Anime from Google Drive',
          subtitle:
            'Grant access strictly to this anime’s folder. The rest of your Google Drive stays private.',
          recipientLabel: 'Recipient',
          recipientSearch: 'Filter by @handle or name…',
          noRecipients: 'No other public Community members found yet.',
          animeLabel: 'Drive-linked anime to gift',
          noDriveAnimes:
            'No anime has a linked Google Drive folder yet. Link a folder on an anime detail page first.',
          noteLabel: 'Personal note (optional)',
          notePlaceholder: 'e.g. Put together the 1080p episodes with clean subtitles for you!',
          driveStepTitle: 'Google Drive sharing (this folder only)',
          driveStepDesc:
            'Make sure only this folder is shared with your friend (or link-viewable) in Google Drive so their Cinema Player can stream it.',
          openDriveShare: 'Open folder in Drive',
          confirmShareLabel: 'I verified sharing permissions for this anime folder only',
          cancel: 'Cancel',
          sendCta: 'Send Gift',
          sending: 'Sending…',
        };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedRecipient) {
      setFormError(
        isPt ? 'Escolha um destinatário da Comunidade.' : 'Select a Community recipient.'
      );
      return;
    }
    if (!selectedAnime) {
      setFormError(
        isPt
          ? 'Selecione um anime vinculado ao Google Drive.'
          : 'Select a Drive-linked anime.'
      );
      return;
    }

    const validation = validateAnimeGiftDraft({
      senderUid,
      recipientUid: selectedRecipient.uid,
      recipientHandle: selectedRecipient.handle,
      animeKey: selectedAnime.animeKey,
      animeTitle: selectedAnime.game.title,
      driveFolderId: selectedAnime.source.id,
      driveFolderName: selectedAnime.source.name,
      personalNote,
    });

    if (!validation.ok) {
      setFormError(
        validation.reason === 'self_gift'
          ? isPt
            ? 'Você não pode enviar um presente para si mesmo.'
            : 'You cannot send a gift to yourself.'
          : isPt
            ? 'Revise os campos antes de enviar o presente.'
            : 'Please review the gift details before sending.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const ok = await onSubmitGift({
        animeKey: selectedAnime.animeKey || buildAnimeCommunityKey(selectedAnime.game),
        animeTitle: selectedAnime.game.title,
        animeCoverUrl: selectedAnime.game.coverUrl ?? '',
        malId:
          Number.parseInt(
            String(extractMalIdFromExternalId(selectedAnime.game.externalId) ?? '0'),
            10
          ) || 0,
        driveFolderId: selectedAnime.source.id,
        driveFolderName: selectedAnime.source.name,
        driveKind: selectedAnime.source.kind,
        driveMimeType: selectedAnime.source.mimeType,
        episodeCount: selectedAnime.game.totalEpisodes ?? 0,
        personalNote: personalNote.trim(),
        recipientUid: selectedRecipient.uid,
        recipientHandle: selectedRecipient.handle,
      });
      if (ok) {
        onOpenChange(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        flush
        hideCloseButton
        data-testid="send-anime-gift-dialog"
        className="sm:max-w-[540px]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
          <DialogHeader className="space-y-0.5 text-left">
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[var(--text-primary)]">
              <Gift className="h-4 w-4 text-[var(--accent)]" />
              <span>{copy.title}</span>
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[var(--text-secondary)]">
              {copy.subtitle}
            </DialogDescription>
          </DialogHeader>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={copy.cancel}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {/* Recipient Picker */}
          <div className="space-y-2">
            <label
              htmlFor="gift-recipient-search"
              className="block text-[12.5px] font-semibold text-[var(--text-secondary)]"
            >
              {copy.recipientLabel}
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
              />
              <input
                id="gift-recipient-search"
                type="text"
                value={recipientQuery}
                onChange={(e) => setRecipientQuery(e.target.value)}
                placeholder={copy.recipientSearch}
                className="h-9 w-full rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35"
              />
            </div>

            {filteredRecipients.length === 0 ? (
              <p className="rounded-[12px] border border-[var(--border-hairline)] px-3 py-3 text-[12.5px] text-[var(--text-secondary)]">
                {copy.noRecipients}
              </p>
            ) : (
              <div
                role="listbox"
                aria-label={copy.recipientLabel}
                className="max-h-[132px] overflow-y-auto divide-y divide-[var(--border-hairline)] rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40"
              >
                {filteredRecipients.map((member) => {
                  const active = member.uid === selectedRecipientUid;
                  return (
                    <button
                      key={member.uid}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => setSelectedRecipientUid(member.uid)}
                      data-testid={`gift-recipient-${member.handle}`}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]',
                        active
                          ? 'bg-[var(--bg-active)]/80 text-[var(--text-primary)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      )}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {member.displayName}
                        </p>
                        <p className="truncate text-[11.5px] text-[var(--text-secondary)]">
                          @{member.handle} · {member.animeCount} animes
                        </p>
                      </div>
                      {active && (
                        <Check
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 text-[var(--accent)]"
                          strokeWidth={2.4}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Drive-linked Anime Picker */}
          <div className="space-y-2">
            <label
              htmlFor="gift-anime-select"
              className="block text-[12.5px] font-semibold text-[var(--text-secondary)]"
            >
              {copy.animeLabel}
            </label>
            {giftableAnimes.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3.5 py-3 text-[12.5px] text-[var(--text-secondary)]">
                {copy.noDriveAnimes}
              </div>
            ) : (
              <select
                id="gift-anime-select"
                value={selectedAnimeKey}
                onChange={(e) => setSelectedAnimeKey(e.target.value)}
                data-testid="gift-anime-select"
                className="h-9 w-full rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[13px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
              >
                {giftableAnimes.map((item) => (
                  <option key={item.animeKey} value={item.animeKey}>
                    {item.game.title} — {item.source.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Scoped Drive Share Step */}
          {selectedAnime && (
            <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {copy.driveStepTitle}
                    </p>
                    <p className="mt-0.5 text-[11.5px] leading-[1.45] text-[var(--text-secondary)]">
                      {copy.driveStepDesc}
                    </p>
                  </div>
                </div>
                <a
                  href={buildDriveShareUrl(
                    selectedAnime.source.id,
                    selectedAnime.source.kind
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>{copy.openDriveShare}</span>
                </a>
              </div>

              <label className="flex min-h-[28px] items-center gap-2 text-[12px] text-[var(--text-primary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmedDriveShare}
                  onChange={(e) => setConfirmedDriveShare(e.target.checked)}
                  data-testid="gift-confirm-drive-share"
                  className="h-4 w-4 rounded accent-[var(--accent-solid)]"
                />
                <span>{copy.confirmShareLabel}</span>
              </label>
            </div>
          )}

          {/* Personal Note */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="gift-personal-note"
                className="text-[12.5px] font-semibold text-[var(--text-secondary)]"
              >
                {copy.noteLabel}
              </label>
              <span className="text-[11px] tabular-nums text-[var(--text-tertiary)]">
                {personalNote.length}/320
              </span>
            </div>
            <textarea
              id="gift-personal-note"
              rows={2}
              maxLength={320}
              value={personalNote}
              onChange={(e) => setPersonalNote(e.target.value)}
              placeholder={copy.notePlaceholder}
              data-testid="gift-personal-note-input"
              className="w-full resize-none rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35"
            />
          </div>

          {formError && (
            <p role="alert" className="text-[12.5px] font-medium text-[var(--danger)]">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3.5">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
              <Lock className="h-3.5 w-3.5" />
              <span>
                {isPt ? 'Escopo: apenas 1 anime' : 'Scope: 1 anime only'}
              </span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="inline-flex h-9 items-center rounded-full px-4 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {copy.cancel}
              </button>
              <button
                type="submit"
                disabled={submitting || !selectedRecipient || !selectedAnime}
                data-testid="gift-send-submit-button"
                className="replay-primary-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{submitting ? copy.sending : copy.sendCta}</span>
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

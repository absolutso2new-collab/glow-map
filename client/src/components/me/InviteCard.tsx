import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Link2, QrCode, Share2 } from 'lucide-react';
import QRCode from 'qrcode';
import { buzz, play } from '@/lib/fx';
import { copyText, inviteLink } from '@/lib/invite';
import { actions } from '@/lib/store';
import type { User } from '@/lib/types';
import { Avatar } from '../ui/Avatar';

/** Карточка-приглашение: аватар, ник, ссылка, QR и «поделиться» */
export function InviteCard({ user, qrFirst = false }: { user: User; qrFirst?: boolean }) {
  const link = inviteLink(user.username);
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(qrFirst);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === 'function';

  useEffect(() => {
    void QRCode.toDataURL(link, { margin: 1, width: 440, color: { dark: '#000000', light: '#ffffff' } }).then(setQr).catch(() => setQr(null));
  }, [link]);

  const copy = async () => {
    if (await copyText(link)) {
      setCopied(true);
      play('pop', 0.4);
      buzz('success');
      setTimeout(() => setCopied(false), 1800);
    } else {
      actions.toast({ text: link, icon: '🔗' });
    }
  };

  const share = () => void navigator.share?.({ title: 'Glow', text: `Добавляй меня в Glow: @${user.username}`, url: link }).catch(() => undefined);

  return (
    <div className="w-full max-w-[380px] mx-auto">
      <div className="relative rounded-[34px] bg-[#232325] border border-white/[0.06] px-6 pt-7 pb-6 text-center overflow-hidden">
        <div className="absolute -top-24 -left-16 w-64 h-64 rounded-full bg-glow-a/20 blur-3xl" aria-hidden="true" />
        <div className="absolute -bottom-24 -right-16 w-64 h-64 rounded-full bg-glow-b/15 blur-3xl" aria-hidden="true" />
        <p className="relative page-title text-[26px]">glow</p>
        <motion.div layout className="relative mx-auto mt-5 w-fit p-[5px] rounded-[38px] bg-gradient-to-b from-glow-a to-glow-b">
          {showQr && qr ? (
            <img src={qr} alt={`QR-код ${link}`} className="w-[170px] h-[170px] rounded-[33px]" />
          ) : (
            <Avatar user={user} size={170} ring={false} shape="squircle" />
          )}
        </motion.div>
        <p className="relative mt-4 font-display font-extrabold text-[22px] uppercase tracking-tight">@{user.username}</p>
        <p className="relative mt-3 mx-auto w-fit max-w-full truncate px-4 py-2 rounded-2xl bg-black/40 text-[15px] font-bold text-white/60">
          {link.replace(/^https?:\/\//, '')}
        </p>
      </div>

      <div className="mt-4 flex gap-2.5">
        <motion.button whileTap={{ scale: 0.96 }} onClick={() => void copy()} className="flex-1 min-w-0 h-14 px-4 rounded-[22px] bg-white text-black font-extrabold text-[14px] tracking-[-0.01em] whitespace-nowrap flex items-center justify-center gap-2">
          {copied ? <Check className="w-[18px] h-[18px] shrink-0" /> : <Link2 className="w-[18px] h-[18px] shrink-0" />}
          <span className="truncate">{copied ? 'Скопировано' : 'Копировать ссылку'}</span>
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={() => setShowQr((v) => !v)}
          className={`w-[52px] h-14 shrink-0 rounded-[22px] flex items-center justify-center ${showQr ? 'bg-gradient-to-b from-glow-a to-glow-b text-black' : 'bg-white text-black'}`}
          aria-label={showQr ? 'Показать аватар' : 'Показать QR-код'}
        >
          <QrCode className="w-6 h-6" />
        </motion.button>
        {canShare && (
          <motion.button whileTap={{ scale: 0.92 }} onClick={share} className="w-[52px] h-14 shrink-0 rounded-[22px] bg-[#2C2C2E] text-white flex items-center justify-center" aria-label="Поделиться">
            <Share2 className="w-6 h-6" />
          </motion.button>
        )}
      </div>
    </div>
  );
}

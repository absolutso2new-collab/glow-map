import { useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { buzz, play } from '@/lib/fx';
import { pickFile, squareAvatar } from '@/lib/media';
import { actions, useStore } from '@/lib/store';
import { Avatar } from '../ui/Avatar';
import { Sheet } from '../ui/Sheet';

export function EditSheet({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.me)!;
  const [name, setName] = useState(me.name);
  const [bio, setBio] = useState(me.bio);
  const [busy, setBusy] = useState<'avatar' | 'save' | null>(null);

  const changeAvatar = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    setBusy('avatar');
    try {
      const { user } = await api.updateMe({ avatar: await squareAvatar(file) });
      useStore.setState({ me: user });
      play('pop', 0.4);
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      const { user } = await api.updateMe({ name: name.trim(), bio: bio.trim() });
      useStore.setState({ me: user });
      play('pop', 0.4);
      buzz('success');
      onClose();
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    } finally {
      setBusy(null);
    }
  };

  const dirty = name.trim() !== me.name || bio.trim() !== me.bio;

  return (
    <Sheet onClose={onClose}>
      <div className="px-5 pb-2">
        <button onClick={() => void changeAvatar()} className="relative mx-auto block rounded-[44px] overflow-hidden" aria-label="Сменить фото">
          <Avatar user={me} size={150} ring={false} shape="squircle" />
          <span className="absolute inset-x-0 bottom-0 h-11 bg-white text-black font-extrabold flex items-center justify-center">
            {busy === 'avatar' ? <Loader2 className="w-5 h-5 animate-spin" /> : 'изменить'}
          </span>
        </button>

        <Field label="никнейм">
          <p className="text-[20px] font-bold">{me.username}</p>
        </Field>
        <Field label="имя">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="как тебя звать?" className="w-full bg-transparent outline-none text-[20px] font-bold placeholder:text-mute" />
        </Field>
        <Field label="био">
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={120}
            rows={2}
            placeholder="я кринж, я свободен"
            className="w-full bg-transparent outline-none resize-none text-[18px] font-bold placeholder:text-mute"
          />
        </Field>

        <motion.button whileTap={{ scale: 0.97 }} onClick={() => void save()} disabled={!dirty || !name.trim() || busy === 'save'} className="btn-glow mt-5 w-full h-14">
          {busy === 'save' ? '…' : 'сохранить'}
        </motion.button>
      </div>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="mt-4 block px-5 py-3.5 rounded-[26px] bg-[#232325] border border-white/[0.06]">
      <span className="block text-[15px] font-extrabold text-mute mb-1">{label}</span>
      {children}
    </label>
  );
}

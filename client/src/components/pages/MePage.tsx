import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MoreHorizontal, Palette, Pencil, Settings, UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { buzz, play } from '@/lib/fx';
import { actions, useStore } from '@/lib/store';
import { themeColors } from '@/lib/theme';
import { ProfileView } from '../profile/ProfileView';
import { Page } from '../ui/Page';
import { Sheet } from '../ui/Sheet';
import { lazyNamed } from '@/lib/lazy';

const ColorWheel = lazyNamed(() => import('../me/ColorWheel'), 'ColorWheel');
const EditSheet = lazyNamed(() => import('../me/EditSheet'), 'EditSheet');
const InviteCard = lazyNamed(() => import('../me/InviteCard'), 'InviteCard');
const SettingsSheet = lazyNamed(() => import('../me/SettingsSheet'), 'SettingsSheet');

export function MePage() {
  const me = useStore((s) => s.me)!;
  const [sheet, setSheet] = useState<'edit' | 'settings' | 'invite' | null>(null);
  const [menu, setMenu] = useState(false);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  const saveTheme = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const { user } = await api.updateMe({ theme: draft });
      useStore.setState({ me: user });
      setDraft(null);
      play('pop', 0.4);
      buzz('success');
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    } finally {
      setSaving(false);
    }
  };

  const items = [
    { icon: <Pencil className="w-5 h-5" />, label: 'изменить профиль', run: () => setSheet('edit') },
    { icon: <Palette className="w-5 h-5" />, label: 'цвета профиля', run: () => setDraft(themeColors(me)) },
    { icon: <UserPlus className="w-5 h-5" />, label: 'позвать друзей', run: () => setSheet('invite') },
    { icon: <Settings className="w-5 h-5" />, label: 'настройки', run: () => setSheet('settings') }
  ];

  return (
    <Page background="glass">
      <ProfileView
        user={me}
        isMe
        status="в сети"
        online
        colors={draft ?? undefined}
        onBack={() => actions.setTab('map')}
        onQr={() => setSheet('invite')}
        topRight={
          <div className="relative">
            <button
              onClick={() => setMenu((v) => !v)}
              aria-label="Меню профиля"
              aria-expanded={menu}
              className="h-11 pl-4 pr-3 rounded-full bg-black/40 backdrop-blur-md border border-white/10 flex items-center gap-1.5 font-extrabold text-[15px]"
            >
              изм. <MoreHorizontal className="w-5 h-5" />
            </button>
            <AnimatePresence>
              {menu && (
                <>
                  <div className="fixed inset-0 z-40" onPointerDown={() => setMenu(false)} />
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: -6 }}
                    style={{ transformOrigin: 'top right' }}
                    className="absolute right-0 top-[52px] z-50 w-[240px] overflow-hidden rounded-[20px] bg-[#1C1C22]/[0.72] backdrop-blur-2xl backdrop-saturate-150 border border-white/[0.1] shadow-[0_24px_60px_-18px_rgba(0,0,0,0.85)] divide-y divide-white/[0.07]"
                  >
                    {items.map((it) => (
                      <button
                        key={it.label}
                        onClick={() => {
                          setMenu(false);
                          it.run();
                        }}
                        className="w-full h-[50px] px-4 flex items-center gap-3 font-extrabold text-[15px] hover:bg-white/[0.07] active:bg-white/[0.1] transition-colors text-left"
                      >
                        <span className="w-5 shrink-0 flex justify-center text-glow-b">{it.icon}</span>
                        {it.label}
                      </button>
                    ))}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        }
      />

      <AnimatePresence>
        {draft && <ColorWheel key="wheel" colors={draft} onChange={setDraft} onCancel={() => setDraft(null)} onSave={() => void saveTheme()} saving={saving} />}
        {sheet === 'edit' && <EditSheet key="edit" onClose={() => setSheet(null)} />}
        {sheet === 'settings' && <SettingsSheet key="settings" onClose={() => setSheet(null)} />}
        {sheet === 'invite' && (
          <Sheet key="invite" title="зови друзей" onClose={() => setSheet(null)}>
            <div className="px-5 pt-2 pb-2">
              <InviteCard user={me} />
            </div>
          </Sheet>
        )}
      </AnimatePresence>
    </Page>
  );
}

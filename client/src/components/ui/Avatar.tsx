import { mediaUrl } from '@/lib/config';
import { initials } from '@/lib/format';

interface Props {
  user: { name: string; avatar: string | null; color: string };
  size?: number;
  ring?: boolean;
  online?: boolean;
  /** Круг или скруглённый квадрат (профиль, списки друзей) */
  shape?: 'circle' | 'squircle';
  className?: string;
}

/** Аватар с цветным кольцом — цвет человек выбирает сам */
export function Avatar({ user, size = 48, ring = true, online, shape = 'circle', className = '' }: Props) {
  const src = mediaUrl(user.avatar);
  const pad = ring ? Math.max(2, Math.round(size / 18)) : 0;
  const radius = shape === 'circle' ? '9999px' : `${Math.round(size * 0.3)}px`;
  const inner = shape === 'circle' ? '9999px' : `${Math.max(4, Math.round(size * 0.3) - pad)}px`;
  return (
    <div className={`relative shrink-0 ${className}`} style={{ width: size, height: size, background: user.color, padding: pad, borderRadius: radius }}>
      <div
        className="w-full h-full overflow-hidden flex items-center justify-center font-display font-bold"
        style={{ color: '#fff', background: src ? '#232325' : user.color, fontSize: size * 0.36, borderRadius: inner }}
      >
        {src ? <img src={src} alt="" className="w-full h-full object-cover" draggable={false} /> : initials(user.name)}
      </div>
      {online !== undefined && (
        <span
          className={`absolute bottom-0 right-0 rounded-full border-[3px] border-night ${online ? 'bg-mint' : 'bg-mute'}`}
          style={{ width: Math.max(12, size * 0.26), height: Math.max(12, size * 0.26) }}
        />
      )}
    </div>
  );
}

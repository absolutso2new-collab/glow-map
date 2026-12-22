/** Звезда для цен на белых кнопках: эмодзи ⭐ на белом теряется, у этой — насыщенный золотой цвет, обводка и тень */
export function StarIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`inline-block w-[1.1em] h-[1.1em] shrink-0 ${className}`}
      style={{ filter: 'drop-shadow(0 1px 1.5px rgba(150, 70, 0, 0.45))' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="glow-star-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFC93C" />
          <stop offset="1" stopColor="#FF8A00" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.6l2.85 5.95 6.55.85-4.8 4.55 1.22 6.5L12 17.3l-5.82 3.15 1.22-6.5-4.8-4.55 6.55-.85z"
        fill="url(#glow-star-fill)"
        stroke="#D96A00"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** «купить за ★ 5»: текст и звезда на одной линии */
export function StarPrice({ label, price }: { label?: string; price: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 leading-none">
      {label && <span>{label}</span>}
      <StarIcon />
      <span className="tabular-nums">{price}</span>
    </span>
  );
}

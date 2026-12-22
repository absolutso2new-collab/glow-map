import { useEffect, useRef } from 'react';

// Стек открытых окон: кнопка «назад» на Android закрывает самое верхнее
const stack: { close: () => void }[] = [];

/** Зарегистрировать окно (шторку, профиль) — «назад» его закроет */
export function useBackClose(close: () => void) {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => {
    const entry = { close: () => ref.current() };
    stack.push(entry);
    return () => {
      const i = stack.lastIndexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, []);
}

// На ПК окна закрываются клавишей Esc
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && closeTopWindow()) e.preventDefault();
  });
}

/** true — закрыли окно; false — окон нет, пусть решает приложение */
export function closeTopWindow() {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

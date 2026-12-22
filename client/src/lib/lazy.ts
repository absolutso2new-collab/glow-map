import { ComponentProps, ComponentType, createElement, lazy, ReactNode, Suspense } from 'react';

const preloaders: Array<() => Promise<unknown>> = [];

/**
 * Ленивая загрузка именованного экспорта: код шторки или экрана уходит в отдельный кусок бандла
 * и не тормозит первый рендер. Свой Suspense внутри — пока кусок грузится, остальное приложение не прячется.
 */
export function lazyNamed<M extends Record<string, any>, K extends keyof M & string>(
  load: () => Promise<M>,
  name: K,
  fallback: ReactNode = null
): ComponentType<ComponentProps<M[K]>> {
  const Inner = lazy(() => load().then((m) => ({ default: m[name] as ComponentType<any> })));
  preloaders.push(load);
  return (props: ComponentProps<M[K]>) => createElement(Suspense, { fallback }, createElement(Inner, props));
}

/** Догрузить все ленивые куски в простое, чтобы первое открытие шторки не ждало сеть */
export function preloadLazyViews() {
  for (const load of preloaders) void load().catch(() => undefined);
}

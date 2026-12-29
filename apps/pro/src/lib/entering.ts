import { useSyncExternalStore } from 'react';

/**
 * Tela de carregamento da marca, mostrada ao entrar no app.
 * Fica fora das telas (no layout raiz) para continuar visível enquanto a navegação troca do login para o início.
 */
/** Tempo mínimo visível ao entrar: uma passada completa do brilho. */
const MIN_MS = 1600;
/** Se a rede travar, a tela sai sozinha e a pessoa volta a ter o controle. */
const MAX_MS = 25000;

let visible = false;
let startedAt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: boolean) {
  clearTimeout(timer);
  visible = next;
  listeners.forEach((l) => l());
}

export function startEntering() {
  startedAt = Date.now();
  set(true);
  timer = setTimeout(() => set(false), MAX_MS);
}

/** Entrou: espera o brilho completar e revela o app. */
export function finishEntering() {
  if (!visible) return;
  clearTimeout(timer);
  timer = setTimeout(() => set(false), Math.max(0, MIN_MS - (Date.now() - startedAt)));
}

/** Não entrou (senha errada, sem internet): volta na hora para o formulário. */
export function cancelEntering() {
  if (visible) set(false);
}

export function useEntering() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => visible,
    () => false,
  );
}

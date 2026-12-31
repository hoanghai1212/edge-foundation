export type ToastTone = "success" | "error" | "info";

export interface ToastMessage {
  id: string;
  tone: ToastTone;
  text: string;
}

let nextId = 1;
const state = $state<{ items: ToastMessage[] }>({ items: [] });

export function getToasts(): ReadonlyArray<ToastMessage> {
  return state.items;
}

function push(tone: ToastTone, text: string, ttlMs = 4000): void {
  const id = `toast-${nextId++}`;
  state.items.push({ id, tone, text });
  if (typeof globalThis.setTimeout === "function") {
    globalThis.setTimeout(() => dismissToast(id), ttlMs);
  }
}

export function dismissToast(id: string): void {
  state.items = state.items.filter((item) => item.id !== id);
}

export function notifySuccess(text: string): void {
  push("success", text);
}

export function notifyError(text: string): void {
  push("error", text, 6000);
}

export function notifyInfo(text: string): void {
  push("info", text);
}

export function clearToasts(): void {
  state.items = [];
}

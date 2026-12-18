import { useEffect, useRef } from 'react';

export interface Hotkey {
  /** e.g. "mod+k", "?", "g d", "n i", "[" */
  keys: string;
  handler: (e: KeyboardEvent) => void;
  /** Allow while focus is in a text field. */
  allowInInput?: boolean;
}

export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD_LABEL = isMac ? '⌘' : 'Ctrl';

function matches(combo: string, e: KeyboardEvent): boolean {
  const parts = combo.toLowerCase().split('+');
  const key = parts[parts.length - 1];
  const needMod = parts.includes('mod');
  const needShift = parts.includes('shift');
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (needMod !== mod) return false;
  if (needShift && !e.shiftKey) return false;
  if (!needMod && (e.metaKey || e.ctrlKey || e.altKey)) return false;
  return e.key.toLowerCase() === key;
}

/** Global keyboard shortcuts, including two-key sequences like "g d". */
export function useHotkeys(hotkeys: Hotkey[], enabled = true): void {
  const ref = useRef(hotkeys);
  ref.current = hotkeys;
  useEffect(() => {
    if (!enabled) return;
    let pending: string | null = null;
    let timer: number | undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const typing = isTypingTarget(e.target);
      if (document.querySelector('[role="dialog"], [role="alertdialog"]') && !e.metaKey && !e.ctrlKey) return;
      for (const hk of ref.current) {
        if (typing && !hk.allowInInput) continue;
        const seq = hk.keys.split(' ');
        if (seq.length === 2) {
          if (pending === seq[0] && matches(seq[1], e)) {
            e.preventDefault();
            pending = null;
            hk.handler(e);
            return;
          }
        } else if (matches(hk.keys, e)) {
          e.preventDefault();
          hk.handler(e);
          pending = null;
          return;
        }
      }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) {
        pending = e.key.toLowerCase();
        window.clearTimeout(timer);
        timer = window.setTimeout(() => (pending = null), 900);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
  }, [enabled]);
}

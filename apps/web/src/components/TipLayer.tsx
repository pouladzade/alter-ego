import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import { createPortal } from 'react-dom';

/** How long the pointer rests on something before its help shows. */
const SHOW_AFTER_MS = 450;
/** Time to move the pointer from the element onto its tip without losing it. */
const HIDE_AFTER_MS = 150;
const GAP = 8;
const EDGE = 8;

interface Shown {
  text: string;
  side: 'right' | 'bottom';
  /** The anchor point in the viewport: the middle of the edge the tip sits at. */
  x: number;
  y: number;
}

function tipTarget(node: EventTarget | null): HTMLElement | null {
  return node instanceof Element ? node.closest<HTMLElement>('[data-tip]') : null;
}

function anchor(el: HTMLElement): Shown | null {
  const text = el.dataset['tip']?.trim();
  if (!text) return null;
  const r = el.getBoundingClientRect();
  // Beside the element when asked and there is room; below it otherwise.
  if (el.dataset['tipSide'] === 'right' && r.right + GAP + 200 < window.innerWidth) {
    return { text, side: 'right', x: r.right + GAP, y: r.top + r.height / 2 };
  }
  return { text, side: 'bottom', x: r.left + r.width / 2, y: r.bottom + GAP };
}

/**
 * One tooltip for the whole app. An element with `data-tip` shows that text when
 * the pointer rests on it and when it gets keyboard focus; `data-tip-side="right"`
 * puts it beside the element. The tip stays while the pointer is on the element
 * or on the tip, and Escape hides it (WCAG 1.4.13). While shown it describes the
 * element for screen readers.
 */
export function TipLayer(): JSX.Element | null {
  const id = useId();
  const [shown, setShown] = useState<Shown | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let target: HTMLElement | null = null;
    let showTimer: number | undefined;
    let hideTimer: number | undefined;

    const clear = (): void => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
    };
    const hide = (): void => {
      clear();
      if (target) {
        const rest = (target.getAttribute('aria-describedby') ?? '')
          .split(' ')
          .filter((part) => part !== '' && part !== id);
        if (rest.length > 0) target.setAttribute('aria-describedby', rest.join(' '));
        else target.removeAttribute('aria-describedby');
      }
      target = null;
      setShown(null);
    };
    const show = (el: HTMLElement): void => {
      const next = anchor(el);
      if (!next) return;
      if (target && target !== el) hide();
      clear();
      target = el;
      const ids = (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
      if (!ids.includes(id)) el.setAttribute('aria-describedby', [...ids, id].join(' '));
      setLeft(null);
      setShown(next);
    };

    const onPointerOver = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return;
      const node = event.target;
      if (node instanceof Element && node.closest('[data-tip-layer]')) {
        window.clearTimeout(hideTimer);
        return;
      }
      const el = tipTarget(node);
      if (el && el === target) {
        window.clearTimeout(hideTimer);
        return;
      }
      clear();
      if (el) showTimer = window.setTimeout(() => show(el), SHOW_AFTER_MS);
      else if (target) hideTimer = window.setTimeout(hide, HIDE_AFTER_MS);
    };
    const onPointerLeavePage = (event: PointerEvent): void => {
      if (event.relatedTarget === null) hide();
    };
    const onFocusIn = (event: FocusEvent): void => {
      const el = tipTarget(event.target);
      // Only keyboard focus: a click already shows what it does.
      if (el && el === event.target && el.matches(':focus-visible')) show(el);
      else if (target) hide();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && target) hide();
    };

    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('pointerout', onPointerLeavePage);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', hide);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerLeavePage);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', hide);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [id]);

  // Kept inside the window: measured once it is drawn, then moved if it would stick out.
  useLayoutEffect(() => {
    const el = tipRef.current;
    if (!shown || !el) return;
    const width = el.offsetWidth;
    const wanted = shown.side === 'right' ? shown.x : shown.x - width / 2;
    setLeft(Math.max(EDGE, Math.min(wanted, window.innerWidth - width - EDGE)));
  }, [shown]);

  if (!shown) return null;
  return createPortal(
    <div
      ref={tipRef}
      id={id}
      role="tooltip"
      className="tip"
      data-tip-layer=""
      data-side={shown.side}
      style={{
        // Measured at the left edge first, so a tip near the right edge is not squeezed narrow.
        left: left ?? 0,
        top: shown.y,
        visibility: left === null ? 'hidden' : 'visible',
      }}
    >
      {shown.text}
    </div>,
    document.body,
  );
}

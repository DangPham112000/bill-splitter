import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMatch } from 'react-router';
import { refreshApp } from '../lib/refreshApp';

// The indicator follows the finger at half speed, so a refresh takes a deliberate pull.
const RESISTANCE = 0.5;
const TRIGGER_DISTANCE = 64; // indicator travel that triggers a refresh on release
const MAX_DISTANCE = 96;
const DECIDE_DISTANCE = 8; // finger travel before the gesture counts as a pull or not
const MIN_SPIN_MS = 500; // a fast refresh still shows that something happened
const FAILED_MS = 3000;

type Phase = 'idle' | 'pulling' | 'ready' | 'refreshing' | 'failed';

/** Whether the page, and everything between the touched element and the root, is at its top. */
function isAtTop(target: Element, root: Element) {
  if (window.scrollY > 0) return false;
  for (let el: Element | null = target; el; el = el.parentElement) {
    if (el.scrollTop > 0) return false;
    if (el === root) break;
  }
  return true;
}

/**
 * Pull down to refresh, by touch only, as in Event Manager (DAN-138). Overscroll is off
 * (index.css), so browsers do not offer their own.
 *
 * Only on the splitter list and a splitter: refreshing a form would lose what was typed. Dialogs
 * are portaled to the body, outside this element, so pulling inside one does nothing here.
 */
export function PullToRefresh({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);
  const onHome = useMatch('/') !== null;
  const onSplitter = useMatch('/s/:id') !== null;
  const enabled = onHome || onSplitter;
  const [phase, setPhase] = useState<Phase>('idle');

  useEffect(() => {
    const root = rootRef.current;
    const indicator = indicatorRef.current;
    if (!root || !indicator || !enabled) return;

    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let distance = 0;
    let busy = false;
    let failedTimer: number | undefined;

    // Written straight to the element: rendering on every touchmove would be wasteful.
    const moveTo = (value: number, animate: boolean) => {
      distance = value;
      indicator.style.transition = animate
        ? 'transform 0.2s ease-out, opacity 0.2s ease-out'
        : 'none';
      indicator.style.transform = `translateY(${value}px)`;
      indicator.style.opacity = String(Math.min(value / (TRIGGER_DISTANCE / 2), 1));
      indicator.style.setProperty(
        '--pull-turn',
        `${Math.min(value / TRIGGER_DISTANCE, 1) * 180}deg`,
      );
    };

    const hide = () => {
      moveTo(0, true);
      setPhase('idle');
    };

    const refresh = async () => {
      busy = true;
      setPhase('refreshing');
      moveTo(TRIGGER_DISTANCE, true);
      try {
        await Promise.all([
          refreshApp(),
          new Promise((resolve) => setTimeout(resolve, MIN_SPIN_MS)),
        ]);
        hide();
      } catch {
        setPhase('failed');
        failedTimer = window.setTimeout(hide, FAILED_MS);
      } finally {
        busy = false;
      }
    };

    const cancel = () => {
      start = null;
      if (pulling) {
        pulling = false;
        hide();
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        cancel();
        return;
      }
      const target = e.target as Element;
      if (busy || target.closest('input, textarea') || !isAtTop(target, root)) return;
      const touch = e.touches[0];
      start = { x: touch.clientX, y: touch.clientY };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!start) return;
      const touch = e.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;

      if (!pulling) {
        const down = dy > 0 && dy > Math.abs(dx);
        // iOS lets a page take over the gesture only from its first move, or the pane bounces.
        if (down && e.cancelable) e.preventDefault();
        if (Math.hypot(dx, dy) < DECIDE_DISTANCE) return;
        if (!down) {
          start = null;
          return;
        }
        pulling = true;
        window.clearTimeout(failedTimer);
      }

      if (e.cancelable) e.preventDefault();
      moveTo(Math.min(Math.max(dy, 0) * RESISTANCE, MAX_DISTANCE), false);
      setPhase(distance >= TRIGGER_DISTANCE ? 'ready' : 'pulling');
    };

    const onTouchEnd = () => {
      if (pulling && distance >= TRIGGER_DISTANCE) {
        start = null;
        pulling = false;
        void refresh();
      } else {
        cancel();
      }
    };

    root.addEventListener('touchstart', onTouchStart, { passive: true });
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('touchend', onTouchEnd, { passive: true });
    root.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      window.clearTimeout(failedTimer);
      root.removeEventListener('touchstart', onTouchStart);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('touchend', onTouchEnd);
      root.removeEventListener('touchcancel', cancel);
    };
  }, [enabled]);

  return (
    <div ref={rootRef}>
      {children}
      <div
        ref={indicatorRef}
        role="status"
        className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)+0.5rem)] z-40 flex justify-center opacity-0"
      >
        <div
          className={`glass-strong flex h-10 min-w-10 items-center justify-center rounded-full ${
            phase === 'pulling' ? 'text-muted-foreground' : 'text-primary'
          }`}
        >
          {phase === 'failed' ? (
            <span className="px-4 text-sm text-foreground">
              Couldn't refresh. Check your connection.
            </span>
          ) : phase === 'refreshing' ? (
            <>
              <svg viewBox="0 0 24 24" className="h-5 w-5 animate-spin" fill="none" aria-hidden>
                <path d="M21 12a9 9 0 1 1-6.2-8.6" stroke="currentColor" strokeWidth="2" />
              </svg>
              <span className="sr-only">Refreshing</span>
            </>
          ) : (
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 rotate-(--pull-turn)"
              fill="none"
              aria-hidden
            >
              <path d="M12 5v14M6 13l6 6 6-6" stroke="currentColor" strokeWidth="2" />
            </svg>
          )}
        </div>
      </div>
    </div>
  );
}

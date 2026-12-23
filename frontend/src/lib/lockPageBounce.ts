/** Whether anything from the touched element up can still scroll the way the finger moves. */
function canScroll(target: Element, dx: number, dy: number) {
  const vertical = Math.abs(dy) >= Math.abs(dx);
  for (let el: Element | null = target; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    const overflow = vertical ? style.overflowY : style.overflowX;
    if (el !== document.scrollingElement && overflow !== 'auto' && overflow !== 'scroll') continue;
    const position = vertical ? el.scrollTop : el.scrollLeft;
    const room = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
    // Moving the finger up or left scrolls forward. One pixel of slack for fractional sizes.
    if ((vertical ? dy : dx) < 0 ? room - position > 1 : position > 1) return true;
  }
  return false;
}

/**
 * Stops iOS from dragging the whole page off the screen when there is nothing to scroll under the
 * finger, mostly in the Home Screen app; `overscroll-behavior` alone does not cover pages that fit
 * the screen. Same as Event Manager (DAN-138).
 */
export function lockPageBounce() {
  let start: { x: number; y: number } | null = null;
  let locked: boolean | null = null; // null until the first move shows the direction

  const onTouchStart = (e: TouchEvent) => {
    // Leave pinches, moving around a zoomed-in page, and sliders to the browser.
    const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
    const touch = e.touches[0];
    const slider = (e.target as Element).closest('input[type="range"]');
    start =
      e.touches.length === 1 && !zoomed && !slider ? { x: touch.clientX, y: touch.clientY } : null;
    locked = null;
  };

  const onTouchMove = (e: TouchEvent) => {
    if (!start) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (locked === null) {
      if (!dx && !dy) return;
      locked = !canScroll(e.target as Element, dx, dy);
    }
    if (locked && e.cancelable) e.preventDefault();
  };

  document.addEventListener('touchstart', onTouchStart, { passive: true });
  // iOS lets a page stop the bounce only from the first move on, so this cannot be passive.
  document.addEventListener('touchmove', onTouchMove, { passive: false });
}

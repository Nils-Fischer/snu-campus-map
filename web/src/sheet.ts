/* Bottom sheet for phones, after the iOS Maps sheet.
   The sheet is one fixed element as tall as the large detent. We move it with translateY:
   y = 0 is the large detent, larger y shows less of it.
   - Elements with [data-sheet-handle] drag the sheet (Pointer Events, any input).
   - Elements with [data-sheet-scroll] scroll at the large detent. Below it, or when the
     content is at its top and the finger moves down, a touch drags the sheet instead.
   - Release projects the momentum forward, picks the nearest detent, and hands the finger's
     velocity to a spring. A new touch stops the spring where it is. */

export type Detent = "collapsed" | "medium" | "large";
const ORDER: Detent[] = ["large", "medium", "collapsed"];

type Options = {
  /** Called on every frame with the visible height of the sheet, in px. */
  onMove?: (visible: number) => void;
  /** Called when the sheet settles on a detent or the target changes. */
  onDetent?: (detent: Detent) => void;
};

/** Where a flick would come to rest, with iOS scroll deceleration. */
function project(velocity: number, rate = 0.995) {
  return ((velocity / 1000) * rate) / (1 - rate);
}

/** Resistance past an edge: the further out, the less the sheet follows. */
function rubberband(overshoot: number, dimension: number, c = 0.55) {
  const sign = Math.sign(overshoot);
  const x = Math.abs(overshoot);
  return (sign * (x * dimension * c)) / (dimension + c * x);
}

export class Sheet {
  readonly el: HTMLElement;
  detent: Detent = "collapsed";
  private enabled = false;
  private y = 0;
  private v = 0;
  private height = 0;
  private stops: Record<Detent, number> = { large: 0, medium: 0, collapsed: 0 };
  private frame = 0;
  private target = 0;
  private damping = 1;
  private response = 0.38;
  private last = 0;
  private samples: { t: number; y: number }[] = [];
  private drag: { start: number; from: number; id: number | null } | null = null;
  private opts: Options;
  private safeBottom: HTMLElement;
  private events = new AbortController();
  private reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  private mql = matchMedia("(max-width: 760px)");
  /** Re-measure when the header that sets the collapsed height changes size (fonts, text). */
  private resize = new ResizeObserver(() => this.layout());
  private observed: Element | null = null;

  constructor(el: HTMLElement, opts: Options = {}) {
    this.el = el;
    this.opts = opts;
    this.safeBottom = document.createElement("div");
    this.safeBottom.style.cssText =
      "position:fixed;visibility:hidden;pointer-events:none;height:env(safe-area-inset-bottom)";
    document.body.append(this.safeBottom);

    const { signal } = this.events;
    el.addEventListener("pointerdown", this.onPointerDown, { signal });
    el.addEventListener("touchstart", this.onTouchStart, { signal, passive: true });
    el.addEventListener("touchmove", this.onTouchMove, { signal, passive: false });
    el.addEventListener("touchend", this.onTouchEnd, { signal });
    el.addEventListener("touchcancel", this.onTouchEnd, { signal });
    el.addEventListener("wheel", this.onWheel, { signal, passive: true });
    // A drag that started on a button must not also press it.
    el.addEventListener(
      "click",
      (e) => {
        if (this.suppressClick) {
          e.preventDefault();
          e.stopPropagation();
          this.suppressClick = false;
        }
      },
      { capture: true, signal },
    );
    this.mql.addEventListener("change", () => this.layout(), { signal });
    addEventListener("resize", () => this.layout(), { signal });
    this.layout();
  }

  destroy() {
    this.events.abort();
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.safeBottom.remove();
  }

  get isMobile() {
    return this.enabled;
  }

  /** Visible height of the sheet when it rests on `detent`. */
  visibleAt(detent: Detent = this.detent) {
    return this.height - this.stops[detent];
  }

  /** Recompute detents, for example after a resize or a view change. */
  layout() {
    const mobile = this.mql.matches;
    if (!mobile) {
      if (this.enabled) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.el.style.transform = "";
        this.el.classList.remove("is-large");
        this.el.removeAttribute("data-detent");
      }
      this.enabled = false;
      this.opts.onMove?.(0);
      return;
    }
    this.enabled = true;
    this.height = this.el.offsetHeight;
    const peek = this.peekHeight();
    const large = 0;
    const collapsed = Math.max(0, this.height - peek);
    const medium = Math.min(collapsed - 40, Math.max(large + 80, this.height - innerHeight * 0.5));
    this.stops = { large, medium: Math.max(large, medium), collapsed };
    if (!this.frame && !this.drag) this.set(this.stops[this.detent]);
    else this.target = this.stops[this.detent];
    this.el.dataset.detent = this.detent;
  }

  /** The collapsed sheet shows the grabber and the header of the current view. */
  private peekHeight() {
    const view = [...this.el.querySelectorAll<HTMLElement>(".view")].find((v) => !v.hidden);
    const head = view?.querySelector<HTMLElement>("[data-sheet-peek]");
    if (!head) return 120;
    if (head !== this.observed) {
      if (this.observed) this.resize.unobserve(this.observed);
      this.resize.observe(head);
      this.observed = head;
    }
    const top = this.el.getBoundingClientRect().top;
    return Math.round(head.getBoundingClientRect().bottom - top + this.safeBottom.offsetHeight);
  }

  /** Move to a detent. Programmatic moves never bounce. */
  snap(detent: Detent, velocity = 0) {
    if (!this.enabled) {
      this.detent = detent;
      return;
    }
    this.setDetent(detent);
    this.animate(this.stops[detent], velocity, velocity && Math.abs(velocity) > 600 ? 0.86 : 1);
  }

  private setDetent(detent: Detent) {
    const changed = detent !== this.detent;
    this.detent = detent;
    this.el.dataset.detent = detent;
    this.el.classList.toggle("is-large", detent === "large");
    if (changed) this.opts.onDetent?.(detent);
  }

  private set(y: number) {
    this.y = y;
    this.el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    this.opts.onMove?.(this.height - y);
  }

  // ---------- spring ----------
  private animate(target: number, velocity: number, damping: number) {
    this.target = target;
    this.v = velocity;
    this.damping = damping;
    if (this.reducedMotion.matches) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.set(target);
      return;
    }
    if (!this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.step);
    }
  }

  private step = (now: number) => {
    // Damping ratio and response, as in SwiftUI: k = (2π / response)², c = 4πζ / response.
    const k = ((2 * Math.PI) / this.response) ** 2;
    const c = (4 * Math.PI * this.damping) / this.response;
    let dt = Math.min(0.064, (now - this.last) / 1000);
    this.last = now;
    let y = this.y;
    let v = this.v;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      v += (-k * (y - this.target) - c * v) * h;
      y += v * h;
      dt -= h;
    }
    this.v = v;
    if (Math.abs(v) < 2 && Math.abs(y - this.target) < 0.5) {
      this.frame = 0;
      this.set(this.target);
      return;
    }
    this.set(y);
    this.frame = requestAnimationFrame(this.step);
  };

  // ---------- drag ----------
  private suppressClick = false;
  private pending: { x: number; y: number; id: number } | null = null;

  private begin(clientY: number, id: number | null) {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.v = 0;
    this.drag = { start: clientY, from: this.y, id };
    this.samples = [{ t: performance.now(), y: this.y }];
    this.el.classList.add("is-dragging");
  }

  private move(clientY: number) {
    if (!this.drag) return;
    let y = this.drag.from + clientY - this.drag.start;
    const top = this.stops.large;
    const bottom = this.stops.collapsed;
    if (y < top) y = top + rubberband(y - top, this.height);
    else if (y > bottom) y = bottom + rubberband(y - bottom, this.height);
    this.set(y);
    const t = performance.now();
    this.samples.push({ t, y });
    while (this.samples.length > 2 && t - this.samples[0].t > 100) this.samples.shift();
  }

  private end() {
    if (!this.drag) return;
    this.drag = null;
    this.el.classList.remove("is-dragging");
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dt = (last.t - first.t) / 1000;
    // A finger that stopped before lifting carries no velocity.
    const idle = performance.now() - last.t > 60;
    const velocity = dt > 0 && !idle ? (last.y - first.y) / dt : 0;
    const projected = this.y + project(velocity);
    let next = ORDER.reduce((best, d) =>
      Math.abs(this.stops[d] - projected) < Math.abs(this.stops[best] - projected) ? d : best,
    );
    // A clear flick always moves at least one detent in its direction.
    if (next === this.detent && Math.abs(velocity) > 400) {
      const i = ORDER.indexOf(this.detent) + Math.sign(velocity);
      next = ORDER[Math.max(0, Math.min(ORDER.length - 1, i))];
    }
    this.setDetent(next);
    this.animate(this.stops[next], velocity, Math.abs(velocity) > 600 ? 0.86 : 1);
  }

  private onPointerDown = (e: PointerEvent) => {
    if (!this.enabled || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (!target.closest("[data-sheet-handle]")) return;
    // Touches on the scroll area go through the touch handlers instead.
    this.pending = { x: e.clientX, y: e.clientY, id: e.pointerId };
    // Interrupt a moving sheet on contact, so it stops under the finger.
    if (this.frame) {
      this.begin(e.clientY, e.pointerId);
      // The touch caught the sheet; it should not also press what is under it.
      this.suppressClick = true;
    }
    const { signal } = this.events;
    addEventListener("pointermove", this.onPointerMove, { signal });
    addEventListener("pointerup", this.onPointerUp, { signal });
    addEventListener("pointercancel", this.onPointerUp, { signal });
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.pending || e.pointerId !== this.pending.id) return;
    if (!this.drag) {
      const dy = e.clientY - this.pending.y;
      const dx = e.clientX - this.pending.x;
      if (Math.abs(dy) < 6 || Math.abs(dx) > Math.abs(dy)) {
        if (Math.abs(dx) > 10) this.onPointerUp(e);
        return;
      }
      this.begin(this.pending.y, e.pointerId);
      // Blur a focused field: dragging the sheet means the person is done typing.
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
    this.suppressClick = true;
    this.move(e.clientY);
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.pending && e.pointerId !== this.pending.id) return;
    this.pending = null;
    removeEventListener("pointermove", this.onPointerMove);
    removeEventListener("pointerup", this.onPointerUp);
    removeEventListener("pointercancel", this.onPointerUp);
    if (this.drag) this.end();
    // Clear the flag after the click, if any, has been dispatched.
    setTimeout(() => (this.suppressClick = false), 0);
  };

  // Touch on the scroll area: scroll, or drag the sheet.
  private touch: {
    x: number;
    y: number;
    scroller: HTMLElement;
    mode: "?" | "sheet" | "native";
  } | null = null;

  private onTouchStart = (e: TouchEvent) => {
    if (!this.enabled || e.touches.length !== 1) {
      this.touch = null;
      return;
    }
    const scroller = (e.target as HTMLElement).closest<HTMLElement>("[data-sheet-scroll]");
    if (!scroller) return;
    const t = e.touches[0];
    this.touch = { x: t.clientX, y: t.clientY, scroller, mode: "?" };
    if (this.frame) {
      this.touch.mode = "sheet";
      this.begin(t.clientY, null);
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    const s = this.touch;
    if (!s || e.touches.length !== 1) return;
    const t = e.touches[0];
    if (s.mode === "?") {
      const dy = t.clientY - s.y;
      const dx = t.clientX - s.x;
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      if (Math.abs(dx) > Math.abs(dy) || (e.target as HTMLElement).closest("textarea")) {
        s.mode = "native";
        return;
      }
      const atTop = s.scroller.scrollTop <= 0;
      if (this.detent !== "large" || (atTop && dy > 0)) {
        s.mode = "sheet";
        this.begin(s.y, null);
      } else {
        s.mode = "native";
        return;
      }
    }
    if (s.mode !== "sheet") return;
    if (e.cancelable) e.preventDefault();
    this.move(t.clientY);
  };

  private onTouchEnd = () => {
    if (this.touch?.mode === "sheet") this.end();
    this.touch = null;
  };

  /** A wheel or trackpad scroll on a short sheet first expands it, as on iOS. */
  private onWheel = (e: WheelEvent) => {
    if (!this.enabled || this.drag) return;
    if (!(e.target as HTMLElement).closest("[data-sheet-scroll]")) return;
    if (this.detent !== "large" && e.deltaY > 4) this.snap("large");
  };

  /** Keyboard and tap control for the grabber. */
  nudge(direction: 1 | -1) {
    const i = ORDER.indexOf(this.detent) - direction;
    this.snap(ORDER[Math.max(0, Math.min(ORDER.length - 1, i))]);
  }
}

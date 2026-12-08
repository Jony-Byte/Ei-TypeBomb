import { navigationWidth } from "./page-snapshot";
import { animateSlideEntrance, beginNativeSlideCursor, endNativeSlideCursor } from "./slide-cursor";
import { getSlideMotion, prefersReducedMotion, slideFrames } from "./slide-motion";
import type { NavigationDirection } from "./Navigation";

export type NavigationSlide = {
    commit: (viewport: HTMLElement | null) => void;
    cancel: () => void;
};

// Native view transitions belong to the document, not to individual layouts.
let active: NavigationSlide | undefined;
const outgoingName = "etb-navigation-outgoing";
const incomingName = "etb-navigation-incoming";
const captureTimeout = 2000;

export function startNavigationSlide(
    viewport: HTMLElement,
    direction: NavigationDirection,
    navigate: () => void,
): NavigationSlide {
    active?.cancel();
    const root = document.documentElement;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let target = viewport;
    let native: ViewTransition | undefined;
    let entrance: Animation | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resolveCommit: (() => void) | undefined;
    let committed = false;
    let cancelled = false;
    let started = false;
    let nativeAvailable = false;

    function navigateOnce() {
        if (started || cancelled) return;
        started = true;
        navigate();
    }

    function setWidth(phase: "old" | "new", node: HTMLElement) {
        const width = navigationWidth(node);
        if (width > 0) root.style.setProperty(`--etb-navigation-${phase}-width`, `${width}px`);
    }

    function releaseNative() {
        if (active !== session || !nativeAvailable) return;
        nativeAvailable = false;
        clearTimeout(timer);
        target.style.removeProperty("view-transition-name");
        delete root.dataset.etbNavigation;
        root.style.removeProperty("--etb-navigation-old-width");
        root.style.removeProperty("--etb-navigation-new-width");
        endNativeSlideCursor();
    }

    function cleanup() {
        clearTimeout(timer);
        resolveCommit?.();
        releaseNative();
        motion.removeEventListener("change", onMotion);
        // A stale finished promise must never clear a newer slide's marker.
        if (active === session) {
            delete target.dataset.navigationSlideActive;
            active = undefined;
        }
    }

    function cancel() {
        if (cancelled) return;
        cancelled = true;
        native?.skipTransition();
        entrance?.cancel();
        cleanup();
    }

    function onMotion() {
        if (!motion.matches) return;
        // A preference change must not swallow the requested navigation.
        native?.skipTransition();
        entrance?.cancel();
        navigateOnce();
        cleanup();
    }

    function commit(destination: HTMLElement | null) {
        if (cancelled || committed || active !== session) return;
        committed = true;
        clearTimeout(timer);
        if (!destination || prefersReducedMotion()) {
            native?.skipTransition();
            cleanup();
            return;
        }
        if (nativeAvailable && native) {
            if (target !== destination) target.style.removeProperty("view-transition-name");
            target = destination;
            target.style.viewTransitionName = incomingName;
            setWidth("new", target);
            target.dataset.navigationSlideActive = "native";
            beginNativeSlideCursor();
            resolveCommit?.();
            return;
        }

        target = destination;
        playEntrance();
    }

    function playEntrance() {
        // Browsers without snapshots (or a slow/failed capture) use the same
        // directional entrance; no application DOM is copied.
        const content = target.firstElementChild;
        const width = navigationWidth(target);
        if (!(content instanceof HTMLElement) || !width || typeof content.animate !== "function") {
            cleanup();
            return;
        }
        const { timing, offset } = getSlideMotion();
        target.dataset.navigationSlideActive = "fallback";
        entrance = animateSlideEntrance(
            content,
            slideFrames(direction === "push" ? "push-in" : "under-in", width, offset),
            timing,
        );
        void entrance.finished.then(cleanup, cleanup);
    }

    const session: NavigationSlide = { commit, cancel };
    active = session;
    if (motion.matches) {
        navigateOnce();
        cleanup();
        return session;
    }
    motion.addEventListener("change", onMotion);

    if (typeof document.startViewTransition === "function") {
        nativeAvailable = true;
        target.style.viewTransitionName = outgoingName;
        setWidth("old", target);
        root.dataset.etbNavigation = direction;
        try {
            native = document.startViewTransition(async () => {
                if (cancelled) return;
                if (committed || !nativeAvailable) {
                    navigateOnce();
                    return;
                }
                const done = new Promise<void>(resolve => { resolveCommit = resolve; });
                timer = setTimeout(() => {
                    // Bound the browser's rendering freeze. The route can
                    // still commit later and use the shared entrance fallback.
                    native?.skipTransition();
                    releaseNative();
                    resolveCommit?.();
                }, captureTimeout);
                navigateOnce();
                if (!committed) await done;
            });
            void native.ready.catch(() => {
                if (active !== session || !nativeAvailable) return;
                releaseNative();
                resolveCommit?.();
                if (committed) {
                    if (prefersReducedMotion()) cleanup();
                    else playEntrance();
                }
            });
            void native.finished.then(() => {
                if (committed && !entrance) cleanup();
                else releaseNative();
            }, () => {
                if (committed && !entrance) cleanup();
                else releaseNative();
            });
            return session;
        } catch {
            releaseNative();
        }
    }

    navigateOnce();
    return session;
}

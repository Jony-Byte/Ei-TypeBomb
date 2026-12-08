"use client";

import { getProfileUsername, getRoomSubroute } from "@/lib/room/urls";
import { getRoomListNavigationItems } from "@/lib/room/list-navigation";

import { Component, createContext, useContext, type ReactNode, type RefObject } from "react";
import { capturePageMorph, type PageMorph } from "./page-morph";
import { startNavigationSlide, type NavigationSlide } from "./navigation-slide";
import { getNavigationViewport } from "./page-snapshot";
import { prefersReducedMotion } from "./slide-motion";
import { centerRoomListCard, type RoomListSelection } from "@/lib/room/list-return";
import type { NavigationDirection } from "./Navigation";

type Entry = {
    id: number;
    path: string;
    kind: "list" | "detail" | "editor" | null;
    roomKey?: string;
    top: number;
    previous?: Entry;
    // A room visit keeps its own selection even if the list entry is reused.
    selectedRoom?: RoomListSelection;
    selection?: RoomListSelection;
    returnSelection?: RoomListSelection;
    editedRoom?: { id: string; path: string };
};

type Request = {
    path: string;
    direction: NavigationDirection;
    from: Entry;
    history?: Entry;
    selection?: RoomListSelection;
    center?: boolean;
    source?: HTMLElement;
    slide?: boolean;
};

type Visual =
    | { kind: "slide" }
    | { kind: "morph"; animation: PageMorph };

type Commit = { request: Request; visual?: Visual };

const historyKey = "etbRoomEntry";
const listPaths = new Set(getRoomListNavigationItems(true).map(({ url }) => url));
const normalize = (path: string) => path.replace(/\/+$/, "") || "/";
const isEditor = (path: string) => getRoomSubroute(path) === "edit";

type Props = {
    pathname: string | null;
    viewport: RefObject<HTMLDivElement | null>;
    push: (href: string, options: { scroll: false }) => void;
    back: () => void;
    replace: (href: string, options: { scroll: false }) => void;
    refresh: () => void;
    children: ReactNode;
};

const RoomNavigationContext = createContext<RoomNavigation | null>(null);
export const useRoomNavigation = () => useContext(RoomNavigationContext);

function morphTarget(root: HTMLElement, key?: string) {
    return Array.from(root.querySelectorAll<HTMLElement>("[data-navigation-morph-target]"))
        .find(element => element.dataset.navigationMorphTarget === key);
}

// Only the persistent root participates in room scroll restoration. Nested
// Navigation providers still control the scope of other navigation animations.
export default class RoomNavigation extends Component<Props> {
    private entries = new Map<string, Entry>();
    private current?: Entry;
    private lastListPath = "/";
    private request?: Request;
    private waiting?: Commit;
    private disposeAnimation?: () => void;
    private slide?: { path: string; transition: NavigationSlide };
    private sequence = 0;

    componentDidMount() {
        window.addEventListener("popstate", this.onPopState);
        document.addEventListener("click", this.onLinkClick, true);
    }

    componentWillUnmount() {
        window.removeEventListener("popstate", this.onPopState);
        document.removeEventListener("click", this.onLinkClick, true);
        this.cancel();
    }

    initialize() {
        if (!this.current) this.recordEntry();
    }

    private path() {
        return normalize(this.props.pathname ?? "/");
    }

    private contentViewport() {
        const root = this.props.viewport.current;
        return root && getNavigationViewport(root);
    }

    private recordEntry(request?: Request) {
        const viewport = this.contentViewport();
        const detail = viewport?.querySelector<HTMLElement>("[data-room-detail]");
        const kind = viewport?.querySelector("[data-room-editor]") ? "editor"
            : viewport?.querySelector("[data-room-list]") ? "list"
                : detail ? "detail" : null;
        const entry: Entry = request?.history ?? {
            id: ++this.sequence,
            path: this.path(),
            kind,
            top: 0,
            previous: request?.from,
            selectedRoom: request?.from.kind === "list" ? request.from.selection : undefined,
        };
        entry.kind = kind;
        entry.roomKey = detail?.dataset.navigationMorphTarget;
        if (kind === "list") entry.returnSelection = request?.selection;
        if (kind === "list" && listPaths.has(entry.path)) this.lastListPath = entry.path;
        this.current = entry;
        // App Router keeps its own state on the entry. The browser must leave
        // scroll restoration for room entries to the commit below.
        window.history.scrollRestoration = kind ? "manual" : "auto";
        if (!kind) return;
        const key = `${performance.timeOrigin}:${entry.id}`;
        this.entries.set(key, entry);
        window.history.replaceState({ ...window.history.state, [historyKey]: key }, "");
    }

    rememberSelection = (selection: RoomListSelection) => {
        if (this.current?.kind === "list") this.current.selection = selection;
    };

    listReturn = (path: string) => {
        const normalized = normalize(path);
        if (this.request?.path === normalized) return this.request.selection;
        return this.current?.path === normalized ? this.current.returnSelection : undefined;
    };

    listBackPath = (path: string | null) => {
        const entry = this.request?.path === normalize(path ?? "/")
            ? this.request.history ?? this.request.from
            : this.current;
        for (let previous = entry; previous?.kind; previous = previous.previous) {
            if (previous.kind === "list") return previous.path;
        }
        return this.lastListPath;
    };

    private clearVisual() {
        this.disposeAnimation?.();
        this.disposeAnimation = undefined;
    }

    private cancel(preserveSlide = false) {
        this.request = undefined;
        this.waiting = undefined;
        this.clearVisual();
        if (!preserveSlide) {
            this.slide?.transition.cancel();
            this.slide = undefined;
        }
    }

    private isSlide(request: Request) {
        return request.slide || request.from.kind === "editor" || isEditor(request.path);
    }

    private startSlide(path: string, direction: NavigationDirection, navigate: () => void) {
        const viewport = this.contentViewport();
        if (!viewport) {
            navigate();
            return;
        }
        this.slide = { path, transition: startNavigationSlide(viewport, direction, navigate) };
    }

    private backToPrevious() {
        const from = this.current;
        const previous = from?.previous;
        this.cancel();
        if (from && previous && (from.kind === "editor" || previous.kind === "editor" ||
            getProfileUsername(from.path.slice(1)) !== null)) {
            const path = previous.kind === "detail" && from.editedRoom?.id === previous.roomKey
                ? from.editedRoom?.path ?? previous.path
                : previous.path;
            this.startSlide(path, "pop", this.props.back);
        } else this.props.back();
    }

    private onLinkClick = (event: MouseEvent) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey
            || !(event.target instanceof Element)) return;
        const link = event.target.closest<HTMLAnchorElement>("a[href]");
        if (link && !link.download && (!link.target || link.target === "_self")
            && normalize(link.pathname) !== this.current?.path) this.cancel();
    };

    rememberEditorRoomPath = (id: string, path: string) => {
        if (this.current?.kind === "editor") this.current.editedRoom = { id, path };
    };

    private onPopState = (event: PopStateEvent) => {
        const from = this.current;
        const path = normalize(window.location.pathname);
        const history = this.entries.get(event.state?.[historyKey]);
        const renamedPath = from?.kind === "editor" && history?.kind === "detail" &&
            from.editedRoom?.id === history.roomKey ? from.editedRoom?.path : undefined;
        this.cancel(Boolean(this.slide && (this.slide.path === path || this.slide.path === renamedPath)));
        if (!from || history === from) {
            this.cancel();
            return;
        }
        from.top = window.scrollY;
        if (!history?.kind || history.path !== path) {
            this.cancel();
            return;
        }
        // Browser and in-app back both traverse the previous entry. If it
        // represents the renamed room, replace that entry with its saved link.
        const edited = from.kind === "editor" ? from.editedRoom : undefined;
        if (edited && history.kind === "detail" && history.roomKey === edited.id &&
            path !== edited.path) {
            history.path = edited.path;
            this.request = { path: edited.path, from, history, direction: "pop" };
            const replace = () => this.props.replace(edited.path + window.location.search, { scroll: false });
            if (this.slide) replace();
            else this.startSlide(edited.path, "pop", replace);
            return;
        }
        const center = history.kind === "list" && from.previous === history && !!from.selectedRoom?.roomId;
        this.request = {
            path, from, history, center,
            direction: from.id > history.id ? "pop" : "push",
            slide: getProfileUsername(from.path.slice(1)) !== null && history.kind === "detail",
            selection: history.kind === "list"
                ? center ? from.selectedRoom : history.selection ?? history.returnSelection
                : undefined,
        };
        if (this.isSlide(this.request) && !this.slide) {
            // A browser history action already changed the URL. Capture before
            // React commits the destination; in-app back captures even earlier.
            this.startSlide(path, this.request.direction, () => {});
        }
    };

    navigate = (target: string, direction: NavigationDirection, source?: HTMLElement) => {
        const from = this.current;
        const url = new URL(target, window.location.href);
        const path = normalize(url.pathname);
        if (!from || url.origin !== window.location.origin || path === from.path) return false;
        if (direction === "pop" && from.previous?.path === path && normalize(window.location.pathname) === from.path) {
            this.backToPrevious();
            return true;
        }
        const opensProfile = from.kind === "detail" && getProfileUsername(path.slice(1)) !== null;
        if (!source && !isEditor(path) && !opensProfile) return false;

        this.cancel();
        // A direct detail visit has no previous feed history entry.
        const key = direction === "pop" && listPaths.has(path) ? source?.dataset.navigationMorphTarget : undefined;
        this.request = {
            path, from, direction: opensProfile ? "push" : direction, source,
            slide: opensProfile,
            selection: key ? { roomId: key, keyword: "", scrollTop: 0 } : undefined,
            center: Boolean(key),
        };
        try {
            const push = () => this.props.push(target, { scroll: false });
            if (this.isSlide(this.request)) this.startSlide(path, this.request.direction, push);
            else push();
        } catch (error) {
            this.cancel();
            throw error;
        }
        return true;
    };

    editorBack = () => {
        // A directly opened editor may not have a tracked previous entry.
        // After a rename, return to its saved detail rather than an old alias.
        const from = this.current;
        if (from?.kind === "editor" && !from.previous && from.editedRoom) {
            const path = from.editedRoom.path;
            this.cancel();
            this.request = { path, from, direction: "pop" };
            this.startSlide(path, "pop", () => this.props.replace(path, { scroll: false }));
            return;
        }
        this.backToPrevious();
    };

    getSnapshotBeforeUpdate(previous: Props): Commit | null {
        if (previous.pathname === this.props.pathname) return null;
        this.clearVisual();
        this.waiting = undefined;
        const request = this.request;
        if (this.current && !request?.history) this.current.top = window.scrollY;
        if (!request) return null;
        return { request, visual: this.capture(request) };
    }

    private capture(request: Request): Visual | undefined {
        const viewport = this.contentViewport();
        if (!viewport || request.path !== this.path()) return;
        // The shared slide engine already captured the old page before
        // navigation. Only morphs need their own pre-commit DOM snapshot.
        if (this.isSlide(request)) {
            return { kind: "slide" };
        }
        if (prefersReducedMotion() || !viewport.hasAttribute("data-room-browse")) return;
        const key = request.from.kind === "list"
            ? request.history?.selectedRoom?.roomId
            : request.center ? request.from.roomKey : undefined;
        const source = request.source ?? morphTarget(viewport, key);
        if (!source || !viewport.contains(source)) return;
        const animation = capturePageMorph(viewport, source);
        if (animation) return { kind: "morph", animation };
    }

    componentDidUpdate(previous: Props, _state: unknown, commit: Commit | null) {
        if (previous.pathname === this.props.pathname) return;
        this.request = undefined;
        const request = commit?.request;
        const matches = request?.path === this.path();
        this.recordEntry(matches ? request : undefined);
        // Route-handler revalidation expires server data, not the browser's
        // Router Cache. Refresh the list after leaving the old editor URL.
        if (commit?.request.from.editedRoom && this.current?.kind === "list") {
            this.props.refresh();
        }
        if (!matches) {
            this.slide?.transition.cancel();
            this.slide = undefined;
        }
        if (!commit) return;

        if (matches && this.current?.kind === "list" && request?.selection) {
            this.waiting = commit;
            const viewport = this.contentViewport();
            const list = viewport?.querySelector<HTMLElement>("[data-room-list]");
            if (list?.dataset.roomList === "ready") this.listReady();
            else if (commit.visual?.kind === "slide") this.waitForSlideList();
            return;
        }

        // Scroll also on reduced motion and when a redirect prevents capture.
        window.scrollTo({ top: matches ? request?.history?.top ?? 0 : 0, behavior: "instant" });
        if (matches) this.play(commit);
    }

    private waitForSlideList() {
        // Do not cover the new page with a DOM snapshot while viewer controls
        // load. Resolve the scroll once, even if the viewer is slow.
        const timeout = window.setTimeout(() => {
            if (!this.waiting) return;
            this.listReady();
        }, 1500);
        this.disposeAnimation = () => window.clearTimeout(timeout);
    }

    listReady = () => {
        const commit = this.waiting;
        const viewport = this.contentViewport();
        if (!commit || !viewport || this.path() !== commit.request.path) return;
        this.waiting = undefined;
        const { selection, center, history } = commit.request;
        const card = center && Array.from(viewport.querySelectorAll<HTMLElement>("[data-room-list-card]"))
            .find(element => element.dataset.roomListCard === selection?.roomId);
        if (card) centerRoomListCard(card);
        else window.scrollTo({ top: history?.top ?? selection?.scrollTop ?? 0, behavior: "instant" });
        this.play(commit);
    };

    private play({ request, visual }: Commit) {
        this.clearVisual();
        const viewport = this.contentViewport();
        if (!visual) return;
        if (visual.kind === "slide") {
            if (this.slide?.path === request.path) {
                this.slide.transition.commit(viewport);
            }
            return;
        }
        if (!viewport || prefersReducedMotion()) return;
        const { animation } = visual;
        const finish = () => {
            if (this.disposeAnimation === animation.dispose) this.clearVisual();
        };
        this.disposeAnimation = animation.dispose;
        const target = morphTarget(viewport, animation.key);
        if (target) animation.play(viewport, target, finish);
        else finish();
    }

    render() {
        return <RoomNavigationContext.Provider value={this}>{this.props.children}</RoomNavigationContext.Provider>;
    }
}

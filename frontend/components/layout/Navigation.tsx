"use client";

import { usePathname, useRouter } from "next/navigation";
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useRef,
    type ReactNode,
} from "react";
import "./navigation.css";
import { startNavigationSlide, type NavigationSlide } from "./navigation-slide";
import RoomNavigation, { useRoomNavigation } from "./RoomNavigation";
import { getNavigationViewport } from "./page-snapshot";

export type NavigationDirection = "push" | "pop";
export type NavigationTransition = "slide" | "morph";
type NavigationOptions = { transition: "morph"; source: HTMLElement };

type Navigate = (
    href: string,
    direction: NavigationDirection,
    preventDefault: () => void,
    options?: NavigationOptions,
) => void;

type Request = {
    target: string;
    slide: NavigationSlide;
};

const NavigationContext = createContext<Navigate | null>(null);
const RootNavigationContext = createContext<Navigate | null>(null);
const EditorBackContext = createContext<(() => void) | null>(null);

export function useEditorBack() {
    return useContext(EditorBackContext);
}
const normalize = (path: string) => path.replace(/\/+$/, "") || "/";

export function useNavigation(scope: "local" | "root" = "local") {
    const local = useContext(NavigationContext);
    const root = useContext(RootNavigationContext);
    return scope === "root" ? root : (local ?? root);
}

export default function Navigation({
    children,
    root = false,
    roomBrowse = false,
}: {
    children: ReactNode;
    root?: boolean;
    roomBrowse?: boolean;
}) {
    const router = useRouter();
    const pathname = usePathname();
    const viewport = useRef<HTMLDivElement>(null);
    const pending = useRef<Request | null>(null);
    const active = useRef<NavigationSlide | null>(null);
    const rooms = useRoomNavigation();
    const roomRoot = useRef<RoomNavigation>(null);

    function cancel() {
        pending.current = null;
        active.current?.cancel();
        active.current = null;
    }

    const contentViewport = useCallback(() => {
        const node = viewport.current;
        return node && (root ? getNavigationViewport(node) : node);
    }, [root]);

    useEffect(() => {
        // Ordinary sidebar links and browser history are not explicit push/pop.
        function onSidebarClick(event: MouseEvent) {
            if (
                event.button === 0 &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey &&
                event.target instanceof Element &&
                event.target.closest("[data-sidebar-navigation] a")
            )
                cancel();
        }
        function onPopState() {
            cancel();
        }
        window.addEventListener("popstate", onPopState);
        document.addEventListener("click", onSidebarClick, true);
        return () => {
            window.removeEventListener("popstate", onPopState);
            document.removeEventListener("click", onSidebarClick, true);
            cancel();
        };
    }, []);

    useLayoutEffect(() => {
        roomRoot.current?.initialize();
    }, []);

    useLayoutEffect(() => {
        const request = pending.current;
        if (!request || !pathname) return;
        pending.current = null;
        if (normalize(pathname) === request.target) request.slide.commit(contentViewport());
        else request.slide.cancel();
    }, [contentViewport, pathname]);

    const navigate: Navigate = (href, direction, preventDefault, options) => {
        const source = options?.source;
        // The room history coordinator owns scroll restoration and morphs,
        // but invokes the same slide engine as every other route.
        cancel();
        if ((rooms ?? roomRoot.current)?.navigate(href, direction, source)) {
            preventDefault();
            return;
        }
        const node = contentViewport();
        if (!node || options) return;
        const url = new URL(href, window.location.href);
        const target = normalize(url.pathname);
        if (url.origin !== window.location.origin || target === normalize(window.location.pathname)) return;
        const slide = startNavigationSlide(node, direction, () => router.push(href));
        active.current = slide;
        pending.current = { target, slide };
        preventDefault();
    };

    const Context = root ? RootNavigationContext : NavigationContext;
    return (
        <Context.Provider value={navigate}>
            <div
                ref={viewport}
                data-navigation-viewport=""
                data-room-browse={roomBrowse ? "" : undefined}
                className={`min-w-0 w-full overflow-x-clip ${root ? "flex-1 min-h-0" : ""}`}
            >
                <div className={root ? "h-full" : undefined}>
                    {root ? (
                        <RoomNavigation
                            ref={roomRoot}
                            pathname={pathname}
                            viewport={viewport}
                            push={router.push}
                            back={router.back}
                            replace={router.replace}
                            refresh={router.refresh}
                        >
                            <EditorBackContext.Provider
                                value={() => roomRoot.current?.editorBack()}
                            >
                                {children}
                            </EditorBackContext.Provider>
                        </RoomNavigation>
                    ) : (
                        children
                    )}
                </div>
            </div>
        </Context.Provider>
    );
}

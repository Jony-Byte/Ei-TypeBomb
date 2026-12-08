import { expect, test, type Page } from "@playwright/test";
import { getRoomPath, type RoomSubroute } from "../../lib/room/urls";
import { fixtureRoomAddress } from "./room-app/room-address";

type Frame = {
    timestamp: number;
    pathname: string;
    scroll: number;
    overlay: string | null;
    origin: number | null;
    clip: string | null;
    header: number | null;
    sidebar: { x: number; y: number } | null;
    snapshotContainsChrome: boolean;
    insideContentViewport: boolean;
    selectedAboveNeighbor?: boolean;
    slide: { mode: string; old: string; next: string; oldBox: string | null; nextBox: string | null } | null;
};

const feed = "http://127.0.0.1:3102/latest";
const roomPath = (id: number, mode?: RoomSubroute) => getRoomPath(fixtureRoomAddress("room-" + id), mode);
const roomUrl = (id: number, mode?: RoomSubroute) => new URL(roomPath(id, mode), feed).href;
type TransitionWindow = Window & { roomTransitions: { pathname: string; mode: string }[] };

async function openList(page: Page, {
    path = "/latest",
    waitForViewer = () => new Promise<void>(resolve => setTimeout(resolve, 170)),
} = {}) {
    await page.addInitScript(() => {
        const windowWithTransitions = window as unknown as TransitionWindow;
        windowWithTransitions.roomTransitions = [];
        new MutationObserver(records => {
            for (const record of records) {
                if (record.type === "attributes" && record.target instanceof HTMLElement &&
                    record.target.hasAttribute("data-navigation-slide-active")) {
                    windowWithTransitions.roomTransitions.push({ pathname: location.pathname, mode: "slide" });
                }
                for (const node of record.addedNodes) {
                    if (!(node instanceof HTMLElement) || !node.dataset.roomNavigationOverlay) continue;
                    windowWithTransitions.roomTransitions.push({
                        pathname: location.pathname, mode: node.dataset.roomNavigationOverlay,
                    });
                }
            }
        }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-navigation-slide-active"] });
    });
    await page.route("**/api/room-list-viewer", async route => {
        if (route.request().isNavigationRequest()) return route.continue();
        await waitForViewer();
        await route.fulfill({ json: {
            currentUser: { id: "fixture", email: null, displayName: null },
            ownedRoomIds: Array.from({ length: 85 }, (_, i) => "room-" + i),
            savedRoomIds: [],
        } });
    });
    await page.goto(new URL(path, feed).href);
    await expect(page.getByRole("button", { name: "ユーザー", exact: true })).toBeVisible();
}

const card = (page: Page, id: number) => page.locator(`[data-room-list-card="room-${id}"]`);
const overlay = (page: Page) => page.locator("[data-room-navigation-overlay]");
const activeSlide = (page: Page) => page.locator("[data-navigation-slide-active]");

async function sample(page: Page, overlap?: { selected: number; neighbor: number }) {
    await page.evaluate(overlap => {
        const state = window as typeof window & { roomFrames: Frame[]; roomFrameId: number };
        cancelAnimationFrame(state.roomFrameId);
        state.roomFrames = [];
        const slideBox = (name: string) => {
            const { width, height, transform } = getComputedStyle(
                document.documentElement, `::view-transition-group(${name})`,
            );
            // Before capture, the pseudo-element's group has no used dimensions.
            return width.endsWith("px") && height.endsWith("px") ? `${width} x ${height} at ${transform}` : null;
        };
        const frame = (timestamp: number) => {
            const overlay = document.querySelector<HTMLElement>("[data-room-navigation-overlay]");
            const slide = document.querySelector<HTMLElement>("[data-navigation-slide-active]");
            const oldSlide = getComputedStyle(document.documentElement, "::view-transition-old(etb-navigation-outgoing)");
            const newSlide = getComputedStyle(document.documentElement, "::view-transition-new(etb-navigation-incoming)");
            const header = document.querySelector("[data-site-frame] > [data-navigation-header]");
            const sidebar = document.querySelector("[data-sidebar-navigation]")?.getBoundingClientRect();
            const morphLayer = overlay?.dataset.roomNavigationOverlay === "morph" ? overlay.children[1] : undefined;
            let selectedAboveNeighbor: boolean | undefined;
            if (overlap && morphLayer) {
                const surface = (id: number) => document.querySelector<HTMLElement>(
                    `[data-room-list-card="room-${id}"] .room-card-surface`,
                );
                const selected = surface(overlap.selected);
                const neighbor = surface(overlap.neighbor);
                if (selected && neighbor && Number(getComputedStyle(selected).opacity) > 0) {
                    const moving = morphLayer.getBoundingClientRect();
                    const lower = neighbor.getBoundingClientRect();
                    const left = Math.max(moving.left, lower.left);
                    const top = Math.max(moving.top, lower.top);
                    const right = Math.min(moving.right, lower.right, window.innerWidth);
                    const bottom = Math.min(moving.bottom, lower.bottom, window.innerHeight);
                    if (right - left > 8 && bottom - top > 8) {
                        // The surfaces normally pass pointer events to the card links.
                        // Include both surfaces in hit-testing to read their paint order.
                        selected.style.pointerEvents = neighbor.style.pointerEvents = "auto";
                        const hits = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2);
                        selected.style.removeProperty("pointer-events");
                        neighbor.style.removeProperty("pointer-events");
                        if (hits.includes(selected) && hits.includes(neighbor)) {
                            selectedAboveNeighbor = hits.indexOf(selected) < hits.indexOf(neighbor);
                        }
                    }
                }
            }
            state.roomFrames.push({
                timestamp,
                selectedAboveNeighbor,
                pathname: location.pathname,
                scroll: window.scrollY,
                overlay: overlay?.dataset.roomNavigationOverlay ?? null,
                origin: overlay?.children[1]?.getBoundingClientRect().top ?? null,
                clip: overlay && overlay.dataset.roomNavigationOverlay === "morph"
                    ? getComputedStyle(overlay.children[1].firstElementChild!).clipPath
                    : null,
                header: header?.getBoundingClientRect().top ?? null,
                sidebar: sidebar ? { x: sidebar.x, y: sidebar.y } : null,
                snapshotContainsChrome: Boolean(overlay?.querySelector("[data-navigation-header], [data-sidebar-navigation]")),
                insideContentViewport: Boolean(overlay?.parentElement?.matches("[data-navigation-viewport]") || slide?.matches("[data-navigation-viewport]")),
                slide: slide ? {
                    mode: slide.dataset.navigationSlideActive!,
                    old: oldSlide.animationName,
                    next: newSlide.animationName,
                    oldBox: slideBox("etb-navigation-outgoing"),
                    nextBox: slideBox("etb-navigation-incoming"),
                } : null,
            });
            state.roomFrameId = requestAnimationFrame(frame);
        };
        state.roomFrameId = requestAnimationFrame(frame);
    }, overlap);
    return () => page.evaluate(() => {
        const state = window as typeof window & { roomFrames: Frame[]; roomFrameId: number };
        cancelAnimationFrame(state.roomFrameId);
        return state.roomFrames;
    });
}

async function finish(page: Page, path: string, mode: "slide" | "morph") {
    await expect(page).toHaveURL(new URL(path, feed).href);
    await page.waitForFunction(({ path, mode }) =>
        (window as unknown as TransitionWindow).roomTransitions.some(entry => entry.pathname === path && entry.mode === mode),
    { path, mode });
    await expect(overlay(page)).toHaveCount(0);
    await expect(activeSlide(page)).toHaveCount(0);
    await page.evaluate(() => {
        (window as unknown as TransitionWindow).roomTransitions.length = 0;
    });
}

async function expectCentered(page: Page, id: number) {
    await expect.poll(() => card(page, id).evaluate(element => {
        const r = element.getBoundingClientRect();
        const screen = window.visualViewport!;
        const expected = Math.max(0, Math.min(
            window.scrollY + r.top + r.height / 2 - screen.height / 2 - screen.offsetTop,
            document.documentElement.scrollHeight - window.innerHeight,
        ));
        return Math.abs(expected - window.scrollY);
    })).toBeLessThanOrEqual(1);
}

function expectLiveChrome(frames: Frame[]) {
    expect(frames.length).toBeGreaterThan(2);
    const first = frames[0];
    for (const frame of frames) {
        expect(frame.snapshotContainsChrome).toBe(false);
        expect(frame.insideContentViewport).toBe(true);
        expect(frame.header).toBe(first.header);
        expect(frame.sidebar).toEqual(first.sidebar);
    }
}

function expectSlide(frames: Frame[], destinationTop: number) {
    const playing = frames.filter(frame => frame.slide !== null);
    expectLiveChrome(playing);
    expect(new Set(playing.map(frame => Math.round(frame.scroll)))).toEqual(new Set([Math.round(destinationTop)]));
    expect(playing.every(frame => frame.overlay === null)).toBe(true);
    expect(playing.some(frame => frame.slide?.mode === "native" &&
        /^etb-navigation-(under-out|pop-out)$/.test(frame.slide.old) &&
        /^etb-navigation-(push-in|under-in)$/.test(frame.slide.next))).toBe(true);
}

function expectStableSlideBoxes(frames: Frame[]) {
    const slides = frames.flatMap(({ slide }) =>
        slide?.mode === "native" && slide.oldBox && slide.nextBox ? [slide] : [],
    );
    expect(slides.length).toBeGreaterThan(2);
    for (const box of ["oldBox", "nextBox"] as const) {
        expect([...new Set(slides.map(slide => slide[box]))]).toEqual([slides[0][box]]);
    }
    expect(slides[0].oldBox).not.toBe(slides[0].nextBox);
}

for (const [name, viewport] of [
    ["desktop", { width: 1360, height: 900 }],
    ["mobile", { width: 390, height: 760 }],
] as const) {
    test.describe(name, () => {
        test.use({ viewport, isMobile: name === "mobile", hasTouch: name === "mobile" });

        test("morphs from a searched list, centers before the reverse morph and survives back/forward", async ({ page }) => {
            await openList(page, { path: "/mine" });
            const search = page.getByRole("textbox", { name: "ルームを検索" });
            await search.fill("Match");
            await expect(card(page, 0)).toHaveCount(0);
            await card(page, 45).scrollIntoViewIfNeeded();
            await card(page, 45).evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
            const from = await card(page, 45).boundingBox();
            const top = await page.evaluate(() => window.scrollY);
            await page.locator("[data-navigation-header]").evaluate(el =>
                el.setAttribute("data-test-persistent-header", "true"),
            );
            const readEntry = await sample(page);
            await card(page, 45).locator(".room-card-link").click();
            await finish(page, roomPath(45), "morph");
            await expect(page.locator("[data-navigation-header]")).toHaveAttribute("data-test-persistent-header", "true");
            await expect(page.locator('[data-sidebar-navigation] a[href="/mine"]')).toBeVisible();
            const enter = await readEntry();
            const playing = enter.filter(frame => frame.overlay === "morph");
            expectLiveChrome(playing);
            expect(Math.abs(playing[0].origin! - from!.y)).toBeLessThan(35);
            expect(playing.every(frame => frame.scroll === 0)).toBe(true);
            expect(enter.filter(frame => frame.pathname === "/mine").every(frame => frame.scroll === top)).toBe(true);

            const readReturn = await sample(page, { selected: 45, neighbor: name === "mobile" ? 47 : 51 });
            await page.getByRole("link", { name: "戻る", exact: true }).click();
            await finish(page, "/mine", "morph");
            await expect(search).toHaveValue("Match");
            await expectCentered(page, 45);
            const resolvedTop = await page.evaluate(() => window.scrollY);
            const returning = (await readReturn()).filter(frame => frame.overlay === "morph");
            expectLiveChrome(returning);
            expect(returning.every(frame => frame.scroll === resolvedTop)).toBe(true);
            expect(returning[0].clip).toMatch(/^inset\(/);
            const overlapping = returning.flatMap(frame => frame.selectedAboveNeighbor ?? []);
            expect(overlapping.length).toBeGreaterThan(0);
            expect(overlapping).not.toContain(false);
            await expect(page.locator("[data-navigation-morphing]")).toHaveCount(0);

            await page.evaluate(() => history.forward());
            await finish(page, roomPath(45), "morph");
            expect(await page.evaluate(() => window.scrollY)).toBe(0);
            await page.evaluate(() => history.back());
            await finish(page, "/mine", "morph");
            await expect(search).toHaveValue("Match");
            await expectCentered(page, 45);
        });

        test("slides from the searched list into a slow editor and returns without vertical motion", async ({ page }) => {
            // Warm the dev-server route so compilation does not consume the capture timeout.
            expect((await page.request.get(roomUrl(63, "edit"))).ok()).toBe(true);
            await openList(page, { path: "/mine" });
            const search = page.getByRole("textbox", { name: "ルームを検索" });
            await search.fill("Match");
            await card(page, 47).scrollIntoViewIfNeeded();
            await expect(card(page, 63)).toBeAttached();
            await card(page, 63).evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
            const top = await page.evaluate(() => window.scrollY);
            const readEntry = await sample(page);
            await card(page, 63).getByRole("link", { name: "ルームを編集" }).click();
            await finish(page, roomPath(63, "edit"), "slide");
            const frames = await readEntry();
            const waiting = frames.filter(frame => frame.pathname === "/mine");
            // Native capture may suspend rendering while the route loads.
            expect(waiting.every(frame => frame.scroll === top)).toBe(true);
            expectSlide(frames, 0);
            expectStableSlideBoxes(frames);
            await expect(page.locator("[data-sidebar-navigation]")).toHaveCount(0);

            const readReturn = await sample(page);
            await page.getByRole("button", { name: "Return from editor" }).click();
            await finish(page, "/mine", "slide");
            await expect(search).toHaveValue("Match");
            await expectCentered(page, 63);
            const returning = await readReturn();
            expectSlide(returning, await page.evaluate(() => window.scrollY));
            expectStableSlideBoxes(returning);
        });

        test("restores a long detail's exact scroll and clamps a short room's list return", async ({ page }) => {
            await openList(page);
            await card(page, 0).locator(".room-card-link").click();
            await finish(page, roomPath(0), "morph");
            await page.getByRole("link", { name: "戻る", exact: true }).click();
            await finish(page, "/latest", "morph");
            await expectCentered(page, 0);
            if (name === "desktop") expect(await page.evaluate(() => window.scrollY)).toBe(0);

            await card(page, 10).locator(".room-card-link").click();
            await finish(page, roomPath(10), "morph");
            const edit = page.getByRole("link", { name: "Edit detail" });
            await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
            await expect(edit).toBeInViewport();
            const detailTop = await page.evaluate(() => window.scrollY);
            expect(detailTop).toBeGreaterThan(4000);
            const readEntry = await sample(page);
            await edit.click();
            await finish(page, roomPath(10, "edit"), "slide");
            const entering = await readEntry();
            expectSlide(entering, 0);
            expectStableSlideBoxes(entering);
            const readReturn = await sample(page);
            await page.getByRole("button", { name: "Return from editor" }).click();
            await finish(page, roomPath(10), "slide");
            const returning = await readReturn();
            expectSlide(returning, detailTop);
            expectStableSlideBoxes(returning);

            await edit.click();
            await finish(page, roomPath(10, "edit"), "slide");
            const readHistoryReturn = await sample(page);
            await page.evaluate(() => history.back());
            await finish(page, roomPath(10), "slide");
            expect(await page.evaluate(() => window.scrollY)).toBe(detailTop);
            expectSlide(await readHistoryReturn(), detailTop);
        });

        test("clamps a return at the actual end of a searched list", async ({ page }) => {
            await openList(page, { path: "/mine" });
            // Remove Shell's generous bottom padding to exercise a layout
            // where a last card physically cannot reach the viewport center.
            await page.addStyleTag({ content: "[data-navigation-shell-width]:has(> [data-room-list]) { padding-bottom: 0; }" });
            await page.getByRole("textbox", { name: "ルームを検索" }).fill("Other");
            await card(page, 46).scrollIntoViewIfNeeded();
            await expect(card(page, 84)).toBeAttached();
            await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
            await card(page, 84).locator(".room-card-link").click();
            await finish(page, roomPath(84), "morph");
            const readReturn = await sample(page);
            await page.getByRole("link", { name: "戻る", exact: true }).click();
            await finish(page, "/mine", "morph");
            const scroll = await page.evaluate(() => ({
                top: window.scrollY,
                max: document.documentElement.scrollHeight - window.innerHeight,
            }));
            expect(scroll.top).toBeGreaterThan(0);
            expect(Math.abs(scroll.max - scroll.top)).toBeLessThanOrEqual(1);
            const playing = (await readReturn()).filter(frame => frame.overlay === "morph");
            expect(playing.length).toBeGreaterThan(2);
            expect(playing.every(frame => frame.scroll === scroll.top)).toBe(true);
        });
    });
}

test("supersedes a slow editor navigation and accepts a back action during a slide", async ({ page }) => {
    await openList(page);
    const editorRequested = Promise.withResolvers<void>();
    const releaseEditor = Promise.withResolvers<void>();
    await page.route(url => url.pathname === roomPath(0, "edit"), async route => {
        editorRequested.resolve();
        await releaseEditor.promise;
        await route.continue();
    });
    try {
        await card(page, 0).getByRole("link", { name: "ルームを編集" }).click();
        await editorRequested.promise;
        // Dispatch during capture, when the browser can suppress pointer hit testing.
        await card(page, 1).locator(".room-card-link").evaluate((link: HTMLAnchorElement) => link.click());
        await finish(page, roomPath(1), "morph");
    } finally {
        releaseEditor.resolve();
    }
    await page.getByRole("link", { name: "Edit detail" }).click();
    await expect(activeSlide(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Return from editor" }).evaluate((button: HTMLButtonElement) => button.click());
    await finish(page, roomPath(1), "slide");
    await expect(overlay(page)).toHaveCount(0);
});

test("a slow viewer response cannot move the list after scroll restoration times out", async ({ page }) => {
    let returning = false;
    const viewer = Promise.withResolvers<void>();
    await openList(page, { waitForViewer: () => returning ? viewer.promise : Promise.resolve() });
    await card(page, 20).getByRole("link", { name: "ルームを編集" }).click();
    await finish(page, roomPath(20, "edit"), "slide");

    returning = true;
    await page.getByRole("button", { name: "Return from editor" }).click();
    await expect(page).toHaveURL(/\/latest$/);
    await expect(page.locator("[data-room-list]")).toHaveAttribute("data-room-list", "pending");
    await expect(overlay(page)).toHaveCount(0);
    await expectCentered(page, 20);
    const top = await page.evaluate(() => window.scrollY);

    viewer.resolve();
    await expect(page.locator("[data-room-list]")).toHaveAttribute("data-room-list", "ready");
    expect(await page.evaluate(() => window.scrollY)).toBe(top);
    await expect(overlay(page)).toHaveCount(0);
});

test("the whole room card opens the detail and its independent copy button remains local", async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText: async (text: string) => { document.body.dataset.copiedRoom = text; } },
        });
    });
    await openList(page);
    const room = card(page, 0);
    const copy = room.getByRole("button", { name: "ルームのリンクをコピー" });
    const surface = room.locator(".room-card-surface");
    await copy.hover();
    await page.mouse.down();
    await expect(surface).toHaveCSS("transform", "none");
    await page.mouse.up();
    await expect(page.locator("body")).toHaveAttribute("data-copied-room", /\/room-0$/);
    await expect(page).toHaveURL(/\/latest$/);

    // This point is on the outer article, away from text and action buttons.
    await room.hover({ position: { x: 5, y: 8 } });
    await page.mouse.down();
    await expect.poll(() => surface.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).a)).toBeCloseTo(0.95);
    await page.mouse.up();
    await finish(page, roomPath(0), "morph");
});

test("reduced motion keeps the same scrolling policy", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openList(page);
    await card(page, 20).scrollIntoViewIfNeeded();
    await card(page, 20).locator(".room-card-link").click();
    await expect(page).toHaveURL(roomUrl(20));
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/latest$/);
    await expectCentered(page, 20);
    await card(page, 20).getByRole("link", { name: "ルームを編集" }).click();
    await expect(page).toHaveURL(roomUrl(20, "edit"));
    await expect(page.locator("[data-sidebar-navigation]")).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.getByRole("button", { name: "Return from editor" }).click();
    await expect(page).toHaveURL(/\/latest$/);
    await expect(page.locator("[data-room-list]")).toHaveAttribute("data-room-list", "ready");
    await expectCentered(page, 20);
    expect(await page.evaluate(() => (window as unknown as TransitionWindow).roomTransitions)).toEqual([]);
});

test("a pending editor return keeps sidebar chrome separate from the shared transition", async ({ page }) => {
    let returning = false;
    const viewer = Promise.withResolvers<void>();
    await openList(page, { waitForViewer: () => returning ? viewer.promise : Promise.resolve() });
    await card(page, 20).getByRole("link", { name: "ルームを編集" }).click();
    await finish(page, roomPath(20, "edit"), "slide");

    returning = true;
    await page.getByRole("button", { name: "Return from editor" }).click();
    await expect(page).toHaveURL(/\/latest$/);
    await expect(page.locator("[data-room-list]")).toHaveAttribute("data-room-list", "pending");
    await expect(overlay(page)).toHaveCount(0);
    await expect(activeSlide(page)).toHaveCount(0);
    const sidebar = page.getByRole("navigation", { name: "ページナビゲーション" });
    await expect(sidebar).toHaveCount(1);
    viewer.resolve();
    await finish(page, "/latest", "slide");
    await expectCentered(page, 20);
    expect(await sidebar.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
});


test("Escape uses the Shell back control and Return dismisses the QR overlay", async ({ page }) => {
    await openList(page);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/latest$/);

    await card(page, 0).locator(".room-card-link").click();
    await finish(page, roomPath(0), "morph");
    const back = page.getByRole("link", { name: "戻る", exact: true });
    await expect(back).toHaveAttribute("aria-keyshortcuts", "Escape");
    const qrButton = page.getByRole("button", { name: "QRコード", exact: true });
    const qrDialog = page.getByRole("dialog", { name: "ルームのQRコード" });
    await qrButton.click();
    await expect(qrDialog).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(qrDialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/room-0$/);

    await page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: true, bubbles: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true }));
    });
    await expect(page).toHaveURL(/\/room-0$/);
    await qrButton.click();
    await page.keyboard.press("Escape");
    await finish(page, "/latest", "morph");
    await expectCentered(page, 0);
});

test("Escape triggers the editor's custom Shell back control", async ({ page }) => {
    await openList(page);
    await card(page, 20).getByRole("link", { name: "ルームを編集" }).click();
    await finish(page, roomPath(20, "edit"), "slide");
    await expect(page.getByRole("button", { name: "Return from editor" })).toHaveAttribute("aria-keyshortcuts", "Escape");
    await page.keyboard.press("Escape");
    await finish(page, "/latest", "slide");
    await expectCentered(page, 20);
});

test("direct room details load the viewer's saved state", async ({ page }) => {
    await page.route("**/api/room-list-viewer", route => route.fulfill({ json: {
        currentUser: { id: "fixture", email: null, displayName: null },
        ownedRoomIds: [],
        savedRoomIds: ["room-0"],
    } }));
    await page.goto(roomUrl(0));
    await expect(page.getByRole("button", { name: "保存を解除", exact: true })).toBeEnabled();
});

test("direct room details show save for an unsaved room", async ({ page }) => {
    await page.route("**/api/room-list-viewer", route => route.fulfill({ json: {
        currentUser: { id: "fixture", email: null, displayName: null },
        ownedRoomIds: [],
        savedRoomIds: [],
    } }));
    await page.goto(roomUrl(0));
    await expect(page.getByRole("button", { name: "ルームを保存", exact: true })).toBeEnabled();
});

test("direct room details hide saving for a guest", async ({ page }) => {
    await page.route("**/api/room-list-viewer", route => route.fulfill({ json: {
        currentUser: null,
        ownedRoomIds: [],
        savedRoomIds: [],
    } }));
    const viewerResponse = page.waitForResponse(response =>
        response.url().endsWith("/api/room-list-viewer") && response.ok(),
    );
    await page.goto(roomUrl(0));
    await viewerResponse;
    await expect(page.getByRole("button", { name: "読み込み中…", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "ルームを保存", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "保存を解除", exact: true })).toHaveCount(0);
});

test("mobile browse navigation keeps the same sidebar DOM and horizontal offset", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await openList(page);
    const sidebar = page.locator("[data-sidebar-navigation]");
    const mine = sidebar.getByRole("link", { name: "自分のルーム" });
    const saved = sidebar.getByRole("link", { name: "保存済み" });
    await expect(saved).toBeVisible();
    const original = await sidebar.elementHandle();
    if (!original) throw new Error("Missing sidebar");
    const offset = await sidebar.evaluate(element => {
        element.scrollLeft = element.scrollWidth - element.clientWidth;
        return element.scrollLeft;
    });
    expect(offset).toBeGreaterThan(0);

    const expectSidebar = async (href: string) => {
        await expect(page).toHaveURL(new URL(href, feed).href);
        await expect(sidebar.locator(`a[href="${href}"]`)).toHaveAttribute("aria-current", "page");
        expect(await original.evaluate(element =>
            element === document.querySelector("[data-sidebar-navigation]")
        )).toBe(true);
        await expect.poll(() => sidebar.evaluate(element => element.scrollLeft))
            .toBeCloseTo(offset, 0);
    };

    await mine.click();
    await expectSidebar("/mine");
    await saved.click();
    await expectSidebar("/saved");

    await page.goBack();
    await expectSidebar("/mine");
    await page.goBack();
    await expectSidebar("/latest");
    await page.goForward();
    await expectSidebar("/mine");
    await page.goForward();
    await expectSidebar("/saved");
});

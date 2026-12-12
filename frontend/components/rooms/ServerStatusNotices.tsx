"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import type { ServerStatusNotice } from "@/lib/server-status";

const timeZone = "Asia/Tokyo";
const day = new Intl.DateTimeFormat("ja-JP", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
});
const dateTime = new Intl.DateTimeFormat("ja-JP", {
    timeZone,
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});
const time = new Intl.DateTimeFormat("ja-JP", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

export default function ServerStatusNotices() {
    const [notices, setNotices] = useState<ServerStatusNotice[]>([]);

    useEffect(() => {
        const controller = new AbortController();
        let timer: number;
        const refresh = async () => {
            try {
                if (document.visibilityState === "hidden") return;
                const response = await fetch("/api/server-status", {
                    credentials: "omit",
                    signal: controller.signal,
                });
                if (!response.ok) throw new Error("Status is unavailable");
                const data: { notices: ServerStatusNotice[] } =
                    await response.json();
                if (!controller.signal.aborted) setNotices(data.notices);
            } catch {
                if (!controller.signal.aborted) setNotices([]);
            } finally {
                if (!controller.signal.aborted)
                    timer = window.setTimeout(refresh, 60_000);
            }
        };
        void refresh();
        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, []);

    if (!notices.length) return null;

    return (
        <div className="flex w-full flex-col gap-2">
            {notices.map((notice) => {
                const downtime = notice.kind === "downtime";
                return (
                    <Button
                        key={downtime ? "downtime" : notice.id}
                        className="w-full [&_a]:items-center [&_a>div]:min-w-0 [&_a>div]:flex-1"
                        href="https://status.ei-typebomb.com/ja"
                        iconName="serverOff"
                    >
                        <div className="flex flex-wrap justify-between gap-x-2">
                            <div>
                                {downtime ? "サーバー障害" : "サーバーメンテナンス"}
                            </div>
                            {!downtime && (
                                <div className="font-mono">
                                    {dateTime.format(notice.startsAt)} ～{" "}
                                    {day.format(notice.startsAt) ===
                                    day.format(notice.endsAt)
                                        ? time.format(notice.endsAt)
                                        : dateTime.format(notice.endsAt)}
                                </div>
                            )}
                        </div>
                        <div className="font-normal opacity-50">
                            {!downtime && <div>{notice.title}</div>}
                            {notice.services.length > 0 ? (
                                <div>影響範囲　{notice.services.join("、")}</div>
                            ) : (
                                downtime && <div>サービスに障害が発生しています。</div>
                            )}
                        </div>
                    </Button>
                );
            })}
        </div>
    );
}

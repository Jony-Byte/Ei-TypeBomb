import { getServerStatusNotices, STATUS_PAGE_URL } from "@/lib/server-status";

export async function GET() {
    try {
        const response = await fetch(`${STATUS_PAGE_URL}/index.json`, {
            cache: "no-store",
            signal: AbortSignal.timeout(4000),
        });
        if (!response.ok)
            throw new Error(`Better Stack returned ${response.status}`);

        return Response.json(
            { notices: getServerStatusNotices(await response.json()) },
            { headers: { "Cache-Control": "public, max-age=0, s-maxage=30" } },
        );
    } catch {
        return Response.json(
            { error: "Status page data is temporarily unavailable" },
            { status: 503, headers: { "Cache-Control": "no-store" } },
        );
    }
}

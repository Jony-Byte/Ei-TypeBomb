import { z } from "zod";

export const STATUS_PAGE_URL = "https://status.ei-typebomb.com";

export type ServerStatusNotice =
    | { kind: "downtime"; services: string[] }
    | {
          kind: "maintenance";
          id: string;
          title: string;
          startsAt: number;
          endsAt: number;
          services: string[];
      };

const resourceSchema = z.object({
    public_name: z.string(),
    status: z.string(),
});

const maintenanceSchema = z.object({
    report_type: z.literal("maintenance"),
    aggregate_state: z.string().optional(),
    title: z.string(),
    starts_at: z.string(),
    ends_at: z.string(),
    affected_resources: z
        .array(z.object({ status_page_resource_id: z.string() }))
        .default([]),
});

const statusPageSchema = z.object({
    data: z.object({
        attributes: z.object({ aggregate_state: z.string() }),
    }),
    included: z
        .array(
            z.object({
                id: z.string(),
                type: z.string(),
                attributes: z.unknown(),
            }),
        )
        .default([]),
});

export function getServerStatusNotices(
    payload: unknown,
    now = Date.now(),
): ServerStatusNotice[] {
    const { data, included } = statusPageSchema.parse(payload);
    const resources = new Map<string, z.infer<typeof resourceSchema>>();
    const maintenance: Extract<ServerStatusNotice, { kind: "maintenance" }>[] =
        [];

    for (const item of included) {
        if (item.type !== "status_page_resource") continue;
        const resource = resourceSchema.safeParse(item.attributes);
        if (resource.success) resources.set(item.id, resource.data);
    }

    for (const item of included) {
        if (item.type !== "status_report") continue;
        const report = maintenanceSchema.safeParse(item.attributes);
        if (!report.success || report.data.aggregate_state === "resolved")
            continue;
        const startsAt = Date.parse(report.data.starts_at);
        const endsAt = Date.parse(report.data.ends_at);
        if (!Number.isFinite(startsAt) || !(endsAt > Math.max(startsAt, now)))
            continue;
        const services = report.data.affected_resources
            .map(
                ({ status_page_resource_id }) =>
                    resources.get(status_page_resource_id)?.public_name,
            )
            .filter((name): name is string => Boolean(name));

        maintenance.push({
            kind: "maintenance",
            id: item.id,
            title: report.data.title,
            startsAt,
            endsAt,
            services: [...new Set(services)],
        });
    }

    const downServices = [...resources.values()]
        .filter(({ status }) => status === "downtime")
        .map(({ public_name }) => public_name)
        .filter(Boolean);
    const notices: ServerStatusNotice[] = [];
    if (downServices.length || data.attributes.aggregate_state === "downtime") {
        notices.push({ kind: "downtime", services: [...new Set(downServices)] });
    }

    return notices.concat(maintenance.sort((a, b) => a.startsAt - b.startsAt));
}

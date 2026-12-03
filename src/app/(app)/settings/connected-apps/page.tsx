import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/PageHeader";
import { ConnectedApps } from "@/components/mcp/ConnectedApps";
import { getDb } from "@/lib/db/client";
import { requireUser } from "@/lib/session";
import { formatIst } from "@/lib/time";
import { listConnectedApps } from "@/server/mcp/grants";

export const metadata: Metadata = { title: "Connected apps" };

// Settings → Connected apps (F31): the apps you allowed to use Sales Hub as you.
export default async function ConnectedAppsPage() {
  const viewer = await requireUser();
  const apps = await listConnectedApps(getDb(), viewer);
  return (
    <>
      <PageHeader title="Connected apps" />
      <ConnectedApps
        apps={apps.map((a) => ({
          clientId: a.clientId,
          name: a.name,
          connectedAt: formatIst(a.connectedAt),
          lastUsedAt: a.lastUsedAt ? formatIst(a.lastUsedAt) : null,
        }))}
      />
    </>
  );
}

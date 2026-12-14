/**
 * Optional Stalwart Management REST API integration.
 * When STALWART_API_URL, STALWART_ADMIN_USER, and STALWART_ADMIN_PASS are configured,
 * domain and mailbox operations in Admin Portal automatically sync to Stalwart.
 */

export interface StalwartSyncResult {
  synced: boolean;
  reason?: string;
}

function getStalwartConfig() {
  const url = (process.env.STALWART_API_URL || "").replace(/\/+$/, "");
  const user = process.env.STALWART_ADMIN_USER || "";
  const pass = process.env.STALWART_ADMIN_PASS || "";
  return { url, user, pass };
}

export function isStalwartApiConfigured(): boolean {
  const { url, user, pass } = getStalwartConfig();
  return Boolean(url && user && pass);
}

async function stalwartRequest(
  path: string,
  method: "POST" | "PATCH" | "DELETE" | "GET",
  body?: unknown
): Promise<StalwartSyncResult> {
  const { url, user, pass } = getStalwartConfig();
  if (!url || !user || !pass) {
    return { synced: false, reason: "STALWART_API_URL not configured" };
  }

  const authHeader = `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

  try {
    const res = await fetch(`${url}${path}`, {
      method,
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (res.ok || res.status === 409) {
      return { synced: true };
    }

    const text = await res.text().catch(() => "");
    return {
      synced: false,
      reason: `Stalwart API ${res.status}: ${text.slice(0, 140)}`,
    };
  } catch (err) {
    return {
      synced: false,
      reason: err instanceof Error ? err.message : "Stalwart API unreachable",
    };
  }
}

export async function syncStalwartDomain(
  domainName: string
): Promise<StalwartSyncResult> {
  return stalwartRequest("/api/principal", "POST", {
    type: "domain",
    name: domainName,
  });
}

export async function syncStalwartMailbox(params: {
  email: string;
  password: string;
  displayName?: string;
  quotaMb?: number;
}): Promise<StalwartSyncResult> {
  const quotaBytes = Math.max(100, params.quotaMb || 5120) * 1024 * 1024;
  return stalwartRequest("/api/principal", "POST", {
    type: "individual",
    name: params.email,
    description: params.displayName || params.email.split("@")[0],
    secrets: [params.password],
    emails: [params.email],
    quota: quotaBytes,
    roles: ["user"],
  });
}

export async function updateStalwartPassword(
  email: string,
  newPassword: string
): Promise<StalwartSyncResult> {
  return stalwartRequest(
    `/api/principal/${encodeURIComponent(email)}`,
    "PATCH",
    [{ action: "set", field: "secrets", value: [newPassword] }]
  );
}

export async function updateStalwartQuota(
  email: string,
  quotaMb: number
): Promise<StalwartSyncResult> {
  const quotaBytes = Math.max(100, quotaMb) * 1024 * 1024;
  return stalwartRequest(
    `/api/principal/${encodeURIComponent(email)}`,
    "PATCH",
    [{ action: "set", field: "quota", value: quotaBytes }]
  );
}

export async function deleteStalwartPrincipal(
  email: string
): Promise<StalwartSyncResult> {
  return stalwartRequest(
    `/api/principal/${encodeURIComponent(email)}`,
    "DELETE"
  );
}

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

export interface StalwartDkimRecord {
  host: string;
  fqdn: string;
  algorithm: string;
  value: string;
}

export interface StalwartDnsRecordsResult {
  ok: boolean;
  dkimRecords: StalwartDkimRecord[];
  error?: string;
}

function normalizeStalwartTxtContent(content: unknown): string {
  if (Array.isArray(content)) {
    return content
      .map((part) => String(part ?? "").replace(/^"|"$/g, ""))
      .join("")
      .trim();
  }
  const raw = String(content ?? "").trim();
  // Join BIND-style multi-quoted strings if present
  if (raw.includes('"')) {
    return raw.replace(/"\s*"/g, "").replace(/^"|"$/g, "").trim();
  }
  return raw;
}

export async function fetchStalwartDnsRecords(
  domainName: string
): Promise<StalwartDnsRecordsResult> {
  const { url, user, pass } = getStalwartConfig();
  if (!url || !user || !pass) {
    return {
      ok: false,
      dkimRecords: [],
      error: "Stalwart API is not configured (STALWART_API_URL / credentials missing).",
    };
  }

  const cleanDomain = domainName.trim().toLowerCase().replace(/\.$/, "");
  const authHeader =
    "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");

  try {
    // 1. Try Stalwart v1 JMAP management API (x:Domain/get + x:DkimSignature/get)
    const jmapRes = await fetch(`${url}/jmap/`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
        methodCalls: [
          ["x:Domain/get", {}, "0"],
          ["x:DkimSignature/get", {}, "1"],
        ],
      }),
      cache: "no-store",
    });

    if (jmapRes.ok) {
      const jmapJson = (await jmapRes.json().catch(() => null)) as {
        methodResponses?: Array<[string, { list?: Array<Record<string, unknown>> }, string]>;
      } | null;

      const responses = Array.isArray(jmapJson?.methodResponses)
        ? jmapJson.methodResponses
        : [];
      const domainList =
        responses.find((r) => r[0] === "x:Domain/get")?.[1]?.list || [];
      const dkimList =
        responses.find((r) => r[0] === "x:DkimSignature/get")?.[1]?.list || [];

      const matchedDomain = domainList.find(
        (d) => String(d?.name || "").trim().toLowerCase() === cleanDomain
      );

      if (matchedDomain?.id) {
        const domainId = String(matchedDomain.id);
        const dkimRecords: StalwartDkimRecord[] = [];
        for (const dk of dkimList) {
          if (String(dk?.domainId || "") !== domainId) continue;
          const stage = String(dk?.stage || "active").toLowerCase();
          if (stage === "retired" || stage === "deleted") continue;
          const selector = String(dk?.selector || "").trim();
          const publicKey = String(dk?.publicKey || "").trim();
          if (!selector || !publicKey) continue;

          const sigType = String(dk?.["@type"] || "");
          const isEd = sigType.toLowerCase().includes("ed25519");
          const kVal = isEd ? "ed25519" : "rsa";
          const algorithm = isEd ? "ED25519" : "RSA";

          dkimRecords.push({
            host: `${selector}._domainkey`,
            fqdn: `${selector}._domainkey.${cleanDomain}`,
            algorithm,
            value: `v=DKIM1; k=${kVal}; h=sha256; p=${publicKey}`,
          });
        }

        dkimRecords.sort((a, b) => {
          if (a.algorithm === "RSA" && b.algorithm !== "RSA") return -1;
          if (a.algorithm !== "RSA" && b.algorithm === "RSA") return 1;
          return a.host.localeCompare(b.host);
        });

        return { ok: true, dkimRecords };
      }

      if (domainList.length > 0) {
        return {
          ok: true,
          dkimRecords: [],
          error: `Domain '${cleanDomain}' was not found in Stalwart yet.`,
        };
      }
    }

    // 2. Fallback to legacy REST endpoint (/api/dns/records/{domain})
    const res = await fetch(
      `${url}/api/dns/records/${encodeURIComponent(cleanDomain)}`,
      {
        method: "GET",
        headers: { Authorization: authHeader, Accept: "application/json" },
        cache: "no-store",
      }
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        dkimRecords: [],
        error: `Stalwart API ${res.status}: ${text.slice(0, 140)}`,
      };
    }

    const json = (await res.json().catch(() => null)) as
      | { data?: Array<{ type?: string; name?: string; content?: unknown }> }
      | Array<{ type?: string; name?: string; content?: unknown }>
      | null;

    const rows = Array.isArray(json)
      ? json
      : Array.isArray(json?.data)
      ? json.data
      : [];

    const dkimRecords: StalwartDkimRecord[] = [];
    for (const row of rows) {
      const recType = String(row?.type || "").toUpperCase();
      const rawName = String(row?.name || "").trim().replace(/\.$/, "");
      if (recType !== "TXT" || !rawName.includes("._domainkey")) continue;

      const value = normalizeStalwartTxtContent(row?.content);
      if (!value.toLowerCase().includes("v=dkim1")) continue;

      const suffix = `.${cleanDomain}`;
      const host = rawName.toLowerCase().endsWith(suffix)
        ? rawName.slice(0, rawName.length - suffix.length)
        : rawName;
      const algoMatch = value.match(/k=([a-z0-9_-]+)/i);
      const algorithm = algoMatch ? algoMatch[1].toUpperCase() : "RSA";

      dkimRecords.push({
        host,
        fqdn: rawName.includes(".") ? rawName : `${rawName}.${cleanDomain}`,
        algorithm,
        value,
      });
    }

    // Sort RSA first, then Ed25519
    dkimRecords.sort((a, b) => {
      if (a.algorithm === "RSA" && b.algorithm !== "RSA") return -1;
      if (a.algorithm !== "RSA" && b.algorithm === "RSA") return 1;
      return a.host.localeCompare(b.host);
    });

    return { ok: true, dkimRecords };
  } catch (err) {
    return {
      ok: false,
      dkimRecords: [],
      error: err instanceof Error ? err.message : "Stalwart API unreachable",
    };
  }
}

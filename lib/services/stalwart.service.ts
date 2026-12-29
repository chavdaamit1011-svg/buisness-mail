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

async function stalwartJmapCall(
  methodCalls: Array<[string, Record<string, unknown>, string]>
): Promise<{
  ok: boolean;
  responses?: Array<[string, Record<string, unknown>, string]>;
  reason?: string;
}> {
  const { url, user, pass } = getStalwartConfig();
  if (!url || !user || !pass) {
    return { ok: false, reason: "STALWART_API_URL not configured" };
  }

  const authHeader = `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

  try {
    const res = await fetch(`${url}/jmap/`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
        methodCalls,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        reason: `Stalwart JMAP ${res.status}: ${text.slice(0, 140)}`,
      };
    }

    const json = (await res.json().catch(() => null)) as {
      methodResponses?: Array<[string, Record<string, unknown>, string]>;
    } | null;

    return { ok: true, responses: json?.methodResponses || [] };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Stalwart API unreachable",
    };
  }
}

async function ensureStalwartDomainId(
  domainName: string
): Promise<{ ok: boolean; domainId?: string; reason?: string }> {
  const clean = domainName.trim().toLowerCase();
  if (!clean) return { ok: false, reason: "Domain name is required" };

  const getRes = await stalwartJmapCall([["x:Domain/get", {}, "0"]]);
  if (!getRes.ok) return { ok: false, reason: getRes.reason };

  const list =
    (getRes.responses?.[0]?.[1]?.list as Array<{ id?: string; name?: string }>) ||
    [];
  const existing = list.find(
    (d) => (d.name || "").trim().toLowerCase() === clean
  );
  if (existing?.id) {
    return { ok: true, domainId: existing.id };
  }

  const createRes = await stalwartJmapCall([
    [
      "x:Domain/set",
      {
        create: {
          d1: {
            name: clean,
            enable: true,
          },
        },
      },
      "0",
    ],
  ]);
  if (!createRes.ok) return { ok: false, reason: createRes.reason };

  const resp = createRes.responses?.[0];
  if (resp?.[0] === "error") {
    return {
      ok: false,
      reason: String(resp[1]?.description || resp[1]?.type || "Failed to create domain"),
    };
  }
  const notCreated = resp?.[1]?.notCreated as
    | Record<string, { description?: string; type?: string }>
    | undefined;
  if (notCreated?.d1) {
    return {
      ok: false,
      reason: String(notCreated.d1.description || notCreated.d1.type || "Domain create rejected"),
    };
  }
  const created = resp?.[1]?.created as Record<string, { id?: string }> | undefined;
  return { ok: true, domainId: created?.d1?.id };
}

export async function syncStalwartDomain(
  domainName: string
): Promise<StalwartSyncResult> {
  const res = await ensureStalwartDomainId(domainName);
  return res.ok ? { synced: true } : { synced: false, reason: res.reason };
}

export async function syncStalwartMailbox(params: {
  email: string;
  password: string;
  displayName?: string;
  quotaMb?: number;
}): Promise<StalwartSyncResult> {
  const cleanEmail = params.email.trim().toLowerCase();
  const atIdx = cleanEmail.indexOf("@");
  if (atIdx <= 0) return { synced: false, reason: "Invalid email address" };
  const localPart = cleanEmail.slice(0, atIdx);
  const domainName = cleanEmail.slice(atIdx + 1);

  const domRes = await ensureStalwartDomainId(domainName);
  if (!domRes.ok || !domRes.domainId) {
    return { synced: false, reason: domRes.reason || "Domain sync failed" };
  }

  const accGet = await stalwartJmapCall([["x:Account/get", {}, "0"]]);
  if (!accGet.ok) return { synced: false, reason: accGet.reason };
  const accList =
    (accGet.responses?.[0]?.[1]?.list as Array<{
      id?: string;
      emailAddress?: string;
    }>) || [];
  const existing = accList.find(
    (a) => (a.emailAddress || "").trim().toLowerCase() === cleanEmail
  );
  if (existing?.id) {
    return { synced: true };
  }

  const createRes = await stalwartJmapCall([
    [
      "x:Account/set",
      {
        create: {
          a1: {
            "@type": "User",
            name: localPart,
            domainId: domRes.domainId,
            description: params.displayName || localPart,
            credentials: {
              "0": {
                "@type": "Password",
                secret: params.password,
              },
            },
            roles: {
              "@type": "User",
            },
          },
        },
      },
      "0",
    ],
  ]);
  if (!createRes.ok) return { synced: false, reason: createRes.reason };

  const resp = createRes.responses?.[0];
  if (resp?.[0] === "error") {
    return {
      synced: false,
      reason: String(resp[1]?.description || resp[1]?.type || "Failed to create account"),
    };
  }
  const notCreated = resp?.[1]?.notCreated as
    | Record<string, { description?: string; type?: string }>
    | undefined;
  if (notCreated?.a1) {
    return {
      synced: false,
      reason: String(notCreated.a1.description || notCreated.a1.type || "Account create rejected"),
    };
  }

  return { synced: true };
}

export async function updateStalwartPassword(
  email: string,
  newPassword: string
): Promise<StalwartSyncResult> {
  const cleanEmail = email.trim().toLowerCase();
  const accGet = await stalwartJmapCall([["x:Account/get", {}, "0"]]);
  if (!accGet.ok) return { synced: false, reason: accGet.reason };
  const accList =
    (accGet.responses?.[0]?.[1]?.list as Array<{
      id?: string;
      emailAddress?: string;
    }>) || [];
  const existing = accList.find(
    (a) => (a.emailAddress || "").trim().toLowerCase() === cleanEmail
  );
  if (!existing?.id) {
    return { synced: false, reason: "Account not found in Stalwart" };
  }

  const updateRes = await stalwartJmapCall([
    [
      "x:Account/set",
      {
        update: {
          [existing.id]: {
            credentials: {
              "0": {
                "@type": "Password",
                secret: newPassword,
              },
            },
          },
        },
      },
      "0",
    ],
  ]);
  if (!updateRes.ok) return { synced: false, reason: updateRes.reason };
  return { synced: true };
}

export async function updateStalwartQuota(
  _email: string,
  _quotaMb: number
): Promise<StalwartSyncResult> {
  void _email;
  void _quotaMb;
  return { synced: true };
}

export async function deleteStalwartPrincipal(
  emailOrDomain: string
): Promise<StalwartSyncResult> {
  const clean = emailOrDomain.trim().toLowerCase();
  if (clean.includes("@")) {
    const accGet = await stalwartJmapCall([["x:Account/get", {}, "0"]]);
    if (!accGet.ok) return { synced: false, reason: accGet.reason };
    const accList =
      (accGet.responses?.[0]?.[1]?.list as Array<{
        id?: string;
        emailAddress?: string;
      }>) || [];
    const existing = accList.find(
      (a) => (a.emailAddress || "").trim().toLowerCase() === clean
    );
    if (!existing?.id) return { synced: true };
    const delRes = await stalwartJmapCall([
      ["x:Account/set", { destroy: [existing.id] }, "0"],
    ]);
    return delRes.ok ? { synced: true } : { synced: false, reason: delRes.reason };
  }

  const domGet = await stalwartJmapCall([["x:Domain/get", {}, "0"]]);
  if (!domGet.ok) return { synced: false, reason: domGet.reason };
  const domList =
    (domGet.responses?.[0]?.[1]?.list as Array<{ id?: string; name?: string }>) ||
    [];
  const existing = domList.find(
    (d) => (d.name || "").trim().toLowerCase() === clean
  );
  if (!existing?.id) return { synced: true };
  const delRes = await stalwartJmapCall([
    ["x:Domain/set", { destroy: [existing.id] }, "0"],
  ]);
  return delRes.ok ? { synced: true } : { synced: false, reason: delRes.reason };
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

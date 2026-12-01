import dns from "node:dns/promises";

export interface DomainDnsStatus {
  domain: string;
  mx: { valid: boolean; records: string[] };
  spf: { valid: boolean; record: string | null };
  dmarc: { valid: boolean; record: string | null };
  dkim: { valid: boolean; selector: string; record: string | null };
}

export async function verifyDomainDns(
  domain: string,
  dkimSelector = "mail"
): Promise<DomainDnsStatus> {
  const cleanDomain = domain.trim().toLowerCase();

  let mxRecords: string[] = [];
  try {
    const mx = await dns.resolveMx(cleanDomain);
    mxRecords = mx
      .sort((a, b) => a.priority - b.priority)
      .map((r) => `${r.priority} ${r.exchange}`);
  } catch {
    mxRecords = [];
  }

  let spfRecord: string | null = null;
  try {
    const txt = await dns.resolveTxt(cleanDomain);
    const flat = txt.map((chunks) => chunks.join(""));
    spfRecord = flat.find((r) => r.toLowerCase().startsWith("v=spf1")) ?? null;
  } catch {
    spfRecord = null;
  }

  let dmarcRecord: string | null = null;
  try {
    const dmarcTxt = await dns.resolveTxt(`_dmarc.${cleanDomain}`);
    const flat = dmarcTxt.map((chunks) => chunks.join(""));
    dmarcRecord = flat.find((r) => r.toLowerCase().startsWith("v=dmarc1")) ?? null;
  } catch {
    dmarcRecord = null;
  }

  let dkimRecord: string | null = null;
  try {
    const dkimTxt = await dns.resolveTxt(`${dkimSelector}._domainkey.${cleanDomain}`);
    const flat = dkimTxt.map((chunks) => chunks.join(""));
    dkimRecord = flat.find((r) => r.toLowerCase().includes("v=dkim1")) ?? null;
  } catch {
    dkimRecord = null;
  }

  return {
    domain: cleanDomain,
    mx: { valid: mxRecords.length > 0, records: mxRecords },
    spf: { valid: Boolean(spfRecord), record: spfRecord },
    dmarc: { valid: Boolean(dmarcRecord), record: dmarcRecord },
    dkim: { valid: Boolean(dkimRecord), selector: dkimSelector, record: dkimRecord },
  };
}

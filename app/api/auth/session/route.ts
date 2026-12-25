import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getEmbedRestrictions } from "@/lib/services/api-key.service";
import {
  getSessionFromRequest,
  getUserPermissions,
  readAccountTokensCookie,
  signAccountTokensCookie,
  verifyAuthToken,
} from "@/lib/services/auth.service";
import { isSessionRevoked } from "@/lib/services/totp.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ ok: true, authenticated: false, user: null });
  }

  const revoked = session.sid ? await isSessionRevoked(session.sid) : false;
  if (revoked) {
    const tokens = readAccountTokensCookie(req);
    delete tokens[session.email.toLowerCase()];
    const remaining = Object.keys(tokens);
    if (remaining.length > 0 && tokens[remaining[0]]) {
      const nextRes = NextResponse.json({
        ok: true,
        authenticated: true,
        switchedTo: remaining[0],
        user: { email: remaining[0], role: "user" },
      });
      nextRes.cookies.set("smpt_token", tokens[remaining[0]], {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      nextRes.cookies.set("onebox_accounts", signAccountTokensCookie(tokens), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      return nextRes;
    }
    const res = NextResponse.json({
      ok: true,
      authenticated: false,
      revoked: true,
      user: null,
    });
    res.cookies.delete("smpt_token");
    res.cookies.delete("onebox_accounts");
    return res;
  }

  if (isDatabaseConfigured() && session.provider === "stalwart") {
    try {
      const check = await query<{ id: number; role: string }>(
        `SELECT id, role FROM virtual_users WHERE LOWER(email) = $1 LIMIT 1`,
        [session.email.toLowerCase()]
      );
      if (!check.rows[0]) {
        const tokens = readAccountTokensCookie(req);
        delete tokens[session.email.toLowerCase()];

        // Filter remaining accounts against virtual_users so we only switch to a valid account
        const candidateEmails = Object.keys(tokens);
        let validNextEmail: string | null = null;
        if (candidateEmails.length > 0) {
          const validRes = await query<{ email: string }>(
            `SELECT LOWER(email) AS email FROM virtual_users WHERE LOWER(email) = ANY($1)`,
            [candidateEmails]
          );
          const validSet = new Set(validRes.rows.map((r) => r.email));
          for (const em of candidateEmails) {
            let isExternal = false;
            try {
              const dec = verifyAuthToken(tokens[em]);
              isExternal = Boolean(dec.provider && dec.provider !== "stalwart");
            } catch {
              isExternal = false;
            }
            if (!isExternal && !validSet.has(em)) {
              delete tokens[em];
            } else if (!validNextEmail) {
              validNextEmail = em;
            }
          }
        }

        const remaining = Object.keys(tokens);
        if (validNextEmail && tokens[validNextEmail]) {
          const nextRes = NextResponse.json({
            ok: true,
            authenticated: true,
            switchedTo: validNextEmail,
            user: {
              email: validNextEmail,
              role: "user",
            },
          });
          nextRes.cookies.set("smpt_token", tokens[validNextEmail], {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60 * 24 * 7,
          });
          nextRes.cookies.set("onebox_accounts", signAccountTokensCookie(tokens), {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60 * 24 * 7,
          });
          return nextRes;
        }

        const res = NextResponse.json({
          ok: true,
          authenticated: false,
          revoked: true,
          user: null,
        });
        res.cookies.set("smpt_token", "", {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 0,
        });
        res.cookies.set(
          "onebox_accounts",
          remaining.length > 0 ? signAccountTokensCookie(tokens) : "",
          {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: remaining.length > 0 ? 60 * 60 * 24 * 7 : 0,
          }
        );
        return res;
      }
    } catch {
      // Keep session if DB temporarily unreachable
    }
  }

  const [perms, embed] = await Promise.all([
    getUserPermissions(session.email, session.role),
    getEmbedRestrictions(req),
  ]);

  if (embed.isEmbedded && embed.revokedError) {
    const res = NextResponse.json({
      ok: true,
      authenticated: false,
      revoked: true,
      embedError: embed.revokedError,
      user: null,
    });
    res.cookies.delete("onebox_embed_ctx");
    return res;
  }

  const embedFeatures = embed.allowedFeatures;
  const allowWhatsapp =
    perms.allowWhatsapp &&
    (!embed.isEmbedded || !embedFeatures || embedFeatures.includes("whatsapp"));
  const allowUnified =
    perms.allowUnified &&
    (!embed.isEmbedded || !embedFeatures || embedFeatures.includes("unified"));

  return NextResponse.json({
    ok: true,
    authenticated: true,
    embedded: embed.isEmbedded,
    allowedFeatures: embedFeatures,
    user: {
      email: session.email,
      role: embed.isEmbedded ? "user" : perms.role,
      provider: session.provider,
      domain: perms.domain,
      canAccessAdmin: embed.isEmbedded ? false : perms.canAccessAdmin,
      canAccessOwner: embed.isEmbedded ? false : perms.canAccessOwner,
      isSuperOwner: embed.isEmbedded ? false : perms.isSuperOwner,
      allowWhatsapp,
      allowUnified,
    },
  });
}

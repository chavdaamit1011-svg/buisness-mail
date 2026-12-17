import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ size: string }> }
) {
  const { size: rawSize } = await context.params;
  const parsed = Number(rawSize);
  const size = parsed === 512 ? 512 : 192;
  const stroke = Math.round(size * 0.055);
  const inner = Math.round(size * 0.56);

  return new ImageResponse(
    (
      <div
        style={{
          width: size,
          height: size,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #66a1e9 0%, #2a7de1 100%)",
          borderRadius: Math.round(size * 0.22),
        }}
      >
        <svg
          width={inner}
          height={inner}
          viewBox="0 0 24 24"
          fill="none"
          stroke="#ffffff"
          strokeWidth={Math.max(1.8, stroke / 12)}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4.25 4.5h15.5a1.75 1.75 0 0 1 1.75 1.75v9.5a1.75 1.75 0 0 1-1.75 1.75H9.5l-4.25 3.25V17.5h-1a1.75 1.75 0 0 1-1.75-1.75v-9.5A1.75 1.75 0 0 1 4.25 4.5z" />
          <path d="M2.5 11h4.75l1.5 2.25h6.5l1.5-2.25h4.75" />
        </svg>
      </div>
    ),
    { width: size, height: size }
  );
}

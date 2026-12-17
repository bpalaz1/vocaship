import { NextRequest, NextResponse } from "next/server";
import { detectCurrencyFromCountry } from "../../utils/currency";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const rawCountry =
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("cf-ipcountry") ||
    "TR";
  const countryCode = rawCountry.trim().toUpperCase() || "TR";
  const city = decodeURIComponent((req.headers.get("x-vercel-ip-city") || "").trim());
  const defaultCurrency = detectCurrencyFromCountry(countryCode);

  return NextResponse.json(
    {
      country_code: countryCode,
      city,
      default_currency: defaultCurrency,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

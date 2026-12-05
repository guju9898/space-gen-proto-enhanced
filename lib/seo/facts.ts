/**
 * Product facts used in metadata, FAQ copy and structured data.
 *
 * Rule: if a price, credit count, turnaround or license term appears in SEO
 * copy or JSON-LD, it comes from here. Self-serve plan prices are charged by
 * Stripe (see lib/stripe/plans.ts for price IDs). Keep these in sync with the
 * Stripe dashboard when prices change.
 *
 * Human Polish prices are NOT duplicated: they're imported from the
 * server-authoritative lib/human-polish/config.ts.
 */

import {
  AI_RENDER_PACK_DELIVERY_TARGETS,
  AI_RENDER_PACK_FIRST_PURCHASE_25_CENTS,
  AI_RENDER_PACK_STANDARD_PRICES_CENTS,
  BUILD_READY_DELIVERY_TARGETS,
  BUILD_READY_STANDARD_PRICES_CENTS,
} from "@/lib/human-polish/config"
import { HUMAN_POLISH_PACKAGE_LABELS } from "@/lib/human-polish/types"
import { CATALOG, dollarsFromCents, type FactsPlanKey } from "@/lib/pricing/catalog"

/**
 * Official profiles, shown in the site footer and used as Organization sameAs.
 * Leave url empty until a profile is live; empty entries are hidden everywhere.
 */
export const SOCIAL_PROFILES = [
  { key: "instagram", kind: "social", name: "Instagram", url: "https://www.instagram.com/renderspace_ai/" },
  { key: "capterra", kind: "reviews", name: "Capterra", url: "https://www.capterra.com/p/10269272/Renderspace/" },
  { key: "g2", kind: "reviews", name: "G2", url: "https://www.g2.com/products/renderspace/reviews" },
  // Developer listings for the Renderspace API, MCP server and CLI.
  { key: "postman", kind: "developer", name: "Postman", url: "https://www.postman.com/renderspace-ai" },
  { key: "rapidapi", kind: "developer", name: "RapidAPI", url: "https://rapidapi.com/guju9898/api/renderspace" },
  { key: "npm", kind: "developer", name: "npm", url: "https://www.npmjs.com/package/renderspace-cli" },
  { key: "github", kind: "developer", name: "GitHub", url: "https://github.com/guju9898/renderspace-mcp" },
  { key: "cursor", kind: "developer", name: "Cursor Directory", url: "https://cursor.directory/plugins/renderspace" },
  { key: "lobehub", kind: "developer", name: "LobeHub", url: "https://lobehub.com/mcp/guju9898-renderspace-mcp" },
] as const

export const LIVE_PROFILES = SOCIAL_PROFILES.filter((p) => p.url.length > 0)

export const SITE = {
  name: "Renderspace",
  url: "https://www.renderspace.ai",
  logoPath: "/amethyst-flow.png",
  logoSize: 1024,
  founder: "KeSean Fallon",
  sameAs: LIVE_PROFILES.map((p) => p.url) as readonly string[],
} as const

/**
 * Usage rights (decided 2026-10-14): every paid plan may use renders for
 * proposals, presentations, websites, social media and ads. Not allowed:
 * selling or licensing the images themselves to third parties.
 */
export const USAGE_RIGHTS =
  "Use renders in proposals, presentations, your website, social media and ads. Reselling or licensing the images themselves to third parties is not allowed."

/** Proof points KeSean can stand behind publicly. */
export const PROOF = {
  /** Display as "10,000+" in UI; "more than 10,000" in sentences. */
  rendersGenerated: "10,000",
  /** Typical photo-to-concept time; comparison table says 20–40 seconds. */
  secondsPerConcept: { typical: 30, min: 20, max: 40 },
} as const

/** Uploaded source photos are deleted from the account after this many days. */
export const UPLOAD_RETENTION_DAYS = 30

export const UPLOAD_LIMITS = { formats: "JPG, PNG or WEBP", maxMb: 10 } as const

export type PlanKey = FactsPlanKey

export type Plan = {
  key: PlanKey
  name: string
  priceUsd: number
  credits: number
  /** Stripe billing interval. Intro is a week. Professional and Business are a month. */
  period: "week" | "month"
  recurring: true
  /** Measured 2026-11-11 on production renders: 1024x1024 to 1248x832 PNG. */
  resolution: "Full-size PNG"
  /** Usage rights for renders made on this plan. */
  license: string
}

function planFromCatalog(key: PlanKey): Plan {
  const source = key === "starter" ? CATALOG.intro : CATALOG[key]
  return {
    key,
    name: source.name,
    priceUsd: dollarsFromCents(source.amountCents),
    credits: source.credits,
    period: source.interval,
    recurring: true,
    resolution: "Full-size PNG",
    license: USAGE_RIGHTS,
  }
}

export const PLANS: Record<PlanKey, Plan> = {
  starter: planFromCatalog("starter"),
  professional: planFromCatalog("professional"),
  business: planFromCatalog("business"),
}

/** "$19.99", "$99", "$1,199" */
export function usd(amount: number): string {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

/** "6,000" */
export function count(n: number): string {
  return n.toLocaleString("en-US")
}

export type ServicePackage = {
  id: string
  name: string
  priceUsd: number
  delivery: string
}

export const HUMAN_POLISH_RENDER_PACKS: ServicePackage[] = (
  Object.keys(AI_RENDER_PACK_STANDARD_PRICES_CENTS) as (keyof typeof AI_RENDER_PACK_STANDARD_PRICES_CENTS)[]
).map((pkg) => ({
  id: `render-pack-${pkg}`,
  name: `AI Render Pack: ${HUMAN_POLISH_PACKAGE_LABELS[pkg]}`,
  priceUsd: AI_RENDER_PACK_STANDARD_PRICES_CENTS[pkg] / 100,
  delivery: AI_RENDER_PACK_DELIVERY_TARGETS[pkg],
}))

/** First-purchase price of the 25-concept AI Render Pack (USD). */
export const HUMAN_POLISH_FIRST_PACK_PRICE_USD = AI_RENDER_PACK_FIRST_PURCHASE_25_CENTS / 100

export const HUMAN_POLISH_BUILD_READY: ServicePackage[] = (
  Object.keys(BUILD_READY_STANDARD_PRICES_CENTS) as (keyof typeof BUILD_READY_STANDARD_PRICES_CENTS)[]
).map((pkg) => ({
  id: `build-ready-${pkg}`,
  name: `Build-Ready ${HUMAN_POLISH_PACKAGE_LABELS[pkg]}`,
  priceUsd: BUILD_READY_STANDARD_PRICES_CENTS[pkg] / 100,
  delivery: BUILD_READY_DELIVERY_TARGETS[pkg],
}))

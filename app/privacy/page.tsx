import type { Metadata } from "next"
import Link from "next/link"
import { SiteFooter } from "@/components/site/SiteFooter"
import { SiteHeader } from "@/components/site/SiteHeader"
import { pageMetadata } from "@/lib/seo/metadata"

export const metadata: Metadata = pageMetadata({
  path: "/privacy",
  title: "Browser extension privacy policy",
  description:
    "What the Renderspace browser extension sends to renderspace.ai, what it does not collect, and how to remove your API key.",
})

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <article className="container mx-auto px-4 py-16 md:py-24 max-w-3xl">
        <h1 className="text-3xl md:text-4xl font-bold text-white mb-3">
          Renderspace browser extension: privacy policy
        </h1>
        <p className="text-sm text-muted-foreground mb-8">Last updated: December 4, 2026</p>

        <div className="space-y-8 text-muted-foreground leading-relaxed">
          <p>
            The &ldquo;Renderspace: Render This Photo&rdquo; extension sends a photo you choose to Renderspace and
            shows you the design concept that comes back.
          </p>

          <section>
            <h2 className="text-xl font-bold text-white mb-3">What the extension handles</h2>
            <ul className="list-disc pl-5 space-y-3">
              <li>
                <strong className="text-white">Your Renderspace API key.</strong> You enter it on the
                extension&apos;s settings page. It is stored locally in your browser and sent only to renderspace.ai,
                to authorize your renders.
              </li>
              <li>
                <strong className="text-white">The image you choose to render.</strong> When you pick
                &ldquo;Render this photo with Renderspace&rdquo;, the extension sends that image&apos;s web address,
                the space type you select and the description you type to renderspace.ai to create the concept.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-bold text-white mb-3">What the extension does not do</h2>
            <p>
              It does not read, collect or store the pages you visit, your browsing history, or any image you
              don&apos;t choose to render. It contacts no server other than renderspace.ai. It contains no analytics
              or advertising code.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-bold text-white mb-3">Sharing</h2>
            <p>
              We do not sell or share this data with third parties. Renders are processed and stored by Renderspace
              under your account, the same way as renders you create on renderspace.ai.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-bold text-white mb-3">Your choices</h2>
            <p>
              Remove your API key on the settings page at any time, or uninstall the extension to delete it from
              your browser.               You can revoke the key itself at{" "}
              <Link href="/developers" className="text-primary hover:underline">renderspace.ai/developers</Link>.
            </p>
          </section>

          <p>
            <strong className="text-white">Contact:</strong>{" "}
            <a href="mailto:frank@renderspace.ai" className="text-primary hover:underline">
              frank@renderspace.ai
            </a>{" "}
            · Renderspace, 6200 School Rd, Austin TX 78735
          </p>
        </div>
      </article>
      <SiteFooter className="mt-16" />
    </div>
  )
}

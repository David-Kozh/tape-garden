import type { Metadata } from "next";
import Link from "next/link";
import { FileText } from "lucide-react";

export const metadata: Metadata = {
  title: "Terms of Service | Tape Garden",
  description:
    "Terms of Service governing your use of the Tape Garden website and marketplace.",
};

export default function TermsOfServicePage() {
  return (
    <main className="min-h-screen bg-background py-12 px-4 sm:px-6">
      <article className="max-w-3xl mx-auto space-y-10">
        {/* Header */}
        <header className="space-y-4 border-b border-border/60 pb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-leaf-500/10 border border-leaf-500/20 text-leaf-300 text-xs font-semibold">
            <FileText className="w-3.5 h-3.5" />
            Legal
          </div>
          <h1 className="text-3xl sm:text-4xl font-lexend font-bold tracking-tight text-foreground">
            Terms of Service
          </h1>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
            <p>
              <span className="font-medium text-foreground">Effective Date:</span>{" "}
              December 7, 2026
            </p>
            <p>
              <span className="font-medium text-foreground">Last Updated:</span>{" "}
              December 7, 2026
            </p>
          </div>
        </header>

        {/* 1. Agreement to These Terms */}
        <section aria-labelledby="section-1" className="space-y-3">
          <h2
            id="section-1"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            1. Agreement to These Terms
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            These Terms of Service (&ldquo;
            <strong className="text-foreground">Terms</strong>&rdquo;) are a
            binding agreement between you and{" "}
            <strong className="text-foreground">Tape Garden</strong> (&ldquo;
            <strong className="text-foreground">we</strong>,&rdquo; &ldquo;
            <strong className="text-foreground">us</strong>,&rdquo; or &ldquo;
            <strong className="text-foreground">our</strong>&rdquo;) governing
            your use of the Tape Garden website and marketplace (the &ldquo;
            <strong className="text-foreground">Service</strong>&rdquo;).
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            <strong className="text-foreground">
              By creating an account, signing in (including with Google), or
              using the Service, you agree to these Terms and our{" "}
              <Link
                href="/privacy"
                className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
              >
                Privacy Policy
              </Link>
              .
            </strong>{" "}
            If you do not agree, do not use the Service.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            Each purchase includes a separate{" "}
            <strong className="text-foreground">License Agreement</strong>{" "}
            issued at checkout. If a License Agreement conflicts with these
            Terms regarding how a licensed work may be used, the License
            Agreement controls for that purchase.
          </p>
        </section>

        {/* 2. Definitions */}
        <section aria-labelledby="section-2" className="space-y-3">
          <h2
            id="section-2"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            2. Definitions
          </h2>
          <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted-foreground leading-relaxed">
            <li>
              <strong className="text-foreground">&ldquo;Beat&rdquo;</strong>: an
              instrumental musical work (composition and master recording)
              listed on the Service.
            </li>
            <li>
              <strong className="text-foreground">
                &ldquo;Sample Pack&rdquo;
              </strong>
              : a collection of audio sounds, loops, one-shots, or similar
              materials listed on the Service.
            </li>
            <li>
              <strong className="text-foreground">&ldquo;Item&rdquo;</strong>: a
              Beat or a Sample Pack.
            </li>
            <li>
              <strong className="text-foreground">&ldquo;Content&rdquo;</strong>
              : anything uploaded, submitted, or displayed through the Service,
              including audio files, stems, previews, cover art, titles, tags,
              descriptions, display names, avatars, bios, and social links.
            </li>
            <li>
              <strong className="text-foreground">
                &ldquo;Producer&rdquo;
              </strong>
              : a user approved to list Items for sale.
            </li>
            <li>
              <strong className="text-foreground">&ldquo;Buyer&rdquo;</strong>:
              a user who browses, saves, or purchases Items.
            </li>
            <li>
              <strong className="text-foreground">&ldquo;Sample&rdquo;</strong>:
              any portion of a sound recording or musical composition you did
              not create yourself, in original or altered form (e.g., chopped,
              pitched, filtered, reversed, or interpolated).
            </li>
            <li>
              <strong className="text-foreground">
                &ldquo;Cleared Sample&rdquo;
              </strong>
              : a Sample for which you hold all rights and permissions required
              under Section 7.2.
            </li>
            <li>
              <strong className="text-foreground">
                &ldquo;Uncleared Sample&rdquo;
              </strong>
              : any Sample that is not a Cleared Sample.
            </li>
          </ul>
        </section>

        {/* 3. Eligibility and Accounts */}
        <section aria-labelledby="section-3" className="space-y-3">
          <h2
            id="section-3"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            3. Eligibility and Accounts
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            3.1 <strong className="text-foreground">Age.</strong> You must be at
            least 18 years old (or the age of majority where you live, if
            higher) to create an account, buy, or sell on the Service.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            3.2{" "}
            <strong className="text-foreground">
              Account security and accuracy.
            </strong>{" "}
            You must provide accurate information and keep it current. You are
            responsible for all activity under your account and for safeguarding
            your credentials. Contact{" "}
            <a
              href="mailto:support@tapegarden.shop"
              className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
            >
              support@tapegarden.shop
            </a>{" "}
            immediately if you suspect unauthorized access.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            3.3{" "}
            <strong className="text-foreground">One person, one account.</strong>{" "}
            You may not create an account for someone else, impersonate any
            person or artist, or open a new account after being suspended or
            banned.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            3.4{" "}
            <strong className="text-foreground">Third-party sign-in.</strong> If
            you sign in with Google, Google&apos;s terms also apply to your use
            of that sign-in service.
          </p>
        </section>

        {/* 4. Producers */}
        <section aria-labelledby="section-4" className="space-y-4">
          <h2
            id="section-4"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            4. Producers
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            4.1{" "}
            <strong className="text-foreground">
              Curated access and upload slots.
            </strong>{" "}
            Selling requires approval via application or invitation, which we
            may grant, decline, or revoke at our discretion. Producers receive a
            limited number of listing slots, which have no cash value, cannot be
            transferred, and may change. You may not circumvent slot limits.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            4.2{" "}
            <strong className="text-foreground">
              Stripe onboarding and legal name.
            </strong>{" "}
            Your Items can be purchased only while you maintain an active Stripe
            Connect account in good standing under the{" "}
            <a
              href="https://stripe.com/legal/connect-account"
              target="_blank"
              rel="noopener noreferrer"
              className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
            >
              Stripe Connected Account Agreement
            </a>
            . Your Stripe-verified legal name appears as the Licensor on License
            Agreements issued to Buyers.
          </p>
          <div className="space-y-2">
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              4.3{" "}
              <strong className="text-foreground">
                Commissions, fees, and payouts.
              </strong>
            </p>
            <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>
                <strong className="text-foreground">Commission:</strong> Tape
                Garden retains a{" "}
                <strong className="text-foreground">10% commission</strong> on
                the gross sale price of each Item. Producers who reach{" "}
                <strong className="text-foreground">
                  $1,500 in gross sales over a rolling 6-month window
                </strong>{" "}
                qualify for a reduced{" "}
                <strong className="text-foreground">7% commission</strong> while
                they remain at or above that threshold.
              </li>
              <li>
                <strong className="text-foreground">
                  Payment processing fees:
                </strong>{" "}
                Stripe&apos;s payment processing fees are deducted separately
                from each purchase. The remainder (
                <code className="text-xs sm:text-sm bg-muted px-1.5 py-0.5 rounded text-foreground">
                  gross sale price − platform commission − Stripe payment
                  processing fees
                </code>
                ) is transferred to your Stripe account upon purchase.
              </li>
              <li>
                <strong className="text-foreground">
                  Payouts and minimum threshold:
                </strong>{" "}
                Tape Garden covers Stripe&apos;s per-payout fees. Payouts from
                your Stripe account to your linked payout method require a
                minimum available balance of{" "}
                <strong className="text-foreground">$50</strong>.
              </li>
              <li>
                <strong className="text-foreground">Changes:</strong> We may
                adjust commission rates or payout thresholds with at least 30
                days&apos; notice. Changes apply only to sales completed after
                they take effect.
              </li>
            </ul>
          </div>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            4.4 <strong className="text-foreground">Taxes.</strong> You are
            solely responsible for all taxes on your earnings. Stripe may
            collect tax information and issue tax forms as required by law.
          </p>
          <div className="space-y-2">
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              4.5{" "}
              <strong className="text-foreground">Producer warranties.</strong>{" "}
              Each time you upload Content or list an Item, you represent and
              warrant that:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>
                (a) you created it, or own or control{" "}
                <strong className="text-foreground">all</strong> rights needed
                to sell and license it under these Terms and the applicable
                License Agreement;
              </li>
              <li>
                (b) any Sample it contains is a{" "}
                <strong className="text-foreground">Cleared Sample</strong>{" "}
                (Section 7);
              </li>
              <li>
                (c) it does not infringe or misappropriate any copyright,
                trademark, publicity, privacy, or other third-party right;
              </li>
              <li>
                (d) it complies with the Content Standards in Section 6; and
              </li>
              <li>
                (e) all metadata (including title, BPM, key, genre, tags, and
                license terms) is accurate and not misleading.
              </li>
            </ul>
          </div>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            4.6{" "}
            <strong className="text-foreground">
              License to Tape Garden.
            </strong>{" "}
            You retain ownership of your Content. You grant Tape Garden a
            worldwide, non-exclusive, royalty-free license to host, store, copy,
            transcode, watermark, stream previews of, display, index (including
            via vector embeddings of catalog metadata for search and discovery),
            and promote your Content solely to operate and promote the Service.
            This license ends when you remove your Content, except for copies
            needed to deliver past purchases, maintain licensing records, or
            preserve promotional materials already created.
          </p>
          <p className="text-sm sm:text-base font-medium text-foreground leading-relaxed">
            We do not use your Content to train generative AI models.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            4.7{" "}
            <strong className="text-foreground">Licensing to Buyers.</strong>{" "}
            Upon purchase, you grant the Buyer the license set out in the
            applicable License Agreement. You may not revoke a valid license
            except as permitted by that License Agreement.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            4.8{" "}
            <strong className="text-foreground">
              Refunds and chargebacks.
            </strong>{" "}
            Because Tape Garden collects payments and transfers proceeds to
            Producers, if a refund is issued or a chargeback is lost on your
            sale, you authorize Tape Garden to recover your share plus any
            associated dispute fees by reversing the transfer, deducting from
            your balance or future payouts, or billing you directly.
          </p>
        </section>

        {/* 5. Buyers and Purchases */}
        <section aria-labelledby="section-5" className="space-y-3">
          <h2
            id="section-5"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            5. Buyers and Purchases
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            5.1{" "}
            <strong className="text-foreground">License, not ownership.</strong>{" "}
            Unless a License Agreement states otherwise, purchasing an Item
            grants a{" "}
            <strong className="text-foreground">non-exclusive license</strong>
            —not ownership of the Item or its copyright. Usage limits and
            publishing splits are governed by the License Agreement.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            5.2{" "}
            <strong className="text-foreground">Payment and upgrades.</strong>{" "}
            Stripe processes payments in USD unless stated otherwise. If you
            upgrade a Limited Beat license to Premium-Unlimited, the amount paid
            for the Limited license may be credited toward the upgrade as shown
            at checkout; the new License Agreement replaces the prior one.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            5.3{" "}
            <strong className="text-foreground">Downloads and records.</strong>{" "}
            Download links are temporary and may be rate-limited.{" "}
            <strong className="text-foreground">
              Download and back up your files and License Agreements.
            </strong>{" "}
            We make purchase records and License Agreements available in your
            account while Tape Garden continues to operate, but cannot guarantee
            access if the Service shuts down.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            5.4{" "}
            <strong className="text-foreground">
              All sales final; chargebacks.
            </strong>{" "}
            Because Items are digital goods delivered immediately,{" "}
            <strong className="text-foreground">
              all sales are final and Tape Garden is not obligated to issue
              refunds.
            </strong>{" "}
            Refund requests, quality issues, and licensing disputes are between
            the Buyer and the Producer (Section 13). We may, at our discretion,
            facilitate a Producer-approved refund or issue one where required by
            law. Contact the Producer or us before filing a payment dispute;
            bad-faith chargebacks may result in account suspension.
          </p>
        </section>

        {/* 6. Content Standards */}
        <section aria-labelledby="section-6" className="space-y-3">
          <h2
            id="section-6"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            6. Content Standards
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            These standards apply to <strong className="text-foreground">all</strong>{" "}
            Content, including audio, stems, cover art, titles, descriptions,
            tags, display names, avatars, bios, and links.
          </p>
          <div className="space-y-2">
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              6.1{" "}
              <strong className="text-foreground">Prohibited Content.</strong>{" "}
              You may not upload, post, or display Content that contains or
              promotes:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>
                <strong className="text-foreground">Uncleared Samples</strong>{" "}
                (Section 7) or other intellectual property violations
                (copyrighted images, logos, trademarks, album art, or likenesses
                without permission);
              </li>
              <li>
                <strong className="text-foreground">
                  Graphic violence or gore
                </strong>{" "}
                (realistic blood, mutilation, death, or glorification of
                real-world violence);
              </li>
              <li>
                <strong className="text-foreground">
                  Hate speech or slurs
                </strong>{" "}
                targeting protected characteristics, or hateful
                symbols/imagery;
              </li>
              <li>
                <strong className="text-foreground">Sexual content</strong>,
                including nudity or sexually explicit/suggestive imagery or text
                (
                <strong className="text-foreground">
                  sexual content involving minors is strictly prohibited and
                  will be reported to authorities
                </strong>
                );
              </li>
              <li>
                <strong className="text-foreground">
                  Harassment, threats, doxxing, or illegal activity
                </strong>{" "}
                (including terrorism, self-harm, or trafficking);
              </li>
              <li>
                <strong className="text-foreground">
                  Impersonation, deception, or misleading metadata/cover art
                </strong>
                ; or
              </li>
              <li>
                <strong className="text-foreground">
                  Malware, corrupted files, or misrepresented files
                </strong>
                .
              </li>
            </ul>
          </div>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            6.2 <strong className="text-foreground">Explicit audio.</strong>{" "}
            Explicit language in audio (such as vocal tags or chops) is allowed,
            provided it does not include slurs or hate speech. Tape
            Garden&apos;s moderators have final discretion over whether Content
            meets the Service&apos;s curated standards and may remove Content
            even if it is not illegal.
          </p>
        </section>

        {/* 7. Samples Policy */}
        <section aria-labelledby="section-7" className="space-y-3">
          <h2
            id="section-7"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            7. Samples Policy
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            7.1{" "}
            <strong className="text-foreground">Cleared Samples only.</strong>{" "}
            You may include Samples in your Content{" "}
            <strong className="text-foreground">
              only if they are Cleared Samples. Uncleared Samples are strictly
              prohibited.
            </strong>
          </p>
          <div className="space-y-2">
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              7.2{" "}
              <strong className="text-foreground">
                What &ldquo;cleared&rdquo; means.
              </strong>{" "}
              A Sample is cleared only if you hold every right and permission
              required from all relevant rights holders (typically both the
              sound recording owner and composition/publishing owner) to:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>(a) include the Sample in your Item;</li>
              <li>
                (b) sell and license the Item to Buyers through Tape Garden; and
              </li>
              <li>
                (c) permit Buyers to use the Item under the applicable License
                Agreement, including commercial release, streaming, and
                monetization.
              </li>
            </ul>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Royalty-free library samples qualify only if the library&apos;s
              license permits use in works sold or licensed to third parties; a
              license covering only your own releases is not sufficient.
            </p>
          </div>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            7.3{" "}
            <strong className="text-foreground">Proof of clearance.</strong>{" "}
            Tape Garden does not pre-screen clearances;{" "}
            <strong className="text-foreground">
              you alone are responsible for them.
            </strong>{" "}
            If we ask, you must provide proof of clearance (such as license
            agreements or library terms) within 14 days.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            7.4 <strong className="text-foreground">Sample Packs.</strong> You
            may not resell, repackage, or redistribute sounds from other sample
            packs, sound libraries, presets, or recordings unless you hold
            explicit written rights to redistribute them as part of a sample
            pack.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            7.5 <strong className="text-foreground">Enforcement.</strong> If we
            find or receive a credible claim that Content contains an Uncleared
            Sample—or if you fail to provide proof of clearance—we may remove
            the Item, suspend or permanently ban your account, hold payouts
            during investigation, recover refund/chargeback amounts (Section
            4.8), and disclose your identity and contact details to rights
            holders or affected Buyers where permitted or required by law.
          </p>
        </section>

        {/* 8. Copyright Infringement Process */}
        <section aria-labelledby="section-8" className="space-y-4">
          <h2
            id="section-8"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            8. Copyright Infringement Process
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            We respond promptly to notices of claimed copyright infringement.
          </p>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              8.1 Submitting a notice
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Submit a notice through our{" "}
              <Link
                href="/report"
                className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 font-semibold transition-colors"
              >
                Report page
              </Link>{" "}
              (select &ldquo;Copyright Infringement&rdquo;) or email{" "}
              <a
                href="mailto:copyright@tapegarden.shop"
                className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
              >
                copyright@tapegarden.shop
              </a>{" "}
              with:
            </p>
            <ol className="list-decimal pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>Your physical or electronic signature;</li>
              <li>
                Identification of the copyrighted work (a link to the original
                is helpful);
              </li>
              <li>
                Identification of the allegedly infringing material and its URL
                on the Service;
              </li>
              <li>Your name, address, phone number, and email;</li>
              <li>
                A statement that you have a good-faith belief the use is not
                authorized by the copyright owner, its agent, or the law; and
              </li>
              <li>
                A statement,{" "}
                <strong className="text-foreground">
                  under penalty of perjury
                </strong>
                , that the information is accurate and that you are the
                copyright owner or authorized to act for the owner.
              </li>
            </ol>
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              8.2 Review and removal
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              We review notices for completeness and may dismiss incomplete
              submissions or request more detail. If a notice is valid, we
              promptly remove or disable access to the reported Content, notify
              the Producer, and record the incident on the Producer&apos;s
              moderation history.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              8.3 Counter-notices
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              If you believe your Content was removed by mistake or
              misidentification, email{" "}
              <a
                href="mailto:copyright@tapegarden.shop"
                className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
              >
                copyright@tapegarden.shop
              </a>{" "}
              with:
            </p>
            <ol className="list-decimal pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>Your physical or electronic signature;</li>
              <li>
                Identification of the removed Content and where it appeared;
              </li>
              <li>
                A statement,{" "}
                <strong className="text-foreground">
                  under penalty of perjury
                </strong>
                , that you have a good-faith belief the Content was removed due
                to mistake or misidentification; and
              </li>
              <li>
                Your name, address, and phone number, plus a statement
                consenting to the jurisdiction of the federal district court for
                your address (or, if outside the U.S., any judicial district
                where Tape Garden may be found) and accepting service of process
                from the original complainant.
              </li>
            </ol>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              We forward valid counter-notices to the original complainant. If
              they do not notify us within{" "}
              <strong className="text-foreground">10–14 business days</strong>{" "}
              that they have filed a court action, we may restore the Content at
              our discretion.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              8.4 Misrepresentation and bans
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Knowingly making a material misrepresentation in a notice or
              counter-notice may result in liability under 17 U.S.C. § 512(f)
              and account termination. We may permanently ban infringers,
              including on a first offense, at our discretion.
            </p>
          </div>
        </section>

        {/* 9. Moderation and Enforcement */}
        <section aria-labelledby="section-9" className="space-y-3">
          <h2
            id="section-9"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            9. Moderation and Enforcement
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            9.1{" "}
            <strong className="text-foreground">
              Discretionary enforcement.
            </strong>{" "}
            We may review, refuse, hide, suspend, or remove any Content or Item,
            and restrict, suspend, or permanently ban any account,{" "}
            <strong className="text-foreground">with or without notice</strong>,
            if we reasonably believe it violates these Terms, creates legal
            risk, or harms the Service or its users.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            9.2{" "}
            <strong className="text-foreground">No fixed strike system.</strong>{" "}
            Any violation may result in a permanent ban on the first offense
            depending on severity, intent, moderation history, and risk to
            users or the Service.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            9.3 <strong className="text-foreground">Notice and appeal.</strong>{" "}
            We will generally notify you by email when acting on your Content or
            account unless doing so would be unlawful or create a safety or
            legal risk. You may appeal within 14 days by replying to that email
            or contacting{" "}
            <a
              href="mailto:support@tapegarden.shop"
              className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
            >
              support@tapegarden.shop
            </a>
            . Appeal decisions are final.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            9.4 <strong className="text-foreground">Removed Items.</strong>{" "}
            Removed or suspended Items may stop counting against upload slots.
            Re-uploading removed Content or evading enforcement is a separate
            violation. If a purchased Item is removed, we may notify affected
            Buyers; a License Agreement may not shield a Buyer from third-party
            infringement claims.
          </p>
        </section>

        {/* 10. Prohibited Conduct */}
        <section aria-labelledby="section-10" className="space-y-3">
          <h2
            id="section-10"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            10. Prohibited Conduct
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            You agree not to:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
            <li>violate any law or infringe any third-party right;</li>
            <li>
              redistribute downloaded files or use Items beyond your license;
            </li>
            <li>
              scrape, rip, or download preview audio or other Content without
              permission;
            </li>
            <li>
              circumvent watermarks, download limits, rate limits, slot limits,
              or security controls;
            </li>
            <li>manipulate sales, saves, or search rankings;</li>
            <li>submit false reports, chargebacks, or copyright claims;</li>
            <li>
              use bots or automated tools against the Service without written
              permission;
            </li>
            <li>
              use Content from the Service to train AI or machine-learning
              models without the rights holder&apos;s permission; or
            </li>
            <li>harass other users or Tape Garden staff.</li>
          </ul>
        </section>

        {/* 11. Tape Garden's Intellectual Property and Third-Party Services */}
        <section aria-labelledby="section-11" className="space-y-3">
          <h2
            id="section-11"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            11. Tape Garden&apos;s Intellectual Property and Third-Party Services
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            The Service—including its design, software, logos, and the
            &ldquo;Tape Garden&rdquo; name—belongs to Tape Garden or its
            licensors. We grant you a limited, revocable, non-transferable
            license to use the Service in accordance with these Terms.
          </p>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            The Service relies on third-party providers (including Stripe for
            payments and Google for optional sign-in) and may link to external
            sites such as Producer social profiles. Their own terms and privacy
            policies apply, and we are not responsible for third-party services
            or links.
          </p>
        </section>

        {/* 12. Termination and Discontinuation */}
        <section aria-labelledby="section-12" className="space-y-3">
          <h2
            id="section-12"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            12. Termination and Discontinuation
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            You may delete your account at any time in your account settings. We
            may suspend or ban accounts as described in these Terms, and we may
            discontinue the Service at any time. Upon termination or
            discontinuation:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
            <li>
              validly purchased Buyer licenses remain in effect under their
              License Agreements;
            </li>
            <li>
              undisputed earned Producer payouts will be paid out from your
              Stripe account to your linked payout method subject to the $50
              minimum threshold (or regardless of the minimum if Tape Garden
              discontinues the Service), less any holds or recoveries under
              Sections 4.8 or 7.5; and
            </li>
            <li>Sections 4.5, 4.8, 5.1, 5.4, 7.5, 8.4, and 11–18 survive.</li>
          </ul>
        </section>

        {/* 13. Tape Garden's Role and Disclaimer of Warranties */}
        <section aria-labelledby="section-13" className="space-y-3">
          <h2
            id="section-13"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            13. Tape Garden&apos;s Role and Disclaimer of Warranties
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            Tape Garden operates a marketplace where independent Producers
            license their work directly to Buyers. Tape Garden:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
            <li>
              <strong className="text-foreground">is not a party</strong> to any
              License Agreement;
            </li>
            <li>
              <strong className="text-foreground">
                does not create, own, or pre-screen
              </strong>{" "}
              Items, and{" "}
              <strong className="text-foreground">does not verify</strong>{" "}
              ownership or sample clearances; and
            </li>
            <li>
              <strong className="text-foreground">makes no warranties</strong>
              —express or implied, including merchantability, fitness for a
              particular purpose, or non-infringement—that any Item is original,
              cleared, error-free, or suitable for any use.
            </li>
          </ul>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            The Service is provided{" "}
            <strong className="text-foreground">
              &ldquo;as is&rdquo; and &ldquo;as available.&rdquo;
            </strong>{" "}
            Producers are solely responsible for their Content. All disputes
            regarding an Item, license, Sample, refund, or copyright claim are{" "}
            <strong className="text-foreground">
              solely between the Buyer, the Producer, and any third-party rights
              holder
            </strong>
            , not Tape Garden.
          </p>
        </section>

        {/* 14. Indemnification */}
        <section aria-labelledby="section-14" className="space-y-3">
          <h2
            id="section-14"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            14. Indemnification
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            You agree to{" "}
            <strong className="text-foreground">
              defend, indemnify, and hold harmless
            </strong>{" "}
            Tape Garden and its owners, affiliates, officers, employees, and
            agents from and against any claims, damages, losses, liabilities,
            and expenses (including reasonable attorneys&apos; fees) arising out
            of or related to:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
            <li>
              your Content (including any Uncleared Samples or alleged
              infringement);
            </li>
            <li>your use of the Service or any Item;</li>
            <li>
              your breach of these Terms or any License Agreement; or
            </li>
            <li>your violation of any law or third-party right.</li>
          </ul>
        </section>

        {/* 15. Limitation of Liability */}
        <section aria-labelledby="section-15" className="space-y-3">
          <h2
            id="section-15"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            15. Limitation of Liability
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            To the fullest extent permitted by law:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted-foreground leading-relaxed">
            <li>
              Tape Garden is{" "}
              <strong className="text-foreground">not liable</strong> for any
              indirect, incidental, special, consequential, or punitive damages,
              or for any loss of profits, revenue, royalties, data, or goodwill
              (including damages arising from content takedowns, Uncleared
              Samples, or disputes between users), even if advised of the
              possibility of such damages; and
            </li>
            <li>
              Tape Garden&apos;s total aggregate liability for any claim arising
              out of or relating to the Service or these Terms will not exceed{" "}
              <strong className="text-foreground">
                the total platform commission fees you actually paid to Tape
                Garden in the 12 months immediately preceding the event giving
                rise to the claim
              </strong>{" "}
              (which is <strong className="text-foreground">$0</strong> if you
              have not paid platform fees to Tape Garden).
            </li>
          </ul>
        </section>

        {/* 16. Governing Law */}
        <section aria-labelledby="section-16" className="space-y-3">
          <h2
            id="section-16"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            16. Governing Law
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            These Terms are governed by the laws of the State of New Jersey,
            United States, without regard to conflict-of-laws principles. Any
            dispute will be resolved exclusively in the state or federal courts
            located in New Jersey.
          </p>
        </section>

        {/* 17. Changes to These Terms */}
        <section aria-labelledby="section-17" className="space-y-3">
          <h2
            id="section-17"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            17. Changes to These Terms
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            We may update these Terms from time to time. For material changes,
            we will notify you (for example, by email or a notice on the
            Service) at least 14 days before they take effect. Continued use of
            the Service after the effective date constitutes acceptance of the
            updated Terms.
          </p>
        </section>

        {/* 18. General and Contact */}
        <section
          aria-labelledby="section-18"
          className="space-y-3 border-t border-border/60 pt-8"
        >
          <h2
            id="section-18"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            18. General and Contact
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            These Terms, the{" "}
            <Link
              href="/privacy"
              className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
            >
              Privacy Policy
            </Link>
            , and any License Agreements are the entire agreement between you
            and Tape Garden regarding the Service. If any provision is
            unenforceable, the remainder stays in effect. Failure to enforce a
            provision is not a waiver. You may not assign these Terms without
            our consent.
          </p>
          <div className="text-sm sm:text-base text-muted-foreground leading-relaxed space-y-1 pt-2">
            <p className="font-medium text-foreground">Tape Garden</p>
            <p>
              General support:{" "}
              <a
                href="mailto:support@tapegarden.shop"
                className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
              >
                support@tapegarden.shop
              </a>
            </p>
            <p>
              Copyright notices:{" "}
              <a
                href="mailto:copyright@tapegarden.shop"
                className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
              >
                copyright@tapegarden.shop
              </a>
            </p>
          </div>
        </section>
      </article>
    </main>
  );
}

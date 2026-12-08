import type { Metadata } from "next";
import Link from "next/link";
import { Shield } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Privacy Policy | Tape Garden",
  description:
    "How Tape Garden collects, uses, shares, and protects personal information.",
};

const collectedCategories = [
  {
    category: "Account",
    what: "Email address, display name, hashed password, account role",
    when: "Sign-up / sign-in",
  },
  {
    category: "Google sign-in",
    what: "Name, email address, and profile photo shared by Google",
    when: 'If you use "Continue with Google"',
  },
  {
    category: "Producer application",
    what: "Email, display name, portfolio URL, optional cover note",
    when: "When you apply to sell",
  },
  {
    category: "Producer profile",
    what: "Bio, social links, avatar, profile design preferences",
    when: "When you set up your public profile",
  },
  {
    category: "Content",
    what: "Audio files, stems, previews, cover art, titles, descriptions, tags, BPM/key, pricing",
    when: "When you upload Items",
  },
  {
    category: "Purchases",
    what: "Items purchased, license type, price, upgrade history, legal name (collected at checkout)",
    when: "When you buy",
  },
  {
    category: "Reports and appeals",
    what: "Name, email, description, links to original works, rights-holder attestation, counter-notice details",
    when: "When you submit a report, copyright notice, or appeal",
  },
  {
    category: "Feedback and support",
    what: "Messages and feedback category",
    when: "When you contact us",
  },
  {
    category: "Saved items",
    what: "Items you save to your collection",
    when: "When you save an Item",
  },
];

const retentionSchedule = [
  {
    data: "Account and profile data",
    retention:
      "While your account is active; deleted within 30 days of a deletion request, except as listed below.",
  },
  {
    data: "Purchase records and License Agreements",
    retention:
      "For as long as Tape Garden continues to operate, and as required for tax and accounting records (kept even after account deletion).",
  },
  {
    data: "Producer Content",
    retention:
      "Removed from public view when deleted; copies needed to deliver past purchases may be retained while Tape Garden operates.",
  },
  {
    data: "Reports, copyright notices, and moderation history",
    retention:
      "For as long as Tape Garden determines is needed for enforcement, moderation records, or legal claims.",
  },
  {
    data: "Server logs",
    retention: "Up to 90 days, unless needed for a security investigation.",
  },
];

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-background py-12 px-4 sm:px-6">
      <article className="max-w-3xl mx-auto space-y-10">
        {/* Header */}
        <header className="space-y-4 border-b border-border/60 pb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-leaf-500/10 border border-leaf-500/20 text-leaf-300 text-xs font-semibold">
            <Shield className="w-3.5 h-3.5" />
            Legal
          </div>
          <h1 className="text-3xl sm:text-4xl font-lexend font-bold tracking-tight text-foreground">
            Privacy Policy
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

        {/* 1. Who We Are */}
        <section aria-labelledby="section-1" className="space-y-3">
          <h2
            id="section-1"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            1. Who We Are
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            This Privacy Policy explains how{" "}
            <strong className="text-foreground">Tape Garden</strong> (&ldquo;
            <strong className="text-foreground">we</strong>,&rdquo; &ldquo;
            <strong className="text-foreground">us</strong>,&rdquo; or &ldquo;
            <strong className="text-foreground">our</strong>&rdquo;) collects,
            uses, shares, and protects personal information when you use the
            Tape Garden website and marketplace (the &ldquo;
            <strong className="text-foreground">Service</strong>&rdquo;). Read
            this together with our{" "}
            <Link
              href="/terms"
              className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
            >
              Terms of Service
            </Link>
            .
          </p>
        </section>

        {/* 2. Information We Collect */}
        <section aria-labelledby="section-2" className="space-y-6">
          <h2
            id="section-2"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            2. Information We Collect
          </h2>

          <div className="space-y-3">
            <h3 className="text-base font-lexend font-medium text-foreground">
              2.1 Information you give us
            </h3>
            <Card className="overflow-hidden py-0">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border/60 bg-muted/30">
                      <tr>
                        <th className="px-4 py-3 font-semibold text-foreground whitespace-nowrap">
                          Category
                        </th>
                        <th className="px-4 py-3 font-semibold text-foreground">
                          What we collect
                        </th>
                        <th className="px-4 py-3 font-semibold text-foreground">
                          When
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40 text-muted-foreground">
                      {collectedCategories.map((row) => (
                        <tr key={row.category} className="align-top">
                          <td className="px-4 py-3 font-medium text-foreground whitespace-nowrap">
                            {row.category}
                          </td>
                          <td className="px-4 py-3 leading-relaxed">
                            {row.what}
                          </td>
                          <td className="px-4 py-3 leading-relaxed">
                            {row.when}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              2.2 Payment information
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              <strong className="text-foreground">Stripe</strong> processes all
              payments.{" "}
              <strong className="text-foreground">
                We never receive or store your full card number.
              </strong>{" "}
              Stripe shares limited details with us, such as legal name, email,
              billing country, transaction IDs, and payment status. Producers
              using <strong className="text-foreground">Stripe Connect</strong>{" "}
              provide identity, tax, and payout details directly to Stripe; we
              receive only your Stripe account ID, onboarding status, and
              verified legal name.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              2.3 Information collected automatically
            </h3>
            <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>
                <strong className="text-foreground">Device and log data:</strong>{" "}
                IP address, browser and device type, pages accessed, timestamps,
                and error logs recorded by our hosting providers.
              </li>
              <li>
                <strong className="text-foreground">
                  Essential cookies and browser storage:
                </strong>{" "}
                We use only what the Service needs to function, such as keeping
                you signed in, securing your session, and saving your cart in
                browser storage.{" "}
                <strong className="text-foreground">
                  We do not use advertising or tracking cookies.
                </strong>
              </li>
              <li>
                <strong className="text-foreground">Usage data:</strong>{" "}
                Searches, audio preview plays, and download events (including
                download rate limits).
              </li>
            </ul>
          </div>
        </section>

        {/* 3. How We Use Information */}
        <section aria-labelledby="section-3" className="space-y-3">
          <h2
            id="section-3"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            3. How We Use Information
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            We use personal information to:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted-foreground leading-relaxed">
            <li>
              <strong className="text-foreground">Operate the Service:</strong>{" "}
              manage accounts, Producer applications, Item hosting, checkout,
              downloads, and License Agreements.
            </li>
            <li>
              <strong className="text-foreground">
                Process Producer payouts:
              </strong>{" "}
              track sales volume, calculate commissions, and transfer payouts
              through Stripe Connect.
            </li>
            <li>
              <strong className="text-foreground">
                Power search and discovery:
              </strong>{" "}
              index catalog metadata (including vector embeddings of catalog
              metadata) for search and recommendations.
            </li>
            <li>
              <strong className="text-foreground">
                Send transactional communications:
              </strong>{" "}
              receipts, license delivery, application decisions, moderation
              notices, and security alerts.
            </li>
            <li>
              <strong className="text-foreground">
                Protect trust and safety:
              </strong>{" "}
              moderate Content, handle copyright notices and counter-notices,
              prevent fraud, and enforce our Terms.
            </li>
            <li>
              <strong className="text-foreground">
                Meet legal and financial obligations:
              </strong>{" "}
              maintain tax and accounting records and respond to lawful
              requests.
            </li>
            <li>
              <strong className="text-foreground">Improve the Service:</strong>{" "}
              fix bugs, monitor performance, and build features.
            </li>
          </ul>
          <div className="pt-2 space-y-1 text-sm sm:text-base font-medium text-foreground">
            <p>
              We do not sell your personal information or share it for targeted
              advertising.
            </p>
            <p>We do not use your Content to train generative AI models.</p>
          </div>
        </section>

        {/* 4. How We Share Information */}
        <section aria-labelledby="section-4" className="space-y-6">
          <h2
            id="section-4"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            4. How We Share Information
          </h2>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              4.1 Between Buyers and Producers
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Licensing music requires identifying both parties:
            </p>
            <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>
                <strong className="text-foreground">Buyers:</strong> Your{" "}
                <strong className="text-foreground">legal name</strong> and
                purchase details (Item, license tier, date, License ID) appear
                on the License Agreement, which the{" "}
                <strong className="text-foreground">Producer</strong> can view.
              </li>
              <li>
                <strong className="text-foreground">Producers:</strong> Your{" "}
                <strong className="text-foreground">legal name</strong> (as
                verified by Stripe) appears as the Licensor on License
                Agreements issued to{" "}
                <strong className="text-foreground">Buyers</strong>. Your
                display name, bio, avatar, social links, and published Items are{" "}
                <strong className="text-foreground">public</strong>.
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              4.2 Service providers
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              We share information with third-party providers that process it on
              our behalf to run the Service:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-muted-foreground leading-relaxed">
              <li>
                <strong className="text-foreground">Stripe</strong> (payment
                processing, Producer payouts, and identity/tax verification)
              </li>
              <li>
                <strong className="text-foreground">
                  Cloud hosting, database, authentication, and file storage
                  providers
                </strong>
              </li>
              <li>
                <strong className="text-foreground">
                  Search and vector-indexing providers
                </strong>{" "}
                (catalog metadata only)
              </li>
              <li>
                <strong className="text-foreground">
                  Transactional email providers
                </strong>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="text-base font-lexend font-medium text-foreground">
              4.3 Copyright claims and disputes
            </h3>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              If you submit a copyright notice, we may forward it—including your
              name and contact details—to the Producer whose Content was
              reported. If you submit a counter-notice, we forward it, along
              with your name, address, and phone number, to the original
              complainant. We may also share relevant contact information with
              rights holders or affected Buyers where permitted or required by
              law.
            </p>
          </div>
        </section>

        {/* 5. Data Retention */}
        <section aria-labelledby="section-5" className="space-y-4">
          <h2
            id="section-5"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            5. Data Retention
          </h2>
          <Card className="overflow-hidden py-0">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border/60 bg-muted/30">
                    <tr>
                      <th className="px-4 py-3 font-semibold text-foreground">
                        Data
                      </th>
                      <th className="px-4 py-3 font-semibold text-foreground">
                        Retention
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 text-muted-foreground">
                    {retentionSchedule.map((row) => (
                      <tr key={row.data} className="align-top">
                        <td className="px-4 py-3 font-medium text-foreground">
                          {row.data}
                        </td>
                        <td className="px-4 py-3 leading-relaxed">
                          {row.retention}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            You can update your profile or delete your account at any time in
            your account settings (subject to the retention exceptions above).
            If Tape Garden shuts down, we will try to give users reasonable
            notice so they can download their files and License Agreements
            before data is deleted.
          </p>
        </section>

        {/* 6. Security */}
        <section aria-labelledby="section-6" className="space-y-3">
          <h2
            id="section-6"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            6. Security
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            We use reasonable technical and organizational safeguards, including
            HTTPS encryption, role-based access controls, private storage for
            purchased files, time-limited signed download links, and rate
            limiting. No system is completely secure, and we cannot guarantee
            absolute security.
          </p>
        </section>

        {/* 7. Children's Privacy */}
        <section aria-labelledby="section-7" className="space-y-3">
          <h2
            id="section-7"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            7. Children&apos;s Privacy
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            The Service is intended only for people{" "}
            <strong className="text-foreground">18 and older</strong>. We do not
            knowingly collect personal information from anyone under 18. If you
            believe a minor has provided personal information, contact{" "}
            <a
              href="mailto:privacy@tapegarden.shop"
              className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
            >
              privacy@tapegarden.shop
            </a>{" "}
            and we will delete it.
          </p>
        </section>

        {/* 8. Changes to This Policy */}
        <section aria-labelledby="section-8" className="space-y-3">
          <h2
            id="section-8"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            8. Changes to This Policy
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            We may update this Privacy Policy from time to time. For material
            changes, we will notify you by email or through the Service before
            they take effect and update the &ldquo;Last Updated&rdquo; date.
          </p>
        </section>

        {/* 9. Contact Us */}
        <section aria-labelledby="section-9" className="space-y-3 border-t border-border/60 pt-8">
          <h2
            id="section-9"
            className="text-xl font-lexend font-semibold text-foreground"
          >
            9. Contact Us
          </h2>
          <div className="text-sm sm:text-base text-muted-foreground leading-relaxed space-y-1">
            <p className="font-medium text-foreground">Tape Garden</p>
            <p>
              Privacy questions and data requests:{" "}
              <a
                href="mailto:privacy@tapegarden.shop"
                className="text-leaf-300 hover:text-leaf-200 underline underline-offset-4 transition-colors"
              >
                privacy@tapegarden.shop
              </a>
            </p>
          </div>
        </section>
      </article>
    </main>
  );
}

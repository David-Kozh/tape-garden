/**
 * Unified TypeScript Type Definitions for Tape Garden v1.
 * Matches the Firestore database collection configurations defined in the Database Schema.
 */

export type UserRole = "buyer" | "producer" | "admin";

export type ProducerStatus = "pending" | "approved" | "suspended";

export type ItemType = "beat" | "samplePack";

export type LicenseType =
  | "limited"
  | "premium-unlimited"
  | "non-exclusive"
  | "exclusive"
  | "unlimited";

export type PurchaseStatus = "pending" | "completed" | "refunded";

export type ApplicationStatus = "pending" | "approved" | "declined";

/**
 * 1. Users Collection Definition
 * Matches collection `/users`
 */
export interface User {
  uid: string; // Firebase Auth UID
  role: UserRole;
  email: string;
  displayName: string;
  createdAt: Date | string; // ISO 8601 string or Date object

  // Payment Integrations
  stripeCustomerId?: string; // For users who make purchases
  stripeAccountId?: string; // Stripe Connect ID (Producers only)

  // Producer-specific fields (Null or omitted for buyers/admins)
  producerProfile?: {
    status: ProducerStatus;
    allocatedBeatSlots: number; // Limit for beats (grows over time, +2/month up to 50 cap)
    allocatedSamplePackSlots: number; // Limit for sample packs
    lastSlotIncrementDate: Date | string;
    bio: string;
    socialLinks: string[];
    avatarUrl: string;
    backgroundPattern?: string; // ID of the selected Hero Pattern (e.g. 'topography')
    stripeStatus?: "pending" | "active" | "restricted" | null;
    reducedFeeEligible?: boolean; // True if >= $1,500 gross sales in prior 6 completed months (7% platform fee)
    oldestUnpaidFundsAt?: Date | string | null; // Timestamp of oldest unpaid balance (for 2-year holding limit safeguard)
  } | null;
}

/**
 * Beat License Sub-item Interface
 */
export interface BeatLicense {
  type: LicenseType;
  price: number;
  streamCap?: number; // Stream limit for "limited" licenses (default 50,000)
  fileUrl: string; // GCS path to high-quality file / stems (Private bucket)
}

/**
 * 2. Beats Collection Definition
 * Matches collection `/beats`
 */
export interface Beat {
  id: string;
  producerId: string; // Reference to users.uid
  title: string;
  bpm: number;
  key: string;
  tags: string[];
  coverArtUrl?: string;
  status: "draft" | "published" | "hidden" | "suspended";
  createdAt: Date | string;
  updatedAt: Date | string;

  // Audio file stored in GCS (Public-readable/cached preview)
  audioPreviewUrl: string;

  // Available licenses
  licenses: BeatLicense[];

  // Admin curation
  curated?: boolean;
}

/**
 * 3. SamplePacks Collection Definition
 * Matches collection `/samplePacks`
 */
export interface SamplePack {
  id: string;
  producerId: string; // Reference to users.uid
  title: string;
  description: string;
  tags: string[];
  price: number;
  coverArtUrl?: string;
  status: "draft" | "published" | "hidden" | "suspended";
  createdAt: Date | string;
  updatedAt: Date | string;

  // Audio preview medley (Public-readable/cached GCS)
  audioPreviewUrl: string;

  // GCS path to downloadable archive ZIP (Private GCS)
  fileUrl: string;

  // Admin curation
  curated?: boolean;
}

/**
 * 4. Purchases Collection Definition
 * Matches collection `/purchases`
 */
export interface Purchase {
  id: string;
  buyerId: string; // Reference to users.uid
  buyerEmail?: string; // Snapshot of buyer email at checkout
  buyerLegalName?: string; // Snapshot of buyer legal name from Stripe Checkout
  producerId: string; // Reference to users.uid
  producerName?: string; // Denormalized for display
  sellerLegalName?: string; // Snapshot of producer legal name from Stripe Connect
  itemType: ItemType;
  itemId: string; // Reference to beats.id or samplePacks.id
  itemName?: string; // Denormalized for display
  licenseType?: LicenseType; // Present only if itemType == 'beat'
  streamCap?: number | null; // Snapshot of stream cap for limited beat licenses
  licenseFileUrl?: string; // Private GCS path to generated PDF license agreement
  licenseGeneratedAt?: Date | string; // Timestamp when PDF license was generated
  upgradedFromPurchaseId?: string | null; // Reference to prior limited purchase when upgraded
  upgradedToPurchaseId?: string | null; // Reference to new unlimited purchase if superseded
  priorPricePaid?: number | null; // Original limited license price credited toward upgrade
  price: number; // Total amount paid by buyer
  platformFee: number; // Platform fee (10% of gross, or 7% for eligible producers)
  stripeFee?: number; // Stripe processing fee absorbed by producer
  producerPayout: number; // Net amount transferred to producer via Stripe Connect (net - platformFee)
  stripeSessionId: string; // Stripe transaction session reference
  status: PurchaseStatus;
  createdAt: Date | string;
}

/**
 * 5. Applications Collection Definition
 * Matches collection `/applications`
 */
export interface Application {
  id: string;
  email: string;
  displayName: string;
  portfolioUrl: string;
  note?: string; // Optional cover note
  status: ApplicationStatus;
  reviewedBy?: string; // Admin users.uid reference
  reviewedAt?: Date | string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/**
 * 8. Flagged Items Collection
 * Matches collection `/flaggedItems`
 */
export interface FlaggedItem {
  itemId: string;
  itemType: ItemType;
  flaggedBy: string; // Admin UID
  flaggedAt: Date | string;
  reason: string;
  status: "pending" | "reviewed";
  // Denormalized for admin queue display:
  title: string;
  producerId: string;
  producerName: string;
}

/**
 * 6. Producer Sales Summary Collection
 * Matches collection `/producerSalesSummary`
 */
export interface ProducerSalesSummary {
  id: string; // e.g. "{producerId}_YYYY-MM"
  producerId: string; // Reference to `users.uid`
  period: string; // e.g. "YYYY-MM" (America/New_York)
  totalTransactions: number;
  totalRevenue: number; // Net producer payout
  totalGrossRevenue?: number; // Gross item price total (used for 6-month fee tier eligibility)
  updatedAt: Date | string;
}

/**
 * 7. Admin Sales Summary Collection
 * Matches collection `/adminSalesSummary`
 */
export interface AdminSalesSummary {
  id: string; // e.g. "all-time" or "YYYY-MM"
  totalRevenue: number;
  totalTransactions: number;
  totalPlatformFees: number;
  updatedAt: Date | string;
}

export type FeedbackCategory = "bug" | "feature_request" | "ux_issue" | "general";
export type FeedbackStatus = "new" | "reviewed" | "resolved";

/**
 * 8. Feedback Collection
 * Matches collection `/feedback`
 */
export interface Feedback {
  id?: string; // Client-side identifier (document ID)
  producerId: string;
  category: FeedbackCategory;
  message: string;
  status: FeedbackStatus;
  createdAt: Date | string;
}

/**
 * 9. Saved Items Subcollection Definition
 * Matches subcollection `/users/{userId}/savedItems/{itemId}`
 */
export interface SavedItem {
  id: string; // Document ID (matches itemId)
  itemId: string;
  itemType: ItemType;
  title: string;
  producerId: string;
  producerName?: string;
  coverArtUrl?: string;
  audioPreviewUrl?: string;
  price?: number;
  bpm?: number;
  key?: string;
  savedAt: Date | string;
}

export type ReportCaseType =
  | "copyright_infringement"
  | "producer_report"
  | "item_issue";

export type ReportCaseStatus =
  | "open"
  | "under_review"
  | "pending_counter_notice"
  | "content_removed"
  | "resolved"
  | "dismissed";

export interface CaseNoteEntry {
  fromStatus?: ReportCaseStatus;
  newStatus: ReportCaseStatus;
  action: string; // e.g. "takedown_executed", "warning_issued", "dismissed"
  note: string;
  actorId: string; // Admin UID or "system"
  createdAt: Date | string;
}

export interface ReportCaseBase {
  id: string;
  type: ReportCaseType;
  status: ReportCaseStatus;
  reporter: {
    uid?: string; // Present if submitted by a signed-in user
    name: string;
    email: string;
  };
  description: string;
  caseNotes: CaseNoteEntry[];
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface CopyrightInfringementCase extends ReportCaseBase {
  type: "copyright_infringement";
  target: {
    itemType: ItemType;
    itemId: string;
    producerId: string;
    itemTitle?: string; // Denormalized for admin queue
  };
  originalWorkUrl?: string;
  rightsHolderAttestation: boolean;
  counterNoticeDeadline?: Date | string;
}

export interface ProducerReportCase extends ReportCaseBase {
  type: "producer_report";
  target: {
    producerId: string;
    producerName?: string;
  };
  reason: "impersonation" | "fraud" | "harassment" | "other";
}

export interface ItemIssueCase extends ReportCaseBase {
  type: "item_issue";
  target: {
    itemType: ItemType;
    itemId: string;
    producerId: string;
    itemTitle?: string;
  };
  reason:
    | "corrupted_file"
    | "misleading_metadata"
    | "inappropriate_content"
    | "other";
}

/**
 * 10. Report Cases Collection Definition
 * Matches collection `/reportCases`
 */
export type ReportCase =
  | CopyrightInfringementCase
  | ProducerReportCase
  | ItemIssueCase;

export type PayoutStatus =
  | "locking"
  | "pending"
  | "in_transit"
  | "paid"
  | "failed"
  | "canceled";

export type PayoutTrigger = "manual" | "aging_auto_sweep";

/**
 * 11. Producer Payouts Collection Definition
 * Matches collection `/payouts/{producerId}_{YYYY-MM}`
 */
export interface ProducerPayout {
  id: string; // "{producerId}_{YYYY-MM}"
  producerId: string;
  stripeAccountId: string;
  period: string; // "YYYY-MM" in America/New_York
  stripePayoutId?: string | null;
  amountCents: number;
  currency: "usd";
  status: PayoutStatus;
  attemptCount: number;
  trigger: PayoutTrigger;
  failureMessage?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

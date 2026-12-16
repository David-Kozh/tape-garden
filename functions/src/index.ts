import * as functions from "firebase-functions/v1";
import * as admin from "firebase-admin";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { defineSecret } from "firebase-functions/params";
import Stripe from "stripe";
import { Resend } from "resend";
import { algoliasearch } from "algoliasearch";
import {
  renderLicensePdfBuffer,
  resolveSellerLegalNameFromStripe,
} from "./licenses/generateLicensePdf.js";
import {
  BEAT_EMBEDDINGS_COLLECTION,
  buildBeatEmbeddingText,
  didSemanticBeatFieldsChange,
  generateDocumentEmbedding,
  generateDocumentEmbeddingsBatch,
} from "./embeddings.js";

const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");
const resendApiKey = defineSecret("RESEND_API_KEY");
const algoliaAppId = defineSecret("ALGOLIA_APP_ID");
const algoliaAdminKey = defineSecret("ALGOLIA_ADMIN_KEY");
const geminiApiKey = defineSecret("GEMINI_API_KEY");

const ALGOLIA_BEATS_INDEX = "beats";

const STANDARD_PLATFORM_FEE_RATE = 0.10;
const REDUCED_PLATFORM_FEE_RATE = 0.07;
const REDUCED_FEE_SIX_MONTH_GROSS_THRESHOLD = 1500;
const APP_TIMEZONE = "America/New_York";
const MIN_PAYOUT_AMOUNT_CENTS = 5000; // $50.00 minimum available USD balance
const AGING_PAYOUT_THRESHOLD_MONTHS = 22; // 2-month buffer before Stripe's 24-month US holding limit
const PENDING_FUNDS_AGING_BUFFER_MS = 7 * 24 * 60 * 60 * 1000;
const ACTIVE_PAYOUT_STATUSES = new Set(["pending", "in_transit", "paid"]);

/**
 * Formats a Date into a "YYYY-MM" period string in America/New_York (EST/EDT).
 */
function getEasternYearMonth(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  if (!year || !month) {
    throw new Error("Failed to format date in America/New_York timezone.");
  }
  return `${year}-${month}`;
}

/**
 * Returns the previous `count` completed calendar month "YYYY-MM" period strings
 * relative to `referenceDate` in America/New_York (EST/EDT), ordered oldest to newest.
 */
function getPreviousEasternPeriods(count: number, referenceDate: Date = new Date()): string[] {
  const currentPeriod = getEasternYearMonth(referenceDate);
  const [yearStr, monthStr] = currentPeriod.split("-");
  const baseYear = Number(yearStr);
  const baseMonthIndex = Number(monthStr) - 1;

  const periods: string[] = [];
  for (let offset = count; offset >= 1; offset--) {
    const d = new Date(Date.UTC(baseYear, baseMonthIndex - offset, 1));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    periods.push(`${y}-${m}`);
  }
  return periods;
}

/**
 * Returns the Unix timestamp (seconds) of midnight on the 1st of the current
 * calendar month in America/New_York (EST/EDT).
 */
function getEasternMonthStartUnix(date: Date = new Date()): number {
  const period = getEasternYearMonth(date);
  const [yearStr, monthStr] = period.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr); // 1-12
  const approxUtc = new Date(Date.UTC(year, month - 1, 1, 5, 0, 0));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIMEZONE,
    hourCycle: "h23",
    hour: "2-digit",
  }).formatToParts(approxUtc);
  const hourInEt = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  // Midnight on the 1st in America/New_York is 04:00 UTC during EDT or 05:00 UTC during EST.
  const utcHour = hourInEt === 1 ? 4 : 5;
  return Math.floor(Date.UTC(year, month - 1, 1, utcHour, 0, 0) / 1000);
}

/**
 * Returns the next "YYYY-MM" period after the given "YYYY-MM" string.
 */
function getNextEasternPeriod(period: string): string {
  const [yearStr, monthStr] = period.split("-");
  const d = new Date(Date.UTC(Number(yearStr), Number(monthStr), 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Returns a Date representing `now` minus `AGING_PAYOUT_THRESHOLD_MONTHS` calendar months.
 */
function getAgingCutoffDate(now: Date = new Date()): Date {
  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() - AGING_PAYOUT_THRESHOLD_MONTHS,
      now.getUTCDate(),
      now.getUTCHours(),
      now.getUTCMinutes(),
      now.getUTCSeconds()
    )
  );
}

/**
 * Checks whether a producer's `oldestUnpaidFundsAt` timestamp has reached the aging bypass window.
 */
function isAgingBypassEligible(oldestUnpaidFundsAt: unknown, now: Date = new Date()): boolean {
  if (!oldestUnpaidFundsAt) return false;
  let oldestDate: Date | null = null;
  if (
    typeof oldestUnpaidFundsAt === "object" &&
    oldestUnpaidFundsAt !== null &&
    "toDate" in oldestUnpaidFundsAt &&
    typeof (oldestUnpaidFundsAt as { toDate: () => Date }).toDate === "function"
  ) {
    oldestDate = (oldestUnpaidFundsAt as { toDate: () => Date }).toDate();
  } else if (oldestUnpaidFundsAt instanceof Date) {
    oldestDate = oldestUnpaidFundsAt;
  } else if (typeof oldestUnpaidFundsAt === "string" || typeof oldestUnpaidFundsAt === "number") {
    const parsed = new Date(oldestUnpaidFundsAt);
    if (!isNaN(parsed.getTime())) oldestDate = parsed;
  }
  if (!oldestDate) return false;
  return oldestDate.getTime() <= getAgingCutoffDate(now).getTime();
}

function extractUsdBalanceCents(balance: Stripe.Balance): { availableCents: number; pendingCents: number } {
  const availableCents = balance.available.find((b) => b.currency === "usd")?.amount ?? 0;
  const pendingCents = balance.pending.find((b) => b.currency === "usd")?.amount ?? 0;
  return { availableCents, pendingCents };
}

const ALLOWED_ORIGINS = new Set([
  "https://www.tapegarden.shop",
  "https://tapegarden.shop",
  "https://tapegarden--tape-garden.us-east4.hosted.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

function validateAllowedOrigin(rawOrigin: unknown): string {
  if (typeof rawOrigin !== "string" || !rawOrigin.trim()) {
    throw new functions.https.HttpsError("invalid-argument", "The 'origin' parameter is required.");
  }

  let parsed: URL;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    throw new functions.https.HttpsError("invalid-argument", "Invalid origin URL.");
  }

  if (!ALLOWED_ORIGINS.has(parsed.origin)) {
    throw new functions.https.HttpsError("invalid-argument", "Unauthorized origin.");
  }

  return parsed.origin;
}

// Initialize Firebase Admin SDK
admin.initializeApp();

/**
 * Cloud Function Trigger: onUserCreated
 * Automatically executes when a new user registers via Firebase Auth (Email/Password or Google).
 * Provisions the user document in Firestore with role: "buyer" and sets the custom JWT claims.
 */
export const onUserCreatedHandler = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .auth.user()
  .onCreate(async (user) => {
    const { uid, email, displayName } = user;
    const finalEmail = email || "";
    const finalDisplayName = displayName || email?.split("@")[0] || "Anonymous Garden Guest";

    console.log(`[onUserCreated] Initializing profile for user: ${uid} (${finalEmail})`);

    try {
      const db = getFirestore(admin.app(), "tape-garden-db");
      const existingUserDoc = await db.collection("users").doc(uid).get();
      if (existingUserDoc.exists && existingUserDoc.data()?.role && existingUserDoc.data()?.role !== "buyer") {
        console.log(`[onUserCreated] User ${uid} already provisioned as ${existingUserDoc.data()?.role}, skipping buyer default.`);
        return;
      }

      // 1. Assign custom JWT claims (role and boolean flag for client-side and middleware route checking)
      await admin.auth().setCustomUserClaims(uid, {
        role: "buyer",
        buyer: true,
      });
      console.log(`[onUserCreated] Successfully set custom claims (role: buyer) for user: ${uid}`);

      // 2. Provision the database profile document in the /users collection
      await db.collection("users").doc(uid).set({
        uid: uid,
        role: "buyer",
        email: finalEmail,
        displayName: finalDisplayName,
        createdAt: FieldValue.serverTimestamp(),
        stripeCustomerId: null,
      });
      console.log(`[onUserCreated] Successfully created Firestore users document for user: ${uid}`);
    } catch (error) {
      console.error(`[onUserCreated] Error provisioning user profile for ${uid}:`, error);
      throw error;
    }
  });

interface ReviewApplicationData {
  applicationId: string;
  action: "approve" | "decline";
}

/**
 * Cloud Function HTTPS Callable: reviewApplication
 * Admin-only tool for reviewing producer applications.
 * Validates admin status, updates application state, and if approved,
 * provisions the user account in Firebase Auth and Firestore.
 */
export const reviewApplication = functions
  .region("us-east4")
  .runWith({ maxInstances: 10, secrets: [resendApiKey] })
  .https.onCall(async (data: unknown, context) => {
    // 1. Verify that the caller is authenticated and has administrative privileges
    if (!context.auth || (context.auth.token.role !== "admin" && !context.auth.token.admin)) {
      throw new functions.https.HttpsError(
        "permission-denied",
        "Only authenticated administrators are authorized to review applications."
      );
    }

    const { applicationId, action } = (data || {}) as ReviewApplicationData;

    // 2. Validate input fields
    if (!applicationId || !["approve", "decline"].includes(action)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Valid 'applicationId' and 'action' ('approve' or 'decline') are required."
      );
    }

    console.log(`[reviewApplication] Reviewing application ${applicationId} with action: ${action}`);

    const db = getFirestore(admin.app(), "tape-garden-db");
    const appRef = db.collection("applications").doc(applicationId);

    try {
      return await db.runTransaction(async (transaction) => {
        const appDoc = await transaction.get(appRef);
        if (!appDoc.exists) {
          throw new functions.https.HttpsError("not-found", "Application not found.");
        }

        const appData = appDoc.data()!;
        if (appData.status !== "pending") {
          throw new functions.https.HttpsError("failed-precondition", "Application is no longer pending.");
        }

        const { email, displayName } = appData;

        if (action === "approve") {
          // Provision Producer Account
          let uid: string;
          let isNewUser = false;
          try {
            const userRecord = await admin.auth().getUserByEmail(email);
            uid = userRecord.uid;
            console.log(`[reviewApplication] Existing Firebase Auth user found with UID: ${uid}`);
          } catch (error) {
            const authErr = error as { code?: string };
            if (authErr.code === "auth/user-not-found") {
              const userRecord = await admin.auth().createUser({
                email,
                displayName,
                password: Math.random().toString(36).slice(-10) + "Prod!" + Math.random().toString(36).slice(-2).toUpperCase(),
              });
              uid = userRecord.uid;
              isNewUser = true;
              console.log(`[reviewApplication] Firebase Auth user created with UID: ${uid}`);
            } else {
              throw error;
            }
          }

          // Assign producer custom claims
          await admin.auth().setCustomUserClaims(uid, {
            role: "producer",
            producer: true,
          });

          // Generate password reset link for new or existing users to set their password
          let resetLink = "";
          try {
            const firebaseResetLink = await admin.auth().generatePasswordResetLink(email);
            const parsedUrl = new URL(firebaseResetLink);
            const oobCode = parsedUrl.searchParams.get("oobCode");
            resetLink = oobCode
              ? `https://www.tapegarden.shop/welcome?oobCode=${encodeURIComponent(oobCode)}`
              : firebaseResetLink;
          } catch (e) {
            console.error(`[reviewApplication] Could not generate reset link for ${email}`, e);
          }

          const userRef = db.collection("users").doc(uid);
          const producerProfile = {
            status: "approved",
            allocatedBeatSlots: 2,
            allocatedSamplePackSlots: 2,
            lastSlotIncrementDate: FieldValue.serverTimestamp(),
            reducedFeeEligible: false,
            bio: "",
            socialLinks: [],
            avatarUrl: "",
          };

          if (isNewUser) {
            transaction.set(userRef, {
              uid: uid,
              role: "producer",
              email: email,
              displayName: displayName,
              createdAt: FieldValue.serverTimestamp(),
              stripeCustomerId: null,
              stripeAccountId: null,
              producerProfile: producerProfile,
            });
          } else {
            transaction.set(userRef, {
              role: "producer",
              stripeAccountId: null,
              producerProfile: producerProfile,
            }, { merge: true });
          }

          console.log(`[reviewApplication] Sending approval email to ${email}.`);
          try {
            const resend = new Resend(resendApiKey.value());
            await resend.emails.send({
              from: "Tape Garden <notifications@mail.tapegarden.shop>",
              to: email,
              subject: "Welcome to Tape Garden",
              html: `<p>Hi ${displayName},</p><p>Your producer application for Tape Garden has been approved.</p><p>To get started, please <a href="${resetLink}">set your password</a> to log in and set up Stripe Connect.</p>`
            });
          } catch (e) {
            console.error("[reviewApplication] Failed to send approval email:", e);
          }
        } else {
          console.log(`[reviewApplication] Sending decline email to ${email}.`);
          try {
            const resend = new Resend(resendApiKey.value());
            await resend.emails.send({
              from: "Tape Garden <notifications@mail.tapegarden.shop>",
              to: email,
              subject: "Update on your Tape Garden Application",
              html: `<p>Hi ${displayName},</p><p>Thank you for applying to Tape Garden. Unfortunately, we are unable to accept your application at this time.</p><p>We appreciate your interest and encourage you to re-apply in the future.</p>`
            });
          } catch (e) {
            console.error("[reviewApplication] Failed to send decline email:", e);
          }
        }

        // Update the application status
        transaction.update(appRef, {
          status: action === "approve" ? "approved" : "declined",
          reviewedBy: context.auth!.uid,
          reviewedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return { success: true, applicationId, action };
      });
    } catch (error) {
      const err = error as Error;
      console.error("[reviewApplication] Error reviewing application:", err);
      // Let existing HttpsError pass through
      if (err instanceof functions.https.HttpsError) throw err;
      throw new functions.https.HttpsError(
        "internal",
        err.message || "An unexpected error occurred during application review."
      );
    }
  });

interface GetProducerProfileData {
  producerId: string;
}

/**
 * Cloud Function HTTPS Callable: getProducerProfile
 * Public endpoint to fetch a producer's public profile data and their published beats.
 */
export const getProducerProfile = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown) => {
    const { producerId } = (data || {}) as GetProducerProfileData;

    if (!producerId) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "The function must be called with a 'producerId'."
      );
    }

    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      // 1. Fetch the producer profile
      const userDoc = await db.collection("users").doc(producerId).get();
      if (!userDoc.exists) {
        throw new functions.https.HttpsError("not-found", "Producer not found.");
      }

      const userData = userDoc.data()!;
      if (userData.role !== "producer" || userData.producerProfile?.status !== "approved") {
        throw new functions.https.HttpsError("not-found", "Producer not found or not approved.");
      }

      // 2. Fetch published beats
      const beatsSnapshot = await db.collection("beats")
        .where("producerId", "==", producerId)
        .where("status", "==", "published")
        .orderBy("createdAt", "desc")
        .get();

      const beats = beatsSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      // 3. Fetch published sample packs
      const samplePacksSnapshot = await db.collection("samplePacks")
        .where("producerId", "==", producerId)
        .where("status", "==", "published")
        .orderBy("createdAt", "desc")
        .get();

      const samplePacks = samplePacksSnapshot.docs.map(doc => {
        const data = doc.data();
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { fileUrl, ...safeData } = data;
        return {
          id: doc.id,
          ...safeData
        };
      });

      return {
        profile: {
          displayName: userData.displayName,
          bio: userData.producerProfile?.bio || "",
          avatarUrl: userData.producerProfile?.avatarUrl || "",
          socialLinks: userData.producerProfile?.socialLinks || [],
          backgroundPattern: userData.producerProfile?.backgroundPattern || "none",
        },
        beats,
        samplePacks,
      };
    } catch (error) {
      const err = error as Error;
      console.error("[getProducerProfile] Error fetching producer profile:", err);
      if (err instanceof functions.https.HttpsError) throw err;
      throw new functions.https.HttpsError(
        "internal",
        "An unexpected error occurred while fetching the profile."
      );
    }
  });

interface PublishBeatData {
  uploadId: string;
  metadata: {
    title: string;
    bpm: number;
    key: string;
    tags: string[];
    coverArtFile?: string;
    licenses: {
      type: string;
      price: number;
      streamCap?: number;
      audioPreviewFile: string;
      stemFile: string;
    }[];
  };
}

/**
 * Cloud Function HTTPS Callable: publishBeat
 * Finalizes the beat upload flow by moving files from staging to canonical storage paths,
 * verifying slot limits, and creating the final document in Firestore.
 */
export const publishBeat = functions
  .region("us-east4")
  .runWith({ maxInstances: 10, timeoutSeconds: 300, memory: "512MB" })
  .https.onCall(async (data: unknown, context) => {
    // 1. Authenticate user
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "You must be logged in to publish a beat.");
    }
    const uid = context.auth.uid;

    if (!context.auth.token.producer) {
      throw new functions.https.HttpsError("permission-denied", "Only approved producers can publish beats.");
    }

    const { uploadId, metadata } = (data || {}) as PublishBeatData;

    if (!uploadId || !metadata || !metadata.title || !metadata.licenses || metadata.licenses.length === 0) {
      throw new functions.https.HttpsError("invalid-argument", "Missing required fields to publish beat.");
    }

    if (metadata.licenses.length > 2) {
      throw new functions.https.HttpsError("invalid-argument", "A maximum of 2 licenses is allowed.");
    }

    const uniqueLicenseTypes = new Set(metadata.licenses.map((l) => l.type));
    if (uniqueLicenseTypes.size !== metadata.licenses.length) {
      throw new functions.https.HttpsError("invalid-argument", "Each license must have a unique license type.");
    }

    const limitedLic = metadata.licenses.find((l) => l.type === "limited");
    const unlimitedLic = metadata.licenses.find((l) => l.type === "premium-unlimited");
    if (limitedLic && unlimitedLic && limitedLic.price >= unlimitedLic.price) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Limited license price must be lower than Premium-Unlimited license price."
      );
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const storage = getStorage(admin.app());
    // Get default bucket or the emulator one
    const bucket = storage.bucket();

    try {
      // 2. Fetch producer profile to check slots
      const userRef = db.collection("users").doc(uid);
      const userDoc = await userRef.get();

      if (!userDoc.exists) {
        throw new functions.https.HttpsError("not-found", "Producer profile not found.");
      }

      const userData = userDoc.data();
      const producerProfile = userData?.producerProfile;

      if (!producerProfile || producerProfile.status !== "approved") {
        throw new functions.https.HttpsError("permission-denied", "Producer is not approved.");
      }

      const allocatedSlots = producerProfile.allocatedBeatSlots || 0;

      // 3. Check consumed slots count (published + draft)
      const beatsQuery = db.collection("beats")
        .where("producerId", "==", uid)
        .where("status", "in", ["published", "draft"]);
      const beatsSnapshot = await beatsQuery.count().get();
      const consumedSlotsCount = beatsSnapshot.data().count;

      if (consumedSlotsCount >= allocatedSlots) {
        throw new functions.https.HttpsError("resource-exhausted", "You have reached your catalog slot limit. Cannot upload new beat.");
      }

      // 4. Validate files and move them from staging to canonical path
      // Generate a new beat ID
      const newBeatRef = db.collection("beats").doc();
      const beatId = newBeatRef.id;

      // We expect the frontend to tell us the names of the files in the staging folder.
      const stagingPrefix = `uploads-staging/${uid}/beats/${uploadId}/`;

      let audioPreviewUrl = "";
      let coverArtUrl = "";
      const finalLicenses = [];

      if (metadata.coverArtFile) {
        const coverSrcPath = `${stagingPrefix}${metadata.coverArtFile}`;
        const coverDestPath = `previews/beats/${beatId}/${metadata.coverArtFile}`;

        const coverSrcFile = bucket.file(coverSrcPath);
        const [coverExists] = await coverSrcFile.exists();
        if (!coverExists) {
          throw new functions.https.HttpsError("failed-precondition", `Staging cover art file missing: ${coverSrcPath}`);
        }

        const [coverMetadata] = await coverSrcFile.getMetadata();
        if (Number(coverMetadata.size) > 10 * 1024 * 1024) {
          throw new functions.https.HttpsError("invalid-argument", "Cover art file exceeds 10MB limit.");
        }

        await coverSrcFile.move(coverDestPath);
        coverArtUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(coverDestPath)}?alt=media`;
      }

      const sortedInputLicenses = [...metadata.licenses].sort((a, b) => a.price - b.price);
      const movedPreviews = new Map<string, string>();
      const movedStems = new Map<string, string>();

      for (const license of sortedInputLicenses) {
        // Move preview (or reuse if already moved for a prior license on the same beat)
        let previewUrlForLicense = movedPreviews.get(license.audioPreviewFile);
        if (!previewUrlForLicense) {
          const previewSrcPath = `${stagingPrefix}${license.audioPreviewFile}`;
          const previewDestPath = `previews/beats/${beatId}/${license.audioPreviewFile}`;

          const previewSrcFile = bucket.file(previewSrcPath);
          const [previewExists] = await previewSrcFile.exists();
          if (!previewExists) {
            throw new functions.https.HttpsError("failed-precondition", `Staging file missing: ${previewSrcPath}`);
          }

          // Check size: 100MB max
          const [previewMetadata] = await previewSrcFile.getMetadata();
          if (Number(previewMetadata.size) > 100 * 1024 * 1024) {
            throw new functions.https.HttpsError("invalid-argument", "Preview file exceeds 100MB limit.");
          }

          // Move preview file
          await previewSrcFile.move(previewDestPath);

          previewUrlForLicense = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(previewDestPath)}?alt=media`;
          movedPreviews.set(license.audioPreviewFile, previewUrlForLicense);
        }
        audioPreviewUrl = previewUrlForLicense;

        // Move stems (or copy from already-moved destination if shared across licenses)
        const stemsDestPath = `purchased/beats/${beatId}/${license.type}/${license.stemFile}`;
        const existingMovedStemPath = movedStems.get(license.stemFile);

        if (existingMovedStemPath) {
          await bucket.file(existingMovedStemPath).copy(bucket.file(stemsDestPath));
        } else {
          const stemsSrcPath = `${stagingPrefix}${license.stemFile}`;
          const stemsSrcFile = bucket.file(stemsSrcPath);
          const [stemsExists] = await stemsSrcFile.exists();
          if (!stemsExists) {
            throw new functions.https.HttpsError("failed-precondition", `Staging file missing: ${stemsSrcPath}`);
          }

          // Check size: 250MB max
          const [stemsFileMeta] = await stemsSrcFile.getMetadata();
          if (Number(stemsFileMeta.size) > 250 * 1024 * 1024) {
            throw new functions.https.HttpsError("invalid-argument", "Stems file exceeds 250MB limit.");
          }

          await stemsSrcFile.move(stemsDestPath);
          movedStems.set(license.stemFile, stemsDestPath);
        }

        const streamCap =
          typeof license.streamCap === "number" && license.streamCap >= 1
            ? Math.floor(license.streamCap)
            : 50000;

        finalLicenses.push({
          type: license.type,
          price: license.price,
          ...(license.type === "limited" ? { streamCap } : {}),
          fileUrl: stemsDestPath, // store internal path
        });
      }

      // 5. Create Firestore document
      await newBeatRef.set({
        producerId: uid,
        title: metadata.title,
        bpm: metadata.bpm || null,
        key: metadata.key || "",
        tags: metadata.tags || [],
        ...(coverArtUrl ? { coverArtUrl } : {}),
        status: "published",
        audioPreviewUrl: audioPreviewUrl,
        licenses: finalLicenses,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Attempt to clean up staging folder if there are any remnants, 
      // but typically we can rely on a TTL policy or cron job in production.
      try {
        await bucket.deleteFiles({ prefix: stagingPrefix });
      } catch (err) {
        console.warn(`Could not completely clean up staging directory: ${stagingPrefix}`, err);
      }

      return { success: true, beatId };

    } catch (error) {
      const err = error as Error;
      console.error("[publishBeat] Error:", err);
      if (err instanceof functions.https.HttpsError) throw err;
      throw new functions.https.HttpsError("internal", err.message || "An unexpected error occurred.");
    }
  });

/**
 * Cloud Function HTTPS Callable: getAdminProducers
 * Admin-only endpoint to list all producers with their upload counts.
 */
export const getAdminProducers = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth || (context.auth.token.role !== "admin" && !context.auth.token.admin)) {
      throw new functions.https.HttpsError("permission-denied", "Only admins can view producers.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      const usersSnap = await db.collection("users").where("role", "==", "producer").get();

      const producers = await Promise.all(usersSnap.docs.map(async (doc) => {
        const userData = doc.data();

        // Count published beats
        const beatsSnap = await db.collection("beats")
          .where("producerId", "==", doc.id)
          .where("status", "==", "published")
          .count().get();

        // Count published sample packs
        const packsSnap = await db.collection("samplePacks")
          .where("producerId", "==", doc.id)
          .where("status", "==", "published")
          .count().get();

        return {
          uid: doc.id,
          email: userData.email,
          displayName: userData.displayName,
          createdAt: userData.createdAt,
          producerProfile: userData.producerProfile || {},
          stats: {
            publishedBeatsCount: beatsSnap.data().count,
            publishedSamplePacksCount: packsSnap.data().count
          }
        };
      }));

      return { producers };
    } catch (error) {
      console.error("[getAdminProducers] Error:", error);
      throw new functions.https.HttpsError("internal", "Failed to fetch producers");
    }
  });

interface UpdateProducerAccountData {
  producerId: string;
  status: "approved" | "suspended" | "pending" | "declined";
  allocatedBeatSlots: number;
  allocatedSamplePackSlots: number;
}

/**
 * Cloud Function HTTPS Callable: updateProducerAccount
 * Admin-only endpoint to modify producer slots or suspend their account.
 */
export const updateProducerAccount = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth || (context.auth.token.role !== "admin" && !context.auth.token.admin)) {
      throw new functions.https.HttpsError("permission-denied", "Only admins can update producers.");
    }

    const { producerId, status, allocatedBeatSlots, allocatedSamplePackSlots } = (data || {}) as UpdateProducerAccountData;

    if (!producerId) {
      throw new functions.https.HttpsError("invalid-argument", "Missing producerId");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const userRef = db.collection("users").doc(producerId);

    try {
      await db.runTransaction(async (transaction) => {
        const userDoc = await transaction.get(userRef);
        if (!userDoc.exists) {
          throw new functions.https.HttpsError("not-found", "Producer not found.");
        }

        const userData = userDoc.data()!;
        if (userData.role !== "producer") {
          throw new functions.https.HttpsError("failed-precondition", "User is not a producer.");
        }

        const currentProfile = userData.producerProfile || {};
        const oldStatus = currentProfile.status;

        // Perform status transition logic
        if (oldStatus !== status) {
          if (status === "suspended") {
            // Disable Auth
            await admin.auth().updateUser(producerId, { disabled: true });

            // Query items to soft delete
            const beatsQuery = await db.collection("beats")
              .where("producerId", "==", producerId)
              .where("status", "==", "published")
              .get();

            beatsQuery.forEach((doc) => {
              transaction.update(doc.ref, { status: "suspended", updatedAt: FieldValue.serverTimestamp() });
            });

            const packsQuery = await db.collection("samplePacks")
              .where("producerId", "==", producerId)
              .where("status", "==", "published")
              .get();

            packsQuery.forEach((doc) => {
              transaction.update(doc.ref, { status: "suspended", updatedAt: FieldValue.serverTimestamp() });
            });

          } else if (oldStatus === "suspended" && status === "approved") {
            // Re-enable Auth
            await admin.auth().updateUser(producerId, { disabled: false });

            // Restore items to hidden instead of published
            const beatsQuery = await db.collection("beats")
              .where("producerId", "==", producerId)
              .where("status", "==", "suspended")
              .get();

            beatsQuery.forEach((doc) => {
              transaction.update(doc.ref, { status: "hidden", updatedAt: FieldValue.serverTimestamp() });
            });

            const packsQuery = await db.collection("samplePacks")
              .where("producerId", "==", producerId)
              .where("status", "==", "suspended")
              .get();

            packsQuery.forEach((doc) => {
              transaction.update(doc.ref, { status: "hidden", updatedAt: FieldValue.serverTimestamp() });
            });
          }
        }

        // Update User Doc
        transaction.update(userRef, {
          "producerProfile.status": status !== undefined ? status : currentProfile.status,
          "producerProfile.allocatedBeatSlots": allocatedBeatSlots !== undefined ? allocatedBeatSlots : currentProfile.allocatedBeatSlots,
          "producerProfile.allocatedSamplePackSlots": allocatedSamplePackSlots !== undefined ? allocatedSamplePackSlots : currentProfile.allocatedSamplePackSlots,
        });
      });

      return { success: true };
    } catch (error) {
      console.error("[updateProducerAccount] Error:", error);
      if (error instanceof functions.https.HttpsError) throw error;
      throw new functions.https.HttpsError("internal", "An error occurred while updating the producer account.");
    }
  });

interface DeleteBeatData {
  beatId: string;
}

/**
 * Cloud Function HTTPS Callable: deleteBeat
 * Deletes a beat (hard delete if no purchases, soft delete if purchases exist).
 */
export const deleteBeat = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "You must be logged in to delete a beat.");
    }
    const uid = context.auth.uid;
    const { beatId } = (data || {}) as DeleteBeatData;

    if (!beatId) {
      throw new functions.https.HttpsError("invalid-argument", "Missing beatId.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const storage = getStorage(admin.app());
    const bucket = storage.bucket();

    try {
      const beatRef = db.collection("beats").doc(beatId);
      const beatDoc = await beatRef.get();

      if (!beatDoc.exists) {
        throw new functions.https.HttpsError("not-found", "Beat not found.");
      }

      const beatData = beatDoc.data()!;
      if (beatData.producerId !== uid) {
        throw new functions.https.HttpsError("permission-denied", "You can only delete your own beats.");
      }

      // Check for purchases
      const purchasesQuery = db.collection("purchases")
        .where("itemId", "==", beatId)
        .where("itemType", "==", "beat");

      const purchasesSnap = await purchasesQuery.limit(1).get();

      if (!purchasesSnap.empty) {
        // Soft delete
        await beatRef.update({
          status: "removed",
          updatedAt: FieldValue.serverTimestamp()
        });
        return { success: true, type: "soft" };
      } else {
        // Hard delete
        // Delete files from Storage
        const prefixPreview = `previews/beats/${beatId}/`;
        const prefixPurchased = `purchased/beats/${beatId}/`;

        try {
          await bucket.deleteFiles({ prefix: prefixPreview });
        } catch (err) {
          console.warn(`[deleteBeat] Could not clean up preview directory: ${prefixPreview}`, err);
        }

        try {
          await bucket.deleteFiles({ prefix: prefixPurchased });
        } catch (err) {
          console.warn(`[deleteBeat] Could not clean up purchased directory: ${prefixPurchased}`, err);
        }

        // Delete Firestore document
        await beatRef.delete();
        return { success: true, type: "hard" };
      }
    } catch (error) {
      const err = error as Error;
      console.error("[deleteBeat] Error:", err);
      if (err instanceof functions.https.HttpsError) throw err;
      throw new functions.https.HttpsError("internal", err.message || "An error occurred while deleting the beat.");
    }
  });

interface PublishSamplePackData {
  uploadId: string;
  metadata: {
    title: string;
    description: string;
    tags: string[];
    price: number;
    audioPreviewFile: string;
    archiveFile: string;
    coverArtFile?: string;
  };
}

/**
 * Cloud Function HTTPS Callable: publishSamplePack
 * Finalizes the sample pack upload flow by moving files from staging to canonical storage paths,
 * verifying slot limits, and creating the final document in Firestore.
 */
export const publishSamplePack = functions
  .region("us-east4")
  .runWith({ maxInstances: 10, timeoutSeconds: 300, memory: "512MB" })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "You must be logged in to publish a sample pack.");
    }
    const uid = context.auth.uid;

    if (!context.auth.token.producer) {
      throw new functions.https.HttpsError("permission-denied", "Only approved producers can publish sample packs.");
    }

    const { uploadId, metadata } = (data || {}) as PublishSamplePackData;

    if (!uploadId || !metadata || !metadata.title || !metadata.price || !metadata.audioPreviewFile || !metadata.archiveFile) {
      throw new functions.https.HttpsError("invalid-argument", "Missing required fields to publish sample pack.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const storage = getStorage(admin.app());
    const bucket = storage.bucket();

    try {
      const userRef = db.collection("users").doc(uid);
      const userDoc = await userRef.get();

      if (!userDoc.exists) {
        throw new functions.https.HttpsError("not-found", "Producer profile not found.");
      }

      const userData = userDoc.data();
      const producerProfile = userData?.producerProfile;

      if (!producerProfile || producerProfile.status !== "approved") {
        throw new functions.https.HttpsError("permission-denied", "Producer is not approved.");
      }

      const allocatedSlots = producerProfile.allocatedSamplePackSlots || 0;

      const packsQuery = db.collection("samplePacks")
        .where("producerId", "==", uid)
        .where("status", "in", ["published", "draft"]);
      const packsSnapshot = await packsQuery.count().get();
      const consumedSlotsCount = packsSnapshot.data().count;

      if (consumedSlotsCount >= allocatedSlots) {
        throw new functions.https.HttpsError("resource-exhausted", "You have reached your sample pack slot limit.");
      }

      const newPackRef = db.collection("samplePacks").doc();
      const packId = newPackRef.id;

      const stagingPrefix = `uploads-staging/${uid}/sample-packs/${uploadId}/`;

      // Move preview
      const previewSrcPath = `${stagingPrefix}${metadata.audioPreviewFile}`;
      const previewDestPath = `previews/sample-packs/${packId}/${metadata.audioPreviewFile}`;

      const previewSrcFile = bucket.file(previewSrcPath);
      const [previewExists] = await previewSrcFile.exists();
      if (!previewExists) {
        throw new functions.https.HttpsError("failed-precondition", `Staging preview file missing: ${previewSrcPath}`);
      }

      await previewSrcFile.move(previewDestPath);
      const audioPreviewUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(previewDestPath)}?alt=media`;

      // Move archive
      const archiveSrcPath = `${stagingPrefix}${metadata.archiveFile}`;
      const archiveDestPath = `purchased/sample-packs/${packId}/${metadata.archiveFile}`;

      const archiveSrcFile = bucket.file(archiveSrcPath);
      const [archiveExists] = await archiveSrcFile.exists();
      if (!archiveExists) {
        throw new functions.https.HttpsError("failed-precondition", `Staging archive file missing: ${archiveSrcPath}`);
      }

      await archiveSrcFile.move(archiveDestPath);

      let coverArtUrl = "";
      if (metadata.coverArtFile) {
        const coverSrcPath = `${stagingPrefix}${metadata.coverArtFile}`;
        const coverDestPath = `previews/sample-packs/${packId}/${metadata.coverArtFile}`;

        const coverSrcFile = bucket.file(coverSrcPath);
        const [coverExists] = await coverSrcFile.exists();
        if (!coverExists) {
          throw new functions.https.HttpsError("failed-precondition", `Staging cover art file missing: ${coverSrcPath}`);
        }

        const [coverMetadata] = await coverSrcFile.getMetadata();
        if (Number(coverMetadata.size) > 10 * 1024 * 1024) {
          throw new functions.https.HttpsError("invalid-argument", "Cover art file exceeds 10MB limit.");
        }

        await coverSrcFile.move(coverDestPath);
        coverArtUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(coverDestPath)}?alt=media`;
      }

      // Create Firestore document
      await newPackRef.set({
        producerId: uid,
        title: metadata.title,
        description: metadata.description || "",
        tags: metadata.tags || [],
        price: metadata.price,
        ...(coverArtUrl ? { coverArtUrl } : {}),
        status: "published",
        audioPreviewUrl: audioPreviewUrl,
        fileUrl: archiveDestPath,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      try {
        await bucket.deleteFiles({ prefix: stagingPrefix });
      } catch (err) {
        console.warn(`Could not completely clean up staging directory: ${stagingPrefix}`, err);
      }

      return { success: true, packId };

    } catch (error) {
      const err = error as Error;
      console.error("[publishSamplePack] Error:", err);
      if (err instanceof functions.https.HttpsError) throw err;
      throw new functions.https.HttpsError("internal", err.message || "An unexpected error occurred.");
    }
  });

interface DeleteSamplePackData {
  packId: string;
}

/**
 * Cloud Function HTTPS Callable: deleteSamplePack
 * Deletes a sample pack (hard delete if no purchases, soft delete if purchases exist).
 */
export const deleteSamplePack = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "You must be logged in to delete a sample pack.");
    }
    const uid = context.auth.uid;
    const { packId } = (data || {}) as DeleteSamplePackData;

    if (!packId) {
      throw new functions.https.HttpsError("invalid-argument", "Missing packId.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const storage = getStorage(admin.app());
    const bucket = storage.bucket();

    try {
      const packRef = db.collection("samplePacks").doc(packId);
      const packDoc = await packRef.get();

      if (!packDoc.exists) {
        throw new functions.https.HttpsError("not-found", "Sample pack not found.");
      }

      const packData = packDoc.data()!;
      if (packData.producerId !== uid) {
        throw new functions.https.HttpsError("permission-denied", "You can only delete your own sample packs.");
      }

      // Check for purchases
      const purchasesQuery = db.collection("purchases")
        .where("itemId", "==", packId)
        .where("itemType", "==", "samplePack");

      const purchasesSnap = await purchasesQuery.limit(1).get();

      if (!purchasesSnap.empty) {
        // Soft delete (Matches 'hidden' or 'removed' depending on schema, we use 'hidden' to be consistent with Beat)
        await packRef.update({
          status: "hidden",
          updatedAt: FieldValue.serverTimestamp()
        });
        return { success: true, type: "soft" };
      } else {
        // Hard delete
        const prefixPreview = `previews/sample-packs/${packId}/`;
        const prefixPurchased = `purchased/sample-packs/${packId}/`;

        try {
          await bucket.deleteFiles({ prefix: prefixPreview });
        } catch (err) {
          console.warn("[deleteSamplePack] Could not clean up preview directory", err);
        }

        try {
          await bucket.deleteFiles({ prefix: prefixPurchased });
        } catch (err) {
          console.warn("[deleteSamplePack] Could not clean up purchased directory", err);
        }

        await packRef.delete();
        return { success: true, type: "hard" };
      }
    } catch (error) {
      const err = error as Error;
      console.error("[deleteSamplePack] Error:", err);
      if (err instanceof functions.https.HttpsError) throw err;
      throw new functions.https.HttpsError("internal", err.message || "An error occurred while deleting the sample pack.");
    }
  });

/**
 * Cloud Function Trigger: onPurchaseCreated
 * Automatically executes when a new purchase document is created.
 * 1. Aggregates purchase data into ProducerSalesSummary and AdminSalesSummary.
 * 2. Resolves buyer & seller legal names, generates an immutable PDF license,
 *    stores it in Cloud Storage, links it on the purchase record, and emails the buyer.
 */
export const onPurchaseCreatedHandler = functions
  .region("us-east4")
  .runWith({ maxInstances: 10, secrets: [stripeSecretKey, resendApiKey] })
  .firestore
  .database("tape-garden-db")
  .document("purchases/{purchaseId}")
  .onCreate(async (snap, context) => {
    const purchaseId = context.params.purchaseId;
    const purchaseData = snap.data();
    if (!purchaseData) return;

    // Optional safety guard in case 'pending' purchases are recorded.
    if (purchaseData.status !== "completed") {
      console.log(`[onPurchaseCreated] Purchase ${purchaseId} is not completed. Skipping aggregation and license generation.`);
      return;
    }

    const { producerId, price, platformFee, producerPayout } = purchaseData;
    if (!producerId) return;

    const db = getFirestore(admin.app(), "tape-garden-db");

    // We aggregate by period (YYYY-MM in America/New_York) and 'all-time'
    const createdAtDate =
      purchaseData.createdAt && typeof purchaseData.createdAt.toDate === "function"
        ? purchaseData.createdAt.toDate()
        : new Date();
    const period = getEasternYearMonth(createdAtDate);

    const producerSummaryRef = db.collection("producerSalesSummary").doc(`${producerId}_${period}`);
    const adminSummaryPeriodRef = db.collection("adminSalesSummary").doc(period);
    const adminSummaryAllTimeRef = db.collection("adminSalesSummary").doc("all-time");

    try {
      await db.runTransaction(async (transaction) => {
        // 1. Perform all reads first
        const prodDoc = await transaction.get(producerSummaryRef);
        const adminPeriodDoc = await transaction.get(adminSummaryPeriodRef);
        const adminAllTimeDoc = await transaction.get(adminSummaryAllTimeRef);

        // 2. Perform all writes (rounding dollar totals to 2 decimal places to prevent float noise)
        const addDollars = (current: unknown, delta: unknown): number => {
          const base = typeof current === "number" ? current : 0;
          const inc = typeof delta === "number" ? delta : 0;
          return Math.round((base + inc) * 100) / 100;
        };

        // Update Producer Summary (YYYY-MM)
        if (prodDoc.exists) {
          const prodData = prodDoc.data() || {};
          transaction.update(producerSummaryRef, {
            totalTransactions: FieldValue.increment(1),
            totalRevenue: addDollars(prodData.totalRevenue, producerPayout),
            totalGrossRevenue: addDollars(prodData.totalGrossRevenue, price),
            updatedAt: FieldValue.serverTimestamp()
          });
        } else {
          transaction.set(producerSummaryRef, {
            id: `${producerId}_${period}`,
            producerId: producerId,
            period: period,
            totalTransactions: 1,
            totalRevenue: addDollars(0, producerPayout),
            totalGrossRevenue: addDollars(0, price),
            updatedAt: FieldValue.serverTimestamp()
          });
        }

        // Update Admin Summary (YYYY-MM)
        if (adminPeriodDoc.exists) {
          const adminPeriodData = adminPeriodDoc.data() || {};
          transaction.update(adminSummaryPeriodRef, {
            totalTransactions: FieldValue.increment(1),
            totalRevenue: addDollars(adminPeriodData.totalRevenue, price),
            totalPlatformFees: addDollars(adminPeriodData.totalPlatformFees, platformFee),
            updatedAt: FieldValue.serverTimestamp()
          });
        } else {
          transaction.set(adminSummaryPeriodRef, {
            id: period,
            totalTransactions: 1,
            totalRevenue: addDollars(0, price),
            totalPlatformFees: addDollars(0, platformFee),
            updatedAt: FieldValue.serverTimestamp()
          });
        }

        // Update Admin Summary (All-Time)
        if (adminAllTimeDoc.exists) {
          const adminAllTimeData = adminAllTimeDoc.data() || {};
          transaction.update(adminSummaryAllTimeRef, {
            totalTransactions: FieldValue.increment(1),
            totalRevenue: addDollars(adminAllTimeData.totalRevenue, price),
            totalPlatformFees: addDollars(adminAllTimeData.totalPlatformFees, platformFee),
            updatedAt: FieldValue.serverTimestamp()
          });
        } else {
          transaction.set(adminSummaryAllTimeRef, {
            id: "all-time",
            totalTransactions: 1,
            totalRevenue: addDollars(0, price),
            totalPlatformFees: addDollars(0, platformFee),
            updatedAt: FieldValue.serverTimestamp()
          });
        }
      });
      console.log(`[onPurchaseCreated] Successfully aggregated purchase ${purchaseId}`);
    } catch (error) {
      console.error(`[onPurchaseCreated] Error aggregating purchase ${purchaseId}:`, error);
      throw error;
    }

    // Generate immutable PDF license, store in Cloud Storage, update purchase doc, and email receipt
    if (purchaseData.licenseFileUrl) {
      console.log(`[onPurchaseCreated] License already exists for ${purchaseId}, skipping generation.`);
      return;
    }

    try {
      const storage = getStorage(admin.app());
      const bucket = storage.bucket();

      // Resolve buyer, producer, and item metadata (using purchase fields first, with Firestore fallback)
      let buyerLegalName: string = purchaseData.buyerLegalName || "";
      let buyerEmail: string = purchaseData.buyerEmail || "";
      if ((!buyerLegalName || !buyerEmail) && purchaseData.buyerId) {
        const buyerDoc = await db.collection("users").doc(purchaseData.buyerId).get();
        if (buyerDoc.exists) {
          const buyerData = buyerDoc.data()!;
          if (!buyerLegalName) buyerLegalName = buyerData.displayName || buyerData.email || "Licensed Buyer";
          if (!buyerEmail) buyerEmail = buyerData.email || "";
        }
      }
      if (!buyerLegalName) buyerLegalName = "Licensed Buyer";

      let producerName: string = purchaseData.producerName || "";
      let producerStripeAccountId: string | null = purchaseData.producerStripeAccountId || null;
      if (!producerName || !producerStripeAccountId) {
        const producerDoc = await db.collection("users").doc(producerId).get();
        if (producerDoc.exists) {
          const producerData = producerDoc.data()!;
          if (!producerName) producerName = producerData.displayName || "Tape Garden Producer";
          if (!producerStripeAccountId) producerStripeAccountId = producerData.stripeAccountId || null;
        }
      }
      if (!producerName) producerName = "Tape Garden Producer";

      let itemName: string = purchaseData.itemName || "";
      let streamCap: number | null =
        typeof purchaseData.streamCap === "number" ? purchaseData.streamCap : null;

      if (!itemName || (purchaseData.itemType === "beat" && purchaseData.licenseType === "limited" && streamCap === null)) {
        if (purchaseData.itemType === "beat" && purchaseData.itemId) {
          const beatDoc = await db.collection("beats").doc(purchaseData.itemId).get();
          if (beatDoc.exists) {
            const beatData = beatDoc.data()!;
            if (!itemName) itemName = beatData.title || "Untitled Beat";
            if (streamCap === null && purchaseData.licenseType === "limited") {
              const matchedLic = beatData.licenses?.find(
                (l: { type: string; streamCap?: number }) => l.type === "limited"
              );
              streamCap = typeof matchedLic?.streamCap === "number" ? matchedLic.streamCap : 50000;
            }
          }
        } else if (purchaseData.itemType === "samplePack" && purchaseData.itemId) {
          const packDoc = await db.collection("samplePacks").doc(purchaseData.itemId).get();
          if (packDoc.exists) {
            const packData = packDoc.data()!;
            if (!itemName) itemName = packData.title || "Untitled Sample Pack";
          }
        }
      }
      if (!itemName) {
        itemName = purchaseData.itemType === "samplePack" ? "Sample Pack" : "Instrumental Beat";
      }

      // Resolve seller's legal name from Stripe Connect if Stripe secret is configured
      let sellerLegalName: string = purchaseData.sellerLegalName || "";
      if (!sellerLegalName) {
        const stripeKey = stripeSecretKey.value();
        if (stripeKey && producerStripeAccountId) {
          const stripe = new Stripe(stripeKey, { apiVersion: "2026-09-30.endive" });
          sellerLegalName = await resolveSellerLegalNameFromStripe(
            stripe,
            producerStripeAccountId,
            producerName
          );
        } else {
          sellerLegalName = producerName;
        }
      }

      const effectiveDate = createdAtDate.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: APP_TIMEZONE,
      });

      const pdfBuffer = await renderLicensePdfBuffer({
        purchaseId,
        effectiveDate,
        itemType: purchaseData.itemType,
        itemName,
        licenseType: purchaseData.licenseType || null,
        price: Number(price || 0),
        priorPricePaid:
          typeof purchaseData.priorPricePaid === "number"
            ? purchaseData.priorPricePaid
            : null,
        streamCap,
        buyerLegalName,
        sellerLegalName,
        producerName,
      });

      const licenseStoragePath = `purchased/licenses/${purchaseId}/license-${purchaseId}.pdf`;
      const licenseFile = bucket.file(licenseStoragePath);

      await licenseFile.save(pdfBuffer, {
        resumable: false,
        contentType: "application/pdf",
        metadata: {
          cacheControl: "private, max-age=31536000, immutable",
        },
      });

      await db.collection("purchases").doc(purchaseId).update({
        licenseFileUrl: licenseStoragePath,
        buyerLegalName,
        sellerLegalName,
        itemName,
        producerName,
        ...(streamCap !== null ? { streamCap } : {}),
        licenseGeneratedAt: FieldValue.serverTimestamp(),
      });

      console.log(`[onPurchaseCreated] Generated and stored license PDF at ${licenseStoragePath}`);

      if (buyerEmail && resendApiKey.value()) {
        const resend = new Resend(resendApiKey.value());
        const licenseLabel =
          purchaseData.itemType === "samplePack"
            ? "Royalty-Free Sample Pack License"
            : `${purchaseData.licenseType || "Standard"} License`;

        await resend.emails.send({
          from: "Tape Garden <notifications@mail.tapegarden.shop>",
          to: buyerEmail,
          subject: `Tape Garden Purchase Receipt & License — ${itemName}`,
          html: `<p>Hi ${buyerLegalName},</p><p>Thank you for your purchase on Tape Garden.</p><ul><li><strong>${itemName}</strong> by ${producerName} (${licenseLabel}) — $${Number(price || 0).toFixed(2)}</li></ul><p>Your official executed PDF license agreement is attached to this email. You can also download your audio files and license agreement anytime from your <a href="https://tapegarden--tape-garden.us-east4.hosted.app/dashboard/collection">collection page</a>.</p>`,
          attachments: [
            {
              filename: `TapeGarden-License-${purchaseId}.pdf`,
              content: pdfBuffer,
            },
          ],
        });
        console.log(`[onPurchaseCreated] Sent purchase receipt & license PDF to ${buyerEmail}`);
      }
    } catch (licenseError) {
      console.error(`[onPurchaseCreated] Error generating or emailing license for ${purchaseId}:`, licenseError);
    }
  });

interface GenerateDownloadUrlData {
  purchaseId: string;
  downloadType?: "files" | "license";
}

/**
 * Cloud Function HTTPS Callable: generateDownloadUrl
 * Generates a time-limited pre-signed URL for a purchased item or its PDF license.
 */
export const generateDownloadUrl = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "You must be logged in to download items.");
    }
    const uid = context.auth.uid;
    const { purchaseId, downloadType = "files" } = (data || {}) as GenerateDownloadUrlData;

    if (!purchaseId) {
      throw new functions.https.HttpsError("invalid-argument", "Missing purchaseId.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const storage = getStorage(admin.app());
    const bucket = storage.bucket();

    try {
      // 1. Fetch purchase and check ownership
      const purchaseRef = db.collection("purchases").doc(purchaseId);
      const purchaseDoc = await purchaseRef.get();

      if (!purchaseDoc.exists) {
        throw new functions.https.HttpsError("not-found", "Purchase not found.");
      }

      const purchaseData = purchaseDoc.data()!;
      const isAdmin = context.auth.token.role === "admin" || Boolean(context.auth.token.admin);
      const isBuyer = purchaseData.buyerId === uid;
      const isSeller = purchaseData.producerId === uid;

      if (downloadType === "license") {
        if (!isBuyer && !isSeller && !isAdmin) {
          throw new functions.https.HttpsError("permission-denied", "You do not have permission to view this license.");
        }
        if (purchaseData.status !== "completed") {
          throw new functions.https.HttpsError("failed-precondition", "Purchase is not completed.");
        }
        let resolvedLicensePath: string = purchaseData.licenseFileUrl || "";
        if (!resolvedLicensePath) {
          const canonicalLicensePath = `purchased/licenses/${purchaseId}/license-${purchaseId}.pdf`;
          const [exists] = await bucket.file(canonicalLicensePath).exists();
          if (exists) {
            resolvedLicensePath = canonicalLicensePath;
            await purchaseRef.update({ licenseFileUrl: canonicalLicensePath });
          } else {
            throw new functions.https.HttpsError("not-found", "License PDF is still being generated or unavailable.");
          }
        }

        const expiresAt = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
        const [downloadUrl] = await bucket.file(resolvedLicensePath).getSignedUrl({
          action: "read",
          expires: expiresAt,
          responseDisposition: `inline; filename="TapeGarden-License-${purchaseId}.pdf"`,
          responseType: "application/pdf",
        });

        return {
          downloadUrl,
          expiresAt,
        };
      }

      if (!isBuyer) {
        throw new functions.https.HttpsError("permission-denied", "You do not own this purchase.");
      }
      if (purchaseData.status !== "completed") {
        throw new functions.https.HttpsError("failed-precondition", "Purchase is not completed.");
      }

      // 2. Rate limiting check (max 3 per hour for now)
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const downloadLogsQuery = await db.collection("downloadLogs")
        .where("buyerId", "==", uid)
        .where("timestamp", ">=", oneHourAgo)
        .count()
        .get();

      if (downloadLogsQuery.data().count >= 3) {
        throw new functions.https.HttpsError("resource-exhausted", "Rate limit exceeded. Please try again later.");
      }

      // 3. Resolve the file URL
      let fileUrl = "";
      if (purchaseData.itemType === "beat") {
        const beatDoc = await db.collection("beats").doc(purchaseData.itemId).get();
        if (!beatDoc.exists) {
          throw new functions.https.HttpsError("not-found", "Purchased beat not found.");
        }
        const beatData = beatDoc.data()!;
        const license = beatData.licenses?.find((l: { type: string; fileUrl: string; }) => l.type === purchaseData.licenseType);
        if (!license || !license.fileUrl) {
          throw new functions.https.HttpsError("not-found", "Beat license file not found.");
        }
        fileUrl = license.fileUrl;
      } else if (purchaseData.itemType === "samplePack") {
        const packDoc = await db.collection("samplePacks").doc(purchaseData.itemId).get();
        if (!packDoc.exists) {
          throw new functions.https.HttpsError("not-found", "Purchased sample pack not found.");
        }
        const packData = packDoc.data()!;
        if (!packData.fileUrl) {
          throw new functions.https.HttpsError("not-found", "Sample pack file not found.");
        }
        fileUrl = packData.fileUrl;
      } else {
        throw new functions.https.HttpsError("invalid-argument", "Unknown itemType.");
      }

      // 4. Generate signed URL
      const expiresAt = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
      const [downloadUrl] = await bucket.file(fileUrl).getSignedUrl({
        action: "read",
        expires: expiresAt,
      });

      // 5. Log the download
      await db.collection("downloadLogs").add({
        purchaseId,
        buyerId: uid,
        itemId: purchaseData.itemId,
        itemType: purchaseData.itemType,
        timestamp: FieldValue.serverTimestamp(),
      });

      return {
        downloadUrl,
        expiresAt,
      };

    } catch (error) {
      console.error("[generateDownloadUrl] Error:", error);
      if (error instanceof functions.https.HttpsError) throw error;
      throw new functions.https.HttpsError("internal", "An error occurred generating the download link.");
    }
  });

type StripeConnectStatus = "active" | "restricted" | "pending";

function resolveStripeAccountStatus(account: Stripe.Account): StripeConnectStatus {
  if (
    account.details_submitted &&
    account.payouts_enabled &&
    account.capabilities?.transfers === "active"
  ) {
    return "active";
  }

  if (account.details_submitted || Boolean(account.requirements?.disabled_reason)) {
    return "restricted";
  }

  return "pending";
}

/**
 * Cloud Function HTTPS Callable: createStripeConnectAccount
 * Creates an Express account for a producer and returns an onboarding URL.
 * 
 * Testing required.
 * 
 */
export const createStripeConnectAccount = functions
  .region("us-east4")
  .runWith({ secrets: [stripeSecretKey] })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth || !context.auth.token.producer) {
      throw new functions.https.HttpsError("permission-denied", "Only producers can connect Stripe.");
    }
    const uid = context.auth.uid;
    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      const userRef = db.collection("users").doc(uid);
      const userDoc = await userRef.get();
      if (!userDoc.exists) {
        throw new functions.https.HttpsError("not-found", "User not found.");
      }

      const userData = userDoc.data()!;
      let stripeAccountId = userData.stripeAccountId;

      const stripe = new Stripe(stripeSecretKey.value(), { apiVersion: "2026-09-30.endive" });

      if (!stripeAccountId) {
        const account = await stripe.accounts.create({
          type: "express",
          country: "US",
          email: userData.email,
          capabilities: {
            transfers: { requested: true },
          },
          settings: {
            payouts: {
              schedule: {
                interval: "manual",
              },
            },
          },
        });
        stripeAccountId = account.id;

        await userRef.update({
          stripeAccountId: stripeAccountId,
          "producerProfile.stripeStatus": "pending",
        });
      }

      // Generate account link
      const origin = validateAllowedOrigin((data as Record<string, unknown>)?.origin);
      const accountLink = await stripe.accountLinks.create({
        account: stripeAccountId,
        refresh_url: `${origin}/dashboard?stripe=refresh`,
        return_url: `${origin}/dashboard?stripe=return`,
        type: "account_onboarding",
      });

      return { url: accountLink.url };
    } catch (error) {
      console.error("[createStripeConnectAccount] Error:", error);
      if (error instanceof functions.https.HttpsError) throw error;
      throw new functions.https.HttpsError("internal", "An error occurred creating Stripe Connect account.");
    }
  });

/**
 * Cloud Function HTTPS Callable: getStripeDashboardLink
 * Returns a login link to the producer's Express dashboard.
 * 
 * Testing required.
 * 
 */
export const getStripeDashboardLink = functions
  .region("us-east4")
  .runWith({ secrets: [stripeSecretKey] })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth || !context.auth.token.producer) {
      throw new functions.https.HttpsError("permission-denied", "Only producers can view Stripe dashboard.");
    }
    const uid = context.auth.uid;
    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      const userDoc = await db.collection("users").doc(uid).get();
      const stripeAccountId = userDoc.data()?.stripeAccountId;

      if (!stripeAccountId) {
        throw new functions.https.HttpsError("failed-precondition", "Stripe account not connected.");
      }

      const stripe = new Stripe(stripeSecretKey.value(), { apiVersion: "2026-09-30.endive" });
      const loginLink = await stripe.accounts.createLoginLink(stripeAccountId);

      return { url: loginLink.url };
    } catch (error) {
      console.error("[getStripeDashboardLink] Error:", error);
      throw new functions.https.HttpsError("internal", "An error occurred fetching Stripe dashboard link.");
    }
  });

/**
 * Cloud Function HTTPS Callable: verifyStripeAccount
 * Manually checks the status of a Stripe Connect account.
 */
export const verifyStripeAccount = functions
  .region("us-east4")
  .runWith({ secrets: [stripeSecretKey] })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth || !context.auth.token.producer) {
      throw new functions.https.HttpsError("permission-denied", "Only producers can verify Stripe account.");
    }
    const uid = context.auth.uid;
    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      const userRef = db.collection("users").doc(uid);
      const userDoc = await userRef.get();
      const userData = userDoc.data();

      if (!userData || !userData.stripeAccountId) {
        return { status: "not_connected" };
      }

      const stripe = new Stripe(stripeSecretKey.value(), { apiVersion: "2026-09-30.endive" });
      const account = await stripe.accounts.retrieve(userData.stripeAccountId);
      const nextStatus = resolveStripeAccountStatus(account);
      const currentStatus = userData.producerProfile?.stripeStatus;

      if (currentStatus !== nextStatus) {
        await userRef.update({
          "producerProfile.stripeStatus": nextStatus,
        });
      }

      return { status: nextStatus };
    } catch (error) {
      console.error("[verifyStripeAccount] Error:", error);
      throw new functions.https.HttpsError("internal", "An error occurred verifying Stripe account.");
    }
  });

/**
 * Cloud Function HTTPS Callable: getStripeBalance
 * Returns the producer's real-time Available and Pending USD balance from Stripe,
 * along with monthly payout eligibility and aging bypass status.
 */
export const getStripeBalance = functions
  .region("us-east4")
  .runWith({ secrets: [stripeSecretKey] })
  .https.onCall(async (_data: unknown, context) => {
    if (!context.auth || !context.auth.token.producer) {
      throw new functions.https.HttpsError("permission-denied", "Only producers can view Stripe balance.");
    }
    const uid = context.auth.uid;
    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      const userDoc = await db.collection("users").doc(uid).get();
      const userData = userDoc.data();
      const stripeAccountId = userData?.stripeAccountId as string | undefined;

      if (!stripeAccountId || userData?.producerProfile?.stripeStatus !== "active") {
        throw new functions.https.HttpsError("failed-precondition", "Stripe account is not active.");
      }

      const stripe = new Stripe(stripeSecretKey.value(), { apiVersion: "2026-09-30.endive" });
      const currentPeriod = getEasternYearMonth();
      const startOfMonthUnix = getEasternMonthStartUnix();
      const payoutDocRef = db.collection("payouts").doc(`${uid}_${currentPeriod}`);

      const [balance, payoutsList, payoutDocSnap] = await Promise.all([
        stripe.balance.retrieve({}, { stripeAccount: stripeAccountId }),
        stripe.payouts.list(
          { created: { gte: startOfMonthUnix }, limit: 20 },
          { stripeAccount: stripeAccountId }
        ),
        payoutDocRef.get(),
      ]);

      const { availableCents, pendingCents } = extractUsdBalanceCents(balance);
      const activeStripePayout = payoutsList.data.find((p) => ACTIVE_PAYOUT_STATUSES.has(p.status)) || null;
      const payoutDocData = payoutDocSnap.exists ? payoutDocSnap.data() : null;
      const isDocActive = Boolean(
        payoutDocData && (payoutDocData.status === "locking" || ACTIVE_PAYOUT_STATUSES.has(payoutDocData.status))
      );

      const hasPayoutThisMonth = Boolean(activeStripePayout || isDocActive);
      let activePayout: { amountCents: number; status: string; createdAt: number } | null = null;
      if (activeStripePayout) {
        activePayout = {
          amountCents: activeStripePayout.amount,
          status: activeStripePayout.status,
          createdAt: activeStripePayout.created * 1000,
        };
      } else if (isDocActive && payoutDocData) {
        activePayout = {
          amountCents: Number(payoutDocData.amountCents || 0),
          status: String(payoutDocData.status),
          createdAt: payoutDocData.createdAt?.toMillis?.() ?? Date.now(),
        };
      }

      const agingBypassEligible = isAgingBypassEligible(userData?.producerProfile?.oldestUnpaidFundsAt);
      const meetsThreshold = availableCents >= MIN_PAYOUT_AMOUNT_CENTS || (agingBypassEligible && availableCents > 0);
      const canRequestPayout = !hasPayoutThisMonth && meetsThreshold;

      return {
        availableCents,
        pendingCents,
        minPayoutCents: MIN_PAYOUT_AMOUNT_CENTS,
        hasPayoutThisMonth,
        activePayout,
        agingBypassEligible,
        canRequestPayout,
        nextEligiblePeriod: getNextEasternPeriod(currentPeriod),
      };
    } catch (error) {
      console.error("[getStripeBalance] Error:", error);
      if (error instanceof functions.https.HttpsError) throw error;
      throw new functions.https.HttpsError("internal", "An error occurred fetching your Stripe balance.");
    }
  });

/**
 * Cloud Function HTTPS Callable: requestStripePayout
 * Manually initiates a full-sweep standard payout for an approved producer.
 * Enforces max 1 active/completed payout per Eastern calendar month, $50 minimum
 * (bypassed at 22+ months of unpaid fund age), and atomic double-click locking.
 */
export const requestStripePayout = functions
  .region("us-east4")
  .runWith({ secrets: [stripeSecretKey] })
  .https.onCall(async (_data: unknown, context) => {
    if (!context.auth || !context.auth.token.producer) {
      throw new functions.https.HttpsError("permission-denied", "Only producers can request payouts.");
    }
    const uid = context.auth.uid;
    const db = getFirestore(admin.app(), "tape-garden-db");

    const userRef = db.collection("users").doc(uid);
    const userDoc = await userRef.get();
    const userData = userDoc.data();

    if (!userDoc.exists || !userData) {
      throw new functions.https.HttpsError("not-found", "Producer account not found.");
    }
    if (userData.producerProfile?.status !== "approved") {
      throw new functions.https.HttpsError("permission-denied", "Producer account is not approved.");
    }
    const stripeAccountId = userData.stripeAccountId as string | undefined;
    if (!stripeAccountId || userData.producerProfile?.stripeStatus !== "active") {
      throw new functions.https.HttpsError("failed-precondition", "Your Stripe account must be active to request a payout.");
    }

    const currentPeriod = getEasternYearMonth();
    const startOfMonthUnix = getEasternMonthStartUnix();
    const payoutDocRef = db.collection("payouts").doc(`${uid}_${currentPeriod}`);

    // Step 1: Acquire atomic Firestore lock to prevent double-click / concurrent payout requests
    let attemptCount = 1;
    let previousDocData: admin.firestore.DocumentData | null = null;

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(payoutDocRef);
      if (snap.exists) {
        const existing = snap.data()!;
        if (existing.status === "locking" || ACTIVE_PAYOUT_STATUSES.has(existing.status)) {
          throw new functions.https.HttpsError(
            "failed-precondition",
            "You have already requested a payout this month. Your next payout will be available on the 1st of next month (ET)."
          );
        }
        previousDocData = existing;
        attemptCount = Number(existing.attemptCount || 0) + 1;
        tx.update(payoutDocRef, {
          status: "locking",
          attemptCount,
          trigger: "manual",
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.set(payoutDocRef, {
          producerId: uid,
          stripeAccountId,
          period: currentPeriod,
          stripePayoutId: null,
          amountCents: 0,
          currency: "usd",
          status: "locking",
          attemptCount: 1,
          trigger: "manual",
          failureMessage: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    const releaseLock = async () => {
      try {
        if (previousDocData) {
          await payoutDocRef.set(previousDocData);
        } else {
          await payoutDocRef.delete();
        }
      } catch (releaseErr) {
        console.error(`[requestStripePayout] Failed to release lock for ${payoutDocRef.id}:`, releaseErr);
      }
    };

    try {
      const stripe = new Stripe(stripeSecretKey.value(), { apiVersion: "2026-09-30.endive" });

      // Step 2: Verify Stripe account capability, monthly payout count, and available USD balance
      const [account, payoutsList, balance] = await Promise.all([
        stripe.accounts.retrieve(stripeAccountId),
        stripe.payouts.list(
          { created: { gte: startOfMonthUnix }, limit: 20 },
          { stripeAccount: stripeAccountId }
        ),
        stripe.balance.retrieve({}, { stripeAccount: stripeAccountId }),
      ]);

      if (!account.payouts_enabled) {
        await releaseLock();
        throw new functions.https.HttpsError(
          "failed-precondition",
          "Payouts are currently disabled on your Stripe account. Please verify your bank details in Stripe."
        );
      }

      const existingActiveStripePayout = payoutsList.data.find((p) => ACTIVE_PAYOUT_STATUSES.has(p.status));
      if (existingActiveStripePayout) {
        await payoutDocRef.set(
          {
            producerId: uid,
            stripeAccountId,
            period: currentPeriod,
            stripePayoutId: existingActiveStripePayout.id,
            amountCents: existingActiveStripePayout.amount,
            currency: "usd",
            status: existingActiveStripePayout.status,
            attemptCount,
            trigger: "manual",
            failureMessage: null,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        throw new functions.https.HttpsError(
          "failed-precondition",
          "A payout has already been sent this month. Your next payout will be available on the 1st of next month (ET)."
        );
      }

      const { availableCents, pendingCents } = extractUsdBalanceCents(balance);
      const agingBypassEligible = isAgingBypassEligible(userData.producerProfile?.oldestUnpaidFundsAt);

      if (availableCents <= 0) {
        await releaseLock();
        throw new functions.https.HttpsError(
          "failed-precondition",
          "You do not have an available USD balance to pay out."
        );
      }

      if (availableCents < MIN_PAYOUT_AMOUNT_CENTS && !agingBypassEligible) {
        await releaseLock();
        throw new functions.https.HttpsError(
          "failed-precondition",
          "A minimum available balance of $50.00 is required to request a payout."
        );
      }

      // Step 3: Trigger full-sweep standard payout with deterministic idempotency key
      const payout = await stripe.payouts.create(
        {
          amount: availableCents,
          currency: "usd",
          method: "standard",
          metadata: {
            producerId: uid,
            period: currentPeriod,
            trigger: "manual",
          },
        },
        {
          stripeAccount: stripeAccountId,
          idempotencyKey: `payout_${uid}_${currentPeriod}_attempt_${attemptCount}`,
        }
      );

      const previousOldestUnpaidFundsAt = userData.producerProfile?.oldestUnpaidFundsAt ?? null;

      await payoutDocRef.set(
        {
          producerId: uid,
          stripeAccountId,
          period: currentPeriod,
          stripePayoutId: payout.id,
          amountCents: availableCents,
          currency: "usd",
          status: payout.status,
          attemptCount,
          trigger: "manual",
          failureMessage: null,
          previousOldestUnpaidFundsAt,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      // Reset oldestUnpaidFundsAt if no pending funds remain; otherwise retain a conservative 7-day buffer
      const nextOldestUnpaidFundsAt =
        pendingCents <= 0
          ? null
          : admin.firestore.Timestamp.fromMillis(Date.now() - PENDING_FUNDS_AGING_BUFFER_MS);

      await userRef.update({
        "producerProfile.oldestUnpaidFundsAt": nextOldestUnpaidFundsAt,
      });

      console.log(
        `[requestStripePayout] Issued payout ${payout.id} ($${(availableCents / 100).toFixed(2)}) for producer ${uid} (${currentPeriod}).`
      );

      return {
        payoutId: payout.id,
        amountCents: availableCents,
        status: payout.status,
        period: currentPeriod,
      };
    } catch (error) {
      if (error instanceof functions.https.HttpsError) throw error;
      await releaseLock();
      console.error("[requestStripePayout] Error:", error);
      throw new functions.https.HttpsError(
        "internal",
        "An error occurred while requesting your payout. Please try again."
      );
    }
  });

interface CartItem {
  itemId: string;
  itemType: "beat" | "samplePack";
  licenseType?: string;
  isUpgrade?: boolean;
  upgradeFromPurchaseId?: string;
}

/**
 * Cloud Function HTTPS Callable: createCheckoutSession
 * Processes items from a multi-producer cart and creates a Stripe Checkout session
 * using Separate Charges and Transfers.
 * 
 * Testing required.
 * 
 */
export const createCheckoutSession = functions
  .region("us-east4")
  .runWith({ secrets: [stripeSecretKey] })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Must be logged in to checkout.");
    }
    const uid = context.auth.uid;
    const { items } = (data || {}) as { items: CartItem[] };

    if (!items || !items.length) {
      throw new functions.https.HttpsError("invalid-argument", "Cart is empty.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const stripe = new Stripe(stripeSecretKey.value(), { apiVersion: "2026-09-30.endive" });

    try {
      const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
      const serializedCartItems = [];

      // Fetch buyer's existing completed purchases once to enforce upgrade/duplicate/downgrade rules
      const buyerPurchasesSnap = await db.collection("purchases")
        .where("buyerId", "==", uid)
        .get();
      const buyerCompletedPurchases = buyerPurchasesSnap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as {
            itemId?: string;
            itemType?: string;
            licenseType?: string;
            price?: number;
            status?: string;
          }),
        }))
        .filter((p) => p.status === "completed");

      // Calculate totals and verify items securely
      for (const item of items) {
        if (item.itemType === "beat") {
          const beatDoc = await db.collection("beats").doc(item.itemId).get();
          if (!beatDoc.exists) continue;
          const beatData = beatDoc.data()!;

          // Verify producer stripe status
          const producerDoc = await db.collection("users").doc(beatData.producerId).get();
          const producerData = producerDoc.data()!;
          if (producerData.producerProfile?.stripeStatus !== "active") {
            throw new functions.https.HttpsError("failed-precondition", `Producer for beat ${beatData.title} cannot accept payments.`);
          }

          const license = beatData.licenses?.find((l: { type: string; price: number; streamCap?: number }) => l.type === item.licenseType);
          if (!license) continue;

          // Check existing purchases for this exact beatId
          const priorBeatPurchases = buyerCompletedPurchases.filter(
            (p) => p.itemType === "beat" && p.itemId === item.itemId
          );

          const alreadyOwnsUnlimited = priorBeatPurchases.some(
            (p) =>
              p.licenseType === "premium-unlimited" ||
              p.licenseType === "unlimited" ||
              p.licenseType === "exclusive"
          );
          if (alreadyOwnsUnlimited) {
            throw new functions.https.HttpsError(
              "already-exists",
              `You already own the Unlimited license for "${beatData.title}".`
            );
          }

          const priorLimitedPurchases = priorBeatPurchases.filter(
            (p) => p.licenseType === "limited"
          );

          if (item.licenseType === "limited" && priorLimitedPurchases.length > 0) {
            throw new functions.https.HttpsError(
              "already-exists",
              `You already own the Limited license for "${beatData.title}". You can upgrade to Unlimited from your Collection.`
            );
          }

          let finalPrice = license.price;
          let upgradedFromPurchaseId: string | null = null;
          let priorPricePaid: number | null = null;

          if (
            (item.licenseType === "premium-unlimited" || item.licenseType === "unlimited") &&
            (priorLimitedPurchases.length > 0 || item.isUpgrade || item.upgradeFromPurchaseId)
          ) {
            // Find matching prior limited purchase for this exact beatId
            const matchedPrior = item.upgradeFromPurchaseId
              ? priorLimitedPurchases.find((p) => p.id === item.upgradeFromPurchaseId)
              : priorLimitedPurchases[0];

            if (!matchedPrior) {
              throw new functions.https.HttpsError(
                "failed-precondition",
                `No eligible Limited license purchase found to upgrade for "${beatData.title}".`
              );
            }

            const paidLimitedPrice = Number(matchedPrior.price || 0);
            const computedUpgradePrice =
              Math.round((Number(license.price) - paidLimitedPrice) * 100) / 100;

            // Prevent downgrades, $0 charges, or accidental refunds if producer lowered Unlimited price
            if (computedUpgradePrice < 0.5) {
              throw new functions.https.HttpsError(
                "failed-precondition",
                `Upgrade unavailable for "${beatData.title}": the Unlimited license price ($${Number(license.price).toFixed(2)}) must be at least $0.50 higher than your original Limited purchase ($${paidLimitedPrice.toFixed(2)}).`
              );
            }

            finalPrice = computedUpgradePrice;
            upgradedFromPurchaseId = matchedPrior.id;
            priorPricePaid = paidLimitedPrice;
          }

          const productDisplayName = upgradedFromPurchaseId
            ? `${beatData.title} (Upgrade to ${item.licenseType} License)`
            : `${beatData.title} (${item.licenseType} License)`;

          lineItems.push({
            price_data: {
              currency: "usd",
              product_data: {
                name: productDisplayName,
              },
              unit_amount: Math.round(finalPrice * 100),
            },
            quantity: 1,
          });

          serializedCartItems.push({
            itemId: item.itemId,
            itemType: "beat",
            itemName: beatData.title,
            licenseType: item.licenseType,
            streamCap:
              item.licenseType === "limited"
                ? typeof license.streamCap === "number"
                  ? license.streamCap
                  : 50000
                : null,
            producerId: beatData.producerId,
            producerName: producerData.displayName || "Producer",
            producerStripeAccountId: producerData.stripeAccountId,
            reducedFeeEligible: Boolean(producerData.producerProfile?.reducedFeeEligible),
            price: finalPrice,
            ...(upgradedFromPurchaseId
              ? {
                upgradedFromPurchaseId,
                priorPricePaid,
              }
              : {}),
          });

        } else if (item.itemType === "samplePack") {
          const packDoc = await db.collection("samplePacks").doc(item.itemId).get();
          if (!packDoc.exists) continue;
          const packData = packDoc.data()!;

          const producerDoc = await db.collection("users").doc(packData.producerId).get();
          const producerData = producerDoc.data()!;
          if (producerData.producerProfile?.stripeStatus !== "active") {
            throw new functions.https.HttpsError("failed-precondition", `Producer for sample pack ${packData.title} cannot accept payments.`);
          }

          lineItems.push({
            price_data: {
              currency: "usd",
              product_data: {
                name: packData.title,
              },
              unit_amount: Math.round(packData.price * 100),
            },
            quantity: 1,
          });

          serializedCartItems.push({
            itemId: item.itemId,
            itemType: "samplePack",
            itemName: packData.title,
            producerId: packData.producerId,
            producerName: producerData.displayName || "Producer",
            producerStripeAccountId: producerData.stripeAccountId,
            reducedFeeEligible: Boolean(producerData.producerProfile?.reducedFeeEligible),
            price: packData.price,
          });
        }
      }

      if (lineItems.length === 0) {
        throw new functions.https.HttpsError("failed-precondition", "No valid items in cart.");
      }

      const transferGroup = `cart_${Math.random().toString(36).substring(2, 15)}`;
      const origin = validateAllowedOrigin((data as Record<string, unknown>)?.origin);

      // Persist cart snapshot in Firestore to avoid Stripe's 500-char metadata value limit
      const checkoutSessionRef = db.collection("checkoutSessions").doc();
      const expiresAt = admin.firestore.Timestamp.fromMillis(
        Date.now() + 7 * 24 * 60 * 60 * 1000
      );

      await checkoutSessionRef.set({
        buyerId: uid,
        transferGroup,
        items: serializedCartItems,
        status: "pending",
        createdAt: FieldValue.serverTimestamp(),
        expiresAt,
      });

      let session: Stripe.Checkout.Session;
      try {
        session = await stripe.checkout.sessions.create({
          mode: "payment",
          line_items: lineItems,
          success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/checkout`,
          payment_intent_data: {
            transfer_group: transferGroup,
          },
          metadata: {
            buyerId: uid,
            transferGroup,
            checkoutSessionDocId: checkoutSessionRef.id,
          },
        });
      } catch (stripeErr) {
        await checkoutSessionRef.delete().catch((cleanupErr) => {
          console.warn(`[createCheckoutSession] Failed to clean up checkoutSessions/${checkoutSessionRef.id}:`, cleanupErr);
        });
        throw stripeErr;
      }

      await checkoutSessionRef.update({
        stripeSessionId: session.id,
      });

      return { url: session.url };
    } catch (error) {
      console.error("[createCheckoutSession] Error:", error);
      if (error instanceof functions.https.HttpsError) throw error;
      throw new functions.https.HttpsError("internal", "Failed to create checkout session.");
    }
  });

interface SerializedCartItem {
  itemId: string;
  itemType: "beat" | "samplePack";
  itemName?: string;
  licenseType?: string;
  streamCap?: number | null;
  producerId: string;
  producerName?: string;
  producerStripeAccountId: string;
  reducedFeeEligible?: boolean;
  price: number;
  upgradedFromPurchaseId?: string;
  priorPricePaid?: number;
}

interface CartItemSplit {
  platformFeeCents: number;
  stripeFeeCents: number;
  producerPayoutCents: number;
}

/**
 * Splits a Stripe charge's net amount (`balance_transaction.net`) across all items in a
 * (potentially multi-producer) cart using integer cents and the Largest Remainder Method.
 *
 * Model: Platform keeps 10% (or 7% for reduced-fee eligible producers) of each item's
 * gross price; producers absorb Stripe processing fees proportionally to their share
 * of the cart's gross total.
 * Invariant: sum(platformFeeCents) + sum(producerPayoutCents) === totalNetCents.
 */
function calculateCartItemSplits(
  cart: SerializedCartItem[],
  totalNetCents: number
): CartItemSplit[] {
  const grossCentsList = cart.map((item) => Math.round(Number(item.price) * 100));
  const totalGrossCents = grossCentsList.reduce((sum, c) => sum + c, 0);

  if (totalGrossCents <= 0) {
    throw new Error(`Invalid cart total gross cents: ${totalGrossCents}`);
  }

  // Proportionally allocate totalNetCents across cart items via Largest Remainder Method
  const exactShares = grossCentsList.map((grossCents, index) => {
    const exact = (totalNetCents * grossCents) / totalGrossCents;
    const floored = Math.floor(exact);
    return {
      index,
      grossCents,
      floored,
      remainder: exact - floored,
    };
  });

  const flooredSum = exactShares.reduce((sum, s) => sum + s.floored, 0);
  let centsToDistribute = totalNetCents - flooredSum;

  const itemNetCents = exactShares.map((s) => s.floored);
  const byRemainderDesc = [...exactShares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    if (b.grossCents !== a.grossCents) return b.grossCents - a.grossCents;
    return a.index - b.index;
  });

  for (let i = 0; i < byRemainderDesc.length && centsToDistribute > 0; i++) {
    itemNetCents[byRemainderDesc[i].index] += 1;
    centsToDistribute -= 1;
  }

  return cart.map((item, index) => {
    const grossCents = grossCentsList[index];
    const netCents = itemNetCents[index];
    const stripeFeeCents = grossCents - netCents;
    const feeRate = item.reducedFeeEligible
      ? REDUCED_PLATFORM_FEE_RATE
      : STANDARD_PLATFORM_FEE_RATE;
    const rawPlatformFeeCents = Math.round(grossCents * feeRate);
    const producerPayoutCents = Math.max(0, netCents - rawPlatformFeeCents);
    const platformFeeCents = netCents - producerPayoutCents;

    return {
      platformFeeCents,
      stripeFeeCents,
      producerPayoutCents,
    };
  });
}

/**
 * Cloud Function HTTPS Request: stripeWebhook
 * Handles Stripe events (Checkout complete, Account updated).
 * 
 * Testing required.
 * 
 */
export const stripeWebhook = functions
  .region("us-east4")
  .runWith({ secrets: [stripeSecretKey, stripeWebhookSecret, resendApiKey] })
  .https.onRequest(async (req, res) => {
    const sig = req.headers["stripe-signature"];
    const endpointSecret = stripeWebhookSecret.value();
    const stripe = new Stripe(stripeSecretKey.value(), { apiVersion: "2026-09-30.endive" });

    let event: Stripe.Event;

    try {
      if (!sig) throw new Error("Missing signature");
      event = stripe.webhooks.constructEvent(req.rawBody, sig, endpointSecret);
    } catch (err) {
      console.error(`Webhook signature verification failed: ${(err as Error).message}`);
      res.status(400).send(`Webhook Error: ${(err as Error).message}`);
      return;
    }

    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      if (event.type === "account.updated") {
        const account = event.data.object as Stripe.Account;
        const nextStatus = resolveStripeAccountStatus(account);
        const usersSnap = await db.collection("users").where("stripeAccountId", "==", account.id).get();
        if (!usersSnap.empty) {
          const userDoc = usersSnap.docs[0];
          const currentStatus = userDoc.data()?.producerProfile?.stripeStatus;
          if (currentStatus !== nextStatus) {
            await userDoc.ref.update({
              "producerProfile.stripeStatus": nextStatus,
            });
            console.log(`[stripeWebhook] Producer ${userDoc.id} Stripe status updated: ${currentStatus || "none"} -> ${nextStatus}.`);
          }
        }
      }
      else if (event.type === "checkout.session.completed") {
        const session = event.data.object as Stripe.Checkout.Session;

        if (session.payment_status === "paid" && session.metadata?.checkoutSessionDocId) {
          const checkoutSessionDocId = session.metadata.checkoutSessionDocId;
          const checkoutSessionRef = db.collection("checkoutSessions").doc(checkoutSessionDocId);
          const checkoutSessionSnap = await checkoutSessionRef.get();

          if (!checkoutSessionSnap.exists) {
            throw new Error(
              `Checkout session snapshot checkoutSessions/${checkoutSessionDocId} not found for Stripe session ${session.id}`
            );
          }

          const checkoutSessionData = checkoutSessionSnap.data()!;
          const cart = (checkoutSessionData.items || []) as SerializedCartItem[];
          if (cart.length === 0) {
            throw new Error(
              `Checkout session snapshot checkoutSessions/${checkoutSessionDocId} has no items`
            );
          }

          const buyerId = (checkoutSessionData.buyerId || session.metadata.buyerId) as string;
          const transferGroup = (checkoutSessionData.transferGroup || session.metadata.transferGroup) as string;
          const buyerEmail = session.customer_details?.email || null;
          const buyerLegalName = session.customer_details?.name?.trim() || null;

          // Retrieve payment intent with expanded latest_charge.balance_transaction to read actual net amount
          const paymentIntentId = session.payment_intent as string | null;
          if (!paymentIntentId) {
            throw new Error(`Missing payment_intent on checkout session ${session.id}`);
          }

          const pi = await stripe.paymentIntents.retrieve(paymentIntentId, {
            expand: ["latest_charge.balance_transaction"],
          });

          const latestCharge = pi.latest_charge;
          if (!latestCharge || typeof latestCharge === "string") {
            throw new Error(`Expanded latest_charge missing for payment intent ${paymentIntentId}`);
          }

          const chargeId = latestCharge.id;
          let balanceTx: Stripe.BalanceTransaction | null = null;
          if (latestCharge.balance_transaction) {
            if (typeof latestCharge.balance_transaction === "string") {
              balanceTx = await stripe.balanceTransactions.retrieve(latestCharge.balance_transaction);
            } else {
              balanceTx = latestCharge.balance_transaction;
            }
          }

          if (!balanceTx) {
            throw new Error(`Balance transaction not yet available for charge ${chargeId}`);
          }

          const splits = calculateCartItemSplits(cart, balanceTx.net);

          for (let i = 0; i < cart.length; i++) {
            const item = cart[i];
            const split = splits[i];
            const purchaseId = `${session.id}_${item.itemId}`;
            const purchaseRef = db.collection("purchases").doc(purchaseId);

            const doc = await purchaseRef.get();
            if (!doc.exists) {
              const platformFee = split.platformFeeCents / 100;
              const stripeFee = split.stripeFeeCents / 100;
              const producerPayout = split.producerPayoutCents / 100;

              let stripeTransferId: string | null = null;
              let payoutStatus: "paid" | "skipped_zero" = "skipped_zero";

              if (split.producerPayoutCents > 0) {
                // Execute transfer idempotently
                const transferParams: Stripe.TransferCreateParams = {
                  amount: split.producerPayoutCents,
                  currency: "usd",
                  destination: item.producerStripeAccountId,
                  transfer_group: transferGroup,
                  source_transaction: chargeId,
                };

                const transfer = await stripe.transfers.create(transferParams, {
                  idempotencyKey: `transfer_${purchaseId}`
                });
                stripeTransferId = transfer.id;
                payoutStatus = "paid";

                // Record oldestUnpaidFundsAt if not yet set (for 2-year holding limit safeguard)
                try {
                  const producerRef = db.collection("users").doc(item.producerId);
                  await db.runTransaction(async (tx) => {
                    const producerSnap = await tx.get(producerRef);
                    if (producerSnap.exists && !producerSnap.data()?.producerProfile?.oldestUnpaidFundsAt) {
                      tx.update(producerRef, {
                        "producerProfile.oldestUnpaidFundsAt": FieldValue.serverTimestamp(),
                      });
                    }
                  });
                } catch (agingErr) {
                  console.warn(
                    `[stripeWebhook] Failed to record oldestUnpaidFundsAt for producer ${item.producerId}:`,
                    agingErr
                  );
                }
              }

              await purchaseRef.set({
                buyerId,
                buyerEmail,
                buyerLegalName,
                producerId: item.producerId,
                producerName: item.producerName || null,
                producerStripeAccountId: item.producerStripeAccountId || null,
                itemId: item.itemId,
                itemName: item.itemName || null,
                itemType: item.itemType,
                licenseType: item.licenseType || null,
                streamCap: typeof item.streamCap === "number" ? item.streamCap : null,
                upgradedFromPurchaseId: item.upgradedFromPurchaseId || null,
                priorPricePaid:
                  typeof item.priorPricePaid === "number" ? item.priorPricePaid : null,
                price: item.price,
                platformFee,
                stripeFee,
                producerPayout,
                currency: "usd",
                stripeSessionId: session.id,
                stripePaymentIntentId: paymentIntentId,
                stripeTransferId,
                status: "completed",
                payoutStatus,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
              });

              if (item.upgradedFromPurchaseId) {
                try {
                  await db.collection("purchases").doc(item.upgradedFromPurchaseId).update({
                    upgradedToPurchaseId: purchaseId,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                  });
                } catch (upgradeLinkErr) {
                  console.warn(
                    `[stripeWebhook] Could not mark prior purchase ${item.upgradedFromPurchaseId} as upgraded:`,
                    upgradeLinkErr
                  );
                }
              }
            }
          }

          await checkoutSessionRef.update({
            status: "completed",
            stripeSessionId: session.id,
            completedAt: admin.firestore.FieldValue.serverTimestamp(),
          });

          console.log(`[stripeWebhook] Checkout session ${session.id} fully processed. License generation and email dispatched via onPurchaseCreated.`);
        }
      }
      else if (
        event.type === "payout.paid" ||
        event.type === "payout.failed" ||
        event.type === "payout.canceled"
      ) {
        const payoutObj = event.data.object as Stripe.Payout;
        let payoutDocSnap: admin.firestore.DocumentSnapshot | null = null;

        if (payoutObj.metadata?.producerId && payoutObj.metadata?.period) {
          const directSnap = await db
            .collection("payouts")
            .doc(`${payoutObj.metadata.producerId}_${payoutObj.metadata.period}`)
            .get();
          if (directSnap.exists) {
            payoutDocSnap = directSnap;
          }
        }

        if (!payoutDocSnap) {
          const querySnap = await db
            .collection("payouts")
            .where("stripePayoutId", "==", payoutObj.id)
            .limit(1)
            .get();
          if (!querySnap.empty) {
            payoutDocSnap = querySnap.docs[0];
          }
        }

        if (payoutDocSnap) {
          const payoutData = payoutDocSnap.data()!;
          await payoutDocSnap.ref.update({
            status: payoutObj.status,
            failureMessage: payoutObj.failure_message || null,
            updatedAt: FieldValue.serverTimestamp(),
          });

          console.log(
            `[stripeWebhook] Updated payout ${payoutDocSnap.id} (${payoutObj.id}) to status=${payoutObj.status}.`
          );

          if (event.type === "payout.failed") {
            const producerId = payoutData.producerId as string | undefined;
            if (producerId) {
              // Restore oldestUnpaidFundsAt so funds aren't treated as newly aged after a failed payout
              const producerRef = db.collection("users").doc(producerId);
              const producerSnap = await producerRef.get();
              if (producerSnap.exists) {
                const producerData = producerSnap.data()!;
                if (!producerData.producerProfile?.oldestUnpaidFundsAt) {
                  await producerRef.update({
                    "producerProfile.oldestUnpaidFundsAt":
                      payoutData.previousOldestUnpaidFundsAt || admin.firestore.Timestamp.now(),
                  });
                }

                if (producerData.email) {
                  const amountFormatted = `$${(payoutObj.amount / 100).toFixed(2)}`;
                  const reasonText = payoutObj.failure_message
                    ? `<p><strong>Reason reported by Stripe:</strong> ${payoutObj.failure_message}</p>`
                    : "";
                  try {
                    const resend = new Resend(resendApiKey.value());
                    await resend.emails.send({
                      from: "Tape Garden <notifications@mail.tapegarden.shop>",
                      to: producerData.email,
                      subject: "Action Required: Your Tape Garden Payout Failed",
                      html: `<p>Hi ${producerData.displayName || "Producer"},</p><p>Your recent payout request of <strong>${amountFormatted}</strong> could not be completed by your bank.</p>${reasonText}<p>Your funds remain safe in your Stripe balance. Please open your Stripe Express Dashboard from Studio Overview to verify or update your bank details, then request your payout again—failed payouts do not count against your monthly payout limit.</p>`,
                    });
                  } catch (emailErr) {
                    console.error(`[stripeWebhook] Failed to send payout failure email to ${producerData.email}:`, emailErr);
                  }
                }
              }
            }
          }
        } else {
          console.log(`[stripeWebhook] Received ${event.type} for untracked payout ${payoutObj.id}; skipping.`);
        }
      }

      res.status(200).send({ received: true });
    } catch (error) {
      console.error(`[stripeWebhook] Error processing event ${event.id}:`, error);
      res.status(500).send("Internal Server Error");
    }
  });

/**
 * Scheduled Job: incrementUploadSlots
 * Runs at midnight EST on the 1st of every month.
 * Grants +2 beat slots and +2 sample pack slots (up to a cap of 50) 
 * for all approved producers.
 */
export const incrementUploadSlots = functions
  .region("us-east4")
  .runWith({ maxInstances: 1, secrets: [resendApiKey] })
  .pubsub.schedule("30 7 8 * *")
  .timeZone("America/New_York")
  .onRun(async () => {
    console.log("[incrementUploadSlots] Starting monthly slot increment job.");
    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      const producersSnapshot = await db.collection("users")
        .where("role", "==", "producer")
        .where("producerProfile.status", "==", "approved")
        .get();

      if (producersSnapshot.empty) {
        console.log("[incrementUploadSlots] No approved producers found.");
        return null;
      }

      const now = admin.firestore.Timestamp.now();
      const currentMonthUTC = now.toDate().getUTCMonth();
      const currentYearUTC = now.toDate().getUTCFullYear();

      let batch = db.batch();
      let operationCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let cappedCount = 0;
      let failedBatchCount = 0;
      const emailsToSend: string[] = [];

      const commitBatch = async (currentBatch: admin.firestore.WriteBatch, count: number) => {
        try {
          await currentBatch.commit();
        } catch (error) {
          console.error("[incrementUploadSlots] Failed to commit a batch of", count, "updates:", error);
          failedBatchCount += count;
        }
      };

      for (const doc of producersSnapshot.docs) {
        const data = doc.data();
        const profile = data.producerProfile || {};

        // Idempotency: skip if already incremented this month
        let skip = false;
        if (profile.lastSlotIncrementDate) {
          // Field could be a Timestamp or Date depending on how it was written, usually Timestamp in Firestore
          const lastDateObj = profile.lastSlotIncrementDate.toDate ? profile.lastSlotIncrementDate.toDate() : new Date(profile.lastSlotIncrementDate);
          if (lastDateObj.getUTCMonth() === currentMonthUTC && lastDateObj.getUTCFullYear() === currentYearUTC) {
            skip = true;
          }
        }

        if (skip) {
          skippedCount++;
          continue;
        }

        const currentBeatSlots = profile.allocatedBeatSlots || 0;
        const currentPackSlots = profile.allocatedSamplePackSlots || 0;

        const calcNewSlots = (current: number) => {
          if (current >= 50) return current;
          return Math.min(current + 2, 50);
        };

        const finalBeatSlots = calcNewSlots(currentBeatSlots);
        const finalPackSlots = calcNewSlots(currentPackSlots);

        if (finalBeatSlots === currentBeatSlots && finalPackSlots === currentPackSlots) {
          cappedCount++;
          // Skip updating the date if we didn't actually increase slots
          continue;
        }

        batch.update(doc.ref, {
          "producerProfile.allocatedBeatSlots": finalBeatSlots,
          "producerProfile.allocatedSamplePackSlots": finalPackSlots,
          "producerProfile.lastSlotIncrementDate": now
        });

        if (data.email) {
          emailsToSend.push(data.email);
        }

        updatedCount++;
        operationCount++;

        if (operationCount === 500) {
          await commitBatch(batch, operationCount);
          batch = db.batch();
          operationCount = 0;
        }
      }

      if (operationCount > 0) {
        await commitBatch(batch, operationCount);
      }

      if (emailsToSend.length > 0) {
        const resend = new Resend(resendApiKey.value());
        const BATCH_SIZE = 100;
        for (let i = 0; i < emailsToSend.length; i += BATCH_SIZE) {
          const emailBatch = emailsToSend.slice(i, i + BATCH_SIZE);
          try {
            const { data, error } = await resend.batch.send(emailBatch.map(email => ({
              from: "Tape Garden <notifications@mail.tapegarden.shop>",
              to: email,
              subject: "New Upload Slots Available!",
              html: "<p>Great news! Your monthly upload slots have been refreshed.</p><p>Log in to Tape Garden to share your new sounds.</p>"
            })));

            if (error) {
              console.error("[incrementUploadSlots] Error from Resend API:", error);
            } else {
              console.log(`[incrementUploadSlots] Sent ${emailBatch.length} re-engagement emails.`, data);
            }
          } catch (e) {
            console.error("[incrementUploadSlots] Failed to execute email batch request:", e);
          }
        }
      }

      console.log(`[incrementUploadSlots] Job complete. Updated: ${updatedCount}, Skipped: ${skippedCount}, Capped: ${cappedCount}, Failed in batches: ${failedBatchCount}`);
      return null;
    } catch (error) {
      console.error("[incrementUploadSlots] Fatal error during slot increment:", error);
      return null;
    }
  });

/**
 * Scheduled Job: evaluateProducerFeeEligibility
 * Runs at midnight America/New_York (EST/EDT) on the 1st of every month.
 * Evaluates each approved producer's gross sales over the prior 6 completed
 * calendar months and updates `producerProfile.reducedFeeEligible` (true if >= $1,500).
 */
export const evaluateProducerFeeEligibility = functions
  .region("us-east4")
  .runWith({ maxInstances: 1 })
  .pubsub.schedule("0 0 1 * *")
  .timeZone(APP_TIMEZONE)
  .onRun(async () => {
    console.log("[evaluateProducerFeeEligibility] Starting monthly fee eligibility check.");
    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      const periods = getPreviousEasternPeriods(6);
      console.log(`[evaluateProducerFeeEligibility] Evaluating 6-month window: ${periods.join(", ")}`);

      const producersSnapshot = await db.collection("users")
        .where("role", "==", "producer")
        .where("producerProfile.status", "==", "approved")
        .get();

      if (producersSnapshot.empty) {
        console.log("[evaluateProducerFeeEligibility] No approved producers found.");
        return null;
      }

      let batch = db.batch();
      let operationCount = 0;
      let updatedToEligible = 0;
      let updatedToStandard = 0;
      let unchangedCount = 0;
      let failedBatchCount = 0;

      const commitBatch = async (currentBatch: admin.firestore.WriteBatch, count: number) => {
        try {
          await currentBatch.commit();
        } catch (error) {
          console.error("[evaluateProducerFeeEligibility] Failed to commit a batch of", count, "updates:", error);
          failedBatchCount += count;
        }
      };

      const thresholdCents = Math.round(REDUCED_FEE_SIX_MONTH_GROSS_THRESHOLD * 100);

      for (const producerDoc of producersSnapshot.docs) {
        const producerId = producerDoc.id;
        const profile = producerDoc.data().producerProfile || {};
        const currentlyEligible = Boolean(profile.reducedFeeEligible);

        const summaryRefs = periods.map((period) =>
          db.collection("producerSalesSummary").doc(`${producerId}_${period}`)
        );
        const summaryDocs = await db.getAll(...summaryRefs);

        let sixMonthGrossCents = 0;
        for (const summarySnap of summaryDocs) {
          if (!summarySnap.exists) continue;
          const summaryData = summarySnap.data();
          const grossDollars =
            typeof summaryData?.totalGrossRevenue === "number" ? summaryData.totalGrossRevenue : 0;
          sixMonthGrossCents += Math.round(grossDollars * 100);
        }

        const shouldBeEligible = sixMonthGrossCents >= thresholdCents;

        if (currentlyEligible === shouldBeEligible) {
          unchangedCount++;
          continue;
        }

        batch.update(producerDoc.ref, {
          "producerProfile.reducedFeeEligible": shouldBeEligible,
        });

        if (shouldBeEligible) {
          updatedToEligible++;
        } else {
          updatedToStandard++;
        }
        operationCount++;

        if (operationCount === 500) {
          await commitBatch(batch, operationCount);
          batch = db.batch();
          operationCount = 0;
        }
      }

      if (operationCount > 0) {
        await commitBatch(batch, operationCount);
      }

      console.log(
        `[evaluateProducerFeeEligibility] Job complete. Window: [${periods[0]}..${periods[periods.length - 1]}], ` +
        `Promoted (7%): ${updatedToEligible}, Reverted (10%): ${updatedToStandard}, ` +
        `Unchanged: ${unchangedCount}, Failed in batches: ${failedBatchCount}`
      );
      return null;
    } catch (error) {
      console.error("[evaluateProducerFeeEligibility] Fatal error during eligibility check:", error);
      return null;
    }
  });

/**
 * Scheduled Job: sweepAgingProducerBalances
 * Runs at 06:00 America/New_York on the 1st of every month.
 * Finds producers whose oldest unpaid funds are >= 22 months old (2-month buffer
 * before Stripe's 24-month US Express holding limit) and automatically triggers
 * a standard full-sweep payout, bypassing the $50 minimum.
 */
export const sweepAgingProducerBalances = functions
  .region("us-east4")
  .runWith({ maxInstances: 1, secrets: [stripeSecretKey, resendApiKey] })
  .pubsub.schedule("0 6 1 * *")
  .timeZone(APP_TIMEZONE)
  .onRun(async () => {
    console.log("[sweepAgingProducerBalances] Starting monthly aging balance sweep.");
    const db = getFirestore(admin.app(), "tape-garden-db");
    const stripe = new Stripe(stripeSecretKey.value(), { apiVersion: "2026-09-30.endive" });

    try {
      const cutoffDate = getAgingCutoffDate();
      const cutoffTimestamp = admin.firestore.Timestamp.fromDate(cutoffDate);
      const currentPeriod = getEasternYearMonth();

      const agingSnap = await db
        .collection("users")
        .where("producerProfile.oldestUnpaidFundsAt", "<=", cutoffTimestamp)
        .get();

      if (agingSnap.empty) {
        console.log("[sweepAgingProducerBalances] No producers with aging balances found.");
        return null;
      }

      let sweptCount = 0;
      let clearedZeroCount = 0;
      let skippedCount = 0;
      let errorCount = 0;

      for (const userDoc of agingSnap.docs) {
        const producerId = userDoc.id;
        const userData = userDoc.data();
        const stripeAccountId = userData.stripeAccountId as string | undefined;

        if (!stripeAccountId || userData.producerProfile?.stripeStatus !== "active") {
          skippedCount++;
          continue;
        }

        try {
          const balance = await stripe.balance.retrieve({}, { stripeAccount: stripeAccountId });
          const { availableCents, pendingCents } = extractUsdBalanceCents(balance);

          if (availableCents <= 0 && pendingCents <= 0) {
            await userDoc.ref.update({
              "producerProfile.oldestUnpaidFundsAt": null,
            });
            clearedZeroCount++;
            continue;
          }

          if (availableCents <= 0) {
            skippedCount++;
            continue;
          }

          const payout = await stripe.payouts.create(
            {
              amount: availableCents,
              currency: "usd",
              method: "standard",
              metadata: {
                producerId,
                period: currentPeriod,
                trigger: "aging_auto_sweep",
              },
            },
            {
              stripeAccount: stripeAccountId,
              idempotencyKey: `aging_sweep_${producerId}_${currentPeriod}`,
            }
          );

          const payoutDocRef = db.collection("payouts").doc(`${producerId}_${currentPeriod}`);
          await payoutDocRef.set(
            {
              producerId,
              stripeAccountId,
              period: currentPeriod,
              stripePayoutId: payout.id,
              amountCents: availableCents,
              currency: "usd",
              status: payout.status,
              attemptCount: 1,
              trigger: "aging_auto_sweep",
              failureMessage: null,
              previousOldestUnpaidFundsAt: userData.producerProfile?.oldestUnpaidFundsAt ?? null,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );

          const nextOldestUnpaidFundsAt =
            pendingCents <= 0
              ? null
              : admin.firestore.Timestamp.fromMillis(Date.now() - PENDING_FUNDS_AGING_BUFFER_MS);

          await userDoc.ref.update({
            "producerProfile.oldestUnpaidFundsAt": nextOldestUnpaidFundsAt,
          });

          if (userData.email) {
            const amountFormatted = `$${(availableCents / 100).toFixed(2)}`;
            try {
              const resend = new Resend(resendApiKey.value());
              await resend.emails.send({
                from: "Tape Garden <notifications@mail.tapegarden.shop>",
                to: userData.email,
                subject: "Automatic Payout Issued from Tape Garden",
                html: `<p>Hi ${userData.displayName || "Producer"},</p><p>We automatically issued a payout of <strong>${amountFormatted}</strong> to your connected bank account because your balance was approaching Stripe's 2-year holding limit (bypassing the standard $50 minimum).</p><p>You can view payout details anytime from your Stripe Express Dashboard in Studio Overview.</p>`,
              });
            } catch (emailErr) {
              console.error(`[sweepAgingProducerBalances] Failed to email ${userData.email}:`, emailErr);
            }
          }

          sweptCount++;
        } catch (err) {
          errorCount++;
          console.error(`[sweepAgingProducerBalances] Failed to sweep balance for producer ${producerId}:`, err);
        }
      }

      console.log(
        `[sweepAgingProducerBalances] Job complete. Swept: ${sweptCount}, Cleared Zero: ${clearedZeroCount}, Skipped: ${skippedCount}, Errors: ${errorCount}`
      );
      return null;
    } catch (error) {
      console.error("[sweepAgingProducerBalances] Fatal error:", error);
      return null;
    }
  });

interface GenerateInviteData {
  inviteeName: string;
}

/**
 * Cloud Function HTTPS Callable: generateInvite
 * Admin-only endpoint to generate a unique invite link token for a producer.
 */
export const generateInvite = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth || (context.auth.token.role !== "admin" && !context.auth.token.admin)) {
      throw new functions.https.HttpsError("permission-denied", "Only admins can generate invites.");
    }

    const { inviteeName } = (data || {}) as GenerateInviteData;
    if (!inviteeName || typeof inviteeName !== "string" || inviteeName.trim() === "") {
      throw new functions.https.HttpsError("invalid-argument", "Missing or invalid inviteeName.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const invitesRef = db.collection("invites");

    try {
      const expirationDate = new Date();
      expirationDate.setDate(expirationDate.getDate() + 60); // 60 days expiration

      const newInvite = await invitesRef.add({
        inviteeName: inviteeName.trim(),
        expirationTimestamp: admin.firestore.Timestamp.fromDate(expirationDate),
        status: "pending",
        createdAt: FieldValue.serverTimestamp(),
        createdBy: context.auth.uid,
      });

      return { success: true, token: newInvite.id };
    } catch (error) {
      console.error("[generateInvite] Error:", error);
      throw new functions.https.HttpsError("internal", "An error occurred while generating the invite.");
    }
  });

interface ValidateInviteData {
  token: string;
}

/**
 * Cloud Function HTTPS Callable: validateInvite
 * Public endpoint to check if an invite token is valid and pending.
 */
export const validateInvite = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown) => {
    const { token } = (data || {}) as ValidateInviteData;

    if (!token || typeof token !== "string") {
      throw new functions.https.HttpsError("invalid-argument", "Missing or invalid token.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      const inviteDoc = await db.collection("invites").doc(token).get();
      if (!inviteDoc.exists) {
        return { valid: false, reason: "not-found" };
      }

      const inviteData = inviteDoc.data()!;
      if (inviteData.status !== "pending") {
        return { valid: false, reason: "used-or-expired" };
      }

      const expiration = (inviteData.expirationTimestamp as admin.firestore.Timestamp).toDate();
      if (expiration < new Date()) {
        // Technically expired, but status might still be pending in DB
        return { valid: false, reason: "used-or-expired" };
      }

      return { valid: true, inviteeName: inviteData.inviteeName };
    } catch (error) {
      console.error("[validateInvite] Error:", error);
      throw new functions.https.HttpsError("internal", "An error occurred while validating the invite.");
    }
  });

interface AcceptInviteData {
  token: string;
  profileData?: {
    displayName?: string;
    bio?: string;
    photoURL?: string;
    socialLinks?: string[];
  };
}

/**
 * Cloud Function HTTPS Callable: acceptInvite
 * Endpoint for authenticated users to accept an invite, granting them producer status.
 */
export const acceptInvite = functions
  .region("us-east4")
  .runWith({ maxInstances: 10 })
  .https.onCall(async (data: unknown, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "You must be logged in to accept an invite.");
    }

    if (context.auth.token.role === "producer" || context.auth.token.producer) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "This account is already registered as a producer."
      );
    }
    if (context.auth.token.role === "admin" || context.auth.token.admin) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "Admin accounts cannot accept producer invites."
      );
    }

    const uid = context.auth.uid;
    const authEmail = context.auth.token.email || "";
    const authName = context.auth.token.name || "Anonymous";
    const { token, profileData } = (data || {}) as AcceptInviteData;

    if (!token || typeof token !== "string") {
      throw new functions.https.HttpsError("invalid-argument", "Missing or invalid token.");
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const inviteRef = db.collection("invites").doc(token);
    const userRef = db.collection("users").doc(uid);

    try {
      await db.runTransaction(async (transaction) => {
        const inviteDoc = await transaction.get(inviteRef);
        if (!inviteDoc.exists) {
          throw new functions.https.HttpsError("not-found", "Invite not found.");
        }

        const inviteData = inviteDoc.data()!;
        if (inviteData.status !== "pending") {
          throw new functions.https.HttpsError("failed-precondition", "Invite is no longer valid.");
        }

        const expiration = (inviteData.expirationTimestamp as admin.firestore.Timestamp).toDate();
        if (expiration < new Date()) {
          throw new functions.https.HttpsError("failed-precondition", "Invite has expired.");
        }

        // Get user doc (must happen before any writes)
        const userDoc = await transaction.get(userRef);
        const existingUserData = userDoc.exists ? userDoc.data()! : null;

        if (existingUserData?.role === "producer") {
          throw new functions.https.HttpsError(
            "failed-precondition",
            "This account is already registered as a producer."
          );
        }
        if (existingUserData?.role === "admin") {
          throw new functions.https.HttpsError(
            "failed-precondition",
            "Admin accounts cannot accept producer invites."
          );
        }

        // Mark invite as used
        transaction.update(inviteRef, {
          status: "used",
          usedBy: uid,
          usedAt: FieldValue.serverTimestamp(),
        });

        const producerProfile = {
          status: "approved",
          allocatedBeatSlots: 2,
          allocatedSamplePackSlots: 2,
          lastSlotIncrementDate: FieldValue.serverTimestamp(),
          reducedFeeEligible: false,
          bio: profileData?.bio || "",
          socialLinks: profileData?.socialLinks || [],
          avatarUrl: profileData?.photoURL || "",
        };

        if (existingUserData) {
          // Preserve existing user/buyer fields (uid, email, createdAt, stripeCustomerId, etc.)
          transaction.update(userRef, {
            role: "producer",
            displayName: profileData?.displayName || existingUserData.displayName || authName,
            stripeAccountId: null,
            producerProfile,
          });
        } else {
          // If the user document hasn't been created by onUserCreated yet
          transaction.set(userRef, {
            uid: uid,
            role: "producer",
            email: authEmail,
            displayName: profileData?.displayName || authName,
            createdAt: FieldValue.serverTimestamp(),
            stripeCustomerId: null,
            stripeAccountId: null,
            producerProfile,
          });
        }
      });

      // After successful transaction, set custom claim
      await admin.auth().setCustomUserClaims(uid, {
        role: "producer",
        producer: true,
      });

      return { success: true };
    } catch (error) {
      console.error("[acceptInvite] Error:", error);
      if (error instanceof functions.https.HttpsError) throw error;
      throw new functions.https.HttpsError("internal", "An error occurred while accepting the invite.");
    }
  });

export interface AlgoliaBeatRecord {
  objectID: string;
  title: string;
  producerId: string;
  producerName: string;
  tags: string[];
  bpm: number | null;
  key: string;
  price: number;
  audioPreviewUrl: string;
  coverArtUrl: string;
  curated: boolean;
  createdAt: number;
}

export function buildAlgoliaBeatRecord(
  beatId: string,
  beatData: admin.firestore.DocumentData,
  producerName: string
): AlgoliaBeatRecord {
  const createdAtVal = beatData.createdAt;
  let createdAtMs = Date.now();
  if (createdAtVal && typeof createdAtVal.toMillis === "function") {
    createdAtMs = createdAtVal.toMillis();
  } else if (typeof createdAtVal === "string" || typeof createdAtVal === "number") {
    const parsed = new Date(createdAtVal).getTime();
    if (!isNaN(parsed)) createdAtMs = parsed;
  }

  const licenses = Array.isArray(beatData.licenses) ? beatData.licenses : [];
  const price = typeof licenses[0]?.price === "number" ? licenses[0].price : 29.99;

  return {
    objectID: beatId,
    title: beatData.title || "",
    producerId: beatData.producerId || "",
    producerName: producerName || "Unknown Producer",
    tags: Array.isArray(beatData.tags) ? beatData.tags : [],
    bpm: typeof beatData.bpm === "number" ? beatData.bpm : null,
    key: beatData.key || "",
    price,
    audioPreviewUrl: beatData.audioPreviewUrl || "",
    coverArtUrl: beatData.coverArtUrl || "",
    curated: Boolean(beatData.curated),
    createdAt: createdAtMs,
  };
}

function didAlgoliaBeatFieldsChange(
  before: admin.firestore.DocumentData,
  after: admin.firestore.DocumentData
): boolean {
  if (before.status !== after.status) return true;
  if (before.title !== after.title) return true;
  if (before.producerId !== after.producerId) return true;
  if (before.bpm !== after.bpm) return true;
  if (before.key !== after.key) return true;
  if ((before.coverArtUrl || "") !== (after.coverArtUrl || "")) return true;
  if ((before.audioPreviewUrl || "") !== (after.audioPreviewUrl || "")) return true;
  if (Boolean(before.curated) !== Boolean(after.curated)) return true;

  const beforePrice = Array.isArray(before.licenses) ? before.licenses[0]?.price : undefined;
  const afterPrice = Array.isArray(after.licenses) ? after.licenses[0]?.price : undefined;
  if (beforePrice !== afterPrice) return true;

  const beforeTags = Array.isArray(before.tags) ? before.tags : [];
  const afterTags = Array.isArray(after.tags) ? after.tags : [];
  if (beforeTags.length !== afterTags.length) return true;
  for (let i = 0; i < beforeTags.length; i++) {
    if (beforeTags[i] !== afterTags[i]) return true;
  }

  return false;
}

/**
 * Cloud Function Trigger: onBeatWritten
 * Synchronizes beat records in the Algolia `beats` index when a beat document
 * in `tape-garden-db` is created, updated, or deleted.
 * Strictly indexes only beats where status === "published" AND producer's stripeStatus === "active".
 */
export const onBeatWritten = functions
  .region("us-east4")
  .runWith({ maxInstances: 10, secrets: [algoliaAppId, algoliaAdminKey] })
  .firestore
  .database("tape-garden-db")
  .document("beats/{beatId}")
  .onWrite(async (change, context) => {
    const beatId = context.params.beatId;
    const appId = algoliaAppId.value();
    const adminKey = algoliaAdminKey.value();

    if (!appId || !adminKey) {
      console.warn("[onBeatWritten] Algolia credentials not configured. Skipping sync.");
      return;
    }

    const client = algoliasearch(appId, adminKey);

    try {
      // 1. Deleted or non-published beat -> remove from Algolia
      if (!change.after.exists) {
        await client.deleteObject({ indexName: ALGOLIA_BEATS_INDEX, objectID: beatId });
        console.log(`[onBeatWritten] Deleted beat ${beatId} from Algolia.`);
        return;
      }

      const afterData = change.after.data()!;
      if (afterData.status !== "published") {
        // Only call deleteObject if it didn't exist before or was previously published
        if (!change.before.exists || change.before.data()?.status === "published") {
          await client.deleteObject({ indexName: ALGOLIA_BEATS_INDEX, objectID: beatId });
          console.log(`[onBeatWritten] Removed non-published beat ${beatId} (status: ${afterData.status}) from Algolia.`);
        }
        return;
      }

      // 2. No-op guard if already published and no indexed fields changed
      if (change.before.exists && !didAlgoliaBeatFieldsChange(change.before.data()!, afterData)) {
        return;
      }

      // 3. Fetch producer to check stripeStatus === "active" and get displayName
      const db = getFirestore(admin.app(), "tape-garden-db");
      const producerId = afterData.producerId;
      if (!producerId) {
        await client.deleteObject({ indexName: ALGOLIA_BEATS_INDEX, objectID: beatId });
        return;
      }

      const producerDoc = await db.collection("users").doc(producerId).get();
      if (!producerDoc.exists) {
        await client.deleteObject({ indexName: ALGOLIA_BEATS_INDEX, objectID: beatId });
        console.log(`[onBeatWritten] Producer ${producerId} not found; removed beat ${beatId} from Algolia.`);
        return;
      }

      const producerData = producerDoc.data()!;
      const isAcceptingPayments =
        producerData.role === "producer" &&
        producerData.producerProfile?.status === "approved" &&
        producerData.producerProfile?.stripeStatus === "active";

      if (!isAcceptingPayments) {
        await client.deleteObject({ indexName: ALGOLIA_BEATS_INDEX, objectID: beatId });
        console.log(`[onBeatWritten] Producer ${producerId} is not actively accepting payments; removed beat ${beatId} from Algolia.`);
        return;
      }

      const record = buildAlgoliaBeatRecord(beatId, afterData, producerData.displayName || "Unknown Producer");
      await client.saveObject({
        indexName: ALGOLIA_BEATS_INDEX,
        body: record as unknown as Record<string, unknown>,
      });
      console.log(`[onBeatWritten] Synced beat ${beatId} ("${record.title}") to Algolia.`);
    } catch (error) {
      console.error(`[onBeatWritten] Error syncing beat ${beatId} to Algolia:`, error);
      throw error;
    }
  });

/**
 * Cloud Function Trigger: onProducerUpdated
 * Watches `users/{userId}` for changes to `displayName` or payment eligibility
 * (`role`, `producerProfile.status`, `producerProfile.stripeStatus`).
 * Early-exits immediately if none of those fields changed.
 */
export const onProducerUpdated = functions
  .region("us-east4")
  .runWith({ maxInstances: 10, secrets: [algoliaAppId, algoliaAdminKey] })
  .firestore
  .database("tape-garden-db")
  .document("users/{userId}")
  .onWrite(async (change, context) => {
    const userId = context.params.userId;

    // Ignore pure user creation (a newly created user has 0 published beats)
    if (!change.before.exists && change.after.exists) {
      return;
    }

    const beforeData = change.before.exists ? change.before.data()! : null;
    const afterData = change.after.exists ? change.after.data()! : null;

    const wasEligible = Boolean(
      beforeData &&
      beforeData.role === "producer" &&
      beforeData.producerProfile?.status === "approved" &&
      beforeData.producerProfile?.stripeStatus === "active"
    );

    const isEligible = Boolean(
      afterData &&
      afterData.role === "producer" &&
      afterData.producerProfile?.status === "approved" &&
      afterData.producerProfile?.stripeStatus === "active"
    );

    const beforeName = beforeData?.displayName || "";
    const afterName = afterData?.displayName || "";

    // Fast early exit: if eligibility didn't change, and either they aren't eligible or their displayName didn't change
    if (wasEligible === isEligible && (!isEligible || beforeName === afterName)) {
      return;
    }

    const appId = algoliaAppId.value();
    const adminKey = algoliaAdminKey.value();
    if (!appId || !adminKey) {
      console.warn("[onProducerUpdated] Algolia credentials not configured. Skipping sync.");
      return;
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const client = algoliasearch(appId, adminKey);

    try {
      if (isEligible && afterData) {
        // Producer became eligible OR updated their displayName while eligible -> batch upsert published beats
        const beatsSnap = await db.collection("beats")
          .where("producerId", "==", userId)
          .where("status", "==", "published")
          .get();

        if (beatsSnap.empty) return;

        const objects = beatsSnap.docs.map((doc) =>
          buildAlgoliaBeatRecord(doc.id, doc.data(), afterData.displayName || "Unknown Producer") as unknown as Record<string, unknown>
        );

        await client.saveObjects({
          indexName: ALGOLIA_BEATS_INDEX,
          objects,
        });
        console.log(`[onProducerUpdated] Synced ${objects.length} published beats for producer ${userId} to Algolia.`);
      } else if (wasEligible && !isEligible) {
        // Producer lost eligibility or was deleted -> remove all their beats from Algolia
        const beatsSnap = await db.collection("beats")
          .where("producerId", "==", userId)
          .get();

        if (beatsSnap.empty) return;

        const objectIDs = beatsSnap.docs.map((doc) => doc.id);
        await client.deleteObjects({
          indexName: ALGOLIA_BEATS_INDEX,
          objectIDs,
        });
        console.log(`[onProducerUpdated] Removed ${objectIDs.length} beats for producer ${userId} from Algolia.`);
      }
    } catch (error) {
      console.error(`[onProducerUpdated] Error syncing beats for producer ${userId}:`, error);
      throw error;
    }
  });

/**
 * Cloud Function Trigger: syncBeatEmbedding
 * Synchronizes 768-dim semantic embeddings in the isolated `beatEmbeddings` collection
 * whenever a beat document in `tape-garden-db` is created, updated, or deleted.
 * Strictly indexes only beats where status === "published" AND producer's stripeStatus === "active".
 */
export const syncBeatEmbedding = functions
  .region("us-east4")
  .runWith({ maxInstances: 10, secrets: [geminiApiKey] })
  .firestore
  .database("tape-garden-db")
  .document("beats/{beatId}")
  .onWrite(async (change, context) => {
    const beatId = context.params.beatId;
    const apiKey = geminiApiKey.value();

    if (!apiKey) {
      console.warn("[syncBeatEmbedding] GEMINI_API_KEY not configured. Skipping embedding sync.");
      return;
    }

    const db = getFirestore(admin.app(), "tape-garden-db");
    const embeddingRef = db.collection(BEAT_EMBEDDINGS_COLLECTION).doc(beatId);

    try {
      // 1. Deleted beat -> remove vector record
      if (!change.after.exists) {
        await embeddingRef.delete();
        console.log(`[syncBeatEmbedding] Deleted beatEmbedding ${beatId}.`);
        return;
      }

      const afterData = change.after.data()!;
      if (afterData.status !== "published") {
        // Only delete if newly created or previously published
        if (!change.before.exists || change.before.data()?.status === "published") {
          await embeddingRef.delete();
          console.log(
            `[syncBeatEmbedding] Removed non-published beat ${beatId} (status: ${afterData.status}) from beatEmbeddings.`
          );
        }
        return;
      }

      // 2. No-op guard: skip if already published and no semantic/eligibility fields changed
      if (change.before.exists && !didSemanticBeatFieldsChange(change.before.data()!, afterData)) {
        return;
      }

      // 3. Verify producer payment eligibility (approved producer with active Stripe Connect)
      const producerId = afterData.producerId;
      if (!producerId) {
        await embeddingRef.delete();
        return;
      }

      const producerDoc = await db.collection("users").doc(producerId).get();
      if (!producerDoc.exists) {
        await embeddingRef.delete();
        console.log(`[syncBeatEmbedding] Producer ${producerId} not found; removed beatEmbedding ${beatId}.`);
        return;
      }

      const producerData = producerDoc.data()!;
      const isAcceptingPayments =
        producerData.role === "producer" &&
        producerData.producerProfile?.status === "approved" &&
        producerData.producerProfile?.stripeStatus === "active";

      if (!isAcceptingPayments) {
        await embeddingRef.delete();
        console.log(
          `[syncBeatEmbedding] Producer ${producerId} is not actively accepting payments; removed beatEmbedding ${beatId}.`
        );
        return;
      }

      // 4. Generate 768-dim L2-normalized embedding and write to beatEmbeddings/{beatId}
      const compositeText = buildBeatEmbeddingText(afterData);
      const vectorValues = await generateDocumentEmbedding(apiKey, compositeText);

      await embeddingRef.set({
        producerId,
        embedding: FieldValue.vector(vectorValues),
        updatedAt: FieldValue.serverTimestamp(),
      });
      console.log(`[syncBeatEmbedding] Synced beatEmbedding ${beatId} ("${afterData.title || ""}").`);
    } catch (error) {
      console.error(`[syncBeatEmbedding] Error syncing beatEmbedding ${beatId}:`, error);
      throw error;
    }
  });

/**
 * Cloud Function Trigger: syncProducerBeatEmbeddings
 * Watches `users/{userId}` for transitions in payment eligibility
 * (`role === "producer"`, `producerProfile.status === "approved"`, `producerProfile.stripeStatus === "active"`).
 * Early-exits immediately on unrelated user updates (including displayName edits, since producerName is omitted from embeddings).
 */
export const syncProducerBeatEmbeddings = functions
  .region("us-east4")
  .runWith({ maxInstances: 10, secrets: [geminiApiKey] })
  .firestore
  .database("tape-garden-db")
  .document("users/{userId}")
  .onWrite(async (change, context) => {
    const userId = context.params.userId;

    if (!change.before.exists && change.after.exists) {
      return;
    }

    const beforeData = change.before.exists ? change.before.data()! : null;
    const afterData = change.after.exists ? change.after.data()! : null;

    const wasEligible = Boolean(
      beforeData &&
        beforeData.role === "producer" &&
        beforeData.producerProfile?.status === "approved" &&
        beforeData.producerProfile?.stripeStatus === "active"
    );

    const isEligible = Boolean(
      afterData &&
        afterData.role === "producer" &&
        afterData.producerProfile?.status === "approved" &&
        afterData.producerProfile?.stripeStatus === "active"
    );

    // Fast early exit unless Stripe/producer eligibility flipped
    if (wasEligible === isEligible) {
      return;
    }

    const apiKey = geminiApiKey.value();
    if (!apiKey) {
      console.warn("[syncProducerBeatEmbeddings] GEMINI_API_KEY not configured. Skipping sync.");
      return;
    }

    const db = getFirestore(admin.app(), "tape-garden-db");

    try {
      if (!wasEligible && isEligible) {
        // Producer became payment-eligible -> batch-generate embeddings for their published beats
        const beatsSnap = await db
          .collection("beats")
          .where("producerId", "==", userId)
          .where("status", "==", "published")
          .get();

        if (beatsSnap.empty) return;

        const texts = beatsSnap.docs.map((doc) => buildBeatEmbeddingText(doc.data()));
        const vectors = await generateDocumentEmbeddingsBatch(apiKey, texts);

        const batchLimit = 400;
        for (let i = 0; i < beatsSnap.docs.length; i += batchLimit) {
          const batch = db.batch();
          const slice = beatsSnap.docs.slice(i, i + batchLimit);
          slice.forEach((doc, idx) => {
            const ref = db.collection(BEAT_EMBEDDINGS_COLLECTION).doc(doc.id);
            batch.set(ref, {
              producerId: userId,
              embedding: FieldValue.vector(vectors[i + idx]),
              updatedAt: FieldValue.serverTimestamp(),
            });
          });
          await batch.commit();
        }
        console.log(
          `[syncProducerBeatEmbeddings] Embedded ${beatsSnap.docs.length} published beats for producer ${userId}.`
        );
      } else if (wasEligible && !isEligible) {
        // Producer lost eligibility or was deleted -> remove all their records directly from beatEmbeddings
        const embSnap = await db
          .collection(BEAT_EMBEDDINGS_COLLECTION)
          .where("producerId", "==", userId)
          .get();

        if (embSnap.empty) return;

        const batchLimit = 400;
        for (let i = 0; i < embSnap.docs.length; i += batchLimit) {
          const batch = db.batch();
          embSnap.docs.slice(i, i + batchLimit).forEach((doc) => batch.delete(doc.ref));
          await batch.commit();
        }
        console.log(
          `[syncProducerBeatEmbeddings] Removed ${embSnap.docs.length} beatEmbeddings for producer ${userId}.`
        );
      }
    } catch (error) {
      console.error(
        `[syncProducerBeatEmbeddings] Error syncing beatEmbeddings for producer ${userId}:`,
        error
      );
      throw error;
    }
  });

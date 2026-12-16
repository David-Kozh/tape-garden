"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { db, functions } from "@/lib/firebase";
import { doc, getDoc, collection, query, where, getCountFromServer } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import type { User } from "@/types";
import { Clock, CheckCircle2, AlertCircle, Loader2, ArrowUpRight, Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BasicSalesStats } from "@/components/dashboard/BasicSalesStats";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

interface StripeBalanceData {
  availableCents: number;
  pendingCents: number;
  minPayoutCents: number;
  hasPayoutThisMonth: boolean;
  activePayout: {
    amountCents: number;
    status: string;
    createdAt: number;
  } | null;
  agingBypassEligible: boolean;
  canRequestPayout: boolean;
  nextEligiblePeriod: string;
}

function formatCents(cents: number): string {
  const isNegative = cents < 0;
  const formatted = (Math.abs(cents) / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
  return isNegative ? `-${formatted}` : formatted;
}

function formatNextEligiblePeriod(period: string): string {
  const [yearStr, monthStr] = period.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month) return "the 1st of next month";
  const d = new Date(Date.UTC(year, month - 1, 1));
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
export default function DashboardOverview() {
  const { user, role } = useAuth();
  const router = useRouter();

  const [profile, setProfile] = useState<User["producerProfile"] | null>(null);
  const [beatsUsed, setBeatsUsed] = useState<number>(0);
  const [packsUsed, setPacksUsed] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [stripeAccountId, setStripeAccountId] = useState<string | null>(null);
  const [stripeStatus, setStripeStatus] = useState<string | null>(null);
  const [stripeLoading, setStripeLoading] = useState(false);
  const [balanceData, setBalanceData] = useState<StripeBalanceData | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [payoutConfirmOpen, setPayoutConfirmOpen] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);

  const fetchStripeBalance = useCallback(async () => {
    setBalanceLoading(true);
    setBalanceError(null);
    try {
      const getStripeBalance = httpsCallable(functions, "getStripeBalance");
      const res = await getStripeBalance();
      setBalanceData(res.data as StripeBalanceData);
    } catch (error) {
      console.error("Error fetching Stripe balance:", error);
      setBalanceError("Unable to load balance right now.");
    } finally {
      setBalanceLoading(false);
    }
  }, []);

  useEffect(() => {
    if (role && role !== "producer" && role !== "admin") {
      router.replace("/dashboard/collection");
    }
  }, [role, router]);

  useEffect(() => {
    async function fetchDashboardData() {
      if (!user || (role && role !== "producer" && role !== "admin")) return;

      try {
        // Fetch User profile to get producerProfile and createdAt
        const userDocRef = doc(db, "users", user.uid);
        const userDoc = await getDoc(userDocRef);

        if (userDoc.exists()) {
          const userData = userDoc.data() as User;
          setProfile(userData.producerProfile || null);

          if (userData.stripeAccountId) {
            setStripeAccountId(userData.stripeAccountId);
          }
          if (userData.producerProfile?.stripeStatus) {
            const currentStatus = userData.producerProfile.stripeStatus;
            setStripeStatus(currentStatus);

            if (currentStatus === "active") {
              fetchStripeBalance();
            } else if (currentStatus === "pending" || currentStatus === "restricted") {
              try {
                const verifyStripeAccount = httpsCallable(functions, "verifyStripeAccount");
                const res = await verifyStripeAccount();
                const verifyData = res.data as { status: string };
                if (verifyData.status && verifyData.status !== "not_connected") {
                  setStripeStatus(verifyData.status);
                  if (verifyData.status === "active") {
                    fetchStripeBalance();
                  }
                }
              } catch (e) {
                console.error("Error verifying Stripe account status:", e);
              }
            }
          }
        }

        // Fetch Beat slots usage
        const beatsQuery = query(
          collection(db, "beats"),
          where("producerId", "==", user.uid),
          where("status", "in", ["published", "draft"])
        );
        const beatsSnapshot = await getCountFromServer(beatsQuery);
        setBeatsUsed(beatsSnapshot.data().count);

        // Fetch Sample Pack slots usage
        const packsQuery = query(
          collection(db, "samplePacks"),
          where("producerId", "==", user.uid),
          where("status", "in", ["published", "draft"])
        );
        const packsSnapshot = await getCountFromServer(packsQuery);
        setPacksUsed(packsSnapshot.data().count);

      } catch (error) {
        console.error("Error fetching dashboard data:", error);
      } finally {
        setLoading(false);
      }
    }

    fetchDashboardData();
  }, [user, role, fetchStripeBalance]);

  const handleConnectStripe = async () => {
    setStripeLoading(true);
    try {
      const createStripeConnectAccount = httpsCallable(functions, "createStripeConnectAccount");
      const result = await createStripeConnectAccount({ origin: window.location.origin });
      const { url } = result.data as { url: string };
      window.location.href = url;
    } catch (error: unknown) {
      const err = error as Error;
      toast.error("Error", { description: err.message || "Failed to connect to Stripe." });
      setStripeLoading(false);
    }
  };

  const handleViewStripeDashboard = async () => {
    setStripeLoading(true);
    try {
      const getStripeDashboardLink = httpsCallable(functions, "getStripeDashboardLink");
      const result = await getStripeDashboardLink({ origin: window.location.origin });
      const { url } = result.data as { url: string };
      window.open(url, "_blank");
      setStripeLoading(false);
    } catch (error: unknown) {
      const err = error as Error;
      toast.error("Error", { description: err.message || "Failed to load Stripe dashboard." });
      setStripeLoading(false);
    }
  };

  const handleConfirmPayout = async () => {
    setRequestingPayout(true);
    try {
      const requestStripePayout = httpsCallable(functions, "requestStripePayout");
      const res = await requestStripePayout();
      const result = res.data as { amountCents: number; payoutId: string; status: string };
      setPayoutConfirmOpen(false);
      toast.success("Payout requested", {
        description: `${formatCents(result.amountCents)} is on its way to your connected bank account.`,
      });
      await fetchStripeBalance();
    } catch (error: unknown) {
      const err = error as Error;
      toast.error("Payout failed", {
        description: err.message || "Could not request payout. Please try again.",
      });
    } finally {
      setRequestingPayout(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (role && role !== "producer" && role !== "admin") {
    return null; // Will redirect via useEffect
  }

  const beatLimit = profile?.allocatedBeatSlots || 0;
  const packLimit = profile?.allocatedSamplePackSlots || 0;
  const beatProgress = beatLimit > 0 ? (beatsUsed / beatLimit) * 100 : 0;
  const packProgress = packLimit > 0 ? (packsUsed / packLimit) * 100 : 0;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Studio Overview</h1>
        <p className="text-muted-foreground mt-1">Manage your presence and check your slot usage.</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {/* Stripe Payouts Card */}
        <div className="bg-card border border-border rounded-xl p-6 shadow-sm flex flex-col">
          <h3 className="font-semibold text-lg mb-4 flex items-center gap-2">
            <span className="bg-primary/10 p-2 rounded-md text-primary">
              <CheckCircle2 className="w-5 h-5" />
            </span>
            Stripe Payouts
          </h3>

          <div className="flex-1 flex flex-col justify-center">
            {!stripeAccountId ? (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">You are not connected to Stripe. Connect your account to receive payouts for beat and sample pack sales.</p>
                <Button onClick={handleConnectStripe} disabled={stripeLoading} className="w-full">
                  {stripeLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Connect Stripe
                </Button>
              </div>
            ) : stripeStatus === "active" ? (
              <div className="space-y-4">
                {balanceLoading && !balanceData ? (
                  <div className="space-y-2.5 rounded-lg bg-muted/40 p-3.5 border border-border/60">
                    <Skeleton className="h-7 w-28" />
                    <Skeleton className="h-4 w-36" />
                  </div>
                ) : balanceData ? (
                  <div className="space-y-2 rounded-lg bg-muted/40 p-3.5 border border-border/60">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Available
                      </span>
                      <span className="text-2xl font-bold tracking-tight text-foreground">
                        {formatCents(balanceData.availableCents)}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
                      <span>Pending</span>
                      <span className="font-medium text-foreground/80">
                        {formatCents(balanceData.pendingCents)}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground/80 pt-0.5">
                      New sales typically clear in 2–7 days.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {balanceError || "Your Stripe account is active and ready for payouts."}
                  </p>
                )}

                {balanceData?.activePayout &&
                  (balanceData.activePayout.status === "pending" ||
                    balanceData.activePayout.status === "in_transit" ||
                    balanceData.activePayout.status === "locking") && (
                    <div className="rounded-md bg-primary/10 border border-primary/20 px-3 py-2 text-xs text-foreground">
                      Payout of{" "}
                      <span className="font-semibold">
                        {formatCents(balanceData.activePayout.amountCents)}
                      </span>{" "}
                      is on the way to your bank.
                    </div>
                  )}

                <div className="space-y-2">
                  <Button
                    onClick={() => setPayoutConfirmOpen(true)}
                    disabled={!balanceData?.canRequestPayout || requestingPayout || balanceLoading}
                    className="w-full"
                  >
                    {requestingPayout ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Banknote className="mr-2 h-4 w-4" />
                    )}
                    Request Payout
                  </Button>

                  {balanceData && !balanceData.canRequestPayout && (
                    <p className="text-xs text-center text-muted-foreground">
                      {balanceData.hasPayoutThisMonth
                        ? `Next payout available ${formatNextEligiblePeriod(balanceData.nextEligiblePeriod)} (ET)`
                        : balanceData.agingBypassEligible
                        ? "No available balance to pay out."
                        : `Minimum ${formatCents(balanceData.minPayoutCents)} available to request payout`}
                    </p>
                  )}

                  <Button
                    onClick={handleViewStripeDashboard}
                    disabled={stripeLoading}
                    variant="outline"
                    className="w-full"
                  >
                    {stripeLoading ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowUpRight className="mr-2 h-4 w-4" />
                    )}
                    View Stripe Dashboard
                  </Button>
                </div>
              </div>
            ) : stripeStatus === "restricted" ? (
              <div className="space-y-4">
                <p className="text-sm text-destructive font-medium">Your Stripe account is restricted and requires additional verification before you can receive payouts.</p>
                <Button onClick={handleConnectStripe} disabled={stripeLoading} variant="outline" className="w-full">
                  {stripeLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Complete Verification
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-amber-600 dark:text-amber-400 font-medium">Your Stripe account is pending verification. Please complete onboarding.</p>
                <Button onClick={handleConnectStripe} disabled={stripeLoading} variant="outline" className="w-full">
                  {stripeLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Resume Onboarding
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Slot Usage Card */}
        <div className="bg-card border border-border rounded-xl p-6 shadow-sm lg:col-span-2">
          <h3 className="font-semibold text-lg mb-6 flex items-center gap-2">
            <span className="bg-secondary/10 p-2 rounded-md text-secondary">
              <Clock className="w-5 h-5" />
            </span>
            Upload Slot Usage
          </h3>

          <div className="space-y-8">
            {/* Beat Slots */}
            <div>
              <div className="flex justify-between items-end mb-2">
                <div>
                  <h4 className="font-medium text-foreground">Beat Slots</h4>
                  <p className="text-sm text-muted-foreground">Monthly cumulative limit</p>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-bold text-foreground">{beatsUsed}</span>
                  <span className="text-muted-foreground"> / {beatLimit}</span>
                </div>
              </div>
              <div className="w-full bg-muted/50 rounded-full h-3 mb-1 overflow-hidden">
                <div
                  className={`h-3 rounded-full transition-all duration-500 ${beatProgress >= 100 ? 'bg-destructive' : 'bg-lilac-500'}`}
                  style={{ width: `${Math.min(beatProgress, 100)}%` }}
                ></div>
              </div>
              {beatProgress >= 100 && (
                <p className="text-xs text-destructive flex items-center gap-1 mt-2">
                  <AlertCircle className="w-3 h-3" />
                  You have reached your beat upload limit.
                </p>
              )}
            </div>

            {/* Sample Pack Slots */}
            <div>
              <div className="flex justify-between items-end mb-2">
                <div>
                  <h4 className="font-medium text-foreground">Sample Pack Slots</h4>
                  <p className="text-sm text-muted-foreground">Monthly cumulative limit</p>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-bold text-foreground">{packsUsed}</span>
                  <span className="text-muted-foreground"> / {packLimit}</span>
                </div>
              </div>
              <div className="w-full bg-muted/50 rounded-full h-3 mb-1 overflow-hidden">
                <div
                  className={`h-3 rounded-full transition-all duration-500 ${packProgress >= 100 ? 'bg-destructive' : 'bg-leaf-600'}`}
                  style={{ width: `${Math.min(packProgress, 100)}%` }}
                ></div>
              </div>
              {packProgress >= 100 && (
                <p className="text-xs text-destructive flex items-center gap-1 mt-2">
                  <AlertCircle className="w-3 h-3" />
                  You have reached your sample pack upload limit.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sales Chart */}
      <BasicSalesStats />

      {/* Confirm Payout Dialog */}
      <AlertDialog open={payoutConfirmOpen} onOpenChange={setPayoutConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Request Payout</AlertDialogTitle>
            <AlertDialogDescription>
              Sweep your full available balance of{" "}
              <strong className="text-foreground">
                {balanceData ? formatCents(balanceData.availableCents) : "$0.00"}
              </strong>{" "}
              to your connected bank account via standard transfer? You can request 1 payout per calendar month (ET).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={requestingPayout}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmPayout} disabled={requestingPayout}>
              {requestingPayout && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Payout
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}

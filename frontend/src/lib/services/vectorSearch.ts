"use server";

import { GoogleGenAI } from "@google/genai";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { Beat, BeatLicense, User } from "../../types";
import { BeatWithProducer } from "./gallery";

const BEAT_EMBEDDINGS_COLLECTION = "beatEmbeddings";
const EMBEDDING_MODEL = "gemini-embedding-001";
const EMBEDDING_DIMENSIONS = 768;
const MAX_COSINE_DISTANCE = 0.5;
const DEFAULT_TARGET_TOTAL = 8;

export interface SearchSimilarBeatsOptions {
  query: string;
  tags?: string[];
  excludeIds?: string[];
  targetTotal?: number;
}

function normalizeL2(values: number[]): number[] {
  let sumSq = 0;
  for (const v of values) {
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return values;
  return values.map((v) => v / norm);
}

function buildSteeredQueryText(query: string, tags: string[]): string {
  const cleanQuery = query.trim();
  const cleanTags = tags.map((t) => t.trim()).filter(Boolean);
  if (cleanTags.length === 0) {
    return cleanQuery;
  }
  return `${cleanQuery} | Tags: ${cleanTags.join(", ")}`;
}

/**
 * Next.js Server Action: searchSimilarBeats
 * Embeds the user's search query (soft-steered with any active UI genre tags),
 * runs a Firestore cosine vector search against the isolated `beatEmbeddings` collection
 * with native `distanceThreshold: 0.50`, excludes primary Algolia hit IDs,
 * and hydrates `beats` + `users` in a single `adminDb.getAll()` batch RPC.
 */
export async function searchSimilarBeats(
  options: SearchSimilarBeatsOptions
): Promise<BeatWithProducer[]> {
  const trimmedQuery = (options.query || "").trim();
  if (!trimmedQuery) {
    return [];
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn(
      "[searchSimilarBeats] GEMINI_API_KEY is not configured. Skipping semantic fallback search."
    );
    return [];
  }

  const tags = Array.isArray(options.tags) ? options.tags : [];
  const excludeIds = Array.isArray(options.excludeIds) ? options.excludeIds : [];
  const excludeSet = new Set(excludeIds);
  const targetTotal =
    typeof options.targetTotal === "number" && options.targetTotal > 0
      ? Math.min(options.targetTotal, 24)
      : DEFAULT_TARGET_TOTAL;

  const needed = Math.max(0, targetTotal - excludeSet.size);
  if (needed === 0) {
    return [];
  }

  try {
    // 1. Generate 768-dim L2-normalized query embedding via Gemini
    const steeredText = buildSteeredQueryText(trimmedQuery, tags);
    const ai = new GoogleGenAI({ apiKey });
    const embResponse = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: steeredText,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_QUERY",
      },
    });

    const rawValues = embResponse.embeddings?.[0]?.values;
    if (!rawValues || rawValues.length !== EMBEDDING_DIMENSIONS) {
      console.error(
        `[searchSimilarBeats] Unexpected embedding dimension: ${rawValues?.length ?? 0}`
      );
      return [];
    }

    const queryVector = normalizeL2(rawValues);

    // 2. Execute Firestore findNearest on isolated `beatEmbeddings` collection
    const fetchLimit = needed + excludeSet.size;
    const vectorSnapshot = await adminDb
      .collection(BEAT_EMBEDDINGS_COLLECTION)
      .findNearest({
        vectorField: "embedding",
        queryVector: FieldValue.vector(queryVector),
        limit: fetchLimit,
        distanceMeasure: "COSINE",
        distanceResultField: "vectorDistance",
        distanceThreshold: MAX_COSINE_DISTANCE,
      })
      .get();

    if (vectorSnapshot.empty) {
      return [];
    }

    // 3. Deduplicate against primary Algolia hit IDs while preserving cosine rank order
    const candidates: Array<{ beatId: string; producerId: string }> = [];
    for (const doc of vectorSnapshot.docs) {
      if (excludeSet.has(doc.id)) continue;
      const data = doc.data();
      // Defense-in-depth cutoff check in case emulator/SDK omits distanceThreshold filtering
      if (typeof data.vectorDistance === "number" && data.vectorDistance > MAX_COSINE_DISTANCE) {
        continue;
      }
      if (typeof data.producerId === "string" && data.producerId) {
        candidates.push({ beatId: doc.id, producerId: data.producerId });
      }
      if (candidates.length >= needed) break;
    }

    if (candidates.length === 0) {
      return [];
    }

    // 4. Single-RPC batch hydration across `beats` and `users`
    const beatRefs = candidates.map((c) => adminDb.collection("beats").doc(c.beatId));
    const uniqueProducerIds = Array.from(new Set(candidates.map((c) => c.producerId)));
    const userRefs = uniqueProducerIds.map((uid) => adminDb.collection("users").doc(uid));

    const allSnaps = await adminDb.getAll(...beatRefs, ...userRefs);

    const beatsMap = new Map<string, Beat>();
    const producersMap = new Map<string, Partial<User> & { uid: string }>();

    for (const snap of allSnaps) {
      if (!snap.exists) continue;
      const collectionName = snap.ref.parent.id;
      const data = snap.data()!;

      if (collectionName === "beats") {
        beatsMap.set(snap.id, {
          id: snap.id,
          ...data,
          createdAt: data.createdAt?.toDate
            ? data.createdAt.toDate().toISOString()
            : data.createdAt,
          updatedAt: data.updatedAt?.toDate
            ? data.updatedAt.toDate().toISOString()
            : data.updatedAt,
        } as Beat);
      } else if (collectionName === "users") {
        producersMap.set(snap.id, { uid: snap.id, ...data });
      }
    }

    // 5. Assemble BeatWithProducer[] in similarity rank order, verifying eligibility & stripping fileUrl
    const hydratedBeats: BeatWithProducer[] = [];

    for (const { beatId, producerId } of candidates) {
      const beat = beatsMap.get(beatId);
      const producer = producersMap.get(producerId);

      if (!beat || beat.status !== "published") continue;
      const isProducerEligible =
        producer?.role === "producer" &&
        producer?.producerProfile?.status === "approved" &&
        producer?.producerProfile?.stripeStatus === "active";
      if (!isProducerEligible) continue;

      const safeLicenses = (beat.licenses || []).map((license: BeatLicense) => ({
        type: license.type,
        price: license.price,
        ...(typeof license.streamCap === "number" ? { streamCap: license.streamCap } : {}),
      })) as Omit<BeatLicense, "fileUrl">[];

      hydratedBeats.push({
        ...beat,
        licenses: safeLicenses,
        producer: {
          uid: producerId,
          displayName: producer?.displayName || "Unknown Producer",
          avatarUrl: producer?.producerProfile?.avatarUrl,
          acceptingPayments: true,
        },
      });
    }

    return JSON.parse(JSON.stringify(hydratedBeats));
  } catch (error) {
    console.error("[searchSimilarBeats] Error executing semantic fallback search:", error);
    return [];
  }
}

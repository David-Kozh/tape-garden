const fs = require("fs");
const path = require("path");
const { initializeApp, getApps, getApp, cert } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const BEAT_EMBEDDINGS_COLLECTION = "beatEmbeddings";
const EMBEDDING_MODEL = "gemini-embedding-001";
const EMBEDDING_DIMENSIONS = 768;

function buildBeatEmbeddingText(beatData) {
  const title = typeof beatData.title === "string" ? beatData.title.trim() : "";
  const tags = Array.isArray(beatData.tags)
    ? beatData.tags
      .filter((t) => typeof t === "string" && t.trim().length > 0)
      .join(", ")
    : "";
  const bpmPart =
    typeof beatData.bpm === "number" && beatData.bpm > 0
      ? `${beatData.bpm} BPM`
      : "";
  const keyPart = typeof beatData.key === "string" ? beatData.key.trim() : "";
  const musicalMeta = [bpmPart, keyPart].filter(Boolean).join(" ");

  return [title, tags ? `Tags: ${tags}` : "", musicalMeta]
    .filter(Boolean)
    .join(" | ");
}

function normalizeL2(values) {
  let sumSq = 0;
  for (const v of values) {
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return values;
  return values.map((v) => v / norm);
}

async function generateDocumentEmbeddingsBatch(apiKey, texts) {
  if (texts.length === 0) return [];

  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey });
  const results = [];
  const chunkSize = 50;

  for (let i = 0; i < texts.length; i += chunkSize) {
    const chunk = texts.slice(i, i + chunkSize);
    const response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: chunk,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_DOCUMENT",
      },
    });

    const embeddings = response.embeddings;
    if (!embeddings || embeddings.length !== chunk.length) {
      throw new Error(
        `Expected ${chunk.length} embeddings in batch, got ${embeddings?.length ?? 0}`
      );
    }

    for (const emb of embeddings) {
      if (!emb.values || emb.values.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Expected ${EMBEDDING_DIMENSIONS}-dim embedding, got ${emb.values?.length ?? 0}`
        );
      }
      results.push(normalizeL2(emb.values));
    }
  }

  return results;
}

async function runBackfill() {
  const apiKey = process.env.GEMINI_API_KEY || process.argv[2];

  if (!apiKey) {
    console.error("Error: Missing GEMINI_API_KEY.");
    console.log(
      "Usage: GEMINI_API_KEY=<key> node backfillBeatEmbeddings.js"
    );
    console.log("   or: node backfillBeatEmbeddings.js <GEMINI_API_KEY>");
    process.exit(1);
  }

  const localServiceAccountPath = path.join(
    __dirname,
    "..",
    "service-account-firebase-adminsdk.json"
  );
  if (!getApps().length) {
    if (
      !process.env.GOOGLE_APPLICATION_CREDENTIALS &&
      fs.existsSync(localServiceAccountPath)
    ) {
      const serviceAccount = require(localServiceAccountPath);
      initializeApp({
        credential: cert(serviceAccount),
        projectId: "tape-garden",
      });
      console.log(
        "Initialized Firebase Admin with local service-account-firebase-adminsdk.json."
      );
    } else {
      initializeApp({ projectId: "tape-garden" });
      console.log(
        "Initialized Firebase Admin with Application Default Credentials."
      );
    }
  }

  const db = getFirestore(getApp(), "tape-garden-db");

  console.log("Fetching published beats and existing beatEmbeddings from tape-garden-db...");
  const [beatsSnap, existingEmbeddingsSnap] = await Promise.all([
    db.collection("beats").where("status", "==", "published").get(),
    db.collection(BEAT_EMBEDDINGS_COLLECTION).get(),
  ]);

  const producerIds = Array.from(
    new Set(beatsSnap.docs.map((doc) => doc.data().producerId).filter(Boolean))
  );

  const producersMap = new Map();
  if (producerIds.length > 0) {
    const producerDocs = await Promise.all(
      producerIds.map((id) => db.collection("users").doc(id).get())
    );
    for (const doc of producerDocs) {
      if (doc.exists) {
        producersMap.set(doc.id, doc.data());
      }
    }
  }

  const eligibleBeats = [];
  const eligibleIds = new Set();

  for (const doc of beatsSnap.docs) {
    const beatData = doc.data();
    const producerData = producersMap.get(beatData.producerId);

    const isEligible = Boolean(
      producerData &&
        producerData.role === "producer" &&
        producerData.producerProfile?.status === "approved" &&
        producerData.producerProfile?.stripeStatus === "active"
    );

    if (isEligible) {
      eligibleBeats.push({
        id: doc.id,
        producerId: beatData.producerId,
        text: buildBeatEmbeddingText(beatData),
      });
      eligibleIds.add(doc.id);
    }
  }

  // Upsert embeddings for all eligible published + Stripe-active beats
  if (eligibleBeats.length > 0) {
    console.log(
      `Generating 768-dim embeddings for ${eligibleBeats.length} eligible beats...`
    );
    const vectors = await generateDocumentEmbeddingsBatch(
      apiKey,
      eligibleBeats.map((b) => b.text)
    );

    const batchLimit = 400;
    for (let i = 0; i < eligibleBeats.length; i += batchLimit) {
      const batch = db.batch();
      const slice = eligibleBeats.slice(i, i + batchLimit);
      slice.forEach((item, idx) => {
        const ref = db.collection(BEAT_EMBEDDINGS_COLLECTION).doc(item.id);
        batch.set(ref, {
          producerId: item.producerId,
          embedding: FieldValue.vector(vectors[i + idx]),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
      await batch.commit();
    }
    console.log(
      `Indexed ${eligibleBeats.length} beat embeddings into '${BEAT_EMBEDDINGS_COLLECTION}'.`
    );
  } else {
    console.log(
      "0 published beats met producer payment eligibility (stripeStatus === 'active')."
    );
  }

  // Clean up any stale records in beatEmbeddings that are no longer eligible
  const staleDocs = existingEmbeddingsSnap.docs.filter(
    (doc) => !eligibleIds.has(doc.id)
  );
  if (staleDocs.length > 0) {
    const batchLimit = 400;
    for (let i = 0; i < staleDocs.length; i += batchLimit) {
      const batch = db.batch();
      staleDocs.slice(i, i + batchLimit).forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    }
    console.log(
      `Removed ${staleDocs.length} ineligible/stale beat embeddings from '${BEAT_EMBEDDINGS_COLLECTION}'.`
    );
  }

  console.log("Beat embeddings backfill complete!");
}

runBackfill().catch((err) => {
  console.error("Beat embeddings backfill failed:", err);
  process.exit(1);
});

import * as admin from "firebase-admin";

export const BEAT_EMBEDDINGS_COLLECTION = "beatEmbeddings";
export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;

/**
 * Builds the semantic text string used to embed a beat document.
 * Intentionally omits producerName (handled by Algolia) so indie producer handles
 * do not skew musical/mood vector similarity or trigger re-embeds on displayName edits.
 */
export function buildBeatEmbeddingText(beatData: admin.firestore.DocumentData): string {
  const title = typeof beatData.title === "string" ? beatData.title.trim() : "";
  const tags = Array.isArray(beatData.tags)
    ? beatData.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0).join(", ")
    : "";
  const bpmPart =
    typeof beatData.bpm === "number" && beatData.bpm > 0 ? `${beatData.bpm} BPM` : "";
  const keyPart = typeof beatData.key === "string" ? beatData.key.trim() : "";
  const musicalMeta = [bpmPart, keyPart].filter(Boolean).join(" ");

  return [title, tags ? `Tags: ${tags}` : "", musicalMeta]
    .filter(Boolean)
    .join(" | ");
}

/**
 * L2-normalizes a vector to unit length.
 * Recommended when using reduced Matryoshka outputDimensionality (768 < 3072)
 * with gemini-embedding-001 so cosine distance remains numerically crisp.
 */
export function normalizeL2(values: number[]): number[] {
  let sumSq = 0;
  for (const v of values) {
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return values;
  return values.map((v) => v / norm);
}

/**
 * Checks whether any field that affects a beat's vector eligibility or semantic embedding changed.
 */
export function didSemanticBeatFieldsChange(
  before: admin.firestore.DocumentData,
  after: admin.firestore.DocumentData
): boolean {
  if (before.status !== after.status) return true;
  if (before.producerId !== after.producerId) return true;
  if ((before.title || "") !== (after.title || "")) return true;
  if ((before.bpm ?? null) !== (after.bpm ?? null)) return true;
  if ((before.key || "") !== (after.key || "")) return true;

  const beforeTags = Array.isArray(before.tags) ? before.tags : [];
  const afterTags = Array.isArray(after.tags) ? after.tags : [];
  if (beforeTags.length !== afterTags.length) return true;
  for (let i = 0; i < beforeTags.length; i++) {
    if (beforeTags[i] !== afterTags[i]) return true;
  }

  return false;
}

/**
 * Generates a single L2-normalized 768-dim document embedding via gemini-embedding-001.
 */
export async function generateDocumentEmbedding(
  apiKey: string,
  text: string
): Promise<number[]> {
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text,
    config: {
      outputDimensionality: EMBEDDING_DIMENSIONS,
      taskType: "RETRIEVAL_DOCUMENT",
    },
  });

  const values = response.embeddings?.[0]?.values;
  if (!values || values.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Expected ${EMBEDDING_DIMENSIONS}-dim embedding, got ${values?.length ?? 0}`
    );
  }

  return normalizeL2(values);
}

/**
 * Generates L2-normalized 768-dim document embeddings for a batch of texts (chunks of up to 50).
 */
export async function generateDocumentEmbeddingsBatch(
  apiKey: string,
  texts: string[]
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey });
  const results: number[][] = [];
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

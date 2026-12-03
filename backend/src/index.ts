import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import type { Request, Response } from "express";

initializeApp();
const db = getFirestore();

type ActivityEvent = {
  eventId: string;
  userId: string;
  rdpSessionId: string;
  machineName: string;
  rdpSessionState: string;
  eventType: string;
  capturedAtUtc: string;
  durationSeconds: number;
  processName: string | null;
  windowTitle: string;
  filePath: string | null;
  browserUrl: string | null;
  browserTabTitle: string | null;
  idleSeconds: number;
  isIdle: boolean;
};

type EventBatch = {
  userId: string;
  machineName: string;
  rdpSessionId: string;
  events: ActivityEvent[];
};

function validEvent(value: unknown, userId: string): value is ActivityEvent {
  if (typeof value !== "object" || value === null) return false;
  const e = value as Partial<ActivityEvent>;
  return typeof e.eventId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(e.eventId) &&
    e.userId === userId && typeof e.rdpSessionId === "string" && typeof e.machineName === "string" &&
    typeof e.rdpSessionState === "string" && typeof e.eventType === "string" &&
    typeof e.capturedAtUtc === "string" && Number.isFinite(Date.parse(e.capturedAtUtc)) &&
    Number.isInteger(e.durationSeconds) && (e.durationSeconds ?? -1) >= 0 &&
    (e.processName === null || typeof e.processName === "string") && typeof e.windowTitle === "string" &&
    (e.filePath === null || typeof e.filePath === "string") &&
    (e.browserUrl === null || typeof e.browserUrl === "string") &&
    (e.browserTabTitle === null || typeof e.browserTabTitle === "string") &&
    Number.isInteger(e.idleSeconds) && (e.idleSeconds ?? -1) >= 0 && typeof e.isIdle === "boolean";
}

async function authorize(req: Request, userId: string): Promise<boolean> {
  const header = req.header("authorization");
  if (!header?.startsWith("Bearer ")) return process.env.FUNCTIONS_EMULATOR === "true";
  try {
    const token = await getAuth().verifyIdToken(header.slice(7));
    return token.uid === userId;
  } catch {
    return false;
  }
}

export const ingestActivityEvents = onRequest({ cors: false, maxInstances: 20 }, async (req: Request, res: Response) => {
  if (req.method !== "POST") {
    res.set("Allow", "POST").status(405).json({ error: "method_not_allowed" });
    return;
  }
  const body = req.body as Partial<EventBatch> | undefined;
  if (!body || typeof body.userId !== "string" || !body.userId || typeof body.machineName !== "string" ||
      typeof body.rdpSessionId !== "string" || !Array.isArray(body.events) || body.events.length === 0 || body.events.length > 200) {
    res.status(400).json({ error: "invalid_batch" });
    return;
  }
  if (!await authorize(req, body.userId)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  const acceptedEventIds: string[] = [];
  const rejectedEventIds: string[] = [];
  for (const item of body.events) {
    if (!validEvent(item, body.userId) || item.machineName !== body.machineName || item.rdpSessionId !== body.rdpSessionId) {
      if (item && typeof item.eventId === "string") rejectedEventIds.push(item.eventId);
      continue;
    }
    const ref = db.collection("activityEvents").doc(item.eventId);
    try {
      await db.runTransaction(async (tx) => {
        const existing = await tx.get(ref);
        if (existing.exists) {
          if (existing.get("userId") !== body.userId) throw new Error("event_id_conflict");
          return;
        }
        tx.create(ref, { ...item, receivedAt: FieldValue.serverTimestamp() });
      });
      acceptedEventIds.push(item.eventId);
    } catch {
      rejectedEventIds.push(item.eventId);
    }
  }
  res.status(200).json({
    acceptedEventIds,
    rejectedEventIds,
    updatedBlockIds: [],
    processedAtUtc: new Date().toISOString(),
  });
});

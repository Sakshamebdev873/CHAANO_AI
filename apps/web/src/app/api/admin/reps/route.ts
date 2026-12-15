import { proxyGet } from "@/lib/server-api";

/** Reps with their call record (today and all time), for the call queue's "Called today". */
export const GET = (request: Request) => proxyGet(request, "/api/reps", []);

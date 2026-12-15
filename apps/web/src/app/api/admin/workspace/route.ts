import { proxyGet } from "@/lib/server-api";

/** The backup window and which connections are set up. */
export const GET = (request: Request) => proxyGet(request, "/api/workspace", []);

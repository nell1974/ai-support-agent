import { type Server, createServer } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { type ApiResponse, route } from "./router.ts";

/** Wraps the router in an HTTP server. The API is read-only, so only GET is accepted. */
export function createApiServer(db: DatabaseSync): Server {
  return createServer((request, response) => {
    let result: ApiResponse;
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      result = { status: 405, body: { error: "method_not_allowed", message: "This API is read-only" } };
    } else {
      try {
        result = route(db, request.url ?? "/");
      } catch (error) {
        // Details stay in the server output, so internals never reach the caller.
        console.error(error);
        result = { status: 500, body: { error: "internal_error", message: "Something went wrong" } };
      }
    }
    response.writeHead(result.status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(result.body));
  });
}

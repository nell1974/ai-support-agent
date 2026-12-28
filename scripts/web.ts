import { claude } from "../src/agent/model.ts";
import { createWebServer } from "../src/web/server.ts";
import { openDemoDatabase } from "./demo-database.ts";

const db = openDemoDatabase();
if (!process.env.ANTHROPIC_API_KEY) console.warn("No ANTHROPIC_API_KEY found. See \"Chat in the terminal\" in README.md.");

// Anyone who opens the page can pick any demo customer, so it listens on this computer only.
const port = Number(process.env.PORT ?? 3001);
createWebServer(db, claude()).listen(port, "127.0.0.1", () => console.log(`Chat page ready on http://localhost:${port}. Press Ctrl+C to stop.`));

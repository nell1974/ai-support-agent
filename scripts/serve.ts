import { createApiServer } from "../src/api/server.ts";
import { openDemoDatabase } from "./demo-database.ts";

const db = openDemoDatabase();

// The API has no sign-in yet, so it listens on this computer only.
const port = Number(process.env.PORT ?? 3000);
createApiServer(db).listen(port, "127.0.0.1", () => console.log(`API ready on http://127.0.0.1:${port}`));

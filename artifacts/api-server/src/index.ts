import app from "./app";
import { logger } from "./lib/logger";
import { upgradeLegacyLabelColors } from "./lib/legacyColors";
import { ensureSchema } from "./lib/ensureSchema";
import { purgeStaleGuests } from "./routes/demo";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Missing columns are added before any request can need them.
await ensureSchema();

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  void upgradeLegacyLabelColors();
  purgeStaleGuests().catch((err) => logger.error({ err }, "Couldn't purge old demo skies"));
});

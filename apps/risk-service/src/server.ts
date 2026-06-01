import { formatConfigError, loadConfig, type RiskServiceConfig } from "./config.js";
import { createRiskServiceServer } from "./http.js";

let config: RiskServiceConfig;

try {
  config = loadConfig();
} catch (error) {
  console.error("Invalid risk-service configuration", formatConfigError(error));
  process.exit(1);
}

const server = createRiskServiceServer(config);

server.listen(config.port, config.host, () => {
  console.log(`arcred-risk-service listening on http://${config.host}:${config.port}`);
});

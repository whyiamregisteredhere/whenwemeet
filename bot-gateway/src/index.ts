import { loadConfig, runtimeConfigIssues } from './config.js';
import { buildServer } from './server.js';
import { log } from './logger.js';

const config = loadConfig();
const configIssues = runtimeConfigIssues(config);
if (configIssues.length > 0) {
  log('error', 'bot gateway runtime config is incomplete', { configIssues });
}
const server = buildServer();
server.listen(config.port);

import { loadConfig } from './config.js';
import { buildServer } from './server.js';

const config = loadConfig();
const server = buildServer();
server.listen(config.port);

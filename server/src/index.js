import './env.js';
import { createApp } from './app.js';
import { waitForBackgroundJobs } from './services/indexService.js';

const app = createApp();
const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

// Let in-flight indexing finish before exiting (Ctrl+C / deploy restarts)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    server.close();
    await waitForBackgroundJobs();
    process.exit(0);
  });
}

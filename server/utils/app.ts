import './domPolyfill.ts';
// Re-export of main Express application to ensure backward and path compatibility
import app, { apiRouter } from '../app.ts';

export { app, apiRouter };
export default app;

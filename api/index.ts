import '../server/utils/domPolyfill.ts';
import type { IncomingMessage, ServerResponse } from 'http';
import app from '../server/app.ts';

export { app };
export default function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req, res);
}

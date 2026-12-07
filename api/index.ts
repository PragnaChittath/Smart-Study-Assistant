import type { IncomingMessage, ServerResponse } from 'http';
import app from '../server/utils/app.ts';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req, res);
}

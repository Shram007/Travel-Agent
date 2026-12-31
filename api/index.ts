/**
 * api/index.ts
 * The Atlas backend. Runs as a Vercel function, or as a plain Express server
 * with `npm run server`. API keys stay here and never reach the browser.
 */

import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { MAX_HISTORY, runAgent } from '../shared/agent.js';
import { findModel, MODELS } from '../shared/models.js';
import { cleanParams } from '../shared/parse.js';
import type { ChatTurn, TripParams } from '../shared/types.js';
import { createCompletion, isConfigured, ProviderError } from './llm/client.js';
import { createExaSearch, isSearchConfigured } from './search/exa.js';

const MAX_MESSAGE_LENGTH = 2000;
const DEFAULT_PARAMS: TripParams = { origin: 'New York', budget: 3000, duration: 10, season: 'year-round' };

const app = express();
app.disable('x-powered-by');
app.set('query parser', false); // no route reads a query string
app.set('trust proxy', 1); // one proxy in front, so limits apply per visitor
app.use(express.json({ limit: '64kb' }));

// Each chat can make several model calls, so keep this low.
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute before trying again.' },
});

// What this server can do right now. The interface reads it before it offers live mode.
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    search: isSearchConfigured(),
    models: MODELS.map((m) => ({ id: m.id, ready: isConfigured(m.provider) })),
  });
});

function cleanHistory(value: unknown): ChatTurn[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (t): t is ChatTurn => !!t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string'
    )
    .slice(-MAX_HISTORY)
    .map((t) => ({ role: t.role, content: t.content.slice(0, MAX_MESSAGE_LENGTH) }));
}

app.post('/api/chat', chatLimiter, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) return res.status(400).json({ error: 'message is required' });
  if (message.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({ error: `message is too long (limit ${MAX_MESSAGE_LENGTH} characters)` });
  }

  const model = findModel(body.model);
  if (!model) {
    return res.status(400).json({ error: `Unknown model. Available: ${MODELS.map((m) => m.id).join(', ')}` });
  }

  try {
    const run = await runAgent(
      {
        message,
        history: cleanHistory(body.history),
        params: { ...DEFAULT_PARAMS, ...cleanParams(body.params) },
        viewingId: typeof body.viewingId === 'string' ? body.viewingId : undefined,
      },
      { model, complete: createCompletion(model), search: createExaSearch() }
    );
    console.log(JSON.stringify({ event: 'chat', ...run.cost }));
    return res.json(run);
  } catch (error) {
    if (error instanceof ProviderError) return res.status(502).json({ error: error.message });
    console.error('Chat failed:', error);
    return res.status(500).json({ error: 'Atlas could not answer that. Please try again.' });
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

app.use((error: { status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(error);
  const status = error.status === 413 || error.status === 400 ? error.status : 500;
  return res.status(status).json({ error: status === 500 ? 'Something went wrong.' : 'That request could not be read.' });
});

// `npm run server` and Docker run this file directly. Vercel imports it instead.
const isDirectRun = !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  if (existsSync(dist)) app.use(express.static(dist));
  const port = process.env.PORT || 8080;
  app.listen(port, () => console.log(`Atlas backend on http://localhost:${port}`));
}

export default app;

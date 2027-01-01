import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildChatNdjson, SCENARIOS, type ChunkScenario } from './fixtures.js';

export interface RecordedRequest {
  method: string;
  path: string;
  body: any;
}

export interface FakeOllamaOptions {
  /** Model tags reported by `/api/tags`. */
  installedModels?: string[];
  /** Number of initial `/api/tags` calls that fail with 503 (simulates Ollama not running yet). */
  failTagsUntil?: number;
  /** Number of initial `/api/generate` warmups that fail with 500. */
  failGenerateUntil?: number;
  /** Initial queued chat responses; defaults to a single plain reply. */
  scenarios?: ChunkScenario[];
  /** Host/interface to bind. */
  host?: string;
}

/** Deterministic, dependency-free Ollama HTTP server for integration and agent e2e tests. */
export class FakeOllamaServer {
  readonly url: string;
  private readonly server: Server;
  private readonly requests: RecordedRequest[] = [];
  private readonly scenarios: ChunkScenario[];
  private installedModels: string[];
  private failTags: number;
  private failGenerate: number;

  private constructor(server: Server, url: string, options: FakeOllamaOptions) {
    this.server = server;
    this.url = url;
    this.installedModels = [...(options.installedModels ?? ['gemma4:e2b-it-qat'])];
    this.failTags = options.failTagsUntil ?? 0;
    this.failGenerate = options.failGenerateUntil ?? 0;
    this.scenarios = [...(options.scenarios ?? [SCENARIOS.plain])];
  }

  static async start(options: FakeOllamaOptions = {}): Promise<FakeOllamaServer> {
    let instance: FakeOllamaServer | undefined;
    const server = createServer((req, res) => {
      void instance?.handle(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, options.host ?? '127.0.0.1', () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    instance = new FakeOllamaServer(server, `http://127.0.0.1:${port}`, options);
    return instance;
  }

  getRequests(path?: string): RecordedRequest[] {
    return this.requests.filter((r) => !path || r.path === path);
  }

  queueScenario(scenario: ChunkScenario): void {
    this.scenarios.push(scenario);
  }

  setInstalledModels(models: string[]): void {
    this.installedModels = [...models];
  }

  reset(): void {
    this.requests.length = 0;
    this.scenarios.length = 0;
    this.scenarios.push(SCENARIOS.plain);
    this.failTags = 0;
    this.failGenerate = 0;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.close((error) => (error ? reject(error) : resolve()));
    });
  }

  private async readBody(req: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString('utf8');
    return raw ? JSON.parse(raw) : {};
  }

  private sendJson(res: any, status: number, payload: unknown): void {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(payload));
  }

  private async handle(req: IncomingMessage, res: any): Promise<void> {
    const url = new URL(req.url ?? '/', this.url);
    const path = url.pathname;
    const body = await this.readBody(req);
    this.requests.push({ method: req.method ?? 'GET', path, body });

    if (path === '/__requests') return this.sendJson(res, 200, this.requests);
    if (path === '/__reset') {
      this.reset();
      return this.sendJson(res, 200, { ok: true });
    }
    if (path === '/__queue' && req.method === 'POST') {
      this.queueScenario(body);
      return this.sendJson(res, 200, { ok: true, queued: this.scenarios.length });
    }

    try {
      if (path === '/api/tags' && req.method === 'GET') {
        if (this.failTags > 0) {
          this.failTags--;
          return this.sendJson(res, 503, { error: 'ollama server starting' });
        }
        return this.sendJson(res, 200, {
          models: this.installedModels.map((name) => ({ name, model: name, size: 1_000_000 })),
        });
      }

      if (path === '/api/pull' && req.method === 'POST') {
        const model = body.name ?? body.model;
        assert.ok(model, '/api/pull requires a model name');
        if (!this.installedModels.includes(model)) this.installedModels.push(model);
        return this.sendJson(res, 200, { status: 'success' });
      }

      if (path === '/api/generate' && req.method === 'POST') {
        if (this.failGenerate > 0) {
          this.failGenerate--;
          return this.sendJson(res, 500, { error: 'cold load failed' });
        }
        return this.sendJson(res, 200, { response: '', done: true, done_reason: 'stop' });
      }

      if (path === '/api/chat' && req.method === 'POST') {
        const scenario = this.scenarios.length > 1 ? this.scenarios.shift()! : this.scenarios[0];
        if (scenario.httpError) {
          return this.sendJson(res, scenario.httpError, { error: 'simulated model failure' });
        }
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        res.end(buildChatNdjson(scenario));
        return;
      }

      return this.sendJson(res, 404, { error: `unknown endpoint ${path}` });
    } catch (error) {
      return this.sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  }
}

/** Convenience helper for tests that need one seeded server per test. */
export async function withFakeOllama<T>(
  options: FakeOllamaOptions,
  run: (server: FakeOllamaServer) => Promise<T>,
): Promise<T> {
  const server = await FakeOllamaServer.start(options);
  try {
    return await run(server);
  } finally {
    await server.stop();
  }
}

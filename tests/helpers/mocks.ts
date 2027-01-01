/** In-memory Ollama client mocks shared by unit and regression tests. */

export function makeStream(parts: any[]) {
  return (async function* () {
    for (const part of parts) yield part;
  })();
}

export interface MockOptions {
  models?: string[];
  failListUntil?: number;
  failGenerateUntil?: number;
  chatImpl?: (request: any) => Promise<any>;
}

export function createMocks(options: MockOptions = {}) {
  const chatRequests: any[] = [];
  const generateRequests: any[] = [];
  const pulled: string[] = [];
  let listCount = 0;
  let serveCount = 0;
  let generateFailures = options.failGenerateUntil ?? 0;

  // Intentionally partial Ollama client; typed loosely so test mocks stay concise.
  const client: any = {
    list: async () => {
      listCount++;
      if (options.failListUntil && listCount <= options.failListUntil) {
        throw new Error('connection refused');
      }
      return {
        models: (options.models ?? ['gemma4:e2b-it-qat']).map((name) => ({ name, model: name })),
      };
    },
    pull: async ({ model }: { model: string }) => {
      pulled.push(model);
      return { status: 'success' };
    },
    generate: async (request: any) => {
      generateRequests.push(request);
      if (generateFailures > 0) {
        generateFailures--;
        throw new Error('cold load failed');
      }
      return { response: '', done: true };
    },
    chat: async (request: any) => {
      chatRequests.push(request);
      if (options.chatImpl) return options.chatImpl(request);
      return makeStream([
        { message: { role: 'assistant', content: '{"content":"Hi there"}' }, done: false },
        {
          message: { role: 'assistant', content: '' },
          done: true,
          prompt_eval_count: 12,
          eval_count: 3,
          load_duration: 100,
          prompt_eval_duration: 200,
          eval_duration: 300,
          total_duration: 600,
        },
      ]);
    },
  };

  const spawnServe = (() => {
    serveCount++;
    return { unref: () => {} };
  }) as any;

  const getCounts = () => ({ listCount, serveCount, pulled: [...pulled], chatRequests, generateRequests });
  return { client, spawnServe, getCounts };
}

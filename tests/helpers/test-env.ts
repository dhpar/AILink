/**
 * Pin harness config defaults so tests never depend on a developer's local `.env`
 * (which is gitignored and absent on CI runners). Import this before reading config.
 */
export const TEST_MODEL = 'gemma4:e2b-it-qat';

Object.assign(process.env, {
  AILINK_MODEL: TEST_MODEL,
  AILINK_NUM_CTX: '4096',
  AILINK_NUM_PREDICT: '1024',
  AILINK_NUM_PREDICT_MIN: '128',
  AILINK_KEEP_ALIVE: '10m',
  AILINK_THINK: 'true',
  AILINK_OUTPUT_RETRIES: '1',
});
delete process.env.OLLAMA_HOST;

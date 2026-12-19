import { ChatResponse } from "ollama";

async function withSpinner(promise: Promise<ChatResponse>, text = 'Loading', framesTypes: 'spinner' | 'ellipsis' = 'spinner'): Promise<ChatResponse> {
  const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  const ellipsisFrames = ['.', '..', '...'];
  const framesType = framesTypes === 'spinner' ? spinnerFrames : ellipsisFrames;
  const messageAnimation = (frame:number) => process.stdout.write(`\r${framesType[frame++ % framesType.length]} ${text}`);
  let i = 0;
  const interval = setInterval(() => messageAnimation(i), 80);

  try {
    const result = await promise;
    clearInterval(interval);
    process.stdout.write(`\r✔ ${text} Done!\n`);
    return result;
  } catch (error) {
    clearInterval(interval);
    process.stdout.write(`\r✖ ${text} Failed!\n`);
    throw error;
  }
};

export default withSpinner;

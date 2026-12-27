import { Box, Static, useWindowSize } from 'ink';
import BootScreen from './components/BootScreen.js';
import Header from './components/Header.js';
import Main from './components/Pannels/Main.js';
import useModel, { type IModel } from './CustomHooks/useModel.js';
import { session } from './core/session.js';

interface IChatView {
  model: IModel;
  modelName: string;
  numCtx: number;
}

/**
 * The full-width header is printed once into scrollback; the chat column and
 * persistent context sidebar share a row below it so the sidebar stays beside
 * the conversation as it updates.
 */
export function ChatView({ model, modelName, numCtx }: IChatView) {
  const { columns } = useWindowSize();
  const frameWidth = Math.max(20, columns - 2);

  return (
    <Box flexDirection="column" width="100%">
      <Static
        style={{ width: frameWidth, marginLeft: 1, marginRight: 1 }}
        items={[{ kind: 'header' as const }]}
      >
        {() => (
          <Box key="header" width="100%">
            <Header model={modelName} numCtx={numCtx} />
          </Box>
        )}
      </Static>
      <Main model={model} />
    </Box>
  );
}

export default function App() {
  const model = useModel();

  if (model.phase && model.phase !== 'ready') {
    return (
      <BootScreen
        phase={model.phase}
        status={model.startupStatus ?? ''}
        error={model.error}
      />
    );
  }

  return (
    <ChatView
      model={model}
      modelName={session.config.model}
      numCtx={session.config.numCtx}
    />
  );
}

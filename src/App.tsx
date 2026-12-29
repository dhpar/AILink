import { Box, Static, useWindowSize } from 'ink';
import BootScreen from './components/BootScreen.js';
import Header from './components/Header.js';
import Main from './components/Pannels/Main.js';
import useModel, { type IModel } from './CustomHooks/useModel.js';
import { session } from './core/session.js';
import ContextBar from './components/ContextBar.js';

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
  const { usage, thinkMode, lastThink } = model;
  return (
    <Box flexDirection="column" width="frameWidth">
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
      <Box flexDirection='row'>
        <Main model={model} />
\        {usage && (
            <ContextBar
                usage={usage}
                thinkMode={thinkMode}
                lastThink={lastThink}
            />
        )}
      </Box>
      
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

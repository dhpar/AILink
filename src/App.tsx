import { Box, useWindowSize } from 'ink';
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
 * Full-viewport layout (rendered in the terminal's alternate screen): a fixed
 * header, a bounded scrollable chat column, and a fixed context sidebar. The
 * sidebar never scrolls away because no child can grow the app past `rows`.
 */
export function ChatView({ model, modelName, numCtx }: IChatView) {
  const { columns, rows } = useWindowSize();
  const frameWidth = Math.max(20, columns - 2);
  const viewportRows = Math.max(1, rows);

  return (
    <Box
      flexDirection="column"
      width="100%"
      height={viewportRows}
      overflow="hidden"
    >
      <Box
        width={frameWidth}
        marginLeft={1}
        marginRight={1}
        flexShrink={0}
      >
        <Header
          model={modelName}
          numCtx={numCtx}
          compact={viewportRows < 30}
        />
      </Box>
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

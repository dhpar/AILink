import { Box, useWindowSize } from 'ink';
import BootScreen from './components/BootScreen.js';
import Header from './components/Header.js';
import Main from './components/Pannels/Main.js';
import Sidebar from './components/Pannels/Sidebar.js';
import useModel, { type IModel } from './CustomHooks/useModel.js';

interface IChatView {
  model: IModel;
  modelName: string;
  numCtx: number;
}

/**
 * Full-viewport layout (rendered in the terminal's alternate screen): a fixed
 * full-height right sidebar, and a chat column with a pinned header, bounded
 * scrollable history, and pinned input box beside it.
 */
export function ChatView({ model, modelName, numCtx }: IChatView) {
  const { columns, rows } = useWindowSize();
  const viewportRows = Math.max(1, rows);
  const frameWidth = Math.max(20, columns - 2);
  const sidebarWidth = Math.max(20, Math.min(30, Math.floor(frameWidth * 0.25)));
  const gap = 1;
  const mainWidth = Math.max(20, frameWidth - sidebarWidth - gap);

  return (
    <Box
      flexDirection="row"
      width="100%"
      height={viewportRows}
      overflow="hidden"
      paddingX={1}
    >
      <Box
        flexDirection="column"
        width={mainWidth}
        flexShrink={0}
        minHeight={0}
        overflow="hidden"
      >
        <Header
          model={modelName}
          numCtx={numCtx}
          compact={viewportRows < 30}
        />
        <Main model={model} />
      </Box>

      <Box
        flexDirection="column"
        width={sidebarWidth}
        height="100%"
        marginLeft={gap}
        flexShrink={0}
        borderStyle="single"
        borderColor="blueBright"
        paddingX={1}
        paddingY={1}
        overflow="hidden"
      >
        <Sidebar
          model={model}
          modelName={modelName}
          numCtx={numCtx}
          width={sidebarWidth}
        />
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
      modelName={model.model}
      numCtx={model.numCtx}
    />
  );
}

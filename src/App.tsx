import { Box, Static, useWindowSize } from 'ink';
import type { Message } from 'ollama';
import BootScreen from './components/BootScreen.js';
import Header from './components/Header.js';
import MessageRow from './components/MessageRow.js';
import Main from './components/Pannels/Main.js';
import useModel, { type IModel } from './CustomHooks/useModel.js';
import { session } from './core/session.js';

type StaticItem =
  | { kind: 'header' }
  | { kind: 'message'; message: Message; index: number };

interface IChatView {
  model: IModel;
  modelName: string;
  numCtx: number;
}

/**
 * Ink v8 tracks one `<Static>` node per root, so the header and all completed
 * turns share a single instance here and are printed once into scrollback.
 * The static frame spans the viewport with the same left inset as Main.
 */
export function ChatView({ model, modelName, numCtx }: IChatView) {
  const { columns, rows } = useWindowSize();
  const completedEnd = model.isLoading
    ? Math.max(0, model.messages.length - 2)
    : model.messages.length;
  const completed: StaticItem[] = [
    { kind: 'header' },
    ...model.messages.slice(0, completedEnd).map((message, index) => ({
      kind: 'message' as const,
      message,
      index,
    })),
  ];
  const frameWidth = Math.max(20, columns - 2);

  return (
    <Box flexDirection="column" width="100%">
      <Static
        style={{ width: frameWidth, marginLeft: 1, marginRight: 1 }}
        items={completed}
      >
        {(item) => item.kind === 'header'
          ? (
            <Box key="header" width="100%">
              <Header model={modelName} numCtx={numCtx} />
            </Box>
          )
          : (
            <Box key={`chat-${item.index}`} width="100%">
              <MessageRow
                message={item.message}
                isLast={item.index === model.messages.length - 1}
                isLoading={false}
                rows={rows}
                columns={columns}
              />
            </Box>
          )}
      </Static>
      <Main model={model} completedEnd={completedEnd} />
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

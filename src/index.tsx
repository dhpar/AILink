import {
  Box,
  Static,
  Text,
  render,
} from 'ink';
import BootScreen from './components/BootScreen.js';
import Main from './components/Pannels/Main.js';
import useModel from './CustomHooks/useModel.js';
import { session } from './core/session.js';

function Chat() {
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
    <Box width="100%">
      <Static items={[0]}>
        {() => (
          <Box
            width="100%"
            flexDirection="row"
            key="main"
            justifyContent="space-between"
          >
            <Box
              borderColor="blueBright"
              borderStyle="double"
              flexDirection="column"
              marginBottom={2}
              padding={1}
              width="100%"
            >
              <Text color="cyan">AILink · {session.config.model} · num_ctx {session.config.numCtx}</Text>
            </Box>
            <Box
              borderColor="blueBright"
              borderStyle="double"
              marginBottom={2}
              padding={1}
              flexDirection="row"
              justifyContent="space-between"
              width="100%"
            >
              <Text>Exit</Text>
              <Text>On terminal `:q` or press (Ctrl+C)</Text>
            </Box>
          </Box>
        )}
      </Static>
      <Box flexDirection="row" width="100%">
        <Main model={model} />
      </Box>
    </Box>
  );
}

void session.ensureReady();
render(<Chat />);

import { Box, Text } from 'ink';
import { useLoadingIndicator } from '../CustomHooks/useLoadingIndicator.js';
import type { SessionPhase } from '../core/types.js';

interface IBootScreen {
  phase: SessionPhase;
  status: string;
  error: string | null;
}

export default function BootScreen({ phase, status, error }: IBootScreen) {
  const isError = phase === 'error' || Boolean(error);
  const activity = useLoadingIndicator(!isError, status || 'Starting', ['.', '..', '...'], 350);

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor={isError ? 'red' : 'blueBright'}
      padding={1}
      width="100%"
    >
      <Text bold color={isError ? 'red' : 'cyan'}>
        {isError ? 'Startup failed' : 'AILink'}
      </Text>
      <Text color={isError ? 'red' : 'yellow'}>
        {isError ? error : activity}
      </Text>
      {!isError && (
        <Text dimColor>
          Press Ctrl+C to exit.
        </Text>
      )}
    </Box>
  );
}

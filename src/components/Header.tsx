import { Box, Text } from 'ink';

interface IHeader {
  model: string;
  numCtx: number;
}

/** Full-width title and shortcut bars, printed once above chat history. */
export default function Header({ model, numCtx }: IHeader) {
  return (
    <Box flexDirection="column" width="100%" marginBottom={1}>
      <Box
        borderStyle="double"
        borderColor="blueBright"
        flexDirection="row"
        justifyContent="center"
        paddingX={1}
        paddingY={1}
        width="100%"
      >
        <Text bold color="cyan">
          AILink · {model} · num_ctx {numCtx}
        </Text>
      </Box>
      <Box
        borderStyle="double"
        borderColor="blueBright"
        flexDirection="row"
        justifyContent="space-between"
        paddingX={1}
        paddingY={1}
        width="100%"
      >
        <Text dimColor>
          :q exit · :clear reset · :think / :nothink / :auto
        </Text>
        <Text dimColor>Ctrl+C</Text>
      </Box>
    </Box>
  );
}

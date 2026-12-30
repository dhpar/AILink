import { Box, Text } from 'ink';

interface IHeader {
  model: string;
  numCtx: number;
  /** Remove vertical padding so the header stays compact in short terminals. */
  compact?: boolean;
}

/** Full-width title and shortcut bars, fixed above chat history. */
export default function Header({ model, numCtx, compact = false }: IHeader) {
  const paddingY = compact ? 0 : 1;

  return (
    <Box flexDirection="column" width="100%" marginBottom={compact ? 0 : 1}>
      <Box
        borderStyle="double"
        borderColor="blueBright"
        flexDirection="row"
        justifyContent="center"
        paddingX={1}
        paddingY={paddingY}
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
        paddingY={paddingY}
        width="100%"
      >
        <Text dimColor>
          :q exit · :clear · :think/:nothink/:auto · PgUp/PgDn scroll
        </Text>
        <Text dimColor>Ctrl+C</Text>
      </Box>
    </Box>
  );
}

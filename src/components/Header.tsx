import { Box, Text } from 'ink';
import COLORS from '../Styles/colors.ts';

interface IHeader {
  model: string;
  numCtx: number;
}

/** Full-width title and shortcut bars, printed once above chat history. */
export default function Header({ model, numCtx }: IHeader) {
  const { primaryDark } = COLORS;
  return (
    <Box flexDirection="column" width="100%" marginBottom={1}>
      <Box
        borderStyle="single"
        borderColor={primaryDark}
        flexDirection="row"
        paddingX={1}
        paddingY={1}
        width="100%"
      >
        <Text bold color={primaryDark}>
          AILink · {model} · num_ctx {numCtx}
        </Text>
      </Box>
      <Box
        borderStyle="single"
        borderColor={primaryDark}
        flexDirection="row"
        justifyContent="space-between"
        paddingX={1}
        paddingY={1}
        width="100%"
      >
        <Text>
          <Text dimColor>:q / Ctrl+C</Text> <Text>exit</Text> · 
          <Text dimColor>:clear</Text> <Text>reset</Text> · 
          <Text dimColor>:think / :nothink / :auto</Text> <Text>Thinking process</Text>
        </Text>
      </Box>
    </Box>
  );
}

import { Box, Text } from 'ink';

interface IUserInput {
  input: string;
  isLoading?: boolean;
  isActive?: boolean;
}

/** Presentational box for both history entries and the live input. */
export default function UserInput({
  input = '',
  isActive = false,
}: IUserInput) {
  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderLeft={true}
      borderTop={true}
      borderRight={true}
      borderBottom={true}
      borderColor="green"
      padding={1}
      marginBottom={2}
      width="100%"
    >
      <Box paddingBottom={1}>
        <Text bold color="green" wrap="wrap" dimColor>
          You
        </Text>
      </Box>
      <Text>
        {isActive ? (
          <>
            {input}
            <Text inverse> </Text>
          </>
        ) : input}
      </Text>
    </Box>
  );
}

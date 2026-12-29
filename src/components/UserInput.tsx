import { Box, Text } from 'ink';
import COLOR from '../Styles/colors.ts';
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
  const { 
    primaryLight, 
    primaryLighter, 
    primaryDarker, 
    accentDarker 
  } = COLOR;

  const borderColor = primaryDarker;
  const backgroundColor = isActive? primaryDarker : undefined;
  const textColor = isActive? primaryLight : primaryLighter;

  return (
    <Box
      flexDirection="column"
      borderStyle={"round"}
      borderColor={borderColor}
      borderLeft={true}
      borderTop={false}
      borderRight={false}
      borderBottom={false}
      padding={1}
      marginBottom={2}
      width="100%"
      backgroundColor={backgroundColor}
    >
      <Box paddingBottom={1}>
        <Text bold color={textColor} wrap="wrap" dimColor>
          You
        </Text>
      </Box>
      <Text color={textColor}>
        { isActive ? (
          <>
            {input}
            <Text inverse />
          </>
        ) : input }
      </Text>
    </Box>
  );
}

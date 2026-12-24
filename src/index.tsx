import ollama from 'ollama';
import {
  Box,
  Static,
  Text,
  render,
} from 'ink';
import Main from './components/Pannels/Main.js';
import Side from './components/Pannels/Side.js';
import useModel from './CustomHooks/useModel.js';
const MODEL = 'gemma4:e2b-it-qat';

async function preLoadModel() {
  console.log(`Loading ${MODEL} into memory...`);

  await ollama.generate({
      model: MODEL,
      prompt: '',
      keep_alive: '10m',
  }).catch(e => console.error(e));
}

function Chat() {
 

  const model = useModel();
  return (
    <Box width='100%'>
      <Static items={[0]}>
        {() => (
          <Box 
            width='100%' 
            flexDirection='row' 
            key={'main'} 
            justifyContent='space-between'
          >
            <Box 
                borderColor={'blueBright'} 
                borderStyle='double' 
                flexDirection='column' 
                marginBottom={2} 
                padding={1}
                width='100%'
            >
                <Text color="cyan">AILink</Text>
            </Box>
            <Box 
                borderColor={'blueBright'} 
                borderStyle='double'  
                marginBottom={2} 
                padding={1}
                flexDirection='row' 
                justifyContent='space-between'
                width='100%'
            >
                <Text>Exit</Text>
                <Text>On terminal `:q` or press (Ctrl+C)</Text>
            </Box>
          </Box>
        )}
      </Static>
      <Box flexDirection='row' width="100%">
        <Main model={model} />
      </Box>
    </Box>
  );
}

// render(<Chat />, {
//   interactive: true,
//   alternateScreen: true,
// });
render(<Chat></Chat>);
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
import { useState } from 'react';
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
  const items = [{ 
    title: 'AILink', 
    shortcuts: 'Exit: On the terminal type `:q` or press (Ctrl+C)'
  }];

  return (
    <Box flexDirection='column' width='100%'>
      <Static items={items}>
        {items => (
          <Box key="static">
            <Box 
                borderColor={'blueBright'} 
                borderStyle='double' 
                flexDirection='column' 
                marginBottom={2} 
                padding={1}
                width='100%'
                key='title'
            >
                <Text color="cyan">{items.title}</Text>
            </Box>
            <Box  
                marginBottom={2} 
                padding={1}
                justifyContent='space-between'
                width='100%'
                key='shortcuts'
            >
                <Text>{items.shortcuts}</Text>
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

render(<Chat/>);
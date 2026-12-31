import { Box, Text } from "ink";
import ContextBar from "../ContextBar.js";
import type { IModel } from '../../CustomHooks/useModel.js';

interface ISidebar {
  model: IModel;
  modelName: string;
  numCtx: number;
  /** Outer width of the sidebar including its border and padding. */
  width: number;
}

/** Full-height right sidebar: active model, context meter, and shortcut footer. */
export default function Sidebar({ model, modelName, numCtx, width }: ISidebar) {
  const innerWidth = Math.max(8, width - 4);
  const barWidth = Math.min(22, Math.max(4, innerWidth - 1));

  return (
    <>
      <Box flexDirection="column" flexShrink={0}>
        <Text bold color="blueBright">MODEL</Text>
        <Text color="cyan" wrap="truncate-end">{modelName}</Text>
        <Text dimColor>num_ctx {numCtx}</Text>
      </Box>

      <Box height={1} flexShrink={0} />

      {model.usage && (
        <ContextBar
          usage={model.usage}
          thinkMode={model.thinkMode}
          lastThink={model.lastThink}
          retriesUsed={model.retriesUsed}
          maxRetries={model.maxRetries}
          barWidth={barWidth}
          bordered={false}
        />
      )}

      <Box flexGrow={1} flexShrink={0} minHeight={0} />

      <Box flexDirection="column" flexShrink={0}>
        <Text dimColor wrap="truncate-end">:q exit · Ctrl+C</Text>
      </Box>
    </>
  );
}

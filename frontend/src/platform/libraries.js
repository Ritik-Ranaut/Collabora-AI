import { ReactFlow } from '@xyflow/react';
import { ResponsiveContainer } from 'recharts';
import * as Y from 'yjs';

function isReactComponent(value) {
  return (
    typeof value === 'function' ||
    (typeof value === 'object' && value !== null && '$$typeof' in value)
  );
}

export function clientRuntimeStatus() {
  const document = new Y.Doc();
  document.getMap('foundation').set('ready', true);
  const yjsReady = document.getMap('foundation').get('ready') === true;
  document.destroy();

  return {
    reactFlow: isReactComponent(ReactFlow),
    recharts: isReactComponent(ResponsiveContainer),
    yjs: yjsReady,
  };
}

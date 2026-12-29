import React from 'react';
import { DataConverter } from '../FormatTools';
import { yamlToJson, jsonToYaml } from './yaml';

export const YamlTool: React.FC = () => (
  <DataConverter kind="yaml" read={yamlToJson} write={jsonToYaml} />
);

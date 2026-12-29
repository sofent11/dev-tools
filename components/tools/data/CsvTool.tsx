import React from 'react';
import { DataConverter } from '../FormatTools';
import { csvToJson, jsonToCsv } from './csv';

export const CsvTool: React.FC = () => (
  <DataConverter kind="csv" read={csvToJson} write={jsonToCsv} />
);

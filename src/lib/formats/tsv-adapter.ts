/**
 * TSV import/export adapter (0.5.0 Fase 2).
 *
 * TSV is the CSV engine with a fixed tab delimiter — no second parser.
 * Import defaults to '\t' (an explicit delimiter option still wins,
 * matching the shared adapter contract); export always writes tabs
 * with PapaParse's needed-only quoting (fields containing tab/newline/
 * quote are quoted and quotes doubled — verified against PapaParse 5.7
 * in Fase 2). CSV behaviour is untouched.
 */
import type { ExportOptionsFor } from './types.js';
import { DelimitedExportAdapter, DelimitedImportAdapter } from './csv-adapter.js';

export class TsvImportAdapter extends DelimitedImportAdapter {
  readonly id = 'tsv' as const;
  readonly labelKey = 'format.tsv';
  readonly extensions = ['.tsv', '.tab'] as const;
  readonly mimeTypes = ['text/tab-separated-values'] as const;
  protected readonly defaultDelimiter: string | undefined = '\t';
  protected readonly formatLabel: string = 'TSV';
}

export class TsvExportAdapter extends DelimitedExportAdapter {
  readonly id = 'tsv' as const;
  readonly fileExtension = '.tsv';
  readonly mimeType = 'text/tab-separated-values;charset=utf-8';
  protected readonly formatLabel: string = 'TSV';

  protected delimiterFor(
    _options: ExportOptionsFor<'csv'> | ExportOptionsFor<'tsv'>,
  ): string {
    return '\t';
  }
}

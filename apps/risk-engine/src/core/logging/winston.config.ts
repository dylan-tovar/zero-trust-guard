import { format, transports, type LoggerOptions } from 'winston';

/** One JSON object per line, ready for CloudWatch or any log shipper. */
export function winstonOptions(level: string, silent = false): LoggerOptions {
  return {
    level,
    silent,
    format: format.combine(format.timestamp(), format.errors({ stack: true }), format.json()),
    transports: [new transports.Console()],
  };
}

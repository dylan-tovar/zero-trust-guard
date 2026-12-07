export { ZeroTrustModule } from './zero-trust.module';
export type { ZeroTrustAsyncOptions } from './zero-trust.module';
export { ZeroTrustGuard } from './zero-trust.guard';
export { MinTrustScore, Public } from './nest/decorators';
export { ZERO_TRUST_OPTIONS } from './config/options';
export type {
  AccessTokenKey,
  DpopAlgorithm,
  EngineDownPolicy,
  ResolvedOptions,
  ZeroTrustMode,
  ZeroTrustOptions,
  ZeroTrustRequest,
} from './config/options';
export { REASON_STATUS, toErrorBody } from './domain/reasons';
export type { ErrorBody, Reason } from './domain/reasons';
export type { EventSink, GuardEventRecord } from './ports/event-sink';

export { ZeroTrustModule } from './zero-trust.module';
export type { ZeroTrustAsyncOptions } from './zero-trust.module';
export { ZeroTrustGuard } from './zero-trust.guard';
export { LoginRoute, MinTrustScore, Public } from './nest/decorators';
export type { LoginRequest, LoginRouteOptions } from './nest/decorators';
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
export type { AuthScheme, EventSink, GuardEventRecord } from './ports/event-sink';
export { NdjsonEventSink } from './adapters/ndjson-event.sink';
export type { NdjsonSinkOptions, NdjsonSinkStats } from './adapters/ndjson-event.sink';
export { FanOutEventSink } from './adapters/fan-out-event.sink';
export { ZERO_TRUST_EVENT_SINK } from './nest/tokens';
export { EventStreamSink, eventStreamKey } from './adapters/event-stream.sink';
export type { EventStreamSinkOptions, EventStreamSinkStats } from './adapters/event-stream.sink';

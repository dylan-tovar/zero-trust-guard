import { Controller, Get } from '@nestjs/common';
import { Public } from '@dylantovar/zero-trust-guard';

export interface HealthStatus {
  readonly status: 'ok';
}

// Public: probes and load balancers carry no credentials.
@Public()
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthStatus {
    return { status: 'ok' };
  }
}

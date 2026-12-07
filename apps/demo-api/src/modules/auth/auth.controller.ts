import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { Public } from '@dylantovar/zero-trust-guard';
import { AuthService, type TokenResponse } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshDto } from './dto/refresh.dto.js';

// Public: there is no token yet. The SDK still rate-limits and blocks these routes by IP.
@Public()
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Headers('dpop') proof?: string): Promise<TokenResponse> {
    return this.auth.login(dto, proof);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto, @Headers('dpop') proof?: string): Promise<TokenResponse> {
    return this.auth.refresh(dto, proof);
  }
}

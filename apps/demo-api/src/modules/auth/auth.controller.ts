import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { Public } from '@dylantovar/zero-trust-guard';
import { AuthService, type TokenResponse } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';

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
}

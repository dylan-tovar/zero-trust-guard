import { IsString, MaxLength, MinLength } from 'class-validator';

export class RefreshDto {
  // Snake case on purpose: it is the OAuth field name the login response uses.
  @IsString()
  @MinLength(20)
  @MaxLength(256)
  refresh_token!: string;
}

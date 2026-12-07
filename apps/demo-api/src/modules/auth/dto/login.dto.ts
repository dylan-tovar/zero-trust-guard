import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // The upper bound keeps a huge body from turning into expensive hashing work.
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

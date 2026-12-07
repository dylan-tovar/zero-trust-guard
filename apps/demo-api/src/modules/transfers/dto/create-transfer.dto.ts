import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class CreateTransferDto {
  @IsUUID()
  fromAccountId!: string;

  @IsUUID()
  toAccountId!: string;

  // Whole cents only, so no floating point ever touches money.
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountCents!: number;
}

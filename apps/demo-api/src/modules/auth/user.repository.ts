import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';

export interface UserRecord {
  readonly id: string;
  readonly email: string;
  readonly passwordHash: string;
}

@Injectable()
export class UserRepository {
  constructor(private readonly db: DatabaseService) {}

  async findByEmail(email: string): Promise<UserRecord | undefined> {
    const { rows } = await this.db.query<{ id: string; email: string; password_hash: string }>(
      'SELECT id, email, password_hash FROM demo.users WHERE email = $1',
      [email],
    );
    const row = rows[0];
    return row && { id: row.id, email: row.email, passwordHash: row.password_hash };
  }
}

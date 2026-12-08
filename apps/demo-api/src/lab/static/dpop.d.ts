export interface LabResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface LabClient {
  proof(method: string, path: string, token?: string): Promise<string>;
  request(
    method: string,
    path: string,
    options?: { token?: string; scheme?: string; body?: unknown; proof?: string | null },
  ): Promise<LabResponse>;
}

export function tamper(proof: string): string;
export function createLabClient(options: {
  origin: string;
  send?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<LabClient>;

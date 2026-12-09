import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import { Public } from '@dylantovar/zero-trust-guard';
import type { Response } from 'express';
import { LabAssets } from './lab.assets.js';
import { LabState, type SessionState } from './lab.state.js';

// Public: a static page and a read-only view of one session. What it calls goes through the guard like any other client.
@Public()
@Controller('lab')
export class LabController {
  constructor(
    private readonly assets: LabAssets,
    private readonly sessions: LabState,
  ) {}

  @Get()
  page(@Res() res: Response): void {
    this.send(res, 'index.html');
  }

  @Get('state/:sid')
  state(@Param('sid') sid: string): Promise<SessionState> {
    if (!/^[\w-]{1,128}$/.test(sid)) throw new NotFoundException();
    return this.sessions.read(sid);
  }

  @Get(':file')
  file(@Param('file') name: string, @Res() res: Response): void {
    this.send(res, name);
  }

  private send(res: Response, name: string): void {
    const asset = this.assets.find(name);
    if (!asset) throw new NotFoundException();
    res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'");
    res.type(asset.type).send(asset.content);
  }
}

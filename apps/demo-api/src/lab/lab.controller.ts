import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import { Public } from '@dylantovar/zero-trust-guard';
import type { Response } from 'express';
import { LabAssets } from './lab.assets.js';

// Public: it is a static page. What it calls goes through the guard like any other client.
@Public()
@Controller('lab')
export class LabController {
  constructor(private readonly assets: LabAssets) {}

  @Get()
  page(@Res() res: Response): void {
    this.send(res, 'index.html');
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

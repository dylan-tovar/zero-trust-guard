import { Module, type Type } from '@nestjs/common';
import { LabAssets } from './lab.assets.js';
import { LabController } from './lab.controller.js';

@Module({ controllers: [LabController], providers: [LabAssets] })
export class LabModule {}

/** The lab offers attack buttons with the demo password, so a production process does not serve it. */
export const labModules = (nodeEnv: string | undefined): Type[] => (nodeEnv === 'production' ? [] : [LabModule]);

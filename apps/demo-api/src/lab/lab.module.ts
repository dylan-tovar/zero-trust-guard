import { Module, type Type } from '@nestjs/common';
import { LabAssets } from './lab.assets.js';
import { LabController } from './lab.controller.js';
import { LabState } from './lab.state.js';

@Module({ controllers: [LabController], providers: [LabAssets, LabState] })
export class LabModule {}

/** The lab offers attack buttons with the demo password, so a production process does not serve it. */
export const labModules = (nodeEnv: string | undefined): Type[] => (nodeEnv === 'production' ? [] : [LabModule]);

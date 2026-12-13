import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { ConnectorsModule } from "../connectors/connectors.module.js";
import { DiscoveryModule } from "../discovery/discovery.module.js";
import { GrowthModule } from "../growth/growth.module.js";
import { GoogleBusinessController } from "./google-business.controller.js";
import { GoogleBusinessOperations } from "./google-business.service.js";

@Module({
  imports: [AuthModule, ConnectorsModule, DiscoveryModule, GrowthModule],
  controllers: [GoogleBusinessController],
  providers: [GoogleBusinessOperations],
})
export class ConnectorOperationsModule {}

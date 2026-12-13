import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import {
  ConnectorCallbackController,
  ConnectorsController,
} from "./connectors.controller.js";
import { ConnectorsService } from "./connectors.service.js";

@Module({
  imports: [AuthModule],
  controllers: [ConnectorsController, ConnectorCallbackController],
  providers: [ConnectorsService],
  exports: [ConnectorsService],
})
export class ConnectorsModule {}

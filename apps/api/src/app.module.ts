import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller";
import { ApiController } from "./api.controller";
import { DatabaseModule } from "./database.module";
import { AuthService } from "./auth.service";
import { AuthGuard } from "./auth.guard";
import { resolve } from "node:path";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        resolve(__dirname, "../../../.env"),
        resolve(__dirname, "../.env"),
        ".env",
      ],
      validate: (environment) => {
        const config = { ...environment };
        if (config.NODE_ENV === "development") {
          config.JWT_SECRET ??=
            "api-pilot-local-development-secret-change-before-production";
        }
        if (!config.DATABASE_URL)
          throw new Error(
            "DATABASE_URL must be configured in the repository .env file (copy .env.example and enter your PostgreSQL credentials)",
          );
        if (!config.JWT_SECRET || config.JWT_SECRET.length < 32)
          throw new Error("JWT_SECRET must contain at least 32 characters");
        return config;
      },
    }),
    JwtModule.register({ global: true }),
    DatabaseModule,
  ],
  controllers: [AuthController, ApiController],
  providers: [AuthService, AuthGuard],
})
export class AppModule {}

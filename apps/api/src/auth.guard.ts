import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";
import { DatabaseService } from "./database.module";

export interface AuthenticatedRequest extends Request { user: { id: string; email: string } }

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly config: ConfigService, private readonly db: DatabaseService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const match = request.headers.authorization?.match(/^Bearer\s+(.+)$/i);
    if (!match) throw new UnauthorizedException("Bearer token required");
    let payload: { sub: string; email: string };
    try {
      payload = await this.jwt.verifyAsync<{ sub: string; email: string }>(match[1], { secret: this.config.getOrThrow<string>("JWT_SECRET"), issuer: "api-pilot-api", audience: "api-pilot-desktop" });
    } catch { throw new UnauthorizedException("Session is invalid or expired"); }
    const account = await this.db.query<{ status: string }>("SELECT status FROM users WHERE id=$1", [payload.sub]);
    if (account.rows[0]?.status !== "active") throw new UnauthorizedException("Account is unavailable");
    request.user = { id: payload.sub, email: payload.email };
    return true;
  }
}

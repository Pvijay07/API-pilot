import { ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { hash, compare } from "bcryptjs";
import { DatabaseService } from "./database.module";

@Injectable()
export class AuthService {
  constructor(private readonly db: DatabaseService, private readonly jwt: JwtService, private readonly config: ConfigService) {}
  private sign(user: { id: string; email: string }) {
    const secret = this.config.getOrThrow<string>("JWT_SECRET");
    return this.jwt.signAsync({ sub: user.id, email: user.email }, { secret, expiresIn: "12h", issuer: "api-pilot-api", audience: "api-pilot-desktop" });
  }
  async register(input: { email: string; password: string; workspaceName: string }) {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hash(input.password, 12);
    try {
      const user = await this.db.transaction(async (client) => {
        const inserted = await client.query<{ id: string; email: string }>("INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id,email", [email, passwordHash]);
        const account = inserted.rows[0];
        const workspace = await client.query<{ id: string }>("INSERT INTO workspaces(name,owner_user_id) VALUES($1,$2) RETURNING id", [input.workspaceName.trim(), account.id]);
        await client.query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner')", [workspace.rows[0].id, account.id]);
        await client.query("INSERT INTO audit_logs(workspace_id,actor_id,action) VALUES($1,$2,'account.registered')", [workspace.rows[0].id, account.id]);
        return { ...account, workspaceId: workspace.rows[0].id };
      });
      return { accessToken: await this.sign(user), tokenType: "Bearer", expiresIn: 43200, user: { id: user.id, email: user.email }, workspaceId: user.workspaceId };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new ConflictException("An account with this email already exists");
      throw error;
    }
  }
  async login(input: { email: string; password: string }) {
    const result = await this.db.query<{ id: string; email: string; password_hash: string; status: string }>("SELECT id,email,password_hash,status FROM users WHERE email=$1", [input.email.trim().toLowerCase()]);
    const user = result.rows[0];
    if (!user || user.status !== "active" || !(await compare(input.password, user.password_hash))) throw new UnauthorizedException("Email or password is incorrect");
    return { accessToken: await this.sign(user), tokenType: "Bearer", expiresIn: 43200, user: { id: user.id, email: user.email } };
  }
}

import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards, NotFoundException, ForbiddenException, BadRequestException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { DatabaseService } from "./database.module";
import { AuthGuard, AuthenticatedRequest } from "./auth.guard";
import { CreateCollectionDto, InviteMemberDto, NameDto, RequestDto, UpdateMemberRoleDto } from "./api.dto";

const SECRET_NAME = /authorization|cookie|token|secret|password|api[-_]?key|credential/i;
function sanitizeConfig(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((item) => {
    if (!item || typeof item !== "object") return true;
    const record = item as Record<string, unknown>;
    return ![record.key, record.name].some((key) => typeof key === "string" && SECRET_NAME.test(key));
  }).map(sanitizeConfig);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !SECRET_NAME.test(key)).map(([key, item]) => {
    if (key.toLowerCase() === "body" && typeof item === "string") {
      try { return [key, JSON.stringify(sanitizeConfig(JSON.parse(item)))]; }
      catch { return [key, "[plain text body omitted during cloud sync]"]; }
    }
    return [key, sanitizeConfig(item)];
  }));
}

@Controller()
@UseGuards(AuthGuard)
export class ApiController {
  constructor(private readonly db: DatabaseService) {}

  private async workspaceRole(workspaceId: string, userId: string) {
    const result = await this.db.query<{ role: string }>("SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2", [workspaceId, userId]);
    if (!result.rows[0]) throw new NotFoundException("Workspace not found");
    return result.rows[0].role;
  }
  private async projectWorkspace(projectId: string, userId: string) {
    const result = await this.db.query<{ workspace_id: string }>("SELECT p.workspace_id FROM projects p JOIN workspace_members m ON m.workspace_id=p.workspace_id WHERE p.id=$1 AND m.user_id=$2", [projectId, userId]);
    if (!result.rows[0]) throw new NotFoundException("Project not found");
    return result.rows[0].workspace_id;
  }
  private async collectionProject(collectionId: string, userId: string) {
    const result = await this.db.query<{ project_id: string; workspace_id: string }>("SELECT c.project_id,p.workspace_id FROM collections c JOIN projects p ON p.id=c.project_id JOIN workspace_members m ON m.workspace_id=p.workspace_id WHERE c.id=$1 AND m.user_id=$2", [collectionId, userId]);
    if (!result.rows[0]) throw new NotFoundException("Collection not found");
    return result.rows[0];
  }
  private async assertWritable(workspaceId: string, userId: string) {
    const role = await this.workspaceRole(workspaceId, userId);
    if (role === "viewer") throw new ForbiddenException("Workspace is read-only");
  }

  @Get("me") me(@Req() req: AuthenticatedRequest) { return { id: req.user.id, email: req.user.email }; }

  @Get("workspaces") async listWorkspaces(@Req() req: AuthenticatedRequest) {
    const result = await this.db.query("SELECT w.id,w.name,m.role,w.created_at FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=$1 ORDER BY w.created_at", [req.user.id]);
    return { items: result.rows };
  }

  @Post("workspaces") async createWorkspace(@Body() input: NameDto, @Req() req: AuthenticatedRequest) {
    return this.db.transaction(async (client) => {
      const result = await client.query<{ id: string; name: string; created_at: Date }>("INSERT INTO workspaces(name,owner_user_id) VALUES($1,$2) RETURNING id,name,created_at", [input.name.trim(), req.user.id]);
      const workspace = result.rows[0];
      await client.query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner')", [workspace.id, req.user.id]);
      await client.query("INSERT INTO audit_logs(workspace_id,actor_id,action) VALUES($1,$2,'workspace.created')", [workspace.id, req.user.id]);
      return workspace;
    });
  }

  @Get("workspaces/:workspaceId/projects") async listProjects(@Param("workspaceId") workspaceId: string, @Req() req: AuthenticatedRequest) {
    await this.workspaceRole(workspaceId, req.user.id);
    const result = await this.db.query("SELECT id,workspace_id,name,created_at FROM projects WHERE workspace_id=$1 ORDER BY created_at", [workspaceId]);
    return { items: result.rows };
  }

  @Post("workspaces/:workspaceId/projects") async createProject(@Param("workspaceId") workspaceId: string, @Body() input: NameDto, @Req() req: AuthenticatedRequest) {
    await this.assertWritable(workspaceId, req.user.id);
    try {
      const result = await this.db.query("INSERT INTO projects(workspace_id,name) VALUES($1,$2) RETURNING id,workspace_id,name,created_at", [workspaceId, input.name.trim()]);
      return result.rows[0];
    } catch (error) { if ((error as { code?: string }).code === "23505") throw new BadRequestException("Project name already exists in this workspace"); throw error; }
  }

  @Get("projects/:projectId/collections") async listCollections(@Param("projectId") projectId: string, @Req() req: AuthenticatedRequest) {
    await this.projectWorkspace(projectId, req.user.id);
    const result = await this.db.query("SELECT id,project_id,parent_id,name,sort_order,created_at FROM collections WHERE project_id=$1 ORDER BY sort_order,name", [projectId]);
    return { items: result.rows };
  }

  @Post("projects/:projectId/collections") async createCollection(@Param("projectId") projectId: string, @Body() input: CreateCollectionDto, @Req() req: AuthenticatedRequest) {
    const workspaceId = await this.projectWorkspace(projectId, req.user.id);
    await this.assertWritable(workspaceId, req.user.id);
    if (input.parentId) {
      const parent = await this.db.query("SELECT id FROM collections WHERE id=$1 AND project_id=$2", [input.parentId, projectId]);
      if (!parent.rowCount) throw new BadRequestException("Parent collection must belong to this project");
    }
    const result = await this.db.query("INSERT INTO collections(project_id,parent_id,name) VALUES($1,$2,$3) RETURNING id,project_id,parent_id,name,sort_order,created_at", [projectId, input.parentId ?? null, input.name.trim()]);
    return result.rows[0];
  }

  @Get("collections/:collectionId/requests") async listRequests(@Param("collectionId") collectionId: string, @Req() req: AuthenticatedRequest) {
    await this.collectionProject(collectionId, req.user.id);
    const result = await this.db.query("SELECT id,collection_id,name,method,url,config_json,version,updated_at FROM api_requests WHERE collection_id=$1 ORDER BY updated_at DESC", [collectionId]);
    return { items: result.rows };
  }

  @Post("collections/:collectionId/requests") async saveRequest(@Param("collectionId") collectionId: string, @Body() input: RequestDto, @Req() req: AuthenticatedRequest) {
    const owner = await this.collectionProject(collectionId, req.user.id);
    await this.assertWritable(owner.workspace_id, req.user.id);
    let url: URL;
    try { url = new URL(input.url); } catch { throw new BadRequestException("Request URL must be absolute"); }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new BadRequestException("Only HTTP(S) URLs without embedded credentials can be synchronized");
    const safeConfig = sanitizeConfig(input.config ?? {});
    if (Buffer.byteLength(JSON.stringify(safeConfig), "utf8") > 128 * 1024) throw new BadRequestException("Synchronized request configuration exceeds 128 KB");
    for (const key of [...url.searchParams.keys()]) if (SECRET_NAME.test(key)) url.searchParams.set(key, "[REDACTED]");
    url.hash = "";
    try {
      const result = await this.db.query("INSERT INTO api_requests(collection_id,name,method,url,config_json) VALUES($1,$2,$3,$4,$5) ON CONFLICT(collection_id,name) DO UPDATE SET method=EXCLUDED.method,url=EXCLUDED.url,config_json=EXCLUDED.config_json,version=api_requests.version+1,updated_at=now() RETURNING id,collection_id,name,method,url,config_json,version,updated_at", [collectionId, input.name.trim(), input.method, url.toString(), JSON.stringify(safeConfig)]);
      await this.db.query("INSERT INTO audit_logs(workspace_id,actor_id,action,metadata) VALUES($1,$2,'request.synced',$3)", [owner.workspace_id, req.user.id, JSON.stringify({ requestId: result.rows[0].id })]);
      return result.rows[0];
    } catch (error) { if ((error as { code?: string }).code === "23505") throw new BadRequestException("Request name already exists in this collection"); throw error; }
  }

  @Patch("requests/:requestId") async updateRequest(@Param("requestId") requestId: string, @Body() input: RequestDto, @Req() req: AuthenticatedRequest) {
    const owner = await this.db.query<{ workspace_id: string }>("SELECT p.workspace_id FROM api_requests r JOIN collections c ON c.id=r.collection_id JOIN projects p ON p.id=c.project_id JOIN workspace_members m ON m.workspace_id=p.workspace_id WHERE r.id=$1 AND m.user_id=$2", [requestId, req.user.id]);
    if (!owner.rows[0]) throw new NotFoundException("Request not found");
    await this.assertWritable(owner.rows[0].workspace_id, req.user.id);
    let url: URL;
    try { url = new URL(input.url); } catch { throw new BadRequestException("Request URL must be absolute"); }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new BadRequestException("Only HTTP(S) URLs without embedded credentials can be synchronized");
    const safeConfig = sanitizeConfig(input.config ?? {});
    if (Buffer.byteLength(JSON.stringify(safeConfig), "utf8") > 128 * 1024) throw new BadRequestException("Synchronized request configuration exceeds 128 KB");
    for (const key of [...url.searchParams.keys()]) if (SECRET_NAME.test(key)) url.searchParams.set(key, "[REDACTED]");
    url.hash = "";
    const result = await this.db.query("UPDATE api_requests SET name=$2,method=$3,url=$4,config_json=$5,version=version+1,updated_at=now() WHERE id=$1 RETURNING id,collection_id,name,method,url,config_json,version,updated_at", [requestId, input.name.trim(), input.method, url.toString(), JSON.stringify(safeConfig)]);
    return result.rows[0];
  }

  private async assertAdmin(workspaceId: string, userId: string) {
    const role = await this.workspaceRole(workspaceId, userId);
    if (role !== "owner" && role !== "admin") throw new ForbiddenException("Only workspace owners or admins can manage team members");
    return role;
  }

  @Get("workspaces/:workspaceId/members") async listMembers(@Param("workspaceId") workspaceId: string, @Req() req: AuthenticatedRequest) {
    await this.workspaceRole(workspaceId, req.user.id);
    const result = await this.db.query(
      "SELECT m.user_id, u.email, m.role, m.created_at FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=$1 ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, u.email",
      [workspaceId],
    );
    return { items: result.rows };
  }

  @Post("workspaces/:workspaceId/invitations") async inviteMember(@Param("workspaceId") workspaceId: string, @Body() input: InviteMemberDto, @Req() req: AuthenticatedRequest) {
    await this.assertAdmin(workspaceId, req.user.id);
    const email = input.email.trim().toLowerCase();
    const rawToken = randomBytes(24).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const result = await this.db.query<{ id: string; email: string; role: string; expires_at: string; created_at: string }>(
      "INSERT INTO workspace_invitations(workspace_id,email,role,token_hash,invited_by,expires_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,email,role,expires_at,created_at",
      [workspaceId, email, input.role, tokenHash, req.user.id, expiresAt],
    );
    await this.db.query("INSERT INTO audit_logs(workspace_id,actor_id,action,metadata) VALUES($1,$2,'member.invited',$3)", [workspaceId, req.user.id, JSON.stringify({ email, role: input.role })]);
    return { ...result.rows[0], inviteToken: rawToken };
  }

  @Get("workspaces/:workspaceId/invitations") async listInvitations(@Param("workspaceId") workspaceId: string, @Req() req: AuthenticatedRequest) {
    await this.workspaceRole(workspaceId, req.user.id);
    const result = await this.db.query(
      "SELECT id,email,role,expires_at,accepted_at,created_at FROM workspace_invitations WHERE workspace_id=$1 AND accepted_at IS NULL ORDER BY created_at DESC",
      [workspaceId],
    );
    return { items: result.rows };
  }

  @Delete("workspaces/:workspaceId/invitations/:inviteId") async revokeInvitation(@Param("workspaceId") workspaceId: string, @Param("inviteId") inviteId: string, @Req() req: AuthenticatedRequest) {
    await this.assertAdmin(workspaceId, req.user.id);
    await this.db.query("DELETE FROM workspace_invitations WHERE id=$1 AND workspace_id=$2", [inviteId, workspaceId]);
    await this.db.query("INSERT INTO audit_logs(workspace_id,actor_id,action,metadata) VALUES($1,$2,'invitation.revoked',$3)", [workspaceId, req.user.id, JSON.stringify({ inviteId })]);
    return { ok: true };
  }

  @Patch("workspaces/:workspaceId/members/:userId") async updateMemberRole(@Param("workspaceId") workspaceId: string, @Param("userId") userId: string, @Body() input: UpdateMemberRoleDto, @Req() req: AuthenticatedRequest) {
    await this.assertAdmin(workspaceId, req.user.id);
    const target = await this.db.query<{ role: string }>("SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2", [workspaceId, userId]);
    if (!target.rows[0]) throw new NotFoundException("Member not found");
    if (target.rows[0].role === "owner") throw new ForbiddenException("Cannot change the workspace owner role");
    await this.db.query("UPDATE workspace_members SET role=$3 WHERE workspace_id=$1 AND user_id=$2", [workspaceId, userId, input.role]);
    await this.db.query("INSERT INTO audit_logs(workspace_id,actor_id,action,metadata) VALUES($1,$2,'member.role_updated',$3)", [workspaceId, req.user.id, JSON.stringify({ userId, role: input.role })]);
    return { ok: true };
  }

  @Delete("workspaces/:workspaceId/members/:userId") async removeMember(@Param("workspaceId") workspaceId: string, @Param("userId") userId: string, @Req() req: AuthenticatedRequest) {
    await this.assertAdmin(workspaceId, req.user.id);
    const target = await this.db.query<{ role: string }>("SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2", [workspaceId, userId]);
    if (!target.rows[0]) throw new NotFoundException("Member not found");
    if (target.rows[0].role === "owner") throw new ForbiddenException("Cannot remove the workspace owner");
    await this.db.query("DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2", [workspaceId, userId]);
    await this.db.query("INSERT INTO audit_logs(workspace_id,actor_id,action,metadata) VALUES($1,$2,'member.removed',$3)", [workspaceId, req.user.id, JSON.stringify({ userId })]);
    return { ok: true };
  }

  @Get("workspaces/:workspaceId/audit-logs") async listAuditLogs(@Param("workspaceId") workspaceId: string, @Req() req: AuthenticatedRequest) {
    await this.workspaceRole(workspaceId, req.user.id);
    const result = await this.db.query(
      "SELECT a.id,a.action,u.email AS actor_email,a.metadata,a.created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE a.workspace_id=$1 ORDER BY a.created_at DESC LIMIT 100",
      [workspaceId],
    );
    return { items: result.rows };
  }
}

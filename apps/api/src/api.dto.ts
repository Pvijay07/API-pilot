import { IsEmail, IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";

export class NameDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
}

export class RequestDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsIn(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) method!: string;
  @IsString() @MinLength(1) @MaxLength(8192) url!: string;
  @IsOptional() @IsObject() config?: Record<string, unknown>;
}

export class CreateCollectionDto extends NameDto {
  @IsOptional() @IsUUID() parentId?: string;
}

export class InviteMemberDto {
  @IsEmail() email!: string;
  @IsIn(["admin", "member", "viewer"]) role!: "admin" | "member" | "viewer";
}

export class UpdateMemberRoleDto {
  @IsIn(["admin", "member", "viewer"]) role!: "admin" | "member" | "viewer";
}

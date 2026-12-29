import { load as loadYaml } from "js-yaml";
import { importOpenApi, type OpenApiImportResult } from "../openapi";

type JsonObj = Record<string, unknown>;
const obj = (v: unknown): JsonObj => (v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function importSwagger2(source: string): OpenApiImportResult {
  let doc: JsonObj;
  try {
    doc = obj(JSON.parse(source));
  } catch {
    try {
      doc = obj(loadYaml(source));
    } catch {
      throw new Error("Could not parse Swagger 2.0 JSON or YAML.");
    }
  }
  if (!str(doc.swagger).startsWith("2.")) {
    throw new Error("Document is not a Swagger 2.0 specification.");
  }
  const scheme = Array.isArray(doc.schemes) && doc.schemes.length ? str(doc.schemes[0]) : "https";
  const host = str(doc.host) || "api.example.com";
  const basePath = str(doc.basePath) || "";

  const convertedPaths: JsonObj = {};
  for (const [route, rawPathItem] of Object.entries(obj(doc.paths))) {
    const pathItem = obj(rawPathItem);
    const outItem: JsonObj = {};
    for (const [method, rawOp] of Object.entries(pathItem)) {
      if (!["get", "post", "put", "patch", "delete", "head", "options"].includes(method)) continue;
      const op = obj(rawOp);
      const rawParams = Array.isArray(op.parameters) ? op.parameters.map(obj) : [];
      const bodyParam = rawParams.find((p) => str(p.in) === "body");
      const otherParams = rawParams.filter((p) => str(p.in) !== "body");
      outItem[method] = {
        ...op,
        parameters: otherParams,
        ...(bodyParam
          ? {
              requestBody: {
                required: Boolean(bodyParam.required),
                content: {
                  "application/json": {
                    schema: bodyParam.schema ?? { type: "object" },
                  },
                },
              },
            }
          : {}),
      };
    }
    convertedPaths[route] = outItem;
  }

  const openapi3: JsonObj = {
    openapi: "3.0.3",
    info: obj(doc.info),
    servers: [{ url: `${scheme}://${host}${basePath}` }],
    paths: convertedPaths,
    components: doc.definitions ? { schemas: doc.definitions } : undefined,
  };
  return importOpenApi(JSON.stringify(openapi3));
}

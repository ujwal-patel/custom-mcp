// tools.js – defines list_endpoints_by_tag, describe_endpoint, generate_request_example
import { z } from "zod";

/**
 * Wire all custom tools into an MCP server.
 * @param {import("@modelcontextprotocol/sdk").McpServer} server
 * @param {object} spec Parsed OpenAPI JSON
 */
export function registerTools(server, spec) {
  //-------------------------------------------------------------------
  // Helpers
  //-------------------------------------------------------------------
  const resolveRef = ref => ref
    .replace(/^#\//, "")
    .split("/")
    .reduce((node, key) => (node ? node[key] : undefined), spec);

  const endpoints = []; // flat list [{ path, method, op }]
  for (const [path, methods] of Object.entries(spec.paths ?? {})) {
    for (const [method, op] of Object.entries(methods)) {
      endpoints.push({ path, method, op });
    }
  }

  //-------------------------------------------------------------------
  // Tool 1: list_endpoints_by_tag
  //-------------------------------------------------------------------
  server.tool(
    "list_endpoints_by_tag",
    "List every endpoint (method + description) under a given tag.",
    { tag: z.string().describe("OpenAPI tag, e.g. Authentication") },
    async ({ tag }) => {
      const matches = endpoints
        .filter(e => (e.op.tags ?? []).includes(tag))
        .map(
          e =>
            `${e.method.toUpperCase()} ${e.path}: ${
              e.op.summary || e.op.description || "(no description)"
            }`
        );

      return {
        content: [
          {
            type: "text",
            text:
              matches.length > 0
                ? matches.join("\n")
                : `No endpoints found for tag "${tag}".`
          }
        ]
      };
    }
  );

  //-------------------------------------------------------------------
  // Tool 2: describe_endpoint
  //-------------------------------------------------------------------
  server.tool(
    "describe_endpoint",
    "Return summary, description, parameters & responses for one endpoint.",
    {
      path: z.string().describe("Endpoint path, e.g. /auth/login"),
      method: z.string().describe("HTTP verb, e.g. POST")
    },
    async ({ path, method }) => {
      const entry = endpoints.find(
        e => e.path === path && e.method.toLowerCase() === method.toLowerCase()
      );
      if (!entry) {
        return {
          content: [
            { type: "text", text: `No endpoint ${method.toUpperCase()} ${path}` }
          ]
        };
      }

      const { op } = entry;
      const params = op.parameters ?? [];
      const responses = op.responses ?? {};

      const md = [];
      md.push(`### ${method.toUpperCase()} ${path}`);
      md.push(op.description || op.summary || "_No description_");

      if (params.length) {
        md.push("\n**Parameters**");
        params.forEach(p => {
          md.push(
            `- \`${p.name}\` (${p.in}) ${
              p.required ? "**required**" : ""
            } – ${p.schema?.type ?? ""}`
          );
        });
      }

      if (op.requestBody) {
        md.push("\n**Request Body**");
        const content = op.requestBody.content ?? {};
        Object.entries(content).forEach(([ctype, c]) => {
          md.push(`- ${ctype}`);
          if (c.schema?.$ref) {
            md.push(`  - schema: ${c.schema.$ref.split("/").pop()}`);
          }
        });
      }

      if (Object.keys(responses).length) {
        md.push("\n**Responses**");
        for (const [code, resp] of Object.entries(responses)) {
          md.push(`- ${code}: ${resp.description ?? ""}`);
        }
      }

      return { content: [{ type: "text", text: md.join("\n") }] };
    }
  );

  //-------------------------------------------------------------------
  // Tool 3: generate_request_example
  //-------------------------------------------------------------------
  server.tool(
    "generate_request_example",
    "Create a sample JSON body for an endpoint (if it has one).",
    {
      path: z.string().describe("Endpoint path"),
      method: z.string().describe("HTTP verb")
    },
    async ({ path, method }) => {
      const entry = endpoints.find(
        e => e.path === path && e.method.toLowerCase() === method.toLowerCase()
      );
      if (!entry || !entry.op.requestBody) {
        return {
          content: [
            {
              type: "text",
              text: `Endpoint ${method.toUpperCase()} ${path} has no request body.`
            }
          ]
        };
      }

      const content = entry.op.requestBody.content ?? {};
      const jsonPart =
        content["application/json"] ?? content[Object.keys(content)[0]];
      if (!jsonPart) {
        return {
          content: [
            { type: "text", text: "No JSON payload available for this endpoint." }
          ]
        };
      }

      // Prefer explicit example
      const ex =
        jsonPart.example ??
        (jsonPart.examples
          ? Object.values(jsonPart.examples)[0]?.value
          : undefined);

      const schema = jsonPart.schema;
      const exampleObj =
        ex ?? (schema ? buildFromSchema(schema) : undefined) ?? {};

      return {
        content: [
          {
            type: "text",
            text: "```json\n" + JSON.stringify(exampleObj, null, 2) + "\n```"
          }
        ]
      };

      // --- helpers ---
      function buildFromSchema(s) {
        if (s.$ref) return buildFromSchema(resolveRef(s.$ref));
        if (s.type === "object") {
          const obj = {};
          for (const [k, v] of Object.entries(s.properties ?? {})) {
            obj[k] = buildFromSchema(v);
          }
          return obj;
        }
        if (s.type === "array") return [buildFromSchema(s.items ?? {})];
        if (s.type === "string") return s.example ?? "string";
        if (s.type === "integer" || s.type === "number") return s.example ?? 0;
        if (s.type === "boolean") return s.example ?? true;
        return null;
      }
    }
  );
}

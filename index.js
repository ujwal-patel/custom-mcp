// index.js – entry point: loads the Swagger doc, registers tools, starts STDIO transport
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerTools } from "./tools.js";

//---------------------------------------------------------------------
// 1.  Where to fetch the OpenAPI JSON
//---------------------------------------------------------------------
const SPEC_URL =
  process.env.API_DOCS_URL ??
  "https://petstore.swagger.io/v2/swagger.json"; 

//---------------------------------------------------------------------
// 2.  Download the spec at startup
//---------------------------------------------------------------------
async function fetchSpec(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch spec (${res.status}) ${res.statusText}`);
  }
  return res.json();
}

//---------------------------------------------------------------------
// 3.  Bootstrap the MCP server
//---------------------------------------------------------------------
async function main() {
  const apiSpec = await fetchSpec(SPEC_URL);

  const server = new McpServer({
    name: "Custome OpenAPI MCP",
    version: "1.0.0",
    capabilities: { tools: { listChanged: false } }
  });

  registerTools(server, apiSpec);

  // STDIO transport so Copilot/IntelliJ can launch us as a subprocess
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

//---------------------------------------------------------------------
// 4.  Start & handle fatal errors early
//---------------------------------------------------------------------
main().catch(err => {
  console.error("❌ MCP server failed during startup:", err);
  process.exit(1);
});

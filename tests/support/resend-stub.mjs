// Stands in for Resend during browser tests: keeps every email in memory.
import { createServer } from "node:http";

const emails = [];

createServer(async (request, response) => {
  const send = (status, body) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  if (request.method === "POST" && request.url === "/emails") {
    let body = "";
    for await (const chunk of request) body += chunk;
    emails.push(JSON.parse(body));
    return send(200, { id: `test-${emails.length}` });
  }
  if (request.method === "DELETE") emails.length = 0;
  return send(200, emails);
}).listen(3199, "127.0.0.1");

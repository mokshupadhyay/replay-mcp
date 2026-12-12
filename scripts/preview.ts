// Local preview of the live page: serves site/ and the /api/run endpoint on http://127.0.0.1:3000
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import handler from "../api/run.js";

createServer(async (req, res) => {
  if ((req.url ?? "").startsWith("/api/run")) return handler(req, res);
  res.setHeader("content-type", "text/html");
  res.end(await readFile(new URL("../site/index.html", import.meta.url)));
}).listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () => console.log("preview on http://127.0.0.1:3000"));

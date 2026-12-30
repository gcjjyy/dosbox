import { z } from "zod";
import { accountSummary, accountResponse, changeAccount, invalid, readBody } from "../lib/accounts.server";

const body = z.object({
  action: z.enum(["register", "login", "logout", "delete"]),
  username: z.string().optional(),
  password: z.string().optional(),
}).strict();

export function loader({ request }: { request: Request }) {
  return accountResponse(request, ["GET"], () => {
    const account = accountSummary(request);
    return Response.json({ user: account?.name ?? null }, {
      headers: account ? { "X-Dosbox-Revision": account.tag, "X-Dosbox-View": account.view } : undefined,
    });
  });
}

export function action({ request }: { request: Request }) {
  return accountResponse(request, ["POST"], async () => {
    if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") throw invalid();
    const bytes = await readBody(request, 4096);
    let data;
    try {
      data = body.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    } catch { throw invalid(); }
    const { user, cookie } = await changeAccount(request, data.action, data.username, data.password);
    return Response.json({ user }, { headers: { "Set-Cookie": cookie } });
  });
}

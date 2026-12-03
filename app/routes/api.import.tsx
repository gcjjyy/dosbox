import type { Route } from "./+types/api.import";
import { deleteDosFolder, importArchive, listDosFolders } from "../lib/archive-import.server";
import { requireAdmin } from "../lib/auth.server";
import { toErrorResponse } from "../lib/errors";
import { assertSameOrigin } from "../lib/origin";

export async function action({ request }: Route.ActionArgs) {
  try {
    assertSameOrigin(request);
    await requireAdmin(request);
    const query = new URL(request.url).searchParams;
    const folder = query.get("folder") ?? "";
    if (request.method === "DELETE") {
      await deleteDosFolder(folder);
      return new Response(null, { status: 204 });
    }
    if (request.method !== "POST") {
      return new Response("method not allowed", { status: 405, headers: { Allow: "GET, POST, DELETE" } });
    }
    return Response.json(await importArchive(request, folder, query.get("replace") === "1"), { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function loader({ request }: Route.LoaderArgs) {
  try {
    await requireAdmin(request);
    return Response.json({ folders: await listDosFolders() }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

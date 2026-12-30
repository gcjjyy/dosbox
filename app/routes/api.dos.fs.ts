import type { Route } from "./+types/api.dos.fs";
import { serveDosFile } from "../lib/dos-fs.server";

export function loader({ request }: Route.LoaderArgs) {
  return serveDosFile(request);
}

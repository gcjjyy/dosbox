import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/_index.tsx"),
  route("api/account", "routes/api.account.ts"),
  route("api/account/save", "routes/api.account.save.ts"),
  route("api/dos/fs", "routes/api.dos.fs.ts"),
  route("dosbox.conf", "routes/dosbox.conf.tsx"),
  route("api/login", "routes/api.login.tsx"),
  route("api/logout", "routes/api.logout.tsx"),
  route("api/save", "routes/api.save.tsx"),
  route("api/import", "routes/api.import.tsx"),
] satisfies RouteConfig;

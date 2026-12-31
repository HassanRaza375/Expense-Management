import { apiHandler } from "../../utils/api";
import { adminDeps, adminQuery } from "../../utils/adminRoutes";
import { adminAudit } from "../../utils/adminService";
import { requireSuperAdmin } from "../../utils/session";

export default apiHandler(async (event) => {
  await requireSuperAdmin(event);
  const q = adminQuery(event, ["page", "action", "actor"]);
  return adminAudit(adminDeps(), Number(q.page), { action: q.action, actor: q.actor });
});

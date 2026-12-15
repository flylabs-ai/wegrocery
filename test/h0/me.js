// Copied only into the local Next fixture. No session creation or role overrides.
import { auth } from "@/auth";
import { adminAccess } from "@/lib/auth/access";
import { sectionAllowed } from "@/lib/admin/nav";

export async function GET(request) {
  const session = await auth();
  if (!session) return Response.json(null, { status: 401 });
  const user = session.user;
  const access = adminAccess(user);
  const section = new URL(request.url).searchParams.get("section");
  if (section && (!access || !sectionAllowed(section, access))) return Response.json(null, { status: 403 });
  return Response.json({ person: user.personId, account: user.memberId, role: user.role, access });
}
